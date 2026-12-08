import { Router } from 'express';
import { asyncHandler, ok } from '../../http/http.js';
import * as publicApi from './public.service.js';

export const publicRouter: Router = Router();

publicRouter.get(
  '/public/stats',
  asyncHandler(async (_req, res) => {
    ok(res, await publicApi.stats());
  }),
);

publicRouter.get(
  '/public/featured',
  asyncHandler(async (_req, res) => {
    ok(res, { reports: await publicApi.featured() });
  }),
);

publicRouter.get(
  '/public/how-it-works',
  asyncHandler(async (_req, res) => {
    ok(res, publicApi.howItWorks());
  }),
);
