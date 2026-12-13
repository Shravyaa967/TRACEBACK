import type { Request, Response, NextFunction, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { forbidden, notFound, unauthorized } from '../lib/errors.js';
import { query, queryOne } from '../db/pool.js';

export type Role = 'visitor' | 'user' | 'moderator' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  emailVerified: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionId?: string;
      /** Set when the identity came from the guest cookie (CHG-012). */
      isGuest?: boolean;
      /** Report UUID + public id the guest session is scoped to. */
      guestReportId?: string;
      guestReportPublicId?: string;
    }
  }
}

export const ACCESS_COOKIE = 'tb_session';
export const REFRESH_COOKIE = 'tb_refresh';

export interface AccessTokenPayload {
  sub: string;
  role: Role;
  email: string;
  name: string;
  ver: number;
  sid: string;
}

/** Access-token payload for a guest (no-account) session, scoped to one report. */
export interface GuestTokenPayload extends AccessTokenPayload {
  /** Report UUID the guest owns. */
  gr: string;
  /** Report public id — lets the guard match `:publicId` routes with no DB hit. */
  grp: string;
}

export function signAccessToken(user: AuthUser, sessionId: string): string {
  const payload: AccessTokenPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.displayName,
    ver: 1,
    sid: sessionId,
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as jwt.SignOptions['expiresIn'],
    issuer: 'traceback',
    audience: 'traceback-web',
  });
}

/** A guest session lives for 7 days — long enough to follow a claim, short enough to expire. */
export const GUEST_TOKEN_TTL = '7d';

export function signGuestToken(
  user: AuthUser,
  sessionId: string,
  report: { id: string; publicId: string },
): string {
  const payload: GuestTokenPayload = {
    sub: user.id,
    role: user.role,
    email: user.email,
    name: user.displayName,
    ver: 1,
    sid: sessionId,
    gr: report.id,
    grp: report.publicId,
  };
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: GUEST_TOKEN_TTL as jwt.SignOptions['expiresIn'],
    issuer: 'traceback',
    audience: 'traceback-web',
  });
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, {
    issuer: 'traceback',
    audience: 'traceback-web',
  }) as AccessTokenPayload;
  if (!decoded.sub || !decoded.sid) throw unauthorized('Malformed access token.');
  return decoded;
}

/** Optional auth: attaches req.user when a valid token is present, never throws. */
export const attachUser: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[ACCESS_COOKIE] as string | undefined;
  if (!token) return next();
  try {
    const payload = verifyAccessToken(token) as GuestTokenPayload;
    req.user = {
      id: payload.sub,
      email: payload.email,
      displayName: payload.name,
      role: payload.role,
      emailVerified: true,
    };
    req.sessionId = payload.sid;
    // Guest sessions (CHG-012): a report-scoped identity minted from a
    // recovery code. `guestGuard` denies everything outside its allowlist.
    if (payload.gr && payload.grp) {
      req.isGuest = true;
      req.guestReportId = payload.gr;
      req.guestReportPublicId = payload.grp;
    }
  } catch {
    /* expired/invalid token — treat as anonymous */
  }
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.user) return next(unauthorized('You need to sign in to continue.'));
  next();
};

/** Role ladder: moderator satisfies 'user' requirements and vice-versa via rank. */
const RANK: Record<Role, number> = { visitor: 0, user: 1, moderator: 2, admin: 3 };

export const requireRole = (min: Role): RequestHandler => (req, _res, next) => {
  if (!req.user) return next(unauthorized('You need to sign in to continue.'));
  if (RANK[req.user.role] < RANK[min]) {
    return next(forbidden(`This area requires the "${min}" role.`));
  }
  next();
};

export const requireAdmin = requireRole('admin');
export const requireModerator = requireRole('moderator');

/** Row-level ownership check used by every "edit my own resource" route. */
export async function assertOwner(
  req: Request,
  table: 'item_reports' | 'claims' | 'conversations' | 'handovers' | 'users',
  id: string,
  ownerColumn = 'owner_user_id',
): Promise<void> {
  if (!req.user) throw unauthorized();
  if (req.user.role === 'admin' || req.user.role === 'moderator') return;
  const row = await queryOne<{ owner?: string; owner_user_id?: string; claimant_id?: string }>(
    `SELECT * FROM ${table} WHERE id = $1`,
    [id],
  );
  if (!row) return;
  const owner = (row as Record<string, string | undefined>)[ownerColumn];
  if (owner && owner !== req.user.id) throw forbidden('You do not own this resource.');
}

/** Load a report row by its public_id, or throw 404. */
export async function loadReportByPublicId(publicId: string): Promise<Record<string, unknown>> {
  const row = await queryOne('SELECT * FROM item_reports WHERE public_id = $1', [publicId]);
  if (!row) throw notFound('Report not found.');
  return row as Record<string, unknown>;
}

export const countRows = async (sql: string, params: unknown[]): Promise<number> => {
  const rows = await query<{ n: string }>(`SELECT count(*)::text AS n FROM (${sql}) AS c`, params);
  return Number(rows[0]?.n ?? 0);
};
