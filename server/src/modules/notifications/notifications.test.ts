import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { signAccessToken, type Role } from '../../http/auth.js';
import { queryOne, query } from '../../db/pool.js';
import { bootstrap, uniqueEmail } from '../../test/harness.js';
import { notify } from './notify.js';
import { list, markRead, unreadCount } from './notifications.service.js';

const CLIENT_HEADER = { 'X-Requested-With': 'traceback' } as const;

interface TestUser {
  id: string;
  token: string;
}

let seq = 0;

async function makeUser(app: Express, role: Role = 'user'): Promise<TestUser> {
  const email = uniqueEmail('ntf');
  const displayName = `Tester ${seq++}`;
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

describe('notifications', () => {
  let app: Express;

  beforeAll(async () => {
    app = await bootstrap();
  });

  it('lists newest first with a live unread count', async () => {
    const user = await makeUser(app);

    await notify(user.id, 'match_found', 'Possible match', 'A found item looks like your lost report.', '/matches');
    await notify(user.id, 'claim_submitted', 'New claim', 'Someone filed a claim on your report.', '/claims');

    const res = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${user.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.notifications).toHaveLength(2);
    expect(res.body.data.unread).toBe(2);

    const dates = res.body.data.notifications.map((n: { createdAt: string }) => Date.parse(n.createdAt));
    expect(dates[0]).toBeGreaterThanOrEqual(dates[1]);
    expect(res.body.data.notifications[0].title).toBe('New claim');
    expect(res.body.data.notifications[0].readAt).toBeNull();
  });

  it('filters to unread only when asked', async () => {
    const user = await makeUser(app);
    await notify(user.id, 'report_status', 'Kept', 'Body one.', null);
    await notify(user.id, 'report_status', 'Read already', 'Body two.', null);

    const all = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${user.token}`);
    const firstId = all.body.data.notifications[all.body.data.notifications.length - 1].id as string;

    await request(app)
      .post('/api/v1/notifications/read')
      .set(CLIENT_HEADER)
      .set('Authorization', `Bearer ${user.token}`)
      .send({ ids: [firstId] });

    const unread = await request(app)
      .get('/api/v1/notifications?unread=true')
      .set('Authorization', `Bearer ${user.token}`);
    expect(unread.body.data.unread).toBe(1);
    expect(unread.body.data.notifications).toHaveLength(1);
    expect(unread.body.data.notifications[0].title).toBe('Read already');
  });

  it('marks everything read when ids are omitted', async () => {
    const user = await makeUser(app);
    await notify(user.id, 'qr_scanned', 'Tag scanned', 'Someone scanned your tag.', null);
    await notify(user.id, 'qr_scanned', 'Tag scanned again', 'Someone scanned your tag.', null);

    const res = await request(app)
      .post('/api/v1/notifications/read')
      .set(CLIENT_HEADER)
      .set('Authorization', `Bearer ${user.token}`)
      .send({});
    expect(res.status).toBe(200);
    expect(res.body.data.updated).toBe(2);

    const after = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${user.token}`);
    expect(after.body.data.unread).toBe(0);
    expect(after.body.data.notifications.every((n: { readAt: string | null }) => n.readAt !== null)).toBe(true);
  });

  it('never marks another user’s notifications as read', async () => {
    const a = await makeUser(app);
    const b = await makeUser(app);
    await notify(a.id, 'match_found', 'Private', 'Only for A.', null);

    const res = await request(app)
      .post('/api/v1/notifications/read')
      .set(CLIENT_HEADER)
      .set('Authorization', `Bearer ${b.token}`)
      .send({});
    expect(res.body.data.updated).toBe(0);
    expect(await unreadCount(a.id)).toBe(1);
  });

  it('rejects malformed ids before touching the database', async () => {
    const user = await makeUser(app);
    const res = await request(app)
      .post('/api/v1/notifications/read')
      .set(CLIENT_HEADER)
      .set('Authorization', `Bearer ${user.token}`)
      .send({ ids: ['not-a-uuid'] });
    expect(res.status).toBe(422);
  });

  it('service helpers agree with the endpoint', async () => {
    const user = await makeUser(app);
    await notify(user.id, 'abuse_resolved', 'Reviewed', 'Your report was reviewed.', null);

    const listed = await list(user.id, { limit: 10 });
    expect(listed.notifications).toHaveLength(1);
    expect(listed.unread).toBe(1);

    const updated = await markRead(user.id, [listed.notifications[0]!.id]);
    expect(updated).toBe(1);
    expect(await unreadCount(user.id)).toBe(0);
  });

  it('keeps notification payloads free of contact details', async () => {
    const user = await makeUser(app);
    await query(
      `INSERT INTO notifications (user_id, kind, title, body, payload)
       VALUES ($1, 'message_received', 'New message about a claim', 'You have a new message waiting.', $2::jsonb)`,
      [user.id, JSON.stringify({ conversationId: randomUUID() })],
    );

    const res = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${user.token}`);
    const raw = JSON.stringify(res.body.data.notifications[0]);
    expect(raw).not.toMatch(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    expect(raw).not.toMatch(/\b\d{10}\b/);
  });
});
