import { randomUUID } from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { signAccessToken, type Role } from '../../http/auth.js';
import { queryOne } from '../../db/pool.js';
import { bootstrap, uniqueEmail } from '../../test/harness.js';
import { createRelayConversation, looksLikeContactSharing, pseudonymOf } from './messaging.service.js';

const CLIENT_HEADER = { 'X-Requested-With': 'traceback' } as const;

interface TestUser {
  id: string;
  displayName: string;
  token: string;
}

let seq = 0;
const uniqueId = (prefix: string): string => {
  seq += 1;
  return `${prefix}_${Date.now().toString(36)}${seq}${Math.random().toString(36).slice(2, 6)}`;
};

/** Direct-inserted user + bearer token: bypasses the /auth rate limiter. */
async function makeUser(app: Express, role: Role = 'user'): Promise<TestUser> {
  const email = uniqueEmail('msg');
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
  return { id: row.id, displayName, token };
}

const auth = (user: TestUser): string => `Bearer ${user.token}`;

async function makeReport(ownerId: string, status = 'ACTIVE'): Promise<{ id: string; publicId: string }> {
  const publicId = uniqueId('rep');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO item_reports
       (public_id, owner_user_id, type, title, description, place_label, occurred_at, status, category_slug)
     VALUES ($1, $2, 'found', 'Brown leather wallet', 'A brown leather wallet with a metal clasp.', 'Central Library',
             now() - interval '2 days', $3, 'wallet')
     RETURNING id`,
    [publicId, ownerId, status],
  );
  if (!row) throw new Error('makeReport failed');
  return { id: row.id, publicId };
}

async function makeClaim(
  reportId: string,
  claimantId: string,
  status = 'SUBMITTED',
): Promise<{ id: string; publicId: string }> {
  const publicId = uniqueId('clm');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO claims (public_id, report_id, claimant_id, status, evidence_text)
     VALUES ($1, $2, $3, $4, 'It has my initials stamped inside.')
     RETURNING id`,
    [publicId, reportId, claimantId, status],
  );
  if (!row) throw new Error('makeClaim failed');
  return { id: row.id, publicId };
}

