import { randomBytes, randomUUID } from 'node:crypto';
import { query, queryOne, withTransaction } from '../../db/pool.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../../lib/errors.js';
import { publicId as newPublicId, hashAnswer, hashPassword, hashToken, randomToken } from '../../lib/crypto.js';
import { writeAudit } from '../../lib/audit.js';
import { sendMail } from '../../lib/mailer.js';
import { logger } from '../../lib/logger.js';
import { env } from '../../config/env.js';
import { allowedNext, applyTransition, type ReportStatus } from './lifecycle.js';
import { findDuplicates, type DuplicateCandidate } from './duplicates.js';
import { MAX_IMAGES_PER_REPORT, processImage, removeStoredFile } from './images.js';
import type {
  CreateGuestReportInput,
  CreateReportInput,
  CreateSignalsInput,
  ListReportsQuery,
  StatusChangeInput,
  UpdateReportInput,
} from './reports.schemas.js';

/**
 * Reports domain service. Every read passes through `toReportView`, which is
 * the single place privacy rules are applied — precise coordinates, the raw
 * user UUID and `allowedNext` never leave this function for a non-owner.
 */

/* ── Row shapes ─────────────────────────────────────────────────────────── */

interface ReportRow {
  id: string;
  public_id: string;
  owner_user_id: string;
  type: 'lost' | 'found';
  title: string;
  description: string;
  category_id: string | null;
  category_slug: string | null;
  category_label: string | null;
  color: string | null;
  brand: string | null;
  distinctive: string | null;
  place_id: string | null;
  place_label: string;
  latitude: number | null;
  longitude: number | null;
  location_precision: 'exact' | 'approx' | 'none';
  occurred_at: Date;
  occurred_precision: string;
  contact_preference: string;
  status: ReportStatus;
  is_public: boolean;
  expired_at: Date | null;
  view_count: number;
  claim_count: number;
  created_at: Date;
  updated_at: Date;
  archived_at: Date | null;
  recovered_at: Date | null;
  owner_name: string;
  owner_reputation: number;
  owner_grade: string;
  owner_is_guest: boolean;
}

interface ImageRow {
  id: string;
  report_id: string;
  public_url: string;
  is_primary: boolean;
  dominant_color: string | null;
}

const REPORT_SELECT = `
  SELECT r.id, r.public_id, r.owner_user_id, r.type, r.title, r.description,
         r.category_id, r.category_slug, c.label AS category_label,
         r.color, r.brand, r.distinctive,
         r.place_id, r.place_label, r.latitude, r.longitude, r.location_precision,
         r.occurred_at, r.occurred_precision, r.contact_preference,
         r.status, r.is_public, r.expired_at, r.view_count, r.claim_count,
         r.created_at, r.updated_at, r.archived_at, r.recovered_at,
         u.display_name AS owner_name,
         u.reputation AS owner_reputation, u.reputation_grade AS owner_grade,
         u.is_guest AS owner_is_guest
    FROM item_reports r
    JOIN users u ON u.id = r.owner_user_id
    LEFT JOIN categories c ON c.id = r.category_id`;

/* ── Privacy-aware view mapping ────────────────────────────────────────── */

/** Round to 3 decimals ≈ 110 m — the public granularity for any location. */
const round3 = (n: number | null): number | null =>
  n == null ? null : Math.round(n * 1000) / 1000;

export interface ReportView {
  publicId: string;
  type: 'lost' | 'found';
  title: string;
  description: string;
  categorySlug: string | null;
  categoryLabel: string | null;
  color: string | null;
  brand: string | null;
  distinctive: string | null;
  placeId: string | null;
  placeLabel: string;
  latitude: number | null;
  longitude: number | null;
  latRounded: number | null;
  lngRounded: number | null;
  locationPrecision: 'exact' | 'approx' | 'none';
  locationNote: string | null;
  occurredAt: string;
  occurredPrecision: string;
  status: ReportStatus;
  isPublic: boolean;
  createdAt: string;
  updatedAt: string;
  expiredAt: string | null;
  recoveredAt: string | null;
  owner: {
    id?: string;
    displayName: string;
    reputation: number;
    reputationGrade: string;
  };
  images: Array<{ id: string; publicUrl: string; isPrimary: boolean; dominantColor: string | null }>;
  claimCount: number;
  viewCount: number;
  hasSecretSignals: boolean;
  saved: boolean;
  isOwner: boolean;
  /** Filed without an account — shown publicly as an "unverified reporter" flag. */
  isGuest: boolean;
  allowedNext?: ReportStatus[];
}

interface ViewContext {
  viewerId: string | null;
  role: string;
}

function isPrivileged(ctx: ViewContext): boolean {
  return ctx.role === 'admin' || ctx.role === 'moderator';
}

