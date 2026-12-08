import { Router, type Request, type Response } from 'express';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { basename, join, normalize, sep } from 'node:path';
import { env } from '../../config/env.js';
import { notFound } from '../../lib/errors.js';

/**
 * Serves user uploads from `env.UPLOAD_DIR`.
 *
 * Path traversal is the only real risk here, so the filename is reduced to its
 * basename and then re-checked: if the resolved path is not strictly inside the
 * upload directory the request 404s. Nothing else (no directory listing, no
 * range requests, no query-string passthrough) is exposed.
 */
export const uploadsRouter: Router = Router();

const UPLOAD_ROOT = normalize(join(process.cwd(), env.UPLOAD_DIR));

uploadsRouter.get('/uploads/:filename', (req: Request, res: Response) => {
  const raw = typeof req.params.filename === 'string' ? req.params.filename : '';
  const safe = basename(raw);

  // Reject anything that is not a plain, single-segment filename.
  if (!safe || safe !== raw || safe.includes('..') || safe.includes(sep)) {
    throw notFound('Image not found.');
  }

  const full = normalize(join(UPLOAD_ROOT, safe));
  if (!full.startsWith(UPLOAD_ROOT + sep)) throw notFound('Image not found.');
  if (!existsSync(full) || !statSync(full).isFile()) throw notFound('Image not found.');

  // WebP is the only format this app writes (see images.ts).
  if (!safe.toLowerCase().endsWith('.webp')) throw notFound('Image not found.');

  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Uploads are immutable — they are replaced, never edited in place.
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');

  const stream = createReadStream(full);
  stream.on('error', () => {
    if (!res.headersSent) res.status(404).end();
    else res.end();
  });
  stream.pipe(res);
});
