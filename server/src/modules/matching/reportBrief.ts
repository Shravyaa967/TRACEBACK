/**
 * Minimal report projection used inside match/claim responses.
 *
 * NOTE: deliberately independent of modules/reports/reports.serializer.ts
 * (owned by Agent A) so the matching module never couples to another
 * agent's file mid-build.
 */
import { query } from '../../db/pool.js';

export interface ReportBrief {
  publicId: string;
  title: string;
  type: 'lost' | 'found';
  placeLabel: string;
  occurredAt: string;
  primaryImage: string | null;
}

/** Row shape produced by `REPORT_BRIEF_SELECT` + primary image url. */
export interface ReportBriefRow {
  report_id: string;
  public_id: string;
  title: string;
  type: 'lost' | 'found';
  place_label: string;
  occurred_at: Date | string;
  primary_image?: string | null;
}

const BRIEF_SELECT = `
  SELECT r.id AS report_id,
         r.public_id,
         r.title,
         r.type,
         r.place_label,
         r.occurred_at,
         (SELECT i.public_url FROM report_images i
           WHERE i.report_id = r.id
           ORDER BY i.is_primary DESC, i.created_at ASC
           LIMIT 1) AS primary_image
    FROM item_reports r`;

/** Shared FROM/JOIN clause for match queries (one source of truth). */
export const REPORT_BRIEF_SELECT = BRIEF_SELECT;

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

/** Map one row to a ReportBrief. Safe to call with rows lacking an image. */
export function reportBrief(row: ReportBriefRow): ReportBrief {
  return {
    publicId: row.public_id,
    title: row.title,
    type: row.type,
    placeLabel: row.place_label,
    occurredAt: toIso(row.occurred_at),
    primaryImage: row.primary_image ?? null,
  };
}

/** Load briefs for several report ids in one query (missing ids are absent). */
export async function loadReportBriefs(reportIds: readonly string[]): Promise<Map<string, ReportBrief>> {
  const ids = [...new Set(reportIds)].filter((id) => id.length > 0);
  const out = new Map<string, ReportBrief>();
  if (ids.length === 0) return out;
  const rows = await query<ReportBriefRow>(`${BRIEF_SELECT} WHERE r.id = ANY($1::uuid[])`, [ids]);
  for (const row of rows) out.set(row.report_id, reportBrief(row));
  return out;
}

/** Load a single report brief by public_id, or null. */
export async function loadReportBriefByPublicId(publicId: string): Promise<ReportBrief | null> {
  const rows = await query<ReportBriefRow>(`${BRIEF_SELECT} WHERE r.public_id = $1`, [publicId]);
  const row = rows[0];
  return row ? reportBrief(row) : null;
}
