/**
 * Pluggable embedding providers for the matching engine.
 *
 * The engine itself stays a pure, synchronous, deterministic function (see
 * `engine.ts`): it never calls a provider and never waits on I/O. Instead it
 * scores a *pre-computed* vector that arrives on `ReportSignals.embedding`.
 * That split is deliberate and is what makes the interface genuinely pluggable:
 *
 *   provider (async, replaceable)  --embed()-->  number[]
 *                                                 |
 *   engine (sync, deterministic)  <--scorePair---+
 *
 * Two implementations ship today:
 *
 *   - `FeatureHashEmbeddingProvider` -- the default. A real, dependency-free
 *     embedding: character n-grams (3-5) plus stemmed word tokens are hashed
 *     into a fixed-width signed vector and L2-normalised. It captures
 *     sub-word and morphological similarity that pure token overlap misses
 *     ("headphones" ~ "headphone", "umbrella" ~ "umbrellas", light typos).
 *     Fully deterministic: no model weights, no API key, no randomness.
 *
 *   - Any future CLIP / sentence-transformers / pgvector backend implements
 *     the same three members and is selected by name. Nothing in the engine
 *     changes when that happens.
 *
 * Contract: docs/CONTRACT.md section 4 and docs/CONTRACT_CHANGELOG.md CHG-010.
 */
import { normalizeText, tokenize } from './tokenizer.js';

/** Anything that can turn text into a vector. Async so real backends fit. */
export interface EmbeddingProvider {
  /** Stable identifier, surfaced in logs and match explanations. */
  readonly name: string;
  /** Vector width. Vectors from different providers must never be compared. */
  readonly dimension: number;
  embed(text: string): Promise<number[]>;
  embedBatch(texts: string[]): Promise<number[][]>;
}

/**
 * Cosine similarity in [-1, 1].
 *
 * Returns `null` when a comparison is impossible: mismatched widths (two
 * different providers), a zero vector (empty text), or a non-finite entry.
 * Callers must treat `null` as "signal unavailable", never as zero.
 */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number | null {
  if (a.length === 0 || a.length !== b.length) return null;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i] as number;
    const y = b[i] as number;
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  if (normA <= 0 || normB <= 0) return null;
  const value = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  if (!Number.isFinite(value)) return null;
  // Guard against floating-point drift pushing the ratio outside [-1, 1].
  return Math.max(-1, Math.min(1, value));
}

/** 32-bit FNV-1a. Stable across runs and platforms -- required for determinism. */
function fnv1a(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Yield every feature of a text: stemmed word tokens and character n-grams
 * of length 3-5 over a space-padded normalised string.
 *
 * The padding makes cross-word n-grams participate, which is what lets the
 * vector notice word order and adjacency rather than only membership.
 */
function* textFeatures(text: string): Generator<string> {
  for (const token of tokenize(text)) yield `w:${token}`;
  const normalized = normalizeText(text);
  if (!normalized) return;
  const padded = ` ${normalized} `;
  for (const n of [3, 4, 5]) {
    for (let i = 0; i + n <= padded.length; i += 1) {
      yield `c${n}:${padded.slice(i, i + n)}`;
    }
  }
}

export interface FeatureHashOptions {
  dimension?: number;
}

/**
 * Deterministic feature-hashing ("hashing trick") embedder.
 *
 * Each feature is mapped to a bucket by one hash and to a sign by a second,
 * independently salted hash, so collisions cancel rather than accumulate a
 * bias. The result is L2-normalised, making cosine similarity a plain dot
 * product for callers that want it.
 */
export class FeatureHashEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'feature-hash';
  readonly dimension: number;

  constructor(options: FeatureHashOptions = {}) {
    const dimension = options.dimension ?? 256;
    if (!Number.isInteger(dimension) || dimension < 8) {
      throw new Error('Embedding dimension must be an integer of at least 8.');
    }
    this.dimension = dimension;
  }

  embed(text: string): Promise<number[]> {
    return Promise.resolve(this.embedSync(text));
  }

  embedBatch(texts: string[]): Promise<number[][]> {
    return Promise.resolve(texts.map((t) => this.embedSync(t)));
  }

  /** Synchronous core -- used directly by tests and by hot scoring paths. */
  embedSync(text: string): number[] {
    const vector = new Array<number>(this.dimension).fill(0);
    let features = 0;
    for (const feature of textFeatures(text)) {
      const bucket = fnv1a(feature) % this.dimension;
      // Separate salt keeps the sign independent of the bucket choice.
      const sign = fnv1a(`${feature} sign`) & 1 ? 1 : -1;
      vector[bucket] = (vector[bucket] as number) + sign;
      features += 1;
    }
    if (features === 0) return vector;
    let norm = 0;
    for (const value of vector) norm += value * value;
    if (norm <= 0) return vector;
    const scale = 1 / Math.sqrt(norm);
    for (let i = 0; i < vector.length; i += 1) {
      vector[i] = (vector[i] as number) * scale;
    }
    return vector;
  }
}

/** Registry of every embedder that may be selected by name. */
const PROVIDERS: Readonly<Record<string, () => EmbeddingProvider>> = Object.freeze({
  'feature-hash': () => new FeatureHashEmbeddingProvider(),
});

/** Names selectable via `EMBEDDING_PROVIDER`, in registration order. */
export const EMBEDDING_PROVIDER_NAMES: readonly string[] = Object.freeze(Object.keys(PROVIDERS));

/** Default when `EMBEDDING_PROVIDER` is unset or unknown. */
export const DEFAULT_EMBEDDING_PROVIDER = 'feature-hash';

/**
 * Build a provider by name. An unrecognised name falls back to the default
 * rather than throwing: a typo in configuration must not take the API down.
 */
export function createEmbeddingProvider(name?: string | null): EmbeddingProvider {
  const key = (name ?? DEFAULT_EMBEDDING_PROVIDER).trim().toLowerCase();
  const factory = PROVIDERS[key];
  return factory ? factory() : new FeatureHashEmbeddingProvider();
}

/** The join of free-text fields an embedder should see for one report. */
export function embeddingText(parts: ReadonlyArray<string | null | undefined>): string {
  return parts.filter((p): p is string => typeof p === 'string' && p.trim() !== '').join(' ');
}
