import { env, ttlToMs } from '../../config/env.js';
import { hashToken, randomToken } from '../../lib/crypto.js';
import { query, queryOne } from '../../db/pool.js';
import { unauthorized } from '../../lib/errors.js';

export interface IssuedSession {
  sessionId: string;
  refreshToken: string;
  refreshMaxAgeMs: number;
}

/**
 * Refresh tokens are opaque 256-bit values. Only their HMAC is stored, so a
 * database dump cannot be replayed as a live session. Each refresh rotates
 * the token: reuse of an already-rotated token revokes the whole family,
 * which is the standard defence against stolen refresh tokens.
 */
export async function issueSession(
  userId: string,
  userAgent: string | undefined,
  ipHash: string,
): Promise<IssuedSession> {
  const refreshToken = randomToken(32);
  const maxAgeMs = ttlToMs(env.REFRESH_TOKEN_TTL);
  const expiresAt = new Date(Date.now() + maxAgeMs);
  const row = await queryOne<{ id: string }>(
    `INSERT INTO user_sessions (user_id, refresh_hash, user_agent, ip_hash, expires_at)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id`,
    [userId, hashToken(refreshToken), (userAgent ?? '').slice(0, 300), ipHash, expiresAt],
  );
  return {
    sessionId: row?.id ?? '',
    refreshToken,
    refreshMaxAgeMs: maxAgeMs,
  };
}

export async function rotateSession(
  presentedToken: string,
  ipHash: string,
  userAgent: string | undefined,
): Promise<{ userId: string; sessionId: string; refreshToken: string; refreshMaxAgeMs: number }> {
  const hash = hashToken(presentedToken);
  const session = await queryOne<{
    id: string;
    user_id: string;
    expires_at: Date;
    revoked_at: Date | null;
    created_at: Date;
  }>(
    `SELECT id, user_id, expires_at, revoked_at, created_at
       FROM user_sessions WHERE refresh_hash = $1`,
    [hash],
  );

  if (!session) throw unauthorized('Your session has ended. Please sign in again.');
  if (session.revoked_at) {
    // Replay of a rotated token — assume theft and kill every session.
    await query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [
      session.user_id,
    ]);
    throw unauthorized('Your session was ended for security reasons. Please sign in again.');
  }
  if (new Date(session.expires_at).getTime() < Date.now()) {
    throw unauthorized('Your session has expired. Please sign in again.');
  }

  const next = randomToken(32);
  const maxAgeMs = ttlToMs(env.REFRESH_TOKEN_TTL);
  await query(
    `UPDATE user_sessions
        SET refresh_hash = $1, expires_at = $2, ip_hash = $3, user_agent = $4
      WHERE id = $2::uuid AND id = $5`,
    [hashToken(next), new Date(Date.now() + maxAgeMs), ipHash, (userAgent ?? '').slice(0, 300), session.id],
  );
  return {
    userId: session.user_id,
    sessionId: session.id,
    refreshToken: next,
    refreshMaxAgeMs: maxAgeMs,
  };
}

export async function revokeSession(sessionId: string): Promise<void> {
  await query('UPDATE user_sessions SET revoked_at = now() WHERE id = $1', [sessionId]);
}

export async function revokeAllSessions(userId: string): Promise<void> {
  await query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
}
