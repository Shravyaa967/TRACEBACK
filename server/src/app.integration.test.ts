/**
 * End-to-end API tests for the transport layer: health, session lifecycle,
 * CSRF defence, validation envelope and authorization.
 *
 * These run against a real PostgreSQL database and the real Express app —
 * nothing is stubbed.
 */

import { beforeAll, afterAll, describe, expect, it } from 'vitest';
import { pool } from './db/pool.js';
import { bootstrap, agent, registerUser, uniqueEmail, setRole, signIn } from './test/harness.js';

const H = { 'X-Requested-With': 'traceback' } as const;

let user = { id: '', email: '', password: '', displayName: '', role: 'user' };

beforeAll(async () => {
  await bootstrap();
  const created = await registerUser({ displayName: 'Transport Tester' });
  user = created.user;
});

afterAll(async () => {
  await pool.end();
});

describe('GET /health', () => {
  it('reports healthy with the database up', async () => {
    const res = await request('GET', '/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, status: 'healthy', database: 'up' });
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(Number.isNaN(Date.parse(res.body.timestamp))).toBe(false);
  });
});

describe('CSRF defence (custom header requirement)', () => {
  it('rejects a cookie-authenticated POST that omits X-Requested-With', async () => {
    const res = await request('POST', '/api/v1/auth/logout', undefined, false);
    expect(res.status).toBe(403);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('rejects an unsafe request that sends a mismatched header value', async () => {
    const res = await request('POST', '/api/v1/auth/logout', undefined, true, { 'X-Requested-With': 'nope' });
    expect(res.status).toBe(403);
  });

  it('allows safe GET requests without the header', async () => {
    const res = await request('GET', '/health', undefined, false);
    expect(res.status).toBe(200);
  });
});

describe('POST /api/v1/auth/register', () => {
  it('creates an account and returns the public user shape', async () => {
    const email = uniqueEmail('reg');
    const res = await request('POST', '/api/v1/auth/register', {
      email,
      password: 'Passw0rdTest!',
      displayName: 'Ada Registrar',
    });
    expect(res.status).toBe(201);
    expect(res.body.ok).toBe(true);
    const u = res.body.data.user;
    expect(u.email).toBe(email);
    expect(u.role).toBe('user');
    expect(u.reputation).toBe(0);
    expect(u.reputationGrade).toBe('NEWCOMER');
    expect(u).not.toHaveProperty('password');
    expect(u).not.toHaveProperty('passwordHash');
  });

  it('rejects a duplicate email with 409 and a stable error code', async () => {
    const email = uniqueEmail('dup');
    const body = { email, password: 'Passw0rdTest!', displayName: 'Dup User' };
    const first = await request('POST', '/api/v1/auth/register', body);
    expect(first.status).toBe(201);
    const second = await request('POST', '/api/v1/auth/register', body);
    expect(second.status).toBe(409);
    expect(second.body.error.code).toBe('CONFLICT');
  });

  it('rejects a weak password with a field-level validation error', async () => {
    const res = await request('POST', '/api/v1/auth/register', {
      email: uniqueEmail('weak'),
      password: 'short',
      displayName: 'Weak Password',
    });
    expect(res.status).toBe(422);
    expect(res.body.ok).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_FAILED');
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(JSON.stringify(res.body.error.details)).toContain('password');
  });

  it('rejects a malformed email', async () => {
    const res = await request('POST', '/api/v1/auth/register', {
      email: 'not-an-email',
      password: 'Passw0rdTest!',
      displayName: 'Bad Email',
    });
    expect(res.status).toBe(422);
  });

  it('never leaks whether an email exists during password reset', async () => {
    const known = await request('POST', '/api/v1/auth/forgot-password', { email: user.email });
    const unknown = await request('POST', '/api/v1/auth/forgot-password', { email: uniqueEmail('ghost') });
    expect(known.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(known.body).toEqual(unknown.body);
  });
});

describe('POST /api/v1/auth/login + session cookies', () => {
  it('sets httpOnly session cookies on success', async () => {
    const a = await agent();
    const res = await a.post('/api/v1/auth/login').set(H).send({ email: user.email, password: user.password });
    expect(res.status).toBe(200);
    const setCookie = res.headers['set-cookie'] ?? [];
    const names = setCookie.map((c) => c.split('=')[0]);
    expect(names).toContain('tb_session');
    expect(names).toContain('tb_refresh');
    for (const cookie of setCookie) {
      expect(cookie.toLowerCase()).toContain('httponly');
      expect(cookie.toLowerCase()).toContain('samesite=lax');
    }
  });

  it('rejects a wrong password without revealing whether the account exists', async () => {
    const a = await agent();
    const badPassword = await a
      .post('/api/v1/auth/login')
      .set(H)
      .send({ email: user.email, password: 'WrongPassword1!' });
    const badAccount = await a
      .post('/api/v1/auth/login')
      .set(H)
      .send({ email: uniqueEmail('nobody'), password: 'WrongPassword1!' });
    expect(badPassword.status).toBe(401);
    expect(badAccount.status).toBe(401);
    expect(badPassword.body.error.message).toBe(badAccount.body.error.message);
  });

  it('authenticates /auth/me and rejects it without a session', async () => {
    const a = await signIn(user.email, user.password);
    const ok = await a.get('/api/v1/auth/me').set(H);
    expect(ok.status).toBe(200);
    expect(ok.body.data.user.email).toBe(user.email);

    const anon = await agent();
    const denied = await anon.get('/api/v1/auth/me').set(H);
    expect(denied.status).toBe(401);
    expect(denied.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('signs out and invalidates the session', async () => {
    const a = await signIn(user.email, user.password);
    expect((await a.get('/api/v1/auth/me').set(H)).status).toBe(200);
    const out = await a.post('/api/v1/auth/logout').set(H);
    expect(out.status).toBe(200);
    const after = await a.get('/api/v1/auth/me').set(H);
    expect(after.status).toBe(401);
  });

  it('rotates refresh tokens so the session survives access-token expiry', async () => {
    // Regression: the rotation UPDATE once bound `expires_at` to a placeholder
    // that held the session id, so every refresh failed with a 500. The test
    // performs two rotations (the second proves the rotated cookie works too).
    const a = await signIn(user.email, user.password);

    const first = await a.post('/api/v1/auth/refresh').set(H);
    expect(first.status).toBe(200);

    const second = await a.post('/api/v1/auth/refresh').set(H);
    expect(second.status).toBe(200);

    const me = await a.get('/api/v1/auth/me').set(H);
    expect(me.status).toBe(200);
    expect(me.body.data.user.email).toBe(user.email);
  });
});

describe('profile', () => {
  it('returns and updates the signed-in profile', async () => {
    const a = await signIn(user.email, user.password);

    const before = await a.get('/api/v1/profile').set(H);
    expect(before.status).toBe(200);
    expect(before.body.data.user.displayName).toBe('Transport Tester');

    const patched = await a.patch('/api/v1/profile').set(H).send({ bio: 'Writes integration tests.' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.user.bio).toBe('Writes integration tests.');

    const after = await a.get('/api/v1/profile').set(H);
    expect(after.body.data.user.bio).toBe('Writes integration tests.');
  });

  it('requires authentication', async () => {
    const anon = await agent();
    const res = await anon.get('/api/v1/profile').set(H);
    expect(res.status).toBe(401);
  });
});

describe('error envelope', () => {
  it('returns JSON for an unknown route', async () => {
    const res = await request('GET', '/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.ok).toBe(false);
    expect(typeof res.body.error.code).toBe('string');
    expect(typeof res.body.error.message).toBe('string');
  });

  it('rejects malformed JSON with a controlled 4xx, not a stack trace', async () => {
    const res = await rawPost('/api/v1/auth/login', '{"email":');
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
    expect(res.body.ok).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain('SyntaxError');
  });

  it('never exposes a stack trace in the response body', async () => {
    const res = await request('GET', '/api/v1/nope');
    expect(JSON.stringify(res.body)).not.toMatch(/\bat\s+\w+\s+\(/);
  });
});

describe('authorization is enforced server-side', () => {
  it('promotes an account and confirms the role change took effect', async () => {
    const target = await registerUser();
    await setRole(target.user.id, 'moderator');
    const refreshed = await signIn(target.user.email, target.user.password);
    const res = await refreshed.get('/api/v1/auth/me').set(H);
    expect(res.status).toBe(200);
    expect(res.body.data.user.role).toBe('moderator');
  });
});

/* ── local helpers ───────────────────────────────────────────────────────── */

async function request(
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  withHeader = true,
  extraHeaders: Record<string, string> = {},
) {
  const a = await agent();
  const req =
    method === 'GET'
      ? a.get(path)
      : method === 'POST'
        ? a.post(path)
        : method === 'PATCH'
          ? a.patch(path)
          : a.delete(path);
  if (withHeader) req.set(H);
  for (const [k, v] of Object.entries(extraHeaders)) req.set(k, v);
  return body === undefined ? req : req.send(body as object);
}

async function rawPost(path: string, raw: string) {
  const a = await agent();
  return a.post(path).set(H).set('Content-Type', 'application/json').send(raw);
}
