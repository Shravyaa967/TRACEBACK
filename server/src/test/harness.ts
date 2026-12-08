/**
 * Integration-test harness.
 *
 * Provides a real Express app wired to the real `traceback_test` database.
 * Nothing here is mocked: if a test passes, the endpoint genuinely works
 * against PostgreSQL.
 *
 * Usage:
 *   import { bootstrap, testApp, registerAndLogin, uniqueEmail } from '../test/harness.js';
 *   beforeAll(async () => { await bootstrap(); });
 */

import zlib from 'node:zlib';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../app.js';
import { migrate } from '../db/migrate.js';
import { pool, query, queryOne } from '../db/pool.js';

export type TestAgent = ReturnType<typeof request.agent>;

let booted: Promise<void> | null = null;
let app: Express | null = null;

/** Run migrations once per worker, then build the app. Safe to call repeatedly. */
export async function bootstrap(): Promise<Express> {
  if (!booted) {
    booted = migrate(false).then(() => undefined);
  }
  await booted;
  if (!app) app = createApp();
  return app;
}

/** The app under test (call `bootstrap()` first). */
export function testApp(): Express {
  if (!app) throw new Error('bootstrap() must be awaited before using testApp()');
  return app;
}

/** A supertest agent that keeps cookies across requests (a logged-in browser). */
export async function agent(): Promise<TestAgent> {
  return request.agent(await bootstrap());
}

let seq = 0;
export function uniqueEmail(prefix = 'tb'): string {
  seq += 1;
  return `${prefix}_${Date.now()}_${seq}@example.test`;
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  displayName: string;
  role: string;
}

export interface AuthedUser {
  user: TestUser;
  jar: TestAgent;
}

const CLIENT_HEADER = { 'X-Requested-With': 'traceback' } as const;

/** Register a fresh account through the real API and return its cookies. */
export async function registerUser(overrides: Partial<{ displayName: string }> = {}): Promise<AuthedUser> {
  const a = await agent();
  const email = uniqueEmail();
  const password = 'Passw0rdTest!';
  const displayName = overrides.displayName ?? `Test User ${seq}`;

  const res = await a
    .post('/api/v1/auth/register')
    .set(CLIENT_HEADER)
    .send({ email, password, displayName });
  if (res.status !== 201) {
    throw new Error(`registerUser failed: ${res.status} ${JSON.stringify(res.body)}`);
  }

  // Registration is deliberately session-less (`nextStep: 'sign-in'`): the
  // account exists but is not signed in until the user logs in. Sign in here so
  // the returned agent behaves like a logged-in browser.
  const login = await a.post('/api/v1/auth/login').set(CLIENT_HEADER).send({ email, password });
  if (login.status !== 200) {
    throw new Error(`registerUser: login failed: ${login.status} ${JSON.stringify(login.body)}`);
  }

  const row = await queryOne<{ id: string; role: string }>('SELECT id, role FROM users WHERE email_normalized = $1', [
    email.toLowerCase(),
  ]);
  if (!row) throw new Error('registerUser: account was not persisted');

  return {
    user: { id: row.id, email, password, displayName, role: row.role },
    jar: a,
  };
}

/** Sign in an existing account and return a cookie-keeping agent. */
export async function signIn(email: string, password: string): Promise<TestAgent> {
  const a = await agent();
  const res = await a.post('/api/v1/auth/login').set(CLIENT_HEADER).send({ email, password });
  if (res.status !== 200) throw new Error(`signIn failed: ${res.status} ${JSON.stringify(res.body)}`);
  return a;
}

/** Promote an account to a privileged role directly (test setup, not a bypass). */
export async function setRole(userId: string, role: 'user' | 'moderator' | 'admin'): Promise<void> {
  await query('UPDATE users SET role = $2::user_role WHERE id = $1', [userId, role]);
}

/** A tiny valid PNG (1×1) suitable as an upload fixture. */
export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** A 4×4 PNG generated without any image dependency (solid colour). */
export function pngBytes(width = 4, height = 4, rgb: [number, number, number] = [10, 120, 200]): Buffer {
  const [r0, g0, b0] = rgb;
  const raw = Buffer.alloc((width * 3 + 1) * height);
  let p = 0;
  for (let y = 0; y < height; y += 1) {
    raw[p] = 0; // filter: none
    p += 1;
    for (let x = 0; x < width; x += 1) {
      raw[p] = r0;
      raw[p + 1] = g0;
      raw[p + 2] = b0;
      p += 3;
    }
  }
  const idat = zlib.deflateSync(raw);

  const crcTable = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  const crc = (buf: Buffer): number => {
    let c = -1;
    for (const b of buf) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ -1) >>> 0;
  };
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, c]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Wait for the pool to be reachable — used when CI starts the database. */
export async function waitForDatabase(timeoutMs = 30_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown = null;
  while (Date.now() < deadline) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (err) {
      lastError = err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw new Error(`Database never became reachable: ${String(lastError)}`);
}
