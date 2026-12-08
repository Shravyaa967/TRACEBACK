import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../http/auth.js';
import { asyncHandler, ok, parse } from '../../http/http.js';
import { writeLimiter } from '../../http/guards.js';
import { buildPagination, clampLimit, clampPage, offset } from '../../lib/pagination.js';
import { forbidden, notFound } from '../../lib/errors.js';
import { query, queryOne } from '../../db/pool.js';
import { writeAudit } from '../../lib/audit.js';
import {
  MATCH_SELECT,
  loadMatchViews,
  matchViewFromRow,
  recomputeMatchesForReport,
  type MatchRow,
} from './matcher.js';

export const matchingRouter: Router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Express 5 params can arrive as string|string[]; normalise to a string. */
const pathParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

const listQuerySchema = z.object({
  status: z.enum(['SUGGESTED', 'ACCEPTED', 'DISMISSED', 'CONFIRMED', 'MISMATCH']).optional(),
  minScore: z.coerce.number().min(0).max(100).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

const feedbackSchema = z.object({
  verdict: z.enum(['DISMISSED', 'CONFIRMED', 'MISMATCH']),
  note: z.string().max(500).optional(),
});

interface MatchOwnerRow {
  id: string;
  lost_owner_id: string;
  found_owner_id: string;
  lost_public_id: string;
  found_public_id: string;
}

async function loadMatchRow(id: string): Promise<MatchOwnerRow> {
  if (!UUID_RE.test(id)) throw notFound('Match not found.');
  const row = await queryOne<MatchOwnerRow>(
    `SELECT m.id, lr.owner_user_id AS lost_owner_id, fr.owner_user_id AS found_owner_id,
            lr.public_id AS lost_public_id, fr.public_id AS found_public_id
       FROM matches m
       JOIN item_reports lr ON lr.id = m.lost_report_id
       JOIN item_reports fr ON fr.id = m.found_report_id
      WHERE m.id = $1`,
    [id],
  );
  if (!row) throw notFound('Match not found.');
  return row;
}

function assertParty(row: MatchOwnerRow, userId: string): void {
  if (row.lost_owner_id !== userId && row.found_owner_id !== userId) {
    throw forbidden('Only the two reports involved in a match may see it.');
  }
}

/* ── GET /matches — my matches ──────────────────────────────────────────── */

matchingRouter.get(
  '/matches',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = parse(listQuerySchema, req.query);
    const page = clampPage(q.page);
    const limit = clampLimit(q.limit);

    const conditions: string[] = [
      '(lr.owner_user_id = $1 OR fr.owner_user_id = $1)',
    ];
    const params: unknown[] = [req.user!.id];
    if (q.status) {
      params.push(q.status);
      conditions.push(`m.status = $${params.length}`);
    }
    if (q.minScore !== undefined) {
      params.push(q.minScore);
      conditions.push(`m.score >= $${params.length}`);
    }
    const where = conditions.join(' AND ');

    const countRows = await query<{ n: string }>(
      `SELECT count(*)::text AS n
         FROM matches m
         JOIN item_reports lr ON lr.id = m.lost_report_id
         JOIN item_reports fr ON fr.id = m.found_report_id
        WHERE ${where}`,
      params,
    );
    const total = Number(countRows[0]?.n ?? 0);

    params.push(limit, offset(page, limit));
    const rows = await query<MatchRow>(
      `${MATCH_SELECT} WHERE ${where} ORDER BY m.score DESC, m.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );

    ok(res, {
      matches: rows.map(matchViewFromRow),
      pagination: buildPagination(page, limit, total),
    });
  }),
);

/* ── POST /matches/recompute/:publicId ──────────────────────────────────── */

matchingRouter.post(
  '/matches/recompute/:publicId',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const report = await queryOne<{ id: string; owner_user_id: string }>(
      'SELECT id, owner_user_id FROM item_reports WHERE public_id = $1',
      [pathParam(req.params.publicId)],
    );
    if (!report) throw notFound('Report not found.');

    const isStaff = req.user!.role === 'admin' || req.user!.role === 'moderator';
    if (!isStaff && report.owner_user_id !== req.user!.id) {
      throw forbidden('You can only recompute matches for your own reports.');
    }

    const result = await recomputeMatchesForReport(report.id, req.user!.id);
    ok(res, { created: result.created, matches: result.matches });
  }),
);

/* ── GET /matches/:id — party only ──────────────────────────────────────── */

matchingRouter.get(
  '/matches/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const row = await loadMatchRow(pathParam(req.params.id));
    assertParty(row, req.user!.id);
    const views = await loadMatchViews([row.id]);
    const view = views[0];
    if (!view) throw notFound('Match not found.');
    ok(res, { match: view, explanation: view.explanation });
  }),
);

/* ── POST /matches/:id/feedback — party only ────────────────────────────── */

matchingRouter.post(
  '/matches/:id/feedback',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(feedbackSchema, req.body);
    const row = await loadMatchRow(pathParam(req.params.id));
    assertParty(row, req.user!.id);

    await query(
      `INSERT INTO match_feedback (match_id, user_id, verdict, note)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (match_id, user_id)
         DO UPDATE SET verdict = EXCLUDED.verdict, note = EXCLUDED.note`,
      [row.id, req.user!.id, body.verdict, body.note ?? null],
    );
    await query('UPDATE matches SET status = $2 WHERE id = $1', [row.id, body.verdict]);

    // A party telling us the suggestion is wrong is valuable signal: raise a
    // suspicion flag against the caller's own report for human review.
    if (body.verdict === 'MISMATCH') {
      const ownPublicId = row.lost_owner_id === req.user!.id ? row.lost_public_id : row.found_public_id;
      await query(
        `INSERT INTO suspicion_flags (target_type, target_id, detector, reason, details)
         VALUES ('report', $1, 'user_mismatch_report', $2, $3::jsonb)`,
        [
          ownPublicId,
          'A user marked a suggested match as a mismatch.',
          JSON.stringify({ matchId: row.id, verdict: body.verdict, note: body.note ?? null }),
        ],
      );
    }

    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'match.feedback',
      entityType: 'match',
      entityId: row.id,
      metadata: { verdict: body.verdict, hasNote: Boolean(body.note) },
      ip: req.ip,
    });

    const views = await loadMatchViews([row.id]);
    const view = views[0];
    if (!view) throw notFound('Match not found.');
    ok(res, { match: view });
  }),
);
