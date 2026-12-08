import { createHmac, randomBytes } from 'node:crypto';
import { query, queryOne, withTransaction } from '../../db/pool.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { hashAnswer, publicId as newPublicId, safeEqual } from '../../lib/crypto.js';
import { writeAudit } from '../../lib/audit.js';
import { notify } from '../notifications/notify.js';
import { applyClaimTransition } from '../claims/claimLifecycle.js';
import { awardReputation } from '../claims/reputation.js';
import { applyTransition, canTransition } from '../reports/lifecycle.js';

/**
 * OTP handover with chain of custody (docs/CONTRACT.md §2.7).
 *
 * The 8-character code is shown exactly once — in the response to
 * `POST /handovers` — and is stored only as HMAC(salt, code). Every later
 * read returns `attemptsLeft`, never the code. Both parties must enter the
 * same code before the item is considered handed over; the first party's
 * confirmation alone changes nothing except the status.
 *
 * On the second confirmation the whole outcome is written: claim → CLOSED,
 * report → RECOVERED, reputation events for both sides, notifications, audit.
 */

export const CODE_LENGTH = 8;
export const ATTEMPTS_ALLOWED = 5;
export const HANDOVER_TTL_HOURS = 24;

/** Unambiguous alphabet — no 0/O or 1/I/L, so a spoken code cannot be misheard. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export interface HandoverRow {
  id: string;
  public_id: string;
  claim_id: string;
  report_id: string;
  code_hash: string;
  code_salt: string;
  status: HandoverStatus;
  attempts_used: number;
  attempts_allowed: number;
  expires_at: Date;
  meeting_place: string | null;
  meeting_at: Date | null;
  claimant_confirmed_at: Date | null;
  holder_confirmed_at: Date | null;
  completed_at: Date | null;
  disputed_reason: string | null;
  created_at: Date;
}

export type HandoverStatus =
  | 'PENDING'
  | 'AWAITING_CONFIRMATION'
  | 'COMPLETED'
  | 'DISPUTED'
  | 'EXPIRED'
  | 'CANCELLED';

/** Exactly the shape `client/src/lib/types.ts#HandoverView` expects. */
export interface HandoverView {
  publicId: string;
  claimPublicId: string;
  status: HandoverStatus;
  code?: string;
  attemptsLeft: number;
  expiresAt: string;
  meetingPlace: string | null;
  meetingAt: string | null;
  claimantConfirmedAt: string | null;
  holderConfirmedAt: string | null;
  completedAt: string | null;
  createdAt: string;
}

interface ClaimContext {
  claimId: string;
  claimPublicId: string;
  claimStatus: string;
  claimantId: string;
  holderId: string;
  reportId: string;
  reportPublicId: string;
  reportTitle: string;
}

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

/* ── Loading & authorisation ────────────────────────────────────────────── */

async function loadClaimContext(claimPublicId: string): Promise<ClaimContext> {
  const row = await queryOne<{
    id: string;
    public_id: string;
    status: string;
    claimant_id: string;
    report_owner_id: string;
    report_id: string;
    report_public_id: string;
    report_title: string;
  }>(
    `SELECT c.id, c.public_id, c.status, c.claimant_id, r.owner_user_id AS report_owner_id,
            c.report_id, r.public_id AS report_public_id, r.title AS report_title
       FROM claims c
       JOIN item_reports r ON r.id = c.report_id
      WHERE c.public_id = $1`,
    [claimPublicId],
  );
  if (!row) throw notFound('That claim does not exist.');
  return {
    claimId: row.id,
    claimPublicId: row.public_id,
    claimStatus: row.status,
    claimantId: row.claimant_id,
    holderId: row.report_owner_id,
    reportId: row.report_id,
    reportPublicId: row.report_public_id,
    reportTitle: row.report_title,
  };
}

