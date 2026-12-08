import { env } from '../../config/env.js';
import { query } from '../../db/pool.js';

/* ── Contract §3 shape ──────────────────────────────────────────────────── */

export interface AnalyticsTotals {
  lost: number;
  found: number;
  active: number;
  recovered: number;
  expired: number;
  archived: number;
}

export interface AnalyticsClaims {
  pending: number;
  approved: number;
  rejected: number;
  disputed: number;
  total: number;
}

export interface AnalyticsMatches {
  suggested: number;
  confirmed: number;
  mismatch: number;
}

/**
 * `null` means "there is no data to average over" (no reports, no matches, no
 * recoveries). A genuine `0` — zero recovered of 35 reports — is real data and
 * must be displayed as `0`, never as a dash.
 */
export interface AnalyticsRates {
  recoveryRatePercent: number | null;
  avgHoursToRecovery: number | null;
  matchConversionPercent: number | null;
}

export interface AnalyticsBreakdownRow {
  slug: string;
  label: string;
  lost: number;
  found: number;
}

export interface AnalyticsStatusRow {
  status: string;
  count: number;
}

export interface AnalyticsTimeRow {
  date: string;
  lost: number;
  found: number;
  recovered: number;
}

export interface AnalyticsHeatmapPoint {
  lat: number;
  lng: number;
  count: number;
}

export interface AnalyticsQueues {
  openFlags: number;
  openAbuse: number;
  pendingClaims: number;
  expiringSoon: number;
  unclaimedOverdue: number;
}

export interface AnalyticsModeration {
  actionsLast7Days: number;
  openTickets: number;
}

export interface AnalyticsReputation {
  totalPointsAwarded: number;
  topUsers: Array<{ displayName: string; reputation: number }>;
}

