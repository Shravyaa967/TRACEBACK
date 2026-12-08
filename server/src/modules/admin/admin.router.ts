import { Router, type Request } from 'express';
import { requireAdmin } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import {
  abuseListQuerySchema,
  abuseResolveSchema,
  adminClaimsQuerySchema,
  adminReportsQuerySchema,
  adminUsersQuerySchema,
  auditQuerySchema,
  claimDecisionSchema,
  custodyCreateSchema,
  custodyPatchSchema,
  flagResolveSchema,
  moderateSchema,
  roleSchema,
  updateSettingSchema,
  userStatusSchema,
  uuidSchema,
} from './admin.schemas.js';
import * as admin from './admin.service.js';

export const adminRouter: Router = Router();

/** Every route below is admin-only; the guard runs before any handler. */
adminRouter.use(requireAdmin);

const actorOf = (req: Request): admin.AdminActor => ({
  id: req.user!.id,
  role: req.user!.role,
  displayName: req.user!.displayName,
});

/** Express types route params as `string | string[] | undefined`; normalise. */
const routeParam = (value: string | string[] | undefined): string =>
  typeof value === 'string' ? value : '';

/* ── Overview & analytics ───────────────────────────────────────────────── */

adminRouter.get(
  '/overview',
  asyncHandler(async (_req, res) => {
    ok(res, await admin.overview());
  }),
);

adminRouter.get(
  '/analytics',
  asyncHandler(async (_req, res) => {
    ok(res, await admin.analytics());
  }),
);

/* ── Reports ────────────────────────────────────────────────────────────── */

adminRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const input = parse(adminReportsQuerySchema, req.query);
    ok(res, await admin.listReports(input));
  }),
);

adminRouter.post(
  '/reports/:publicId/moderate',
  asyncHandler(async (req, res) => {
    const input = parse(moderateSchema, req.body);
    const result = await admin.moderateReport(routeParam(req.params.publicId), actorOf(req), input);
    ok(res, result);
  }),
);

/* ── Claims ─────────────────────────────────────────────────────────────── */

adminRouter.get(
  '/claims',
  asyncHandler(async (req, res) => {
    const input = parse(adminClaimsQuerySchema, req.query);
    ok(res, await admin.listClaims(input));
  }),
);

adminRouter.post(
  '/claims/:publicId/decision',
  asyncHandler(async (req, res) => {
    const input = parse(claimDecisionSchema, req.body);
    const claim = await admin.decideClaim(routeParam(req.params.publicId), actorOf(req), input);
    ok(res, { claim });
  }),
);

/* ── Users ──────────────────────────────────────────────────────────────── */

adminRouter.get(
  '/users',
  asyncHandler(async (req, res) => {
    const input = parse(adminUsersQuerySchema, req.query);
    ok(res, await admin.listUsers(input));
  }),
);

adminRouter.post(
  '/users/:id/role',
  asyncHandler(async (req, res) => {
    const userId = parse(uuidSchema, routeParam(req.params.id));
    const input = parse(roleSchema, req.body);
    const user = await admin.setUserRole(userId, actorOf(req), input.role);
    ok(res, { user });
  }),
);

adminRouter.post(
  '/users/:id/status',
  asyncHandler(async (req, res) => {
    const userId = parse(uuidSchema, routeParam(req.params.id));
    const input = parse(userStatusSchema, req.body);
    const user = await admin.setUserStatus(userId, actorOf(req), input.status, input.reason);
    ok(res, { user });
  }),
);

/* ── Flags ──────────────────────────────────────────────────────────────── */

adminRouter.get(
  '/flags',
  asyncHandler(async (_req, res) => {
    ok(res, { flags: await admin.listFlags() });
  }),
);

adminRouter.post(
  '/flags/:id/resolve',
  asyncHandler(async (req, res) => {
    const flagId = parse(uuidSchema, routeParam(req.params.id));
    const input = parse(flagResolveSchema, req.body);
    ok(res, await admin.resolveFlag(flagId, actorOf(req), input));
  }),
);

/* ── Abuse ──────────────────────────────────────────────────────────────── */

adminRouter.get(
  '/abuse',
  asyncHandler(async (req, res) => {
    const input = parse(abuseListQuerySchema, req.query);
    ok(res, await admin.listAbuse(input));
  }),
);

adminRouter.post(
  '/abuse/:id/resolve',
  asyncHandler(async (req, res) => {
    const abuseId = parse(uuidSchema, routeParam(req.params.id));
    const input = parse(abuseResolveSchema, req.body);
    ok(res, await admin.resolveAbuse(abuseId, actorOf(req), input));
  }),
);

adminRouter.get(
  '/disputes',
  asyncHandler(async (_req, res) => {
    ok(res, { disputes: await admin.listDisputes() });
  }),
);

/* ── Chain of custody ───────────────────────────────────────────────────── */

adminRouter.get(
  '/custody',
  asyncHandler(async (_req, res) => {
    ok(res, { records: await admin.listCustody() });
  }),
);

adminRouter.post(
  '/custody',
  asyncHandler(async (req, res) => {
    const input = parse(custodyCreateSchema, req.body);
    created(res, { record: await admin.createCustody(actorOf(req), input) });
  }),
);

adminRouter.patch(
  '/custody/:id',
  asyncHandler(async (req, res) => {
    const recordId = parse(uuidSchema, routeParam(req.params.id));
    const input = parse(custodyPatchSchema, req.body);
    ok(res, { record: await admin.patchCustody(recordId, actorOf(req), input) });
  }),
);

/* ── Audit & settings ───────────────────────────────────────────────────── */

adminRouter.get(
  '/audit',
  asyncHandler(async (req, res) => {
    const input = parse(auditQuerySchema, req.query);
    ok(res, await admin.listAudit(input));
  }),
);

adminRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    ok(res, { settings: await admin.getSettings() });
  }),
);

adminRouter.put(
  '/settings',
  asyncHandler(async (req, res) => {
    const input = parse(updateSettingSchema, req.body);
    const setting = await admin.updateSetting(actorOf(req), input);
    ok(res, { setting, settings: await admin.getSettings() });
  }),
);
