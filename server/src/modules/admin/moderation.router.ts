import { Router } from 'express';
import { requireAuth } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import { writeLimiter } from '../../http/guards.js';
import { abuseSchema } from './admin.schemas.js';
import * as moderation from './moderation.service.js';

export const moderationRouter: Router = Router();

moderationRouter.post(
  '/abuse',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(abuseSchema, req.body);
    const abuse = await moderation.fileAbuse(req.user!.id, input);
    created(res, { abuse });
  }),
);

moderationRouter.get(
  '/me/flags',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, { flags: await moderation.listOwnFlags(req.user!.id) });
  }),
);
