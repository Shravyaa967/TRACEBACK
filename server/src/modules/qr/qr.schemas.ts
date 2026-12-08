import { z } from 'zod';

export const createTagSchema = z.object({
  reportPublicId: z.string().trim().min(1).max(64).optional(),
  purpose: z.enum(['label', 'claim', 'handover']),
});

export type CreateTagInput = z.infer<typeof createTagSchema>;
