import type { Request, Response, NextFunction, RequestHandler } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { env } from '../config/env.js';
import { tooManyRequests, forbidden } from '../lib/errors.js';
import { hashIp } from '../lib/crypto.js';

/**
 * `ipKeyGenerator` normalises IPv6 addresses (with subnet bucketing) so an
 * attacker cannot rotate between their own /64 addresses to bypass the limit.
 * The result is hashed before use so raw addresses never enter the store.
 */
const keyGenerator = (req: Request): string =>
  hashIp(ipKeyGenerator(req.ip ?? req.socket.remoteAddress ?? '0.0.0.0'));

const makeLimiter = (max: number, windowMs: number, message: string): RequestHandler =>
  rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator,
    handler: (_req, _res, next) => {
      next(tooManyRequests(message, Math.ceil(windowMs / 1000)));
    },
  });

export const generalLimiter = makeLimiter(
  env.RATE_LIMIT_GENERAL,
  env.RATE_LIMIT_WINDOW_MS,
  'Too many requests. Please slow down and try again shortly.',
);

export const authLimiter = makeLimiter(
  env.RATE_LIMIT_AUTH,
  env.RATE_LIMIT_WINDOW_MS,
  'Too many authentication attempts. Please wait a moment and try again.',
);

export const writeLimiter = makeLimiter(
  env.RATE_LIMIT_WRITE,
  env.RATE_LIMIT_WINDOW_MS,
  'You are submitting changes too quickly. Please wait a moment.',
);

/**
 * CSRF defence for cookie-based sessions.
 *
 * A cross-origin HTML form cannot set a custom header without triggering a
 * CORS preflight, and the preflight will fail because only our allowed origin
 * may send it. Requiring this header on every unsafe method therefore blocks
 * forged state-changing requests without needing a token round-trip.
 */
export const requireClientHeader: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.headers['x-requested-with'] === 'traceback') return next();
  if (req.path.startsWith('/health')) return next();
  return next(forbidden('Missing client header. Requests must come from the TraceBack app.'));
};

/**
 * Guest-session guard (CHG-012).
 *
 * A guest token resolves to a real (shadow) user id, so ownership checks inside
 * each service already confine it to the report it filed. This allowlist is the
 * second layer: it denies every account-level route (creating more reports,
 * profile edits, admin, QR tags, …) by default, so a leaked guest token can
 * never act as a full account.
 */
const GUEST_ALLOW: Array<{ method: string; pattern: RegExp }> = [
  { method: 'GET', pattern: /^\/api\/v1\/reports$/ },
  { method: 'GET', pattern: /^\/api\/v1\/reports\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/v1\/reports\/[^/]+\/history$/ },
  { method: 'PATCH', pattern: /^\/api\/v1\/reports\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/v1\/reports\/[^/]+\/status$/ },
  { method: 'POST', pattern: /^\/api\/v1\/reports\/[^/]+\/publish$/ },
  { method: 'GET', pattern: /^\/api\/v1\/reports\/[^/]+\/signals$/ },
  { method: 'POST', pattern: /^\/api\/v1\/reports\/[^/]+\/signals$/ },
  { method: 'DELETE', pattern: /^\/api\/v1\/reports\/[^/]+\/signals\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/v1\/reports\/[^/]+\/images$/ },
  { method: 'DELETE', pattern: /^\/api\/v1\/reports\/[^/]+\/images\/[^/]+$/ },
  { method: 'GET', pattern: /^\/api\/v1\/claims$/ },
  { method: 'GET', pattern: /^\/api\/v1\/claims\/[^/]+$/ },
  { method: 'POST', pattern: /^\/api\/v1\/claims\/[^/]+\/decision$/ },
  { method: 'POST', pattern: /^\/api\/v1\/claims\/[^/]+\/dispute$/ },
  { method: 'GET', pattern: /^\/api\/v1\/claims\/[^/]+\/challenge\/attempts$/ },
  { method: 'GET', pattern: /^\/api\/v1\/conversations$/ },
  { method: 'GET', pattern: /^\/api\/v1\/conversations\/[^/]+\/messages$/ },
  { method: 'POST', pattern: /^\/api\/v1\/conversations\/[^/]+\/messages$/ },
  { method: 'POST', pattern: /^\/api\/v1\/conversations\/[^/]+\/read$/ },
  { method: 'GET', pattern: /^\/api\/v1\/notifications/ },
  { method: 'GET', pattern: /^\/api\/v1\/auth\/me$/ },
  { method: 'GET', pattern: /^\/api\/v1\/categories/ },
  { method: 'GET', pattern: /^\/api\/v1\/places/ },
  { method: 'GET', pattern: /^\/api\/v1\/taxonomy/ },
  { method: 'GET', pattern: /^\/api\/v1\/search/ },
];

export const guestGuard: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  if (!req.isGuest) return next();
  const allowed = GUEST_ALLOW.some((rule) => rule.method === req.method && rule.pattern.test(req.path));
  if (!allowed) {
    return next(forbidden('This session only manages the report it was created for.'));
  }
  next();
};
