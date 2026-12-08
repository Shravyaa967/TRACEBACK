import { z } from 'zod';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const evidenceItemSchema = z.object({
  kind: z.enum(['TEXT', 'IMAGE', 'RECEIPT', 'SERIAL']),
  body: z.string().max(2000).optional(),
});

export type EvidenceItemInput = z.infer<typeof evidenceItemSchema>;

export const createClaimSchema = z
  .object({
    reportPublicId: z.string().min(3).max(64),
    matchId: z.string().regex(UUID_RE, 'matchId must be a match id').optional(),
    evidenceText: z.string().max(4000).optional(),
    evidence: z.array(evidenceItemSchema).max(20).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.evidenceText?.trim() && !value.evidence?.length) {
      ctx.addIssue({
        code: 'custom',
        message: 'Provide some evidence text or at least one evidence item.',
        path: ['evidenceText'],
      });
    }
  });

export type CreateClaimInput = z.infer<typeof createClaimSchema>;

export const updateClaimSchema = z
  .object({
    evidenceText: z.string().max(4000).optional(),
    evidence: z.array(evidenceItemSchema).max(20).optional(),
  })
  .superRefine((value, ctx) => {
    if (value.evidenceText === undefined && value.evidence === undefined) {
      ctx.addIssue({
        code: 'custom',
        message: 'Nothing to update: provide evidenceText or evidence.',
        path: ['evidenceText'],
      });
    }
  });

export type UpdateClaimInput = z.infer<typeof updateClaimSchema>;

export const decisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED', 'ESCALATED', 'UNDER_REVIEW']),
    reason: z.string().max(1000).optional(),
    /** Administrators only: skip the challenge requirement, reason required. */
    adminOverride: z.boolean().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.decision === 'REJECTED' && !value.reason?.trim()) {
      ctx.addIssue({
        code: 'custom',
        message: 'A reason is required when rejecting a claim — the claimant is told why.',
        path: ['reason'],
      });
    }
    if (value.adminOverride && !value.reason?.trim()) {
      ctx.addIssue({
        code: 'custom',
        message: 'An administrator override requires a written reason.',
        path: ['reason'],
      });
    }
  });

export type DecisionInput = z.infer<typeof decisionSchema>;

export const answerChallengeSchema = z.object({
  answers: z
    .array(
      z.object({
        signalId: z.string().regex(UUID_RE, 'signalId must be a signal id'),
        answer: z.string().min(1).max(200),
      }),
    )
    .min(1)
    .max(20),
});

export type AnswerChallengeInput = z.infer<typeof answerChallengeSchema>;

export const disputeClaimSchema = z.object({
  reason: z.string().max(500).optional(),
});

export type DisputeClaimInput = z.infer<typeof disputeClaimSchema>;

export const listClaimsQuerySchema = z.object({
  scope: z.enum(['mine', 'on_reports', 'all']).default('mine'),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export type ListClaimsQuery = z.infer<typeof listClaimsQuerySchema>;