/** A staff member may observe; only the two real parties may act. */
async function assertParty(
  actor: { id: string; role: string },
  ctx: ClaimContext,
  allowStaff: boolean,
): Promise<void> {
  const isParty = actor.id === ctx.claimantId || actor.id === ctx.holderId;
  if (isParty) return;
  if (allowStaff && (actor.role === 'admin' || actor.role === 'moderator')) return;
  throw forbidden('Only the claimant and the item holder can act on this handover.');
}

async function loadHandoverByClaim(claimId: string): Promise<HandoverRow | null> {
  return queryOne<HandoverRow>(
    `SELECT * FROM handovers
      WHERE claim_id = $1
      ORDER BY created_at DESC
      LIMIT 1`,
    [claimId],
  );
}

async function loadHandoverRow(publicId: string): Promise<HandoverRow> {
  const row = await queryOne<HandoverRow>(`SELECT * FROM handovers WHERE public_id = $1`, [publicId]);
  if (!row) throw notFound('That handover does not exist.');
  return row;
}

/** Context for an existing handover (joins through its claim). */
async function contextForHandover(handover: HandoverRow): Promise<ClaimContext> {
  return loadClaimContextById(handover.claim_id);
}

async function loadClaimContextById(claimId: string): Promise<ClaimContext> {
  const row = await queryOne<{
    id: string;
    public_id: string;
    status: string;
    claimant_id: string;
    report_owner_id: string;
    report_id: string;
    report_public_id: string;
    report_title: string;
  }>(
    `SELECT c.id, c.public_id, c.status, c.claimant_id, r.owner_user_id AS report_owner_id,
            c.report_id, r.public_id AS report_public_id, r.title AS report_title
       FROM claims c
       JOIN item_reports r ON r.id = c.report_id
      WHERE c.id = $1`,
    [claimId],
  );
  if (!row) throw notFound('That claim does not exist.');
  return {
    claimId: row.id,
    claimPublicId: row.public_id,
    claimStatus: row.status,
    claimantId: row.claimant_id,
    holderId: row.report_owner_id,
    reportId: row.report_id,
    reportPublicId: row.report_public_id,
    reportTitle: row.report_title,
  };
}

/* ── Views ──────────────────────────────────────────────────────────────── */

function toView(row: HandoverRow, claimPublicId: string, code?: string): HandoverView {
  const view: HandoverView = {
    publicId: row.public_id,
    claimPublicId,
    status: row.status,
    attemptsLeft: Math.max(0, row.attempts_allowed - row.attempts_used),
    expiresAt: row.expires_at.toISOString(),
    meetingPlace: row.meeting_place,
    meetingAt: iso(row.meeting_at),
    claimantConfirmedAt: iso(row.claimant_confirmed_at),
    holderConfirmedAt: iso(row.holder_confirmed_at),
    completedAt: iso(row.completed_at),
    createdAt: row.created_at.toISOString(),
  };
  // Only ever populated by the creation response — see CONTRACT_CHANGELOG.
  if (code) view.code = code;
  return view;
}

/* ── Code helpers ───────────────────────────────────────────────────────── */

function generateCode(): string {
  const bytes = randomBytes(CODE_LENGTH);
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) out += ALPHABET[bytes[i]! % ALPHABET.length];
  return out;
}

/**
 * The handover code is stored exactly like a secret-signal answer:
 * HMAC-SHA256(salt, normalised(code)). `hashAnswer` generates its own salt at
 * creation time, so verification here rebuilds the same digest from the salt
 * that was stored alongside it.
 */
function hmacCode(code: string, salt: string): string {
  const normalized = code.toLowerCase().replace(/[^a-z0-9]/g, '');
  return createHmac('sha256', salt).update(normalized).digest('hex');
}

/** Case-insensitive, whitespace-tolerant comparison against the stored HMAC. */
function codeMatches(candidate: string, row: HandoverRow): boolean {
  const cleaned = candidate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleaned.length !== CODE_LENGTH) return false;
  return safeEqual(hmacCode(cleaned, row.code_salt), row.code_hash);
}

/* ── Create ─────────────────────────────────────────────────────────────── */

