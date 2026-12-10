/**
 * Server-Sent Events endpoint: `GET /api/v1/events/stream`.
 *
 * Why SSE and not WebSockets: every event here flows server → client, the
 * browser's native `EventSource` reconnects on its own, and it rides the
 * existing cookie session with no extra dependency. A socket would buy us
 * nothing today and cost us a protocol, an auth path and a fallback.
 *
 * Authentication: `attachUser` has already run, and `EventSource` sends
 * cookies automatically (`withCredentials`), so no token appears in a URL.
 *
 * Keep-alive: a comment frame every 25s defeats proxy idle timeouts and lets
 * us detect a dead peer. Node's socket timeout is disabled for this response
 * only — a long-lived stream is normal here, not a hung connection.
 */
import type { Request, Response } from 'express';
import { asyncHandler } from '../http/http.js';
import { logger } from '../lib/logger.js';
import { publish, subscriberCount, subscribe, toSseFrame, type RealtimeEvent } from './hub.js';

/** Must stay comfortably under the 30–60s idle timeout of common proxies. */
const HEARTBEAT_MS = 25_000;

/**
 * Cap concurrent streams per user. A browser opens a handful of tabs; anything
 * beyond this is a leak or an abuse pattern, and shedding it protects the
 * process for everyone else.
 */
const MAX_STREAMS_PER_USER = 8;

export const streamHandler = asyncHandler(async (req: Request, res: Response) => {
  const user = req.user;
  if (!user) {
    // `requireAuth` is applied by the router; this is defence in depth.
    res.status(401).json({ ok: false, error: { code: 'UNAUTHENTICATED', message: 'Sign in to stream events.' } });
    return;
  }

  const userId = user.id;

  // Shed excess streams rather than accumulate them: a leaky client or an
  // abusive one must not be able to pin memory on this process. This check
  // MUST run before any header is flushed — once the 200 is on the wire the
  // status can no longer become a 429.
  if (subscriberCount(userId) >= MAX_STREAMS_PER_USER) {
    logger.warn('realtime stream limit reached', { userId, limit: MAX_STREAMS_PER_USER });
    res.status(429).json({
      ok: false,
      error: {
        code: 'TOO_MANY_STREAMS',
        message: 'Too many live connections for this account. Close a tab and try again.',
      },
    });
    return;
  }

  // Flush headers immediately so the client's `onopen` fires before the first
  // real event, and so intermediaries do not buffer an empty body.
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  // Tell nginx and friends not to buffer this response.
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  // Long-lived by design; do not let the server time the socket out.
  req.socket.setTimeout(0);
  req.socket.setKeepAlive(true);

  let closed = false;

  const cleanup = subscribe(userId, {
    deliver(event: RealtimeEvent) {
      if (closed) return;
      try {
        res.write(toSseFrame(event));
      } catch {
        closed = true;
        teardown();
      }
    },
  });

  const heartbeat = setInterval(() => {
    if (closed) return;
    try {
      // A comment line: ignored by the client, but proves the socket is live.
      res.write(': ping\n\n');
    } catch {
      closed = true;
      teardown();
    }
  }, HEARTBEAT_MS);
  heartbeat.unref?.();

  function teardown(): void {
    if (closed) return;
    closed = true;
    clearInterval(heartbeat);
    cleanup();
  }

  // Tell the browser how long to wait before reopening after a drop.
  res.write('retry: 3000\n\n');
  // Immediate acknowledgement so the client knows it is attached.
  res.write(
    `event: ready\ndata: ${JSON.stringify({ type: 'ready', userId, at: new Date().toISOString() })}\n\n`,
  );

  const onClose = (): void => teardown();
  req.on('close', onClose);
  req.on('aborted', onClose);
  res.on('close', onClose);
  res.on('error', onClose);

  logger.debug('realtime stream opened', { userId });
});

/** Publish helper re-exported so feature modules import from one place. */
export { publish };
