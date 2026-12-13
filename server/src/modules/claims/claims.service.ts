/**
 * Claims lifecycle (CONTRACT §2.6): filing, evidence, secret-signal
 * verification, risk scoring and human decisions.
 *
 * Hard rules honoured here:
 *  * claims target `found` reports only, never your own;
 *  * every status change goes through `applyClaimTransition()` / `applyTransition()`;
 *  * answers never leave this server — only question metadata is exposed;
 *  * risk only orders the review queue, it never auto-rejects.
 */
import { query, queryOne, withTransaction } from '../../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { writeAudit } from '../../lib/audit.js';
import { publicId as newPublicId, verifyAnswer } from '../../lib/crypto.js';
import { buildPagination, clampLimit, clampPage, offset } from '../../lib/pagination.js';
import { gradeFor } from '../auth/auth.service.js';
import { notify, notifyMany } from '../notifications/notify.js';
import { notifyGuestReporter } from '../reports/guestNotify.js';
import { applyTransition, canTransition, type ReportStatus } from '../reports/lifecycle.js';
import { env } from '../../config/env.js';
import {
  allowedClaimNextFor,
  applyClaimTransition,
  canClaimTransition,
  type ClaimStatus,
  type Party,
} from './claimLifecycle.js';
import type {
  CreateClaimInput,
  DecisionInput,
  DisputeClaimInput,
  ListClaimsQuery,
  UpdateClaimInput,
} from './claims.schemas.js';
import {
  buildChallengeView,
  CHALLENGE_ATTEMPTS_ALLOWED,
  CHALLENGE_TTL_HOURS,
  isChallengeExpired,
  requiredPassedFor,
  resolveChallengeOutcome,
  verificationScoreFor,
  type ChallengeRow,
  type ChallengeView,
  type SignalQuestion,
} from './verification.js';
import { awardReputation } from './reputation.js';

/* ── Row + view types ───────────────────────────────────────────────────── */

interface ClaimJoinRow {
  id: string;
  public_id: string;
  report_id: string;
  match_id: string | null;
  claimant_id: string;
  status: ClaimStatus;
  evidence_text: string | null;
  risk_score: number;
  risk_reasons: unknown;
  verification_score: number;
  decision_reason: string | null;
  decided_at: Date | null;
  withdrawn_at: Date | null;
  created_at: Date;
  updated_at: Date;
  report_public_id: string;
  report_title: string;
  report_type: 'lost' | 'found';
  report_owner_id: string;
  report_status: ReportStatus;
  report_created_at: Date;
  claimant_name: string;
  claimant_reputation: number;
  claimant_created_at: Date;
}

export interface RiskReason {
  factor: string;
  points: number;
  detail: string;
}

export interface ClaimView {
  publicId: string;
  matchId: string | null;
  status: ClaimStatus;
  evidenceText: string | null;
  riskScore: number;
  riskReasons: RiskReason[];
  verificationScore: number;
  decisionReason: string | null;
  decidedAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
  updatedAt: string;
  claimant: { displayName: string; reputation: number; reputationGrade: string };
  report: { publicId: string; title: string; type: 'lost' | 'found' };
  /**
   * Who is looking at this claim. The client drives every party-specific
   * affordance from these two flags — answering the challenge, submitting,
   * deciding — so omitting them would silently disable the whole flow.
   */
  isClaimant: boolean;
  isHolder: boolean;
  /**
   * Transitions this viewer may request from the current status. Derived from
   * the same state machine the API enforces, so a button is only ever offered
   * when the server would accept it.
   */
  allowedNext: ClaimStatus[];
}

const CLAIM_SELECT = `
  SELECT c.id, c.public_id, c.report_id, c.match_id, c.claimant_id, c.status,
         c.evidence_text, c.risk_score, c.risk_reasons, c.verification_score,
         c.decision_reason, c.decided_at, c.withdrawn_at, c.created_at, c.updated_at,
         r.public_id  AS report_public_id,
         r.title      AS report_title,
         r.type       AS report_type,
         r.owner_user_id AS report_owner_id,
         r.status     AS report_status,
         r.created_at AS report_created_at,
         u.display_name AS claimant_name,
         u.reputation   AS claimant_reputation,
         u.created_at   AS claimant_created_at
    FROM claims c
    JOIN item_reports r ON r.id = c.report_id
    JOIN users u ON u.id = c.claimant_id`;

const iso = (v: Date | string | null): string | null => {
  if (v === null) return null;
  return v instanceof Date ? v.toISOString() : new Date(v).toISOString();
};

