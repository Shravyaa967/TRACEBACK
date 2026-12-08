import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, ok, parse } from '../../http/http.js';
import { query } from '../../db/pool.js';
import { listReportsSchema } from '../reports/reports.schemas.js';
import * as reports from '../reports/reports.service.js';

/**
 * Search, suggest and heatmap (docs/CONTRACT.md §2.4).
 *
 * `/search` is an alias of `GET /reports` with `sort=relevance` as its default,
 * so there is exactly one filtering implementation to keep correct.
 */
export const searchRouter: Router = Router();

const suggestSchema = z.object({
  q: z.string().trim().min(1, 'Type something to search for.').max(200),
  limit: z.coerce.number().int().min(1).max(10).optional().default(6),
});

const heatmapSchema = z.object({
  type: z.enum(['lost', 'found']).optional(),
  days: z.coerce.number().int().min(1).max(365).optional().default(30),
});

searchRouter.get(
  '/search',
  asyncHandler(async (req, res) => {
    const q = parse(listReportsSchema, req.query);
    const result = await reports.listReports(
      { ...q, sort: req.query.sort ? q.sort : 'relevance' },
      { viewerId: req.user?.id ?? null, role: req.user?.role ?? 'visitor' },
    );
    ok(res, result);
  }),
);

/**
 * Type-ahead suggestions drawn from live report titles. Uses `ILIKE` on the
 * denormalised `search_text` column — no external search service, and the
 * index on `search_text` keeps it fast at this scale.
 */
searchRouter.get(
  '/search/suggest',
  asyncHandler(async (req, res) => {
    const input = parse(suggestSchema, req.query);
    const rows = await query<{ title: string; type: string; public_id: string; category_slug: string | null }>(
      `SELECT title, type, public_id, category_slug
         FROM item_reports
        WHERE status IN ('ACTIVE','MATCH_FOUND','CLAIM_PENDING','UNDER_VERIFICATION','CLAIM_APPROVED','HANDOVER_PENDING')
          AND search_text ILIKE '%' || $1 || '%'
        ORDER BY created_at DESC
        LIMIT $2`,
      [input.q, input.limit],
    );
    ok(res, {
      suggestions: rows.map((r) => ({
        title: r.title,
        type: r.type,
        publicId: r.public_id,
        categorySlug: r.category_slug,
      })),
    });
  }),
);

/**
 * Aggregated coordinates for the hotspot plot. Coordinates are always rounded
 * to 3 decimals (~100 m) before they leave the server, and rows with `precision
 * = 'none'` are excluded entirely — the heatmap must not de-anonymise a report
 * whose owner opted out of sharing a location.
 */
searchRouter.get(
  '/search/heatmap',
  asyncHandler(async (req, res) => {
    const input = parse(heatmapSchema, req.query);
    const rows = await query<{ lat: number; lng: number; count: string; kind: string }>(
      `SELECT round(latitude::numeric, 3)::float8  AS lat,
              round(longitude::numeric, 3)::float8 AS lng,
              count(*)::text                       AS count,
              type                                 AS kind
         FROM item_reports
        WHERE latitude IS NOT NULL
          AND longitude IS NOT NULL
          AND location_precision <> 'none'
          AND status NOT IN ('DRAFT','ARCHIVED')
          AND created_at > now() - make_interval(days => $1::int)
          AND ($2::text IS NULL OR type = $2::report_type)
        GROUP BY 1, 2, type
        HAVING count(*) > 0
        ORDER BY count(*) DESC
        LIMIT 500`,
      [input.days, input.type ?? null],
    );
    ok(res, {
      points: rows.map((r) => ({
        lat: r.lat,
        lng: r.lng,
        count: Number(r.count),
        kind: r.kind,
      })),
    });
  }),
);
