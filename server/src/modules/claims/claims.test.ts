import { describe, expect, it } from 'vitest';
import {
  buildChallengeView,
  isChallengeExpired,
  requiredPassedFor,
  resolveChallengeOutcome,
  verificationScoreFor,
  type ChallengeRow,
  type SignalQuestion,
} from './verification.js';
import { computeClaimRisk, type RiskInput } from './claims.service.js';
import { createClaimSchema, decisionSchema } from './claims.schemas.js';

const MS_PER_DAY = 86_400_000;

function baseRiskInput(overrides: Partial<RiskInput> = {}): RiskInput {
  const claimCreatedAt = new Date('2026-11-20T12:00:00.000Z');
  return {
    claimCreatedAt,
    reportCreatedAt: new Date('2026-11-19T12:00:00.000Z'),
    evidenceText: 'Serial number 12345, scratched on the back.',
    claimant: {
      createdAt: new Date('2026-06-01T00:00:00.000Z'),
      reputation: 40,
      rejectedClaims: 0,
    },
    ...overrides,
  };
}

describe('computeClaimRisk', () => {
  it('scores a clean claim 0 with no reasons', () => {
    const result = computeClaimRisk(baseRiskInput());
    expect(result.score).toBe(0);
    expect(result.reasons).toEqual([]);
  });

  it('adds +25 for an account younger than 3 days', () => {
    const claimCreatedAt = new Date('2026-11-20T12:00:00.000Z');
    const result = computeClaimRisk(
      baseRiskInput({
        claimCreatedAt,
        claimant: { createdAt: new Date(claimCreatedAt.getTime() - 2 * MS_PER_DAY), reputation: 40, rejectedClaims: 0 },
      }),
    );
    expect(result.score).toBe(25);
    expect(result.reasons.map((r) => r.factor)).toEqual(['new_account']);
    expect(result.reasons[0]?.points).toBe(25);
  });

  it('adds +30 for three or more rejected claims', () => {
    const result = computeClaimRisk(
      baseRiskInput({ claimant: { createdAt: new Date('2026-01-01'), reputation: 40, rejectedClaims: 3 } }),
    );
    expect(result.score).toBe(30);
    expect(result.reasons[0]?.factor).toBe('repeated_rejections');
  });

  it('adds +15 when filed within 2 minutes of the report', () => {
    const reportCreatedAt = new Date('2026-11-19T12:00:00.000Z');
    const result = computeClaimRisk(
      baseRiskInput({ reportCreatedAt, claimCreatedAt: new Date(reportCreatedAt.getTime() + 60_000) }),
    );
    expect(result.score).toBe(15);
    expect(result.reasons[0]?.factor).toBe('instant_filing');
  });

  it('adds +10 for empty evidence text', () => {
    for (const evidenceText of [null, '', '   ']) {
      const result = computeClaimRisk(baseRiskInput({ evidenceText }));
      expect(result.score).toBe(10);
      expect(result.reasons[0]?.factor).toBe('no_evidence_text');
    }
  });

  it('adds +20 for negative reputation', () => {
    const result = computeClaimRisk(
      baseRiskInput({ claimant: { createdAt: new Date('2026-01-01'), reputation: -5, rejectedClaims: 0 } }),
    );
    expect(result.score).toBe(20);
    expect(result.reasons[0]?.factor).toBe('negative_reputation');
  });

  it('accumulates every factor and caps at 100', () => {
    const claimCreatedAt = new Date('2026-11-20T12:00:00.000Z');
    const result = computeClaimRisk({
      claimCreatedAt,
      reportCreatedAt: new Date(claimCreatedAt.getTime() - 60_000),
      evidenceText: null,
      claimant: {
        createdAt: new Date(claimCreatedAt.getTime() - MS_PER_DAY),
        reputation: -10,
        rejectedClaims: 5,
      },
    });
    // 25 + 30 + 15 + 10 + 20 = 100
    expect(result.score).toBe(100);
    expect(result.reasons).toHaveLength(5);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.reasons.reduce((sum, r) => sum + r.points, 0)).toBe(result.score);
  });
});