function parseRiskReasons(value: unknown): RiskReason[] {
  if (Array.isArray(value)) return value as RiskReason[];
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as RiskReason[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

function claimView(row: ClaimJoinRow, actorId: string): ClaimView {
  return {
    publicId: row.public_id,
    matchId: row.match_id,
    status: row.status,
    evidenceText: row.evidence_text,
    riskScore: row.risk_score,
    riskReasons: parseRiskReasons(row.risk_reasons),
    verificationScore: row.verification_score,
    decisionReason: row.decision_reason,
    decidedAt: iso(row.decided_at),
    withdrawnAt: iso(row.withdrawn_at),
    createdAt: iso(row.created_at) as string,
    updatedAt: iso(row.updated_at) as string,
    claimant: {
      displayName: row.claimant_name,
      reputation: row.claimant_reputation,
      reputationGrade: gradeFor(row.claimant_reputation),
    },
    report: { publicId: row.report_public_id, title: row.report_title, type: row.report_type },
    isClaimant: row.claimant_id === actorId,
    isHolder: row.report_owner_id === actorId,
    allowedNext: allowedClaimNextFor(row.status, viewerParty(row, actorId)),
  };
}

/** Which side of the claim the viewer is on — a bystander is treated as staff. */
function viewerParty(row: ClaimJoinRow, actorId: string): Party {
  if (row.claimant_id === actorId) return 'claimant';
  if (row.report_owner_id === actorId) return 'holder';
  return 'admin';
}

async function loadClaimRow(publicId: string): Promise<ClaimJoinRow> {
  const row = await queryOne<ClaimJoinRow>(`${CLAIM_SELECT} WHERE c.public_id = $1`, [publicId]);
  if (!row) throw notFound('Claim not found.');
  return row;
}

function assertClaimant(row: ClaimJoinRow, userId: string): void {
  if (row.claimant_id !== userId) throw forbidden('Only the claimant may do that.');
}

function isStaff(role: string): boolean {
  return role === 'admin' || role === 'moderator';
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === '23505';
}

/* ── Risk scoring (explainable, never auto-rejects) ─────────────────────── */

export interface RiskInput {
  claimCreatedAt: Date;
  reportCreatedAt: Date;
  evidenceText: string | null;
  claimant: { createdAt: Date; reputation: number; rejectedClaims: number };
}

export interface RiskAssessment {
  score: number;
  reasons: RiskReason[];
}

const MS_PER_DAY = 86_400_000;
const NEW_ACCOUNT_DAYS = 3;
const SPEED_FILING_MS = 2 * 60 * 1000;

/**
 * Explainable fraud/risk indicators, 0-100 (higher = riskier).
 * Pure function — the numbers are only ever used to order a human's queue.
 */
export function computeClaimRisk(input: RiskInput): RiskAssessment {
  const reasons: RiskReason[] = [];

  const accountAgeMs = input.claimCreatedAt.getTime() - input.claimant.createdAt.getTime();
  if (accountAgeMs < NEW_ACCOUNT_DAYS * MS_PER_DAY) {
    reasons.push({
      factor: 'new_account',
      points: 25,
      detail: `Claimant account is less than ${NEW_ACCOUNT_DAYS} days old.`,
    });
  }

  if (input.claimant.rejectedClaims >= 3) {
    reasons.push({
      factor: 'repeated_rejections',
      points: 30,
      detail: `Claimant has ${input.claimant.rejectedClaims} previously rejected claims.`,
    });
  }

  const filingDelayMs = input.claimCreatedAt.getTime() - input.reportCreatedAt.getTime();
  if (filingDelayMs <= SPEED_FILING_MS) {
    reasons.push({
      factor: 'instant_filing',
      points: 15,
      detail: 'Claim was filed within 2 minutes of the report going public.',
    });
  }

  if (!input.evidenceText?.trim()) {
    reasons.push({ factor: 'no_evidence_text', points: 10, detail: 'No evidence text was provided.' });
  }

  if (input.claimant.reputation < 0) {
    reasons.push({
      factor: 'negative_reputation',
      points: 20,
      detail: `Claimant reputation is ${input.claimant.reputation}.`,
    });
  }

  const score = Math.min(100, reasons.reduce((sum, r) => sum + r.points, 0));
  return { score, reasons };
}

async function assessClaimRisk(
  claimantId: string,
  claimCreatedAt: Date,
  evidenceText: string | null,
  reportCreatedAt: Date,
): Promise<RiskAssessment> {
  const user = await queryOne<{ created_at: Date; reputation: number }>(
    'SELECT created_at, reputation FROM users WHERE id = $1',
    [claimantId],
  );
  const rejections = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM claims WHERE claimant_id = $1 AND status = 'REJECTED'`,
    [claimantId],
  );
  return computeClaimRisk({
    claimCreatedAt,
    reportCreatedAt,
    evidenceText,
    claimant: {
      createdAt: user?.created_at ?? claimCreatedAt,
      reputation: user?.reputation ?? 0,
      rejectedClaims: Number(rejections?.n ?? 0),
    },
  });
}

/* ── Evidence helpers ───────────────────────────────────────────────────── */

interface EvidenceRow {
  id: string;
  kind: string;
  body: string | null;
  image_id: string | null;
  created_at: Date;
}

async function insertEvidence(
  claimId: string,
  items: Array<{ kind: string; body?: string }> | undefined,
): Promise<void> {
  if (!items?.length) return;
  for (const item of items) {
    await query(
      `INSERT INTO claim_evidence (claim_id, kind, body) VALUES ($1, $2, $3)`,
      [claimId, item.kind, item.body ?? null],
    );
  }
}

async function loadEvidence(claimId: string): Promise<Array<{
  id: string;
  kind: string;
  body: string | null;
  createdAt: string;
}>> {
  const rows = await query<EvidenceRow>(
    'SELECT id, kind, body, image_id, created_at FROM claim_evidence WHERE claim_id = $1 ORDER BY created_at ASC, id ASC',
    [claimId],
  );
  return rows.map((r) => ({ id: r.id, kind: r.kind, body: r.body, createdAt: iso(r.created_at) as string }));
}

/* ── Filing ─────────────────────────────────────────────────────────────── */

interface ReportCoreRow {
  id: string;
  public_id: string;
  owner_user_id: string;
  type: 'lost' | 'found';
  status: ReportStatus;
  title: string;
  created_at: Date;
}

export async function createClaim(actorId: string, input: CreateClaimInput): Promise<ClaimView> {
  const report = await queryOne<ReportCoreRow>(
    `SELECT id, public_id, owner_user_id, type, status, title, created_at
       FROM item_reports WHERE public_id = $1`,
    [input.reportPublicId],
  );
  if (!report) throw notFound('Report not found.');

  if (report.type !== 'found') {
    throw badRequest('You can only claim an item that somebody else has found (a found report).');
  }
  if (report.owner_user_id === actorId) {
    throw badRequest('You cannot claim your own found report.');
  }

  if (input.matchId) {
    const match = await queryOne<{ lost_report_id: string; found_report_id: string }>(
      'SELECT lost_report_id, found_report_id FROM matches WHERE id = $1',
      [input.matchId],
    );
    if (!match || (match.lost_report_id !== report.id && match.found_report_id !== report.id)) {
      throw badRequest('That match does not involve this report.');
    }
  }

  const claimCreatedAt = new Date();
  const risk = await assessClaimRisk(actorId, claimCreatedAt, input.evidenceText ?? null, report.created_at);
  const publicId = newPublicId('clm');

  let claimId: string;
  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO claims (public_id, report_id, match_id, claimant_id, status, evidence_text, risk_score, risk_reasons, created_at)
       VALUES ($1, $2, $3, $4, 'DRAFT', $5, $6, $7::jsonb, $8)
       RETURNING id`,
      [
        publicId,
        report.id,
        input.matchId ?? null,
        actorId,
        input.evidenceText ?? null,
        risk.score,
        JSON.stringify(risk.reasons),
        claimCreatedAt,
      ],
    );
    if (!row) throw badRequest('Could not create the claim.');
    claimId = row.id;
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict('You have already claimed this item.');
    throw err;
  }

  await insertEvidence(claimId, input.evidence);

  // Move the report into CLAIM_PENDING when its state machine allows it —
  // never break the claim flow if it does not.
  if (canTransition(report.status, 'CLAIM_PENDING')) {
    await applyTransition({
      reportId: report.id,
      to: 'CLAIM_PENDING',
      actorId,
      actorRole: 'system',
      reason: 'A claim was filed against this report.',
    });
  }

  await writeAudit({
    actorId,
    action: 'claim.created',
    entityType: 'claim',
    entityId: claimId,
    metadata: { reportPublicId: report.public_id, riskScore: risk.score },
  });

  // Guest reporters (CHG-012) have no dashboard to see this — email them so a
  // claim against a report filed without an account never dead-ends. No-op for
  // reports that have a registered owner (or a guest who left no address).
  await notifyGuestReporter(
    report.id,
    `Someone claims "${report.title}"`,
    `A claim was filed against the report you filed on TraceBack without an account.\n\n` +
      `Report: ${env.CLIENT_URL}/reports/${report.public_id}\n\n` +
      `Go to ${env.CLIENT_URL}/track and enter your recovery code to review the claim ` +
      `(approve, reject, or message the claimant). If you no longer have the code, ` +
      `nobody — not even TraceBack — can link this report to you.`,
  );

  return getClaimView(publicId, actorId);
}

