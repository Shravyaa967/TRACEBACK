import { query } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { publish } from '../../realtime/hub.js';

export type NotificationKind =
  | 'match_found'
  | 'claim_submitted'
  | 'claim_decided'
  | 'verification_requested'
  | 'verification_result'
  | 'message_received'
  | 'handover_created'
  | 'handover_confirmed'
  | 'report_status'
  | 'report_expiring'
  | 'flag_raised'
  | 'abuse_resolved'
  | 'admin_escalation'
  | 'qr_scanned'
  | 'reputation_changed';

/**
 * Persist a notification for a user. Returns the created row id.
 * This is the single entry point used by every feature module so that
 * notification behaviour stays consistent and testable.
 *
 * Notifications are deliberately **never** deleted and **never** contain
 * private verification material or contact details.
 */
export async function notify(
  userId: string,
  kind: NotificationKind,
  title: string,
  body: string,
  link?: string | null,
  payload?: Record<string, unknown>,
): Promise<string | null> {
  if (!userId) return null;
  try {
    const rows = await query<{ id: string }>(
      `INSERT INTO notifications (user_id, kind, title, body, link, payload)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)
       RETURNING id`,
      [userId, kind, title.slice(0, 160), body.slice(0, 1000), link ?? null, JSON.stringify(payload ?? {})],
    );
    const id = rows[0]?.id ?? null;
    if (id) {
      // Wake any live SSE stream for this user. Fire-and-forget: the row is
      // already durable, so a closed stream must not turn success into a
      // reported failure — the client's fallback is a refetch on focus.
      publish(userId, 'notification', { id, kind, title: title.slice(0, 160), link: link ?? null });
    }
    return id;
  } catch (err) {
    logger.error('notification insert failed', {
      kind,
      message: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

/** Fan a notification out to several users at once. */
export async function notifyMany(
  userIds: string[],
  kind: NotificationKind,
  title: string,
  body: string,
  link?: string | null,
  payload?: Record<string, unknown>,
): Promise<void> {
  await Promise.all(userIds.map((id) => notify(id, kind, title, body, link, payload)));
}
