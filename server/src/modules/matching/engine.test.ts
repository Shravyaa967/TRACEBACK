import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WEIGHTS,
  ENGINE_VERSION,
  SIGNAL_ORDER,
  scorePair,
  type ReportSignals,
  type ScoreResult,
} from './engine.js';
import { FeatureHashEmbeddingProvider } from './embeddings.js';

const FULL_IDENTICAL: ReportSignals = {
  categorySlug: 'electronics-headphones',
  title: 'Black Sony WH-1000XM4 headphones',
  description: 'Noise cancelling over-ear headphones with a small scratch on the left cup.',
  distinctive: 'Scratch near the hinge and a blue sticker underneath.',
  color: 'Black',
  brand: 'Sony',
  placeLabel: 'Central Library',
  latitude: 12.9716,
  longitude: 77.5946,
  occurredAt: '2026-11-20T10:00:00.000Z',
  images: [{ ahash: 'a1b2c3d4e5f60718', dhash: '1122334455667788' }],
};

const FULL_DISJOINT: ReportSignals = {
  categorySlug: 'keys-keychains',
  title: 'Red umbrella left on bus 42',
  description: 'A torn paper receipt found near the cafeteria entrance this morning.',
  distinctive: 'Written in pencil, folded twice.',
  color: 'White',
  brand: 'Generic',
  placeLabel: 'North Gate',
  latitude: 13.035,
  longitude: 77.515,
  occurredAt: '2026-09-01T08:00:00.000Z',
  images: [{ ahash: '0000000000000000', dhash: 'ffffffffffffffff' }],
};

function expectFiniteResult(result: ScoreResult): void {
  expect(Number.isInteger(result.score)).toBe(true);
  expect(result.score).toBeGreaterThanOrEqual(0);
  expect(result.score).toBeLessThanOrEqual(100);
  expect(result.engineVersion).toBe(ENGINE_VERSION);
  expect(result.breakdown).toHaveLength(SIGNAL_ORDER.length);
  for (const entry of result.breakdown) {
    expect(entry.signal).toBeDefined();
    expect(Number.isFinite(entry.weight)).toBe(true);
    expect(Number.isFinite(entry.raw)).toBe(true);
    expect(Number.isFinite(entry.contribution)).toBe(true);
    expect(entry.weight).toBeGreaterThanOrEqual(0);
    expect(entry.weight).toBeLessThanOrEqual(1);
    expect(entry.raw).toBeGreaterThanOrEqual(0);
    expect(entry.raw).toBeLessThanOrEqual(1);
    expect(typeof entry.note).toBe('string');
    expect(entry.note.length).toBeGreaterThan(0);
  }
  const sum = result.breakdown.reduce((acc, e) => acc + e.contribution, 0);
  expect(Number.isFinite(sum)).toBe(true);
}

