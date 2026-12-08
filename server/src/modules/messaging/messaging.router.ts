import { Router } from 'express';
import { requireAuth } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import { writeLimiter } from '../../http/guards.js';
import { badRequest } from '../../lib/errors.js';
import {
  createConversationSchema,
  listMessagesSchema,
  sendMessageSchema,
} from './messaging.schemas.js';
import * as messaging from './messaging.service.js';

export const messagingRouter: Router = Router();

messagingRouter.get(
  '/conversations/unread-count',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, { count: await messaging.unreadCount(req.user!.id) });
  }),
);

messagingRouter.get(
  '/conversations',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, { conversations: await messaging.listConversations(req.user!.id) });
  }),
);

messagingRouter.post(
  '/conversations',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createConversationSchema, req.body);
    const result = await messaging.createConversationForClaim(input.claimPublicId, req.user!.id);
    created(res, { conversation: result.conversation, created: result.created });
  }),
);

messagingRouter.get(
  '/conversations/:id/messages',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = parseId(req.params.id);
    const input = parse(listMessagesSchema, req.query);
    ok(res, await messaging.listMessages(conversationId, req.user!.id, input));
  }),
);

messagingRouter.post(
  '/conversations/:id/messages',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const conversationId = parseId(req.params.id);
    const input = parse(sendMessageSchema, req.body);
    const result = await messaging.sendMessage(conversationId, req.user!.id, input);
    created(res, result);
  }),
);

messagingRouter.post(
  '/conversations/:id/read',
  requireAuth,
  asyncHandler(async (req, res) => {
    const conversationId = parseId(req.params.id);
    const updated = await messaging.markRead(conversationId, req.user!.id);
    ok(res, { read: true, updated });
  }),
);

/** Route params reach PostgreSQL directly, so validate before the query. */
function parseId(raw: string | string[] | undefined): string {
  const value = typeof raw === 'string' ? raw.trim() : '';
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw badRequest('That conversation id is not valid.');
  }
  return value;
}
