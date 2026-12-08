import { Pool, PoolClient, type QueryResultRow } from 'pg';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';

export const pool = new Pool({
  connectionString: env.DATABASE_URL,
  max: env.NODE_ENV === 'test' ? 4 : 12,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
  ssl: env.DATABASE_SSL ? { rejectUnauthorized: false } : undefined,
});

pool.on('error', (err) => logger.error('postgres pool error', { message: err.message }));

export type Params = readonly unknown[];

/** Parameterised query helper — the only way SQL is executed in this app. */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: Params = [],
): Promise<T[]> {
  const started = Date.now();
  try {
    const res = await pool.query<T>(text, params as unknown[]);
    if (env.NODE_ENV === 'development' && Date.now() - started > 250) {
      logger.warn('slow query', { ms: Date.now() - started, sql: text.slice(0, 160) });
    }
    return res.rows;
  } catch (err) {
    logger.error('query failed', {
      sql: text.slice(0, 200),
      message: err instanceof Error ? err.message : String(err),
    });
    throw err;
  }
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: Params = [],
): Promise<T | null> {
  const rows = await query<T>(text, params);
  return rows[0] ?? null;
}

/** Run `fn` inside a transaction; rolls back on any throw. */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      /* connection already broken — original error is what matters */
    }
    throw err;
  } finally {
    client.release();
  }
}

/** Prepared statement cache used by the hot search/matching paths. */
const cache = new Map<string, { name: string; text: string }>();
let counter = 0;

export async function cachedQuery<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: Params = [],
): Promise<T[]> {
  let entry = cache.get(text);
  if (!entry) {
    counter += 1;
    entry = { name: `q${counter}`, text };
    cache.set(text, entry);
  }
  const res = await pool.query<T>({ text: entry.text, name: entry.name, values: params as unknown[] });
  return res.rows;
}

export async function healthCheck(): Promise<boolean> {
  try {
    const row = await queryOne<{ ok: number }>('SELECT 1 AS ok');
    return row?.ok === 1;
  } catch {
    return false;
  }
}

export async function closePool(): Promise<void> {
  await pool.end();
}
