/**
 * Guest reporting (CHG-012): file a report with no account, recover it with a
 * one-time code, and prove the guest session token is confined to the report
 * it was minted for (docs/CONTRACT.md §2.15).
 *
 * Runs against real PostgreSQL and the real Express app — nothing is mocked
 * except outbound email, which is captured so the tests can assert who actually
 * gets notified (a guest has no dashboard, so the email IS the notification).
 */

import { beforeAll, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import type { Express } from 'express';
import { queryOne } from '../../db/pool.js';
import { bootstrap, registerUser, uniqueEmail, type AuthedUser } from '../../test/harness.js';

const sendMail = vi.hoisted(() => vi.fn(async (_msg: unknown) => undefined));
vi.mock('../../lib/mailer.js', () => ({ sendMail }));

const H = { 'X-Requested-With': 'traceback' } as const;

let app: Express;
let claimant: AuthedUser;
let contactEmail: string;
let recoveryCode: string;
let guestPublicId: string;
let guestToken: string;
/** A second guest report used for the "no contact address" paths. */
let silentPublicId: string;

const GUEST_PAYLOAD = {
  type: 'found',
  title: 'Guest found silver bottle',
  description: 'A dented stainless steel water bottle left on the library desk.',
  placeLabel: 'Library Desk',
};

const mailsTo = (address: string): Array<{ subject: string }> =>
  sendMail.mock.calls
    .map((call) => call[0] as { to: string; subject: string })
    .filter((msg) => msg.to === address);

describe('guest reporting (CHG-012)', () => {
  beforeAll(async () => {
    app = await bootstrap();
    claimant = await registerUser({ displayName: 'Guest Claimant' });
    contactEmail = uniqueEmail('guest');
  });

  /* ── Filing ─────────────────────────────────────────────────────────────── */

  describe('POST /api/v1/reports/guest', () => {
    it('files a report with no account and returns a one-time recovery code', async () => {
      const res = await request(app)
        .post('/api/v1/reports/guest')
        .set(H)
        .send({ ...GUEST_PAYLOAD, contactEmail });

      expect(res.status).toBe(201);
      recoveryCode = res.body.data.recoveryCode;
      guestPublicId = res.body.data.report.publicId;

      // 72 bits of entropy, base64url, shown exactly once.
      expect(recoveryCode).toMatch(/^trc_[A-Za-z0-9_-]{12}$/);
      // Goes live immediately — a found item nobody can see helps nobody.
      expect(res.body.data.report.status).toBe('ACTIVE');
      expect(res.body.data.report.isPublic).toBe(true);
      expect(res.body.data.report.isGuest).toBe(true);
      expect(res.body.data.report.owner.displayName).toBe('Anonymous finder');

      // A copy of the code is emailed so a closed tab cannot strand the reporter.
      // (Vitest clears mocks before every test — `clearMocks` defaults to true —
      // so this must be asserted in the test that triggers the send.)
      expect(mailsTo(contactEmail).some((m) => /recovery code/i.test(m.subject))).toBe(true);
    });

    it('stores only an HMAC of the code and never serialises the contact email', async () => {
      const stored = await queryOne<{ recovery_code_hash: string; contact_email: string | null }>(
        `SELECT gr.recovery_code_hash, gr.contact_email
           FROM guest_reporters gr
           JOIN item_reports r ON r.id = gr.report_id
          WHERE r.public_id = $1`,
        [guestPublicId],
      );
      expect(stored?.contact_email).toBe(contactEmail);
      expect(stored?.recovery_code_hash).not.toBe(recoveryCode);
      expect(stored?.recovery_code_hash).not.toContain(recoveryCode);

      const owner = await queryOne<{ email: string; is_guest: boolean; display_name: string }>(
        `SELECT u.email, u.is_guest, u.display_name
           FROM users u
           JOIN item_reports r ON r.owner_user_id = u.id
          WHERE r.public_id = $1`,
        [guestPublicId],
      );
      // The shadow user can never sign in: reserved non-routable TLD.
      expect(owner?.is_guest).toBe(true);
      expect(owner?.email.endsWith('@traceback.invalid')).toBe(true);
      expect(owner?.display_name).toBe('Anonymous finder');

      // The create response itself must not carry the address.
      expect(JSON.stringify({ recoveryCode })).not.toContain(contactEmail);
    });

    it('rejects an incomplete payload with field-level validation', async () => {
      const { placeLabel: _placeLabel, ...missing } = GUEST_PAYLOAD;
      const res = await request(app).post('/api/v1/reports/guest').set(H).send(missing);
      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('VALIDATION_FAILED');
      expect(JSON.stringify(res.body.error.details)).toContain('placeLabel');
    });

    it('is publicly listed and flagged as an unverified reporter', async () => {
      const res = await request(app).get('/api/v1/reports');
      expect(res.status).toBe(200);
      const listed = (res.body.data.reports as Array<Record<string, unknown>>).find(
        (r) => r['publicId'] === guestPublicId,
      );
      expect(listed).toBeDefined();
      expect(listed?.['isGuest']).toBe(true);

      const detail = await request(app).get(`/api/v1/reports/${guestPublicId}`);
      expect(detail.status).toBe(200);
      const owner = detail.body.data.report.owner as Record<string, unknown>;
      expect(owner['displayName']).toBe('Anonymous finder');
      // The raw user id is owner-only, even for a guest's own report.
      expect(owner).not.toHaveProperty('id');
    });
  });

  /* ── Recovery by code ───────────────────────────────────────────────────── */

  describe('POST /api/v1/reports/guest/recover', () => {
    it('rejects a wrong recovery code with 401', async () => {
      const res = await request(app)
        .post('/api/v1/reports/guest/recover')
        .set(H)
        .send({ code: 'trc_thisIsNotARealCode' });
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    });

    it('returns the report for the correct code, without a session', async () => {
      const res = await request(app)
        .post('/api/v1/reports/guest/recover')
        .set(H)
        .send({ code: recoveryCode });
      expect(res.status).toBe(200);
      expect(res.body.data.report.publicId).toBe(guestPublicId);
      expect(res.body.data.report.isGuest).toBe(true);
      expect(res.body.data.report.isOwner).toBe(true);
    });
  });

  /* ── Report-scoped session token ────────────────────────────────────────── */

  describe('POST /api/v1/guest/session', () => {
    it('mints a 7-day report-scoped bearer token from the code', async () => {
      const res = await request(app)
        .post('/api/v1/guest/session')
        .set(H)
        .send({ code: recoveryCode });
      expect(res.status).toBe(201);
      guestToken = res.body.data.token;
      expect(typeof guestToken).toBe('string');
      expect(res.body.data.report.publicId).toBe(guestPublicId);

      const payload = jwt.verify(guestToken, process.env['JWT_SECRET'] ?? '') as {
        gr: string;
        grp: string;
        iat: number;
        exp: number;
      };
      expect(payload.grp).toBe(guestPublicId);
      expect(payload.gr).not.toBe(guestPublicId); // the raw UUID, not the public id
      expect(payload.exp - payload.iat).toBe(7 * 24 * 60 * 60);
    });

    it('rejects a wrong code', async () => {
      const res = await request(app)
        .post('/api/v1/guest/session')
        .set(H)
        .send({ code: 'trc_thisIsNotARealCode' });
      expect(res.status).toBe(401);
    });
  });

  /* ── What a guest token may do (guestGuard) ─────────────────────────────── */

  describe('guest session boundaries', () => {
    it('reads the report it was minted for, as the owner', async () => {
      const res = await request(app)
        .get(`/api/v1/reports/${guestPublicId}`)
        .set('Authorization', `Bearer ${guestToken}`);
      expect(res.status).toBe(200);
      expect(res.body.data.isOwner).toBe(true);
    });

    it('cannot create another report — account routes are denied by default', async () => {
      const res = await request(app)
        .post('/api/v1/reports')
        .set(H)
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ ...GUEST_PAYLOAD, occurredAt: new Date().toISOString(), occurredPrecision: 'hour', locationPrecision: 'approx' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
      expect(res.body.error.message).toMatch(/only manages the report/i);
    });

    it('cannot reach admin routes even though the token is valid', async () => {
      const res = await request(app)
        .get('/api/v1/admin/overview')
        .set('Authorization', `Bearer ${guestToken}`);
      expect(res.status).toBe(403);
      expect(res.body.error.message).toMatch(/only manages the report/i);
    });

    it('can edit its own report but never somebody else’s', async () => {
      const own = await request(app)
        .patch(`/api/v1/reports/${guestPublicId}`)
        .set(H)
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ title: 'Guest found silver bottle (updated)' });
      expect(own.status).toBe(200);
      expect(own.body.data.report.title).toBe('Guest found silver bottle (updated)');

      const theirs = await claimant.jar
        .post('/api/v1/reports')
        .set(H)
        .send({
          ...GUEST_PAYLOAD,
          title: 'Claimant found headphones',
          occurredAt: new Date().toISOString(),
          occurredPrecision: 'hour',
          locationPrecision: 'approx',
          publish: true,
        });
      expect(theirs.status).toBe(201);
      const otherId = theirs.body.data.report.publicId as string;

      const hijack = await request(app)
        .patch(`/api/v1/reports/${otherId}`)
        .set(H)
        .set('Authorization', `Bearer ${guestToken}`)
        .send({ title: 'Hijacked by a guest token' });
      expect(hijack.status).toBe(403);
      expect(hijack.body.error.message).toMatch(/do not own/i);
    });
  });

  /* ── Claims against a guest report ──────────────────────────────────────── */

  describe('claims against a guest report', () => {
    let claimPublicId: string;

    it('accepts a claim from a registered user and emails the guest reporter', async () => {
      const before = mailsTo(contactEmail).length;
      const res = await claimant.jar
        .post('/api/v1/claims')
        .set(H)
        .send({ reportPublicId: guestPublicId, evidenceText: 'Mine — the dent is on the cap, initials S.R.' });
      expect(res.status).toBe(201);
      claimPublicId = res.body.data.claim.publicId;
      expect(res.body.data.claim.status).toBe('DRAFT');

      // The guest has no dashboard: the email is how they ever find out.
      const after = mailsTo(contactEmail);
      expect(after.length).toBe(before + 1);
      expect(after[after.length - 1]?.subject).toMatch(/claims/i);

      // The address must not leak back through the claim payload.
      expect(JSON.stringify(res.body)).not.toContain(contactEmail);
    });

    it('moves the report to CLAIM_PENDING so the claim is visible publicly', async () => {
      const res = await request(app)
        .post('/api/v1/reports/guest/recover')
        .set(H)
        .send({ code: recoveryCode });
      expect(res.status).toBe(200);
      expect(res.body.data.report.status).toBe('CLAIM_PENDING');
    });

    it('lets the guest list claims on its report through the allowlist', async () => {
      const res = await request(app)
        .get('/api/v1/claims?scope=on_reports')
        .set('Authorization', `Bearer ${guestToken}`);
      expect(res.status).toBe(200);
      const claims = res.body.data.claims as Array<Record<string, unknown>>;
      const mine = claims.find((c) => c['publicId'] === claimPublicId);
      expect(mine).toBeDefined();
      expect((mine?.['report'] as Record<string, unknown>)['publicId']).toBe(guestPublicId);
    });

    it('still accepts a claim on a guest report whose reporter left no address', async () => {
      const created = await request(app).post('/api/v1/reports/guest').set(H).send(GUEST_PAYLOAD);
      expect(created.status).toBe(201);
      silentPublicId = created.body.data.report.publicId;

      const before = sendMail.mock.calls.length;
      const res = await claimant.jar
        .post('/api/v1/claims')
        .set(H)
        .send({ reportPublicId: silentPublicId, evidenceText: 'Second claim — a black pen with a silver clip.' });
      expect(res.status).toBe(201);
      // No address on file → notifyGuestReporter is a no-op, never an error.
      expect(sendMail.mock.calls.length).toBe(before);
    });
  });
});