describe('messaging', () => {
  let app: Express;

  beforeAll(async () => {
    app = await bootstrap();
  });

  describe('pseudonyms & contact detection (pure)', () => {
    it('derives a stable u_ + 8 hex pseudonym', () => {
      const a = pseudonymOf('11111111-1111-4111-8111-111111111111');
      expect(a).toMatch(/^u_[0-9a-f]{8}$/);
      expect(pseudonymOf('11111111-1111-4111-8111-111111111111')).toBe(a);
      expect(pseudonymOf('22222222-2222-4222-8222-222222222222')).not.toBe(a);
    });

    it('flags phone numbers, emails and URLs only', () => {
      expect(looksLikeContactSharing('Call me on 98765 43210 please')).toBe(true);
      expect(looksLikeContactSharing('reach me at jane.doe@example.com')).toBe(true);
      expect(looksLikeContactSharing('see https://example.com/where')).toBe(true);
      expect(looksLikeContactSharing('It is a navy blue backpack near the library')).toBe(false);
    });
  });

  describe('claim conversations', () => {
    it('opens one conversation per claim, only for the two parties', async () => {
      const claimant = await makeUser(app);
      const owner = await makeUser(app);
      const outsider = await makeUser(app);

      const report = await makeReport(owner.id);
      const claim = await makeClaim(report.id, claimant.id);

      const first = await request(app)
        .post('/api/v1/conversations')
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ claimPublicId: claim.publicId });
      expect(first.status).toBe(201);
      const conversationId = first.body.data.conversation.id as string;
      expect(conversationId).toMatch(/^[0-9a-f-]{36}$/);
      expect(first.body.data.created).toBe(true);

      const again = await request(app)
        .post('/api/v1/conversations')
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ claimPublicId: claim.publicId });
      expect(again.status).toBe(201);
      expect(again.body.data.created).toBe(false);
      expect(again.body.data.conversation.id).toBe(conversationId);

      const denied = await request(app)
        .post('/api/v1/conversations')
        .set(CLIENT_HEADER)
        .set('Authorization', auth(outsider))
        .send({ claimPublicId: claim.publicId });
      expect(denied.status).toBe(403);
    });

    it('hides the other party name until the claim is approved', async () => {
      const claimant = await makeUser(app);
      const owner = await makeUser(app);

      const report = await makeReport(owner.id);
      const claim = await makeClaim(report.id, claimant.id);

      const opened = await request(app)
        .post('/api/v1/conversations')
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ claimPublicId: claim.publicId });
      expect(opened.status).toBe(201);
      const conversationId = opened.body.data.conversation.id as string;

      const before = await request(app)
        .get('/api/v1/conversations')
        .set('Authorization', auth(claimant));
      const hidden = before.body.data.conversations.find((c: { id: string }) => c.id === conversationId);
      expect(hidden).toBeDefined();
      expect(hidden.otherParty.displayName).toBeNull();
      expect(hidden.otherParty.pseudonym).toMatch(/^u_[0-9a-f]{8}$/);

      await queryOne('UPDATE claims SET status = $2::claim_status WHERE public_id = $1', [
        claim.publicId,
        'APPROVED',
      ]);

      const after = await request(app)
        .get('/api/v1/conversations')
        .set('Authorization', auth(claimant));
      const revealed = after.body.data.conversations.find((c: { id: string }) => c.id === conversationId);
      expect(revealed.otherParty.displayName).toBe(owner.displayName);
    });

    it('locks contact sharing until approval without revealing the reason', async () => {
      const claimant = await makeUser(app);
      const owner = await makeUser(app);

      const report = await makeReport(owner.id);
      const claim = await makeClaim(report.id, claimant.id);

      const opened = await request(app)
        .post('/api/v1/conversations')
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ claimPublicId: claim.publicId });
      const conversationId = opened.body.data.conversation.id as string;

      const clean = await request(app)
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ body: 'I lost this on Tuesday morning near the entrance.' });
      expect(clean.status).toBe(201);
      expect(clean.body.data.contactSharingLocked).toBe(false);
      expect(clean.body.data.message.requiresReview).toBe(false);

      const dirty = await request(app)
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ body: 'Just text me on +91 98765 43210.' });
      expect(dirty.status).toBe(201);
      expect(dirty.body.data.contactSharingLocked).toBe(true);
      expect(dirty.body.data.message.requiresReview).toBe(true);
      expect(Object.keys(dirty.body.data.message)).not.toContain('flagReason');
      expect(JSON.stringify(dirty.body)).not.toContain('regex');

      const tooLong = await request(app)
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ body: 'x'.repeat(4001) });
      expect(tooLong.status).toBe(422);
    });

    it('lists messages for participants only and handles read/unread', async () => {
      const claimant = await makeUser(app);
      const owner = await makeUser(app);
      const outsider = await makeUser(app);

      const report = await makeReport(owner.id);
      const claim = await makeClaim(report.id, claimant.id);

      const opened = await request(app)
        .post('/api/v1/conversations')
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ claimPublicId: claim.publicId });
      const conversationId = opened.body.data.conversation.id as string;

      await request(app)
        .post(`/api/v1/conversations/${conversationId}/messages`)
        .set(CLIENT_HEADER)
        .set('Authorization', auth(claimant))
        .send({ body: 'First message from the claimant.' });

      const forbidden = await request(app)
        .get(`/api/v1/conversations/${conversationId}/messages`)
        .set('Authorization', auth(outsider));
      expect(forbidden.status).toBe(403);

      const ownerReads = await request(app)
        .get(`/api/v1/conversations/${conversationId}/messages`)
        .set('Authorization', auth(owner));
      expect(ownerReads.status).toBe(200);
      expect(ownerReads.body.data.messages).toHaveLength(1);
      expect(ownerReads.body.data.messages[0].isMine).toBe(false);
      expect(ownerReads.body.data.messages[0].body).toBe('First message from the claimant.');

      const unreadBefore = await request(app)
        .get('/api/v1/conversations/unread-count')
        .set('Authorization', auth(owner));
      expect(unreadBefore.body.data.count).toBeGreaterThanOrEqual(1);

      const read = await request(app)
        .post(`/api/v1/conversations/${conversationId}/read`)
        .set(CLIENT_HEADER)
        .set('Authorization', auth(owner));
      expect(read.status).toBe(200);
      expect(read.body.data.updated).toBe(1);

      const ownerConversations = await request(app)
        .get('/api/v1/conversations')
        .set('Authorization', auth(owner));
      const entry = ownerConversations.body.data.conversations.find(
        (c: { id: string }) => c.id === conversationId,
      );
      expect(entry).toBeDefined();
      expect(entry.unreadCount).toBe(0);
      expect(entry.lastMessage.body).toBe('First message from the claimant.');
      expect(entry.claimPublicId).toBe(claim.publicId);
      expect(entry.reportTitle).toBe('Brown leather wallet');

      const unreadAfter = await request(app)
        .get('/api/v1/conversations/unread-count')
        .set('Authorization', auth(owner));
      expect(unreadAfter.body.data.count).toBe(0);
    });

    it('rejects an invalid conversation id instead of reaching the database', async () => {
      const user = await makeUser(app);
      const res = await request(app)
        .get('/api/v1/conversations/not-a-uuid/messages')
        .set('Authorization', auth(user));
      expect(res.status).toBe(400);
    });
  });

  describe('QR relay conversations', () => {
    it('returns requiresOwner for the owner and a shared thread for a finder', async () => {
      const owner = await makeUser(app);
      const finder = await makeUser(app);

      const report = await makeReport(owner.id);

      const own = await createRelayConversation(report.id, owner.id);
      expect(own).toEqual({ requiresOwner: true });

      const relay = await createRelayConversation(report.id, finder.id);
      expect(relay.requiresOwner).toBe(false);
      if (relay.requiresOwner) throw new Error('unreachable');
      expect(relay.conversationId).toMatch(/^[0-9a-f-]{36}$/);

      const reused = await createRelayConversation(report.id, finder.id);
      expect(reused).toEqual(relay);
    });
  });
});
