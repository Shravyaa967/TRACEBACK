import { env } from '../../config/env.js';
import { query, queryOne } from '../../db/pool.js';
import { writeAudit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { buildPagination, type Pagination } from '../../lib/pagination.js';
import { applyTransition, canTransition, type ReportStatus } from '../reports/lifecycle.js';
import { applyClaimTransition } from '../claims/claimLifecycle.js';
import { notify } from '../notifications/notify.js';
import { buildAnalytics, type Analytics } from './analytics.js';
import type {
  AbuseListQuery,
  AdminClaimsQuery,
  AdminReportsQuery,
  AdminUsersQuery,
  AuditQuery,
  ClaimDecisionInput,
  CustodyCreateInput,
  CustodyPatchInput,
  FlagResolveInput,
  ModerateInput,
  UpdateSettingInput,
} from './admin.schemas.js';

export interface AdminActor {
  id: string;
  role: string;
  displayName: string;
}

const FEATURED_SETTING_KEY = 'featured_reports';

/* ── Overview ───────────────────────────────────────────────────────────── */

export interface AdminOverview {
  totals: Record<string, number>;
  queues: Record<string, number>;
}

export async function overview(): Promise<AdminOverview> {
  const rows = await query<Record<string, number>>(
    `SELECT (SELECT count(*)::int FROM users WHERE deleted_at IS NULL)                AS users,
            (SELECT count(*)::int FROM item_reports)                                  AS reports,
            (SELECT count(*)::int FROM claims)                                        AS claims,
            (SELECT count(*)::int FROM matches)                                       AS matches,
            (SELECT count(*)::int FROM conversations)                                 AS conversations,
            (SELECT count(*)::int FROM messages)                                      AS messages,
            (SELECT count(*)::int FROM qr_tags WHERE status NOT IN ('REVOKED'))       AS tags,
            (SELECT count(*)::int FROM suspicion_flags WHERE status = 'OPEN')         AS openFlags,
            (SELECT count(*)::int FROM abuse_reports WHERE status IN ('OPEN','IN_REVIEW')) AS openAbuse,
            (SELECT count(*)::int FROM claims WHERE status IN ('SUBMITTED','UNDER_REVIEW','VERIFICATION_PENDING')) AS pendingClaims,
            (SELECT count(*)::int FROM claims WHERE status = 'DISPUTED')              AS disputes,
            (SELECT count(*)::int FROM item_reports WHERE expired_at IS NOT NULL AND expired_at > now() AND expired_at <= now() + interval '7 days') AS expiringSoon,
            (SELECT count(*)::int FROM item_reports r WHERE r.status = 'ACTIVE'
               AND r.created_at < now() - make_interval(days => $1::int)
               AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.report_id = r.id))       AS unclaimedOverdue`,
    [env.UNCLAIMED_ESCALATION_DAYS],
  );
  const row = rows[0] ?? {};
  const { tags, ...totals } = row;
  return {
    totals: {
      users: Number(totals['users'] ?? 0),
      reports: Number(totals['reports'] ?? 0),
      claims: Number(totals['claims'] ?? 0),
      matches: Number(totals['matches'] ?? 0),
      conversations: Number(totals['conversations'] ?? 0),
      messages: Number(totals['messages'] ?? 0),
      tags: Number(tags ?? 0),
    },
    queues: {
      openFlags: Number(totals['openFlags'] ?? 0),
      openAbuse: Number(totals['openAbuse'] ?? 0),
      pendingClaims: Number(totals['pendingClaims'] ?? 0),
      disputes: Number(totals['disputes'] ?? 0),
      expiringSoon: Number(totals['expiringSoon'] ?? 0),
      unclaimedOverdue: Number(totals['unclaimedOverdue'] ?? 0),
    },
  };
}

export async function analytics(): Promise<Analytics> {
  return buildAnalytics();
}

/* ── Reports ────────────────────────────────────────────────────────────── */

async function featuredPublicIds(): Promise<Set<string>> {
  const row = await queryOne<{ value: string[] }>('SELECT value FROM settings WHERE key = $1', [
    FEATURED_SETTING_KEY,
  ]);
  return new Set(row?.value ?? []);
}

export async function listReports(
  input: AdminReportsQuery,
): Promise<{ reports: Array<Record<string, unknown>>; pagination: Pagination }> {
  const page = input.page ?? 1;
  const limit = input.limit ?? 25;
  const featured = await featuredPublicIds();

  const where: string[] = [];
  const params: unknown[] = [];
  if (input.status) {
    params.push(input.status);
    where.push(`r.status = $${params.length}::report_status`);
  }
  if (input.type) {
    params.push(input.type);
    where.push(`r.type = $${params.length}::report_type`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM item_reports r ${whereSql}`,
    params,
  );
  const total = Number(countRow?.total ?? 0);

  params.push(limit, (page - 1) * limit);
  const rows = await query<Record<string, unknown>>(
    `SELECT r.public_id, r.type, r.title, r.status, r.is_public, r.claim_count, r.view_count,
            r.created_at, r.updated_at, r.expired_at, u.display_name AS owner_name,
            r.owner_user_id
       FROM item_reports r
       JOIN users u ON u.id = r.owner_user_id
       ${whereSql}
      ORDER BY r.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return {
    reports: rows.map((row) => ({
      publicId: row['public_id'],
      type: row['type'],
      title: row['title'],
      status: row['status'],
      isPublic: row['is_public'],
      claimCount: row['claim_count'],
      viewCount: row['view_count'],
      ownerName: row['owner_name'],
      ownerUserId: row['owner_user_id'],
      createdAt: row['created_at'],
      updatedAt: row['updated_at'],
      expiredAt: row['expired_at'],
      featured: featured.has(String(row['public_id'])),
    })),
    pagination: buildPagination(page, limit, total),
  };
}

async function loadReport(publicId: string): Promise<{
  id: string;
  status: ReportStatus;
  is_public: boolean;
  owner_user_id: string;
}> {
  const row = await queryOne<{ id: string; status: ReportStatus; is_public: boolean; owner_user_id: string }>(
    'SELECT id, status, is_public, owner_user_id FROM item_reports WHERE public_id = $1',
    [publicId],
  );
  if (!row) throw notFound('Report not found.');
  return row;
}

async function recordModeration(
  actor: AdminActor,
  action: string,
  targetId: string,
  reason: string | null,
): Promise<void> {
  await query(
    `INSERT INTO moderation_actions (moderator_id, action, target_type, target_id, reason)
     VALUES ($1, $2, 'report', $3, $4)`,
    [actor.id, action, targetId, reason],
  );
}

async function readFeaturedSetting(): Promise<string[]> {
  const row = await queryOne<{ value: string[] }>('SELECT value FROM settings WHERE key = $1', [
    FEATURED_SETTING_KEY,
  ]);
  return row?.value ?? [];
}

async function writeFeaturedSetting(ids: string[], actor: AdminActor): Promise<void> {
  await query(
    `INSERT INTO settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [FEATURED_SETTING_KEY, JSON.stringify(ids), actor.id],
  );
}

export interface ModerateResult {
  report: Record<string, unknown>;
  action: string;
  featured?: boolean;
}

/**
 * Admin report moderation.
 *
 * `feature` is stored as a JSONB array of public ids under the settings key
 * `featured_reports` — there is no `featured` column in the schema and this
 * keeps the state queryable without a migration. Every action writes both a
 * `moderation_actions` row and an `audit_logs` row with the admin's reason.
 */
export async function moderateReport(
  publicId: string,
  actor: AdminActor,
  input: ModerateInput,
): Promise<ModerateResult> {
  const report = await loadReport(publicId);
  const reason = input.reason ?? null;

  if (input.action === 'hide' || input.action === 'delete') {
    if (!reason) throw badRequest(`A reason is required to ${input.action} a report.`);
  }

  let featured: boolean | undefined;

  if (input.action === 'delete') {
    const claims = await queryOne<{ n: number }>('SELECT count(*)::int AS n FROM claims WHERE report_id = $1', [
      report.id,
    ]);
    if (Number(claims?.n ?? 0) > 0) {
      throw conflict('This report has claims attached. Archive it instead of deleting it.');
    }
    await query('DELETE FROM item_reports WHERE id = $1', [report.id]);
    await recordModeration(actor, 'delete', publicId, reason);
    await writeAudit({
      action: 'report.deleted',
      actorId: actor.id,
      actorRole: actor.role,
      entityType: 'report',
      entityId: publicId,
      metadata: { reason },
    });
    return {
      report: { publicId, status: 'DELETED', isPublic: false },
      action: input.action,
    };
  }

  if (input.action === 'hide') {
    await query('UPDATE item_reports SET is_public = false WHERE id = $1', [report.id]);
  } else if (input.action === 'restore') {
    await query('UPDATE item_reports SET is_public = true WHERE id = $1', [report.id]);
    if ((report.status === 'ARCHIVED' || report.status === 'EXPIRED') && canTransition(report.status, 'ACTIVE')) {
      await applyTransition({
        reportId: report.id,
        to: 'ACTIVE',
        actorId: actor.id,
        actorRole: 'admin',
        reason,
      });
    }
  } else if (input.action === 'archive') {
    await applyTransition({
      reportId: report.id,
      to: 'ARCHIVED',
      actorId: actor.id,
      actorRole: 'admin',
      reason,
    });
  } else if (input.action === 'expire') {
    await applyTransition({
      reportId: report.id,
      to: 'EXPIRED',
      actorId: actor.id,
      actorRole: 'admin',
      reason,
    });
    await query('UPDATE item_reports SET expired_at = COALESCE(expired_at, now()) WHERE id = $1', [report.id]);
  } else {
    const current = await readFeaturedSetting();
    const already = current.includes(publicId);
    featured = !already;
    const next = already ? current.filter((id) => id !== publicId) : [...current, publicId];
    await writeFeaturedSetting(next, actor);
    if (featured) await query('UPDATE item_reports SET is_public = true WHERE id = $1', [report.id]);
  }

  await recordModeration(actor, input.action, publicId, reason);
  await writeAudit({
    action: 'report.moderated',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'report',
    entityId: publicId,
    metadata: { moderationAction: input.action, reason },
  });

  const updated = await queryOne<Record<string, unknown>>(
    `SELECT public_id, status, is_public, updated_at FROM item_reports WHERE public_id = $1`,
    [publicId],
  );
  if (!updated) throw notFound('Report not found.');
  return {
    report: {
      publicId: updated['public_id'],
      status: updated['status'],
      isPublic: updated['is_public'],
      updatedAt: updated['updated_at'],
    },
    action: input.action,
    ...(featured !== undefined ? { featured } : {}),
  };
}

/* ── Claims ─────────────────────────────────────────────────────────────── */

export async function listClaims(
  input: AdminClaimsQuery,
): Promise<{ claims: Array<Record<string, unknown>>; pagination: Pagination }> {
  const page = input.page ?? 1;
  const limit = input.limit ?? 25;

  const where: string[] = [];
  const params: unknown[] = [];
  if (input.status) {
    params.push(input.status);
    where.push(`c.status = $${params.length}::claim_status`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await queryOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM claims c ${whereSql}`,
    params,
  );
  const total = Number(countRow?.total ?? 0);

  params.push(limit, (page - 1) * limit);
  const rows = await query<Record<string, unknown>>(
    `SELECT c.public_id, c.status, c.risk_score, c.verification_score, c.created_at, c.decided_at,
            cl.display_name AS claimant_name, r.public_id AS report_public_id, r.title AS report_title,
            r.type AS report_type
       FROM claims c
       JOIN users cl ON cl.id = c.claimant_id
       JOIN item_reports r ON r.id = c.report_id
       ${whereSql}
      ORDER BY c.created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return {
    claims: rows.map((row) => ({
      publicId: row['public_id'],
      status: row['status'],
      riskScore: row['risk_score'],
      verificationScore: row['verification_score'],
      claimantName: row['claimant_name'],
      reportPublicId: row['report_public_id'],
      reportTitle: row['report_title'],
      reportType: row['report_type'],
      createdAt: row['created_at'],
      decidedAt: row['decided_at'],
    })),
    pagination: buildPagination(page, limit, total),
  };
}

export async function decideClaim(
  claimPublicId: string,
  actor: AdminActor,
  input: ClaimDecisionInput,
): Promise<Record<string, unknown>> {
  const claim = await queryOne<{ id: string; status: string; claimant_id: string; report_id: string }>(
    'SELECT id, status, claimant_id, report_id FROM claims WHERE public_id = $1',
    [claimPublicId],
  );
  if (!claim) throw notFound('Claim not found.');

  const result = await applyClaimTransition({
    claimId: claim.id,
    to: input.decision,
    party: 'admin',
    actorId: actor.id,
    reason: input.reason,
  });

  await writeAudit({
    action: 'claim.decided',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'claim',
    entityId: claimPublicId,
    metadata: { from: result.from, to: result.to, reason: input.reason, overridden: true },
  });

  await notify(
    claim.claimant_id,
    'claim_decided',
    'Your claim was updated',
    'An administrator reviewed your claim. Open TraceBack to see the outcome.',
    `/claims/${claimPublicId}`,
    { claimPublicId, status: result.to },
  );

  const updated = await queryOne<Record<string, unknown>>(
    'SELECT public_id, status, decision_reason, decided_at FROM claims WHERE id = $1',
    [claim.id],
  );
  return {
    publicId: updated?.['public_id'] ?? claimPublicId,
    status: updated?.['status'] ?? result.to,
    decisionReason: updated?.['decision_reason'] ?? input.reason,
    decidedAt: updated?.['decided_at'] ?? null,
  };
}

/* ── Users ──────────────────────────────────────────────────────────────── */

const USER_COLUMNS = `id, email, display_name, role, status, institution, reputation,
                      reputation_grade, login_count, created_at, last_seen_at, deleted_at`;

export async function listUsers(
  input: AdminUsersQuery,
): Promise<{ users: Array<Record<string, unknown>>; pagination: Pagination }> {
  const page = input.page ?? 1;
  const limit = input.limit ?? 25;

  const where: string[] = ['deleted_at IS NULL'];
  const params: unknown[] = [];
  if (input.q) {
    params.push(`%${input.q}%`);
    where.push(`(display_name ILIKE $${params.length} OR email ILIKE $${params.length})`);
  }
  if (input.role) {
    params.push(input.role);
    where.push(`role = $${params.length}::user_role`);
  }
  if (input.status) {
    params.push(input.status);
    where.push(`status = $${params.length}::user_status`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;

  const countRow = await queryOne<{ total: number }>(`SELECT count(*)::int AS total FROM users ${whereSql}`, params);
  const total = Number(countRow?.total ?? 0);

  params.push(limit, (page - 1) * limit);
  const rows = await query<Record<string, unknown>>(
    `SELECT ${USER_COLUMNS} FROM users ${whereSql}
      ORDER BY created_at DESC
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );

  return {
    users: rows.map(toAdminUser),
    pagination: buildPagination(page, limit, total),
  };
}

function toAdminUser(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row['id'],
    email: row['email'],
    displayName: row['display_name'],
    role: row['role'],
    status: row['status'],
    institution: row['institution'],
    reputation: row['reputation'],
    reputationGrade: row['reputation_grade'],
    loginCount: row['login_count'],
    createdAt: row['created_at'],
    lastSeenAt: row['last_seen_at'],
  };
}

async function loadUser(id: string): Promise<{ id: string; role: string; status: string }> {
  const row = await queryOne<{ id: string; role: string; status: string }>(
    'SELECT id, role, status FROM users WHERE id = $1',
    [id],
  );
  if (!row) throw notFound('User not found.');
  return row;
}

export async function setUserRole(
  userId: string,
  actor: AdminActor,
  role: 'user' | 'moderator' | 'admin',
): Promise<Record<string, unknown>> {
  const target = await loadUser(userId);
  if (target.id === actor.id && target.role !== role) {
    throw badRequest('You cannot change your own role.');
  }
  if (role === 'admin' && target.status === 'suspended') {
    throw badRequest('A suspended account cannot be granted the admin role.');
  }

  await query('UPDATE users SET role = $2::user_role WHERE id = $1', [userId, role]);
  await writeAudit({
    action: 'admin.role_changed',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'user',
    entityId: userId,
    metadata: { from: target.role, to: role },
  });

  const row = await queryOne<Record<string, unknown>>(
    `SELECT ${USER_COLUMNS} FROM users WHERE id = $1`,
    [userId],
  );
  return toAdminUser(row ?? {});
}

export async function setUserStatus(
  userId: string,
  actor: AdminActor,
  status: 'pending' | 'active' | 'suspended' | 'deleted',
  reason: string | undefined,
): Promise<Record<string, unknown>> {
  const target = await loadUser(userId);
  if ((status === 'suspended' || status === 'deleted') && !reason) {
    throw badRequest('A reason is required to change an account status.');
  }

  await query(
    `UPDATE users
        SET status = $2::user_status,
            deleted_at = CASE WHEN $2 = 'deleted' THEN now() ELSE deleted_at END
      WHERE id = $1`,
    [userId, status],
  );

  let revokedSessions = 0;
  if (status === 'suspended' || status === 'deleted') {
    const sessions = await query<{ id: string }>(
      'UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL RETURNING id',
      [userId],
    );
    revokedSessions = sessions.length;
    await notify(
      userId,
      'admin_escalation',
      'Your account status changed',
      'An administrator changed the status of your TraceBack account. Contact support if you have questions.',
      null,
      { status },
    );
  }

  await writeAudit({
    action: 'admin.user_status_changed',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'user',
    entityId: userId,
    metadata: { from: target.status, to: status, reason: reason ?? null, revokedSessions },
  });

  const row = await queryOne<Record<string, unknown>>(`SELECT ${USER_COLUMNS} FROM users WHERE id = $1`, [userId]);
  return toAdminUser(row ?? {});
}

/* ── Flags ──────────────────────────────────────────────────────────────── */

export async function listFlags(): Promise<Record<string, unknown>[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT id, target_type, target_id, detector, reason, details, status, reviewed_at, created_at
       FROM suspicion_flags
      ORDER BY created_at DESC
      LIMIT 200`,
  );
  return rows.map((row) => ({
    id: row['id'],
    targetType: row['target_type'],
    targetId: row['target_id'],
    detector: row['detector'],
    reason: row['reason'],
    details: row['details'],
    status: row['status'],
    reviewedAt: row['reviewed_at'],
    createdAt: row['created_at'],
  }));
}

export async function resolveFlag(
  flagId: string,
  actor: AdminActor,
  input: FlagResolveInput,
): Promise<Record<string, unknown>> {
  const flag = await queryOne<{ id: string; target_type: string; target_id: string; status: string }>(
    'SELECT id, target_type, target_id, status FROM suspicion_flags WHERE id = $1',
    [flagId],
  );
  if (!flag) throw notFound('Flag not found.');

  await query(
    `UPDATE suspicion_flags
        SET status = $2::flag_status, reviewed_by = $3, reviewed_at = now()
      WHERE id = $1`,
    [flagId, input.status, actor.id],
  );

  await query(
    `INSERT INTO moderation_actions (moderator_id, action, target_type, target_id, reason)
     VALUES ($1, 'flag_resolved', $2, $3, $4)`,
    [actor.id, flag.target_type, flag.target_id, input.reason ?? null],
  );

  let reportHidden = false;
  if (input.status === 'CONFIRMED' && flag.target_type === 'report') {
    const res = await query<{ id: string }>(
      `UPDATE item_reports SET is_public = false
        WHERE (public_id = $1 OR id::text = $1) AND is_public = true
        RETURNING id`,
      [flag.target_id],
    );
    reportHidden = res.length > 0;
  }

  await writeAudit({
    action: 'admin.flag_resolved',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'suspicion_flag',
    entityId: flagId,
    metadata: { status: input.status, reason: input.reason ?? null, reportHidden },
  });

  return {
    id: flag.id,
    status: input.status,
    reportHidden,
  };
}

/* ── Abuse ──────────────────────────────────────────────────────────────── */

export async function listAbuse(
  input: AbuseListQuery,
): Promise<{ reports: Array<Record<string, unknown>>; pagination: Pagination }> {
  const page = input.page ?? 1;
  const limit = input.limit ?? 25;

  const params: unknown[] = [input.status ?? null];
  const countRow = await queryOne<{ total: number }>(
    'SELECT count(*)::int AS total FROM abuse_reports WHERE ($1::text IS NULL OR status = $1::abuse_status)',
    params,
  );
  const total = Number(countRow?.total ?? 0);

  params.push(limit, (page - 1) * limit);
  const rows = await query<Record<string, unknown>>(
    `SELECT a.id, a.target_type, a.target_id, a.reason, a.details, a.status, a.resolution,
            a.resolved_at, a.created_at, u.display_name AS reporter_name, a.reporter_id
       FROM abuse_reports a
       LEFT JOIN users u ON u.id = a.reporter_id
      WHERE ($1::text IS NULL OR a.status = $1::abuse_status)
      ORDER BY a.created_at DESC
      LIMIT $2 OFFSET $3`,
    params,
  );

  return {
    reports: rows.map((row) => ({
      id: row['id'],
      targetType: row['target_type'],
      targetId: row['target_id'],
      reason: row['reason'],
      details: row['details'],
      status: row['status'],
      resolution: row['resolution'],
      resolvedAt: row['resolved_at'],
      createdAt: row['created_at'],
      reporterName: row['reporter_name'],
      reporterId: row['reporter_id'],
    })),
    pagination: buildPagination(page, limit, total),
  };
}

export async function resolveAbuse(
  abuseId: string,
  actor: AdminActor,
  input: { status: 'IN_REVIEW' | 'RESOLVED' | 'DISMISSED'; resolution: string },
): Promise<Record<string, unknown>> {
  const row = await queryOne<{ id: string; reporter_id: string | null; status: string }>(
    'SELECT id, reporter_id, status FROM abuse_reports WHERE id = $1',
    [abuseId],
  );
  if (!row) throw notFound('Abuse report not found.');

  const resolved = input.status === 'RESOLVED' || input.status === 'DISMISSED';
  await query(
    `UPDATE abuse_reports
        SET status = $2::abuse_status,
            resolution = $3,
            resolved_by = $4,
            resolved_at = CASE WHEN $5 THEN now() ELSE resolved_at END
      WHERE id = $1`,
    [abuseId, input.status, input.resolution, resolved ? actor.id : null, resolved],
  );

  if (resolved && row.reporter_id) {
    await notify(
      row.reporter_id,
      'abuse_resolved',
      'Your report was reviewed',
      'A moderator finished reviewing the report you submitted. Thank you for helping keep TraceBack safe.',
      null,
      { abuseId, status: input.status },
    );
  }

  await writeAudit({
    action: 'abuse.resolved',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'abuse_report',
    entityId: abuseId,
    metadata: { from: row.status, to: input.status, resolution: input.resolution },
  });

  return { id: abuseId, status: input.status, resolution: input.resolution };
}

/* ── Disputes ───────────────────────────────────────────────────────────── */

export async function listDisputes(): Promise<Record<string, unknown>[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT c.public_id AS claim_public_id, c.status AS claim_status, c.created_at AS claim_created_at,
            r.public_id AS report_public_id, r.title AS report_title, r.type AS report_type,
            claimant.display_name AS claimant_name, claimant.id AS claimant_id,
            owner.display_name AS owner_name, owner.id AS owner_id,
            h.public_id AS handover_public_id, h.status AS handover_status, h.expires_at AS handover_expires_at
       FROM claims c
       JOIN item_reports r ON r.id = c.report_id
       JOIN users claimant ON claimant.id = c.claimant_id
       JOIN users owner ON owner.id = r.owner_user_id
       LEFT JOIN handovers h ON h.claim_id = c.id
      WHERE c.status = 'DISPUTED'
      ORDER BY c.created_at DESC
      LIMIT 200`,
  );
  return rows.map((row) => ({
    claimPublicId: row['claim_public_id'],
    claimStatus: row['claim_status'],
    claimCreatedAt: row['claim_created_at'],
    reportPublicId: row['report_public_id'],
    reportTitle: row['report_title'],
    reportType: row['report_type'],
    claimant: { id: row['claimant_id'], displayName: row['claimant_name'] },
    owner: { id: row['owner_id'], displayName: row['owner_name'] },
    handover: row['handover_public_id']
      ? { publicId: row['handover_public_id'], status: row['handover_status'], expiresAt: row['handover_expires_at'] }
      : null,
  }));
}

/* ── Custody ────────────────────────────────────────────────────────────── */

export async function listCustody(): Promise<Record<string, unknown>[]> {
  const rows = await query<Record<string, unknown>>(
    `SELECT cr.id, cr.holder_label, cr.state, cr.condition_note, cr.received_at, cr.released_at,
            r.public_id AS report_public_id, r.title AS report_title
       FROM custody_records cr
       JOIN item_reports r ON r.id = cr.report_id
      ORDER BY cr.received_at DESC
      LIMIT 200`,
  );
  return rows.map(toCustodyView);
}

function toCustodyView(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: row['id'],
    reportPublicId: row['report_public_id'],
    reportTitle: row['report_title'],
    holderLabel: row['holder_label'],
    state: row['state'],
    conditionNote: row['condition_note'],
    receivedAt: row['received_at'],
    releasedAt: row['released_at'],
  };
}