function toReportView(
  row: ReportRow,
  images: ImageRow[],
  ctx: ViewContext,
  extras: { saved: boolean; hasSecretSignals: boolean },
): ReportView {
  const isOwner = ctx.viewerId === row.owner_user_id;
  const privileged = isPrivileged(ctx);
  const showExact = isOwner || privileged;

  // 'exact' is owner-only by schema contract; everyone else sees ~100 m, and
  // 'none' publishes no coordinates at all.
  const exact = row.location_precision === 'exact';
  const roundedLat = round3(row.latitude);
  const roundedLng = round3(row.longitude);

  const latitude = showExact ? row.latitude : exact || row.location_precision === 'none' ? null : roundedLat;
  const longitude = showExact ? row.longitude : exact || row.location_precision === 'none' ? null : roundedLng;

  const view: ReportView = {
    publicId: row.public_id,
    type: row.type,
    title: row.title,
    description: row.description,
    categorySlug: row.category_slug,
    categoryLabel: row.category_label,
    color: row.color,
    brand: row.brand,
    distinctive: row.distinctive,
    placeId: row.place_id,
    placeLabel: row.place_label,
    latitude,
    longitude,
    latRounded: roundedLat,
    lngRounded: roundedLng,
    locationPrecision: row.location_precision,
    locationNote:
      row.location_precision === 'none'
        ? 'This report deliberately shares no coordinates.'
        : row.location_precision === 'exact'
          ? 'Exact location — visible only to the owner and moderators.'
          : 'Location is rounded to about 100 m for everyone except the owner.',
    occurredAt: row.occurred_at.toISOString(),
    occurredPrecision: row.occurred_precision,
    status: row.status,
    isPublic: row.is_public,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    expiredAt: row.expired_at ? row.expired_at.toISOString() : null,
    recoveredAt: row.recovered_at ? row.recovered_at.toISOString() : null,
    owner: {
      // The raw UUID is only ever shown to the owner themself or a moderator.
      ...(isOwner || privileged ? { id: row.owner_user_id } : {}),
      displayName: row.owner_name,
      reputation: row.owner_reputation,
      reputationGrade: row.owner_grade,
    },
    images: images
      .slice()
      .sort((a, b) => Number(b.is_primary) - Number(a.is_primary))
      .map((img) => ({
        id: img.id,
        publicUrl: img.public_url,
        isPrimary: img.is_primary,
        dominantColor: img.dominant_color,
      })),
    claimCount: row.claim_count,
    viewCount: row.view_count,
    hasSecretSignals: extras.hasSecretSignals,
    saved: extras.saved,
    isOwner,
    /** True when the report was filed without an account (guest, CHG-012). */
    isGuest: row.owner_is_guest,
  };

  if (isOwner || privileged) view.allowedNext = allowedNext(row.status);
  return view;
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

/** Denormalised full-text source — kept in sync on every create/update. */
function buildSearchText(input: {
  title: string;
  description: string;
  color?: string | null;
  brand?: string | null;
  distinctive?: string | null;
  placeLabel?: string;
}): string {
  return [input.title, input.description, input.color, input.brand, input.distinctive, input.placeLabel]
    .filter((p): p is string => Boolean(p && p.trim()))
    .join(' ')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function loadRow(publicId: string): Promise<ReportRow> {
  const row = await queryOne<ReportRow>(`${REPORT_SELECT} WHERE r.public_id = $1`, [publicId]);
  if (!row) throw notFound('That report does not exist (or was removed).');
  return row;
}

/** Drafts are invisible to everyone but their owner and moderators. */
function assertVisible(row: ReportRow, ctx: ViewContext): void {
  if (row.status !== 'DRAFT') return;
  if (ctx.viewerId === row.owner_user_id || isPrivileged(ctx)) return;
  throw notFound('That report does not exist (or was removed).');
}

async function assertCanEdit(row: ReportRow, ctx: ViewContext): Promise<void> {
  if (!ctx.viewerId) throw unauthorized('You need to sign in to continue.');
  if (isPrivileged(ctx)) return;
  if (row.owner_user_id !== ctx.viewerId) throw forbidden('You do not own this report.');
}

async function loadImages(reportIds: readonly string[]): Promise<Map<string, ImageRow[]>> {
  const out = new Map<string, ImageRow[]>();
  if (reportIds.length === 0) return out;
  const rows = await query<ImageRow>(
    `SELECT id, report_id, public_url, is_primary, dominant_color
       FROM report_images
      WHERE report_id = ANY($1::uuid[])
      ORDER BY is_primary DESC, created_at ASC`,
    [reportIds as string[]],
  );
  for (const r of rows) {
    const list = out.get(r.report_id) ?? [];
    list.push(r);
    out.set(r.report_id, list);
  }
  return out;
}

async function loadExtras(
  reportIds: readonly string[],
  ctx: ViewContext,
): Promise<Map<string, { saved: boolean; hasSecretSignals: boolean }>> {
  const out = new Map<string, { saved: boolean; hasSecretSignals: boolean }>();
  if (reportIds.length === 0) return out;

  const savedRows = ctx.viewerId
    ? await query<{ report_id: string }>(
        `SELECT report_id FROM saved_reports WHERE user_id = $1 AND report_id = ANY($2::uuid[])`,
        [ctx.viewerId, reportIds as string[]],
      )
    : [];
  const savedSet = new Set(savedRows.map((r) => r.report_id));

  const signalRows = await query<{ report_id: string }>(
    `SELECT DISTINCT report_id FROM secret_signals WHERE report_id = ANY($1::uuid[])`,
    [reportIds as string[]],
  );
  const signalSet = new Set(signalRows.map((r) => r.report_id));

  for (const id of reportIds) {
    out.set(id, { saved: savedSet.has(id), hasSecretSignals: signalSet.has(id) });
  }
  return out;
}

async function viewOne(row: ReportRow, ctx: ViewContext): Promise<ReportView> {
  const [images, extras] = await Promise.all([loadImages([row.id]), loadExtras([row.id], ctx)]);
  return toReportView(row, images.get(row.id) ?? [], ctx, extras.get(row.id) ?? { saved: false, hasSecretSignals: false });
}

/* ── List ───────────────────────────────────────────────────────────────── */

const DEFAULT_PUBLIC_STATUSES = ['ACTIVE', 'MATCH_FOUND', 'CLAIM_PENDING', 'UNDER_VERIFICATION', 'CLAIM_APPROVED', 'HANDOVER_PENDING', 'DISPUTED', 'CLAIM_REJECTED', 'RECOVERED'];

export interface ListResult {
  reports: ReportView[];
  pagination: { page: number; limit: number; total: number; pages: number };
}

export async function listReports(q: ListReportsQuery, ctx: ViewContext): Promise<ListResult> {
  if (q.mine && !ctx.viewerId) throw unauthorized('Sign in to see your own reports.');

  const where: string[] = [];
  const params: unknown[] = [];
  const add = (clause: string, value: unknown): void => {
    params.push(value);
    where.push(clause.replace('$?', `$${params.length}`));
  };

  // Visibility: drafts never appear; archived reports are owner-only; everything
  // else is public unless the caller explicitly filters by status.
  if (q.mine) {
    add('r.owner_user_id = $?', ctx.viewerId);
  } else if (!isPrivileged(ctx)) {
    where.push(`r.status NOT IN ('DRAFT','ARCHIVED')`);
    if (!q.status) where.push(`r.status = ANY($${params.push(DEFAULT_PUBLIC_STATUSES)}::report_status[])`);
  }

  if (q.type) add('r.type = $?', q.type);
  if (q.category) add('r.category_slug = $?', q.category);
  if (q.placeId) add('r.place_id = $?', q.placeId);
  if (q.status && q.status.length > 0) add('r.status = ANY($?::report_status[])', q.status);
  if (q.from) add('r.occurred_at >= $?::timestamptz', q.from);
  if (q.to) add('r.occurred_at <= $?::timestamptz', q.to);

  if (q.saved) {
    if (!ctx.viewerId) {
      // CHG-002: a visitor gets an empty page, not a 401.
      return { reports: [], pagination: { page: q.page, limit: q.limit, total: 0, pages: 0 } };
    }
    where.push(
      `EXISTS (SELECT 1 FROM saved_reports sr WHERE sr.report_id = r.id AND sr.user_id = $${params.push(ctx.viewerId)})`,
    );
  }

  // Captured so the relevance ORDER BY keeps pointing at the query text even if
  // later filters (geo) push more parameters onto the same array.
  let queryParamIndex: number | null = null;
  if (q.q) {
    params.push(q.q);
    queryParamIndex = params.length;
    where.push(
      `(to_tsvector('simple', coalesce(r.search_text,'')) @@ plainto_tsquery('simple', $${queryParamIndex})
        OR r.search_text ILIKE '%' || $${queryParamIndex} || '%')`,
    );
  }

  if (q.lat != null && q.lng != null && q.radiusKm != null) {
    params.push(q.lat, q.lng, q.radiusKm);
    const [la, ln, rad] = [params.length - 2, params.length - 1, params.length];
    where.push(
      `r.latitude IS NOT NULL AND r.longitude IS NOT NULL
       AND 6371 * acos(least(1.0, greatest(-1.0,
             cos(radians($${la})) * cos(radians(r.latitude))
           * cos(radians(r.longitude) - radians($${ln}))
           + sin(radians($${la})) * sin(radians(r.latitude))))) <= $${rad}`,
    );
  }

  const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';

  const countRow = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM item_reports r ${whereSql}`,
    params,
  );
  const total = Number(countRow?.n ?? 0);

  const orderBy =
    q.sort === 'relevance' && queryParamIndex != null
      ? `ts_rank(to_tsvector('simple', coalesce(r.search_text,'')), plainto_tsquery('simple', $${queryParamIndex})) DESC, r.created_at DESC`
      : q.sort === 'soonest'
        ? `r.expired_at ASC NULLS LAST, r.created_at DESC`
        : `r.created_at DESC`;

  const offset = (q.page - 1) * q.limit;
  const rows = await query<ReportRow>(
    `${REPORT_SELECT} ${whereSql} ORDER BY ${orderBy} LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, q.limit, offset],
  );

  const ids = rows.map((r) => r.id);
  const [images, extras] = await Promise.all([loadImages(ids), loadExtras(ids, ctx)]);

  return {
    reports: rows.map((r) =>
      toReportView(r, images.get(r.id) ?? [], ctx, extras.get(r.id) ?? { saved: false, hasSecretSignals: false }),
    ),
    pagination: {
      page: q.page,
      limit: q.limit,
      total,
      pages: Math.max(1, Math.ceil(total / q.limit)),
    },
  };
}

