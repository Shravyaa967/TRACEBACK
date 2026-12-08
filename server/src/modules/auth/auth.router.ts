import { Router, type Request, type Response } from 'express';
import { env } from '../../config/env.js';
import { ACCESS_COOKIE, REFRESH_COOKIE, requireAuth, signAccessToken } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import { authLimiter, writeLimiter } from '../../http/guards.js';
import { hashIp, randomToken, sha256 } from '../../lib/crypto.js';
import { badRequest, unauthorized } from '../../lib/errors.js';
import { query, queryOne } from '../../db/pool.js';
import { sendMail } from '../../lib/mailer.js';
import * as auth from './auth.service.js';
import { issueSession, rotateSession, revokeSession, revokeAllSessions } from './sessions.js';
import {
  registerSchema,
  loginSchema,
  forgotSchema,
  resetSchema,
  verifySchema,
  changePasswordSchema,
  updateProfileSchema,
} from './auth.schemas.js';

export const authRouter: Router = Router();

const isProd = () => env.NODE_ENV === 'production';

function setSessionCookies(res: Response, accessToken: string, refreshToken: string, maxAgeMs: number): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd(),
    path: '/',
    maxAge: 15 * 60 * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd(),
    path: '/',
    maxAge: maxAgeMs,
  });
}

function clearSessionCookies(res: Response): void {
  for (const name of [ACCESS_COOKIE, REFRESH_COOKIE]) {
    res.clearCookie(name, { httpOnly: true, sameSite: 'lax', secure: isProd(), path: '/' });
  }
}

async function startSession(req: Request, res: Response, userId: string): Promise<auth.PublicUser> {
  const row = await auth.findUserById(userId);
  if (!row) throw unauthorized('Account not found.');
  const user = await auth.authUserFromRow(row);
  const session = await issueSession(userId, req.headers['user-agent'], hashIp(req.ip));
  const finalAccess = signAccessToken(user, session.sessionId);
  setSessionCookies(res, finalAccess, session.refreshToken, session.refreshMaxAgeMs);
  return auth.toPublicUser(row);
}

authRouter.post(
  '/register',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(registerSchema, req.body);
    const { user } = await auth.register(input);
    created(res, { user, nextStep: 'sign-in' });
  }),
);

authRouter.post(
  '/login',
  authLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(loginSchema, req.body);
    const { userRow } = await auth.login(input, req.ip, req.headers['user-agent']);
    const user = await startSession(req, res, userRow.id);
    ok(res, { user });
  }),
);

authRouter.post(
  '/refresh',
  authLimiter,
  asyncHandler(async (req, res) => {
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (!token) throw unauthorized('No active session.');
    const rotated = await rotateSession(token, hashIp(req.ip), req.headers['user-agent']);
    const row = await auth.findUserById(rotated.userId);
    if (!row) throw unauthorized('Account not found.');
    const access = signAccessToken(await auth.authUserFromRow(row), rotated.sessionId);
    setSessionCookies(res, access, rotated.refreshToken, rotated.refreshMaxAgeMs);
    ok(res, { user: await auth.toPublicUser(row) });
  }),
);

authRouter.post(
  '/logout',
  asyncHandler(async (req, res) => {
    const sessionId = req.sessionId;
    if (sessionId) await revokeSession(sessionId);
    const token = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (token) {
      try {
        await rotateSession(token, hashIp(req.ip), req.headers['user-agent']);
      } catch {
        /* already rotated/revoked — nothing to clean up */
      }
    }
    clearSessionCookies(res);
    ok(res, { signedOut: true });
  }),
);

authRouter.post(
  '/logout-all',
  requireAuth,
  asyncHandler(async (req, res) => {
    await revokeAllSessions(req.user!.id);
    clearSessionCookies(res);
    ok(res, { signedOut: true });
  }),
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = await auth.findUserById(req.user!.id);
    if (!row) throw unauthorized('Account not found.');
    ok(res, { user: await auth.toPublicUser(row) });
  }),
);

authRouter.post(
  '/verify-email',
  authLimiter,
  asyncHandler(async (req, res) => {
    const { token } = parse(verifySchema, req.body);
    await auth.verifyEmail(token);
    ok(res, { verified: true });
  }),
);

authRouter.post(
  '/forgot-password',
  authLimiter,
  asyncHandler(async (req, res) => {
    const { email } = parse(forgotSchema, req.body);
    await auth.requestPasswordReset(email);
    ok(res, { sent: true });
  }),
);

authRouter.post(
  '/reset-password',
  authLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(resetSchema, req.body);
    await auth.resetPassword(body.token, body.password);
    ok(res, { reset: true });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  authLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(changePasswordSchema, req.body);
    await auth.changePassword(req.user!.id, body.currentPassword, body.newPassword);
    clearSessionCookies(res);
    ok(res, { changed: true });
  }),
);

authRouter.post(
  '/resend-verification',
  requireAuth,
  authLimiter,
  asyncHandler(async (req, res) => {
    const row = await auth.findUserById(req.user!.id);
    if (!row) throw unauthorized('Account not found.');
    if (row.email_verified_at) throw badRequest('That email address is already verified.');
    const token = randomToken(32);
    await queryOne(
      `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
       VALUES ($1, 'email_verify', $2, now() + interval '24 hours') RETURNING id`,
      [row.id, sha256(token)],
    );
    const url = `${env.CLIENT_URL}/verify-email?token=${token}`;
    await sendMail({
      to: row.email,
      subject: 'Confirm your TraceBack account',
      text: `Confirm your email address:\n${url}\n\nThis link expires in 24 hours.`,
    });
    ok(res, { sent: true });
  }),
);

/* ── Profile ─────────────────────────────────────────────────────────────── */
export const profileRouter: Router = Router();

profileRouter.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = await auth.findUserById(req.user!.id);
    if (!row) throw unauthorized('Account not found.');
    ok(res, { user: await auth.toPublicUser(row) });
  }),
);

profileRouter.patch(
  '/',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const patch = parse(updateProfileSchema, req.body);
    const user = await auth.updateProfile(req.user!.id, patch);
    ok(res, { user });
  }),
);

profileRouter.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await query(
      `SELECT id, user_agent, created_at, expires_at, revoked_at
         FROM user_sessions WHERE user_id = $1 ORDER BY created_at DESC LIMIT 25`,
      [req.user!.id],
    );
    ok(res, { sessions });
  }),
);