export async function createHandover(
  actor: { id: string; role: string },
  claimPublicId: string,
): Promise<HandoverView> {
  const ctx = await loadClaimContext(claimPublicId);
  await assertParty(actor, ctx, true);

  if (ctx.claimStatus !== 'APPROVED') {
    throw badRequest(
      `A handover can only start once the claim is approved — this one is "${ctx.claimStatus}".`,
    );
  }

  const existing = await loadHandoverByClaim(ctx.claimId);
  if (existing && (existing.status === 'PENDING' || existing.status === 'AWAITING_CONFIRMATION')) {
    throw conflict('A handover is already open for this claim. Confirm it instead of starting another.');
  }

  const code = generateCode();
  const { hash, salt } = hashAnswer(code);
  const publicId = newPublicId('hnd');

  const row = await queryOne<HandoverRow>(
    `INSERT INTO handovers
       (public_id, claim_id, report_id, code_hash, code_salt, status,
        attempts_used, attempts_allowed, expires_at)
     VALUES ($1, $2, $3, $4, $5, 'PENDING', 0, $6, now() + make_interval(hours => $7::int))
     RETURNING *`,
    [publicId, ctx.claimId, ctx.reportId, hash, salt, ATTEMPTS_ALLOWED, HANDOVER_TTL_HOURS],
  );
  if (!row) throw badRequest('The handover could not be created.');

  await query(
    `INSERT INTO handover_events (handover_id, actor_id, event, detail)
     VALUES ($1, $2, 'created', $3)`,
    [row.id, actor.id, `Handover initiated by ${actor.id === ctx.claimantId ? 'the claimant' : 'the holder'}`],
  );

  // The report moves to HANDOVER_PENDING while the exchange is arranged.
  const reportStatus = await queryOne<{ status: string }>(
    `SELECT status FROM item_reports WHERE id = $1`,
    [ctx.reportId],
  );
  if (reportStatus && canTransition(reportStatus.status as never, 'HANDOVER_PENDING')) {
    await applyTransition({
      reportId: ctx.reportId,
      to: 'HANDOVER_PENDING',
      actorId: actor.id,
      actorRole: 'system',
      reason: 'Handover started.',
    });
  }

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'handover.created',
    entityType: 'handover',
    entityId: row.id,
    metadata: { claimPublicId: ctx.claimPublicId, reportPublicId: ctx.reportPublicId },
  });

  await notify(
    actor.id === ctx.claimantId ? ctx.holderId : ctx.claimantId,
    'handover_created',
    'Handover started',
    `A handover for “${ctx.reportTitle}” has been started. Confirm it with the 8-character code.`,
    `/claims/${ctx.claimPublicId}`,
    { claimPublicId: ctx.claimPublicId },
  );

  // The code is returned ONLY here.
  return toView(row, ctx.claimPublicId, code);
}

/* ── Read ───────────────────────────────────────────────────────────────── */

export async function getHandover(
  actor: { id: string; role: string },
  publicId: string,
): Promise<HandoverView> {
  const row = await loadHandoverRow(publicId);
  const ctx = await contextForHandover(row);
  await assertParty(actor, ctx, true);
  return toView(row, ctx.claimPublicId);
}

/* ── Confirm ────────────────────────────────────────────────────────────── */

export interface ConfirmResult {
  handover: HandoverView;
  completed: boolean;
}

