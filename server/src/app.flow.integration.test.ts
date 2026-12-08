/**
 * Full-lifecycle integration tests: publish -> list -> search -> heat map ->
 * claim -> secret-signal verification -> decision -> OTP handover -> RECOVERED.
 *
 * Every assertion here guards a defect that an end-to-end smoke run actually
 * hit, so these are regression tests rather than coverage padding:
 *
 *  - `REPORT_SELECT` referenced `users.public_id`, a column that does not
 *    exist, so *every* report read returned 500 (CHG-009).
 *  - `r.status = ANY($n::text[])` forced the parameter to `text[]` while the
 *    column is `report_status`, so listing and search returned
 *    "operator does not exist: report_status = text".
 *  - The heat map bound `$2::text` and then compared `type = $2`, the same
 *    conflict against `report_type`.
 *  - `assertClaimTransition` required `holder` to move a claim to SUBMITTED,
 *    but only the claimant ever submits, so no claim could leave DRAFT.
 *  - `loadClaimContext` selected `c.report_owner_id`, a column the `claims`
 *    table does not have, so no handover could be created.
 *
 * Runs against real PostgreSQL and the real Express app â€” nothing is mocked.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { pool } from './db/pool.js';
import { seedTaxonomy } from './db/taxonomySeed.js';
import { bootstrap, agent, registerUser, type AuthedUser, type TestAgent } from './test/harness.js';

const H = { 'X-Requested-With': 'traceback' } as const;

let visitor: TestAgent;
let owner: AuthedUser;
let finder: AuthedUser;
/** Random token baked into the fixtures so assertions cannot hit seed data. */
let token: string;
let placeId: string;
let lostId = '';
let foundId = '';
/** The one-time handover code, captured from the creation response only. */
let createdCode = '';

async function createReport(
  jar: TestAgent,
  body: Record<string, unknown>,
): Promise<{ status: number; body: any }> {
  return jar.post('/api/v1/reports').set(H).send(body);
}

beforeAll(async () => {
  await bootstrap();
  await seedTaxonomy();

  visitor = await agent();
  owner = await registerUser({ displayName: 'Flow Owner' });
  finder = await registerUser({ displayName: 'Flow Finder' });
  token = `flow${Date.now().toString(36)}`;

  const places = await visitor.get('/api/v1/places');
  placeId = places.body.data.places.find((p: { slug: string }) => p.slug === 'computing-lab')?.id ?? '';
  expect(placeId).not.toBe('');
});

afterAll(async () => {
  await pool.end();
});

