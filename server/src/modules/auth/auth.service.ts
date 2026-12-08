import { env } from '../../config/env.js';
import { hashPassword, verifyPassword, randomToken, sha256, hashIp } from '../../lib/crypto.js';
import { query, queryOne, withTransaction } from '../../db/pool.js';
import { AppError, badRequest, conflict, notFound, unauthorized } from '../../lib/errors.js';
import { sendMail } from '../../lib/mailer.js';
import { logger } from '../../lib/logger.js';
import type { RegisterInput, LoginInput } from './auth.schemas.js';
import type { AuthUser, Role } from '../../http/auth.js';

const MAX_FAILED_LOGINS = 8;
const LOCK_MINUTES = 15;
const EMAIL_TOKEN_TTL_HOURS = 24;
const RESET_TOKEN_TTL_MINUTES = 30;

export interface PublicUser {
  id: string;
  email: string;
  displayName: string;
  role: Role;
  emailVerified: boolean;
  institution: string | null;
  bio: string | null;
  avatarUrl: string | null;
  reputation: number;
  reputationGrade: string;
  createdAt: string;
  stats: {
    lostReports: number;
    foundReports: number;
    recoveries: number;
    claimsFiled: number;
  };
}

const GRADES: Array<{ min: number; label: string }> = [
  { min: 400, label: 'TRUSTED RETURNER' },
  { min: 200, label: 'RELIABLE' },
  { min: 80, label: 'ESTABLISHED' },
  { min: 20, label: 'CONTRIBUTOR' },
  { min: 0, label: 'NEWCOMER' },
  { min: -999, label: 'RESTRICTED' },
];

export function gradeFor(reputation: number): string {
  return GRADES.find((g) => reputation >= g.min)?.label ?? 'NEWCOMER';
}

interface UserRow {
  id: string;
  email: string;
  email_normalized: string;
  password_hash: string;
  display_name: string;
  role: Role;
  status: string;
  email_verified_at: Date | null;
  institution: string | null;
  bio: string | null;
  avatar_url: string | null;
  reputation: number;
  created_at: Date;
  failed_logins: number;
  locked_until: Date | null;
}

export async function toPublicUser(row: UserRow): Promise<PublicUser> {
  const stats = await queryOne<{
    lost: string;
    found: string;
    recovered: string;
    claims: string;
  }>(
    `SELECT
       (SELECT count(*) FROM item_reports WHERE owner_user_id = $1 AND type = 'lost') AS lost,
       (SELECT count(*) FROM item_reports WHERE owner_user_id = $1 AND type = 'found') AS found,
       (SELECT count(*) FROM item_reports WHERE owner_user_id = $1 AND status = 'RECOVERED') AS recovered,
       (SELECT count(*) FROM claims WHERE claimant_id = $1) AS claims`,
    [row.id],
  );
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    emailVerified: row.email_verified_at !== null,
    institution: row.institution,
    bio: row.bio,
    avatarUrl: row.avatar_url,
    reputation: row.reputation,
    reputationGrade: gradeFor(row.reputation),
    createdAt: row.created_at.toISOString(),
    stats: {
      lostReports: Number(stats?.lost ?? 0),
      foundReports: Number(stats?.found ?? 0),
      recoveries: Number(stats?.recovered ?? 0),
      claimsFiled: Number(stats?.claims ?? 0),
    },
  };
}

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  return queryOne<UserRow>('SELECT * FROM users WHERE email_normalized = $1 AND deleted_at IS NULL', [
    email.trim().toLowerCase(),
  ]);
}

export async function findUserById(id: string): Promise<UserRow | null> {
  return queryOne<UserRow>('SELECT * FROM users WHERE id = $1 AND deleted_at IS NULL', [id]);
}

export async function register(input: RegisterInput): Promise<{ user: PublicUser; verifyUrl: string }> {
  const normalized = input.email.trim().toLowerCase();
  const existing = await queryOne('SELECT 1 FROM users WHERE email_normalized = $1', [normalized]);
  if (existing) {
    // Account-enumeration safe: the UI shows a generic conflict message.
    throw conflict('An account with that email address already exists.');
  }

  const passwordHash = await hashPassword(input.password);
  const row = await queryOne<UserRow>(
    `INSERT INTO users (email, email_normalized, password_hash, display_name, institution, role, status)
     VALUES ($1, $2, $3, $4, $5, 'user', 'active')
     RETURNING *`,
    [input.email.trim(), normalized, passwordHash, input.displayName.trim(), input.institution ?? null],
  );
  if (!row) throw new AppError(500, 'INTERNAL_ERROR', 'Could not create the account.');

  const token = randomToken(32);
  await query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, 'email_verify', $2, now() + interval '${EMAIL_TOKEN_TTL_HOURS} hours')`,
    [row.id, sha256(token)],
  );
  const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${token}`;
  await sendMail({
    to: row.email,
    subject: 'Confirm your TraceBack account',
    text: `Welcome to TraceBack.\n\nConfirm your email address by opening:\n${verifyUrl}\n\nThis link expires in ${EMAIL_TOKEN_TTL_HOURS} hours.\n\nIf you did not create this account you can ignore this message.`,
  });

  return { user: await toPublicUser(row), verifyUrl };
}

