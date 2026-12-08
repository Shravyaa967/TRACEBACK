import { query, queryOne } from '../../db/pool.js';

export interface NotificationView {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  payload: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
}

interface NotificationRow {
  id: string;
  kind: string;
  title: string;
  body: string;
  link: string | null;
  payload: Record<string, unknown>;
  read_at: Date | null;
  created_at: Date;
}

export interface ListOptions {
  unreadOnly?: boolean;
  limit?: number;
}

const toView = (row: NotificationRow): NotificationView => ({
  id: row.id,
  kind: row.kind,
  title: row.title,
  body: row.body,
  link: row.link,
  payload: row.payload ?? {},
  readAt: row.read_at ? row.read_at.toISOString() : null,
  createdAt: row.created_at.toISOString(),
});

/** Newest first. Notifications are never deleted, only marked read. */
export async function list(
  userId: string,
  opts: ListOptions = {},
): Promise<{ notifications: NotificationView[]; unread: number }> {
  const limit = opts.limit ?? 50;
  const rows = await query<NotificationRow>(
    `SELECT id, kind, title, body, link, payload, read_at, created_at
       FROM notifications
      WHERE user_id = $1
        AND (NOT COALESCE($2, false) OR read_at IS NULL)
      ORDER BY created_at DESC, id DESC
      LIMIT $3`,
    [userId, opts.unreadOnly === true, limit],
  );
  return { notifications: rows.map(toView), unread: await unreadCount(userId) };
}

/**
 * Mark notifications read. Omitting `ids` marks everything read; supplying ids
 * only ever touches rows owned by `userId` (the WHERE clause enforces it).
 */
export async function markRead(userId: string, ids?: string[]): Promise<number> {
  const rows = await query<{ id: string }>(
    `UPDATE notifications
        SET read_at = now()
      WHERE user_id = $1
        AND read_at IS NULL
        AND ($2::uuid[] IS NULL OR id = ANY($2::uuid[]))
      RETURNING id`,
    [userId, ids ?? null],
  );
  return rows.length;
}

export async function unreadCount(userId: string): Promise<number> {
  const row = await queryOne<{ n: number }>(
    'SELECT count(*)::int AS n FROM notifications WHERE user_id = $1 AND read_at IS NULL',
    [userId],
  );
  return row?.n ?? 0;
}
