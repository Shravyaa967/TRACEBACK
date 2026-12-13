import { z } from 'zod';

/**
 * Validation for every reports endpoint (docs/CONTRACT.md §2.3).
 *
 * Field limits mirror the CHECK constraints in `migrations/001_init.sql` so a
 * bad value fails as a 422 here rather than as a 500 from PostgreSQL.
 */

const title = z
  .string()
  .trim()
  .min(3, 'Give the report a title of at least 3 characters.')
  .max(120, 'Keep the title under 120 characters.');

const description = z
  .string()
  .trim()
  .min(10, 'Describe the item in at least 10 characters — a detail helps everyone.')
  .max(4000, 'Keep the description under 4000 characters.');

/** `occurredAt` must be parseable and must not be in the future (±1 day slack). */
const occurredAt = z
  .string()
  .datetime({ offset: true })
  .refine((v) => new Date(v).getTime() <= Date.now() + 86_400_000, {
    message: 'The date it happened cannot be in the future.',
  });

const categorySlugField = z
  .string()
  .trim()
  .regex(/^[a-z0-9-]{2,40}$/, 'Choose a category from the list.');

/** Coerce a query-string boolean (`true`, `1`, `yes`) or reject it. */
const boolish = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === 'boolean' ? v : ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())));

export const createReportSchema = z.object({
  type: z.enum(['lost', 'found']),
  title,
  description,
  placeId: z.string().trim().uuid().optional(),
  placeLabel: z
    .string()
    .trim()
    .min(2, 'Say where this happened.')
    .max(160, 'Keep the place name under 160 characters.'),
  occurredAt,
  occurredPrecision: z.enum(['minute', 'hour', 'day', 'range']),
  locationPrecision: z.enum(['exact', 'approx', 'none']),
  categorySlug: categorySlugField.optional(),
  color: z.string().trim().max(60).optional(),
  brand: z.string().trim().max(80).optional(),
  distinctive: z.string().trim().max(300).optional(),
  publish: z.boolean().optional().default(false),
});

export type CreateReportInput = z.infer<typeof createReportSchema>;

/* ── Guest reporting (CHG-012) ──────────────────────────────────────────── */

/**
 * The 30-second, no-account form: same core fields as the wizard, with fast
 * defaults so the reporter only answers what actually matters. `contactEmail`
 * is optional and never exposed through any API — it exists solely to email
 * claim notifications and a copy of the recovery code.
 */
export const createGuestReportSchema = z.object({
  type: z.enum(['lost', 'found']).default('found'),
  title,
  description,
  placeId: z.string().trim().uuid().optional(),
  placeLabel: z
    .string()
    .trim()
    .min(2, 'Say where this happened.')
    .max(160, 'Keep the place name under 160 characters.'),
  occurredAt: occurredAt.optional(),
  occurredPrecision: z.enum(['minute', 'hour', 'day', 'range']).default('day'),
  locationPrecision: z.enum(['exact', 'approx', 'none']).default('approx'),
  categorySlug: categorySlugField.optional(),
  color: z.string().trim().max(60).optional(),
  brand: z.string().trim().max(80).optional(),
  distinctive: z.string().trim().max(300).optional(),
  contactEmail: z
    .union([z.string().trim().email('Enter a valid email address or leave this blank.'), z.literal('')])
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined)),
});

export type CreateGuestReportInput = z.infer<typeof createGuestReportSchema>;

export const guestCodeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(8, 'Enter the recovery code from your report.')
    .max(80),
});

export type GuestCodeInput = z.infer<typeof guestCodeSchema>;

/** PATCH accepts the same fields, all optional — but never `type` or `placeId` swap semantics silently. */
export const updateReportSchema = createReportSchema
  .omit({ publish: true })
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to update.' });

export type UpdateReportInput = z.infer<typeof updateReportSchema>;

export const listReportsSchema = z.object({
  type: z.enum(['lost', 'found']).optional(),
  category: z.string().trim().max(40).optional(),
  q: z.string().trim().max(200).optional(),
  placeId: z.string().trim().uuid().optional(),
  /**
   * Comma-separated status list. The "Active" tab needs every live status, not
   * just literal ACTIVE (see docs/CONTRACT_CHANGELOG.md CHG-002).
   */
  status: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => (v ? v.split(',').map((s) => s.trim()).filter(Boolean) : undefined)),
  from: z.string().trim().max(40).optional(),
  to: z.string().trim().max(40).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radiusKm: z.coerce.number().positive().max(500).optional(),
  sort: z.enum(['recent', 'relevance', 'soonest']).optional().default('recent'),
  page: z.coerce.number().int().min(1).max(10_000).optional().default(1),
  limit: z.coerce.number().int().min(1).max(50).optional().default(20),
  mine: boolish.optional(),
  saved: boolish.optional(),
});

export type ListReportsQuery = z.infer<typeof listReportsSchema>;

export const statusChangeSchema = z.object({
  status: z.enum([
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
  ]),
  reason: z.string().trim().max(300).optional(),
});

export type StatusChangeInput = z.infer<typeof statusChangeSchema>;

/* ── Secret signals ─────────────────────────────────────────────────────── */

export const signalKind = z.enum(['TEXT', 'CHOICE', 'NUMBER', 'DATE', 'PHOTO_HINT']);

export const signalInputSchema = z.object({
  question: z
    .string()
    .trim()
    .min(3, 'Ask a question of at least 3 characters.')
    .max(200, 'Keep the question under 200 characters.'),
  kind: signalKind.default('TEXT'),
  answer: z
    .string()
    .trim()
    .min(1, 'An answer is required — this is what proves ownership.')
    .max(200, 'Keep the answer under 200 characters.'),
  hint: z.string().trim().max(120).optional(),
  isRequired: z.boolean().optional().default(true),
});

export const createSignalsSchema = z.object({
  signals: z
    .array(signalInputSchema)
    .min(1, 'Add at least one ownership question.')
    .max(6, 'Six questions is plenty — claimants should not face a quiz.'),
});

export type CreateSignalsInput = z.infer<typeof createSignalsSchema>;
