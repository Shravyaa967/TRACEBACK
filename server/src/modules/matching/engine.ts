/**
 * TraceBack matching engine — deterministic, explainable report-pair scoring.
 *
 * Contract: docs/CONTRACT.md §4.
 *  * No API keys, no randomness, no clock reads: scorePair() of the same input
 *    always returns the same number.
 *  * Every signal contributes `weight × raw × 100` and every signal appears in
 *    `breakdown[]` with a human-readable note, so any score can be audited.
 *  * Signals missing on both sides (or an image missing on either side) are
 *    dropped and the remaining weights are renormalised, so absent data never
 *    penalises a report.
 *  * This is a lexical/statistical heuristic, not "AI": BM25 over our own
 *    tokenizer, haversine distance, a Levenshtein ratio and perceptual-hash
 *    Hamming distance.
 */
import {
  bm25Similarity,
  colorGroup,
  DEFAULT_BM25,
  levenshteinRatio,
  normalizeBrand,
  normalizeText,
  tokenSet,
  tokenSetF1,
  tokenize,
} from './tokenizer.js';
import { hasCoordinates, haversineKm, locationScoreForDistance } from './geo.js';
import { cosineSimilarity } from './embeddings.js';

export const ENGINE_VERSION = 'traceback-matcher/1.1.0';

export type SignalName =
  | 'category'
  | 'text'
  | 'keywords'
  | 'semantic'
  | 'color'
  | 'brand'
  | 'location'
  | 'time'
  | 'image';

export const SIGNAL_ORDER: readonly SignalName[] = [
  'category',
  'text',
  'keywords',
  'semantic',
  'color',
  'brand',
  'location',
  'time',
  'image',
];

/**
 * The weights exactly as stated in CONTRACT §4. They are listed there as
 * summing to 1.0, but the table actually sums to 1.10 — so they are divided
 * by their own total, preserving every relative importance while making
 * `DEFAULT_WEIGHTS` sum to exactly 1.0 (asserted in engine.test.ts).
 *
 * `semantic` was added by CHG-010 (see docs/CONTRACT_CHANGELOG.md): the
 * contract table lists 0.12 for it, bringing the raw total to 1.22 before the
 * same normalisation. `image` stays last because it absorbs the residual.
 */
const CONTRACT_WEIGHTS: Record<SignalName, number> = {
  category: 0.18,
  text: 0.26,
  keywords: 0.12,
  semantic: 0.12,
  color: 0.10,
  brand: 0.09,
  location: 0.15,
  time: 0.10,
  image: 0.10,
};

const WEIGHT_TOTAL = SIGNAL_ORDER.reduce((sum, name) => sum + CONTRACT_WEIGHTS[name], 0);

const SCALED_WEIGHTS = SIGNAL_ORDER.map((name) => CONTRACT_WEIGHTS[name] / WEIGHT_TOTAL);

/** Sum of all weights except the last, in SIGNAL_ORDER order. */
const PARTIAL_WEIGHT_SUM = SCALED_WEIGHTS.slice(0, SIGNAL_ORDER.length - 1)
  .reduce((sum, w) => sum + w, 0);

/**
 * Contract §4 default weights, normalised to sum to exactly 1.0.
 *
 * Looked up by name rather than by array position so inserting a signal into
 * `SIGNAL_ORDER` cannot silently shift another signal's weight. The final
 * entry absorbs any floating-point residual so a plain `.reduce` addition
 * over the object values yields precisely 1.
 */
const LAST_SIGNAL = SIGNAL_ORDER[SIGNAL_ORDER.length - 1] as SignalName;

export const DEFAULT_WEIGHTS: Record<SignalName, number> = Object.fromEntries(
  SIGNAL_ORDER.map((name, index) => [
    name,
    name === LAST_SIGNAL ? 1 - PARTIAL_WEIGHT_SUM : (SCALED_WEIGHTS[index] as number),
  ]),
) as Record<SignalName, number>;

/** Perceptual hash pair of one image (64-bit hex strings). */
export interface ImageHashSignal {
  ahash?: string | null;
  dhash?: string | null;
}

/** The subset of report columns the engine needs. All fields optional. */
export interface ReportSignals {
  categorySlug?: string | null;
  title?: string | null;
  description?: string | null;
  distinctive?: string | null;
  color?: string | null;
  brand?: string | null;
  placeLabel?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  occurredAt?: string | Date | null;
  images?: ImageHashSignal[] | null;
  /**
   * Pre-computed text embedding (see `embeddings.ts`). Supplied by the caller,
   * never computed inside `scorePair`, so the engine stays synchronous and
   * deterministic. Absent on either side drops the `semantic` signal.
   */
  embedding?: number[] | null;
}