async function getClaimView(publicId: string, actorId: string): Promise<ClaimView> {
  return claimView(await loadClaimRow(publicId), actorId);
}

/* ── Detail / listing ───────────────────────────────────────────────────── */

export interface ClaimDetail {
  claim: ClaimView;
  evidence: Awaited<ReturnType<typeof loadEvidence>>;
  challenge: ChallengeView | null;
  handover: HandoverSummary | null;
}

export interface HandoverSummary {
  publicId: string;
  claimPublicId: string;
  status: string;
  attemptsLeft: number;
  expiresAt: string;
  meetingPlace: string | null;
  meetingAt: string | null;
  claimantConfirmedAt: string | null;
  holderConfirmedAt: string | null;
  createdAt: string;
  completedAt: string | null;
}

export async function getClaimDetail(actorId: string, role: string, publicId: string): Promise<ClaimDetail> {
  const row = await loadClaimRow(publicId);
  if (row.claimant_id !== actorId && row.report_owner_id !== actorId && !isStaff(role)) {
    throw forbidden('Only the claimant or the report owner may view this claim.');
  }
  return {
    claim: claimView(row, actorId),
    evidence: await loadEvidence(row.id),
    challenge: await loadChallengeView(row),
    handover: await loadHandoverSummary(row.id),
  };
}

