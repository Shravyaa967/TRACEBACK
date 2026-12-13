import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { attachUser } from './http/auth.js';
import { errorHandler, notFoundHandler } from './http/http.js';
import { generalLimiter, guestGuard, requireClientHeader } from './http/guards.js';
import { authRouter, profileRouter } from './modules/auth/auth.router.js';
import { taxonomyRouter } from './modules/taxonomy/taxonomy.router.js';
import { guestRouter } from './modules/reports/guest.router.js';
import { reportsRouter } from './modules/reports/reports.router.js';
import { uploadsRouter } from './modules/reports/uploads.js';
import { searchRouter } from './modules/search/search.router.js';
import { matchingRouter } from './modules/matching/matching.router.js';
import { claimsRouter } from './modules/claims/claims.router.js';
import { handoverRouter } from './modules/handover/handover.router.js';
import { messagingRouter } from './modules/messaging/messaging.router.js';
import { notificationsRouter } from './modules/notifications/notifications.router.js';
import { qrRouter } from './modules/qr/qr.router.js';
import { publicRouter } from './modules/public/public.router.js';
import { moderationRouter } from './modules/admin/moderation.router.js';
import { adminRouter } from './modules/admin/admin.router.js';
import { realtimeRouter } from './realtime/router.js';
import { healthCheck } from './db/pool.js';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY ? 1 : false);
  app.disable('x-powered-by');

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          scriptSrc: ["'self'"],
          // Google Fonts is the one third-party origin the app loads (fonts
          // are not private data). `font-src` also covers @font-face URLs;
          // `style-src` must allow it too because the stylesheet itself comes
          // from fonts.googleapis.com. Everything else stays same-origin only.
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'https://fonts.googleapis.com'],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          connectSrc: ["'self'", env.CLIENT_URL, env.API_BASE_URL],
          frameAncestors: ["'none'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      crossOriginEmbedderPolicy: false,
    }),
  );

  app.use(
    cors({
      origin(origin, cb) {
        if (!origin) return cb(null, true);
        const allowed = new Set([env.CLIENT_URL, env.API_BASE_URL]);
        if (allowed.has(origin)) return cb(null, true);
        // Omit the CORS headers and let the browser enforce the policy
        // instead of turning a mismatched Origin into a 500: same-origin
        // requests never need them, cross-site requests are blocked by the
        // browser without them, and CSRF is separately handled by the
        // X-Requested-With guard.
        logger.warn('cors origin rejected', { origin, allowed: [...allowed] });
        cb(null, false);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
    }),
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  app.get('/health', async (_req: Request, res: Response) => {
    const dbUp = await healthCheck();
    res.status(dbUp ? 200 : 503).json({
      ok: dbUp,
      status: dbUp ? 'healthy' : 'degraded',
      database: dbUp ? 'up' : 'down',
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.use(requireClientHeader);
  app.use(generalLimiter);
  app.use(attachUser);
  // Guest sessions (CHG-012) are confined to their allowlist before any
  // feature router runs; real sessions pass straight through.
  app.use(guestGuard);

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/profile', profileRouter);

  // Feature routers (see docs/CONTRACT.md). Each declares its own sub-paths.
  app.use('/api/v1', taxonomyRouter);
  app.use('/api/v1', guestRouter);
  app.use('/api/v1', reportsRouter);
  app.use('/api/v1', searchRouter);
  app.use('/api/v1', matchingRouter);
  app.use('/api/v1', claimsRouter);
  app.use('/api/v1', handoverRouter);
  app.use('/api/v1', messagingRouter);
  app.use('/api/v1', notificationsRouter);
  app.use('/api/v1', qrRouter);
  app.use('/api/v1', publicRouter);
  app.use('/api/v1', moderationRouter);
  app.use('/api/v1/admin', adminRouter);

  // Server-Sent Events. Mounted after `attachUser` (the stream needs the
  // session) and after the security middleware, but before the not-found
  // handler so `/events/stream` is never swallowed by it.
  app.use('/api/v1', realtimeRouter);

  // Static image serving. Mounted at "/" because the route declares its own
  // `/uploads/:filename` prefix; it is deliberately placed AFTER the security
  // middleware but BEFORE the API routers so nothing else can shadow it.
  app.use(uploadsRouter);

  // Production: serve the built web client from the same origin as the API so
  // the httpOnly session cookie stays first-party (no CORS, no cross-site
  // cookie rules to get wrong). In development Vite serves the UI on :5173,
  // so this block is inactive there.
  const clientDist = fileURLToPath(new URL('../../client/dist', import.meta.url));
  if (env.NODE_ENV === 'production' && existsSync(join(clientDist, 'index.html'))) {
    app.use(
      express.static(clientDist, {
        setHeaders(res, filePath) {
          // Vite fingerprints everything under /assets/, so those are immutable.
          if (filePath.includes(`${sep}assets${sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-store');
          }
        },
      }),
    );
    // SPA fallback: every remaining GET is a client route. API and health
    // paths keep falling through to the JSON 404 handler below.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/') || req.path === '/health') return next();
      res.sendFile(join(clientDist, 'index.html'));
    });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