export interface EngineConfig {
  /** Relative weights; renormalised to sum to 1 before scoring. */
  weights: Partial<Record<SignalName, number>>;
  bm25K1: number;
  bm25B: number;
  timeSigmaDays: number;
  /** Corpus size excluding the pair (see tokenizer.Bm25Corpus). */
  corpusSize?: number;
  /** Per-term document frequency excluding the pair. */
  corpusDf?: Record<string, number>;
}

export interface ScoreInput {
  lost: ReportSignals;
  found: ReportSignals;
  config?: Partial<EngineConfig>;
}

export interface Explanation {
  signal: SignalName;
  weight: number;
  raw: number;
  contribution: number;
  note: string;
}

export interface ScoreResult {
  score: number;
  breakdown: Explanation[];
  engineVersion: string;
}

interface SignalOutcome {
  raw: number;
  note: string;
  /** False → the signal is missing on both sides and is dropped. */
  available: boolean;
}

const round4 = (n: number): number => Math.round(n * 10_000) / 10_000;

function joinText(r: ReportSignals): string {
  return [r.title, r.description, r.distinctive].filter(Boolean).join(' ');
}

function joinKeywords(r: ReportSignals): string {
  return [r.title, r.description, r.distinctive, r.color, r.brand, r.placeLabel]
    .filter(Boolean)
    .join(' ');
}

function isEmpty(s: string | null | undefined): boolean {
  return !s || normalizeText(s) === '';
}

/* ── Individual signals ─────────────────────────────────────────────────── */

function scoreCategory(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const a = lost.categorySlug?.trim().toLowerCase() ?? '';
  const b = found.categorySlug?.trim().toLowerCase() ?? '';
  if (!a && !b) return { raw: 0, note: 'no category on either report — dropped', available: false };
  if (!a || !b) return { raw: 0, note: 'category present on only one report', available: true };
  if (a === b) return { raw: 1, note: `exact category "${a}"`, available: true };
  const parentOf = (slug: string): string => slug.split(/[-_/.]/)[0] ?? slug;
  const pa = parentOf(a);
  const pb = parentOf(b);
  if (pa && pa === pb) return { raw: 0.5, note: `same category branch "${pa}"`, available: true };
  return { raw: 0, note: `different categories ("${a}" vs "${b}")`, available: true };
}

function scoreText(
  lost: ReportSignals,
  found: ReportSignals,
  cfg: EngineConfig,
): SignalOutcome {
  const tokensLost = tokenize(joinText(lost));
  const tokensFound = tokenize(joinText(found));
  if (tokensLost.length === 0 && tokensFound.length === 0) {
    return { raw: 0, note: 'no text on either report — dropped', available: false };
  }
  if (tokensLost.length === 0 || tokensFound.length === 0) {
    return { raw: 0, note: 'text present on only one report', available: true };
  }
  const corpus = cfg.corpusDf
    ? {
        size: cfg.corpusSize ?? 0,
        df: new Map(Object.entries(cfg.corpusDf)),
      }
    : undefined;
  const raw = bm25Similarity(tokensLost, tokensFound, {
    k1: cfg.bm25K1,
    b: cfg.bm25B,
    ...(corpus ? { corpus } : {}),
  });
  return {
    raw,
    note: `BM25 similarity over ${tokensLost.length}+${tokensFound.length} normalised tokens (pair-local IDF)`,
    available: true,
  };
}

function scoreKeywords(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const a = tokenSet(joinKeywords(lost));
  const b = tokenSet(joinKeywords(found));
  if (a.length === 0 && b.length === 0) {
    return { raw: 0, note: 'no keywords on either report — dropped', available: false };
  }
  if (a.length === 0 || b.length === 0) {
    return { raw: 0, note: 'keywords present on only one report', available: true };
  }
  const raw = tokenSetF1(a, b);
  return { raw, note: `token-set F1 over ${a.length} vs ${b.length} unique tokens`, available: true };
}