async function loadChallengeView(row: ClaimJoinRow): Promise<ChallengeView | null> {
  const challenge = await queryOne<ChallengeRow>(
    `SELECT id, attempts_allowed, attempts_used, required_passed, required_total, status, expires_at
       FROM verification_challenges WHERE claim_id = $1 ORDER BY created_at DESC LIMIT 1`,
    [row.id],
  );
  if (!challenge) return null;
  const signals = await query<SignalQuestion & { position: number }>(
    `SELECT id, question, hint, kind, position
       FROM secret_signals WHERE report_id = $1 ORDER BY position ASC`,
    [row.report_id],
  );
  return buildChallengeView(challenge, signals);
}

async function loadHandoverSummary(claimId: string): Promise<HandoverSummary | null> {
  const row = await queryOne<{
    public_id: string;
    status: string;
    attempts_used: number;
    attempts_allowed: number;
    expires_at: Date;
    meeting_place: string | null;
    meeting_at: Date | null;
    claimant_confirmed_at: Date | null;
    holder_confirmed_at: Date | null;
    created_at: Date;
    completed_at: Date | null;
  }>(
    `SELECT h.public_id, h.status, h.attempts_used, h.attempts_allowed, h.expires_at,
            h.meeting_place, h.meeting_at, h.claimant_confirmed_at, h.holder_confirmed_at,
            h.created_at, h.completed_at
       FROM handovers h
      WHERE h.claim_id = $1
      ORDER BY h.created_at DESC
      LIMIT 1`,
    [claimId],
  );
  if (!row) return null;
  const claim = await queryOne<{ public_id: string }>(`SELECT public_id FROM claims WHERE id = $1`, [claimId]);
  return {
    publicId: row.public_id,
    claimPublicId: claim?.public_id ?? '',
    status: row.status,
    attemptsLeft: Math.max(0, row.attempts_allowed - row.attempts_used),
    expiresAt: iso(row.expires_at) as string,
    meetingPlace: row.meeting_place,
    meetingAt: iso(row.meeting_at),
    claimantConfirmedAt: iso(row.claimant_confirmed_at),
    holderConfirmedAt: iso(row.holder_confirmed_at),
    createdAt: iso(row.created_at) as string,
    completedAt: iso(row.completed_at),
  };
}

