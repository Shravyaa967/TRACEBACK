import { describe, expect, it } from 'vitest';
import {
  createEmbeddingProvider,
  cosineSimilarity,
  DEFAULT_EMBEDDING_PROVIDER,
  embeddingText,
  EMBEDDING_PROVIDER_NAMES,
  FeatureHashEmbeddingProvider,
  type EmbeddingProvider,
} from './embeddings.js';

const provider = new FeatureHashEmbeddingProvider();

describe('FeatureHashEmbeddingProvider', () => {
  it('exposes a stable name and a positive dimension', () => {
    expect(provider.name).toBe('feature-hash');
    expect(provider.dimension).toBe(256);
    expect(Number.isInteger(provider.dimension)).toBe(true);
  });

  it('produces a vector of exactly the declared width', () => {
    const vector = provider.embedSync('Black Sony WH-1000XM4 headphones');
    expect(vector).toHaveLength(provider.dimension);
    expect(vector.every((v) => Number.isFinite(v))).toBe(true);
  });

  it('is L2-normalised so cosine becomes a plain dot product', () => {
    const vector = provider.embedSync('a blue water bottle with a cat sticker');
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it('is deterministic — the same text always yields the identical vector', () => {
    const text = 'Red umbrella left on bus 42';
    expect(provider.embedSync(text)).toEqual(provider.embedSync(text));
  });

  it('returns an all-zero vector when there is no text at all', () => {
    expect(provider.embedSync('')).toEqual(new Array(256).fill(0));
    expect(provider.embedSync('   ')).toEqual(new Array(256).fill(0));
    expect(provider.embedSync('!!! ...')).toEqual(new Array(256).fill(0));
  });

  it('still embeds stopword-only text via character n-grams', () => {
    // `tokenize` drops stopwords from the word features, but the n-gram stream
    // is independent of the stopword list, so the vector stays non-zero.
    const vector = provider.embedSync('the and of');
    expect(vector.some((v) => v !== 0)).toBe(true);
    expect(Math.sqrt(vector.reduce((s, v) => s + v * v, 0))).toBeCloseTo(1, 6);
  });

  it('ranks similar text above unrelated text', () => {
    const query = provider.embedSync('black sony noise cancelling headphones');
    const similar = provider.embedSync('black sony headphones with scratch on cup');
    const unrelated = provider.embedSync('torn paper receipt found near cafeteria');

    const simScore = cosineSimilarity(query, similar) ?? -1;
    const unrScore = cosineSimilarity(query, unrelated) ?? -1;
    expect(simScore).toBeGreaterThan(unrScore);
    expect(simScore).toBeGreaterThan(0.2);
  });

  it('captures morphological similarity that exact token overlap misses', () => {
    // "umbrellas" stems to "umbrella" for the word feature, and the shared
    // character n-grams keep the vectors close even before stemming.
    const a = provider.embedSync('I lost my umbrella');
    const b = provider.embedSync('found two umbrellas by the gate');
    const c = provider.embedSync('serial number on the laptop chassis');
    expect(cosineSimilarity(a, b)).toBeGreaterThan(cosineSimilarity(a, c));
  });

  it('respects a custom dimension and rejects invalid ones', () => {
    const small = new FeatureHashEmbeddingProvider({ dimension: 32 });
    expect(small.embedSync('blue bottle')).toHaveLength(32);
    expect(() => new FeatureHashEmbeddingProvider({ dimension: 4 })).toThrow();
    expect(() => new FeatureHashEmbeddingProvider({ dimension: 2.5 })).toThrow();
  });

  it('embedBatch matches embed() element for element', async () => {
    const texts = ['black headphones', '', 'red umbrella'];
    const batch = await provider.embedBatch(texts);
    expect(batch).toHaveLength(texts.length);
    for (let i = 0; i < texts.length; i += 1) {
      expect(batch[i]).toEqual(provider.embedSync(texts[i] as string));
    }
  });

  it('satisfies the EmbeddingProvider contract structurally', () => {
    const asInterface: EmbeddingProvider = provider;
    expect(typeof asInterface.embed).toBe('function');
    expect(typeof asInterface.embedBatch).toBe('function');
    expect(asInterface.name).toBe(provider.name);
    expect(asInterface.dimension).toBe(provider.dimension);
  });
});

describe('cosineSimilarity', () => {
  const v = provider.embedSync('black sony headphones');

  it('returns 1 for identical vectors', () => {
    expect(cosineSimilarity(v, v)).toBeCloseTo(1, 9);
  });

  it('returns null for mismatched widths (different providers)', () => {
    expect(cosineSimilarity(v, v.slice(0, 16))).toBeNull();
  });

  it('returns null for zero vectors (empty text)', () => {
    const zero = new Array(256).fill(0);
    expect(cosineSimilarity(zero, v)).toBeNull();
    expect(cosineSimilarity(zero, zero)).toBeNull();
    expect(cosineSimilarity([], [])).toBeNull();
  });

  it('returns null when any component is not finite', () => {
    const broken = [...v];
    broken[3] = Number.NaN;
    expect(cosineSimilarity(broken, v)).toBeNull();
  });

  it('stays within [-1, 1] for opposing vectors', () => {
    const negated = v.map((x) => -x);
    const result = cosineSimilarity(v, negated);
    expect(result).not.toBeNull();
    expect(result as number).toBeGreaterThanOrEqual(-1);
    expect(result as number).toBeLessThanOrEqual(1);
    expect(result as number).toBeCloseTo(-1, 6);
  });
});

describe('createEmbeddingProvider', () => {
  it('returns the default provider when no name is given', () => {
    expect(createEmbeddingProvider().name).toBe(DEFAULT_EMBEDDING_PROVIDER);
    expect(createEmbeddingProvider(null).name).toBe(DEFAULT_EMBEDDING_PROVIDER);
    expect(createEmbeddingProvider('  ').name).toBe(DEFAULT_EMBEDDING_PROVIDER);
  });

  it('is case-insensitive and trims whitespace', () => {
    expect(createEmbeddingProvider('  Feature-Hash ').name).toBe('feature-hash');
  });

  it('falls back to the default for an unknown name instead of throwing', () => {
    expect(createEmbeddingProvider('clip-vit-latest').name).toBe(DEFAULT_EMBEDDING_PROVIDER);
  });

  it('returns a fresh instance each call', () => {
    expect(createEmbeddingProvider()).not.toBe(createEmbeddingProvider());
  });

  it('registers at least the default provider', () => {
    expect(EMBEDDING_PROVIDER_NAMES).toContain(DEFAULT_EMBEDDING_PROVIDER);
    expect(EMBEDDING_PROVIDER_NAMES.length).toBeGreaterThan(0);
  });
});

describe('embeddingText', () => {
  it('joins present parts with a space', () => {
    expect(embeddingText(['black headphones', 'Sony', 'library'])).toBe('black headphones Sony library');
  });

  it('skips null, undefined and blank parts', () => {
    expect(embeddingText(['title', null, undefined, '  ', 'desc'])).toBe('title desc');
  });

  it('returns an empty string when nothing is present', () => {
    expect(embeddingText([])).toBe('');
    expect(embeddingText([null, undefined, ''])).toBe('');
  });
});
