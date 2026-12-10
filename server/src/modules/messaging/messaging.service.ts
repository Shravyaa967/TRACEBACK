import { query, queryOne } from '../../db/pool.js';
import { sha256 } from '../../lib/crypto.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { publish } from '../../realtime/hub.js';
import { notify } from '../notifications/notify.js';
import type { ListMessagesInput, SendMessageInput } from './messaging.schemas.js';

/* ── Pseudonyms ─────────────────────────────────────────────────────────── */

/**
 * Stable, non-reversible handle shown to the other party before trust is
 * established. It is derived from the user id, so it never changes, never
 * leaks the id itself, and cannot be correlated with the profile.
 */
export function pseudonymOf(userId: string): string {
  return `u_${sha256(userId).slice(0, 8)}`;
}

/* ── Contact-sharing detection ──────────────────────────────────────────── */

// A trailing `.` that ends a sentence must not defeat the match (…43210.),
// but `.` followed by another digit is a decimal/identifier, not a phone
// number, so that stays excluded.
const PHONE_RE = /(?<![\w.+-])(?:\+?\d[\d\s().-]{7,}\d)(?![\w+-]|\.\d)/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/i;

/**
 * Messages that look like they carry direct contact details are held for
 * review while the claim is still unapproved. The *reason* is never echoed
 * back to the sender — only a gentle `contactSharingLocked` hint.
 */
export function looksLikeContactSharing(body: string): boolean {
  return PHONE_RE.test(body) || EMAIL_RE.test(body) || URL_RE.test(body);
}

/* ── Row shapes ─────────────────────────────────────────────────────────── */

interface ConversationRow {
  id: string;
  report_id: string | null;
  claim_id: string | null;
  initiator_id: string;
  responder_id: string;
  created_at: Date;
  other_id: string;
  other_name: string;
  report_public_id: string | null;
  report_title: string | null;
  claim_public_id: string | null;
  claim_status: string | null;
  last_body: string | null;
  last_created_at: Date | null;
  last_sender_id: string | null;
  unread_count: number;
  other_has_messaged: boolean;
  last_at: Date | null;
}

interface MessageRow {
  id: string;
  sender_id: string;
  body: string;
  requires_review: boolean;
  created_at: Date;
  read_at: Date | null;
}

export interface OtherPartyView {
  pseudonym: string;
  displayName: string | null;
}

export interface ConversationView {
  id: string;
  createdAt: string;
  otherParty: OtherPartyView;
  lastMessage: { body: string; createdAt: string; fromMe: boolean } | null;
  unreadCount: number;
  reportTitle: string | null;
  reportPublicId: string | null;
  claimPublicId: string | null;
}

export interface MessageView {
  id: string;
  body: string;
  isMine: boolean;
  requiresReview: boolean;
  createdAt: string;
  readAt: string | null;
}

const CONVERSATION_SELECT = `
  WITH mine AS (
    SELECT c.id, c.report_id, c.claim_id, c.initiator_id, c.responder_id, c.created_at,
           CASE WHEN c.initiator_id = $1 THEN c.responder_id ELSE c.initiator_id END AS other_id
      FROM conversations c
     WHERE c.initiator_id = $1 OR c.responder_id = $1
  )
  SELECT m.id, m.report_id, m.claim_id, m.initiator_id, m.responder_id, m.created_at, m.other_id,
         u.display_name AS other_name,
         r.public_id AS report_public_id, r.title AS report_title,
         cl.public_id AS claim_public_id, cl.status AS claim_status,
         lm.body AS last_body, lm.created_at AS last_created_at, lm.sender_id AS last_sender_id,
         (SELECT count(*)::int FROM messages ms
           WHERE ms.conversation_id = m.id AND ms.sender_id = m.other_id AND ms.read_at IS NULL) AS unread_count,
         EXISTS (SELECT 1 FROM messages ms
                  WHERE ms.conversation_id = m.id AND ms.sender_id = m.other_id) AS other_has_messaged,
         (SELECT max(ms.created_at) FROM messages ms WHERE ms.conversation_id = m.id) AS last_at
    FROM mine m
    JOIN users u ON u.id = m.other_id
    LEFT JOIN item_reports r ON r.id = m.report_id
    LEFT JOIN claims cl ON cl.id = m.claim_id
    LEFT JOIN messages lm ON lm.id = (
      SELECT ms.id FROM messages ms
       WHERE ms.conversation_id = m.id
       ORDER BY ms.created_at DESC, ms.id DESC
       LIMIT 1
    )
   WHERE $2::uuid IS NULL OR m.id = $2
   ORDER BY COALESCE((SELECT max(ms.created_at) FROM messages ms WHERE ms.conversation_id = m.id), m.created_at) DESC,
            m.created_at DESC`;