export async function listClaims(
  actorId: string,
  role: string,
  query_: ListClaimsQuery,
): Promise<{ claims: ClaimView[]; pagination: { page: number; limit: number; total: number; pages: number } }> {
  const page = clampPage(query_.page);
  const limit = clampLimit(query_.limit);

  let where: string;
  const params: unknown[] = [];
  if (query_.scope === 'mine') {
    params.push(actorId);
    where = `c.claimant_id = $1`;
  } else if (query_.scope === 'on_reports') {
    params.push(actorId);
    where = `r.owner_user_id = $1`;
  } else {
    if (!isStaff(role)) throw forbidden('Only moderators may list every claim.');
    where = 'TRUE';
  }

  const countRows = await query<{ n: string }>(
    `SELECT count(*)::text AS n FROM claims c JOIN item_reports r ON r.id = c.report_id WHERE ${where}`,
    params,
  );
  const total = Number(countRows[0]?.n ?? 0);

  params.push(limit, offset(page, limit));
  const rows = await query<ClaimJoinRow>(
    `${CLAIM_SELECT} WHERE ${where} ORDER BY c.created_at DESC, c.id ASC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return {
    claims: rows.map((row) => claimView(row, actorId)),
    pagination: buildPagination(page, limit, total),
  };
}

/* ── Evidence updates ───────────────────────────────────────────────────── */

export async function updateClaim(
  actorId: string,
  publicId: string,
  patch: UpdateClaimInput,
): Promise<ClaimView> {
  const row = await loadClaimRow(publicId);
  assertClaimant(row, actorId);
  if (row.status !== 'DRAFT') {
    throw badRequest('Evidence can only be edited before the claim is submitted.');
  }
  if (patch.evidenceText !== undefined) {
    await query('UPDATE claims SET evidence_text = $2 WHERE id = $1', [row.id, patch.evidenceText]);
  }
  await insertEvidence(row.id, patch.evidence);
  return getClaimView(publicId, actorId);
}

export async function addEvidence(
  actorId: string,
  publicId: string,
  items: Array<{ kind: string; body?: string }>,
): Promise<Awaited<ReturnType<typeof loadEvidence>>> {
  const row = await loadClaimRow(publicId);
  assertClaimant(row, actorId);
  const terminal: ClaimStatus[] = ['APPROVED', 'REJECTED', 'WITHDRAWN', 'CLOSED'];
  if (terminal.includes(row.status)) {
    throw badRequest(`Evidence can no longer be added to a ${row.status} claim.`);
  }
  await insertEvidence(row.id, items);
  return loadEvidence(row.id);
}

/* ── Submit + challenge creation ────────────────────────────────────────── */

interface SignalRow extends SignalQuestion {
  is_required: boolean;
}

export async function submitClaim(actorId: string, publicId: string): Promise<ClaimView> {
  const row = await loadClaimRow(publicId);
  assertClaimant(row, actorId);

  await applyClaimTransition({ claimId: row.id, to: 'SUBMITTED', party: 'claimant', actorId });

  const signals = await query<SignalRow>(
    `SELECT id, question, hint, kind, position, is_required
       FROM secret_signals WHERE report_id = $1 ORDER BY position ASC`,
    [row.report_id],
  );
  const requiredTotal = signals.filter((s) => s.is_required).length;

  const existing = await queryOne<{ id: string }>(
    'SELECT id FROM verification_challenges WHERE claim_id = $1',
    [row.id],
  );
  if (!existing) {
    await query(
      `INSERT INTO verification_challenges
         (claim_id, report_id, attempts_allowed, required_passed, required_total, status, expires_at)
       VALUES ($1, $2, $3, $4, $5, 'OPEN', now() + interval '${CHALLENGE_TTL_HOURS} hours')`,
      [row.id, row.report_id, CHALLENGE_ATTEMPTS_ALLOWED, requiredPassedFor(requiredTotal), requiredTotal],
    );
  }

  await notify(
    row.report_owner_id,
    'claim_submitted',
    'A claim was submitted',
    `Somebody claims the item in your report “${row.report_title}”. Review the evidence.`,
    `/claims/${row.public_id}`,
    { claimPublicId: row.public_id },
  );
  if (requiredTotal > 0) {
    await notify(
      row.report_owner_id,
      'verification_requested',
      'Verification questions are waiting',
      `The claimant must answer your secret signals before you decide.`,
      `/claims/${row.public_id}`,
      { claimPublicId: row.public_id },
    );
  }

  await writeAudit({
    actorId,
    action: 'claim.submitted',
    entityType: 'claim',
    entityId: row.id,
    metadata: { reportPublicId: row.report_public_id, requiredSignals: requiredTotal },
  });

  return getClaimView(publicId, actorId);
}

export async function withdrawClaim(actorId: string, publicId: string): Promise<ClaimView> {
  const row = await loadClaimRow(publicId);
  assertClaimant(row, actorId);
  if (!canClaimTransition(row.status, 'WITHDRAWN')) {
    throw badRequest(`A claim in "${row.status}" cannot be withdrawn.`);
  }

  const priorStatus = row.status;
  await applyClaimTransition({ claimId: row.id, to: 'WITHDRAWN', party: 'claimant', actorId });

  // Good-faith withdrawal of a real (already submitted) claim earns a small
  // amount of trust; withdrawing a never-submitted draft earns nothing.
  const submittedStates: ClaimStatus[] = ['SUBMITTED', 'UNDER_REVIEW', 'VERIFICATION_PENDING', 'ESCALATED'];
  if (submittedStates.includes(priorStatus)) {
    await awardReputation(
      actorId,
      'claim_withdrawn',
      5,
      'Claim withdrawn in good faith before approval.',
      'claim',
      row.public_id,
    );
  }

  // If no other live claim remains, return the report to ACTIVE.
  const others = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM claims
      WHERE report_id = $1 AND id <> $2
        AND status::text NOT IN ('REJECTED', 'WITHDRAWN', 'CLOSED', 'APPROVED')`,
    [row.report_id, row.id],
  );
  if (Number(others?.n ?? 0) === 0 && canTransition(row.report_status, 'ACTIVE')) {
    await applyTransition({
      reportId: row.report_id,
      to: 'ACTIVE',
      actorId,
      actorRole: 'system',
      reason: 'The only claim was withdrawn.',
    });
  }

  await writeAudit({
    actorId,
    action: 'claim.withdrawn',
    entityType: 'claim',
    entityId: row.id,
    metadata: { priorStatus },
  });
  return getClaimView(publicId, actorId);
}

/* ── Challenge: read + answer ───────────────────────────────────────────── */

export async function getChallenge(
  actorId: string,
  publicId: string,
): Promise<ChallengeView & { questions: ChallengeView['questions'] }> {
  const row = await loadClaimRow(publicId);
  assertClaimant(row, actorId);
  const view = await loadChallengeView(row);
  if (!view) throw badRequest('No verification challenge exists for this claim yet. Submit the claim first.');
  return view;
}

export interface AnswerResult {
  passed: boolean;
  status: string;
  attemptsLeft: number;
  distinctPassed: number;
  requiredPassed: number;
  requiredTotal: number;
}

type AnswerTxResult =
  | { kind: 'expired' }
  | { kind: 'applied'; challenge: ChallengeRow; distinctPassed: number; claimStatus: ClaimStatus };

