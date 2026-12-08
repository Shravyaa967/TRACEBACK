import { Link } from 'react-router-dom';
import type { ReactNode } from 'react';
import { Bell, FilePlus2, Inbox, MapPin, Search } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import type { ClaimView, MatchView, NotificationView, Report } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useAsync, useTitle } from '@/lib/hooks';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  ScoreRing,
  StatCard,
  StatusBadge,
  formatDate,
  timeAgo,
} from '@/components/ui';

interface DashboardData {
  recentReports: Report[] | null;
  reportsError: string;
  suggestedMatches: MatchView[] | null;
  matchesError: string;
  myClaims: ClaimView[] | null;
  claimsError: string;
  claimsOnMyReports: ClaimView[] | null;
  unreadNotifications: NotificationView[] | null;
  notificationsError: string;
}

const OPEN_CLAIM_STATUSES = new Set([
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'VERIFICATION_PENDING',
  'ESCALATED',
  'DISPUTED',
]);

/** Matches at or above this score are surfaced as "needs your attention". */
const ATTENTION_SCORE = 60;

async function settled<T>(promise: Promise<T>): Promise<{ data: T | null; error: string }> {
  try {
    return { data: await promise, error: '' };
  } catch (err) {
    return { data: null, error: errorMessage(err) };
  }
}

async function loadDashboard(signal: AbortSignal): Promise<DashboardData> {
  const [reports, matches, myClaims, onReports, notifications] = await Promise.all([
    settled(api.get<{ reports: Report[] }>('/api/v1/reports', { query: { mine: true, limit: 6 }, signal })),
    settled(api.get<{ matches: MatchView[] }>('/api/v1/matches', { query: { status: 'SUGGESTED' }, signal })),
    settled(api.get<{ claims: ClaimView[] }>('/api/v1/claims', { query: { scope: 'mine' }, signal })),
    settled(api.get<{ claims: ClaimView[] }>('/api/v1/claims', { query: { scope: 'on_reports' }, signal })),
    settled(api.get<{ notifications: NotificationView[] }>(
      '/api/v1/notifications',
      { query: { unread: true, limit: 5 }, signal },
    )),
  ]);
  return {
    recentReports: reports.data?.reports ?? null,
    reportsError: reports.error,
    suggestedMatches: matches.data?.matches ?? null,
    matchesError: matches.error,
    myClaims: myClaims.data?.claims ?? null,
    claimsError: myClaims.error,
    claimsOnMyReports: onReports.data?.claims ?? null,
    unreadNotifications: notifications.data?.notifications ?? null,
    notificationsError: notifications.error,
  };
}

interface AttentionRow {
  key: string;
  icon: ReactNode;
  text: string;
  meta: string;
  to: string;
  cta: string;
}

