import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import sharp, { type Sharp } from 'sharp';
import { env } from '../../config/env.js';
import { badRequest } from '../../lib/errors.js';
import { publicId as newPublicId } from '../../lib/crypto.js';

/**
 * Image intake: every upload is decoded for real, re-encoded to WebP, and
 * fingerprinted with two perceptual hashes plus a dominant colour.
 *
 * Why re-encode instead of storing the original:
 *  - a renamed `.exe` fails `sharp.decode()` and is rejected;
 *  - EXIF (which can contain GPS coordinates) is stripped;
 *  - WebP at ≤1600 px keeps the database small;
 *  - aHash/dHash give the matching engine a stable visual signal for free.
 */

export const MAX_IMAGES_PER_REPORT = 6;
const MAX_EDGE = 1600;

const ALLOWED_INPUT = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);

export interface ProcessedImage {
  storageKey: string;
  publicUrl: string;
  mime: string;
  bytes: number;
  width: number;
  height: number;
  ahash: string;
  dhash: string;
  dominantColor: string;
}

/** Reject anything whose *declared* type is not on the allow-list. */
export function assertImageMime(mime: string): void {
  if (!ALLOWED_INPUT.has(mime)) {
    throw badRequest('Only JPEG, PNG, WebP or AVIF images can be uploaded.');
  }
}

/**
 * Decode → resize → WebP, then hash. Throws `AppError(400)` when sharp cannot
 * read the bytes, which is how a spoofed file type is caught.
 */
export async function processImage(buffer: Buffer, reportPublicId: string): Promise<ProcessedImage> {
  let pipeline: Sharp;
  try {
    pipeline = sharp(buffer, { failOn: 'error' });
    // Force a decode now so corrupt/truncated files fail before we write anything.
    await pipeline.metadata();
  } catch {
    throw badRequest('That file could not be read as an image. Try re-saving it as JPEG or PNG.');
  }

  const resized = pipeline
    .rotate() // honour EXIF orientation before we strip the metadata
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82, effort: 4 });

  const { data, info } = await resized.toBuffer({ resolveWithObject: true });

  const ahash = await averageHash(data, info.width, info.height);
  const dhash = await differenceHash(data, info.width, info.height);
  const dominantColor = await dominantColour(data);

  const storageKey = `${reportPublicId}_${randomBytes(10).toString('hex')}.webp`;
  const dir = join(env.UPLOAD_DIR);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, storageKey), data);

  return {
    storageKey,
    publicUrl: `${env.API_BASE_URL}/uploads/${storageKey}`,
    mime: 'image/webp',
    bytes: data.length,
    width: info.width,
    height: info.height,
    ahash,
    dhash,
    dominantColor,
  };
}

/** Delete a stored file; a missing file is not an error (idempotent cleanup). */
export async function removeStoredFile(storageKey: string): Promise<void> {
  // `basename` neutralises any path segment a caller might have smuggled in.
  const safe = storageKey.split(/[\\/]/).pop() ?? '';
  if (!safe || safe !== storageKey) return;
  try {
    await unlink(join(env.UPLOAD_DIR, safe));
  } catch {
    /* already gone */
  }
}

/* ── Perceptual hashing ─────────────────────────────────────────────────── */

/** 64-bit average hash: greyscale → 8×8 → threshold on the mean. */
async function averageHash(buf: Buffer, width: number, height: number): Promise<string> {
  const raw = await sharp(buf)
    .greyscale()
    .resize(8, 8, { fit: 'fill' })
    .raw()
    .toBuffer();
  let total = 0;
  for (let i = 0; i < 64; i += 1) total += raw[i] ?? 0;
  const mean = total / 64;
  let bits = '';
  for (let i = 0; i < 64; i += 1) bits += (raw[i] ?? 0) >= mean ? '1' : '0';
  void width;
  void height;
  return bits;
}

/** 64-bit difference hash: compare each pixel to its right neighbour on a 9×8 grid. */
async function differenceHash(buf: Buffer, width: number, height: number): Promise<string> {
  const raw = await sharp(buf)
    .greyscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer();
  let bits = '';
  for (let row = 0; row < 8; row += 1) {
    for (let col = 0; col < 8; col += 1) {
      const left = raw[row * 9 + col] ?? 0;
      const right = raw[row * 9 + col + 1] ?? 0;
      bits += left > right ? '1' : '0';
    }
  }
  void width;
  void height;
  return bits;
}

/** Dominant colour as `#rrggbb`, sampled from a downscaled 4×4 average. */
async function dominantColour(buf: Buffer): Promise<string> {
  try {
    const raw = await sharp(buf).resize(4, 4, { fit: 'fill' }).removeAlpha().raw().toBuffer();
    let r = 0;
    let g = 0;
    let b = 0;
    const pixels = 16;
    for (let i = 0; i < pixels; i += 1) {
      r += raw[i * 3] ?? 0;
      g += raw[i * 3 + 1] ?? 0;
      b += raw[i * 3 + 2] ?? 0;
    }
    const hex = (n: number): string => Math.round(n / pixels).toString(16).padStart(2, '0');
    return `#${hex(r)}${hex(g)}${hex(b)}`;
  } catch {
    return '#888888';
  }
}

/** Generate a fresh public id for a report row. */
export const newReportPublicId = (): string => newPublicId('rep');
