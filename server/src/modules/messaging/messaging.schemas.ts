import { z } from 'zod';

/** Message bodies: 1..4000 characters after trimming (DB CHECK mirrors this). */
export const sendMessageSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write at least 1 character.')
    .max(4000, 'Messages are capped at 4000 characters.'),
});

export const createConversationSchema = z.object({
  claimPublicId: z.string().trim().min(1, 'A claim id is required.').max(64),
});

/**
 * `before` accepts either a message id (cursor-style pagination) or an ISO
 * timestamp; the service resolves whichever form the client sent.
 */
export const listMessagesSchema = z.object({
  before: z.string().trim().min(1).max(64).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type SendMessageInput = z.infer<typeof sendMessageSchema>;
export type ListMessagesInput = z.infer<typeof listMessagesSchema>;
