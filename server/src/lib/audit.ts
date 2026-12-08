import { query } from '../db/pool.js';
import { hashIp } from './crypto.js';
import { logger } from './logger.js';

export type AuditAction =
  | 'auth.register'
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.password_changed'
  | 'auth.logout_all'
  | 'report.created'
  | 'report.updated'
  | 'report.published'
  | 'report.status_changed'
  | 'report.deleted'
  | 'report.moderated'
  | 'report.image_added'
  | 'report.image_removed'
  | 'signals.created'
  | 'signals.deleted'
  | 'match.generated'
  | 'match.feedback'
  | 'claim.created'
  | 'claim.submitted'
  | 'claim.decided'
  | 'claim.disputed'
  | 'claim.withdrawn'
  | 'verification.attempt'
  | 'verification.passed'
  | 'verification.failed'
  | 'handover.created'
  | 'handover.confirmed'
  | 'handover.disputed'
  | 'handover.completed'
  | 'message.sent'
  | 'admin.role_changed'
  | 'admin.user_status_changed'
  | 'admin.settings_changed'
  | 'admin.flag_resolved'
  | 'abuse.filed'
  | 'abuse.resolved'
  | 'custody.recorded'
  | 'qr.scanned';

export interface AuditEntry {
  actorId?: string | null;
  actorRole?: string | null;
  action: AuditAction;
  entityType?: string | null;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ip?: string | undefined;
}

/**
 * Append-only audit trail. Failure to write an audit row never breaks the
 * business operation — it is logged loudly instead, because availability
 * matters and the audit log is supplementary evidence, not the source of truth.
 */
export async function writeAudit(entry: AuditEntry): Promise<void> {
  try {
    await query(
      `INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, metadata, ip_hash)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)`,
      [
        entry.actorId ?? null,
        entry.actorRole ?? null,
        entry.action,
        entry.entityType ?? null,
        entry.entityId ?? null,
        JSON.stringify(scrub(entry.metadata ?? {})),
        entry.ip ? hashIp(entry.ip) : null,
      ],
    );
  } catch (err) {
    logger.error('audit write failed', {
      action: entry.action,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}

/** Strip anything that looks like a secret from audit metadata. */
const FORBIDDEN = /password|token|secret|answer|hash|salt|authorization|cookie/i;

function scrub(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    out[k] = FORBIDDEN.test(k) ? '[redacted]' : v;
  }
  return out;
}
