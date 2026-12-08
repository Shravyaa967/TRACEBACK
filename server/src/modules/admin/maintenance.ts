import { env } from '../../config/env.js';
import { query } from '../../db/pool.js';
import { logger } from '../../lib/logger.js';
import { applyTransition } from '../reports/lifecycle.js';
import { notify } from '../notifications/notify.js';

/**
 * `report_status_history.actor_id` is a nullable FK to `users`, so a system run
 * has no human actor. The lifecycle helper types it as a string; at runtime it
 * is written as NULL, which is exactly what we want.
 */
const SYSTEM_ACTOR_ID = null as unknown as string;

const BATCH_LIMIT = 100;
const STALE_HANDOVER_DAYS = 14;
const EXPIRY_WARNING_DAYS = 7;

export interface MaintenanceSummary {
  expiredReports: number;
  expiringSoonNotified: number;
  staleHandoverNotified: number;
  skipped: number;
}

/**
 * Background housekeeping. Call it on a timer (e.g. once an hour) from the
 * process entry point — this module deliberately does not schedule itself.
 *
 * 1. ACTIVE reports past `UNCLAIMED_ESCALATION_DAYS` with zero claims move to
 *    EXPIRED through the shared state machine and their owner is notified.
 * 2. Reports whose `expired_at` is within 7 days get a reminder (de-duplicated
 *    so repeated runs do not spam the owner).
 * 3. HANDOVER_PENDING reports untouched for 14 days get a nudge only — no
 *    forced status change, because a real-world handover may simply be slow.
 */
export async function runMaintenance(): Promise<MaintenanceSummary> {
  const summary: MaintenanceSummary = {
    expiredReports: 0,
    expiringSoonNotified: 0,
    staleHandoverNotified: 0,
    skipped: 0,
  };

  await expireOverdueReports(summary);
  await notifyExpiringSoon(summary);
  await notifyStaleHandovers(summary);

  return summary;
}

async function expireOverdueReports(summary: MaintenanceSummary): Promise<void> {
  const overdue = await query<{ id: string; public_id: string; owner_user_id: string }>(
    `SELECT r.id, r.public_id, r.owner_user_id
       FROM item_reports r
      WHERE r.status = 'ACTIVE'
        AND r.created_at < now() - make_interval(days => $1::int)
        AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.report_id = r.id)
      ORDER BY r.created_at ASC
      LIMIT $2`,
    [env.UNCLAIMED_ESCALATION_DAYS, BATCH_LIMIT],
  );

  for (const report of overdue) {
    try {
      await applyTransition({
        reportId: report.id,
        to: 'EXPIRED',
        actorId: SYSTEM_ACTOR_ID,
        actorRole: 'system',
        reason: `No claim received within ${env.UNCLAIMED_ESCALATION_DAYS} days.`,
      });
      await query(
        `UPDATE item_reports SET expired_at = COALESCE(expired_at, now())
          WHERE id = $1 AND status = 'EXPIRED'`,
        [report.id],
      );
      await notify(
        report.owner_user_id,
        'report_expiring',
        'Your report expired',
        'No claim arrived within the review window. You can reactivate it from your dashboard.',
        `/reports/${report.public_id}`,
        { reportPublicId: report.public_id },
      );
      summary.expiredReports += 1;
    } catch (err) {
      // A concurrent actor may have moved the report first; skip and continue.
      summary.skipped += 1;
      logger.warn('maintenance: could not expire report', {
        reportPublicId: report.public_id,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

async function notifyExpiringSoon(summary: MaintenanceSummary): Promise<void> {
  const rows = await query<{ public_id: string; owner_user_id: string; expired_at: Date }>(
    `SELECT r.public_id, r.owner_user_id, r.expired_at
       FROM item_reports r
      WHERE r.expired_at IS NOT NULL
        AND r.expired_at > now()
        AND r.expired_at <= now() + interval '1 day' * $1::int
        AND r.status NOT IN ('RECOVERED', 'ARCHIVED', 'EXPIRED')
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
           WHERE n.user_id = r.owner_user_id
             AND n.kind = 'report_expiring'
             AND n.link = '/reports/' || r.public_id
             AND n.created_at > now() - interval '5 days'
        )
      ORDER BY r.expired_at ASC
      LIMIT $2`,
    [EXPIRY_WARNING_DAYS, BATCH_LIMIT],
  );

  for (const report of rows) {
    const daysLeft = Math.max(1, Math.ceil((new Date(report.expired_at).getTime() - Date.now()) / 86_400_000));
    const notified = await notify(
      report.owner_user_id,
      'report_expiring',
      'Your report expires soon',
      `This report expires in about ${daysLeft} day${daysLeft === 1 ? '' : 's'}. Extend or close it from your dashboard.`,
      `/reports/${report.public_id}`,
      { reportPublicId: report.public_id },
    );
    if (notified) summary.expiringSoonNotified += 1;
  }
}

async function notifyStaleHandovers(summary: MaintenanceSummary): Promise<void> {
  const rows = await query<{ public_id: string; owner_user_id: string }>(
    `SELECT r.public_id, r.owner_user_id
       FROM item_reports r
      WHERE r.status = 'HANDOVER_PENDING'
        AND r.updated_at < now() - make_interval(days => $1::int)
        AND NOT EXISTS (
          SELECT 1 FROM notifications n
           WHERE n.user_id = r.owner_user_id
             AND n.kind = 'report_status'
             AND n.link = '/reports/' || r.public_id
             AND n.created_at > now() - interval '13 days'
        )
      ORDER BY r.updated_at ASC
      LIMIT $2`,
    [STALE_HANDOVER_DAYS, BATCH_LIMIT],
  );

  for (const report of rows) {
    const notified = await notify(
      report.owner_user_id,
      'report_status',
      'A handover is waiting',
      'A handover on one of your reports has been waiting for confirmation for two weeks. Check whether it still needs to happen.',
      `/reports/${report.public_id}`,
      { reportPublicId: report.public_id },
    );
    if (notified) summary.staleHandoverNotified += 1;
  }
}
