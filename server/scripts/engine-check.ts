import { scorePair, DEFAULT_WEIGHTS } from './server/src/modules/matching/engine.js';

const sum = Object.values(DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0);
console.log('weights sum =', sum, 'exact?', sum === 1);

const identical = {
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

const disjoint = {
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

const a = scorePair({ lost: identical, found: identical });
const b = scorePair({ lost: identical, found: disjoint });
console.log('identical score =', a.score);
console.log('disjoint score =', b.score);
console.log('identical breakdown:');
for (const e of a.breakdown) console.log(' ', e.signal, e.weight, e.raw, e.contribution, '|', e.note);
console.log('disjoint breakdown:');
for (const e of b.breakdown) console.log(' ', e.signal, e.weight, e.raw, e.contribution, '|', e.note);
console.log('contrib sum identical =', a.breakdown.reduce((s, e) => s + e.contribution, 0));