/* ── Detail ─────────────────────────────────────────────────────────────── */

export async function getReport(publicId: string, ctx: ViewContext): Promise<ReportView> {
  const row = await loadRow(publicId);
  assertVisible(row, ctx);

  const isOwner = ctx.viewerId === row.owner_user_id;
  if (!isOwner && !isPrivileged(ctx)) {
    // Bump the counter for genuine audience views only.
    await query(`UPDATE item_reports SET view_count = view_count + 1 WHERE id = $1`, [row.id]);
    row.view_count += 1;
  }
  return viewOne(row, ctx);
}

export async function getHistory(
  publicId: string,
  ctx: ViewContext,
): Promise<{ history: Array<{ id: string; fromStatus: string | null; toStatus: string; reason: string | null; createdAt: string }> }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);
  const rows = await query<{
    id: string;
    from_status: string | null;
    to_status: string;
    reason: string | null;
    created_at: Date;
  }>(
    `SELECT id, from_status, to_status, reason, created_at
       FROM report_status_history WHERE report_id = $1 ORDER BY created_at ASC`,
    [row.id],
  );
  return {
    history: rows.map((h) => ({
      id: h.id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      reason: h.reason,
      createdAt: h.created_at.toISOString(),
    })),
  };
}

/* ── Create / update / delete ───────────────────────────────────────────── */

