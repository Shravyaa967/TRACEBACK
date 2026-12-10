/**
 * End-to-end tests for `GET /api/v1/events/stream`.
 *
 * SSE responses never terminate, which supertest cannot hold open, so these
 * tests start a real HTTP server and read the socket incrementally with
 * `fetch`, aborting once the expected frames arrive.
 *
 * A `ReadableStream` allows exactly one reader, so the reader (and the
 * unconsumed frame buffer) is owned by the stream handle, not by each read.
 */
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Express } from 'express';
import { signAccessToken } from '../http/auth.js';
import { queryOne } from '../db/pool.js';
import { bootstrap, uniqueEmail } from '../test/harness.js';
import { notify } from '../modules/notifications/notify.js';
import { publish, resetHub, subscriberCount } from './hub.js';

const CLIENT_HEADER = { 'X-Requested-With': 'traceback' } as const;

let app: Express;
let server: Server | undefined;
let baseUrl: string;

async function makeUser(): Promise<{ id: string; token: string }> {
  const email = uniqueEmail('sse');
  const row = await queryOne<{ id: string }>(
    `INSERT INTO users (email, email_normalized, password_hash, display_name, role, status, email_verified_at)
     VALUES ($1, $2, 'not-a-real-hash', 'SSE Tester', 'user', 'active', now())
     RETURNING id`,
    [email, email.toLowerCase()],
  );
  if (!row) throw new Error('makeUser failed');
  const token = signAccessToken(
    { id: row.id, email, displayName: 'SSE Tester', role: 'user', emailVerified: true },
    randomUUID(),
  );
  return { id: row.id, token };
}

interface SseFrame {
  id?: string;
  event?: string;
  data?: string;
}

interface OpenStream {
  status: number;
  contentType: string | null;
  /** Read frames (reusing one reader) until `predicate` holds or timeout. */
  until(predicate: (frames: SseFrame[]) => boolean, timeoutMs?: number): Promise<SseFrame[]>;
  close(): void;
}

/** Open a stream with a Bearer token; resolves once headers are received. */
async function openStream(token: string): Promise<OpenStream> {
  const controller = new AbortController();
  const res = await fetch(`${baseUrl}/api/v1/events/stream`, {
    headers: { ...CLIENT_HEADER, Authorization: `Bearer ${token}` },
    signal: controller.signal,
  });

  const reader = res.body?.getReader();
  const decoder = new TextDecoder();
  const seen: SseFrame[] = [];
  let buffer = '';
  let closed = false;

  return {
    status: res.status,
    contentType: res.headers.get('content-type'),
    async until(predicate, timeoutMs = 5_000): Promise<SseFrame[]> {
      if (!reader) return seen;
      const deadline = Date.now() + timeoutMs;
      while (!predicate(seen)) {
        if (Date.now() >= deadline) break;
        const remaining = Math.max(1, deadline - Date.now());
        const chunk = await Promise.race([
          reader.read(),
          new Promise<{ done: true; value: undefined }>((resolve) =>
            setTimeout(() => resolve({ done: true, value: undefined }), remaining),
          ),
        ]);
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });

        let separator = buffer.indexOf('\n\n');
        while (separator !== -1) {
          const raw = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          const frame: SseFrame = {};
          for (const line of raw.split('\n')) {
            if (line.startsWith('id: ')) frame.id = line.slice(4);
            else if (line.startsWith('event: ')) frame.event = line.slice(7);
            else if (line.startsWith('data: ')) frame.data = line.slice(6);
          }
          // Comment frames (`: ping`) and bare `retry:` carry no event.
          if (frame.event || frame.data) seen.push(frame);
          separator = buffer.indexOf('\n\n');
        }
      }
      return seen;
    },
    close(): void {
      if (closed) return;
      closed = true;
      controller.abort();
      void reader?.cancel().catch(() => undefined);
    },
  };
}

