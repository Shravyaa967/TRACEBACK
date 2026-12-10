/**
 * Realtime routes.
 *
 * Mounted at `/api/v1` so the stream lives beside the rest of the API and
 * inherits `requireClientHeader` (a GET, so it passes) and `attachUser`.
 */
import { Router } from 'express';
import { requireAuth } from '../http/auth.js';
import { streamHandler } from './stream.js';

export const realtimeRouter: Router = Router();

/**
 * `GET /events/stream` — Server-Sent Events for the signed-in user.
 *
 * Auth is `requireAuth`, not `attachUser`: a stream is a resource a caller
 * must be entitled to, and an anonymous connection would otherwise sit open
 * doing nothing while holding a socket.
 */
realtimeRouter.get('/events/stream', requireAuth, streamHandler);
