import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { signAccessToken, type Role } from '../../http/auth.js';
import { query, queryOne } from '../../db/pool.js';
import { bootstrap, uniqueEmail } from '../../test/harness.js';
import { computeRates } from './analytics.js';
import { runMaintenance } from './maintenance.js';

const CLIENT_HEADER = { 'X-Requested-With': 'traceback' } as const;

interface TestUser {
  id: string;
  email: string;
  displayName: string;
  token: string;
}

let seq = 0;
const uniqueId = (prefix: string): string => {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq}${Math.random().toString(36).slice(2, 6)}`;
};

async function makeUser(app: Express, role: Role = 'user', status = 'active'): Promise<TestUser> {
  const email = uniqueEmail('adm');
  const displayName = `Tester ${seq}`;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO users (email, email_normalized, password_hash, display_name, role, status, email_verified_at)
     VALUES ($1, $2, 'not-a-real-hash', $3, $4::user_role, $5::user_status, now())
     RETURNING id`,
    [email, email.toLowerCase(), displayName, role, status],
  );
  if (!row) throw new Error('makeUser failed');
  const token = signAccessToken(
    { id: row.id, email, displayName, role, emailVerified: true },
    randomUUID(),
  );
  return { id: row.id, email, displayName, token };
}

async function makeReport(
  ownerId: string,
  opts: { type?: 'lost' | 'found'; status?: string; categoryId?: string; placeId?: string; createdDaysAgo?: number } = {},
): Promise<{ id: string; publicId: string }> {
  const publicId = uniqueId('rep');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO item_reports
       (public_id, owner_user_id, type, title, description, place_label, occurred_at, status,
        category_id, category_slug, place_id, latitude, longitude, created_at)
     VALUES ($1, $2, $3, 'Blue ceramic mug', 'A chipped blue ceramic mug from the canteen.',
             'Main Canteen', now() - interval '1 day', $4, $5, 'kitchen', $6, 12.97, 77.59,
             now() - make_interval(days => $7))
     RETURNING id`,
    [
      publicId,
      ownerId,
      opts.type ?? 'lost',
      opts.status ?? 'ACTIVE',
      opts.categoryId ?? null,
      opts.placeId ?? null,
      opts.createdDaysAgo ?? 0,
    ],
  );
  if (!row) throw new Error('makeReport failed');
  return { id: row.id, publicId };
}

async function makeClaim(reportId: string, claimantId: string, status = 'SUBMITTED'): Promise<{ publicId: string }> {
  const publicId = uniqueId('clm');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO claims (public_id, report_id, claimant_id, status)
     VALUES ($1, $2, $3, $4::claim_status)
     RETURNING id`,
    [publicId, reportId, claimantId, status],
  );
  if (!row) throw new Error('makeClaim failed');
  return { publicId };
}

const send = (
  app: Express,
  method: 'get' | 'post' | 'put' | 'patch',
  url: string,
  token: string,
  body?: unknown,
): request.Test => {
  const test = request(app)
    [method](url)
    .set(CLIENT_HEADER)
    .set('Authorization', `Bearer ${token}`);
  return body === undefined ? test : test.send(body);
};

