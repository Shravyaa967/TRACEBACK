import { randomInt } from 'node:crypto';
import QRCode from 'qrcode';
import { env } from '../../config/env.js';
import { query, queryOne } from '../../db/pool.js';
import { writeAudit } from '../../lib/audit.js';
import { badRequest, forbidden, notFound } from '../../lib/errors.js';
import { createRelayConversation } from '../messaging/messaging.service.js';
import { notify } from '../notifications/notify.js';
import type { CreateTagInput } from './qr.schemas.js';

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const TAG_ID_LENGTH = 16;

/**
 * `tk_` + 16 unbiased base62 characters ≈ 95 bits of entropy, so public tag
 * ids cannot be enumerated or guessed. `randomInt` is backed by the OS CSPRNG
 * and rejection-samples internally, so there is no modulo bias.
 */
export function newTagPublicId(): string {
  let out = '';
  for (let i = 0; i < TAG_ID_LENGTH; i += 1) {
    out += BASE62[randomInt(BASE62.length)];
  }
  return `tk_${out}`;
}

export const tagUrl = (publicId: string): string => `${env.CLIENT_URL}/t/${publicId}`;

export interface TagView {
  publicId: string;
  purpose: string;
  status: string;
  url: string;
  reportPublicId: string | null;
  reportTitle: string | null;
  scanCount: number;
  lastScannedAt: string | null;
  createdAt: string;
}

interface TagRow {
  id: string;
  public_id: string;
  report_id: string | null;
  owner_user_id: string | null;
  purpose: string;
  status: string;
  scan_count: number;
  last_scanned_at: Date | null;
  created_at: Date;
  expires_at: Date | null;
  report_public_id: string | null;
  report_title: string | null;
}

const TAG_SELECT = `
  SELECT t.id, t.public_id, t.report_id, t.owner_user_id, t.purpose, t.status,
         t.scan_count, t.last_scanned_at, t.created_at, t.expires_at,
         r.public_id AS report_public_id, r.title AS report_title
    FROM qr_tags t
    LEFT JOIN item_reports r ON r.id = t.report_id`;

const RETURNING = `
  RETURNING id, public_id, report_id, owner_user_id, purpose, status,
            scan_count, last_scanned_at, created_at, expires_at`;

const toTagView = (row: TagRow): TagView => ({
  publicId: row.public_id,
  purpose: row.purpose,
  status: row.status,
  url: tagUrl(row.public_id),
  reportPublicId: row.report_public_id,
  reportTitle: row.report_title,
  scanCount: row.scan_count,
  lastScannedAt: row.last_scanned_at ? row.last_scanned_at.toISOString() : null,
  createdAt: row.created_at.toISOString(),
});

/* ── Creation ───────────────────────────────────────────────────────────── */

export interface CreatedTag {
  tag: TagView;
  url: string;
  pngDataUrl: string;
}

export async function createTag(userId: string, input: CreateTagInput): Promise<CreatedTag> {
  let reportId: string | null = null;

  if (input.reportPublicId) {
    const report = await queryOne<{ id: string; owner_user_id: string }>(
      'SELECT id, owner_user_id FROM item_reports WHERE public_id = $1',
      [input.reportPublicId],
    );
    if (!report) throw notFound('Report not found.');
    if (report.owner_user_id !== userId) throw forbidden('You can only tag your own reports.');
    reportId = report.id;
  }

  const publicId = newTagPublicId();
  const inserted = await queryOne<TagRow>(
    `INSERT INTO qr_tags (public_id, report_id, owner_user_id, purpose, status)
     VALUES ($1, $2, $3, $4, $5)
     ${RETURNING}`,
    [publicId, reportId, userId, input.purpose, reportId ? 'BOUND' : 'ACTIVE'],
  );
  if (!inserted) throw badRequest('Could not create the tag.');

  const [full] = await query<TagRow>(`${TAG_SELECT} WHERE t.public_id = $1`, [publicId]);
  const tag = full ? toTagView(full) : toTagView({ ...inserted, report_public_id: null, report_title: null });

  const url = tagUrl(publicId);
  const pngDataUrl = await QRCode.toDataURL(url, {
    width: 512,
    margin: 1,
    color: { dark: '#0B1220', light: '#FFFFFF' },
  });

  return { tag, url, pngDataUrl };
}

export async function listTags(userId: string): Promise<TagView[]> {
  const rows = await query<TagRow>(`${TAG_SELECT} WHERE t.owner_user_id = $1 ORDER BY t.created_at DESC`, [userId]);
  return rows.map(toTagView);
}

export async function revokeTag(publicId: string, userId: string): Promise<TagView> {
  const row = await queryOne<TagRow>(`${TAG_SELECT} WHERE t.public_id = $1`, [publicId]);
  if (!row) throw notFound('Tag not found.');
  if (row.owner_user_id !== userId) throw forbidden('You can only revoke your own tags.');
  if (row.status === 'REVOKED') return toTagView(row);

  const updated = await query<TagRow>(
    `UPDATE qr_tags SET status = 'REVOKED' WHERE public_id = $1 ${RETURNING}`,
    [publicId],
  );
  const next = updated[0];
  if (!next) throw notFound('Tag not found.');
  return toTagView({ ...next, report_public_id: row.report_public_id, report_title: row.report_title });
}

/* ── Public payload (what a finder's phone sees) ────────────────────────── */