export default function DashboardPage() {
  useTitle('Dashboard');
  const { user } = useAuth();
  const dash = useAsync(loadDashboard, []);

  const data = dash.data;
  const firstName = user?.displayName.split(' ')[0] ?? 'there';

  /* ── Stats — never fabricate a value that failed to load ──────────── */
  const openClaims =
    data?.myClaims == null
      ? null
      : data.myClaims.filter((c) => OPEN_CLAIM_STATUSES.has(c.status)).length;

  const stats: Array<{ label: string; value: string | number; hint: string; tone?: 'good' | 'signal' }> = [
    {
      label: 'Lost reports',
      value: user?.stats.lostReports ?? '—',
      hint: 'Posted by you',
    },
    {
      label: 'Found reports',
      value: user?.stats.foundReports ?? '—',
      hint: 'Posted by you',
    },
    {
      label: 'Recoveries',
      value: user?.stats.recoveries ?? '—',
      hint: 'Items returned, confirmed by both sides',
      tone: 'good',
    },
    {
      label: 'Open claims',
      value: openClaims ?? '—',
      hint: data?.claimsError ? 'Could not load — try again' : 'Waiting on a decision or your action',
      tone: 'signal',
    },
  ];

  /* ── Needs your attention ─────────────────────────────────────────── */
  const attention: AttentionRow[] = [];
  for (const claim of data?.claimsOnMyReports ?? []) {
    if (!OPEN_CLAIM_STATUSES.has(claim.status)) continue;
    if (attention.length >= 4) break;
    attention.push({
      key: `claim-${claim.publicId}`,
      icon: <Inbox size={16} />,
      text: `Claim on “${claim.reportTitle}” is ${claim.status.replace('_', ' ').toLowerCase()}`,
      meta: `Filed ${timeAgo(claim.createdAt)}`,
      to: `/claims/${claim.publicId}`,
      cta: 'Review claim',
    });
  }
  for (const match of data?.suggestedMatches ?? []) {
    if (match.score < ATTENTION_SCORE) continue;
    if (attention.length >= 4) break;
    attention.push({
      key: `match-${match.id}`,
      icon: <MapPin size={16} />,
      text: `Possible match (${Math.round(match.score)}%) for “${match.found.title}”`,
      meta: `Suggested ${timeAgo(match.createdAt)}`,
      to: `/matches/${match.id}`,
      cta: 'See why',
    });
  }
  const unreadCount = data?.unreadNotifications?.length ?? 0;
  if (unreadCount > 0 && attention.length < 4) {
    attention.push({
      key: 'notifications',
      icon: <Bell size={16} />,
      text: `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`,
      meta: data?.unreadNotifications?.[0]
        ? `Latest: ${data.unreadNotifications[0].title}`
        : '',
      to: '/notifications',
      cta: 'Open',
    });
  }

  const nothingFetched =
    data !== null &&
    data.recentReports === null &&
    data.suggestedMatches === null &&
    data.myClaims === null &&
    data.claimsOnMyReports === null &&
    data.unreadNotifications === null;

  const everythingEmpty =
    data !== null &&
    (data.recentReports?.length ?? 0) === 0 &&
    (data.suggestedMatches?.length ?? 0) === 0 &&
    (data.myClaims?.length ?? 0) === 0 &&
    attention.length === 0;

  /* ── Render ───────────────────────────────────────────────────────── */
  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Good to see you, {firstName}.
        </h1>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-haze-600">
          {user ? (
            <>
              <span className="badge badge-signal">{user.reputationGrade}</span>
              <span className="font-semibold text-ink-900">{user.reputation} reputation points</span>
            </>
          ) : null}
        </div>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-haze-600">
          Reputation is earned from <strong className="font-semibold text-ink-800">verified returns</strong> and
          moderated outcomes — never for posting a report. The more items you genuinely return, the more your word
          counts when you need to claim something back.
        </p>
      </header>

      {/* Stats */}
      {dash.loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <CardSkeleton key={i} rows={2} />
          ))}
        </div>
      ) : nothingFetched && dash.error ? (
        <ErrorState message={dash.error} onRetry={dash.reload} title="Your dashboard could not load" />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {stats.map((s) => (
            <StatCard key={s.label} label={s.label} value={s.value} hint={s.hint} tone={s.tone} />
          ))}
        </div>
      )}

      {/* Quick actions */}
      <div className="flex flex-wrap gap-3">
        <Button variant="primary" to="/report/lost">
          <FilePlus2 size={16} /> Report lost
        </Button>
        <Button variant="signal" to="/report/found">
          <FilePlus2 size={16} /> Report found
        </Button>
        <Button to="/browse">
          <Search size={16} /> Browse reports
        </Button>
      </div>

      {/* Needs your attention */}
      <section aria-labelledby="attention-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="attention-heading" className="panel-title">
            Needs your attention
          </h2>
          <Link to="/claims" className="text-xs font-semibold text-signal-600 hover:text-signal-700">
            All claims
          </Link>
        </div>

        {dash.loading && !data ? (
          <div className="mt-3 space-y-3">
            <CardSkeleton rows={2} />
            <CardSkeleton rows={2} />
          </div>
        ) : data?.reportsError && data.matchesError && data.claimsError && data.notificationsError ? (
          <div className="mt-3">
            <ErrorState message={dash.error || 'The dashboard data could not be loaded.'} onRetry={dash.reload} />
          </div>
        ) : attention.length > 0 ? (
          <ul className="mt-3 space-y-2">
            {attention.map((row) => (
              <li key={row.key}>
                <Link
                  to={row.to}
                  className="card flex items-center gap-3 px-4 py-3 transition-colors hover:border-signal-300 hover:bg-signal-50"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-signal-100 text-signal-700">
                    {row.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink-900">{row.text}</span>
                    {row.meta ? <span className="block text-xs text-haze-500">{row.meta}</span> : null}
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-signal-600">{row.cta} →</span>
                </Link>
              </li>
            ))}
          </ul>
        ) : everythingEmpty ? (
          <div className="mt-3">
            <EmptyState
              title="Nothing needs you right now"
              description="Start by reporting the item you lost or found — the matcher compares it against every opposite-type report and shows you exactly why a pair scores the way it does."
              action={
                <div className="flex flex-wrap justify-center gap-2">
                  <Button variant="primary" size="sm" to="/report/lost">
                    Report lost
                  </Button>
                  <Button variant="signal" size="sm" to="/report/found">
                    Report found
                  </Button>
                  <Button size="sm" to="/browse">
                    Browse instead
                  </Button>
                </div>
              }
            />
          </div>
        ) : (
          <div className="mt-3">
            <EmptyState
              title="You're all caught up"
              description="No claims waiting on you, no high-scoring matches, no unread notifications. New activity will appear here the moment it happens."
              action={
                <Button size="sm" to="/browse">
                  Browse reports
                </Button>
              }
            />
          </div>
        )}
      </section>

      {/* Recent reports */}
      <section aria-labelledby="recent-heading">
        <div className="flex items-baseline justify-between gap-3">
          <h2 id="recent-heading" className="panel-title">
            Your recent reports
          </h2>
          <Link to="/my-reports" className="text-xs font-semibold text-signal-600 hover:text-signal-700">
            Manage all
          </Link>
        </div>

        {dash.loading && !data ? (
          <div className="mt-3">
            <CardSkeleton rows={4} />
          </div>
        ) : data?.reportsError ? (
          <div className="mt-3">
            <ErrorState message={data.reportsError} onRetry={dash.reload} title="Recent reports could not load" />
          </div>
        ) : (data?.recentReports?.length ?? 0) > 0 ? (
          <ul className="mt-3 divide-y divide-haze-200 overflow-hidden rounded-2xl border border-haze-200 bg-white shadow-card">
            {data?.recentReports?.map((report) => (
              <li key={report.publicId} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    to={`/reports/${report.publicId}`}
                    className="block truncate text-sm font-semibold text-ink-900 hover:text-signal-600"
                  >
                    {report.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-haze-500">
                    {report.type === 'lost' ? 'Lost' : 'Found'} · {report.placeLabel} · created{' '}
                    {formatDate(report.createdAt)}
                  </p>
                </div>
                <StatusBadge status={report.status} />
              </li>
            ))}
          </ul>
        ) : (
          <div className="mt-3">
            <EmptyState
              title="No reports yet"
              description="Your first report takes about a minute — title, description, a couple of photos and where it happened."
              action={
                <Button variant="primary" size="sm" to="/report/lost">
                  Create your first report
                </Button>
              }
            />
          </div>
        )}
      </section>

      {/* Score helper shown only when a match exists — keeps the ring honest */}
      {(data?.suggestedMatches?.length ?? 0) > 0 ? (
        <section aria-labelledby="matches-heading">
          <div className="flex items-baseline justify-between gap-3">
            <h2 id="matches-heading" className="panel-title">
              Suggested matches
            </h2>
            <Link to="/matches" className="text-xs font-semibold text-signal-600 hover:text-signal-700">
              All matches
            </Link>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {data?.suggestedMatches?.slice(0, 4).map((match) => (
              <Link
                key={match.id}
                to={`/matches/${match.id}`}
                className="card flex items-center gap-3 px-4 py-3 transition-colors hover:border-signal-300"
              >
                <ScoreRing score={match.score} size={48} />
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-ink-900">{match.found.title}</span>
                  <span className="block truncate text-xs text-haze-500">
                    ↔ {match.lost.title} · {match.found.placeLabel}
                  </span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