export async function answerChallenge(
  actorId: string,
  publicId: string,
  answers: Array<{ signalId: string; answer: string }>,
): Promise<{ challenge: ChallengeView; result: AnswerResult }> {
  const pre = await loadClaimRow(publicId);
  assertClaimant(pre, actorId);

  const txResult = await withTransaction(async (client) => {
    const claim = await client.query<{ id: string; report_id: string; status: ClaimStatus }>(
      `SELECT id, report_id, status FROM claims WHERE public_id = $1`,
      [publicId],
    );
    const claimRow = claim.rows[0];
    if (!claimRow) throw notFound('Claim not found.');

    const challengeRes = await client.query<ChallengeRow & { report_id: string }>(
      `SELECT id, report_id, attempts_allowed, attempts_used, required_passed, required_total, status, expires_at
         FROM verification_challenges WHERE claim_id = $1 FOR UPDATE`,
      [claimRow.id],
    );
    const challenge = challengeRes.rows[0];
    if (!challenge) {
      throw badRequest('No verification challenge exists for this claim yet. Submit the claim first.');
    }
    if (challenge.status !== 'OPEN') {
      throw badRequest(`This verification challenge is ${challenge.status} and can no longer accept answers.`);
    }
    if (isChallengeExpired(challenge.expires_at)) {
      await client.query(`UPDATE verification_challenges SET status = 'EXPIRED', closed_at = now() WHERE id = $1`, [
        challenge.id,
      ]);
      return { kind: 'expired' } as AnswerTxResult;
    }
    if (challenge.attempts_used >= challenge.attempts_allowed) {
      throw badRequest('No verification attempts remain on this challenge.');
    }

    const signalRes = await client.query<{ id: string; answer_hash: string; answer_salt: string }>(
      `SELECT id, answer_hash, answer_salt FROM secret_signals WHERE report_id = $1`,
      [challenge.report_id],
    );
    const signalsById = new Map(signalRes.rows.map((s) => [s.id, s]));

    // Validate every signal id BEFORE writing anything.
    for (const answer of answers) {
      if (!signalsById.has(answer.signalId)) {
        throw badRequest('One of the questions does not belong to this report.');
      }
    }

    for (const answer of answers) {
      const signal = signalsById.get(answer.signalId);
      if (!signal) continue;
      const passed = verifyAnswer(answer.answer, { hash: signal.answer_hash, salt: signal.answer_salt });
      // Only the pass/fail flag is stored — the submitted answer is discarded.
      await client.query(
        `INSERT INTO verification_attempts (challenge_id, signal_id, passed) VALUES ($1, $2, $3)`,
        [challenge.id, signal.id, passed],
      );
    }

    const passedRes = await client.query<{ n: string }>(
      `SELECT count(DISTINCT signal_id)::text AS n
         FROM verification_attempts WHERE challenge_id = $1 AND passed = TRUE`,
      [challenge.id],
    );
    const distinctPassed = Number(passedRes.rows[0]?.n ?? 0);
    const attemptsUsed = challenge.attempts_used + 1;

    const outcome = resolveChallengeOutcome({
      requiredPassed: challenge.required_passed,
      distinctPassed,
      attemptsUsed,
      attemptsAllowed: challenge.attempts_allowed,
    });

    await client.query(
      `UPDATE verification_challenges
          SET attempts_used = $2,
              status = $3,
              closed_at = CASE WHEN $3 IN ('PASSED', 'LOCKED') THEN now() ELSE closed_at END
        WHERE id = $1`,
      [challenge.id, attemptsUsed, outcome.status],
    );
    await client.query('UPDATE claims SET verification_score = $2 WHERE id = $1', [
      claimRow.id,
      verificationScoreFor(challenge.required_total, distinctPassed),
    ]);

    return {
      kind: 'applied',
      challenge: { ...challenge, attempts_used: attemptsUsed, status: outcome.status },
      distinctPassed,
      claimStatus: claimRow.status,
    } satisfies AnswerTxResult;
  });

  if (txResult.kind === 'expired') {
    if (canClaimTransition(pre.status, 'UNDER_REVIEW')) {
      await applyClaimTransition({
        claimId: pre.id,
        to: 'UNDER_REVIEW',
        party: 'system',
        actorId,
        reason: 'Verification challenge expired.',
      });
    }
    await writeAudit({
      actorId,
      action: 'verification.failed',
      entityType: 'claim',
      entityId: pre.id,
      metadata: { outcome: 'EXPIRED' },
    });
    throw badRequest('This verification challenge has expired. The report owner will review your claim manually.');
  }

  const { challenge, distinctPassed, claimStatus } = txResult;
  const outcome = resolveChallengeOutcome({
    requiredPassed: challenge.required_passed,
    distinctPassed,
    attemptsUsed: challenge.attempts_used,
    attemptsAllowed: challenge.attempts_allowed,
  });

  if (outcome.claimAction && canClaimTransition(claimStatus, outcome.claimAction)) {
    await applyClaimTransition({
      claimId: pre.id,
      to: outcome.claimAction,
      party: 'system',
      actorId,
      reason: outcome.status === 'PASSED' ? 'Secret-signal verification passed.' : 'Verification attempts exhausted.',
    });
  }

  await writeAudit({
    actorId,
    action: outcome.status === 'PASSED' ? 'verification.passed' : outcome.status === 'LOCKED' ? 'verification.failed' : 'verification.attempt',
    entityType: 'claim',
    entityId: pre.id,
    metadata: { outcome: outcome.status, distinctPassed, attemptsUsed: challenge.attempts_used },
  });

  if (outcome.status === 'PASSED') {
    await notify(
      pre.report_owner_id,
      'verification_result',
      'Verification passed',
      `The claimant answered enough secret signals for “${pre.report_title}”. You can now decide the claim.`,
      `/claims/${pre.public_id}`,
      { claimPublicId: pre.public_id },
    );
  } else if (outcome.status === 'LOCKED') {
    await notify(
      actorId,
      'verification_result',
      'Verification not passed',
      'You have used all verification attempts. The report owner will review your claim manually.',
      `/claims/${pre.public_id}`,
      { claimPublicId: pre.public_id },
    );
    await notify(
      pre.report_owner_id,
      'verification_result',
      'Verification attempts exhausted',
      `The claimant ran out of attempts for “${pre.report_title}”. Please review the claim manually.`,
      `/claims/${pre.public_id}`,
      { claimPublicId: pre.public_id },
    );
  }

  const view = await loadChallengeView(pre);
  if (!view) throw badRequest('Verification challenge disappeared unexpectedly.');
  return {
    challenge: view,
    result: {
      passed: outcome.status === 'PASSED',
      status: outcome.status,
      attemptsLeft: Math.max(0, challenge.attempts_allowed - challenge.attempts_used),
      distinctPassed,
      requiredPassed: challenge.required_passed,
      requiredTotal: challenge.required_total,
    },
  };
}