async function resolveCategory(categorySlug?: string): Promise<{ id: string | null; slug: string | null }> {
  if (!categorySlug) return { id: null, slug: null };
  const row = await queryOne<{ id: string }>(`SELECT id FROM categories WHERE slug = $1`, [categorySlug]);
  if (!row) throw badRequest('That category is not recognised. Pick one from the list.');
  return { id: row.id, slug: categorySlug };
}

async function resolvePlace(placeId?: string): Promise<{ id: string | null; name: string | null; lat: number | null; lng: number | null }> {
  if (!placeId) return { id: null, name: null, lat: null, lng: null };
  const row = await queryOne<{ id: string; name: string; latitude: number | null; longitude: number | null }>(
    `SELECT id, name, latitude, longitude FROM places WHERE id = $1 AND active = TRUE`,
    [placeId],
  );
  if (!row) throw badRequest('That place is not on the list. Choose "Other location" and describe it instead.');
  return { id: row.id, name: row.name, lat: row.latitude, lng: row.longitude };
}

export async function createReport(
  actorId: string,
  actorRole: string,
  input: CreateReportInput,
): Promise<ReportView> {
  const [category, place] = await Promise.all([resolveCategory(input.categorySlug), resolvePlace(input.placeId)]);

  const placeLabel = place.name ?? input.placeLabel;
  const publicId = newPublicId('rep');
  const searchText = buildSearchText({
    title: input.title,
    description: input.description,
    color: input.color,
    brand: input.brand,
    distinctive: input.distinctive,
    placeLabel,
  });

  const created = await withTransaction(async (client) => {
    const res = await client.query<ReportRow>(
      `INSERT INTO item_reports
         (public_id, owner_user_id, type, title, description,
          category_id, category_slug, color, brand, distinctive,
          place_id, place_label, latitude, longitude, location_precision,
          occurred_at, occurred_precision, status, is_public, search_text)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,TRUE,$19)
       RETURNING id`,
      [
        publicId,
        actorId,
        input.type,
        input.title,
        input.description,
        category.id,
        category.slug,
        input.color ?? null,
        input.brand ?? null,
        input.distinctive ?? null,
        place.id,
        placeLabel,
        place.lat,
        place.lng,
        input.locationPrecision,
        input.occurredAt,
        input.occurredPrecision,
        'DRAFT',
        searchText,
      ],
    );
    return res.rows[0]!;
  });

  await writeAudit({
    action: 'report.created',
    actorId,
    actorRole,
    entityType: 'report',
    entityId: created.id,
    metadata: { publicId, type: input.type },
  });

  let row = await loadRow(publicId);

  // Publishing immediately is what the wizard's "publish now" toggle means.
  if (input.publish) {
    await applyTransition({
      reportId: row.id,
      to: 'ACTIVE',
      actorId,
      actorRole,
      reason: 'Published at creation.',
    });
    await query(
      `UPDATE item_reports SET expired_at = COALESCE(expired_at, now() + make_interval(days => $2::int)) WHERE id = $1`,
      [row.id, env.REPORT_EXPIRY_DAYS],
    );
    row = await loadRow(publicId);
    await triggerMatching(row.id, actorId);
  }

  return viewOne(row, { viewerId: actorId, role: actorRole });
}

