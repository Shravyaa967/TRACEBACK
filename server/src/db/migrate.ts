import { readdir, readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './pool.js';
import { logger } from '../lib/logger.js';

const here = dirname(fileURLToPath(import.meta.url));
/**
 * Migrations live in `server/migrations`. When compiled to `dist/` the files
 * are still resolved from source location, so both `tsx` and `node dist` work.
 */
const MIGRATIONS_DIR = resolve(here, '..', '..', 'migrations');

const CREATE_TABLE = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  name        TEXT PRIMARY KEY,
  checksum    TEXT NOT NULL,
  applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

export interface MigrationResult {
  applied: string[];
  skipped: string[];
}

export async function migrate(verbose = true): Promise<MigrationResult> {
  await pool.query(CREATE_TABLE);
  const files = (await readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const applied: string[] = [];
  const skipped: string[] = [];

  for (const file of files) {
    const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
    const checksum = (await import('node:crypto')).createHash('sha256').update(sql).digest('hex');
    const existing = await pool.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE name = $1',
      [file],
    );

    if (existing.rowCount && existing.rows[0]?.checksum !== checksum) {
      throw new Error(
        `Migration ${file} changed after it was applied.\n` +
          'Create a new migration file instead of editing an applied one.',
      );
    }
    if (existing.rowCount) {
      skipped.push(file);
      continue;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)', [
        file,
        checksum,
      ]);
      await client.query('COMMIT');
      applied.push(file);
      if (verbose) logger.info('migration applied', { file });
    } catch (err) {
      await client.query('ROLLBACK');
      throw new Error(
        `Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`,
        { cause: err },
      );
    } finally {
      client.release();
    }
  }

  return { applied, skipped };
}

// CLI entry point: `npm run migrate -w server`
export async function runMigrateCli(): Promise<void> {
  try {
    const r = await migrate();
    logger.info('migrations complete', { applied: r.applied.length, skipped: r.skipped.length });
    await pool.end();
    process.exit(0);
  } catch (err) {
    logger.error('migration failed', { message: err instanceof Error ? err.message : String(err) });
    await pool.end();
    process.exit(1);
  }
}