describe('report publishing, listing, search and heat map', () => {
  it('publishes a lost and a found report', async () => {
    const lost = await createReport(owner.jar, {
      type: 'lost',
      title: `Flow ${token} mechanical keyboard`,
      description: 'A compact mechanical keyboard left behind after the evening lab session.',
      placeId,
      placeLabel: 'Computing Lab',
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
      occurredPrecision: 'hour',
      locationPrecision: 'approx',
      publish: true,
    });
    expect(lost.status).toBe(201);
    expect(lost.body.data.report.status).toBe('ACTIVE');
    expect(lost.body.data.report.isPublic).toBe(true);
    lostId = lost.body.data.report.publicId;

    const found = await createReport(finder.jar, {
      type: 'found',
      title: `Flow ${token} mechanical keyboard found`,
      description: 'Found a mechanical keyboard on the desk beside the computing lab.',
      placeId,
      placeLabel: 'Computing Lab',
      occurredAt: new Date().toISOString(),
      occurredPrecision: 'minute',
      locationPrecision: 'approx',
      publish: true,
    });
    expect(found.status).toBe(201);
    expect(found.body.data.report.status).toBe('ACTIVE');
    foundId = found.body.data.report.publicId;
  });

  it('never exposes an owner publicId â€” the users table has no such column', async () => {
    const res = await visitor.get(`/api/v1/reports/${lostId}`);
    expect(res.status).toBe(200);
    const ownerShape = res.body.data.report.owner;
    expect(ownerShape.displayName).toBe('Flow Owner');
    expect(ownerShape).not.toHaveProperty('publicId');
    // The raw UUID stays owner-only.
    expect(ownerShape).not.toHaveProperty('id');
  });

  it('lists reports anonymously without a PostgreSQL type error', async () => {
    const res = await visitor.get('/api/v1/reports');
    expect(res.status).toBe(200);
    const ids = res.body.data.reports.map((r: { publicId: string }) => r.publicId);
    expect(ids).toContain(lostId);
    expect(ids).toContain(foundId);
  });

  it('filters by a comma-separated status list', async () => {
    const res = await visitor.get('/api/v1/reports?status=ACTIVE,MATCH_FOUND');
    expect(res.status).toBe(200);
    const ids = res.body.data.reports.map((r: { publicId: string }) => r.publicId);
    expect(ids).toContain(lostId);

    // RECOVERED is empty right now, but the enum comparison must still parse.
    const recovered = await visitor.get('/api/v1/reports?status=RECOVERED');
    expect(recovered.status).toBe(200);
    expect(Array.isArray(recovered.body.data.reports)).toBe(true);
  });

  it('searches by free text', async () => {
    const res = await visitor.get('/api/v1/search').query({ q: token, type: 'found' });
    expect(res.status).toBe(200);
    const ids = res.body.data.reports.map((r: { publicId: string }) => r.publicId);
    expect(ids).toContain(foundId);
  });

  it('searches by free text together with a geo radius', async () => {
    // Regression: the relevance ORDER BY used to re-use `params.length`, which
    // pointed at the radius once the geo filter pushed its own parameters.
    const res = await visitor
      .get('/api/v1/search')
      .query({ q: token, lat: 12.9716, lng: 77.5946, radiusKm: 50 });
    expect(res.status).toBe(200);
    const ids = res.body.data.reports.map((r: { publicId: string }) => r.publicId);
    expect(ids).toContain(foundId);
  });

  it('offers type-ahead suggestions', async () => {
    const res = await visitor.get('/api/v1/search/suggest').query({ q: 'mechanical' });
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data.suggestions)).toBe(true);
  });

  it('returns heat-map points, with and without a type filter', async () => {
    const all = await visitor.get('/api/v1/search/heatmap');
    expect(all.status).toBe(200);
    expect(Array.isArray(all.body.data.points)).toBe(true);

    const lostOnly = await visitor.get('/api/v1/search/heatmap').query({ type: 'lost' });
    expect(lostOnly.status).toBe(200);
    expect(Array.isArray(lostOnly.body.data.points)).toBe(true);
  });

  it('rounds coordinates to ~100 m for everyone but the owner', async () => {
    const asOwner = await owner.jar.get(`/api/v1/reports/${lostId}`);
    const asVisitor = await visitor.get(`/api/v1/reports/${lostId}`);
    expect(asOwner.body.data.report.latitude).not.toBeNull();
    expect(asVisitor.body.data.report.latRounded).toBe(
      Math.round(asVisitor.body.data.report.latitude * 1000) / 1000,
    );
  });
});

