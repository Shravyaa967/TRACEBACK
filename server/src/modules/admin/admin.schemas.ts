import { z } from 'zod';

export const uuidSchema = z.uuid('That id is not valid.');

/* ── User-facing moderation (mounted on /api/v1) ────────────────────────── */

export const abuseSchema = z.object({
  targetType: z.enum(['user', 'report', 'claim', 'message']),
  targetId: z.string().trim().min(1, 'A target is required.').max(128),
  reason: z.enum(['spam', 'harassment', 'fraud', 'impersonation', 'inappropriate', 'other']),
  details: z.string().trim().max(2000, 'Keep the details under 2000 characters.').optional(),
});

export type AbuseInput = z.infer<typeof abuseSchema>;

/* ── Admin: reports ─────────────────────────────────────────────────────── */

export const REPORT_STATUSES = [
  'DRAFT',
  'ACTIVE',
  'MATCH_FOUND',
  'CLAIM_PENDING',
  'UNDER_VERIFICATION',
  'CLAIM_APPROVED',
  'CLAIM_REJECTED',
  'HANDOVER_PENDING',
  'RECOVERED',
  'EXPIRED',
  'ARCHIVED',
  'DISPUTED',
] as const;

export const CLAIM_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'VERIFICATION_PENDING',
  'APPROVED',
  'REJECTED',
  'DISPUTED',
  'WITHDRAWN',
  'ESCALATED',
  'CLOSED',
] as const;

export const adminReportsQuerySchema = z.object({
  status: z.enum(REPORT_STATUSES).optional(),
  type: z.enum(['lost', 'found']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const moderateSchema = z.object({
  action: z.enum(['hide', 'restore', 'archive', 'expire', 'feature', 'delete']),
  reason: z.string().trim().min(3, 'Give a short reason.').max(1000).optional(),
});

export type ModerateInput = z.infer<typeof moderateSchema>;

/* ── Admin: claims ──────────────────────────────────────────────────────── */

export const adminClaimsQuerySchema = z.object({
  status: z.enum(CLAIM_STATUSES).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const claimDecisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED', 'ESCALATED', 'UNDER_REVIEW', 'DISPUTED', 'CLOSED']),
  reason: z.string().trim().min(3, 'An admin override needs a reason.').max(1000),
});

/* ── Admin: users ───────────────────────────────────────────────────────── */

export const adminUsersQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  role: z.enum(['visitor', 'user', 'moderator', 'admin']).optional(),
  status: z.enum(['pending', 'active', 'suspended', 'deleted']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const roleSchema = z.object({
  role: z.enum(['user', 'moderator', 'admin']),
});

export const userStatusSchema = z.object({
  status: z.enum(['pending', 'active', 'suspended', 'deleted']),
  reason: z.string().trim().min(3, 'Explain the change in a few words.').max(1000).optional(),
});

/* ── Admin: flags & abuse ───────────────────────────────────────────────── */

export const flagResolveSchema = z.object({
  status: z.enum(['CONFIRMED', 'DISMISSED']),
  reason: z.string().trim().max(1000).optional(),
});

export const abuseResolveSchema = z.object({
  status: z.enum(['IN_REVIEW', 'RESOLVED', 'DISMISSED']),
  resolution: z.string().trim().min(3, 'Write a short resolution.').max(2000),
});

export const abuseListQuerySchema = z.object({
  status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'DISMISSED']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/* ── Admin: custody ─────────────────────────────────────────────────────── */

const custodyState = z.enum(['RECEIVED', 'TRANSFERRED', 'STORED', 'RELEASED']);

export const custodyCreateSchema = z.object({
  reportPublicId: z.string().trim().min(1).max(64),
  holderLabel: z.string().trim().min(2, 'Name the holder.').max(120),
  state: custodyState,
  conditionNote: z.string().trim().max(500).optional(),
});

export const custodyPatchSchema = z
  .object({
    holderLabel: z.string().trim().min(2).max(120).optional(),
    state: custodyState.optional(),
    conditionNote: z.string().trim().max(500).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Provide at least one field to update.',
  });

/* ── Admin: audit ───────────────────────────────────────────────────────── */

export const auditQuerySchema = z.object({
  action: z.string().trim().max(80).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/* ── Admin: settings ────────────────────────────────────────────────────── */

export const SETTINGS_WHITELIST = [
  'match_threshold',
  'report_expiry_days',
  'unclaimed_escalation_days',
  'registration_open',
  'announcement',
] as const;

export type SettingKey = (typeof SETTINGS_WHITELIST)[number];

const boolish = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((v) => (typeof v === 'boolean' ? v : v === 'true'));

/**
 * A discriminated union gives us per-key type validation for free: an unknown
 * key or a wrongly-typed value is rejected with a 422 before any SQL runs.
 */
export const updateSettingSchema = z.discriminatedUnion('key', [
  z.object({ key: z.literal('match_threshold'), value: z.coerce.number().min(0).max(100) }),
  z.object({ key: z.literal('report_expiry_days'), value: z.coerce.number().int().min(1).max(3650) }),
  z.object({ key: z.literal('unclaimed_escalation_days'), value: z.coerce.number().int().min(1).max(3650) }),
  z.object({ key: z.literal('registration_open'), value: boolish }),
  z.object({ key: z.literal('announcement'), value: z.string().max(500) }),
]);

export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;

/* ── Shared input types ─────────────────────────────────────────────────── */

export type AdminReportsQuery = z.infer<typeof adminReportsQuerySchema>;
export type AdminClaimsQuery = z.infer<typeof adminClaimsQuerySchema>;
export type AdminUsersQuery = z.infer<typeof adminUsersQuerySchema>;
export type ClaimDecisionInput = z.infer<typeof claimDecisionSchema>;
export type FlagResolveInput = z.infer<typeof flagResolveSchema>;
export type AbuseResolveInput = z.infer<typeof abuseResolveSchema>;
export type AbuseListQuery = z.infer<typeof abuseListQuerySchema>;
export type CustodyCreateInput = z.infer<typeof custodyCreateSchema>;
export type CustodyPatchInput = z.infer<typeof custodyPatchSchema>;
export type AuditQuery = z.infer<typeof auditQuerySchema>;
