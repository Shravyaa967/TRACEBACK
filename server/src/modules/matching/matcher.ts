/**
 * Match persistence + orchestration.
 *
 * `recomputeMatchesForReport` scores every eligible opposite-type report
 * against one report, keeps the top `MATCH_TOP_K` at or above
 * `MATCH_THRESHOLD`, upserts them into `matches`, drops rows that fell below
 * the threshold (unless a human already gave feedback on them) and notifies
 * the counterpart owner about brand-new matches.
 */
import { env } from '../../config/env.js';
import { query, queryOne } from '../../db/pool.js';
import { writeAudit } from '../../lib/audit.js';
import { notFound } from '../../lib/errors.js';
import { notify } from '../notifications/notify.js';
import { ENGINE_VERSION, scorePair, type Explanation, type ReportSignals } from './engine.js';
import { createEmbeddingProvider, embeddingText, type EmbeddingProvider } from './embeddings.js';

/**
 * One embedder per process. The default implementation is pure and
 * stateless, so sharing it is safe; a future networked backend would still
 * be correct here, just with its own connection pooling.
 */
let embedder: EmbeddingProvider | null = null;

function getEmbedder(): EmbeddingProvider {
  if (!embedder) embedder = createEmbeddingProvider(env.EMBEDDING_PROVIDER);
  return embedder;
}

/* ── Types ──────────────────────────────────────────────────────────────── */

export interface MatchSide {
  publicId: string;
  title: string;
  type: 'lost' | 'found';
  placeLabel: string;
  occurredAt: string;
  primaryImage: string | null;
}

export interface MatchView {
  id: string;
  score: number;
  status: string;
  lost: MatchSide;
  found: MatchSide;
  explanation: Explanation[];
  engineVersion: string;
  createdAt: string;
}

export interface RecomputeResult {
  created: number;
  updated: number;
  removed: number;
  evaluated: number;
  kept: number;
  matches: MatchView[];
}

/* ── SQL fragments (single source of truth) ─────────────────────────────── */

export const MATCH_SELECT = `
  SELECT m.id,
         m.score::float AS score,
         m.status,
         m.explanation,
         m.engine_version,
         m.created_at,
         lr.id            AS lost_id,
         lr.public_id     AS lost_public_id,
         lr.title         AS lost_title,
         lr.type          AS lost_type,
         lr.place_label   AS lost_place_label,
         lr.occurred_at   AS lost_occurred_at,
         lr.owner_user_id AS lost_owner_id,
         limg.public_url  AS lost_primary_image,
         fr.id            AS found_id,
         fr.public_id     AS found_public_id,
         fr.title         AS found_title,
         fr.type          AS found_type,
         fr.place_label   AS found_place_label,
         fr.occurred_at   AS found_occurred_at,
         fr.owner_user_id AS found_owner_id,
         fimg.public_url  AS found_primary_image
    FROM matches m
    JOIN item_reports lr ON lr.id = m.lost_report_id
    JOIN item_reports fr ON fr.id = m.found_report_id
    LEFT JOIN report_images limg ON limg.report_id = lr.id AND limg.is_primary
    LEFT JOIN report_images fimg ON fimg.report_id = fr.id AND fimg.is_primary`;

export interface MatchRow {
  id: string;
  score: number | string;
  status: string;
  explanation: Explanation[] | string | null;
  engine_version: string;
  created_at: Date | string;
  lost_public_id: string;
  lost_title: string;
  lost_type: 'lost' | 'found';
  lost_place_label: string;
  lost_occurred_at: Date | string;
  found_public_id: string;
  found_title: string;
  found_type: 'lost' | 'found';
  found_place_label: string;
  found_occurred_at: Date | string;
  found_primary_image?: string | null;
  lost_primary_image?: string | null;
}

const iso = (v: Date | string): string => (v instanceof Date ? v.toISOString() : new Date(v).toISOString());