/* ── Guest reporting — file a report without an account (CHG-012) ───────── */

export interface CreateGuestResult {
  report: ReportView;
  /** Displayed exactly once; only its HMAC is ever stored. */
  recoveryCode: string;
}

/**
 * Create a report with no account behind it.
 *
 * The report is owned by a hidden shadow user so every existing ownership,
 * claim, matching and audit path keeps working unchanged. The shadow user can
 * never log in (random unusable password, non-routable `.invalid` email) and
 * is publicly displayed as "Anonymous finder". The report goes live
 * immediately — moderators can still hide it through the normal tools.
 */
export async function createGuestReport(input: CreateGuestReportInput): Promise<CreateGuestResult> {
  const [category, place] = await Promise.all([resolveCategory(input.categorySlug), resolvePlace(input.placeId)]);
  const placeLabel = place.name ?? input.placeLabel;
  const publicId = newPublicId('rep');
  const occurredAt = input.occurredAt ?? new Date().toISOString();
  const searchText = buildSearchText({
    title: input.title,
    description: input.description,
    color: input.color,
    brand: input.brand,
    distinctive: input.distinctive,
    placeLabel,
  });

  // 72 bits of entropy, shown once. The DB stores only an HMAC of it.
  const recoveryCode = `trc_${randomBytes(9).toString('base64url')}`;
  const shadowEmail = `guest-${randomUUID()}@traceback.invalid`;
  const shadowHash = await hashPassword(randomToken(24));

  const created = await withTransaction(async (client) => {
    const user = await client.query<{ id: string }>(
      `INSERT INTO users (email, email_normalized, password_hash, display_name, role, status, is_guest)
       VALUES ($1, $2, $3, 'Anonymous finder', 'user', 'active', TRUE)
       RETURNING id`,
      [shadowEmail, shadowEmail.toLowerCase(), shadowHash],
    );
    const report = await client.query<{ id: string }>(
      `INSERT INTO item_reports
         (public_id, owner_user_id, type, title, description,
          category_id, category_slug, color, brand, distinctive,
          place_id, place_label, latitude, longitude, location_precision,
          occurred_at, occurred_precision, status, is_public, search_text)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'DRAFT',TRUE,$18)
       RETURNING id`,
      [
        publicId,
        user.rows[0]!.id,
        input.type,
        input.title,
        input.description,
        category.id,
        category.slug,
        input.color ?? null,
        input.brand ?? null,
        input.distinctive ?? null,
        place.id,
        placeLabel,
        place.lat,
        place.lng,
        input.locationPrecision,
        occurredAt,
        input.occurredPrecision,
        searchText,
      ],
    );
    await client.query(
      `INSERT INTO guest_reporters (report_id, user_id, contact_email, recovery_code_hash)
       VALUES ($1, $2, $3, $4)`,
      [report.rows[0]!.id, user.rows[0]!.id, input.contactEmail ?? null, hashToken(recoveryCode)],
    );
    return { reportId: report.rows[0]!.id, userId: user.rows[0]!.id };
  });

  await writeAudit({
    action: 'report.created',
    actorId: created.userId,
    actorRole: 'user',
    entityType: 'report',
    entityId: created.reportId,
    metadata: { publicId, type: input.type, guest: true },
  });

  let row = await loadRow(publicId);
  await applyTransition({
    reportId: row.id,
    to: 'ACTIVE',
    actorId: created.userId,
    actorRole: 'user',
    reason: 'Published at creation (guest report).',
  });
  await query(
    `UPDATE item_reports SET expired_at = COALESCE(expired_at, now() + make_interval(days => $2::int)) WHERE id = $1`,
    [row.id, env.REPORT_EXPIRY_DAYS],
  );
  row = await loadRow(publicId);
  await triggerMatching(row.id, created.userId);

  if (input.contactEmail) {
    // Best-effort backup: the code is on screen right now, this email exists
    // so a closed tab does not strand the reporter.
    try {
      await sendMail({
        to: input.contactEmail,
        subject: 'Your TraceBack recovery code',
        text:
          `You reported "${input.title}" on TraceBack.\n\n` +
          `Recovery code: ${recoveryCode}\n\n` +
          `Enter it at ${env.CLIENT_URL}/track any time to see claims and manage this report. ` +
          `Without the code nobody — not even TraceBack — can link this report to you.\n\n` +
          `Report: ${env.CLIENT_URL}/reports/${publicId}`,
      });
    } catch (err) {
      logger.error('guest recovery email failed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { report: await viewOne(row, { viewerId: created.userId, role: 'user' }), recoveryCode };
}

async function findGuestByCode(
  code: string,
): Promise<{ report_id: string; user_id: string; public_id: string } | null> {
  return queryOne(
    `SELECT gr.report_id, gr.user_id, r.public_id
       FROM guest_reporters gr
       JOIN item_reports r ON r.id = gr.report_id
      WHERE gr.recovery_code_hash = $1`,
    [hashToken(code)],
  );
}

/** Status check for a report filed without an account — no login, only the code. */
export async function recoverGuestReport(code: string): Promise<{ report: ReportView }> {
  const guest = await findGuestByCode(code);
  if (!guest) throw unauthorized('That recovery code does not match any report.');
  const row = await loadRow(guest.public_id);
  return { report: await viewOne(row, { viewerId: guest.user_id, role: 'user' }) };
}

export interface GuestSessionIdentity {
  user: { id: string; email: string; displayName: string };
  report: { id: string; publicId: string };
}

/**
 * Exchange a recovery code for the identity + report scope the router needs to
 * mint a guest session token. The code itself is never stored or logged.
 */
export async function authenticateGuest(code: string): Promise<{
  session: GuestSessionIdentity;
  report: ReportView;
}> {
  const guest = await findGuestByCode(code);
  const user = guest
    ? await queryOne<{ id: string; email: string; display_name: string }>(
        'SELECT id, email, display_name FROM users WHERE id = $1 AND is_guest = TRUE',
        [guest.user_id],
      )
    : null;
  if (!guest || !user) throw unauthorized('That recovery code does not match any report.');
  const row = await loadRow(guest.public_id);
  return {
    session: {
      user: { id: user.id, email: user.email, displayName: user.display_name },
      report: { id: guest.report_id, publicId: guest.public_id },
    },
    report: await viewOne(row, { viewerId: user.id, role: 'user' }),
  };
}

export async function updateReport(
  publicId: string,
  ctx: ViewContext,
  input: UpdateReportInput,
): Promise<ReportView> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);
  if (row.status === 'RECOVERED') throw conflict('A recovered report can no longer be edited.');

  const category =
    input.categorySlug !== undefined ? await resolveCategory(input.categorySlug) : { id: row.category_id, slug: row.category_slug };
  const place = input.placeId !== undefined ? await resolvePlace(input.placeId) : null;

  const nextTitle = input.title ?? row.title;
  const nextDescription = input.description ?? row.description;
  const nextColor = input.color !== undefined ? input.color : row.color;
  const nextBrand = input.brand !== undefined ? input.brand : row.brand;
  const nextDistinctive = input.distinctive !== undefined ? input.distinctive : row.distinctive;
  const nextPlaceLabel = place ? (place.name ?? input.placeLabel ?? row.place_label) : input.placeLabel ?? row.place_label;

  const searchText = buildSearchText({
    title: nextTitle,
    description: nextDescription,
    color: nextColor,
    brand: nextBrand,
    distinctive: nextDistinctive,
    placeLabel: nextPlaceLabel,
  });

  await query(
    `UPDATE item_reports
        SET title = $2, description = $3, category_id = $4, category_slug = $5,
            color = $6, brand = $7, distinctive = $8,
            place_id = CASE WHEN $9 THEN $10 ELSE place_id END,
            place_label = $11,
            latitude = CASE WHEN $9 THEN $12 ELSE latitude END,
            longitude = CASE WHEN $9 THEN $13 ELSE longitude END,
            location_precision = COALESCE($14, location_precision),
            occurred_at = COALESCE($15::timestamptz, occurred_at),
            occurred_precision = COALESCE($16, occurred_precision),
            search_text = $17,
            updated_at = now()
      WHERE id = $1`,
    [
      row.id,
      nextTitle,
      nextDescription,
      category.id,
      category.slug,
      nextColor,
      nextBrand,
      nextDistinctive,
      place !== null,
      place?.id ?? null,
      nextPlaceLabel,
      place?.lat ?? null,
      place?.lng ?? null,
      input.locationPrecision ?? null,
      input.occurredAt ?? null,
      input.occurredPrecision ?? null,
      searchText,
    ],
  );

  await writeAudit({
    action: 'report.updated',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId, fields: Object.keys(input) },
  });

  return viewOne(await loadRow(publicId), ctx);
}