export interface Analytics {
  totals: AnalyticsTotals;
  claims: AnalyticsClaims;
  matches: AnalyticsMatches;
  rates: AnalyticsRates;
  byCategory: AnalyticsBreakdownRow[];
  byPlace: AnalyticsBreakdownRow[];
  byStatus: AnalyticsStatusRow[];
  overTime: AnalyticsTimeRow[];
  heatmap: AnalyticsHeatmapPoint[];
  queues: AnalyticsQueues;
  moderation: AnalyticsModeration;
  reputation: AnalyticsReputation;
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

/** pg returns `int` columns as JS numbers; anything else must never be NaN. */
const n = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const round1 = (value: number): number => Math.round(value * 10) / 10;
/** Keep full precision for sub-hour figures (a value of 0.0002 is real data). */
const round6 = (value: number): number => Math.round(value * 1000000) / 1000000;

/**
 * All rate maths lives here so the divide-by-zero and NaN behaviour is
 * unit-testable without a database.
 *
 * Returns `null` (not `0`) when the denominator makes the figure meaningless,
 * so a real zero can still be shown as `0`.
 */
export function computeRates(input: {
  totalReports: number;
  recoveredReports: number;
  avgHoursToRecovery: number;
  totalMatches: number;
  confirmedMatches: number;
}): AnalyticsRates {
  const totalReports = n(input.totalReports);
  const totalMatches = n(input.totalMatches);
  const avgHours = n(input.avgHoursToRecovery);

  return {
    recoveryRatePercent:
      totalReports > 0 ? round1((n(input.recoveredReports) / totalReports) * 100) : null,
    avgHoursToRecovery:
      Number.isFinite(avgHours) && avgHours > 0
        ? avgHours < 1
          ? round6(avgHours)
          : round1(avgHours)
        : null,
    matchConversionPercent:
      totalMatches > 0 ? round1((n(input.confirmedMatches) / totalMatches) * 100) : null,
  };
}

/* ── Aggregation ────────────────────────────────────────────────────────── */

export async function buildAnalytics(): Promise<Analytics> {
  const escalationDays = env.UNCLAIMED_ESCALATION_DAYS;

  const [totalsRow, claimsRow, matchesRow, recoveryRow, queuesRow, moderationRow, reputationRow] =
    await Promise.all([
      query<{
        lost: number;
        found: number;
        active: number;
        recovered: number;
        expired: number;
        archived: number;
        total: number;
      }>(
        `SELECT count(*) FILTER (WHERE type = 'lost')::int        AS lost,
                count(*) FILTER (WHERE type = 'found')::int       AS found,
                count(*) FILTER (WHERE status = 'ACTIVE')::int    AS active,
                count(*) FILTER (WHERE status = 'RECOVERED')::int AS recovered,
                count(*) FILTER (WHERE status = 'EXPIRED')::int   AS expired,
                count(*) FILTER (WHERE status = 'ARCHIVED')::int  AS archived,
                count(*)::int                                     AS total
           FROM item_reports`,
      ),
      query<AnalyticsClaims>(
        `SELECT count(*) FILTER (WHERE status IN ('SUBMITTED','UNDER_REVIEW','VERIFICATION_PENDING'))::int AS pending,
                count(*) FILTER (WHERE status = 'APPROVED')::int  AS approved,
                count(*) FILTER (WHERE status = 'REJECTED')::int  AS rejected,
                count(*) FILTER (WHERE status = 'DISPUTED')::int  AS disputed,
                count(*)::int                                     AS total
           FROM claims`,
      ),
      query<{ suggested: number; confirmed: number; mismatch: number }>(
        `SELECT count(*) FILTER (WHERE status = 'SUGGESTED')::int  AS suggested,
                count(*) FILTER (WHERE status = 'CONFIRMED')::int AS confirmed,
                count(*) FILTER (WHERE status = 'MISMATCH')::int  AS mismatch
           FROM matches`,
      ),
      query<{ avg_hours: number }>(
        `SELECT COALESCE(avg(EXTRACT(EPOCH FROM (recovered_at - created_at)) / 3600.0), 0)::float8 AS avg_hours
           FROM item_reports
          WHERE recovered_at IS NOT NULL`,
      ),
      query<AnalyticsQueues>(
        `SELECT (SELECT count(*)::int FROM suspicion_flags WHERE status = 'OPEN') AS "openFlags",
                (SELECT count(*)::int FROM abuse_reports WHERE status IN ('OPEN','IN_REVIEW')) AS "openAbuse",
                (SELECT count(*)::int FROM claims WHERE status IN ('SUBMITTED','UNDER_REVIEW','VERIFICATION_PENDING')) AS "pendingClaims",
                (SELECT count(*)::int FROM item_reports
                  WHERE expired_at IS NOT NULL AND expired_at > now()
                    AND expired_at <= now() + interval '7 days') AS "expiringSoon",
                (SELECT count(*)::int FROM item_reports r
                  WHERE r.status = 'ACTIVE'
                    AND r.created_at < now() - make_interval(days => $1::int)
                    AND NOT EXISTS (SELECT 1 FROM claims c WHERE c.report_id = r.id)) AS "unclaimedOverdue"`,
        [escalationDays],
      ),
      query<{ actions_last_7: number; open_tickets: number }>(
        `SELECT (SELECT count(*)::int FROM moderation_actions WHERE created_at >= now() - interval '7 days') AS actions_last_7,
                (SELECT count(*)::int FROM abuse_reports WHERE status IN ('OPEN','IN_REVIEW')) AS open_tickets`,
      ),
      query<{ total_points: number }>(
        `SELECT COALESCE(sum(points) FILTER (WHERE points > 0), 0)::int AS total_points
           FROM reputation_events`,
      ),
    ]);

  const [byCategory, byPlace, byStatus, overTime, heatmap, topUsers] = await Promise.all([
    query<AnalyticsBreakdownRow>(
      `SELECT COALESCE(c.slug, r.category_slug, 'uncategorised')      AS slug,
              COALESCE(c.label, r.category_slug, 'Uncategorised')     AS label,
              count(*) FILTER (WHERE r.type = 'lost')::int            AS lost,
              count(*) FILTER (WHERE r.type = 'found')::int           AS found
         FROM item_reports r
         LEFT JOIN categories c ON c.id = r.category_id
        GROUP BY 1, 2
        ORDER BY count(*) DESC, slug`,
    ),
    query<AnalyticsBreakdownRow>(
      `SELECT COALESCE(p.slug, 'unplaced')                            AS slug,
              COALESCE(p.name, r.place_label, 'Unknown place')        AS label,
              count(*) FILTER (WHERE r.type = 'lost')::int            AS lost,
              count(*) FILTER (WHERE r.type = 'found')::int           AS found
         FROM item_reports r
         LEFT JOIN places p ON p.id = r.place_id
        GROUP BY 1, 2
        ORDER BY count(*) DESC, slug`,
    ),
    query<AnalyticsStatusRow>(
      `SELECT status::text AS status, count(*)::int AS count
         FROM item_reports
        GROUP BY 1
        ORDER BY 1`,
    ),
    query<AnalyticsTimeRow>(
      `SELECT to_char(d.day, 'YYYY-MM-DD') AS date,
              (SELECT count(*)::int FROM item_reports r
                WHERE r.created_at >= d.day AND r.created_at < d.day + interval '1 day'
                  AND r.type = 'lost')  AS lost,
              (SELECT count(*)::int FROM item_reports r
                WHERE r.created_at >= d.day AND r.created_at < d.day + interval '1 day'
                  AND r.type = 'found') AS found,
              (SELECT count(*)::int FROM item_reports r
                WHERE r.recovered_at >= d.day AND r.recovered_at < d.day + interval '1 day') AS recovered
         FROM generate_series(current_date - interval '29 days', current_date, interval '1 day') AS d(day)
        ORDER BY d.day`,
    ),
    query<AnalyticsHeatmapPoint>(
      `SELECT round(latitude::numeric, 2)::float8  AS lat,
              round(longitude::numeric, 2)::float8 AS lng,
              count(*)::int                        AS count
         FROM item_reports
        WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND is_public = TRUE
        GROUP BY 1, 2
        ORDER BY count DESC
        LIMIT 200`,
    ),
    query<{ display_name: string; reputation: number }>(
      `SELECT display_name, reputation::int AS reputation
         FROM users
        WHERE deleted_at IS NULL
        ORDER BY reputation DESC, created_at ASC
        LIMIT 10`,
    ),
  ]);

  const totals = totalsRow[0] ?? { lost: 0, found: 0, active: 0, recovered: 0, expired: 0, archived: 0, total: 0 };
  const matches = matchesRow[0] ?? { suggested: 0, confirmed: 0, mismatch: 0 };

  return {
    totals: {
      lost: n(totals.lost),
      found: n(totals.found),
      active: n(totals.active),
      recovered: n(totals.recovered),
      expired: n(totals.expired),
      archived: n(totals.archived),
    },
    claims: {
      pending: n(claimsRow[0]?.pending),
      approved: n(claimsRow[0]?.approved),
      rejected: n(claimsRow[0]?.rejected),
      disputed: n(claimsRow[0]?.disputed),
      total: n(claimsRow[0]?.total),
    },
    matches: {
      suggested: n(matches.suggested),
      confirmed: n(matches.confirmed),
      mismatch: n(matches.mismatch),
    },
    rates: computeRates({
      totalReports: n(totals.total),
      recoveredReports: n(totals.recovered),
      avgHoursToRecovery: n(recoveryRow[0]?.avg_hours),
      totalMatches: n(matches.suggested) + n(matches.confirmed) + n(matches.mismatch),
      confirmedMatches: n(matches.confirmed),
    }),
    byCategory,
    byPlace,
    byStatus,
    overTime,
    heatmap,
    queues: {
      openFlags: n(queuesRow[0]?.openFlags),
      openAbuse: n(queuesRow[0]?.openAbuse),
      pendingClaims: n(queuesRow[0]?.pendingClaims),
      expiringSoon: n(queuesRow[0]?.expiringSoon),
      unclaimedOverdue: n(queuesRow[0]?.unclaimedOverdue),
    },
    moderation: {
      actionsLast7Days: n(moderationRow[0]?.actions_last_7),
      openTickets: n(moderationRow[0]?.open_tickets),
    },
    reputation: {
      totalPointsAwarded: n(reputationRow[0]?.total_points),
      topUsers: topUsers.map((u) => ({ displayName: u.display_name, reputation: n(u.reputation) })),
    },
  };
}
