/**
 * Reputation awards (Trust Integrity, CONTRACT §6).
 *
 * Points come ONLY from verified outcomes, never from merely creating a
 * report, and never carry financial value. Every award is idempotent thanks
 * to the partial uniqueness of `reputation_events`, so replaying a decision
 * can never double-award.
 */
import { gradeFor } from '../auth/auth.service.js';
import { query, queryOne } from '../../db/pool.js';

export type ReputationKind =
  | 'verified_return'
  | 'useful_report'
  | 'claim_approved'
  | 'claim_withdrawn'
  | 'claim_rejected_verification'
  | 'claim_rejected_dispute'
  | 'abuse_upheld';

const REPUTATION_FLOOR = -100;
const REPUTATION_CAP = 1000;

/**
 * Insert a reputation event (idempotent) and recompute the user's total.
 * Returns true only when a new event was actually written.
 */
export async function awardReputation(
  userId: string,
  kind: ReputationKind,
  points: number,
  reason: string,
  sourceType: string | null,
  sourceId: string | null,
): Promise<boolean> {
  if (!userId) return false;

  const inserted = await queryOne<{ id: string }>(
    `INSERT INTO reputation_events (user_id, kind, points, reason, source_type, source_id)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (user_id, kind, coalesce(source_type, ''), coalesce(source_id, ''))
     DO NOTHING
     RETURNING id`,
    [userId, kind, points, reason, sourceType, sourceId],
  );
  if (!inserted) return false;

  const total = await queryOne<{ total: string }>(
    `SELECT COALESCE(sum(points), 0)::text AS total FROM reputation_events WHERE user_id = $1`,
    [userId],
  );
  const sum = Number(total?.total ?? 0);
  const clamped = Math.min(REPUTATION_CAP, Math.max(REPUTATION_FLOOR, Number.isFinite(sum) ? sum : 0));

  await query(
    `UPDATE users
        SET reputation = $2,
            reputation_grade = $3
      WHERE id = $1`,
    [userId, clamped, gradeFor(clamped)],
  );
  return true;
}
