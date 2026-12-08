import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { signAccessToken, type Role } from '../../http/auth.js';
import { query, queryOne } from '../../db/pool.js';
import { bootstrap, uniqueEmail } from '../../test/harness.js';
import { newTagPublicId } from './qr.service.js';

const CLIENT_HEADER = { 'X-Requested-With': 'traceback' } as const;

interface TestUser {
  id: string;
  email: string;
  token: string;
}

let seq = 0;
const uniqueId = (prefix: string): string => {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq}${Math.random().toString(36).slice(2, 6)}`;
};

async function makeUser(app: Express, role: Role = 'user'): Promise<TestUser> {
  const email = uniqueEmail('qr');
  const displayName = `Tester ${seq}`;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO users (email, email_normalized, password_hash, display_name, role, status, email_verified_at)
     VALUES ($1, $2, 'not-a-real-hash', $3, $4::user_role, 'active', now())
     RETURNING id`,
    [email, email.toLowerCase(), displayName, role],
  );
  if (!row) throw new Error('makeUser failed');
  const token = signAccessToken(
    { id: row.id, email, displayName, role, emailVerified: true },
    randomUUID(),
  );
  return { id: row.id, email, token };
}

async function makeReport(
  ownerId: string,
  type: 'lost' | 'found' = 'found',
  status = 'ACTIVE',
): Promise<{ id: string; publicId: string }> {
  const publicId = uniqueId('rep');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO item_reports
       (public_id, owner_user_id, type, title, description, place_label, occurred_at, status,
        category_slug, latitude, longitude)
     VALUES ($1, $2, $3, 'Black Sony headphones', 'Over-ear headphones with a torn left cushion.',
             'Transit Hub', now() - interval '1 day', $4, 'electronics', 12.9716, 77.5946)
     RETURNING id`,
    [publicId, ownerId, type, status],
  );
  if (!row) throw new Error('makeReport failed');
  return { id: row.id, publicId };
}

describe('qr return tags', () => {
  let app: Express;

  beforeAll(async () => {
    app = await bootstrap();
  });

  describe('tag id generation (pure)', () => {
    it('produces tk_ + 16 base62 characters and never repeats', () => {
      const ids = new Set<string>();
      for (let i = 0; i < 200; i += 1) ids.add(newTagPublicId());
      expect(ids.size).toBe(200);
      for (const id of ids) expect(id).toMatch(/^tk_[0-9A-Za-z]{16}$/);
    });
  });

  describe('creation & listing', () => {
    it('creates an unbound tag with a PNG data URL', async () => {
      const user = await makeUser(app);
      const res = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ purpose: 'label' });

      expect(res.status).toBe(201);
      const { tag, url, pngDataUrl } = res.body.data;
      expect(tag.publicId).toMatch(/^tk_[0-9A-Za-z]{16}$/);
      expect(tag.status).toBe('ACTIVE');
      expect(tag.reportPublicId).toBeNull();
      expect(url).toBe(`${process.env['CLIENT_URL'] ?? 'http://localhost:5173'}/t/${tag.publicId}`);
      expect(pngDataUrl.startsWith('data:image/png;base64,')).toBe(true);
      expect(pngDataUrl.length).toBeGreaterThan(200);

      const listed = await request(app)
        .get('/api/v1/qr/tags')
        .set('Authorization', `Bearer ${user.token}`);
      expect(listed.body.data.tags.some((t: { publicId: string }) => t.publicId === tag.publicId)).toBe(true);
    });

    it('binds a tag to an owned report and refuses other people’s reports', async () => {
      const owner = await makeUser(app);
      const other = await makeUser(app);
      const report = await makeReport(owner.id);

      const mine = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reportPublicId: report.publicId, purpose: 'claim' });
      expect(mine.status).toBe(201);
      expect(mine.body.data.tag.status).toBe('BOUND');
      expect(mine.body.data.tag.reportPublicId).toBe(report.publicId);

      const theirs = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${other.token}`)
        .send({ reportPublicId: report.publicId, purpose: 'label' });
      expect(theirs.status).toBe(403);

      const badPurpose = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ purpose: 'banana' });
      expect(badPurpose.status).toBe(422);
    });
  });

  describe('public payload', () => {
    it('serves the tag anonymously with no owner contact details', async () => {
      const owner = await makeUser(app);
      const report = await makeReport(owner.id, 'found');
      const created = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reportPublicId: report.publicId, purpose: 'label' });
      const publicId = created.body.data.tag.publicId as string;

      const res = await request(app).get(`/api/v1/qr/${publicId}`);
      expect(res.status).toBe(200);
      const tag = res.body.data.tag;
      expect(tag.publicId).toBe(publicId);
      expect(tag.purpose).toBe('label');
      expect(tag.status).toBe('BOUND');
      expect(tag.report).toEqual({ publicId: report.publicId, type: 'found', title: 'Black Sony headphones' });
      expect(tag.canClaim).toBe(true);

      const raw = JSON.stringify(tag);
      expect(raw).not.toContain(owner.email);
      expect(raw).not.toContain('12.9716');
      expect(raw).not.toContain('77.5946');
      expect(raw).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    });

    it('404s a revoked tag with a friendly message', async () => {
      const owner = await makeUser(app);
      const created = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ purpose: 'handover' });
      const publicId = created.body.data.tag.publicId as string;

      const revoked = await request(app)
        .post(`/api/v1/qr/tags/${publicId}/revoke`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(revoked.status).toBe(200);
      expect(revoked.body.data.tag.status).toBe('REVOKED');

      const after = await request(app).get(`/api/v1/qr/${publicId}`);
      expect(after.status).toBe(404);
      expect(after.body.error.message).toMatch(/no longer active/i);
    });

    it('refuses to let a stranger revoke a tag', async () => {
      const owner = await makeUser(app);
      const stranger = await makeUser(app);
      const created = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ purpose: 'label' });
      const publicId = created.body.data.tag.publicId as string;

      const res = await request(app)
        .post(`/api/v1/qr/tags/${publicId}/revoke`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${stranger.token}`);
      expect(res.status).toBe(403);
    });
  });

  describe('scanning', () => {
    it('reports an owner scan of their own tag', async () => {
      const owner = await makeUser(app);
      const report = await makeReport(owner.id);
      const created = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reportPublicId: report.publicId, purpose: 'label' });
      const publicId = created.body.data.tag.publicId as string;

      const res = await request(app)
        .post(`/api/v1/qr/${publicId}/scan`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.ownTag).toBe(true);
      expect(res.body.data.scanCount).toBe(1);
      expect(res.body.data.report.publicId).toBe(report.publicId);
      expect(res.body.data.conversationId).toBeUndefined();
    });

    it('relays a stranger’s scan to the owner through a conversation', async () => {
      const owner = await makeUser(app);
      const finder = await makeUser(app);
      const report = await makeReport(owner.id);
      const created = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ reportPublicId: report.publicId, purpose: 'label' });
      const publicId = created.body.data.tag.publicId as string;

      const res = await request(app)
        .post(`/api/v1/qr/${publicId}/scan`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${finder.token}`);
      expect(res.status).toBe(200);
      expect(res.body.data.relayedToOwner).toBe(true);
      expect(res.body.data.conversationId).toMatch(/^[0-9a-f-]{36}$/);

      const ownerNotices = await query<{ id: string }>(
        `SELECT id FROM notifications WHERE user_id = $1 AND kind = 'qr_scanned'`,
        [owner.id],
      );
      expect(ownerNotices.length).toBeGreaterThanOrEqual(1);

      const audits = await query<{ id: string }>(
        `SELECT id FROM audit_logs WHERE action = 'qr.scanned' AND entity_id = $1`,
        [publicId],
      );
      expect(audits.length).toBeGreaterThanOrEqual(1);

      const repeat = await request(app)
        .post(`/api/v1/qr/${publicId}/scan`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${finder.token}`);
      expect(repeat.body.data.conversationId).toBe(res.body.data.conversationId);
      expect(repeat.body.data.scanCount).toBe(2);
    });

    it('cannot scan a revoked tag', async () => {
      const owner = await makeUser(app);
      const scanner = await makeUser(app);
      const created = await request(app)
        .post('/api/v1/qr/tags')
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ purpose: 'label' });
      const publicId = created.body.data.tag.publicId as string;

      await request(app)
        .post(`/api/v1/qr/tags/${publicId}/revoke`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${owner.token}`);

      const res = await request(app)
        .post(`/api/v1/qr/${publicId}/scan`)
        .set(CLIENT_HEADER)
        .set('Authorization', `Bearer ${scanner.token}`);
      expect(res.status).toBe(404);
    });
  });
});