export async function getChallengeAttempts(
  actorId: string,
  role: string,
  publicId: string,
): Promise<Array<{ id: string; signalId: string | null; passed: boolean; createdAt: string }>> {
  const row = await loadClaimRow(publicId);
  if (row.report_owner_id !== actorId && !isStaff(role)) {
    throw forbidden('Only the report owner or a moderator may inspect verification attempts.');
  }
  const challenge = await queryOne<{ id: string }>(
    'SELECT id FROM verification_challenges WHERE claim_id = $1 ORDER BY created_at DESC LIMIT 1',
    [row.id],
  );
  if (!challenge) return [];
  const attempts = await query<{ id: string; signal_id: string | null; passed: boolean; created_at: Date }>(
    `SELECT id, signal_id, passed, created_at
       FROM verification_attempts WHERE challenge_id = $1 ORDER BY created_at DESC`,
    [challenge.id],
  );
  // Attempt rows carry only question ids and pass/fail — never answers.
  return attempts.map((a) => ({
    id: a.id,
    signalId: a.signal_id,
    passed: a.passed,
    createdAt: iso(a.created_at) as string,
  }));
}

/* ── Decisions ──────────────────────────────────────────────────────────── */

export interface DecisionResult {
  claim: ClaimView;
  otherClaimsRejected: number;
}