function parseExplanation(value: Explanation[] | string | null): Explanation[] {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed: unknown = JSON.parse(value);
      return Array.isArray(parsed) ? (parsed as Explanation[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

/** Map a `MATCH_SELECT` row to the public MatchView shape. */
export function matchViewFromRow(row: MatchRow): MatchView {
  return {
    id: row.id,
    score: Number(row.score),
    status: row.status,
    lost: {
      publicId: row.lost_public_id,
      title: row.lost_title,
      type: row.lost_type,
      placeLabel: row.lost_place_label,
      occurredAt: iso(row.lost_occurred_at),
      primaryImage: row.lost_primary_image ?? null,
    },
    found: {
      publicId: row.found_public_id,
      title: row.found_title,
      type: row.found_type,
      placeLabel: row.found_place_label,
      occurredAt: iso(row.found_occurred_at),
      primaryImage: row.found_primary_image ?? null,
    },
    explanation: parseExplanation(row.explanation),
    engineVersion: row.engine_version,
    createdAt: iso(row.created_at),
  };
}

/** Load MatchViews for a set of match ids. */
export async function loadMatchViews(ids: readonly string[]): Promise<MatchView[]> {
  const unique = [...new Set(ids)].filter((id) => id.length > 0);
  if (unique.length === 0) return [];
  const rows = await query<MatchRow>(`${MATCH_SELECT} WHERE m.id = ANY($1::uuid[])`, [unique]);
  return rows.map(matchViewFromRow);
}

/* ── Pure helpers (unit-tested) ─────────────────────────────────────────── */

export interface ScoredCandidate {
  reportId: string;
  score: number;
}

/**
 * Keep only candidates at or above the threshold, best first, capped at K.
 * Ties break by reportId so the result is fully deterministic.
 */
export function selectTopK(
  candidates: readonly ScoredCandidate[],
  threshold: number,
  k: number,
): ScoredCandidate[] {
  return candidates
    .filter((c) => Number.isFinite(c.score) && c.score >= threshold)
    .slice()
    .sort((a, b) => (b.score - a.score) || a.reportId.localeCompare(b.reportId))
    .slice(0, Math.max(0, k));
}

/**
 * A pair is excluded when both reports already carry an APPROVED claim by
 * different claimants — those two items are spoken for and must never be
 * suggested to each other.
 */
export function isExcludedPair(
  approvedClaimants: ReadonlyMap<string, string>,
  lostReportId: string,
  foundReportId: string,
): boolean {
  const a = approvedClaimants.get(lostReportId);
  const b = approvedClaimants.get(foundReportId);
  if (!a || !b) return false;
  return a !== b;
}

/** Orient a (source, candidate) pair into the canonical lost/found order. */
export function orientPair(
  source: { id: string; type: 'lost' | 'found' },
  candidate: { id: string; type: 'lost' | 'found' },
): { lostId: string; foundId: string } {
  return source.type === 'lost'
    ? { lostId: source.id, foundId: candidate.id }
    : { lostId: candidate.id, foundId: source.id };
}

/* ── Row loading for scoring ────────────────────────────────────────────── */

interface ReportRow {
  id: string;
  owner_user_id: string;
  type: 'lost' | 'found';
  category_slug: string | null;
  title: string;
  description: string;
  distinctive: string | null;
  color: string | null;
  brand: string | null;
  latitude: number | null;
  longitude: number | null;
  occurred_at: Date | string;
  place_label: string;
}

interface ImageRow {
  report_id: string;
  ahash: string | null;
  dhash: string | null;
}

const REPORT_COLUMNS = `
  id, owner_user_id, type, category_slug, title, description, distinctive,
  color, brand, latitude, longitude, occurred_at, place_label`;

function toSignals(row: ReportRow, images: ImageRow[], embedding?: number[] | null): ReportSignals {
  return {
    categorySlug: row.category_slug,
    title: row.title,
    description: row.description,
    distinctive: row.distinctive,
    color: row.color,
    brand: row.brand,
    placeLabel: row.place_label,
    latitude: row.latitude,
    longitude: row.longitude,
    occurredAt: row.occurred_at,
    images: images.map((img) => ({ ahash: img.ahash, dhash: img.dhash })),
    embedding: embedding ?? null,
  };
}

/** The free-text fields the embedder sees for a report. Mirrors engine joinText. */
function embeddingInput(row: ReportRow): string {
  return embeddingText([row.title, row.description, row.distinctive]);
}

/* ── Recompute ──────────────────────────────────────────────────────────── */

const MATCHABLE_STATUSES = ['ACTIVE', 'MATCH_FOUND', 'CLAIM_PENDING'] as const;

/**
 * Re-score `reportId` against every eligible opposite-type report and sync
 * the `matches` table. Idempotent: running it twice with unchanged data
 * produces the same rows and reports `created: 0`.
 */
export async function recomputeMatchesForReport(
  reportId: string,
  actorId: string,
): Promise<RecomputeResult> {
  const source = await queryOne<ReportRow>(
    `SELECT ${REPORT_COLUMNS} FROM item_reports WHERE id = $1`,
    [reportId],
  );
  if (!source) throw notFound('Report not found.');

  const oppositeType = source.type === 'lost' ? 'found' : 'lost';
  const candidates = await query<ReportRow>(
    `SELECT ${REPORT_COLUMNS}
       FROM item_reports
      WHERE type = $1
        AND status::text = ANY($2::text[])
        AND is_public = TRUE
        AND owner_user_id <> $3
        AND id <> $4`,
    [oppositeType, [...MATCHABLE_STATUSES], source.owner_user_id, reportId],
  );

  const evaluatedIds = [reportId, ...candidates.map((c) => c.id)];

  // Perceptual hashes for every report involved in this run.
  const imageRows = await query<ImageRow>(
    `SELECT report_id, ahash, dhash
       FROM report_images
      WHERE report_id = ANY($1::uuid[])
      ORDER BY is_primary DESC, created_at ASC`,
    [evaluatedIds],
  );
  const imagesByReport = new Map<string, ImageRow[]>();
  for (const img of imageRows) {
    const list = imagesByReport.get(img.report_id) ?? [];
    list.push(img);
    imagesByReport.set(img.report_id, list);
  }

  // Approved claims — used to keep spoken-for reports apart.
  const approvedRows = await query<{ report_id: string; claimant_id: string }>(
    `SELECT report_id, claimant_id FROM claims WHERE status = 'APPROVED' AND report_id = ANY($1::uuid[])`,
    [evaluatedIds],
  );
  const approvedClaimants = new Map(approvedRows.map((r) => [r.report_id, r.claimant_id]));

  // Embed every report in this run once, up front. The default provider is
  // pure and synchronous, so this is a single pass over the candidate set
  // rather than a per-pair cost. A failure here must never block matching:
  // the `semantic` signal simply drops out and the other signals carry on.
  const embeddings = new Map<string, number[]>();
  try {
    const provider = getEmbedder();
    const rows = [source, ...candidates];
    const vectors = await provider.embedBatch(rows.map(embeddingInput));
    rows.forEach((row, index) => {
      const vector = vectors[index];
      if (vector) embeddings.set(row.id, vector);
    });
  } catch {
    // Fall through with an empty map: scoreSemantic drops the signal.
  }
  const embeddingFor = (id: string): number[] | null => embeddings.get(id) ?? null;

  const sourceSignals = toSignals(
    source,
    imagesByReport.get(reportId) ?? [],
    embeddingFor(reportId),
  );

  const scored: ScoredCandidate[] = [];
  for (const candidate of candidates) {
    if (isExcludedPair(approvedClaimants, source.id, candidate.id)) continue;
    const result = scorePair({
      lost:
        source.type === 'lost'
          ? sourceSignals
          : toSignals(candidate, imagesByReport.get(candidate.id) ?? [], embeddingFor(candidate.id)),
      found:
        source.type === 'lost'
          ? toSignals(candidate, imagesByReport.get(candidate.id) ?? [], embeddingFor(candidate.id))
          : sourceSignals,
    });
    scored.push({ reportId: candidate.id, score: result.score });
  }

  const kept = selectTopK(scored, env.MATCH_THRESHOLD, env.MATCH_TOP_K);

  // Score each kept pair once more to persist its explanation.
  interface KeptPair {
    lostId: string;
    foundId: string;
    score: number;
    explanation: Explanation[];
  }
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const pairs: KeptPair[] = [];
  for (const entry of kept) {
    const candidate = byId.get(entry.reportId);
    if (!candidate) continue;
    const orientation = orientPair(source, candidate);
    const lostRow = orientation.lostId === source.id ? source : candidate;
    const foundRow = orientation.foundId === source.id ? source : candidate;
    const result = scorePair({
      lost: toSignals(lostRow, imagesByReport.get(lostRow.id) ?? [], embeddingFor(lostRow.id)),
      found: toSignals(foundRow, imagesByReport.get(foundRow.id) ?? [], embeddingFor(foundRow.id)),
    });
    pairs.push({
      lostId: lostRow.id,
      foundId: foundRow.id,
      score: result.score,
      explanation: result.breakdown,
    });
  }

  // ── Upsert kept pairs ───────────────────────────────────────────────────
  let created = 0;
  let updated = 0;
  const keptMatchIds: string[] = [];
  const newMatchRows: Array<{ id: string; score: number; counterpartOwnerId: string; counterpartTitle: string; sourceTitle: string }> = [];

  for (const pair of pairs) {
    const row = await queryOne<{ id: string; inserted: boolean }>(
      `INSERT INTO matches (lost_report_id, found_report_id, score, explanation, engine_version)
       VALUES ($1, $2, $3, $4::jsonb, $5)
       ON CONFLICT (lost_report_id, found_report_id) DO UPDATE
         SET score = EXCLUDED.score,
             explanation = EXCLUDED.explanation,
             engine_version = EXCLUDED.engine_version
       RETURNING id, (xmax = 0) AS inserted`,
      [pair.lostId, pair.foundId, pair.score, JSON.stringify(pair.explanation), ENGINE_VERSION],
    );
    if (!row) continue;
    keptMatchIds.push(row.id);
    if (row.inserted) {
      created += 1;
      const counterpart = pair.foundId === source.id ? pair.lostId : pair.foundId;
      const counterpartRow = counterpart === source.id ? source : (byId.get(counterpart) ?? source);
      newMatchRows.push({
        id: row.id,
        score: pair.score,
        counterpartOwnerId: counterpartRow.owner_user_id,
        counterpartTitle: counterpartRow.title,
        sourceTitle: source.title,
      });
    } else {
      updated += 1;
    }
  }

  // ── Remove stale rows (below threshold or no longer eligible) ───────────
  const removal = await query<{ id: string }>(
    `DELETE FROM matches m
      WHERE (m.lost_report_id = $1 OR m.found_report_id = $1)
        AND NOT (m.id = ANY($2::uuid[]))
        AND m.status = 'SUGGESTED'
        AND NOT EXISTS (SELECT 1 FROM match_feedback f WHERE f.match_id = m.id)
      RETURNING m.id`,
    [reportId, keptMatchIds],
  );
  const removed = removal.length;

  // ── Notify counterpart owners of brand-new matches ──────────────────────
  for (const match of newMatchRows) {
    if (match.score < env.MATCH_THRESHOLD) continue;
    await notify(
      match.counterpartOwnerId,
      'match_found',
      'A possible match was found',
      `A lost report titled “${match.sourceTitle}” may be the item in your report “${match.counterpartTitle}”.`,
      `/matches/${match.id}`,
      { matchId: match.id, score: match.score },
    );
  }

  await writeAudit({
    actorId,
    action: 'match.generated',
    entityType: 'item_reports',
    entityId: reportId,
    metadata: {
      created,
      updated,
      removed,
      evaluated: scored.length,
      kept: kept.length,
      threshold: env.MATCH_THRESHOLD,
      topK: env.MATCH_TOP_K,
      engineVersion: ENGINE_VERSION,
    },
  });

  const matches = await loadMatchViews(keptMatchIds);
  return { created, updated, removed, evaluated: scored.length, kept: kept.length, matches };
}