export async function login(
  input: LoginInput,
  ip: string | undefined,
  userAgent: string | undefined,
): Promise<{ user: PublicUser; userRow: UserRow }> {
  const row = await findUserByEmail(input.email);
  if (!row) {
    // Constant-ish work even when the account does not exist.
    await verifyPassword(input.password, '$2a$12$invalidinvalidinvalidinvalidinvalidinvalu');
    throw unauthorized('Email or password is incorrect.');
  }
  if (row.locked_until && new Date(row.locked_until) > new Date()) {
    throw new AppError(429, 'ACCOUNT_LOCKED', `Too many failed attempts. Try again after ${LOCK_MINUTES} minutes.`);
  }
  if (row.status === 'suspended') {
    throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account has been suspended. Contact support.');
  }

  const valid = await verifyPassword(input.password, row.password_hash);
  if (!valid) {
    const failed = row.failed_logins + 1;
    const shouldLock = failed >= MAX_FAILED_LOGINS;
    await query(
      `UPDATE users
          SET failed_logins = $2,
              locked_until = CASE WHEN $3 THEN now() + interval '${LOCK_MINUTES} minutes' ELSE locked_until END
        WHERE id = $1`,
      [row.id, failed, shouldLock],
    );
    logger.warn('failed login', { userId: row.id, ipHash: hashIp(ip), failed });
    throw unauthorized('Email or password is incorrect.');
  }

  await query(
    `UPDATE users
        SET failed_logins = 0, locked_until = NULL,
            login_count = login_count + 1, last_seen_at = now(),
            status = CASE WHEN status = 'pending' THEN 'active'::user_status ELSE status END
      WHERE id = $1`,
    [row.id],
  );
  return { user: await toPublicUser({ ...row }), userRow: row };
}

export async function consumeEmailToken(
  token: string,
  purpose: 'email_verify' | 'password_reset',
): Promise<string> {
  const row = await queryOne<{ id: string; user_id: string; expires_at: Date; used_at: Date | null }>(
    `SELECT id, user_id, expires_at, used_at FROM auth_tokens WHERE token_hash = $1 AND purpose = $2`,
    [sha256(token), purpose],
  );
  if (!row || row.used_at || new Date(row.expires_at) < new Date()) {
    throw badRequest('That link is invalid or has expired. Request a new one.');
  }
  await query('UPDATE auth_tokens SET used_at = now() WHERE id = $1', [row.id]);
  return row.user_id;
}

export async function verifyEmail(token: string): Promise<void> {
  const userId = await consumeEmailToken(token, 'email_verify');
  await query('UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1', [userId]);
}

export async function requestPasswordReset(email: string): Promise<void> {
  const row = await findUserByEmail(email);
  if (!row) return; // never reveal whether the address exists
  const token = randomToken(32);
  await query(
    `INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at)
     VALUES ($1, 'password_reset', $2, now() + interval '${RESET_TOKEN_TTL_MINUTES} minutes')`,
    [row.id, sha256(token)],
  );
  const url = `${env.CLIENT_URL}/reset-password?token=${token}`;
  await sendMail({
    to: row.email,
    subject: 'Reset your TraceBack password',
    text: `Someone requested a password reset for your TraceBack account.\n\nOpen this link to choose a new password:\n${url}\n\nThe link expires in ${RESET_TOKEN_TTL_MINUTES} minutes.\n\nIf this was not you, no action is needed — your password has not changed.`,
  });
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const userId = await consumeEmailToken(token, 'password_reset');
  const hash = await hashPassword(newPassword);
  await query(
    `UPDATE users SET password_hash = $2, failed_logins = 0, locked_until = NULL WHERE id = $1`,
    [userId, hash],
  );
  // Any previously issued refresh tokens must die with the old password.
  await query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [userId]);
}

export async function changePassword(
  userId: string,
  currentPassword: string,
  newPassword: string,
): Promise<void> {
  const row = await findUserById(userId);
  if (!row) throw notFound('Account not found.');
  const valid = await verifyPassword(currentPassword, row.password_hash);
  if (!valid) throw unauthorized('Your current password is incorrect.');
  const hash = await hashPassword(newPassword);
  await withTransaction(async (client) => {
    await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, hash]);
    await client.query(
      'UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL',
      [userId],
    );
  });
}

export async function updateProfile(
  userId: string,
  patch: { displayName?: string; bio?: string; institution?: string; contactPreference?: string },
): Promise<PublicUser> {
  const row = await queryOne<UserRow>(
    `UPDATE users
        SET display_name = COALESCE($2, display_name),
            bio = CASE WHEN $3::boolean THEN $4 ELSE bio END,
            institution = CASE WHEN $5::boolean THEN $6 ELSE institution END
      WHERE id = $1
      RETURNING *`,
    [
      userId,
      patch.displayName ?? null,
      patch.bio !== undefined,
      patch.bio ?? null,
      patch.institution !== undefined,
      patch.institution ?? null,
    ],
  );
  if (!row) throw notFound('Account not found.');
  return toPublicUser(row);
}

export async function authUserFromRow(row: UserRow): Promise<AuthUser> {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    emailVerified: row.email_verified_at !== null,
  };
}