export interface PublicTagView {
  publicId: string;
  purpose: string;
  status: string;
  message: string;
  report: { publicId: string; type: string; title: string } | null;
  canClaim: boolean;
}

const PURPOSE_MESSAGES: Record<string, string> = {
  label:
    'Found this item? Open TraceBack to let its owner know — you can message them without sharing contact details.',
  claim: 'This item already has a claim in progress. Open TraceBack to follow how the return is going.',
  handover: 'This item is being returned to its owner. Open TraceBack to confirm the handover.',
};

const NOT_CLAIMABLE_REPORT_STATUS = new Set(['DRAFT', 'EXPIRED', 'ARCHIVED', 'RECOVERED']);

interface PublicTagRow {
  public_id: string;
  purpose: string;
  status: string;
  expires_at: Date | null;
  report_public_id: string | null;
  report_title: string | null;
  report_type: string | null;
  report_status: string | null;
  is_public: boolean | null;
}

/**
 * Resolve a tag for an anonymous visitor. Returns the minimum needed to act —
 * never the owner's email, phone or coordinates.
 */
export async function getPublicTag(publicId: string): Promise<PublicTagView> {
  const row = await queryOne<PublicTagRow>(
    `SELECT t.public_id, t.purpose, t.status, t.expires_at,
            r.public_id AS report_public_id, r.title AS report_title,
            r.type AS report_type, r.status AS report_status, r.is_public AS is_public
       FROM qr_tags t
       LEFT JOIN item_reports r ON r.id = t.report_id
      WHERE t.public_id = $1`,
    [publicId],
  );
  if (!row) throw notFound('We could not find that tag. It may have been removed.');
  if (row.status === 'REVOKED' || row.status === 'EXPIRED') {
    throw notFound('This tag is no longer active. Ask the owner for a new one.');
  }
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    throw notFound('This tag has expired. Ask the owner for a new one.');
  }

  const reportVisible =
    row.report_public_id !== null && row.is_public === true && row.report_type !== null;
  const canClaim =
    reportVisible &&
    row.report_type === 'found' &&
    row.report_status !== null &&
    !NOT_CLAIMABLE_REPORT_STATUS.has(row.report_status);

  return {
    publicId: row.public_id,
    purpose: row.purpose,
    status: row.status,
    message: PURPOSE_MESSAGES[row.purpose] ?? PURPOSE_MESSAGES['label'] ?? '',
    report: reportVisible
      ? { publicId: row.report_public_id as string, type: row.report_type as string, title: row.report_title as string }
      : null,
    canClaim,
  };
}

/* ── Scanning ───────────────────────────────────────────────────────────── */

export interface ScanResult {
  message: string;
  scanCount: number;
  ownTag?: boolean;
  relayedToOwner?: boolean;
  conversationId?: string;
  report?: { publicId: string; type: string; title: string } | null;
}

export async function recordScan(publicId: string, scannerId: string): Promise<ScanResult> {
  const row = await queryOne<TagRow>(`${TAG_SELECT} WHERE t.public_id = $1`, [publicId]);
  if (!row) throw notFound('We could not find that tag. It may have been removed.');
  if (row.status === 'REVOKED' || row.status === 'EXPIRED') {
    throw notFound('This tag is no longer active. Ask the owner for a new one.');
  }
  if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
    throw notFound('This tag has expired. Ask the owner for a new one.');
  }

  const updated = await query<{ scan_count: number }>(
    `UPDATE qr_tags SET scan_count = scan_count + 1, last_scanned_at = now()
      WHERE public_id = $1
      RETURNING scan_count`,
    [publicId],
  );
  const scanCount = updated[0]?.scan_count ?? row.scan_count + 1;

  await writeAudit({
    action: 'qr.scanned',
    actorId: scannerId,
    entityType: 'qr_tag',
    entityId: row.public_id,
    metadata: { scanCount },
  });

  if (!row.report_id) {
    return {
      message: 'This tag is not linked to a report yet, so there is nothing to claim.',
      scanCount,
      report: null,
    };
  }

  const report = await queryOne<{
    public_id: string;
    type: string;
    title: string;
    owner_user_id: string;
    is_public: boolean;
  }>(
    'SELECT public_id, type, title, owner_user_id, is_public FROM item_reports WHERE id = $1',
    [row.report_id],
  );
  if (!report || !report.is_public) {
    return { message: 'The item this tag belongs to is no longer listed.', scanCount, report: null };
  }

  const reportSummary = { publicId: report.public_id, type: report.type, title: report.title };

  if (report.owner_user_id === scannerId) {
    return {
      message: 'This is your own return tag — attach it to the item so a finder can scan it.',
      scanCount,
      ownTag: true,
      report: reportSummary,
    };
  }

  const relay = await createRelayConversation(row.report_id, scannerId);
  if (relay.requiresOwner) {
    return { message: 'This is your own return tag.', scanCount, ownTag: true, report: reportSummary };
  }

  await notify(
    report.owner_user_id,
    'qr_scanned',
    'Your return tag was scanned',
    'Someone scanned the QR tag on your item and can now reach you through TraceBack.',
    `/messages/${relay.conversationId}`,
    { reportPublicId: report.public_id, conversationId: relay.conversationId },
  );

  return {
    message: 'The owner has been notified. Start a conversation to arrange the return.',
    scanCount,
    relayedToOwner: true,
    conversationId: relay.conversationId,
    report: reportSummary,
  };
}