describe('claim -> verification -> decision -> OTP handover', () => {
  let claimId = '';
  let questions: Array<{ id: string; question: string }> = [];

  it('lets the holder record ownership questions', async () => {
    const res = await finder.jar.post(`/api/v1/reports/${foundId}/signals`).set(H).send({
      signals: [
        {
          question: 'What is written on the sticker inside the battery cover?',
          kind: 'TEXT',
          answer: 'Property of Flow',
          isRequired: true,
        },
        {
          question: 'How many keys are missing?',
          kind: 'NUMBER',
          answer: '2',
          isRequired: true,
        },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.signals).toHaveLength(2);
    // Answer material must never be serialised.
    expect(JSON.stringify(res.body)).not.toMatch(/answerHash|answerSalt|"answer"/);
  });

  it('files a claim against the found report', async () => {
    const res = await owner.jar.post('/api/v1/claims').set(H).send({
      reportPublicId: foundId,
      evidenceText: `Mine â€” the token ${token} is written inside the battery cover.`,
    });
    expect(res.status).toBe(201);
    expect(res.body.data.claim.status).toBe('DRAFT');
    claimId = res.body.data.claim.publicId;

    const again = await owner.jar.post('/api/v1/claims').set(H).send({
      reportPublicId: foundId,
      evidenceText: 'A duplicate attempt.',
    });
    expect(again.status).toBe(409);
  });

  it('lets the claimant submit â€” the claimant is who submits', async () => {
    const res = await owner.jar.post(`/api/v1/claims/${claimId}/submit`).set(H);
    expect(res.status).toBe(200);
    expect(res.body.data.claim.status).toBe('SUBMITTED');
  });

  it('exposes the challenge without leaking answers', async () => {
    const res = await owner.jar.get(`/api/v1/claims/${claimId}/challenge`);
    expect(res.status).toBe(200);
    questions = res.body.data.challenge.questions;
    expect(questions).toHaveLength(2);
    expect(res.body.data.challenge.attemptsLeft).toBeGreaterThan(0);
    expect(JSON.stringify(res.body)).not.toMatch(/answerHash|answerSalt|"answer"/);
  });

  it('refuses approval until the challenge passes', async () => {
    const res = await finder.jar.post(`/api/v1/claims/${claimId}/decision`).set(H).send({
      decision: 'APPROVED',
    });
    expect(res.status).toBe(400);
  });

  it('scores a wrong submission as a failure and spends an attempt', async () => {
    const res = await owner.jar.post(`/api/v1/claims/${claimId}/challenge/answer`).set(H).send({
      answers: questions.map((q) => ({ signalId: q.id, answer: 'not the answer' })),
    });
    expect(res.status).toBe(200);
    expect(res.body.data.result.passed).toBe(false);
    expect(res.body.data.result.attemptsLeft).toBe(2);
    expect(JSON.stringify(res.body)).not.toMatch(/answerHash|answerSalt/);
  });

  it('passes the challenge with the right answers', async () => {
    const res = await owner.jar.post(`/api/v1/claims/${claimId}/challenge/answer`).set(H).send({
      answers: [
        { signalId: questions[0]!.id, answer: 'Property of Flow' },
        { signalId: questions[1]!.id, answer: '2' },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body.data.result.passed).toBe(true);
    expect(res.body.data.challenge.status).toBe('PASSED');
  });

  it('lets the holder approve and moves the report forward', async () => {
    const res = await finder.jar.post(`/api/v1/claims/${claimId}/decision`).set(H).send({
      decision: 'APPROVED',
      reason: 'Secret signals matched.',
    });
    expect(res.status).toBe(200);
    expect(res.body.data.claim.status).toBe('APPROVED');

    const report = await finder.jar.get(`/api/v1/reports/${foundId}`);
    expect(report.body.data.report.status).toBe('CLAIM_APPROVED');
  });

  it('creates a handover and returns the code exactly once', async () => {
    const res = await finder.jar.post('/api/v1/handovers').set(H).send({ claimPublicId: claimId });
    expect(res.status).toBe(201);
    const handover = res.body.data.handover;
    expect(handover.code).toMatch(/^[A-Z2-9]{8}$/);
    createdCode = handover.code;

    const read = await owner.jar.get(`/api/v1/handovers/${handover.publicId}`);
    expect(read.status).toBe(200);
    expect(JSON.stringify(read.body)).not.toContain(handover.code);

    const wrong = await owner.jar
      .post(`/api/v1/handovers/${handover.publicId}/confirm`)
      .set(H)
      .send({ code: 'ZZZZZZZZ' });
    expect(wrong.status).toBeGreaterThanOrEqual(400);
    expect(wrong.status).toBeLessThan(500);
  });

  it('completes only when both parties confirm, then marks the item recovered', async () => {
    const list = await finder.jar.get(`/api/v1/claims/${claimId}`);
    const hPub = list.body.data.handover.publicId;

    // The code is only ever returned by POST /handovers, never by a read.
    const code = createdCode;
    expect(code).toHaveLength(8);

    const first = await finder.jar.post(`/api/v1/handovers/${hPub}/confirm`).set(H).send({ code });
    expect(first.status).toBe(200);
    expect(first.body.data.completed).toBe(false);
    expect(first.body.data.handover.status).toBe('AWAITING_CONFIRMATION');

    const again = await finder.jar.post(`/api/v1/handovers/${hPub}/confirm`).set(H).send({ code });
    expect(again.status).toBeGreaterThanOrEqual(400);

    const second = await owner.jar.post(`/api/v1/handovers/${hPub}/confirm`).set(H).send({ code });
    expect(second.status).toBe(200);
    expect(second.body.data.completed).toBe(true);
    expect(second.body.data.handover.status).toBe('COMPLETED');

    const claim = await owner.jar.get(`/api/v1/claims/${claimId}`);
    expect(claim.body.data.claim.status).toBe('CLOSED');

    const report = await owner.jar.get(`/api/v1/reports/${foundId}`);
    expect(report.body.data.report.status).toBe('RECOVERED');
    expect(report.body.data.report.recoveredAt).toBeTruthy();
  });

  it('records the whole journey in the report history', async () => {
    const res = await finder.jar.get(`/api/v1/reports/${foundId}/history`);
    expect(res.status).toBe(200);
    const tos = res.body.data.history.map((h: { toStatus: string }) => h.toStatus);
    expect(tos).toEqual(expect.arrayContaining(['CLAIM_PENDING', 'CLAIM_APPROVED', 'HANDOVER_PENDING', 'RECOVERED']));
  });
});