function toConversationView(row: ConversationRow, userId: string): ConversationView {
  // The real name appears only after the claim was approved, or once the other
  // party has actually written to you — whichever comes first.
  const nameRevealed = row.claim_status === 'APPROVED' || row.other_has_messaged;
  const lastFromMe = row.last_sender_id === userId;
  return {
    id: row.id,
    createdAt: row.created_at.toISOString(),
    otherParty: {
      pseudonym: pseudonymOf(row.other_id),
      displayName: nameRevealed ? row.other_name : null,
    },
    lastMessage:
      row.last_body && row.last_created_at
        ? {
            body: row.last_body,
            createdAt: row.last_created_at.toISOString(),
            fromMe: lastFromMe,
          }
        : null,
    unreadCount: row.unread_count,
    reportTitle: row.report_title,
    reportPublicId: row.report_public_id,
    claimPublicId: row.claim_public_id,
  };
}

/** Load one or (when `conversationId` is null) all conversations for a user. */
async function loadConversations(userId: string, conversationId: string | null): Promise<ConversationView[]> {
  const rows = await query<ConversationRow>(CONVERSATION_SELECT, [userId, conversationId]);
  return rows.map((row) => toConversationView(row, userId));
}

export async function listConversations(userId: string): Promise<ConversationView[]> {
  return loadConversations(userId, null);
}

export async function getConversation(conversationId: string, userId: string): Promise<ConversationView> {
  const [view] = await loadConversations(userId, conversationId);
  if (!view) {
    const exists = await queryOne<{ id: string }>('SELECT id FROM conversations WHERE id = $1', [conversationId]);
    if (!exists) throw notFound('Conversation not found.');
    throw forbidden('You are not a participant in this conversation.');
  }
  return view;
}

interface ParticipantRow {
  initiator_id: string;
  responder_id: string;
  claim_id: string | null;
  report_id: string | null;
}

/** Server-side participation gate used by every per-conversation route. */
async function loadForParticipant(conversationId: string, userId: string): Promise<ParticipantRow> {
  const row = await queryOne<ParticipantRow>(
    'SELECT initiator_id, responder_id, claim_id, report_id FROM conversations WHERE id = $1',
    [conversationId],
  );
  if (!row) throw notFound('Conversation not found.');
  if (row.initiator_id !== userId && row.responder_id !== userId) {
    throw forbidden('You are not a participant in this conversation.');
  }
  return row;
}

const otherSide = (row: ParticipantRow, userId: string): string =>
  row.initiator_id === userId ? row.responder_id : row.initiator_id;

/* ── Creating conversations ─────────────────────────────────────────────── */

export interface ConversationResult {
  conversation: ConversationView;
  created: boolean;
}

/**
 * Claim-linked conversation: exactly one per claim (UNIQUE(claim_id)), and only
 * the claimant or the report owner may open it.
 */
export async function createConversationForClaim(
  claimPublicId: string,
  userId: string,
): Promise<ConversationResult> {
  const claim = await queryOne<{
    id: string;
    claimant_id: string;
    owner_user_id: string;
  }>(
    `SELECT cl.id, cl.claimant_id, r.owner_user_id
       FROM claims cl
       JOIN item_reports r ON r.id = cl.report_id
      WHERE cl.public_id = $1`,
    [claimPublicId],
  );
  if (!claim) throw notFound('Claim not found.');
  if (claim.claimant_id !== userId && claim.owner_user_id !== userId) {
    throw forbidden('Only the claimant and the report owner can open this conversation.');
  }

  const existing = await queryOne<{ id: string }>('SELECT id FROM conversations WHERE claim_id = $1', [claim.id]);
  if (existing) {
    return { conversation: await getConversation(existing.id, userId), created: false };
  }

  const otherId = claim.claimant_id === userId ? claim.owner_user_id : claim.claimant_id;
  const created = await queryOne<{ id: string }>(
    `INSERT INTO conversations (claim_id, report_id, initiator_id, responder_id)
     VALUES ($1, (SELECT report_id FROM claims WHERE id = $1), $2, $3)
     RETURNING id`,
    [claim.id, userId, otherId],
  );
  if (!created) throw badRequest('Could not open the conversation.');
  return { conversation: await getConversation(created.id, userId), created: true };
}

export type RelayConversationResult =
  | { requiresOwner: true }
  | { requiresOwner: false; conversationId: string };

/**
 * QR relay: connects the scanner of a return tag with the report owner without
 * exposing either party's identity. When the scanner *is* the owner we do not
 * create a self-conversation — the caller gets `requiresOwner: true` and shows
 * the owner their own tag status instead.
 */
