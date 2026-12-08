import { Router } from 'express';
import { asyncHandler, ok } from '../../http/http.js';
import { query } from '../../db/pool.js';

/**
 * Read-only taxonomy endpoints (docs/CONTRACT.md §2.2).
 *
 * Rows are written once by `db/taxonomySeed.ts` during `npm run seed`; this
 * router never mutates them, so it needs no rate limit beyond the global one
 * and no authorization beyond "anyone may browse the filter lists".
 */
export const taxonomyRouter: Router = Router();

interface CategoryRow {
  id: string;
  slug: string;
  label: string;
  icon: string;
  sort_order: number;
}

taxonomyRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const rows = await query<CategoryRow>(
      `SELECT id, slug, label, icon, sort_order
         FROM categories
        WHERE active = TRUE
        ORDER BY sort_order ASC, label ASC`,
    );
    ok(res, {
      categories: rows.map((c) => ({
        id: c.id,
        slug: c.slug,
        label: c.label,
        icon: c.icon,
        sortOrder: c.sort_order,
      })),
    });
  }),
);

interface PlaceRow {
  id: string;
  slug: string;
  name: string;
  kind: string;
  latitude: number | null;
  longitude: number | null;
}

taxonomyRouter.get(
  '/places',
  asyncHandler(async (_req, res) => {
    const rows = await query<PlaceRow>(
      `SELECT id, slug, name, kind, latitude, longitude
         FROM places
        WHERE active = TRUE
        ORDER BY kind ASC, name ASC`,
    );
    ok(res, {
      places: rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        kind: p.kind,
        latitude: p.latitude,
        longitude: p.longitude,
      })),
    });
  }),
);
