import { query, queryOne } from '../../db/pool.js';
import { writeAudit } from '../../lib/audit.js';
import { badRequest } from '../../lib/errors.js';
import { notifyMany } from '../notifications/notify.js';
import type { AbuseInput } from './admin.schemas.js';

export interface AbuseView {
  id: string;
  targetType: string;
  targetId: string;
  reason: string;
  details: string | null;
  status: string;
  createdAt: string;
}

/**
 * File an abuse report and fan it out to every admin. The reporter's identity
 * stays server-side; admins see it through the admin console only.
 */
export async function fileAbuse(reporterId: string, input: AbuseInput): Promise<AbuseView> {
  if (input.targetType === 'user' && input.targetId === reporterId) {
    throw badRequest('You cannot report yourself.');
  }

  const row = await queryOne<{
    id: string;
    target_type: string;
    target_id: string;
    reason: string;
    details: string | null;
    status: string;
    created_at: Date;
  }>(
    `INSERT INTO abuse_reports (reporter_id, target_type, target_id, reason, details, status)
     VALUES ($1, $2, $3, $4, $5, 'OPEN')
     RETURNING id, target_type, target_id, reason, details, status, created_at`,
    [reporterId, input.targetType, input.targetId, input.reason, input.details ?? null],
  );
  if (!row) throw badRequest('Could not submit the report.');

  const admins = await query<{ id: string }>(
    `SELECT id FROM users WHERE role = 'admin' AND deleted_at IS NULL`,
  );
  await notifyMany(
    admins.map((a) => a.id),
    'admin_escalation',
    'New abuse report',
    'A new abuse report is waiting in the moderation queue.',
    '/admin/abuse',
    { abuseId: row.id, reason: row.reason },
  );

  await writeAudit({
    action: 'abuse.filed',
    actorId: reporterId,
    entityType: input.targetType,
    entityId: input.targetId,
    metadata: { abuseId: row.id, reason: row.reason },
  });

  return {
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    details: row.details,
    status: row.status,
    createdAt: row.created_at.toISOString(),
  };
}

export interface OwnFlagView {
  id: string;
  targetType: string;
  targetId: string;
  status: string;
  reason: string;
  hint: string;
  createdAt: string;
}

const HINT =
  'Your report is queued for a routine review. This is not an accusation.';

/**
 * Open flags raised against the caller's own content, phrased honestly.
 * Flags belonging to anyone else are never returned — the WHERE clause is
 * derived from ownership, not from a client-supplied id.
 */
export async function listOwnFlags(userId: string): Promise<OwnFlagView[]> {
  const rows = await query<{
    id: string;
    target_type: string;
    target_id: string;
    status: string;
    reason: string;
    created_at: Date;
  }>(
    `SELECT f.id, f.target_type, f.target_id, f.status, f.reason, f.created_at
       FROM suspicion_flags f
      WHERE f.status = 'OPEN'
        AND (
          (f.target_type = 'report' AND f.target_id IN (
             SELECT public_id FROM item_reports WHERE owner_user_id = $1
             UNION SELECT id::text FROM item_reports WHERE owner_user_id = $1))
          OR (f.target_type = 'claim' AND f.target_id IN (
             SELECT public_id FROM claims WHERE claimant_id = $1
             UNION SELECT id::text FROM claims WHERE claimant_id = $1))
          OR (f.target_type = 'user' AND f.target_id = $1::text)
        )
      ORDER BY f.created_at DESC
      LIMIT 50`,
    [userId],
  );
  return rows.map((row) => ({
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    status: row.status,
    reason: row.reason,
    hint: HINT,
    createdAt: row.created_at.toISOString(),
  }));
}