describe('admin', () => {
  let app: Express;
  let admin: TestUser;
  let user: TestUser;

  beforeAll(async () => {
    app = await bootstrap();
    admin = await makeUser(app, 'admin');
    user = await makeUser(app);
  });

  describe('access control', () => {
    it('rejects non-admins on every admin route', async () => {
      for (const path of [
        '/api/v1/admin/overview',
        '/api/v1/admin/analytics',
        '/api/v1/admin/reports',
        '/api/v1/admin/users',
        '/api/v1/admin/settings',
        '/api/v1/admin/audit',
      ]) {
        const res = await send(app, 'get', path, user.token);
        expect(res.status, path).toBe(403);
      }
    });
  });

  describe('rate computation (pure)', () => {
    it('guards division by zero and NaN, and distinguishes no-data from zero', () => {
      expect(
        computeRates({
          totalReports: 0,
          recoveredReports: 0,
          avgHoursToRecovery: 0,
          totalMatches: 0,
          confirmedMatches: 0,
        }),
      ).toEqual({
        recoveryRatePercent: null,
        avgHoursToRecovery: null,
        matchConversionPercent: null,
      });

      expect(
        computeRates({
          totalReports: 4,
          recoveredReports: 1,
          avgHoursToRecovery: 12.34,
          totalMatches: 8,
          confirmedMatches: 2,
        }),
      ).toEqual({ recoveryRatePercent: 25, avgHoursToRecovery: 12.3, matchConversionPercent: 25 });

      expect(
        computeRates({
          totalReports: Number.NaN,
          recoveredReports: Number.NaN,
          avgHoursToRecovery: Number.NaN,
          totalMatches: Number.NaN,
          confirmedMatches: Number.NaN,
        }),
      ).toEqual({
        recoveryRatePercent: null,
        avgHoursToRecovery: null,
        matchConversionPercent: null,
      });
    });
  });

  describe('settings', () => {
    it('exposes only whitelisted keys with defaults', async () => {
      const res = await send(app, 'get', '/api/v1/admin/settings', admin.token);
      expect(res.status).toBe(200);
      const keys = Object.keys(res.body.data.settings).sort();
      expect(keys).toEqual([
        'announcement',
        'match_threshold',
        'registration_open',
        'report_expiry_days',
        'unclaimed_escalation_days',
      ]);
    });

    it('updates a whitelisted key and audits the change', async () => {
      const res = await send(app, 'put', '/api/v1/admin/settings', admin.token, {
        key: 'match_threshold',
        value: 61,
      });
      expect(res.status).toBe(200);
      expect(res.body.data.setting.value).toBe(61);

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'admin.settings_changed' AND entity_id = 'match_threshold'`,
      );
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });

    it('rejects unknown keys and wrongly-typed values', async () => {
      const unknownKey = await send(app, 'put', '/api/v1/admin/settings', admin.token, {
        key: 'drop_everything',
        value: true,
      });
      expect(unknownKey.status).toBe(422);

      const wrongType = await send(app, 'put', '/api/v1/admin/settings', admin.token, {
        key: 'registration_open',
        value: 42,
      });
      expect(wrongType.status).toBe(422);

      const outOfRange = await send(app, 'put', '/api/v1/admin/settings', admin.token, {
        key: 'match_threshold',
        value: 500,
      });
      expect(outOfRange.status).toBe(422);
    });
  });

  describe('report moderation', () => {
    it('requires a reason to hide and hides the report', async () => {
      const report = await makeReport(admin.id);

      const noReason = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'hide',
      });
      expect(noReason.status).toBe(400);

      const hidden = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'hide',
        reason: 'Duplicate listing, same item reported twice.',
      });
      expect(hidden.status).toBe(200);
      expect(hidden.body.data.report.isPublic).toBe(false);

      const row = await queryOne<{ is_public: boolean }>(
        'SELECT is_public FROM item_reports WHERE public_id = $1',
        [report.publicId],
      );
      expect(row?.is_public).toBe(false);

      const mod = await query<{ id: string }>(
        `SELECT id FROM moderation_actions WHERE target_id = $1 AND action = 'hide'`,
        [report.publicId],
      );
      expect(mod.length).toBeGreaterThanOrEqual(1);

      const restored = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'restore',
        reason: 'Owner confirmed it is a separate item.',
      });
      expect(restored.status).toBe(200);
      expect(restored.body.data.report.isPublic).toBe(true);
    });

    it('archives and reactivates through the shared state machine', async () => {
      const report = await makeReport(admin.id);

      const archived = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'archive',
        reason: 'No longer relevant.',
      });
      expect(archived.status).toBe(200);
      expect(archived.body.data.report.status).toBe('ARCHIVED');

      const restored = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'restore',
        reason: 'Reopened after review.',
      });
      expect(restored.status).toBe(200);
      expect(restored.body.data.report.status).toBe('ACTIVE');
      expect(restored.body.data.report.isPublic).toBe(true);
    });

    it('toggles featured state through the settings-backed list', async () => {
      const report = await makeReport(admin.id);

      const on = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'feature',
      });
      expect(on.status).toBe(200);
      expect(on.body.data.featured).toBe(true);

      const stored = await queryOne<{ value: string[] }>('SELECT value FROM settings WHERE key = $1', [
        'featured_reports',
      ]);
      expect(stored?.value).toContain(report.publicId);

      const list = await send(app, 'get', '/api/v1/admin/reports?limit=100', admin.token);
      expect(list.status).toBe(200);
      expect(Array.isArray(list.body.data.reports)).toBe(true);

      const off = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'feature',
      });
      expect(off.body.data.featured).toBe(false);

      const after = await queryOne<{ value: string[] }>('SELECT value FROM settings WHERE key = $1', [
        'featured_reports',
      ]);
      expect(after?.value ?? []).not.toContain(report.publicId);
    });

    it('refuses to delete a report that has claims', async () => {
      const owner = await makeUser(app);
      const report = await makeReport(owner.id);
      await makeClaim(report.id, user.id);

      const res = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'delete',
        reason: 'Spam report created by a bot.',
      });
      expect(res.status).toBe(409);
      expect(res.body.error.message).toMatch(/archive/i);

      const still = await queryOne('SELECT id FROM item_reports WHERE public_id = $1', [report.publicId]);
      expect(still).not.toBeNull();
    });

    it('deletes a claim-free report and requires a reason first', async () => {
      const report = await makeReport(admin.id);

      const noReason = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'delete',
      });
      expect(noReason.status).toBe(400);

      const deleted = await send(app, 'post', `/api/v1/admin/reports/${report.publicId}/moderate`, admin.token, {
        action: 'delete',
        reason: 'Created by mistake, no claims attached.',
      });
      expect(deleted.status).toBe(200);

      const gone = await queryOne('SELECT id FROM item_reports WHERE public_id = $1', [report.publicId]);
      expect(gone).toBeNull();

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'report.deleted' AND entity_id = $1`,
        [report.publicId],
      );
      expect(audits.length).toBe(1);
    });
  });

  describe('users', () => {
    it('blocks demoting yourself', async () => {
      const res = await send(app, 'post', `/api/v1/admin/users/${admin.id}/role`, admin.token, { role: 'user' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toMatch(/your own role/i);
    });

    it('blocks granting admin to a suspended account', async () => {
      const suspended = await makeUser(app, 'user', 'suspended');
      const res = await send(app, 'post', `/api/v1/admin/users/${suspended.id}/role`, admin.token, {
        role: 'admin',
      });
      expect(res.status).toBe(400);
    });

    it('changes another user’s role and audits it', async () => {
      const target = await makeUser(app);
      const res = await send(app, 'post', `/api/v1/admin/users/${target.id}/role`, admin.token, {
        role: 'moderator',
      });
      expect(res.status).toBe(200);
      expect(res.body.data.user.role).toBe('moderator');

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'admin.role_changed' AND entity_id = $1`,
        [target.id],
      );
      expect(audits.length).toBe(1);
    });

    it('suspends an account, revokes its sessions and audits', async () => {
      const target = await makeUser(app);
      await query(
        `INSERT INTO user_sessions (user_id, refresh_hash, expires_at) VALUES ($1, $2, now() + interval '30 days')`,
        [target.id, randomUUID()],
      );

      const noReason = await send(app, 'post', `/api/v1/admin/users/${target.id}/status`, admin.token, {
        status: 'suspended',
      });
      expect(noReason.status).toBe(400);

      const res = await send(app, 'post', `/api/v1/admin/users/${target.id}/status`, admin.token, {
        status: 'suspended',
        reason: 'Repeated harassment of other members.',
      });
      expect(res.status).toBe(200);
      expect(res.body.data.user.status).toBe('suspended');

      const sessions = await query<{ revoked_at: Date | null }>(
        'SELECT revoked_at FROM user_sessions WHERE user_id = $1',
        [target.id],
      );
      expect(sessions.length).toBeGreaterThanOrEqual(1);
      expect(sessions.every((s) => s.revoked_at !== null)).toBe(true);

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'admin.user_status_changed' AND entity_id = $1`,
        [target.id],
      );
      expect(audits.length).toBe(1);
    });
  });

  describe('flags & abuse', () => {
    it('confirms a report flag, hides the report and writes a moderation action', async () => {
      const report = await makeReport(admin.id);
      const flag = await queryOne<{ id: string }>(
        `INSERT INTO suspicion_flags (target_type, target_id, detector, reason, status)
         VALUES ('report', $1, 'duplicate-detector', 'Possible duplicate of another listing', 'OPEN')
         RETURNING id`,
        [report.publicId],
      );
      if (!flag) throw new Error('flag insert failed');

      const res = await send(app, 'post', `/api/v1/admin/flags/${flag.id}/resolve`, admin.token, {
        status: 'CONFIRMED',
        reason: 'Checked manually: same item, same place.',
      });
      expect(res.status).toBe(200);
      expect(res.body.data.reportHidden).toBe(true);

      const row = await queryOne<{ is_public: boolean }>(
        'SELECT is_public FROM item_reports WHERE public_id = $1',
        [report.publicId],
      );
      expect(row?.is_public).toBe(false);

      const mod = await query<{ id: string }>(
        `SELECT id FROM moderation_actions WHERE action = 'flag_resolved' AND target_id = $1`,
        [report.publicId],
      );
      expect(mod.length).toBeGreaterThanOrEqual(1);
    });

    it('files abuse, notifies admins and resolves it', async () => {
      const target = await makeUser(app);

      const self = await send(app, 'post', '/api/v1/abuse', admin.token, {
        targetType: 'user',
        targetId: admin.id,
        reason: 'spam',
      });
      expect(self.status).toBe(400);

      const filed = await send(app, 'post', '/api/v1/abuse', user.token, {
        targetType: 'user',
        targetId: target.id,
        reason: 'harassment',
        details: 'Kept sending abusive messages.',
      });
      expect(filed.status).toBe(201);
      const abuseId = filed.body.data.abuse.id as string;

      const adminNotices = await query<{ id: string }>(
        `SELECT id FROM notifications WHERE user_id = $1 AND kind = 'admin_escalation' AND payload->>'abuseId' = $2`,
        [admin.id, abuseId],
      );
      expect(adminNotices.length).toBe(1);

      const audit = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'abuse.filed' AND entity_id = $1`,
        [target.id],
      );
      expect(audit.length).toBe(1);

      const list = await send(app, 'get', '/api/v1/admin/abuse?status=OPEN', admin.token);
      expect(list.body.data.reports.some((r: { id: string }) => r.id === abuseId)).toBe(true);

      const resolved = await send(app, 'post', `/api/v1/admin/abuse/${abuseId}/resolve`, admin.token, {
        status: 'RESOLVED',
        resolution: 'Warning issued to the reported account.',
      });
      expect(resolved.status).toBe(200);
      expect(resolved.body.data.status).toBe('RESOLVED');

      const reporterNotices = await query<{ id: string }>(
        `SELECT id FROM notifications WHERE user_id = $1 AND kind = 'abuse_resolved'`,
        [user.id],
      );
      expect(reporterNotices.length).toBeGreaterThanOrEqual(1);
    });

    it('shows a user only their own open flags', async () => {
      const report = await makeReport(user.id);
      const otherReport = await makeReport(admin.id);
      await query(
        `INSERT INTO suspicion_flags (target_type, target_id, detector, reason, status)
         VALUES ('report', $1, 'test', 'queued for review', 'OPEN'),
                ('report', $2, 'test', 'someone else s flag', 'OPEN')`,
        [report.publicId, otherReport.publicId],
      );

      const res = await send(app, 'get', '/api/v1/me/flags', user.token);
      expect(res.status).toBe(200);
      expect(res.body.data.flags.length).toBeGreaterThanOrEqual(1);
      const ids = res.body.data.flags.map((f: { targetId: string }) => f.targetId);
      expect(ids).toContain(report.publicId);
      expect(ids).not.toContain(otherReport.publicId);
      expect(res.body.data.flags[0].hint).toMatch(/not an accusation/i);
    });
  });

  describe('disputes, custody & audit', () => {
    it('lists disputed claims with both parties', async () => {
      const claimant = await makeUser(app);
      const owner = await makeUser(app);
      const report = await makeReport(owner.id);
      await makeClaim(report.id, claimant.id, 'DISPUTED');

      const res = await send(app, 'get', '/api/v1/admin/disputes', admin.token);
      expect(res.status).toBe(200);
      const found = res.body.data.disputes.find(
        (d: { reportPublicId: string }) => d.reportPublicId === report.publicId,
      );
      expect(found).toBeDefined();
      expect(found.claimant.id).toBe(claimant.id);
      expect(found.owner.id).toBe(owner.id);
      expect(found.handover).toBeNull();
    });

    it('creates and updates custody records', async () => {
      const report = await makeReport(admin.id);

      const created = await send(app, 'post', '/api/v1/admin/custody', admin.token, {
        reportPublicId: report.publicId,
        holderLabel: 'Campus Security Desk',
        state: 'RECEIVED',
        conditionNote: 'Stored in locker 12.',
      });
      expect(created.status).toBe(201);
      const recordId = created.body.data.record.id as string;
      expect(created.body.data.record.state).toBe('RECEIVED');
      expect(created.body.data.record.releasedAt).toBeNull();

      const patched = await send(app, 'patch', `/api/v1/admin/custody/${recordId}`, admin.token, {
        state: 'RELEASED',
      });
      expect(patched.status).toBe(200);
      expect(patched.body.data.record.state).toBe('RELEASED');
      expect(patched.body.data.record.releasedAt).not.toBeNull();

      const list = await send(app, 'get', '/api/v1/admin/custody', admin.token);
      expect(list.body.data.records.some((r: { id: string }) => r.id === recordId)).toBe(true);

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'custody.recorded' AND entity_id = $1`,
        [recordId],
      );
      expect(audits.length).toBeGreaterThanOrEqual(1);
    });

    it('paginates the audit log newest-first and filters by action', async () => {
      const res = await send(app, 'get', '/api/v1/admin/audit?action=admin.settings_changed&page=1', admin.token);
      expect(res.status).toBe(200);
      expect(res.body.data.pagination.page).toBe(1);
      expect(res.body.data.events.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.events.every((e: { action: string }) => e.action === 'admin.settings_changed')).toBe(true);

      const dates = res.body.data.events.map((e: { createdAt: string }) => Date.parse(e.createdAt));
      for (let i = 1; i < dates.length; i += 1) expect(dates[i - 1]).toBeGreaterThanOrEqual(dates[i]);
      expect(res.body.data.events[0].actorName).not.toBeNull();
    });
  });

  describe('overview & analytics', () => {
    it('returns real aggregate totals and queues', async () => {
      const res = await send(app, 'get', '/api/v1/admin/overview', admin.token);
      expect(res.status).toBe(200);
      for (const key of ['users', 'reports', 'claims', 'matches', 'conversations', 'messages', 'tags']) {
        expect(Number.isInteger(res.body.data.totals[key])).toBe(true);
        expect(res.body.data.totals[key]).toBeGreaterThanOrEqual(0);
      }
      for (const key of ['openFlags', 'openAbuse', 'pendingClaims', 'disputes', 'expiringSoon', 'unclaimedOverdue']) {
        expect(Number.isInteger(res.body.data.queues[key])).toBe(true);
        expect(res.body.data.queues[key]).toBeGreaterThanOrEqual(0);
      }
      expect(res.body.data.totals.users).toBeGreaterThanOrEqual(3);
    });

    it('matches the analytics contract shape with database-backed numbers', async () => {
      const categorySlug = uniqueId('cat');
      const placeSlug = uniqueId('plc');
      const category = await queryOne<{ id: string }>(
        'INSERT INTO categories (slug, label, icon) VALUES ($1, $2, $3) RETURNING id',
        [categorySlug, 'Test Category', 'Package'],
      );
      const place = await queryOne<{ id: string }>(
        `INSERT INTO places (slug, name, kind, latitude, longitude) VALUES ($1, $2, 'building', 12.9, 77.5) RETURNING id`,
        [placeSlug, 'Test Building'],
      );
      if (!category || !place) throw new Error('fixture insert failed');
      await makeReport(admin.id, { type: 'lost', categoryId: category.id, placeId: place.id });
      await makeReport(admin.id, { type: 'found', categoryId: category.id, placeId: place.id });
      await makeReport(admin.id, { type: 'lost', status: 'ACTIVE', createdDaysAgo: 45 });
      await makeReport(admin.id, { type: 'found', status: 'ACTIVE', createdDaysAgo: 10 });

      const res = await send(app, 'get', '/api/v1/admin/analytics', admin.token);
      expect(res.status).toBe(200);
      const data = res.body.data;

      for (const key of ['lost', 'found', 'active', 'recovered', 'expired', 'archived']) {
        expect(Number.isInteger(data.totals[key]), `totals.${key}`).toBe(true);
      }
      for (const key of ['pending', 'approved', 'rejected', 'disputed', 'total']) {
        expect(Number.isInteger(data.claims[key]), `claims.${key}`).toBe(true);
      }
      for (const key of ['suggested', 'confirmed', 'mismatch']) {
        expect(Number.isInteger(data.matches[key]), `matches.${key}`).toBe(true);
      }
      for (const key of ['recoveryRatePercent', 'avgHoursToRecovery', 'matchConversionPercent']) {
        expect(
          data.rates[key] === null || Number.isFinite(data.rates[key]),
          `rates.${key}`,
        ).toBe(true);
      }
      expect(data.rates.recoveryRatePercent === null || data.rates.recoveryRatePercent <= 100).toBe(true);
      expect(data.rates.matchConversionPercent === null || data.rates.matchConversionPercent <= 100).toBe(true);
      expect(data.rates.avgHoursToRecovery === null || data.rates.avgHoursToRecovery >= 0).toBe(true);

      const catRow = data.byCategory.find((c: { slug: string }) => c.slug === categorySlug);
      expect(catRow).toBeDefined();
      expect(catRow.lost).toBe(1);
      expect(catRow.found).toBe(1);

      const placeRow = data.byPlace.find((p: { slug: string }) => p.slug === placeSlug);
      expect(placeRow).toBeDefined();
      expect(placeRow.lost).toBe(1);
      expect(placeRow.found).toBe(1);

      expect(data.byStatus.length).toBeGreaterThanOrEqual(1);
      expect(data.overTime).toHaveLength(30);
      expect(data.overTime[0].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(data.overTime[29].date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(Array.isArray(data.heatmap)).toBe(true);
      for (const point of data.heatmap) {
        expect(Number.isFinite(point.lat)).toBe(true);
        expect(Number.isFinite(point.lng)).toBe(true);
        expect(Number.isInteger(point.count)).toBe(true);
      }

      for (const key of ['openFlags', 'openAbuse', 'pendingClaims', 'expiringSoon', 'unclaimedOverdue']) {
        expect(Number.isInteger(data.queues[key]), `queues.${key}`).toBe(true);
      }
      expect(Number.isInteger(data.moderation.actionsLast7Days)).toBe(true);
      expect(Number.isInteger(data.moderation.openTickets)).toBe(true);
      expect(Number.isInteger(data.reputation.totalPointsAwarded)).toBe(true);
      expect(Array.isArray(data.reputation.topUsers)).toBe(true);

      const dbLost = await queryOne<{ n: number }>(
        `SELECT count(*)::int AS n FROM item_reports WHERE type = 'lost'`,
      );
      expect(data.totals.lost).toBeGreaterThanOrEqual(dbLost?.n ?? 0);
    });

    it('counts reports that are overdue and unclaimed', async () => {
      const before = await send(app, 'get', '/api/v1/admin/analytics', admin.token);
      await makeReport(admin.id, { type: 'lost', status: 'ACTIVE', createdDaysAgo: 45 });
      const after = await send(app, 'get', '/api/v1/admin/analytics', admin.token);
      expect(after.body.data.queues.unclaimedOverdue).toBeGreaterThanOrEqual(
        before.body.data.queues.unclaimedOverdue + 1,
      );
    });
  });

  describe('maintenance', () => {
    it('expires overdue unclaimed reports and notifies the owner', async () => {
      const owner = await makeUser(app);
      const report = await makeReport(owner.id, { type: 'lost', status: 'ACTIVE', createdDaysAgo: 45 });

      const summary = await runMaintenance();
      expect(summary.expiredReports).toBeGreaterThanOrEqual(1);

      const row = await queryOne<{ status: string; expired_at: Date | null }>(
        'SELECT status, expired_at FROM item_reports WHERE public_id = $1',
        [report.publicId],
      );
      expect(row?.status).toBe('EXPIRED');
      expect(row?.expired_at).not.toBeNull();

      const notices = await query<{ id: string }>(
        `SELECT id FROM notifications WHERE user_id = $1 AND kind = 'report_expiring' AND payload->>'reportPublicId' = $2`,
        [owner.id, report.publicId],
      );
      expect(notices.length).toBeGreaterThanOrEqual(1);
    });

    it('is safe to run twice', async () => {
      const first = await runMaintenance();
      const second = await runMaintenance();
      expect(second.expiredReports).toBeLessThanOrEqual(first.expiredReports);
      expect(Number.isInteger(second.skipped)).toBe(true);
    });
  });

  describe('admin claims override', () => {
    it('requires a reason and moves the claim', async () => {
      const claimant = await makeUser(app);
      const owner = await makeUser(app);
      const report = await makeReport(owner.id);
      const claim = await makeClaim(report.id, claimant.id, 'UNDER_REVIEW');

      const noReason = await send(app, 'post', `/api/v1/admin/claims/${claim.publicId}/decision`, admin.token, {
        decision: 'APPROVED',
      });
      expect(noReason.status).toBe(422);

      const res = await send(app, 'post', `/api/v1/admin/claims/${claim.publicId}/decision`, admin.token, {
        decision: 'APPROVED',
        reason: 'Evidence and secret-signal challenge both check out.',
      });
      expect(res.status).toBe(200);
      expect(res.body.data.claim.status).toBe('APPROVED');

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'claim.decided' AND entity_id = $1`,
        [claim.publicId],
      );
      expect(audits.length).toBe(1);
    });
  });
});
