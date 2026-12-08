import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, created, ok, parse, pathParam } from '../../http/http.js';
import { requireAuth } from '../../http/auth.js';
import { writeLimiter } from '../../http/guards.js';
import * as handover from './handover.service.js';

/**
 * Handover endpoints (docs/CONTRACT.md §2.7).
 *
 * `POST /handovers` is the only response that ever carries `handover.code`;
 * every other read returns `attemptsLeft` alone.
 */
export const handoverRouter: Router = Router();

const createSchema = z.object({
  claimPublicId: z
    .string()
    .trim()
    .regex(/^clm_[0-9A-Za-z_-]{8,32}$/, 'That claim id is not valid.'),
});

const confirmSchema = z.object({
  code: z
    .string()
    .trim()
    .min(handover.CODE_LENGTH, `The code is ${handover.CODE_LENGTH} characters long.`)
    .max(handover.CODE_LENGTH, `The code is ${handover.CODE_LENGTH} characters long.`),
  meetingPlace: z.string().trim().max(200).optional(),
});

const disputeSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

const actorOf = (req: { user?: { id: string; role: string } }): { id: string; role: string } => ({
  id: req.user!.id,
  role: req.user!.role,
});

handoverRouter.post(
  '/handovers',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createSchema, req.body);
    const handoverView = await handover.createHandover(actorOf(req), input.claimPublicId);
    created(res, { handover: handoverView });
  }),
);

handoverRouter.get(
  '/handovers/:publicId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const handoverView = await handover.getHandover(actorOf(req), pathParam(req.params.publicId));
    ok(res, { handover: handoverView });
  }),
);

handoverRouter.post(
  '/handovers/:publicId/confirm',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(confirmSchema, req.body);
    const result = await handover.confirmHandover(actorOf(req), pathParam(req.params.publicId), input);
    ok(res, { handover: result.handover, completed: result.completed });
  }),
);

handoverRouter.post(
  '/handovers/:publicId/dispute',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(disputeSchema, req.body ?? {});
    const handoverView = await handover.disputeHandover(actorOf(req), pathParam(req.params.publicId), input.reason);
    ok(res, { handover: handoverView });
  }),
);

handoverRouter.post(
  '/handovers/:publicId/cancel',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const handoverView = await handover.cancelHandover(actorOf(req), pathParam(req.params.publicId));
    ok(res, { handover: handoverView });
  }),
);