export async function deleteReport(publicId: string, ctx: ViewContext): Promise<{ deleted: boolean }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  const claimRow = await queryOne<{ n: string }>(`SELECT count(*)::text AS n FROM claims WHERE report_id = $1`, [row.id]);
  if (Number(claimRow?.n ?? 0) > 0) {
    throw conflict(
      'This report has claim history, so it cannot be deleted. Archive it instead — that hides it while preserving the record.',
    );
  }

  const images = await query<{ storage_key: string }>(`SELECT storage_key FROM report_images WHERE report_id = $1`, [row.id]);
  await query(`DELETE FROM item_reports WHERE id = $1`, [row.id]);
  for (const img of images) await removeStoredFile(img.storage_key);

  await writeAudit({
    action: 'report.deleted',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId },
  });

  return { deleted: true };
}

/* ── Publish / status ───────────────────────────────────────────────────── */

export async function publishReport(
  publicId: string,
  ctx: ViewContext,
): Promise<{ report: ReportView; duplicates: DuplicateCandidate[] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  if (row.status === 'DRAFT') {
    await applyTransition({
      reportId: row.id,
      to: 'ACTIVE',
      actorId: ctx.viewerId ?? row.owner_user_id,
      actorRole: ctx.role,
      reason: 'Published by the owner.',
    });
  } else if (row.status !== 'ACTIVE') {
    throw badRequest(`Only a draft can be published — this report is currently "${row.status}".`);
  }

  await query(
    `UPDATE item_reports SET expired_at = COALESCE(expired_at, now() + make_interval(days => $2::int)), is_public = TRUE WHERE id = $1`,
    [row.id, env.REPORT_EXPIRY_DAYS],
  );

  await writeAudit({
    action: 'report.published',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId },
  });

  const updated = await loadRow(publicId);
  await triggerMatching(updated.id, ctx.viewerId ?? updated.owner_user_id);
  const duplicates = await findDuplicates(updated.id, updated.type, updated.title, updated.description);

  return { report: await viewOne(updated, ctx), duplicates };
}