export async function confirmHandover(
  actor: { id: string; role: string },
  publicId: string,
  body: { code: string; meetingPlace?: string },
): Promise<ConfirmResult> {
  const row = await loadHandoverRow(publicId);
  const ctx = await contextForHandover(row);
  await assertParty(actor, ctx, false); // staff may not confirm on someone's behalf

  if (row.status === 'COMPLETED') {
    return { handover: toView(row, ctx.claimPublicId), completed: true };
  }
  if (row.status !== 'PENDING' && row.status !== 'AWAITING_CONFIRMATION') {
    throw badRequest(`This handover is "${row.status}" and can no longer be confirmed.`);
  }
  if (row.expires_at.getTime() < Date.now()) {
    await markExpired(row, actor);
    throw conflict('This handover code has expired. Start a new handover.');
  }

  const isClaimant = actor.id === ctx.claimantId;
  const alreadyConfirmed = isClaimant ? row.claimant_confirmed_at : row.holder_confirmed_at;
  if (alreadyConfirmed) {
    throw badRequest('You have already confirmed this handover — waiting for the other party.');
  }

  const valid = codeMatches(body.code, row);
  const attemptsUsed = row.attempts_used + 1;

  if (!valid) {
    const exhausted = attemptsUsed >= row.attempts_allowed;
    await queryOne<HandoverRow>(
      `UPDATE handovers
          SET attempts_used = $2,
              status = CASE WHEN $3 THEN 'EXPIRED' ELSE status END,
              updated_at = now()
        WHERE id = $1
        RETURNING *`,
      [row.id, attemptsUsed, exhausted],
    );
    await query(
      `INSERT INTO handover_events (handover_id, actor_id, event, detail)
       VALUES ($1, $2, $3, $4)`,
      [
        row.id,
        actor.id,
        exhausted ? 'code_locked' : 'code_failed',
        exhausted
          ? `All ${row.attempts_allowed} code attempts used — handover locked.`
          : `Incorrect code (attempt ${attemptsUsed} of ${row.attempts_allowed}).`,
      ],
    );
    if (exhausted) {
      await writeAudit({
        actorId: actor.id,
        actorRole: actor.role,
        action: 'handover.confirmed',
        entityType: 'handover',
        entityId: row.id,
        metadata: { outcome: 'locked', attemptsUsed },
      });
      throw conflict('All code attempts were used. Start a new handover.');
    }
    throw badRequest(`Incorrect code. ${row.attempts_allowed - attemptsUsed} attempt(s) left.`);
  }

  // Valid code — record this party's confirmation.
  const meetingPlace = body.meetingPlace?.trim() || null;
  const updated = await queryOne<HandoverRow>(
    `UPDATE handovers
        SET attempts_used = $2,
            claimant_confirmed_at = CASE WHEN $3 THEN now() ELSE claimant_confirmed_at END,
            holder_confirmed_at   = CASE WHEN $4 THEN now() ELSE holder_confirmed_at END,
            meeting_place = COALESCE($5, meeting_place),
            meeting_at = COALESCE(meeting_at, now()),
            status = 'AWAITING_CONFIRMATION',
            updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [row.id, attemptsUsed, isClaimant, !isClaimant, meetingPlace],
  );
  if (!updated) throw badRequest('The confirmation could not be recorded.');

  await query(
    `INSERT INTO handover_events (handover_id, actor_id, event, detail)
     VALUES ($1, $2, $3, $4)`,
    [
      row.id,
      actor.id,
      isClaimant ? 'confirmed_claimant' : 'confirmed_holder',
      `Confirmed with the shared code (attempt ${attemptsUsed} of ${row.attempts_allowed}).`,
    ],
  );

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'handover.confirmed',
    entityType: 'handover',
    entityId: row.id,
    metadata: { party: isClaimant ? 'claimant' : 'holder', attemptsUsed },
  });

  const otherPartyId = isClaimant ? ctx.holderId : ctx.claimantId;
  const bothConfirmed = Boolean(updated.claimant_confirmed_at && updated.holder_confirmed_at);

  if (!bothConfirmed) {
    await notify(
      otherPartyId,
      'handover_confirmed',
      'Handover code confirmed',
      `The other party entered the code for “${ctx.reportTitle}”. Your confirmation is still needed.`,
      `/claims/${ctx.claimPublicId}`,
      { claimPublicId: ctx.claimPublicId },
    );
    return { handover: toView(updated, ctx.claimPublicId), completed: false };
  }

  /* ── Both sides confirmed — close the whole loop ─────────────────────── */

  const completedRow = await queryOne<HandoverRow>(
    `UPDATE handovers
        SET status = 'COMPLETED', completed_at = now(), updated_at = now()
      WHERE id = $1 AND claimant_confirmed_at IS NOT NULL AND holder_confirmed_at IS NOT NULL
      RETURNING *`,
    [row.id],
  );
  if (!completedRow) throw conflict('The handover could not be completed — please retry.');

  await query(
    `INSERT INTO handover_events (handover_id, actor_id, event, detail)
     VALUES ($1, NULL, 'completed', 'Both parties confirmed. Item marked RECOVERED.')`,
    [row.id],
  );

  if (ctx.claimStatus !== 'CLOSED') {
    await applyClaimTransition({
      claimId: ctx.claimId,
      to: 'CLOSED',
      party: 'system',
      actorId: actor.id,
      reason: 'Handover completed by both parties.',
    });
  }

  const reportRow = await queryOne<{ status: string }>(
    `SELECT status FROM item_reports WHERE id = $1`,
    [ctx.reportId],
  );
  if (reportRow && canTransition(reportRow.status as never, 'RECOVERED')) {
    await applyTransition({
      reportId: ctx.reportId,
      to: 'RECOVERED',
      actorId: actor.id,
      actorRole: 'system',
      reason: 'Item handed over to its owner.',
    });
  }

  // Reputation: both parties earn a verified return; the finder additionally
  // earns credit for a found report that led to a real recovery. Idempotent —
  // `reputation_events` has a partial unique index on (user, kind, source).
  await awardReputation(
    ctx.claimantId,
    'verified_return',
    50,
    'Verified successful return of a found item.',
    'handover',
    row.public_id,
  );
  await awardReputation(
    ctx.holderId,
    'verified_return',
    50,
    'Verified successful return of a found item.',
    'handover',
    row.public_id,
  );
  await awardReputation(
    ctx.holderId,
    'useful_report',
    15,
    'Found report matched a real recovery.',
    'report',
    ctx.reportPublicId,
  );

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'handover.completed',
    entityType: 'handover',
    entityId: row.id,
    metadata: { claimPublicId: ctx.claimPublicId, reportPublicId: ctx.reportPublicId },
  });

  await notify(
    ctx.claimantId,
    'handover_confirmed',
    'Item recovered 🎉',
    `The handover for “${ctx.reportTitle}” is complete. Both parties confirmed the code.`,
    `/claims/${ctx.claimPublicId}`,
    { claimPublicId: ctx.claimPublicId, outcome: 'COMPLETED' },
  );
  await notify(
    ctx.holderId,
    'handover_confirmed',
    'Handover complete',
    `The handover for “${ctx.reportTitle}” is complete. Thanks for returning it.`,
    `/reports/${ctx.reportPublicId}`,
    { claimPublicId: ctx.claimPublicId, outcome: 'COMPLETED' },
  );

  return { handover: toView(completedRow, ctx.claimPublicId), completed: true };
}

/* ── Dispute / cancel ───────────────────────────────────────────────────── */

export async function disputeHandover(
  actor: { id: string; role: string },
  publicId: string,
  reason?: string,
): Promise<HandoverView> {
  const row = await loadHandoverRow(publicId);
  const ctx = await contextForHandover(row);
  await assertParty(actor, ctx, true);

  if (row.status === 'COMPLETED') {
    throw conflict('A completed handover cannot be disputed here — open a case with a moderator.');
  }
  if (row.status !== 'PENDING' && row.status !== 'AWAITING_CONFIRMATION') {
    throw badRequest(`This handover is already "${row.status}".`);
  }

  const updated = await queryOne<HandoverRow>(
    `UPDATE handovers
        SET status = 'DISPUTED', disputed_reason = $2, updated_at = now()
      WHERE id = $1
      RETURNING *`,
    [row.id, reason?.trim().slice(0, 500) || null],
  );
  if (!updated) throw badRequest('The dispute could not be recorded.');

  await query(
    `INSERT INTO handover_events (handover_id, actor_id, event, detail)
     VALUES ($1, $2, 'disputed', $3)`,
    [row.id, actor.id, reason?.trim().slice(0, 500) || 'Disputed by a party.'],
  );

  const reportStatus = await queryOne<{ status: string }>(
    `SELECT status FROM item_reports WHERE id = $1`,
    [ctx.reportId],
  );
  if (reportStatus && canTransition(reportStatus.status as never, 'DISPUTED')) {
    await applyTransition({
      reportId: ctx.reportId,
      to: 'DISPUTED',
      actorId: actor.id,
      actorRole: 'system',
      reason: 'Handover disputed by a party.',
    });
  }

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'handover.disputed',
    entityType: 'handover',
    entityId: row.id,
    metadata: { claimPublicId: ctx.claimPublicId, reason: reason?.slice(0, 200) ?? null },
  });

  await notify(
    actor.id === ctx.claimantId ? ctx.holderId : ctx.claimantId,
    'handover_confirmed',
    'Handover disputed',
    `The other party disputed the handover for “${ctx.reportTitle}”. A moderator will review it.`,
    `/claims/${ctx.claimPublicId}`,
    { claimPublicId: ctx.claimPublicId, outcome: 'DISPUTED' },
  );

  return toView(updated, ctx.claimPublicId);
}

export async function cancelHandover(
  actor: { id: string; role: string },
  publicId: string,
): Promise<HandoverView> {
  const row = await loadHandoverRow(publicId);
  const ctx = await contextForHandover(row);
  await assertParty(actor, ctx, true);

  if (row.status === 'COMPLETED') {
    throw conflict('A completed handover cannot be cancelled.');
  }
  if (row.status === 'CANCELLED') return toView(row, ctx.claimPublicId);

  const updated = await queryOne<HandoverRow>(
    `UPDATE handovers SET status = 'CANCELLED', updated_at = now() WHERE id = $1 RETURNING *`,
    [row.id],
  );
  if (!updated) throw badRequest('The handover could not be cancelled.');

  await query(
    `INSERT INTO handover_events (handover_id, actor_id, event, detail)
     VALUES ($1, $2, 'cancelled', 'Handover cancelled before completion.')`,
    [row.id, actor.id],
  );

  // Release the report back to its pre-handover state so it is not stuck.
  const reportStatus = await queryOne<{ status: string }>(
    `SELECT status FROM item_reports WHERE id = $1`,
    [ctx.reportId],
  );
  if (reportStatus?.status === 'HANDOVER_PENDING') {
    await applyTransition({
      reportId: ctx.reportId,
      to: 'CLAIM_APPROVED',
      actorId: actor.id,
      actorRole: 'system',
      reason: 'Handover cancelled.',
    });
  }

  await writeAudit({
    actorId: actor.id,
    actorRole: actor.role,
    action: 'handover.disputed',
    entityType: 'handover',
    entityId: row.id,
    metadata: { claimPublicId: ctx.claimPublicId, outcome: 'CANCELLED' },
  });

  return toView(updated, ctx.claimPublicId);
}

/* ── Expiry (also called by maintenance) ────────────────────────────────── */

async function markExpired(row: HandoverRow, actor: { id: string; role: string }): Promise<void> {
  await query(
    `UPDATE handovers SET status = 'EXPIRED', updated_at = now()
      WHERE id = $1 AND status IN ('PENDING','AWAITING_CONFIRMATION')`,
    [row.id],
  );
  await query(
    `INSERT INTO handover_events (handover_id, actor_id, event, detail)
     VALUES ($1, $2, 'expired', 'Code window elapsed.')`,
    [row.id, actor.id],
  );
}

/** Sweep every open handover whose window has elapsed. Used by maintenance. */
export async function expireStaleHandovers(): Promise<number> {
  const rows = await query<{ id: string; claim_id: string }>(
    `UPDATE handovers
        SET status = 'EXPIRED', updated_at = now()
      WHERE status IN ('PENDING','AWAITING_CONFIRMATION')
        AND expires_at < now()
      RETURNING id, claim_id`,
  );
  for (const row of rows) {
    await query(
      `INSERT INTO handover_events (handover_id, actor_id, event, detail)
       VALUES ($1, NULL, 'expired', 'Code window elapsed (maintenance sweep).')`,
      [row.id],
    );
  }
  return rows.length;
}
