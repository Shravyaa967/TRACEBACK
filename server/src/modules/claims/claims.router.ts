import { Router } from 'express';
import { requireAuth } from '../../http/auth.js';
import { asyncHandler, created, ok, parse } from '../../http/http.js';
import { writeLimiter } from '../../http/guards.js';
import * as service from './claims.service.js';
import {
  answerChallengeSchema,
  createClaimSchema,
  decisionSchema,
  disputeClaimSchema,
  listClaimsQuerySchema,
  updateClaimSchema,
  evidenceItemSchema,
} from './claims.schemas.js';
import { z } from 'zod';

export const claimsRouter: Router = Router();

const pathParam = (value: string | string[] | undefined): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

const addEvidenceSchema = z.object({
  evidence: z.array(evidenceItemSchema).min(1).max(20),
});

/* ── Filing ─────────────────────────────────────────────────────────────── */

claimsRouter.post(
  '/claims',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const input = parse(createClaimSchema, req.body);
    const claim = await service.createClaim(req.user!.id, input);
    created(res, { claim });
  }),
);

claimsRouter.get(
  '/claims',
  requireAuth,
  asyncHandler(async (req, res) => {
    const q = parse(listClaimsQuerySchema, req.query);
    const { claims, pagination } = await service.listClaims(req.user!.id, req.user!.role, q);
    ok(res, { claims, pagination });
  }),
);

claimsRouter.get(
  '/claims/:publicId',
  requireAuth,
  asyncHandler(async (req, res) => {
    const detail = await service.getClaimDetail(req.user!.id, req.user!.role, pathParam(req.params.publicId));
    ok(res, detail);
  }),
);

claimsRouter.patch(
  '/claims/:publicId',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const patch = parse(updateClaimSchema, req.body);
    const claim = await service.updateClaim(req.user!.id, pathParam(req.params.publicId), patch);
    ok(res, { claim });
  }),
);

/* ── Lifecycle ──────────────────────────────────────────────────────────── */

claimsRouter.post(
  '/claims/:publicId/submit',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const claim = await service.submitClaim(req.user!.id, pathParam(req.params.publicId));
    ok(res, { claim });
  }),
);

claimsRouter.post(
  '/claims/:publicId/withdraw',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const claim = await service.withdrawClaim(req.user!.id, pathParam(req.params.publicId));
    ok(res, { claim });
  }),
);

claimsRouter.post(
  '/claims/:publicId/decision',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(decisionSchema, req.body);
    const result = await service.decideClaim(
      { id: req.user!.id, role: req.user!.role },
      pathParam(req.params.publicId),
      body,
    );
    ok(res, { claim: result.claim, otherClaimsRejected: result.otherClaimsRejected });
  }),
);

claimsRouter.post(
  '/claims/:publicId/dispute',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(disputeClaimSchema, req.body);
    const claim = await service.disputeClaim(
      { id: req.user!.id, role: req.user!.role },
      pathParam(req.params.publicId),
      body,
    );
    ok(res, { claim });
  }),
);

/* ── Evidence ───────────────────────────────────────────────────────────── */

claimsRouter.post(
  '/claims/:publicId/evidence',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(addEvidenceSchema, req.body);
    const evidence = await service.addEvidence(req.user!.id, pathParam(req.params.publicId), body.evidence);
    ok(res, { evidence });
  }),
);

/* ── Secret-signal verification ─────────────────────────────────────────── */

claimsRouter.get(
  '/claims/:publicId/challenge',
  requireAuth,
  asyncHandler(async (req, res) => {
    const challenge = await service.getChallenge(req.user!.id, pathParam(req.params.publicId));
    ok(res, { challenge });
  }),
);

claimsRouter.post(
  '/claims/:publicId/challenge/answer',
  requireAuth,
  writeLimiter,
  asyncHandler(async (req, res) => {
    const body = parse(answerChallengeSchema, req.body);
    const result = await service.answerChallenge(req.user!.id, pathParam(req.params.publicId), body.answers);
    ok(res, result);
  }),
);

claimsRouter.get(
  '/claims/:publicId/challenge/attempts',
  requireAuth,
  asyncHandler(async (req, res) => {
    const attempts = await service.getChallengeAttempts(
      req.user!.id,
      req.user!.role,
      pathParam(req.params.publicId),
    );
    ok(res, { attempts });
  }),
);