export async function changeStatus(
  publicId: string,
  ctx: ViewContext,
  input: StatusChangeInput,
): Promise<{ report: ReportView; history: unknown[] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  const result = await applyTransition({
    reportId: row.id,
    to: input.status,
    actorId: ctx.viewerId ?? row.owner_user_id,
    actorRole: ctx.role,
    reason: input.reason ?? null,
  });

  await query(
    `UPDATE item_reports
        SET expired_at = CASE WHEN $2 = 'EXPIRED' THEN COALESCE(expired_at, now()) ELSE expired_at END
      WHERE id = $1`,
    [row.id, input.status],
  );

  await writeAudit({
    action: 'report.status_changed',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId, from: result.from, to: result.to },
  });

  const history = await getHistory(publicId, ctx);
  return { report: await viewOne(await loadRow(publicId), ctx), history: history.history };
}

/* ── Saving ─────────────────────────────────────────────────────────────── */

export async function setSaved(
  publicId: string,
  ctx: ViewContext,
  saved: boolean,
): Promise<{ saved: boolean }> {
  if (!ctx.viewerId) throw unauthorized('Sign in to save reports.');
  const row = await loadRow(publicId);
  assertVisible(row, ctx);

  if (saved) {
    await query(
      `INSERT INTO saved_reports (user_id, report_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [ctx.viewerId, row.id],
    );
  } else {
    await query(`DELETE FROM saved_reports WHERE user_id = $1 AND report_id = $2`, [ctx.viewerId, row.id]);
  }
  return { saved };
}

/* ── Secret signals ─────────────────────────────────────────────────────── */

export interface SignalMeta {
  id: string;
  position: number;
  question: string;
  kind: string;
  hint: string | null;
  isRequired: boolean;
  createdAt: string;
}

export async function listSignals(publicId: string, ctx: ViewContext): Promise<{ signals: SignalMeta[] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);
  const rows = await query<{
    id: string;
    position: number;
    question: string;
    kind: string;
    hint: string | null;
    is_required: boolean;
    created_at: Date;
  }>(
    `SELECT id, position, question, kind, hint, is_required, created_at
       FROM secret_signals WHERE report_id = $1 ORDER BY position ASC`,
    [row.id],
  );
  // Metadata only — `answer_hash`/`answer_salt` are deliberately not selected.
  return {
    signals: rows.map((s) => ({
      id: s.id,
      position: s.position,
      question: s.question,
      kind: s.kind,
      hint: s.hint,
      isRequired: s.is_required,
      createdAt: s.created_at.toISOString(),
    })),
  };
}

export async function replaceSignals(
  publicId: string,
  ctx: ViewContext,
  input: CreateSignalsInput,
): Promise<{ signals: SignalMeta[] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  await withTransaction(async (client) => {
    await client.query(`DELETE FROM secret_signals WHERE report_id = $1`, [row.id]);
    for (let i = 0; i < input.signals.length; i += 1) {
      const s = input.signals[i]!;
      const { hash, salt } = hashAnswer(s.answer);
      await client.query(
        `INSERT INTO secret_signals (report_id, position, question, kind, answer_hash, answer_salt, hint, is_required)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [row.id, i + 1, s.question, s.kind, hash, salt, s.hint ?? null, s.isRequired],
      );
    }
  });

  await writeAudit({
    action: 'signals.created',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId, count: input.signals.length },
  });

  return listSignals(publicId, ctx);
}

