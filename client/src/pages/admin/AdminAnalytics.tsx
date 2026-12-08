import { BarChart, HeatGrid, Sparkline, type BarDatum } from '@/components/BarChart';
import { Button, CardSkeleton, ErrorState, StatCard } from '@/components/ui';
import { api } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import type { Analytics } from '@/lib/types';
import { AdminLayout, dash, humanize } from './AdminLayout';

const LOST_COLOR = '#0B1220';
const FOUND_COLOR = '#10B981';
const RECOVERED_COLOR = '#F5A524';

const TOTALS: Array<{ key: string; label: string; tone?: 'good' | 'signal' }> = [
  { key: 'lost', label: 'Lost reports' },
  { key: 'found', label: 'Found reports' },
  { key: 'active', label: 'Active listings' },
  { key: 'recovered', label: 'Recovered', tone: 'good' },
  { key: 'expired', label: 'Expired' },
  { key: 'archived', label: 'Archived' },
];

/**
 * Rates are only hidden when the server says there is no data (`null`). A real
 * zero — 0% recovery out of 35 reports — is shown as `0`, never as a dash.
 */
function rate(value: number | null | undefined, suffix: string): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 1000) / 1000;
  return `${rounded}${suffix}`;
}

/** Sub-hour averages are more readable in minutes than in a fraction of an hour. */
function duration(value: number | null | undefined): string {
  if (value === undefined || value === null || !Number.isFinite(value)) return '—';
  if (value > 0 && value < 1) return `${Math.max(1, Math.round(value * 60))} min`;
  return `${Math.round(value * 10) / 10} h`;
}

