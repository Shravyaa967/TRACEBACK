/**
 * Verification-challenge helpers for claims (CONTRACT §2.6).
 *
 * SECURITY INVARIANT: nothing in this module ever returns, stores or logs an
 * answer or an answer hash. `buildChallengeView` accepts only question
 * metadata; the actual comparison happens server-side via `verifyAnswer()`.
 *
 * The decision logic (`resolveChallengeOutcome`) is pure so it can be unit
 * tested without a database.
 */

export const CHALLENGE_ATTEMPTS_ALLOWED = 3;
export const CHALLENGE_TTL_HOURS = 72;

export type ChallengeStatus = 'OPEN' | 'PASSED' | 'FAILED' | 'EXPIRED' | 'LOCKED';

/** Question metadata that may be shown to a claimant. Never includes answers. */
export interface SignalQuestion {
  id: string;
  question: string;
  hint: string | null;
  kind: string;
  position: number;
}

export interface ChallengeRow {
  id: string;
  attempts_allowed: number;
  attempts_used: number;
  required_passed: number;
  required_total: number;
  status: ChallengeStatus;
  expires_at: Date | string;
}

export interface ChallengeView {
  id: string;
  questions: Array<{ id: string; question: string; hint: string | null; kind: string }>;
  attemptsLeft: number;
  /** Total attempts the claimant was given — shown as "2 of 3". */
  attemptsAllowed: number;
  /** Distinct signals that must be passed to clear the challenge. */
  requiredPassed: number;
  /** How many required signals were asked. */
  requiredTotal: number;
  status: ChallengeStatus;
  expiresAt: string;
}

/** `required_passed` = ceil(50% of required signals). */
export function requiredPassedFor(requiredTotal: number): number {
  return Math.ceil(requiredTotal * 0.5);
}

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

/**
 * Build the ONLY shape a client ever receives for a challenge: ids,
 * questions, hints, remaining attempts, status and expiry. Answer material
 * cannot enter this structure by construction.
 */
export function buildChallengeView(
  challenge: ChallengeRow,
  signals: readonly SignalQuestion[],
): ChallengeView {
  const ordered = [...signals].sort((a, b) => a.position - b.position);
  return {
    id: challenge.id,
    questions: ordered.map((s) => ({
      id: s.id,
      question: s.question,
      hint: s.hint,
      kind: s.kind,
    })),
    attemptsLeft: Math.max(0, challenge.attempts_allowed - challenge.attempts_used),
    attemptsAllowed: challenge.attempts_allowed,
    requiredPassed: challenge.required_passed,
    requiredTotal: challenge.required_total,
    status: challenge.status,
    expiresAt: iso(challenge.expires_at),
  };
}

export function isChallengeExpired(expiresAt: Date | string, now: Date = new Date()): boolean {
  const expiry = expiresAt instanceof Date ? expiresAt : new Date(expiresAt);
  if (!Number.isFinite(expiry.getTime())) return true;
  return expiry.getTime() <= now.getTime();
}

export interface ChallengeOutcomeInput {
  requiredPassed: number;
  /** Number of DISTINCT signals ever passed (across all submissions). */
  distinctPassed: number;
  attemptsUsed: number;
  attemptsAllowed: number;
}

export interface ChallengeOutcome {
  status: 'PASSED' | 'LOCKED' | 'OPEN';
  /** Claim transition the caller should apply, if any. */
  claimAction: 'VERIFICATION_PENDING' | 'UNDER_REVIEW' | null;
}

/**
 * Decide the next challenge state from counters alone.
 *  * enough distinct signals passed → PASSED, claim → VERIFICATION_PENDING
 *    (passing always beats running out of attempts);
 *  * attempts exhausted without enough passes → LOCKED, claim → UNDER_REVIEW
 *    (never auto-reject: a human reviews it);
 *  * otherwise the challenge stays OPEN.
 */
export function resolveChallengeOutcome(input: ChallengeOutcomeInput): ChallengeOutcome {
  if (input.requiredPassed > 0 && input.distinctPassed >= input.requiredPassed) {
    return { status: 'PASSED', claimAction: 'VERIFICATION_PENDING' };
  }
  if (input.attemptsUsed >= input.attemptsAllowed) {
    return { status: 'LOCKED', claimAction: 'UNDER_REVIEW' };
  }
  return { status: 'OPEN', claimAction: null };
}

/** Verification score 0-100 shown when comparing multiple claims. */
export function verificationScoreFor(requiredTotal: number, distinctPassed: number): number {
  if (requiredTotal <= 0) return 0;
  return Math.min(100, Math.round((distinctPassed / requiredTotal) * 100));
}