beforeAll(async () => {
  app = await bootstrap();
  server = app.listen(0);
  await new Promise<void>((resolve) => server?.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${(server?.address() as AddressInfo).port}`;
});

afterAll(async () => {
  resetHub();
  if (server) await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe('GET /api/v1/events/stream', () => {
  it('rejects an anonymous request with 401', async () => {
    const res = await fetch(`${baseUrl}/api/v1/events/stream`, { headers: CLIENT_HEADER });
    expect(res.status).toBe(401);
    const body = (await res.json()) as { ok: boolean; error: { code: string } };
    expect(body.ok).toBe(false);
    expect(body.error.code).toBe('UNAUTHENTICATED');
  });

  it('rejects a malformed token with 401', async () => {
    const res = await fetch(`${baseUrl}/api/v1/events/stream`, {
      headers: { ...CLIENT_HEADER, Authorization: 'Bearer not-a-jwt' },
    });
    expect(res.status).toBe(401);
  });

  it('opens as text/event-stream and sends retry plus a ready event', async () => {
    const user = await makeUser();
    const stream = await openStream(user.token);
    try {
      expect(stream.status).toBe(200);
      expect(stream.contentType).toContain('text/event-stream');

      const frames = await stream.until((f) => f.some((x) => x.event === 'ready'));
      const ready = frames.find((f) => f.event === 'ready');
      expect(ready).toBeDefined();
      const payload = JSON.parse(ready?.data ?? '{}') as { type: string; userId: string };
      expect(payload.type).toBe('ready');
      expect(payload.userId).toBe(user.id);
    } finally {
      stream.close();
    }
  });

  it('delivers a notification published for this user', async () => {
    const user = await makeUser();
    const stream = await openStream(user.token);
    try {
      await stream.until((f) => f.some((x) => x.event === 'ready'));
      publish(user.id, 'notification', { id: 'n-live', kind: 'match_found' });

      const frames = await stream.until((f) => f.some((x) => x.event === 'notification'));
      const frame = frames.find((f) => f.event === 'notification');
      expect(frame).toBeDefined();
      const payload = JSON.parse(frame?.data ?? '{}') as { data: { id: string } };
      expect(payload.data.id).toBe('n-live');
      expect(frame?.id).toBeTruthy();
    } finally {
      stream.close();
    }
  });

  it('receives a real notify() row end to end (the production path)', async () => {
    const user = await makeUser();
    const stream = await openStream(user.token);
    try {
      await stream.until((f) => f.some((x) => x.event === 'ready'));
      const id = await notify(user.id, 'claim_decided', 'Claim approved', 'Your claim was approved.', '/claims');
      expect(id).toBeTruthy();

      const frames = await stream.until((f) => f.some((x) => x.event === 'notification'));
      const frame = frames.find((f) => f.event === 'notification');
      const payload = JSON.parse(frame?.data ?? '{}') as {
        data: { id: string; kind: string; title: string; link: string };
      };
      expect(payload.data.id).toBe(id);
      expect(payload.data.kind).toBe('claim_decided');
      expect(payload.data.title).toBe('Claim approved');
      expect(payload.data.link).toBe('/claims');
      // The notification body must never ride the event — the client
      // refetches the list it already knows how to render instead.
      expect(frame?.data).not.toContain('Your claim was approved.');
    } finally {
      stream.close();
    }
  });

  it("does not deliver another user's events", async () => {
    const mine = await makeUser();
    const theirs = await makeUser();
    const stream = await openStream(mine.token);
    try {
      await stream.until((f) => f.some((x) => x.event === 'ready'));
      publish(theirs.id, 'notification', { id: 'not-mine' });
      publish(mine.id, 'presence', { state: 'online' });

      const frames = await stream.until((f) => f.some((x) => x.event === 'presence'));
      expect(frames.some((f) => f.event === 'notification')).toBe(false);
      expect(frames.some((f) => f.event === 'presence')).toBe(true);
    } finally {
      stream.close();
    }
  });

  it('unsubscribes when the client disconnects', async () => {
    const user = await makeUser();
    const stream = await openStream(user.token);
    await stream.until((f) => f.some((x) => x.event === 'ready'));
    expect(subscriberCount(user.id)).toBe(1);

    stream.close();
    // The server tears down on socket close; allow a moment for the event.
    const deadline = Date.now() + 3_000;
    while (subscriberCount(user.id) > 0 && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(subscriberCount(user.id)).toBe(0);
  });

  it('sheds connections beyond the per-user cap with 429', async () => {
    const user = await makeUser();
    const open: OpenStream[] = [];
    try {
      for (let i = 0; i < 8; i += 1) {
        const stream = await openStream(user.token);
        expect(stream.status).toBe(200);
        open.push(stream);
      }
      expect(subscriberCount(user.id)).toBe(8);

      const ninth = await fetch(`${baseUrl}/api/v1/events/stream`, {
        headers: { ...CLIENT_HEADER, Authorization: `Bearer ${user.token}` },
      });
      expect(ninth.status).toBe(429);
      const body = (await ninth.json()) as { error: { code: string } };
      expect(body.error.code).toBe('TOO_MANY_STREAMS');
      // The shed connection must not have been registered.
      expect(subscriberCount(user.id)).toBe(8);
    } finally {
      for (const stream of open) stream.close();
    }
  });
});