function SeriesLegend({ items }: { items: Array<{ label: string; color: string }> }) {
  return (
    <ul className="flex flex-wrap items-center gap-4 text-xs text-haze-500">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span
            className="inline-block h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: item.color }}
            aria-hidden="true"
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

function AnalyticsBody({ data }: { data: Analytics }) {
  const totals = data.totals ?? {};
  const queues = data.queues ?? {};
  const moderation = data.moderation ?? {};
  const claims = data.claims ?? {};
  const matches = data.matches ?? {};
  const rates = data.rates ?? {};
  const byCategory = data.byCategory ?? [];
  const byPlace = data.byPlace ?? [];
  const byStatus = data.byStatus ?? [];
  const overTime = data.overTime ?? [];
  const heatmap = data.heatmap ?? [];
  const reputation = data.reputation;

  const paired = (rows: Array<{ slug: string; label: string; lost: number; found: number }>): BarDatum[] =>
    rows.flatMap((row) => [
      { label: row.label, value: row.lost, color: LOST_COLOR },
      { label: row.label, value: row.found, color: FOUND_COLOR },
    ]);

  const rangeStart = overTime[0]?.date;
  const rangeEnd = overTime[overTime.length - 1]?.date;

  return (
    <div className="stack">
      {/* 1 — Totals */}
      <section aria-labelledby="analytics-totals" className="stack">
        <h2 id="analytics-totals" className="panel-title">
          Totals
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {TOTALS.map((item) => (
            <StatCard
              key={item.key}
              label={item.label}
              value={dash(totals[item.key])}
              tone={item.tone}
            />
          ))}
        </div>
      </section>

      {/* 2 — Rates */}
      <section aria-labelledby="analytics-rates" className="stack">
        <h2 id="analytics-rates" className="panel-title">
          Rates
        </h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <StatCard
            label="Recovery rate"
            value={rate(rates['recoveryRatePercent'], '%')}
            hint="Recovered reports as a share of all reports"
          />
          <StatCard
            label="Average time to recovery"
            value={duration(rates['avgHoursToRecovery'])}
            hint="Time between posting and recovery"
          />
          <StatCard
            label="Match conversion"
            value={rate(rates['matchConversionPercent'], '%')}
            hint="Confirmed matches out of all suggestions"
          />
        </div>
      </section>

      {/* 3 — Claims and matches */}
      <section aria-labelledby="analytics-claims" className="stack">
        <h2 id="analytics-claims" className="panel-title">
          Claims and matches
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Claims</p>
            {Object.keys(claims).length > 0 ? (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Object.entries(claims).map(([key, value]) => (
                  <StatCard key={key} label={humanize(key)} value={dash(value)} />
                ))}
              </div>
            ) : (
              <p className="mt-3 font-display text-2xl font-bold text-haze-400">—</p>
            )}
          </div>
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Matches</p>
            {Object.keys(matches).length > 0 ? (
              <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {Object.entries(matches).map(([key, value]) => (
                  <StatCard key={key} label={humanize(key)} value={dash(value)} />
                ))}
              </div>
            ) : (
              <p className="mt-3 font-display text-2xl font-bold text-haze-400">—</p>
            )}
          </div>
        </div>
      </section>

      {/* 4 — Category and place breakdowns */}
      <section aria-labelledby="analytics-breakdown" className="stack">
        <h2 id="analytics-breakdown" className="panel-title">
          Where reports come from
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">
                By category
              </p>
              <SeriesLegend
                items={[
                  { label: 'Lost', color: LOST_COLOR },
                  { label: 'Found', color: FOUND_COLOR },
                ]}
              />
            </div>
            <div className="mt-3">
              <BarChart data={paired(byCategory)} title="Reports by category, lost and found" />
            </div>
          </div>
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">By place</p>
              <SeriesLegend
                items={[
                  { label: 'Lost', color: LOST_COLOR },
                  { label: 'Found', color: FOUND_COLOR },
                ]}
              />
            </div>
            <div className="mt-3">
              <BarChart data={paired(byPlace)} title="Reports by place, lost and found" />
            </div>
          </div>
        </div>
      </section>

      {/* 5 — Status mix */}
      <section aria-labelledby="analytics-status" className="stack">
        <h2 id="analytics-status" className="panel-title">
          Reports by status
        </h2>
        <div className="card p-5">
          <BarChart
            data={byStatus.map((row) => ({ label: humanize(row.status), value: row.count }))}
            title="Reports by status"
          />
        </div>
      </section>

      {/* 6 — Over time */}
      <section aria-labelledby="analytics-overtime" className="stack">
        <h2 id="analytics-overtime" className="panel-title">
          Last 30 days
        </h2>
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-haze-500">
              {rangeStart && rangeEnd ? `${rangeStart} → ${rangeEnd}` : 'No daily figures yet'}
            </p>
            <SeriesLegend
              items={[
                { label: 'Lost', color: LOST_COLOR },
                { label: 'Found', color: FOUND_COLOR },
                { label: 'Recovered', color: RECOVERED_COLOR },
              ]}
            />
          </div>
          {overTime.length > 0 ? (
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Lost</p>
                <Sparkline
                  values={overTime.map((d) => d.lost)}
                  title="Lost reports per day over the last 30 days"
                />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Found</p>
                <Sparkline
                  values={overTime.map((d) => d.found)}
                  title="Found reports per day over the last 30 days"
                />
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">
                  Recovered
                </p>
                <Sparkline
                  values={overTime.map((d) => d.recovered)}
                  title="Recovered reports per day over the last 30 days"
                />
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm text-haze-500">No daily figures for the last 30 days.</p>
          )}
        </div>
      </section>

      {/* 7 — Heatmap */}
      <section aria-labelledby="analytics-heatmap" className="stack">
        <h2 id="analytics-heatmap" className="panel-title">
          Report density
        </h2>
        <div className="card p-5">
          <HeatGrid points={heatmap} />
        </div>
      </section>

      {/* 8 — Queues and moderation */}
      <section aria-labelledby="analytics-queues" className="stack">
        <h2 id="analytics-queues" className="panel-title">
          Queues and moderation
        </h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {Object.entries(queues).map(([key, value]) => (
            <StatCard key={`q-${key}`} label={humanize(key)} value={dash(value)} tone="signal" />
          ))}
          {Object.entries(moderation).map(([key, value]) => (
            <StatCard key={`m-${key}`} label={humanize(key)} value={dash(value)} />
          ))}
        </div>
        {Object.keys(queues).length + Object.keys(moderation).length === 0 ? (
          <div className="card flex items-center justify-between gap-4 p-5">
            <p className="text-sm text-haze-600">The server did not return any queue figures.</p>
            <span className="font-display text-2xl font-bold text-haze-400">—</span>
          </div>
        ) : null}
      </section>

      {/* 9 — Reputation */}
      <section aria-labelledby="analytics-reputation" className="stack">
        <h2 id="analytics-reputation" className="panel-title">
          Reputation
        </h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <StatCard
            label="Points awarded"
            value={dash(reputation?.totalPointsAwarded)}
            hint="Earned only from verified returns and moderated outcomes"
          />
          <div className="card p-5">
            <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">
              Top contributors
            </p>
            {reputation && reputation.topUsers.length > 0 ? (
              <ol className="mt-3 space-y-2">
                {reputation.topUsers.map((u, i) => (
                  <li
                    key={`${u.displayName}-${i}`}
                    className="flex items-center justify-between gap-3 rounded-xl bg-haze-50 px-3 py-2"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="font-display text-sm font-bold text-haze-400">{i + 1}</span>
                      <span className="truncate text-sm font-medium text-ink-900">
                        {u.displayName}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-ink-800">
                      {dash(u.reputation)}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-3 font-display text-2xl font-bold text-haze-400">—</p>
            )}
          </div>
        </div>
      </section>

      <p className="text-xs text-haze-400">
        All figures are computed from live database aggregates.
      </p>
    </div>
  );
}

export default function AdminAnalytics() {
  useTitle('Admin · Analytics');
  const state = useAsync<Analytics>(
    (signal) => api.get<Analytics>('/api/v1/admin/analytics', { signal }),
    [],
  );

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Analytics</h1>
            <p className="mt-1 text-sm text-haze-500">
              Every figure below is read from the live aggregates endpoint.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        {state.error ? (
          <ErrorState
            message={state.error}
            onRetry={state.reload}
            title="Could not load analytics"
          />
        ) : null}

        {state.loading && !state.data ? <CardSkeleton rows={8} /> : null}

        {state.data ? <AnalyticsBody data={state.data} /> : null}
      </div>
    </AdminLayout>
  );
}