function scoreSemantic(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const a = lost.embedding;
  const b = found.embedding;
  const present = (v: number[] | null | undefined): boolean => Array.isArray(v) && v.length > 0;
  if (!present(a) && !present(b)) {
    return { raw: 0, note: 'no embedding on either report — dropped', available: false };
  }
  if (!present(a) || !present(b)) {
    return { raw: 0, note: 'embedding present on only one report', available: true };
  }
  const similarity = cosineSimilarity(a as number[], b as number[]);
  if (similarity === null) {
    // Widths disagree (different providers) or a vector is degenerate: this is
    // "cannot compare", not "no match", so the signal is dropped, not zeroed.
    return { raw: 0, note: 'embeddings not comparable — dropped', available: false };
  }
  // Cosine runs [-1, 1]; clamping at 0 means an anti-correlated pair gains
  // nothing rather than being rewarded with a mid-range score.
  const raw = Math.max(0, similarity);
  return {
    raw: round4(raw),
    note: `cosine similarity ${similarity.toFixed(3)} over ${(a as number[]).length}-d embedding`,
    available: true,
  };
}

function scoreColor(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const a = lost.color;
  const b = found.color;
  if (isEmpty(a) && isEmpty(b)) return { raw: 0, note: 'no colour on either report — dropped', available: false };
  if (isEmpty(a) || isEmpty(b)) return { raw: 0, note: 'colour present on only one report', available: true };
  const na = normalizeText(a ?? '');
  const nb = normalizeText(b ?? '');
  if (na === nb) return { raw: 1, note: `exact colour "${na}"`, available: true };
  const ga = colorGroup(a);
  const gb = colorGroup(b);
  if (ga && ga === gb) return { raw: 0.7, note: `synonym colour group "${ga}"`, available: true };
  return { raw: 0, note: `colours differ ("${na}" vs "${nb}")`, available: true };
}

function scoreBrand(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const a = normalizeBrand(lost.brand);
  const b = normalizeBrand(found.brand);
  if (!a && !b) return { raw: 0, note: 'no brand on either report — dropped', available: false };
  if (!a || !b) return { raw: 0, note: 'brand present on only one report', available: true };
  if (a === b) return { raw: 1, note: `exact brand "${a}"`, available: true };
  const ratio = levenshteinRatio(a, b);
  if (ratio >= 0.85) return { raw: round4(ratio), note: `fuzzy brand match (ratio ${ratio.toFixed(3)})`, available: true };
  return { raw: 0, note: `different brands ("${a}" vs "${b}")`, available: true };
}

function scoreLocation(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const a = hasCoordinates(lost.latitude, lost.longitude);
  const b = hasCoordinates(found.latitude, found.longitude);
  if (!a && !b) return { raw: 0, note: 'no coordinates on either report — dropped', available: false };
  if (!a || !b) return { raw: 0, note: 'coordinates present on only one report', available: true };
  const km = haversineKm(
    lost.latitude as number,
    lost.longitude as number,
    found.latitude as number,
    found.longitude as number,
  );
  const raw = locationScoreForDistance(km);
  return { raw, note: `${km.toFixed(2)} km apart`, available: true };
}

const MS_PER_DAY = 86_400_000;

function scoreTime(lost: ReportSignals, found: ReportSignals, cfg: EngineConfig): SignalOutcome {
  const a = lost.occurredAt ? new Date(lost.occurredAt) : null;
  const b = found.occurredAt ? new Date(found.occurredAt) : null;
  const valid = (d: Date | null): d is Date => d !== null && Number.isFinite(d.getTime());
  if (!valid(a) && !valid(b)) return { raw: 0, note: 'no occurrence time on either report — dropped', available: false };
  if (!valid(a) || !valid(b)) return { raw: 0, note: 'occurrence time present on only one report', available: true };
  const sameUtcDay =
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate();
  if (sameUtcDay) return { raw: 1, note: 'same day', available: true };
  const deltaDays = Math.abs(a.getTime() - b.getTime()) / MS_PER_DAY;
  const sigma = cfg.timeSigmaDays;
  const raw = Math.exp(-0.5 * (deltaDays / sigma) ** 2);
  return {
    raw: round4(raw),
    note: `${deltaDays.toFixed(1)} days apart (Gaussian σ=${sigma}d)`,
    available: true,
  };
}

function hexToNibbles(hash: string): number[] {
  const clean = hash.toLowerCase().replace(/[^0-9a-f]/g, '');
  const nibbles: number[] = [];
  for (const ch of clean) nibbles.push(parseInt(ch, 16));
  return nibbles;
}