export async function decideClaim(
  actor: { id: string; role: string },
  publicId: string,
  body: DecisionInput,
): Promise<DecisionResult> {
  const row = await loadClaimRow(publicId);
  const staff = isStaff(actor.role);
  if (row.report_owner_id !== actor.id && !staff) {
    throw forbidden('Only the report owner or a moderator may decide this claim.');
  }

  if (body.decision === 'APPROVED') {
    const challenge = await queryOne<ChallengeRow>(
      `SELECT id, attempts_allowed, attempts_used, required_passed, required_total, status, expires_at
         FROM verification_challenges WHERE claim_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [row.id],
    );
    const challengeSatisfied =
      !challenge || challenge.required_total === 0 || challenge.status === 'PASSED';

    if (!challengeSatisfied) {
      if (body.adminOverride) {
        if (!staff || actor.role !== 'admin') {
          throw forbidden('Only an administrator may override a verification challenge.');
        }
      } else {
        throw badRequest(
          'This claim cannot be approved yet: the secret-signal challenge has not passed. ' +
            'Ask the claimant to complete verification, or use an administrator override with a written reason.',
        );
      }
    }
    if (body.adminOverride && !staff) {
      throw forbidden('Only an administrator may override a verification challenge.');
    }

    const party: Party = staff ? 'admin' : 'holder';
    await applyClaimTransition({
      claimId: row.id,
      to: 'APPROVED',
      party,
      actorId: actor.id,
      reason: body.reason ?? null,
    });

    if (canTransition(row.report_status, 'CLAIM_APPROVED')) {
      await applyTransition({
        reportId: row.report_id,
        to: 'CLAIM_APPROVED',
        actorId: actor.id,
        actorRole: staff ? actor.role : 'system',
        reason: 'Claim approved.',
      });
    }

    // Only AFTER approval: other live claims are rejected with a shared reason.
    const others = await query<{ id: string; status: ClaimStatus; claimant_id: string; public_id: string }>(
      'SELECT id, status, claimant_id, public_id FROM claims WHERE report_id = $1 AND id <> $2',
      [row.report_id, row.id],
    );
    let rejectedCount = 0;
    for (const other of others) {
      if (!canClaimTransition(other.status, 'REJECTED')) continue;
      await applyClaimTransition({
        claimId: other.id,
        to: 'REJECTED',
        party: staff ? 'admin' : 'holder',
        actorId: actor.id,
        reason: 'Another claim was approved.',
      });
      rejectedCount += 1;
      await notify(
        other.claimant_id,
        'claim_decided',
        'Claim not approved',
        'Another claim on this item was approved first, so yours was not.',
        `/claims/${other.public_id}`,
        { claimPublicId: other.public_id, decision: 'REJECTED' },
      );
    }

    await notify(
      row.claimant_id,
      'claim_decided',
      'Claim approved 🎉',
      `Your claim on “${row.report_title}” was approved. Arrange the handover to get your item back.`,
      `/claims/${row.public_id}`,
      { claimPublicId: row.public_id, decision: 'APPROVED' },
    );

    await awardReputation(
      row.claimant_id,
      'claim_approved',
      10,
      'Claim submitted in good faith and approved.',
      'claim',
      row.public_id,
    );

    await writeAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'claim.decided',
      entityType: 'claim',
      entityId: row.id,
      metadata: {
        decision: 'APPROVED',
        reportPublicId: row.report_public_id,
        adminOverride: Boolean(body.adminOverride),
        otherClaimsRejected: rejectedCount,
      },
    });
    return { claim: await getClaimView(publicId, actor.id), otherClaimsRejected: rejectedCount };
  }

  if (body.decision === 'REJECTED') {
    const reason = body.reason?.trim() ?? '';
    const challenge = await queryOne<{ status: string }>(
      'SELECT status FROM verification_challenges WHERE claim_id = $1 ORDER BY created_at DESC LIMIT 1',
      [row.id],
    );
    const verificationFailed = Boolean(challenge && ['LOCKED', 'FAILED', 'EXPIRED'].includes(challenge.status));
    const cameFromDispute = row.status === 'DISPUTED';

    await applyClaimTransition({
      claimId: row.id,
      to: 'REJECTED',
      party: staff ? 'admin' : 'holder',
      actorId: actor.id,
      reason,
    });

    if (canTransition(row.report_status, 'CLAIM_REJECTED')) {
      await applyTransition({
        reportId: row.report_id,
        to: 'CLAIM_REJECTED',
        actorId: actor.id,
        actorRole: staff ? actor.role : 'system',
        reason,
      });
    }

    if (cameFromDispute) {
      await awardReputation(
        row.claimant_id,
        'claim_rejected_dispute',
        -40,
        'Claim rejected after a dispute was upheld.',
        'claim',
        row.public_id,
      );
    } else if (verificationFailed) {
      await awardReputation(
        row.claimant_id,
        'claim_rejected_verification',
        -30,
        'Claim rejected after failed ownership verification.',
        'claim',
        row.public_id,
      );
    }

    await notify(
      row.claimant_id,
      'claim_decided',
      'Claim not approved',
      reason || `Your claim on “${row.report_title}” was not approved.`,
      `/claims/${row.public_id}`,
      { claimPublicId: row.public_id, decision: 'REJECTED' },
    );

    await writeAudit({
      actorId: actor.id,
      actorRole: actor.role,
      action: 'claim.decided',
      entityType: 'claim',
      entityId: row.id,
      metadata: {
        decision: 'REJECTED',
        reportPublicId: row.report_public_id,
        verificationFailed,
        cameFromDispute,
      },
    });
    return { claim: await getClaimView(publicId, actor.id), otherClaimsRejected: 0 };
  }

  // ESCALATED / UNDER_REVIEW
  const target: ClaimStatus = body.decision;
  await applyClaimTransition({
    claimId: row.id,
    to: target,
    party: staff ? 'admin' : 'holder',
    actorId: actor.id,
    reason: body.reason ?? null,
  });

  await notify(
    row.claimant_id,
    'claim_decided',
    target === 'ESCALATED' ? 'Claim escalated for review' : 'Claim under review',
    body.reason ?? `Your claim on “${row.report_title}” is now ${target === 'ESCALATED' ? 'escalated to moderators' : 'under review'}.`,
    `/claims/${row.public_id}`,
    { claimPublicId: row.public_id, decision: target },
  );

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'claim.decided',
    entityType: 'claim',
    entityId: row.id,
    metadata: { decision: target, reportPublicId: row.report_public_id },
  });
  return { claim: await getClaimView(publicId, actor.id), otherClaimsRejected: 0 };
}

/* ── Dispute ────────────────────────────────────────────────────────────── */

export async function disputeClaim(
  actor: { id: string; role: string },
  publicId: string,
  body: DisputeClaimInput,
): Promise<ClaimView> {
  const row = await loadClaimRow(publicId);
  const staff = isStaff(actor.role);
  const isClaimant = row.claimant_id === actor.id;
  const isHolder = row.report_owner_id === actor.id;
  if (!isClaimant && !isHolder && !staff) {
    throw forbidden('Only a party to this claim may dispute it.');
  }

  const party: Party = isClaimant ? 'claimant' : staff ? 'admin' : 'holder';
  await applyClaimTransition({
    claimId: row.id,
    to: 'DISPUTED',
    party,
    actorId: actor.id,
    reason: body.reason ?? null,
  });

  if (canTransition(row.report_status, 'DISPUTED')) {
    await applyTransition({
      reportId: row.report_id,
      to: 'DISPUTED',
      actorId: actor.id,
      actorRole: staff ? actor.role : 'system',
      reason: body.reason ?? 'Claim disputed.',
    });
  }

  const admins = await query<{ id: string }>(
    `SELECT id FROM users WHERE role IN ('admin', 'moderator') AND deleted_at IS NULL`,
  );
  await notifyMany(
    admins.map((a) => a.id),
    'admin_escalation',
    'Claim disputed',
    `A claim on “${row.report_title}” was disputed and needs review.`,
    `/claims/${row.public_id}`,
    { claimPublicId: row.public_id },
  );

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'claim.disputed',
    entityType: 'claim',
    entityId: row.id,
    metadata: { reportPublicId: row.report_public_id, hasReason: Boolean(body.reason) },
  });

  return getClaimView(publicId, actor.id);
}