describe('resolveChallengeOutcome', () => {
  it('stays OPEN while attempts remain and the bar is not met', () => {
    expect(
      resolveChallengeOutcome({ requiredPassed: 2, distinctPassed: 1, attemptsUsed: 1, attemptsAllowed: 3 }),
    ).toEqual({ status: 'OPEN', claimAction: null });
  });

  it('passes once distinct passes reach required_passed', () => {
    expect(
      resolveChallengeOutcome({ requiredPassed: 2, distinctPassed: 2, attemptsUsed: 1, attemptsAllowed: 3 }),
    ).toEqual({ status: 'PASSED', claimAction: 'VERIFICATION_PENDING' });
  });

  it('locks (and sends the claim to review) when attempts run out', () => {
    expect(
      resolveChallengeOutcome({ requiredPassed: 3, distinctPassed: 2, attemptsUsed: 3, attemptsAllowed: 3 }),
    ).toEqual({ status: 'LOCKED', claimAction: 'UNDER_REVIEW' });
  });

  it('passing always beats locking', () => {
    expect(
      resolveChallengeOutcome({ requiredPassed: 2, distinctPassed: 2, attemptsUsed: 3, attemptsAllowed: 3 }),
    ).toEqual({ status: 'PASSED', claimAction: 'VERIFICATION_PENDING' });
  });

  it('a zero-required challenge (manual review) never auto-passes', () => {
    expect(
      resolveChallengeOutcome({ requiredPassed: 0, distinctPassed: 0, attemptsUsed: 0, attemptsAllowed: 3 }),
    ).toEqual({ status: 'OPEN', claimAction: null });
  });
});

describe('challenge helpers', () => {
  it('requiredPassedFor is ceil(50% of required)', () => {
    expect(requiredPassedFor(0)).toBe(0);
    expect(requiredPassedFor(1)).toBe(1);
    expect(requiredPassedFor(2)).toBe(1);
    expect(requiredPassedFor(3)).toBe(2);
    expect(requiredPassedFor(4)).toBe(2);
  });

  it('verificationScoreFor maps counts to 0-100', () => {
    expect(verificationScoreFor(0, 0)).toBe(0);
    expect(verificationScoreFor(3, 2)).toBe(67);
    expect(verificationScoreFor(3, 3)).toBe(100);
    expect(verificationScoreFor(2, 5)).toBe(100);
  });

  it('isChallengeExpired compares against now', () => {
    const now = new Date('2026-11-20T12:00:00.000Z');
    expect(isChallengeExpired(new Date('2026-11-20T11:59:59.000Z'), now)).toBe(true);
    expect(isChallengeExpired(new Date('2026-11-20T12:00:01.000Z'), now)).toBe(false);
    expect(isChallengeExpired('garbage', now)).toBe(true);
  });
});

describe('buildChallengeView — no answer material ever leaks', () => {
  const challenge: ChallengeRow = {
    id: 'ch_1',
    attempts_allowed: 3,
    attempts_used: 1,
    required_passed: 2,
    required_total: 3,
    status: 'OPEN',
    expires_at: new Date('2026-11-23T12:00:00.000Z'),
  };

  const signals: SignalQuestion[] = [
    { id: 'sig_b', question: 'What colour is the strap?', hint: 'Not black', kind: 'CHOICE', position: 1 },
    { id: 'sig_a', question: 'Where was it bought?', hint: null, kind: 'TEXT', position: 0 },
  ];

  it('returns only id/questions/hints/status/attempts/expiry, sorted by position', () => {
    const view = buildChallengeView(challenge, signals);
    expect(Object.keys(view).sort()).toEqual([
      'attemptsAllowed',
      'attemptsLeft',
      'expiresAt',
      'id',
      'questions',
      'requiredPassed',
      'requiredTotal',
      'status',
    ]);
    expect(view.attemptsLeft).toBe(2);
    expect(view.attemptsAllowed).toBe(3);
    expect(view.status).toBe('OPEN');
    expect(view.expiresAt).toBe('2026-11-23T12:00:00.000Z');
    expect(view.requiredPassed).toBe(2);
    expect(view.requiredTotal).toBe(3);
    expect(view.questions.map((q) => q.id)).toEqual(['sig_a', 'sig_b']);
    for (const q of view.questions) {
      expect(Object.keys(q).sort()).toEqual(['hint', 'id', 'kind', 'question']);
    }
    const serialized = JSON.stringify(view);
    expect(serialized).not.toMatch(/answer_hash|answer_salt|answer:/i);
  });
});

describe('claim schemas', () => {
  it('rejects a claim with neither evidence text nor items', () => {
    const result = createClaimSchema.safeParse({ reportPublicId: 'rep_abc123' });
    expect(result.success).toBe(false);
  });

  it('accepts a claim with evidence text', () => {
    const result = createClaimSchema.safeParse({
      reportPublicId: 'rep_abc123',
      evidenceText: 'Has a scratch on the lid.',
    });
    expect(result.success).toBe(true);
  });

  it('requires a reason to reject a claim', () => {
    expect(decisionSchema.safeParse({ decision: 'REJECTED' }).success).toBe(false);
    expect(
      decisionSchema.safeParse({ decision: 'REJECTED', reason: 'Item does not match.' }).success,
    ).toBe(true);
  });

  it('requires a written reason for any admin override', () => {
    expect(decisionSchema.safeParse({ decision: 'APPROVED', adminOverride: true }).success).toBe(false);
    expect(
      decisionSchema.safeParse({ decision: 'APPROVED', adminOverride: true, reason: 'Verified by phone.' })
        .success,
    ).toBe(true);
  });
});
