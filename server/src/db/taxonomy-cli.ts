/**
 * Insert the default categories and places if they are missing.
 *
 * Idempotent (`ON CONFLICT DO NOTHING`), so it is safe to run on every
 * deploy. Unlike `npm run seed` this creates NO demonstration data and NO
 * accounts — it only makes the taxonomy needed to file a report.
 *
 * Usage: npm run seed:taxonomy
 */
import { seedTaxonomy } from './taxonomySeed.js';
import { logger } from '../lib/logger.js';
import { pool } from './pool.js';

try {
  const r = await seedTaxonomy();
  logger.info('taxonomy ready', { categoriesInserted: r.categories, placesInserted: r.places });
  await pool.end();
  process.exit(0);
} catch (err) {
  logger.error('taxonomy seed failed', { message: err instanceof Error ? err.message : String(err) });
  await pool.end();
  process.exit(1);
}
