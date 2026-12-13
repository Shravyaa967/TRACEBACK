import { Router } from 'express';
import { signGuestToken, type AuthUser } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import { authLimiter, writeLimiter } from '../../http/guards.js';
import { createGuestReportSchema, guestCodeSchema } from './reports.schemas.js';
import * as reports from './reports.service.js';

/**
 * Guest reporting endpoints (CHG-012, docs/CONTRACT.md §2.15).
 *
 * No session is required to file or track a report: the recovery code is the
 * credential. Exchanging it returns a short-lived, report-scoped Bearer token
 * (never a cookie) so it cannot collide with a real account session and can
 * never act outside the report it was minted for (`guestGuard`).
 */
export const guestRouter: Router = Router();

/* ── File a report with no account ──────────────────────────────────────── */

guestRouter.post(
  '/reports/guest',
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createGuestReportSchema, req.body);
    const { report, recoveryCode } = await reports.createGuestReport(input);
    created(res, { report, recoveryCode });
  }),
);

/* ── Status check by code (no login) ────────────────────────────────────── */

guestRouter.post(
  '/reports/guest/recover',
  authLimiter,
  asyncHandler(async (req, res) => {
    const { code } = parse(guestCodeSchema, req.body);
    ok(res, await reports.recoverGuestReport(code));
  }),
);

/* ── Exchange the code for a report-scoped session ──────────────────────── */

guestRouter.post(
  '/guest/session',
  authLimiter,
  asyncHandler(async (req, res) => {
    const { code } = parse(guestCodeSchema, req.body);
    const { session, report } = await reports.authenticateGuest(code);
    const authUser: AuthUser = {
      id: session.user.id,
      email: session.user.email,
      displayName: session.user.displayName,
      role: 'user',
      emailVerified: false,
    };
    const token = signGuestToken(authUser, `guest_${session.report.id}`, {
      id: session.report.id,
      publicId: session.report.publicId,
    });
    // Returned in the body, not set as a cookie: the client sends it as a
    // Bearer token, so it can never override or be overridden by the
    // signed-in account's session cookie.
    created(res, { token, report });
  }),
);
