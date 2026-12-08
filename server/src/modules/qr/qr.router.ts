import { Router } from 'express';
import { requireAuth } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import { writeLimiter } from '../../http/guards.js';
import { badRequest } from '../../lib/errors.js';
import { createTagSchema } from './qr.schemas.js';
import * as qr from './qr.service.js';

export const qrRouter: Router = Router();

const TAG_ID_RE = /^tk_[0-9A-Za-z]{16}$/;

function parseTagId(raw: string | string[] | undefined): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!TAG_ID_RE.test(value)) throw badRequest('That tag id is not valid.');
  return value;
}

qrRouter.post(
  '/qr/tags',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createTagSchema, req.body);
    const result = await qr.createTag(req.user!.id, input);
    created(res, result);
  }),
);

qrRouter.get(
  '/qr/tags',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, { tags: await qr.listTags(req.user!.id) });
  }),
);

qrRouter.post(
  '/qr/tags/:publicId/revoke',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const tag = await qr.revokeTag(parseTagId(req.params.publicId), req.user!.id);
    ok(res, { tag });
  }),
);

/** Public: this is the endpoint a finder's phone opens after scanning. */
qrRouter.get(
  '/qr/:publicId',
  asyncHandler(async (req, res) => {
    const tag = await qr.getPublicTag(parseTagId(req.params.publicId));
    ok(res, { tag });
  }),
);

qrRouter.post(
  '/qr/:publicId/scan',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const result = await qr.recordScan(parseTagId(req.params.publicId), req.user!.id);
    ok(res, result);
  }),
);