export async function createCustody(
  actor: AdminActor,
  input: CustodyCreateInput,
): Promise<Record<string, unknown>> {
  const report = await queryOne<{ id: string }>('SELECT id FROM item_reports WHERE public_id = $1', [
    input.reportPublicId,
  ]);
  if (!report) throw notFound('Report not found.');

  const row = await queryOne<Record<string, unknown>>(
    `INSERT INTO custody_records (report_id, holder_id, holder_label, state, condition_note, released_at)
     VALUES ($1, $2, $3, $4::custody_state, $5, CASE WHEN $4 = 'RELEASED' THEN now() ELSE NULL END)
     RETURNING id, holder_label, state, condition_note, received_at, released_at, report_id`,
    [report.id, actor.id, input.holderLabel, input.state, input.conditionNote ?? null],
  );
  if (!row) throw badRequest('Could not record custody.');

  await writeAudit({
    action: 'custody.recorded',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'custody_record',
    entityId: String(row['id']),
    metadata: { reportPublicId: input.reportPublicId, state: input.state },
  });

  const view = await queryOne<Record<string, unknown>>(
    `SELECT cr.id, cr.holder_label, cr.state, cr.condition_note, cr.received_at, cr.released_at,
            r.public_id AS report_public_id, r.title AS report_title
       FROM custody_records cr
       JOIN item_reports r ON r.id = cr.report_id
      WHERE cr.id = $1`,
    [String(row['id'])],
  );
  return toCustodyView(view ?? row);
}

