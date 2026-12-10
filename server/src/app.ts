import express, { type Express, type Request, type Response } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { attachUser } from './http/auth.js';
import { errorHandler, notFoundHandler } from './http/http.js';
import { generalLimiter, requireClientHeader } from './http/guards.js';
import { authRouter, profileRouter } from './modules/auth/auth.router.js';
import { taxonomyRouter } from './modules/taxonomy/taxonomy.router.js';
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
          styleSrc: ["'self'", "'unsafe-inline'"],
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
        cb(new Error('Origin not allowed'));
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

  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/profile', profileRouter);

  // Feature routers (see docs/CONTRACT.md). Each declares its own sub-paths.
  app.use('/api/v1', taxonomyRouter);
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

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