function hammingSimilarity(a: string, b: string): number | null {
  const na = hexToNibbles(a);
  const nb = hexToNibbles(b);
  if (na.length === 0 || nb.length === 0) return null;
  const len = Math.max(na.length, nb.length);
  let differingBits = 0;
  for (let i = 0; i < len; i += 1) {
    const x = (na[i] ?? 0) ^ (nb[i] ?? 0);
    // popcount of a 4-bit nibble
    differingBits += ((x >> 3) & 1) + ((x >> 2) & 1) + ((x >> 1) & 1) + (x & 1);
  }
  const totalBits = len * 4;
  return 1 - differingBits / totalBits;
}

function firstHash(
  images: ImageHashSignal[] | null | undefined,
  key: 'ahash' | 'dhash',
): string | null {
  for (const img of images ?? []) {
    const v = img[key];
    if (v && hexToNibbles(v).length > 0) return v;
  }
  return null;
}

function scoreImage(lost: ReportSignals, found: ReportSignals): SignalOutcome {
  const lostImages = lost.images ?? [];
  const foundImages = found.images ?? [];
  if (lostImages.length === 0 || foundImages.length === 0) {
    // Missing image is not evidence of a mismatch: drop and renormalise.
    return { raw: 0, note: 'image missing on one or both reports — dropped', available: false };
  }
  const comparisons: number[] = [];
  for (const key of ['ahash', 'dhash'] as const) {
    const ha = firstHash(lostImages, key);
    const hb = firstHash(foundImages, key);
    if (ha && hb) {
      const sim = hammingSimilarity(ha, hb);
      if (sim !== null) comparisons.push(sim);
    }
  }
  if (comparisons.length === 0) {
    return { raw: 0, note: 'images present but no comparable perceptual hashes — dropped', available: false };
  }
  const raw = comparisons.reduce((s, v) => s + v, 0) / comparisons.length;
  return {
    raw: round4(raw),
    note: `mean perceptual-hash similarity over ${comparisons.length} hash(es)`,
    available: true,
  };
}

/* ── Public API ─────────────────────────────────────────────────────────── */

function resolveConfig(config: Partial<EngineConfig> | undefined): EngineConfig {
  const merged: EngineConfig = {
    weights: { ...DEFAULT_WEIGHTS, ...(config?.weights ?? {}) },
    bm25K1: config?.bm25K1 ?? DEFAULT_BM25.k1,
    bm25B: config?.bm25B ?? DEFAULT_BM25.b,
    timeSigmaDays: config?.timeSigmaDays ?? 7,
    ...(config?.corpusSize !== undefined ? { corpusSize: config.corpusSize } : {}),
    ...(config?.corpusDf !== undefined ? { corpusDf: config.corpusDf } : {}),
  };
  // Renormalise caller-supplied relative weights so the total is exactly 1.
  let sum = 0;
  for (const name of SIGNAL_ORDER) sum += merged.weights[name] ?? 0;
  if (sum > 0 && sum !== 1) {
    for (const name of SIGNAL_ORDER) {
      const w = merged.weights[name] ?? 0;
      merged.weights[name] = w / sum;
    }
  }
  return merged;
}

/**
 * Score a lost/found report pair. Fully deterministic: same input → same
 * output, always.
 */
export function scorePair(input: ScoreInput): ScoreResult {
  const cfg = resolveConfig(input.config);
  const { lost, found } = input;

  const outcomes: Record<SignalName, SignalOutcome> = {
    category: scoreCategory(lost, found),
    text: scoreText(lost, found, cfg),
    keywords: scoreKeywords(lost, found),
    semantic: scoreSemantic(lost, found),
    color: scoreColor(lost, found),
    brand: scoreBrand(lost, found),
    location: scoreLocation(lost, found),
    time: scoreTime(lost, found, cfg),
    image: scoreImage(lost, found),
  };

  // Renormalise over the signals that are actually computable for this pair.
  let availableWeight = 0;
  for (const name of SIGNAL_ORDER) {
    if (outcomes[name].available) availableWeight += cfg.weights[name] ?? 0;
  }

  const breakdown: Explanation[] = [];
  let total = 0;
  for (const name of SIGNAL_ORDER) {
    const outcome = outcomes[name];
    const baseWeight = cfg.weights[name] ?? 0;
    const weight = outcome.available && availableWeight > 0 ? baseWeight / availableWeight : 0;
    const raw = outcome.available ? round4(outcome.raw) : 0;
    const contribution = round4(weight * raw * 100);
    total += contribution;
    breakdown.push({ signal: name, weight: round4(weight), raw, contribution, note: outcome.note });
  }

  const score = Math.min(100, Math.max(0, Math.round(total)));
  return { score, breakdown, engineVersion: ENGINE_VERSION };
}