export async function patchCustody(
  recordId: string,
  actor: AdminActor,
  input: CustodyPatchInput,
): Promise<Record<string, unknown>> {
  const existing = await queryOne<{ id: string; state: string }>(
    'SELECT id, state FROM custody_records WHERE id = $1',
    [recordId],
  );
  if (!existing) throw notFound('Custody record not found.');

  const nextState = input.state ?? existing.state;
  await query(
    `UPDATE custody_records
        SET holder_label = COALESCE($2, holder_label),
            state = $3::custody_state,
            condition_note = COALESCE($4, condition_note),
            released_at = CASE
              WHEN $3 = 'RELEASED' THEN COALESCE(released_at, now())
              ELSE released_at
            END
      WHERE id = $1`,
    [recordId, input.holderLabel ?? null, nextState, input.conditionNote ?? null],
  );

  await writeAudit({
    action: 'custody.recorded',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'custody_record',
    entityId: recordId,
    metadata: { state: nextState, updated: true },
  });

  const view = await queryOne<Record<string, unknown>>(
    `SELECT cr.id, cr.holder_label, cr.state, cr.condition_note, cr.received_at, cr.released_at,
            r.public_id AS report_public_id, r.title AS report_title
       FROM custody_records cr
       JOIN item_reports r ON r.id = cr.report_id
      WHERE cr.id = $1`,
    [recordId],
  );
  return toCustodyView(view ?? {});
}