export async function deleteSignal(
  publicId: string,
  signalId: string,
  ctx: ViewContext,
): Promise<{ signals: SignalMeta[] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  const res = await query(`DELETE FROM secret_signals WHERE id = $1 AND report_id = $2`, [signalId, row.id]);
  if (res.length === 0) throw notFound('That ownership question no longer exists.');

  await writeAudit({
    action: 'signals.deleted',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId },
  });

  return listSignals(publicId, ctx);
}

/* ── Images ─────────────────────────────────────────────────────────────── */

export async function addImage(
  publicId: string,
  ctx: ViewContext,
  buffer: Buffer,
): Promise<{ images: ReportView['images'] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  const existing = await queryOne<{ n: string }>(
    `SELECT count(*)::text AS n FROM report_images WHERE report_id = $1`,
    [row.id],
  );
  if (Number(existing?.n ?? 0) >= MAX_IMAGES_PER_REPORT) {
    throw conflict(`A report can carry at most ${MAX_IMAGES_PER_REPORT} photos. Remove one first.`);
  }

  const processed = await processImage(buffer, row.public_id);

  const isFirst =
    Number(
      (
        await queryOne<{ n: string }>(`SELECT count(*)::text AS n FROM report_images WHERE report_id = $1`, [row.id])
      )?.n ?? 0,
    ) === 0;

  const image = await queryOne<{ id: string }>(
    `INSERT INTO report_images
       (report_id, storage_key, public_url, mime, bytes, width, height,
        is_primary, ahash, dhash, dominant_color, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING id`,
    [
      row.id,
      processed.storageKey,
      processed.publicUrl,
      processed.mime,
      processed.bytes,
      processed.width,
      processed.height,
      isFirst, // partial unique index allows exactly one primary per report
      processed.ahash,
      processed.dhash,
      processed.dominantColor,
      ctx.viewerId,
    ],
  );

  await writeAudit({
    action: 'report.image_added',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId, imageId: image?.id ?? null },
  });

  const images = await loadImages([row.id]);
  return {
    images: (images.get(row.id) ?? []).map((img) => ({
      id: img.id,
      publicUrl: img.public_url,
      isPrimary: img.is_primary,
      dominantColor: img.dominant_color,
    })),
  };
}

export async function removeImage(
  publicId: string,
  imageId: string,
  ctx: ViewContext,
): Promise<{ images: ReportView['images'] }> {
  const row = await loadRow(publicId);
  await assertCanEdit(row, ctx);

  const image = await queryOne<{ id: string; storage_key: string; is_primary: boolean }>(
    `SELECT id, storage_key, is_primary FROM report_images WHERE id = $1 AND report_id = $2`,
    [imageId, row.id],
  );
  if (!image) throw notFound('That photo no longer exists.');

  await withTransaction(async (client) => {
    await client.query(`DELETE FROM report_images WHERE id = $1`, [image.id]);
    if (image.is_primary) {
      // Promote the oldest remaining photo so the report never has none.
      await client.query(
        `UPDATE report_images SET is_primary = TRUE
          WHERE id = (SELECT id FROM report_images WHERE report_id = $1 ORDER BY created_at ASC LIMIT 1)`,
        [row.id],
      );
    }
  });

  await removeStoredFile(image.storage_key);

  await writeAudit({
    action: 'report.image_removed',
    actorId: ctx.viewerId,
    actorRole: ctx.role,
    entityType: 'report',
    entityId: row.id,
    metadata: { publicId, imageId },
  });

  const images = await loadImages([row.id]);
  return {
    images: (images.get(row.id) ?? []).map((img) => ({
      id: img.id,
      publicUrl: img.public_url,
      isPrimary: img.is_primary,
      dominantColor: img.dominant_color,
    })),
  };
}

/* ── Matching hook ──────────────────────────────────────────────────────── */

/**
 * Recompute matches for a freshly published report. Imported dynamically so
 * the matching module can depend on reports types without a cycle, and so a
 * matcher failure never fails the publish itself.
 */
async function triggerMatching(reportId: string, actorId: string): Promise<void> {
  try {
    const matcher = await import('../matching/matcher.js');
    if (typeof matcher.recomputeMatchesForReport === 'function') {
      await matcher.recomputeMatchesForReport(reportId, actorId);
    }
  } catch {
    /* matching runs opportunistically; /matches/recompute/:publicId retries */
  }
}
