import { describe, expect, it } from 'vitest';
import {
  isExcludedPair,
  matchViewFromRow,
  orientPair,
  selectTopK,
  type MatchRow,
} from './matcher.js';

describe('selectTopK', () => {
  const candidates = [
    { reportId: 'r-low', score: 40 },
    { reportId: 'r-top', score: 91 },
    { reportId: 'r-mid', score: 70 },
    { reportId: 'r-threshold', score: 55 },
    { reportId: 'r-below', score: 54.99 },
    { reportId: 'r-nan', score: Number.NaN },
  ];

  it('drops everything below the threshold, including NaN', () => {
    const kept = selectTopK(candidates, 55, 10);
    expect(kept.map((c) => c.reportId)).toEqual(['r-top', 'r-mid', 'r-threshold']);
  });

  it('keeps at most K, best first', () => {
    const kept = selectTopK(candidates, 0, 2);
    expect(kept.map((c) => c.reportId)).toEqual(['r-top', 'r-mid']);
  });

  it('breaks ties deterministically by report id', () => {
    const tied = [
      { reportId: 'b', score: 60 },
      { reportId: 'a', score: 60 },
      { reportId: 'c', score: 60 },
    ];
    expect(selectTopK(tied, 60, 10).map((c) => c.reportId)).toEqual(['a', 'b', 'c']);
    // order of input must not matter
    expect(selectTopK([...tied].reverse(), 60, 10).map((c) => c.reportId)).toEqual(['a', 'b', 'c']);
  });

  it('returns an empty list when K is 0 or nothing qualifies', () => {
    expect(selectTopK(candidates, 99, 5)).toEqual([]);
    expect(selectTopK([], 0, 5)).toEqual([]);
    expect(selectTopK(candidates, 0, 0)).toEqual([]);
  });
});

describe('isExcludedPair', () => {
  it('never excludes when at most one side has an approved claim', () => {
    const map = new Map<string, string>([['lost-1', 'user-a']]);
    expect(isExcludedPair(map, 'lost-1', 'found-1')).toBe(false);
    expect(isExcludedPair(map, 'lost-2', 'found-1')).toBe(false);
    expect(isExcludedPair(new Map(), 'lost-1', 'found-1')).toBe(false);
  });

  it('excludes when both reports are approved for different claimants', () => {
    const map = new Map<string, string>([
      ['lost-1', 'user-a'],
      ['found-1', 'user-b'],
    ]);
    expect(isExcludedPair(map, 'lost-1', 'found-1')).toBe(true);
    // same claimant on both sides is fine
    const same = new Map<string, string>([
      ['lost-1', 'user-a'],
      ['found-1', 'user-a'],
    ]);
    expect(isExcludedPair(same, 'lost-1', 'found-1')).toBe(false);
  });
});

describe('orientPair', () => {
  it('always produces lost/found order regardless of which side is the source', () => {
    expect(orientPair({ id: 'L', type: 'lost' }, { id: 'F', type: 'found' })).toEqual({
      lostId: 'L',
      foundId: 'F',
    });
    expect(orientPair({ id: 'F', type: 'found' }, { id: 'L', type: 'lost' })).toEqual({
      lostId: 'L',
      foundId: 'F',
    });
  });
});

describe('matchViewFromRow', () => {
  const row: MatchRow = {
    id: 'm-1',
    score: '87.50',
    status: 'SUGGESTED',
    explanation: [
      { signal: 'text', weight: 0.2364, raw: 0.9, contribution: 21.28, note: 'BM25' },
    ],
    engine_version: 'traceback-matcher/1.0.0',
    created_at: new Date('2026-11-01T00:00:00.000Z'),
    lost_public_id: 'rep_lost1',
    lost_title: 'Lost wallet',
    lost_type: 'lost',
    lost_place_label: 'Library',
    lost_occurred_at: new Date('2026-10-30T09:00:00.000Z'),
    lost_primary_image: 'https://cdn/wallet.jpg',
    found_public_id: 'rep_found1',
    found_title: 'Found wallet',
    found_type: 'found',
    found_place_label: 'Library',
    found_occurred_at: new Date('2026-10-30T10:00:00.000Z'),
    found_primary_image: null,
  };

  it('maps numeric strings and dates into the contract MatchView shape', () => {
    const view = matchViewFromRow(row);
    expect(view.score).toBe(87.5);
    expect(view.status).toBe('SUGGESTED');
    expect(view.engineVersion).toBe('traceback-matcher/1.0.0');
    expect(view.lost).toEqual({
      publicId: 'rep_lost1',
      title: 'Lost wallet',
      type: 'lost',
      placeLabel: 'Library',
      occurredAt: '2026-10-30T09:00:00.000Z',
      primaryImage: 'https://cdn/wallet.jpg',
    });
    expect(view.found.primaryImage).toBeNull();
    expect(view.explanation).toHaveLength(1);
    expect(view.createdAt).toBe('2026-11-01T00:00:00.000Z');
  });

  it('tolerates malformed explanation JSON without throwing', () => {
    const view = matchViewFromRow({ ...row, explanation: 'not-json{', score: 0 });
    expect(view.explanation).toEqual([]);
    expect(view.score).toBe(0);
  });
});
