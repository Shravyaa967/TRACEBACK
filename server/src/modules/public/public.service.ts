import { query, queryOne } from '../../db/pool.js';

export interface PublicStats {
  lostCount: number;
  foundCount: number;
  recoveredCount: number;
  activeCount: number;
  matchCount: number;
  userCount: number;
  avgHoursToRecovery: number | null;
}

const n = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round3 = (value: number): number => Math.round(value * 1000) / 1000;
/** Keep full precision for sub-hour figures (a value of 0.0002 is real data). */
const round6 = (value: number): number => Math.round(value * 1000000) / 1000000;

/** Real aggregates only — every figure comes straight from the tables. */
export async function stats(): Promise<PublicStats> {
  const row = await queryOne<{
    lost_count: number;
    found_count: number;
    recovered_count: number;
    active_count: number;
    match_count: number;
    user_count: number;
    avg_hours: number;
  }>(
    `SELECT (SELECT count(*)::int FROM item_reports WHERE type = 'lost')   AS lost_count,
            (SELECT count(*)::int FROM item_reports WHERE type = 'found')  AS found_count,
            (SELECT count(*)::int FROM item_reports WHERE status = 'RECOVERED') AS recovered_count,
            (SELECT count(*)::int FROM item_reports WHERE status = 'ACTIVE')    AS active_count,
            (SELECT count(*)::int FROM matches)                          AS match_count,
            (SELECT count(*)::int FROM users WHERE deleted_at IS NULL)   AS user_count,
            COALESCE((SELECT avg(EXTRACT(EPOCH FROM (recovered_at - created_at)) / 3600.0)
                        FROM item_reports WHERE recovered_at IS NOT NULL), 0)::float8 AS avg_hours`,
  );

  const avgHours = n(row?.avg_hours);
  return {
    lostCount: n(row?.lost_count),
    foundCount: n(row?.found_count),
    recoveredCount: n(row?.recovered_count),
    activeCount: n(row?.active_count),
    matchCount: n(row?.match_count),
    userCount: n(row?.user_count),
    avgHoursToRecovery: avgHours > 0 ? (avgHours < 1 ? round6(avgHours) : round1(avgHours)) : null,
  };
}

export interface FeaturedReport {
  publicId: string;
  type: string;
  title: string;
  description: string;
  placeLabel: string;
  categorySlug: string | null;
  color: string | null;
  occurredAt: string;
  createdAt: string;
  imageUrl: string | null;
  dominantColor: string | null;
}

/** Six most recent public ACTIVE reports; `reports: []` on an empty database. */
export async function featured(): Promise<FeaturedReport[]> {
  const rows = await query<{
    public_id: string;
    type: string;
    title: string;
    description: string;
    place_label: string;
    category_slug: string | null;
    color: string | null;
    occurred_at: Date;
    created_at: Date;
    image_url: string | null;
    dominant_color: string | null;
  }>(
    `SELECT r.public_id, r.type, r.title, r.description, r.place_label, r.category_slug,
            r.color, r.occurred_at, r.created_at,
            i.public_url AS image_url, i.dominant_color
       FROM item_reports r
       LEFT JOIN report_images i ON i.report_id = r.id AND i.is_primary
      WHERE r.status = 'ACTIVE' AND r.is_public = TRUE
      ORDER BY r.created_at DESC
      LIMIT 6`,
  );

  return rows.map((row) => ({
    publicId: row.public_id,
    type: row.type,
    title: row.title,
    description: row.description,
    placeLabel: row.place_label,
    categorySlug: row.category_slug,
    color: row.color,
    occurredAt: row.occurred_at.toISOString(),
    createdAt: row.created_at.toISOString(),
    imageUrl: row.image_url,
    dominantColor: row.dominant_color,
  }));
}

export interface HowItWorks {
  steps: Array<{ title: string; body: string }>;
  privacyNotes: string[];
}

/** Static marketing/legal copy — deliberately not derived from the database. */
export function howItWorks(): HowItWorks {
  return {
    steps: [
      {
        title: 'Report what you lost or found',
        body: 'Describe the item, where it happened and add a photo. Lost reports stay private until a match is suggested.',
      },
      {
        title: 'Let the matcher do the work',
        body: 'TraceBack scores every lost/found pair on category, wording, colour, brand, place and time, and shows you exactly why.',
      },
      {
        title: 'Prove it is yours',
        body: 'Owners set secret signals; claimants answer them. Answers are stored as salted hashes and are never shown to anyone.',
      },
      {
        title: 'Hand over with a code',
        body: 'Both sides confirm a one-time code at the meeting point, which moves the report to RECOVERED.',
      },
    ],
    privacyNotes: [
      'Contact details are never shown to the other party — conversations use pseudonyms.',
      'Precise coordinates are rounded for non-owners.',
      'QR return tags open a relay conversation without exposing either side.',
    ],
  };
}