export async function createRelayConversation(
  reportId: string,
  initiatorUserId: string,
): Promise<RelayConversationResult> {
  const report = await queryOne<{ id: string; owner_user_id: string }>(
    'SELECT id, owner_user_id FROM item_reports WHERE id = $1',
    [reportId],
  );
  if (!report) throw notFound('Report not found.');
  if (report.owner_user_id === initiatorUserId) return { requiresOwner: true };

  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM conversations
      WHERE report_id = $1 AND claim_id IS NULL
        AND ((initiator_id = $2 AND responder_id = $3) OR (initiator_id = $3 AND responder_id = $2))
      LIMIT 1`,
    [reportId, initiatorUserId, report.owner_user_id],
  );
  if (existing) return { requiresOwner: false, conversationId: existing.id };

  const created = await queryOne<{ id: string }>(
    'INSERT INTO conversations (report_id, initiator_id, responder_id) VALUES ($1, $2, $3) RETURNING id',
    [reportId, initiatorUserId, report.owner_user_id],
  );
  if (!created) throw badRequest('Could not open the conversation.');
  return { requiresOwner: false, conversationId: created.id };
}

/* ── Messages ───────────────────────────────────────────────────────────── */

interface ResolveCursorResult {
  cursor: Date | null;
}

async function resolveCursor(conversationId: string, before: string | undefined): Promise<ResolveCursorResult> {
  if (!before) return { cursor: null };
  const iso = /^[0-9]{4}-[0-9]{2}-[0-9]{2}/.test(before) ? before : null;
  if (iso) {
    const at = new Date(before);
    if (Number.isNaN(at.getTime())) throw badRequest('The "before" cursor is not a valid timestamp.');
    return { cursor: at };
  }
  const row = await queryOne<{ created_at: Date }>(
    'SELECT created_at FROM messages WHERE id = $1 AND conversation_id = $2',
    [before, conversationId],
  );
  if (!row) throw notFound('That message cursor no longer exists.');
  return { cursor: row.created_at };
}

export async function listMessages(
  conversationId: string,
  userId: string,
  opts: ListMessagesInput,
): Promise<{ messages: MessageView[] }> {
  await loadForParticipant(conversationId, userId);
  const { cursor } = await resolveCursor(conversationId, opts.before);
  const limit = opts.limit ?? 50;
  const rows = await query<MessageRow>(
    `SELECT id, sender_id, body, requires_review, created_at, read_at
       FROM messages
      WHERE conversation_id = $1
        AND ($3::timestamptz IS NULL OR created_at < $3)
      ORDER BY created_at DESC, id DESC
      LIMIT $2`,
    [conversationId, limit, cursor],
  );
  return {
    messages: rows
      .slice()
      .reverse()
      .map((row) => ({
        id: row.id,
        body: row.body,
        isMine: row.sender_id === userId,
        requiresReview: row.requires_review,
        createdAt: row.created_at.toISOString(),
        readAt: row.read_at ? row.read_at.toISOString() : null,
      })),
  };
}

export interface SendMessageResult {
  message: MessageView;
  contactSharingLocked: boolean;
}

export async function sendMessage(
  conversationId: string,
  userId: string,
  input: SendMessageInput,
): Promise<SendMessageResult> {
  const conversation = await loadForParticipant(conversationId, userId);
  const recipient = otherSide(conversation, userId);

  const claim = conversation.claim_id
    ? await queryOne<{ status: string }>('SELECT status FROM claims WHERE id = $1', [conversation.claim_id])
    : null;
  const claimApproved = claim?.status === 'APPROVED';

  // Contact details are only tolerated once the claim is approved; until then
  // the message is stored flagged for review. The sender is told nothing more
  // than a gentle lock hint.
  const locked = !claimApproved && looksLikeContactSharing(input.body);

  const row = await queryOne<MessageRow>(
    `INSERT INTO messages (conversation_id, sender_id, body, requires_review)
     VALUES ($1, $2, $3, $4)
     RETURNING id, sender_id, body, requires_review, created_at, read_at`,
    [conversationId, userId, input.body, locked],
  );
  if (!row) throw badRequest('Could not send the message.');

  // The notification deliberately never contains the message body.
  await notify(
    recipient,
    'message_received',
    conversation.claim_id ? 'New message about a claim' : 'New message about a report',
    'You have a new message waiting in a TraceBack conversation.',
    `/messages/${conversationId}`,
    { conversationId },
  );

  // Also wake an open thread directly. Carries only the conversation id —
  // the body stays out of the event exactly as it stays out of the
  // notification, so the client refetches the conversation it already has
  // access to instead of receiving content over a side channel.
  publish(recipient, 'message', { conversationId });
  publish(userId, 'message', { conversationId });

  return {
    message: {
      id: row.id,
      body: row.body,
      isMine: true,
      requiresReview: row.requires_review,
      createdAt: row.created_at.toISOString(),
      readAt: row.read_at ? row.read_at.toISOString() : null,
    },
    contactSharingLocked: locked,
  };
}

export async function markRead(conversationId: string, userId: string): Promise<number> {
  await loadForParticipant(conversationId, userId);
  const result = await query<{ id: string }>(
    `UPDATE messages SET read_at = now()
      WHERE conversation_id = $1 AND sender_id <> $2 AND read_at IS NULL
      RETURNING id`,
    [conversationId, userId],
  );
  return result.length;
}

export async function unreadCount(userId: string): Promise<number> {
  const rows = await query<{ n: number }>(
    `SELECT count(*)::int AS n
       FROM messages ms
       JOIN conversations c ON c.id = ms.conversation_id
      WHERE ms.read_at IS NULL
        AND ms.sender_id <> $1
        AND (c.initiator_id = $1 OR c.responder_id = $1)`,
    [userId],
  );
  return rows[0]?.n ?? 0;
}