describe('scorePair — core contract', () => {
  it('scores an identical pair ≥ 90', () => {
    const result = scorePair({ lost: FULL_IDENTICAL, found: { ...FULL_IDENTICAL } });
    expectFiniteResult(result);
    expect(result.score).toBeGreaterThanOrEqual(90);
  });

  it('scores completely disjoint reports ≤ 15', () => {
    const result = scorePair({ lost: FULL_IDENTICAL, found: FULL_DISJOINT });
    expectFiniteResult(result);
    expect(result.score).toBeLessThanOrEqual(15);
  });

  it('handles identical reports with every optional field missing (still ≥ 90)', () => {
    const sparse: ReportSignals = {
      title: 'Blue water bottle',
      description: 'A blue metal water bottle with a cartoon sticker on it.',
      distinctive: 'Cartoon sticker of a cat.',
      color: 'Blue',
    };
    const result = scorePair({ lost: sparse, found: { ...sparse } });
    expectFiniteResult(result);
    expect(result.score).toBeGreaterThanOrEqual(90);
    // Missing signals must be dropped, not scored as zero. `semantic` joins
    // the set here because neither side was given an embedding (CHG-010).
    const dropped = result.breakdown.filter((e) => e.weight === 0);
    expect(dropped.map((e) => e.signal).sort()).toEqual([
      'brand',
      'category',
      'image',
      'location',
      'semantic',
      'time',
    ]);
  });

  it('DEFAULT_WEIGHTS sums to exactly 1', () => {
    const sum = Object.values(DEFAULT_WEIGHTS).reduce((acc, w) => acc + w, 0);
    expect(sum).toBe(1);
    for (const name of SIGNAL_ORDER) {
      expect(DEFAULT_WEIGHTS[name]).toBeGreaterThan(0);
    }
  });

  it('lists every signal in the breakdown and contributions sum to the score (±1)', () => {
    const result = scorePair({ lost: FULL_IDENTICAL, found: FULL_DISJOINT });
    expect(result.breakdown.map((e) => e.signal)).toEqual([...SIGNAL_ORDER]);
    const sum = result.breakdown.reduce((acc, e) => acc + e.contribution, 0);
    expect(Math.abs(sum - result.score)).toBeLessThanOrEqual(1);
    // contribution = weight × raw × 100 for every entry
    for (const e of result.breakdown) {
      expect(Math.abs(e.contribution - e.weight * e.raw * 100)).toBeLessThanOrEqual(0.01);
    }
  });

  it('is deterministic — two calls return identical results', () => {
    const a = scorePair({ lost: FULL_IDENTICAL, found: FULL_DISJOINT });
    const b = scorePair({ lost: FULL_IDENTICAL, found: FULL_DISJOINT });
    expect(a).toEqual(b);
    expect(a.score).toBe(b.score);
  });

  it('never produces NaN/undefined/Infinity for degenerate inputs', () => {
    const degenerate: ReportSignals[] = [
      {},
      { title: '', description: null as unknown as string, distinctive: undefined },
      { latitude: Number.NaN, longitude: Number.NaN, occurredAt: 'not-a-date' },
      { latitude: 999, longitude: -999, occurredAt: 0 },
      { color: '   ', brand: '', categorySlug: null },
      { images: [{ ahash: '', dhash: null }] },
      {
        title: '   ---   ',
        description: 'the of and',
        distinctive: '',
        images: [{ ahash: 'zz', dhash: '!!' }],
      },
    ];
    for (const left of degenerate) {
      for (const right of degenerate) {
        expectFiniteResult(scorePair({ lost: left, found: right }));
      }
    }
  });
});

describe('scorePair — monotonic decay', () => {
  const base: ReportSignals = {
    categorySlug: 'wallets',
    title: 'Brown leather wallet with a card slot',
    description: 'Slim brown leather bifold wallet with a card slot.',
    distinctive: 'Embossed initials on the front.',
    color: 'Brown',
    brand: 'Levi',
    placeLabel: 'Main Gate',
    latitude: 12.97,
    longitude: 77.59,
    occurredAt: '2026-11-10T12:00:00.000Z',
    images: [{ ahash: 'abcdef0123456789', dhash: 'fedcba9876543210' }],
  };

  it('score decays (non-increasing) as distance grows', () => {
    const offsetsKm = [0, 0.5, 3, 10, 50, 150];
    const scores: number[] = [];
    for (const km of offsetsKm) {
      const found: ReportSignals = {
        ...base,
        latitude: (base.latitude as number) + km / 111,
      };
      const result = scorePair({ lost: base, found });
      expectFiniteResult(result);
      scores.push(result.score);
    }
    for (let i = 1; i < scores.length; i += 1) {
      expect(scores[i]).toBeLessThanOrEqual(scores[i - 1] as number);
    }
    expect(scores[0]).toBeGreaterThan(scores[scores.length - 1] as number);

    // The raw location band itself must be strictly stepwise-decreasing.
    const raws = offsetsKm.map(
      (km) =>
        scorePair({ lost: base, found: { ...base, latitude: (base.latitude as number) + km / 111 } })
          .breakdown.find((e) => e.signal === 'location')?.raw ?? -1,
    );
    expect(raws).toEqual([1, 1, 0.7, 0.35, 0.1, 0]);
  });

  it('score decays (non-increasing) as the time gap grows', () => {
    const gapsDays = [0, 1, 3, 7, 14, 30, 60];
    const scores: number[] = [];
    for (const days of gapsDays) {
      const occurred = new Date(Date.parse('2026-11-10T12:00:00.000Z') + days * 86_400_000);
      const result = scorePair({ lost: base, found: { ...base, occurredAt: occurred } });
      expectFiniteResult(result);
      scores.push(result.score);
    }
    for (let i = 1; i < scores.length; i += 1) {
      expect(scores[i]).toBeLessThanOrEqual(scores[i - 1] as number);
    }
    expect(scores[0]).toBeGreaterThan(scores[scores.length - 1] as number);

    // Gaussian raw decay with σ = 7 days, same day → 1.0.
    const raws = gapsDays.map(
      (days) =>
        scorePair({
          lost: base,
          found: { ...base, occurredAt: new Date(Date.parse('2026-11-10T12:00:00.000Z') + days * 86_400_000) },
        }).breakdown.find((e) => e.signal === 'time')?.raw ?? -1,
    );
    expect(raws[0]).toBe(1);
    for (let i = 1; i < raws.length; i += 1) {
      expect(raws[i]).toBeLessThan(raws[i - 1] as number);
    }
  });
});