/* ── Audit ──────────────────────────────────────────────────────────────── */

export async function listAudit(
  input: AuditQuery,
): Promise<{ events: Array<Record<string, unknown>>; pagination: Pagination }> {
  const page = input.page ?? 1;
  const limit = input.limit ?? 25;

  const countRow = await queryOne<{ total: number }>(
    'SELECT count(*)::int AS total FROM audit_logs WHERE ($1::text IS NULL OR action = $1)',
    [input.action ?? null],
  );
  const total = Number(countRow?.total ?? 0);

  const rows = await query<Record<string, unknown>>(
    `SELECT al.id, al.action, al.entity_type, al.entity_id, al.metadata, al.actor_role, al.created_at,
            u.display_name AS actor_name
       FROM audit_logs al
       LEFT JOIN users u ON u.id = al.actor_id
      WHERE ($1::text IS NULL OR al.action = $1)
      ORDER BY al.created_at DESC, al.id DESC
      LIMIT $2 OFFSET $3`,
    [input.action ?? null, limit, (page - 1) * limit],
  );

  return {
    events: rows.map((row) => ({
      id: row['id'],
      action: row['action'],
      entityType: row['entity_type'],
      entityId: row['entity_id'],
      metadata: row['metadata'],
      actorRole: row['actor_role'],
      actorName: row['actor_name'],
      createdAt: row['created_at'],
    })),
    pagination: buildPagination(page, limit, total),
  };
}

