import { Router } from 'express';
import multer from 'multer';
import { asyncHandler, created, ok, parse, pathParam } from '../../http/http.js';
import { requireAuth } from '../../http/auth.js';
import { writeLimiter } from '../../http/guards.js';
import { env } from '../../config/env.js';
import { badRequest } from '../../lib/errors.js';
import {
  createReportSchema,
  createSignalsSchema,
  listReportsSchema,
  statusChangeSchema,
  updateReportSchema,
} from './reports.schemas.js';
import { assertImageMime } from './images.js';
import * as reports from './reports.service.js';

/**
 * Reports endpoints (docs/CONTRACT.md §2.3). Ownership and visibility are
 * enforced inside the service — the router only authenticates and validates.
 */
export const reportsRouter: Router = Router();

/** Buffer uploads in memory; `images.ts` writes the processed file itself. */
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_BYTES, files: 1 },
});

function viewerOf(req: { user?: { id: string; role: string } }): { viewerId: string | null; role: string } {
  return { viewerId: req.user?.id ?? null, role: req.user?.role ?? 'visitor' };
}

/* ── List / search ──────────────────────────────────────────────────────── */

reportsRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const q = parse(listReportsSchema, req.query);
    const result = await reports.listReports(q, viewerOf(req));
    ok(res, result);
  }),
);

/* ── Create ─────────────────────────────────────────────────────────────── */

reportsRouter.post(
  '/reports',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createReportSchema, req.body);
    const report = await reports.createReport(req.user!.id, req.user!.role, input);
    created(res, { report });
  }),
);

/* ── Detail ─────────────────────────────────────────────────────────────── */

reportsRouter.get(
  '/reports/:publicId',
  asyncHandler(async (req, res) => {
    const report = await reports.getReport(pathParam(req.params.publicId), viewerOf(req));
    ok(res, { report, images: report.images, isOwner: report.isOwner, saved: report.saved, allowedNext: report.allowedNext ?? [] });
  }),
);

reportsRouter.patch(
  '/reports/:publicId',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(updateReportSchema, req.body);
    const report = await reports.updateReport(pathParam(req.params.publicId), viewerOf(req), input);
    ok(res, { report });
  }),
);

reportsRouter.delete(
  '/reports/:publicId',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await reports.deleteReport(pathParam(req.params.publicId), viewerOf(req)));
  }),
);

/* ── Publish / status ───────────────────────────────────────────────────── */

reportsRouter.post(
  '/reports/:publicId/publish',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await reports.publishReport(pathParam(req.params.publicId), viewerOf(req)));
  }),
);

reportsRouter.post(
  '/reports/:publicId/status',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(statusChangeSchema, req.body);
    ok(res, await reports.changeStatus(pathParam(req.params.publicId), viewerOf(req), input));
  }),
);

/* ── Photos ─────────────────────────────────────────────────────────────── */

reportsRouter.post(
  '/reports/:publicId/images',
  requireAuth,
  writeLimiter,
  (req, res, next) => {
    upload.single('image')(req, res, (err: unknown) => {
      if (err) {
        const message =
          err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
            ? `That photo is larger than ${Math.round(env.MAX_UPLOAD_BYTES / 1024 / 1024)} MB.`
            : 'The photo could not be uploaded.';
        return next(badRequest(message));
      }
      return next();
    });
  },
  asyncHandler(async (req, res) => {
    if (!req.file) throw badRequest('Attach a photo in the "image" field.');
    assertImageMime(req.file.mimetype);
    const result = await reports.addImage(pathParam(req.params.publicId), viewerOf(req), req.file.buffer, req.file.mimetype);
    ok(res, result);
  }),
);

reportsRouter.delete(
  '/reports/:publicId/images/:imageId',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await reports.removeImage(pathParam(req.params.publicId), pathParam(req.params.imageId), viewerOf(req)));
  }),
);

/* ── Secret signals ─────────────────────────────────────────────────────── */

reportsRouter.get(
  '/reports/:publicId/signals',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, await reports.listSignals(pathParam(req.params.publicId), viewerOf(req)));
  }),
);

reportsRouter.post(
  '/reports/:publicId/signals',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createSignalsSchema, req.body);
    ok(res, await reports.replaceSignals(pathParam(req.params.publicId), viewerOf(req), input));
  }),
);

reportsRouter.delete(
  '/reports/:publicId/signals/:signalId',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await reports.deleteSignal(pathParam(req.params.publicId), pathParam(req.params.signalId), viewerOf(req)));
  }),
);

/* ── Saving & history ───────────────────────────────────────────────────── */

reportsRouter.post(
  '/reports/:publicId/save',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await reports.setSaved(pathParam(req.params.publicId), viewerOf(req), true));
  }),
);

reportsRouter.delete(
  '/reports/:publicId/save',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    ok(res, await reports.setSaved(pathParam(req.params.publicId), viewerOf(req), false));
  }),
);

reportsRouter.get(
  '/reports/:publicId/history',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, await reports.getHistory(pathParam(req.params.publicId), viewerOf(req)));
  }),
);