describe('scorePair — missing image never penalises', () => {
  const withImage: ReportSignals = {
    categorySlug: 'bags-backpacks',
    title: 'Grey Eastpak backpack',
    description: 'Grey canvas backpack with a torn zipper pocket.',
    distinctive: 'Torn zipper pocket and a bus ticket inside.',
    color: 'Grey',
    brand: 'Eastpak',
    placeLabel: 'Science Block',
    latitude: 12.981,
    longitude: 77.604,
    occurredAt: '2026-11-15T09:30:00.000Z',
    images: [{ ahash: '0f0f0f0f0f0f0f0f', dhash: 'f0f0f0f0f0f0f0f0' }],
  };
  const withoutImage: ReportSignals = { ...withImage };
  delete withoutImage.images;

  it('differs from the with-image pair only by weight renormalisation', () => {
    const withResult = scorePair({ lost: withImage, found: { ...withImage } });
    const withoutResult = scorePair({ lost: withoutImage, found: { ...withoutImage } });
    expectFiniteResult(withResult);
    expectFiniteResult(withoutResult);

    const imageEntry = withoutResult.breakdown.find((e) => e.signal === 'image');
    expect(imageEntry?.weight).toBe(0);
    expect(withoutResult.breakdown.some((e) => e.signal === 'image')).toBe(true);

    // Score without image == (sum of non-image contributions of the with-image
    // run) renormalised by 1 − imageWeight, and nothing else changes.
    const withImageEntry = withResult.breakdown.find((e) => e.signal === 'image');
    const imageWeight = withImageEntry?.weight ?? 0;
    expect(imageWeight).toBeGreaterThan(0);
    const nonImageSum = withResult.breakdown
      .filter((e) => e.signal !== 'image')
      .reduce((acc, e) => acc + e.contribution, 0);
    const expected = Math.round(nonImageSum / (1 - imageWeight));
    expect(Math.abs(withoutResult.score - expected)).toBeLessThanOrEqual(1);

    // Raws of every non-image signal are untouched by dropping the image.
    for (const entry of withoutResult.breakdown) {
      if (entry.signal === 'image') continue;
      const counterpart = withResult.breakdown.find((e) => e.signal === entry.signal);
      expect(entry.raw).toBe(counterpart?.raw);
    }
  });

  it('a pair with images but no images on the other side is still not penalised', () => {
    const half: ReportSignals = { ...withImage };
    delete half.images;
    const result = scorePair({ lost: withImage, found: half });
    expectFiniteResult(result);
    expect(result.breakdown.find((e) => e.signal === 'image')?.weight).toBe(0);
    // Everything else matches exactly, so the score stays at the ceiling.
    expect(result.score).toBeGreaterThanOrEqual(90);
  });
});