/* ── Settings ───────────────────────────────────────────────────────────── */

export interface SettingView {
  key: string;
  value: unknown;
  updatedAt: string | null;
}

export function defaultSettings(): Record<string, unknown> {
  return {
    match_threshold: env.MATCH_THRESHOLD,
    report_expiry_days: env.REPORT_EXPIRY_DAYS,
    unclaimed_escalation_days: env.UNCLAIMED_ESCALATION_DAYS,
    registration_open: true,
    announcement: '',
  };
}

export async function getSettings(): Promise<Record<string, SettingView>> {
  const defaults = defaultSettings();
  const rows = await query<{ key: string; value: unknown; updated_at: Date }>(
    'SELECT key, value, updated_at FROM settings',
  );
  const stored = new Map(rows.map((row) => [row.key, row]));

  const out: Record<string, SettingView> = {};
  for (const [key, value] of Object.entries(defaults)) {
    const row = stored.get(key);
    out[key] = {
      key,
      value: row ? row.value : value,
      updatedAt: row ? row.updated_at.toISOString() : null,
    };
  }
  return out;
}

export async function updateSetting(
  actor: AdminActor,
  input: UpdateSettingInput,
): Promise<SettingView> {
  const before = (await getSettings())[input.key];
  await query(
    `INSERT INTO settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [input.key, JSON.stringify(input.value), actor.id],
  );

  await writeAudit({
    action: 'admin.settings_changed',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'setting',
    entityId: input.key,
    metadata: { key: input.key, from: before?.value ?? null, to: input.value },
  });

  const row = await queryOne<{ value: unknown; updated_at: Date }>(
    'SELECT value, updated_at FROM settings WHERE key = $1',
    [input.key],
  );
  return {
    key: input.key,
    value: row?.value ?? input.value,
    updatedAt: row ? row.updated_at.toISOString() : null,
  };
}
