import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { Button, CardSkeleton, ErrorState, StatCard } from '@/components/ui';
import { AdminLayout, dash, humanize } from './AdminLayout';

interface Overview {
  totals?: Record<string, number>;
  queues?: Record<string, number>;
}

/** Where each queue figure sends an administrator. */
const QUEUE_LINKS: Record<string, string> = {
  pendingClaims: '/admin/claims',
  openFlags: '/admin/moderation',
  openAbuse: '/admin/moderation',
  expiringSoon: '/admin/reports?status=ACTIVE',
  unclaimedOverdue: '/admin/reports?status=ACTIVE',
};

const NEEDS_ATTENTION: Array<{ key: string; label: string; to: string }> = [
  { key: 'pendingClaims', label: 'Pending claims', to: '/admin/claims' },
  { key: 'openFlags', label: 'Open flags', to: '/admin/moderation' },
  { key: 'openAbuse', label: 'Open abuse reports', to: '/admin/moderation' },
  { key: 'expiringSoon', label: 'Expiring soon', to: '/admin/reports?status=ACTIVE' },
  { key: 'unclaimedOverdue', label: 'Unclaimed overdue', to: '/admin/reports?status=ACTIVE' },
];

function tone(value: number | undefined): 'good' | 'signal' | 'default' {
  if (value === undefined || !Number.isFinite(value)) return 'default';
  if (value > 0) return 'signal';
  return 'good';
}

export default function AdminHome() {
  useTitle('Admin · Overview');
  const state = useAsync<Overview>(
    (signal) => api.get<Overview>('/api/v1/admin/overview', { signal }),
    [],
  );

  const totals = Object.entries(state.data?.totals ?? {});
  const queues = state.data?.queues ?? {};
  const queueEntries = Object.entries(state.data?.queues ?? {});

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Overview</h1>
            <p className="mt-1 text-sm text-haze-500">
              Platform totals and the queues that need a human decision.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        {state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} title="Could not load the overview" />
        ) : null}

        {state.loading && !state.data ? (
          <>
            <CardSkeleton rows={2} />
            <CardSkeleton rows={4} />
          </>
        ) : null}

        {state.data ? (
          <>
            <section aria-labelledby="totals-heading" className="stack">
              <h2 id="totals-heading" className="panel-title">
                Totals
              </h2>
              {totals.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
                  {totals.map(([key, value]) => (
                    <StatCard key={key} label={humanize(key)} value={dash(value)} />
                  ))}
                </div>
              ) : (
                <div className="card flex items-center justify-between gap-4 p-5">
                  <p className="text-sm text-haze-600">
                    The server did not return any overview totals.
                  </p>
                  <span className="font-display text-2xl font-bold text-haze-400">—</span>
                </div>
              )}
            </section>

            <section aria-labelledby="queue-heading" className="card p-5">
              <div className="flex items-center justify-between gap-3">
                <h2 id="queue-heading" className="panel-title">
                  Action queue
                </h2>
                <Link to="/admin/moderation" className="btn btn-ghost btn-sm">
                  Open moderation
                </Link>
              </div>

              {queueEntries.length > 0 ? (
                <ul className="mt-4 divide-y divide-haze-100">
                  {queueEntries.map(([key, value]) => (
                    <li key={key} className="flex items-center justify-between gap-3 py-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-ink-900">{humanize(key)}</p>
                        <p className="text-xs text-haze-500">
                          {value > 0 ? 'Waiting on a decision' : 'Nothing waiting'}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <span className="font-display text-lg font-bold tabular-nums text-ink-900">
                          {dash(value)}
                        </span>
                        <Link
                          to={QUEUE_LINKS[key] ?? '/admin/reports'}
                          className="btn btn-ghost btn-sm"
                        >
                          Open
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="mt-4 flex items-center justify-between gap-4">
                  <p className="text-sm text-haze-600">The server did not return any queue figures.</p>
                  <span className="font-display text-2xl font-bold text-haze-400">—</span>
                </div>
              )}
            </section>

            <section aria-labelledby="attention-heading" className="card p-5">
              <h2 id="attention-heading" className="panel-title">
                Needs attention
              </h2>
              <ul className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {NEEDS_ATTENTION.map((item) => {
                  const value = queues[item.key];
                  return (
                    <li key={item.key}>
                      <Link
                        to={item.to}
                        className="flex items-center justify-between gap-3 rounded-xl border border-haze-200 bg-haze-50 px-4 py-3 transition-colors hover:border-haze-300 hover:bg-white"
                      >
                        <span className="text-sm font-medium text-ink-800">{item.label}</span>
                        <span
                          className={`font-display text-xl font-bold tabular-nums ${
                            tone(value) === 'signal'
                              ? 'text-signal-600'
                              : tone(value) === 'good'
                                ? 'text-recover-600'
                                : 'text-haze-400'
                          }`}
                        >
                          {dash(value)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-4 text-xs text-haze-400">
                Figures are read live from the overview endpoint — anything the server omits is shown
                as —.
              </p>
            </section>
          </>
        ) : null}
      </div>
    </AdminLayout>
  );
}
