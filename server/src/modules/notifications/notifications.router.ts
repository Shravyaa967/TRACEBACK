import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../http/auth.js';
import { asyncHandler, ok, parse } from '../../http/http.js';
import * as notifications from './notifications.service.js';

export const notificationsRouter: Router = Router();

const listQuerySchema = z.object({
  unread: z
    .string()
    .optional()
    .transform((raw) => raw === 'true' || raw === '1'),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const readSchema = z.object({
  ids: z.array(z.uuid('That notification id is not valid.')).min(1).max(200).optional(),
});

notificationsRouter.get(
  '/notifications',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = parse(listQuerySchema, req.query);
    const result = await notifications.list(req.user!.id, {
      unreadOnly: input.unread,
      limit: input.limit,
    });
    ok(res, result);
  }),
);

notificationsRouter.post(
  '/notifications/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const input = parse(readSchema, req.body);
    const updated = await notifications.markRead(req.user!.id, input.ids);
    ok(res, { updated });
  }),
);
