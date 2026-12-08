import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from 'node:crypto';
import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

/* ── Passwords ──────────────────────────────────────────────────────────── */
export const hashPassword = (plain: string): Promise<string> => bcrypt.hash(plain, env.BCRYPT_ROUNDS);
export const verifyPassword = (plain: string, hash: string): Promise<boolean> => {
  if (!hash) return Promise.resolve(false);
  return bcrypt.compare(plain, hash);
};

/* ── Opaque tokens (refresh sessions, e-mail links, handover codes) ─────── */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const sha256 = (input: string): string =>
  createHash('sha256').update(input).digest('hex');

/** Hash an opaque bearer-style token for at-rest storage. */
export const hashToken = (token: string, salt = env.JWT_REFRESH_SECRET): string =>
  createHmac('sha256', salt).update(token).digest('hex');

/** Constant-time comparison of two hex/base64 strings. */
export const safeEqual = (a: string, b: string): boolean => {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
};

/* ── Secret Signals (ownership verification answers) ────────────────────── */
export type HashedAnswer = { hash: string; salt: string };

const normalizeAnswer = (s: string): string =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .trim();

/**
 * An answer to a secret signal is stored as HMAC(salt, normalized(answer)).
 * Normalisation makes "Blue #3" and "blue#3" equivalent without revealing the
 * stored value, and HMAC (not a plain hash) means a leaked table cannot be
 * attacked with a precomputed dictionary.
 */
export function hashAnswer(answer: string): HashedAnswer {
  const salt = randomBytes(16).toString('hex');
  return { hash: createHmac('sha256', salt).update(normalizeAnswer(answer)).digest('hex'), salt };
}

export function verifyAnswer(answer: string, stored: { hash: string; salt: string }): boolean {
  const candidate = createHmac('sha256', stored.salt).update(normalizeAnswer(answer)).digest('hex');
  return safeEqual(candidate, stored.hash);
}

/* ── Privacy: pseudonymous identifiers & IP hashing ─────────────────────── */
export const publicId = (prefix: string): string =>
  `${prefix}_${randomBytes(8).toString('base64url')}`;

/** IPs are only ever stored as an HMAC so raw addresses never touch disk. */
export const hashIp = (ip: string | undefined): string =>
  createHmac('sha256', env.JWT_SECRET).update(ip ?? 'unknown').digest('hex').slice(0, 32);

/* ── Deterministic content digest (duplicate detection) ─────────────────── */
export const contentDigest = (...parts: (string | number | null | undefined)[]): string =>
  createHash('sha1')
    .update(parts.map((p) => (p ?? '').toString().trim().toLowerCase()).join('|'))
    .digest('hex');

export const uuid = (): string => randomUUID();
