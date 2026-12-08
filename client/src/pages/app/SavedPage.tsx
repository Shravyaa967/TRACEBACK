import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { ApiError, api } from '@/lib/api';
import type { Pagination, Report } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  SmartImage,
  StatusBadge,
  TypeBadge,
  formatDate,
} from '@/components/ui';

interface ReportsResponse {
  reports: Report[];
  pagination: Pagination;
}

interface SavedState {
  /**
   * False when the server rejects `saved=true` (400/404).
   * INTEGRATOR: confirm whether GET /api/v1/reports?saved=true is supported by
   * the reports router. The frozen contract (docs/CONTRACT.md §2.3) does not
   * list a `saved` query param, and there is no dedicated saved-list endpoint,
   * so this page degrades to an honest message when the param is refused.
   */
  supported: boolean;
  reports: Report[];
}

/**
 * Saved reports.
 *
 * The contract has no saved-list endpoint, so we ask GET /reports for
 * `saved=true` and additionally filter on the per-row `saved` flag that the
 * report shape guarantees. If the server answers 400/404 for the unknown
 * query param we fall back to guidance instead of showing wrong data.
 */
export default function SavedPage() {
  useTitle('Saved reports');

  const query = useAsync<SavedState>(
    (signal) =>
      api
        .get<ReportsResponse>('/api/v1/reports', { query: { saved: true, limit: 50 }, signal })
        .then((data) => ({
          supported: true,
          reports: (data.reports ?? []).filter((r) => r.saved),
        }))
        .catch((err: unknown) => {
          if (err instanceof ApiError && (err.status === 400 || err.status === 404)) {
            return { supported: false, reports: [] };
          }
          throw err;
        }),
    [],
  );

  const supported = query.data?.supported ?? true;
  const reports = query.data?.reports ?? [];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Saved reports
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-haze-600">
          Reports you bookmarked to keep an eye on — a found item you are hoping nobody claims, or a lost report
          you check for matches.
        </p>
      </header>

      {query.loading && !query.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      ) : query.error ? (
        <ErrorState message={query.error} onRetry={query.reload} title="Saved reports could not load" />
      ) : !supported ? (
        <EmptyState
          icon={<Bookmark size={22} />}
          title="Saved reports are available from each report page"
          description="Tap the bookmark icon on any report to save it for later. This build does not expose a saved-list endpoint yet, so there is nothing to show here."
          action={
            <Button variant="primary" size="sm" to="/browse">
              Browse reports
            </Button>
          }
        />
      ) : reports.length === 0 ? (
        <EmptyState
          icon={<Bookmark size={22} />}
          title="You have not saved any reports yet"
          description="Open any report and tap the bookmark icon — saved reports collect here so you can check them for updates without searching again."
          action={
            <Button variant="primary" size="sm" to="/browse">
              Browse reports
            </Button>
          }
        />
      ) : (
        <div className="space-y-3">
          {reports.map((report) => (
            <article key={report.publicId} className="card p-4 sm:p-5">
              <div className="flex flex-wrap items-start gap-4">
                <Link
                  to={`/reports/${report.publicId}`}
                  className="h-20 w-24 shrink-0 overflow-hidden rounded-xl border border-haze-200 sm:h-24 sm:w-32"
                >
                  <SmartImage
                    src={report.images[0]?.publicUrl ?? null}
                    alt={report.title}
                    className="h-full w-full"
                    ratio=""
                  />
                </Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <TypeBadge type={report.type} />
                    <StatusBadge status={report.status} />
                  </div>
                  <Link
                    to={`/reports/${report.publicId}`}
                    className="mt-1.5 block font-display text-base font-semibold text-ink-900 hover:text-signal-600"
                  >
                    <span className="line-clamp-1">{report.title}</span>
                  </Link>
                  <p className="mt-0.5 text-xs text-haze-500">
                    {report.placeLabel} · occurred {formatDate(report.occurredAt)}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" to={`/reports/${report.publicId}`}>
                    View
                  </Button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