describe('scorePair — semantic embedding signal (CHG-010)', () => {
  const provider = new FeatureHashEmbeddingProvider();

  const base: ReportSignals = {
    categorySlug: 'electronics-headphones',
    title: 'Black Sony WH-1000XM4 headphones',
    description: 'Noise cancelling over-ear headphones with a small scratch on the left cup.',
    distinctive: 'Scratch near the hinge and a blue sticker underneath.',
    color: 'Black',
    brand: 'Sony',
    placeLabel: 'Central Library',
    latitude: 12.9716,
    longitude: 77.5946,
    occurredAt: '2026-11-20T10:00:00.000Z',
    images: [{ ahash: 'a1b2c3d4e5f60718', dhash: '1122334455667788' }],
  };

  const embed = (text: string): number[] => provider.embedSync(text);

  it('appears in the breakdown with a positive weight', () => {
    const result = scorePair({
      lost: { ...base, embedding: embed('black sony headphones') },
      found: { ...base, embedding: embed('black sony headphones') },
    });
    expectFiniteResult(result);
    const entry = result.breakdown.find((e) => e.signal === 'semantic');
    expect(entry).toBeDefined();
    expect(entry?.weight).toBeGreaterThan(0);
    expect(entry?.raw).toBeGreaterThan(0);
  });

  it('is dropped (weight 0) when neither side carries an embedding', () => {
    const result = scorePair({ lost: base, found: { ...base } });
    const entry = result.breakdown.find((e) => e.signal === 'semantic');
    expect(entry?.weight).toBe(0);
    expect(entry?.raw).toBe(0);
    expect(entry?.note).toContain('dropped');
  });

  it('scores 0 but stays available when only one side carries an embedding', () => {
    // Matches the engine-wide convention: one-sided data is kept (weight > 0,
    // raw 0) so it cannot inflate the score, while both-absent drops it.
    const result = scorePair({
      lost: { ...base, embedding: embed('black sony headphones') },
      found: base,
    });
    const entry = result.breakdown.find((e) => e.signal === 'semantic');
    expect(entry?.weight).toBeGreaterThan(0);
    expect(entry?.raw).toBe(0);
    expect(entry?.note).toContain('only one report');
  });

  it('is dropped rather than zeroed when vector widths disagree', () => {
    const narrow = new FeatureHashEmbeddingProvider({ dimension: 32 });
    const result = scorePair({
      lost: { ...base, embedding: embed('black sony headphones') },
      found: { ...base, embedding: narrow.embedSync('black sony headphones') },
    });
    expectFiniteResult(result);
    const entry = result.breakdown.find((e) => e.signal === 'semantic');
    expect(entry?.weight).toBe(0);
    expect(entry?.note).toContain('not comparable');
  });

  it('scores similar text above unrelated text, holding all else equal', () => {
    const similar = scorePair({
      lost: { ...base, embedding: embed('black sony noise cancelling headphones') },
      found: { ...base, embedding: embed('black sony headphones scratch on cup') },
    });
    const unrelated = scorePair({
      lost: { ...base, embedding: embed('black sony noise cancelling headphones') },
      found: { ...base, embedding: embed('torn paper receipt cafeteria entrance') },
    });
    const rawOf = (r: ScoreResult): number => r.breakdown.find((e) => e.signal === 'semantic')?.raw ?? -1;
    expect(rawOf(similar)).toBeGreaterThan(rawOf(unrelated));
    expect(similar.score).toBeGreaterThan(unrelated.score);
  });

  it('never lets an anti-correlated vector earn credit', () => {
    const vector = embed('black sony headphones');
    const negated = vector.map((v) => -v);
    const result = scorePair({
      lost: { ...base, embedding: vector },
      found: { ...base, embedding: negated },
    });
    expect(result.breakdown.find((e) => e.signal === 'semantic')?.raw).toBe(0);
  });

  it('keeps contributions summing to the score with the signal active', () => {
    const result = scorePair({
      lost: { ...base, embedding: embed('black sony headphones') },
      found: { ...base, embedding: embed('black sony headphones') },
    });
    const sum = result.breakdown.reduce((acc, e) => acc + e.contribution, 0);
    expect(Math.abs(sum - result.score)).toBeLessThanOrEqual(1);
    expect(result.breakdown.map((e) => e.signal)).toEqual([...SIGNAL_ORDER]);
  });

  it('stays deterministic with embeddings present', () => {
    const input = {
      lost: { ...base, embedding: embed('black sony headphones') },
      found: { ...base, embedding: embed('red umbrella bus 42') },
    };
    expect(scorePair(input)).toEqual(scorePair(input));
  });
});
