import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './lib/logger.js';
import { pool } from './db/pool.js';
import { runMaintenance } from './modules/admin/maintenance.js';
import { expireStaleHandovers } from './modules/handover/handover.service.js';

/**
 * Run housekeeping on a timer. Failures are logged and swallowed — a broken
 * sweep must never take the API down, and the next tick retries anyway.
 * `unref()` keeps the timer from holding the process open during shutdown.
 */
const MAINTENANCE_INTERVAL_MS = 60 * 60 * 1000; // hourly

async function scheduleMaintenance(): Promise<void> {
  const tick = async (): Promise<void> => {
    try {
      const [summary, expiredHandovers] = await Promise.all([
        runMaintenance(),
        expireStaleHandovers(),
      ]);
      logger.info('maintenance complete', { ...summary, expiredHandovers });
    } catch (err) {
      logger.error('maintenance run failed', {
        message: err instanceof Error ? err.message : String(err),
      });
    }
  };

  await tick();
  setInterval(tick, MAINTENANCE_INTERVAL_MS).unref();
}

async function main(): Promise<void> {
  // Fail fast if the database is unreachable, rather than 500-ing per request.
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    logger.error('cannot reach the database', {
      message: err instanceof Error ? err.message : String(err),
      hint: 'Start PostgreSQL and check DATABASE_URL in .env, then run: npm run migrate',
    });
    process.exit(1);
  }

  const app = createApp();
  const server = app.listen(env.PORT, () => {
    logger.info('TraceBack API listening', {
      port: env.PORT,
      env: env.NODE_ENV,
      client: env.CLIENT_URL,
    });
  });

  const shutdown = (signal: string) => {
    logger.info('shutting down', { signal });
    server.close(() => {
      void pool.end().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    logger.error('unhandled rejection', { reason: String(reason) });
  });

  // Start after the server is listening so a slow sweep never delays boot.
  void scheduleMaintenance();
}

void main();
