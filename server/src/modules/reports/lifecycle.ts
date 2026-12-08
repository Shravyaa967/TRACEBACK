import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { query, queryOne } from '../../db/pool.js';

export type ReportStatus =
  | 'DRAFT'
  | 'ACTIVE'
  | 'MATCH_FOUND'
  | 'CLAIM_PENDING'
  | 'UNDER_VERIFICATION'
  | 'CLAIM_APPROVED'
  | 'CLAIM_REJECTED'
  | 'HANDOVER_PENDING'
  | 'RECOVERED'
  | 'EXPIRED'
  | 'ARCHIVED'
  | 'DISPUTED';

/**
 * The complete, authoritative report state machine.
 * If a transition is not listed here it is illegal — the database CHECK
 * constraint is the backstop, this function is the policy layer.
 */
export const REPORT_TRANSITIONS: Record<ReportStatus, ReportStatus[]> = {
  DRAFT: ['ACTIVE', 'ARCHIVED'],
  ACTIVE: ['MATCH_FOUND', 'CLAIM_PENDING', 'UNDER_VERIFICATION', 'CLAIM_REJECTED', 'EXPIRED', 'ARCHIVED'],
  MATCH_FOUND: ['CLAIM_PENDING', 'ACTIVE', 'ARCHIVED', 'EXPIRED'],
  CLAIM_PENDING: ['UNDER_VERIFICATION', 'CLAIM_APPROVED', 'CLAIM_REJECTED', 'DISPUTED', 'ACTIVE'],
  UNDER_VERIFICATION: ['CLAIM_APPROVED', 'CLAIM_REJECTED', 'DISPUTED', 'CLAIM_PENDING'],
  CLAIM_APPROVED: ['HANDOVER_PENDING', 'DISPUTED'],
  CLAIM_REJECTED: ['ACTIVE', 'CLAIM_PENDING', 'ARCHIVED'],
  HANDOVER_PENDING: ['RECOVERED', 'DISPUTED', 'CLAIM_APPROVED'],
  RECOVERED: ['ARCHIVED'],
  EXPIRED: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: ['ACTIVE'],
  DISPUTED: ['CLAIM_APPROVED', 'CLAIM_REJECTED', 'CLAIM_PENDING', 'ARCHIVED'],
};

/** Statuses a regular owner may move the report to manually. */
const OWNER_ALLOWED: ReportStatus[] = ['ACTIVE', 'ARCHIVED', 'EXPIRED'];

export function canTransition(from: ReportStatus, to: ReportStatus): boolean {
  if (from === to) return false;
  return (REPORT_TRANSITIONS[from] ?? []).includes(to);
}

/** Return the legal next statuses from `from` for UI affordances. */
export function allowedNext(from: ReportStatus): ReportStatus[] {
  return REPORT_TRANSITIONS[from] ?? [];
}

export function assertTransition(
  from: ReportStatus,
  to: ReportStatus,
  actorRole: string,
): void {
  if (!canTransition(from, to)) {
    throw badRequest(
      `"${from}" cannot move to "${to}". Allowed next states: ${(REPORT_TRANSITIONS[from] ?? []).join(', ') || 'none'}.`,
    );
  }
  if (actorRole === 'user' && !OWNER_ALLOWED.includes(to)) {
    throw forbidden(
      `Only a moderator can move a report to "${to}". You may set it to ${OWNER_ALLOWED.join(', ')}.`,
    );
  }
}

export interface TransitionResult {
  from: ReportStatus;
  to: ReportStatus;
  historyId: string;
}

/**
 * Validate first (under a row lock), then apply. Using a single statement with
 * `FOR UPDATE` guarantees two concurrent decisions on the same report cannot
 * both observe the same `from` state.
 */
export async function applyTransition(input: {
  reportId: string;
  to: ReportStatus;
  actorId: string;
  actorRole: string;
  reason?: string | null;
}): Promise<TransitionResult> {
  const { reportId, to, actorId, actorRole, reason = null } = input;

  const result = await queryOne<{ from: ReportStatus; owner_user_id: string }>(
    `WITH locked AS (
       SELECT id, status, owner_user_id FROM item_reports WHERE id = $1 FOR UPDATE
     )
     SELECT status AS from, owner_user_id FROM locked`,
    [reportId],
  );
  if (!result) throw notFound('Report not found.');

  assertTransition(result.from, to, actorRole);

  if (actorRole === 'user' && result.owner_user_id !== actorId) {
    throw forbidden('You do not own this report.');
  }

  // `$2` is bound three times. PostgreSQL infers a type per parameter from the
  // first occurrence and then rejects conflicting inferences from later ones,
  // so every reuse carries an explicit `::report_status` cast.
  await query(
    `UPDATE item_reports
        SET status = $2::report_status,
            archived_at  = CASE WHEN $2::report_status = 'ARCHIVED'  THEN now() ELSE archived_at END,
            recovered_at = CASE WHEN $2::report_status = 'RECOVERED' THEN now() ELSE recovered_at END
      WHERE id = $1`,
    [reportId, to],
  );

  const history = await queryOne<{ id: string }>(
    `INSERT INTO report_status_history (report_id, from_status, to_status, actor_id, reason)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [reportId, result.from, to, actorId, reason],
  );

  return { from: result.from, to, historyId: history?.id ?? '' };
}
