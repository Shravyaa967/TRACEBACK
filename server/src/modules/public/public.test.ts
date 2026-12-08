import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { signAccessToken, type Role } from '../../http/auth.js';
import { query, queryOne } from '../../db/pool.js';
import { bootstrap, uniqueEmail } from '../../test/harness.js';
import { featured, stats } from './public.service.js';

let seq = 0;
const uniqueId = (prefix: string): string => {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq}${Math.random().toString(36).slice(2, 6)}`;
};

async function makeUser(app: Express, role: Role = 'user'): Promise<{ id: string; token: string }> {
  const email = uniqueEmail('pub');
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
  return { id: row.id, token };
}

interface ReportOptions {
  status?: string;
  isPublic?: boolean;
  withImage?: boolean;
}

async function makeReport(ownerId: string, opts: ReportOptions = {}): Promise<string> {
  const publicId = uniqueId('rep');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO item_reports
       (public_id, owner_user_id, type, title, description, place_label, occurred_at, status, is_public)
     VALUES ($1, $2, 'found', 'Silver water bottle', 'A dented stainless steel water bottle.',
             'Engineering Block', now() - interval '3 hours', $3, $4)
     RETURNING id`,
    [publicId, ownerId, opts.status ?? 'ACTIVE', opts.isPublic ?? true],
  );
  if (!row) throw new Error('makeReport failed');

  if (opts.withImage) {
    await query(
      `INSERT INTO report_images (report_id, storage_key, public_url, mime, bytes, is_primary, dominant_color)
       VALUES ($1, $2, $3, 'image/png', 2048, TRUE, '#7f8c8d')`,
      [row.id, `test/${publicId}.png`, `http://localhost:4000/storage/${publicId}.png`],
    );
  }
  return publicId;
}

describe('public endpoints', () => {
  let app: Express;

  beforeAll(async () => {
    app = await bootstrap();
  });

  describe('GET /public/stats', () => {
    it('returns real aggregates that move when data changes', async () => {
      const owner = await makeUser(app);
      const beforeRes = await request(app).get('/api/v1/public/stats');
      expect(beforeRes.status).toBe(200);
      const before = beforeRes.body.data;

      for (const key of [
        'lostCount',
        'foundCount',
        'recoveredCount',
        'activeCount',
        'matchCount',
        'userCount',
      ]) {
        expect(Number.isFinite(before[key]), key).toBe(true);
        expect(before[key], key).toBeGreaterThanOrEqual(0);
      }
      // No recoveries in the test DB yet means there is no data → `null`, not 0.
      expect(before.avgHoursToRecovery === null || before.avgHoursToRecovery > 0).toBe(true);

      const dbBefore = await queryOne<{ n: number }>(
        `SELECT count(*)::int AS n FROM item_reports WHERE type = 'lost'`,
      );
      await makeReport(owner.id);
      await query(
        `INSERT INTO item_reports
           (public_id, owner_user_id, type, title, description, place_label, occurred_at, status)
         VALUES ($1, $2, 'lost', 'Lost umbrella', 'A black folding umbrella with a wooden handle.',
                 'Bus Stop', now() - interval '2 days', 'ACTIVE')`,
        [uniqueId('rep'), owner.id],
      );

      const afterRes = await request(app).get('/api/v1/public/stats');
      const after = afterRes.body.data;
      expect(after.lostCount).toBeGreaterThanOrEqual((dbBefore?.n ?? 0) + 1);
      expect(after.foundCount).toBeGreaterThanOrEqual(before.foundCount);
      expect(after.userCount).toBeGreaterThanOrEqual(before.userCount);
    });

    it('agrees with the service layer', async () => {
      const direct = await stats();
      const res = await request(app).get('/api/v1/public/stats');
      expect(res.body.data.lostCount).toBeGreaterThanOrEqual(direct.lostCount);
      expect(res.body.data.avgHoursToRecovery).toBe(direct.avgHoursToRecovery);
    });
  });

  describe('GET /public/featured', () => {
    it('returns at most six public ACTIVE reports, newest first', async () => {
      const owner = await makeUser(app);
      const withImage = await makeReport(owner.id, { withImage: true });
      const draft = await makeReport(owner.id, { status: 'DRAFT' });
      const hidden = await makeReport(owner.id, { isPublic: false });

      const res = await request(app).get('/api/v1/public/featured');
      expect(res.status).toBe(200);
      const reports = res.body.data.reports as Array<Record<string, unknown>>;
      expect(Array.isArray(reports)).toBe(true);
      expect(reports.length).toBeLessThanOrEqual(6);

      const ids = reports.map((r) => r['publicId']);
      expect(ids).toContain(withImage);
      expect(ids).not.toContain(draft);
      expect(ids).not.toContain(hidden);

      const dates = reports.map((r) => Date.parse(String(r['createdAt'])));
      for (let i = 1; i < dates.length; i += 1) expect(dates[i - 1]).toBeGreaterThanOrEqual(dates[i]);

      const first = reports[0]!;
      expect(typeof first['title']).toBe('string');
      expect(typeof first['type']).toBe('string');
      expect(typeof first['publicId']).toBe('string');
    });

    it('attaches the primary image when one exists', async () => {
      const owner = await makeUser(app);
      const publicId = await makeReport(owner.id, { withImage: true });

      const reports = await featured();
      const row = reports.find((r) => r.publicId === publicId);
      expect(row).toBeDefined();
      expect(row?.imageUrl).toBe(`http://localhost:4000/storage/${publicId}.png`);
      expect(row?.dominantColor).toBe('#7f8c8d');
    });

    it('is a plain array so an empty database renders an empty shelf', async () => {
      const res = await request(app).get('/api/v1/public/featured');
      expect(Array.isArray(res.body.data.reports)).toBe(true);
      const empty = await queryOne<{ n: number }>(
        `SELECT count(*)::int AS n FROM item_reports WHERE status = 'ACTIVE' AND is_public = TRUE`,
      );
      if ((empty?.n ?? 0) === 0) expect(res.body.data.reports).toEqual([]);
    });
  });

  describe('GET /public/how-it-works', () => {
    it('serves static explainer content', async () => {
      const res = await request(app).get('/api/v1/public/how-it-works');
      expect(res.status).toBe(200);
      expect(res.body.data.steps.length).toBeGreaterThanOrEqual(3);
      expect(res.body.data.privacyNotes.length).toBeGreaterThanOrEqual(1);
      expect(res.body.data.steps[0].title).toMatch(/\S/);
    });
  });
});
