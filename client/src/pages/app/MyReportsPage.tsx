import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import type { Pagination, Report, ReportStatus } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  CardSkeleton,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PaginationBar,
  SmartImage,
  StatusBadge,
  TypeBadge,
  formatDate,
} from '@/components/ui';

type TabKey = 'active' | 'drafts' | 'recovered' | 'archived';

const TABS: Array<{ key: TabKey; label: string; status: ReportStatus }> = [
  { key: 'active', label: 'Active', status: 'ACTIVE' },
  { key: 'drafts', label: 'Drafts', status: 'DRAFT' },
  { key: 'recovered', label: 'Recovered', status: 'RECOVERED' },
  { key: 'archived', label: 'Archived', status: 'ARCHIVED' },
];

const EMPTY_COPY: Record<TabKey, { title: string; description: string }> = {
  active: {
    title: 'No active reports',
    description:
      'Published reports live here while they are waiting to be matched, claimed or handed over. Reports that move into a claim state are still reachable from the dashboard and claims pages.',
  },
  drafts: {
    title: 'No drafts',
    description: 'Save a report as a draft while you gather photos or details — drafts are only visible to you.',
  },
  recovered: {
    title: 'Nothing recovered yet',
    description:
      'When both parties confirm a handover, the report moves here with its full chain of custody.',
  },
  archived: {
    title: 'Nothing archived',
    description: 'Archiving hides a report from browsing without destroying it or its claim history.',
  },
};

/** Duplicates reported by the publish endpoint — informational only. */
interface DuplicateHint {
  publicId?: string;
  title?: string;
  score?: number;
}

interface PublishResponse {
  report: Report;
  duplicates?: DuplicateHint[];
}

interface ReportsResponse {
  reports: Report[];
  pagination: Pagination;
}

export default function MyReportsPage() {
  useTitle('My reports');
  const toast = useToast();

  const [tab, setTab] = useState<TabKey>('active');
  const [page, setPage] = useState(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Report | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [publishNotice, setPublishNotice] = useState<string | null>(null);

  const status = TABS.find((t) => t.key === tab)?.status ?? 'ACTIVE';
  const query = useAsync<ReportsResponse>(
    (signal) =>
      api.get<ReportsResponse>('/api/v1/reports', {
        query: { mine: true, status, page, limit: 10 },
        signal,
      }),
    [status, page],
  );

  const reports = query.data?.reports ?? [];
  const pagination = query.data?.pagination;

  function selectTab(next: TabKey) {
    setTab(next);
    setPage(1);
    setPublishNotice(null);
  }

  async function runAction(key: string, action: () => Promise<void>, successMessage: string) {
    setBusyKey(key);
    try {
      await action();
      toast.success(successMessage);
      query.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyKey(null);
    }
  }

  const publish = (report: Report) =>
    runAction(
      `publish:${report.publicId}`,
      async () => {
        const res = await api.post<PublishResponse>(`/api/v1/reports/${report.publicId}/publish`);
        const dups = res.duplicates ?? [];
        if (dups.length > 0) {
          const names = dups
            .slice(0, 3)
            .map((d) => d.title ?? 'an existing report')
            .join(', ');
          setPublishNotice(
            `Published. The matcher found ${dups.length} similar report${dups.length === 1 ? '' : 's'} already on the platform (${names}). Nothing is wrong — check Matches to see whether one of them is the same item.`,
          );
        }
      },
      'Report published — matching is running now.',
    );

  const changeStatus = (report: Report, next: ReportStatus, message: string) =>
    runAction(
      `status:${report.publicId}`,
      () =>
        api.post(`/api/v1/reports/${report.publicId}/status`, { status: next }).then(() => undefined),
      message,
    );

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeletePending(true);
    try {
      await api.del(`/api/v1/reports/${deleteTarget.publicId}`);
      toast.success('Report deleted.');
      setDeleteTarget(null);
      query.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">My reports</h1>
          <p className="mt-1 text-sm text-haze-600">
            Every report you have posted, in the state it is in right now.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="primary" to="/report/lost">
            Report lost
          </Button>
          <Button size="sm" variant="signal" to="/report/found">
            Report found
          </Button>
        </div>
      </header>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 rounded-xl border border-haze-200 bg-white p-1 shadow-card" role="tablist" aria-label="Report status">
        {TABS.map((t) => {
          const active = t.key === tab;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(t.key)}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                active ? 'bg-ink-900 text-white' : 'text-haze-600 hover:bg-haze-100 hover:text-ink-900'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {publishNotice ? (
        <div
          className="flex items-start justify-between gap-3 rounded-2xl border border-signal-200 bg-signal-50 px-4 py-3 text-sm text-signal-800"
          role="status"
        >
          <p className="leading-relaxed">{publishNotice}</p>
          <button
            type="button"
            className="shrink-0 rounded-md p-1 text-signal-700 hover:bg-signal-100"
            onClick={() => setPublishNotice(null)}
            aria-label="Dismiss notice"
          >
            ✕
          </button>
        </div>
      ) : null}

      {/* List */}
      {query.loading && !query.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      ) : query.error ? (
        <ErrorState message={query.error} onRetry={query.reload} title="Your reports could not load" />
      ) : reports.length === 0 ? (
        <EmptyState
          title={EMPTY_COPY[tab].title}
          description={EMPTY_COPY[tab].description}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="primary" to="/report/lost">
                Report lost
              </Button>
              <Button size="sm" variant="signal" to="/report/found">
                Report found
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-3">
          {reports.map((report) => {
            const allowed = report.allowedNext;
            const canArchive = allowed ? allowed.includes('ARCHIVED') : report.status === 'ACTIVE' || report.status === 'DRAFT';
            const canRestore = allowed ? allowed.includes('ACTIVE') : report.status === 'ARCHIVED';
            const key = (action: string) => `${action}:${report.publicId}`;
            const isBusy = (action: string) => busyKey === key(action);

            return (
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
                      {report.claimCount > 0 ? (
                        <span className="badge badge-neutral">
                          {report.claimCount} claim{report.claimCount === 1 ? '' : 's'}
                        </span>
                      ) : null}
                      {report.hasSecretSignals ? (
                        <span className="badge badge-good">Ownership questions set</span>
                      ) : null}
                    </div>
                    <Link
                      to={`/reports/${report.publicId}`}
                      className="mt-1.5 block font-display text-base font-semibold text-ink-900 hover:text-signal-600"
                    >
                      <span className="line-clamp-1">{report.title}</span>
                    </Link>
                    <p className="mt-0.5 text-xs text-haze-500">
                      {report.placeLabel} · occurred {formatDate(report.occurredAt)} · posted{' '}
                      {formatDate(report.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="mt-3.5 flex flex-wrap gap-2 border-t border-haze-200 pt-3.5">
                  <Button size="sm" to={`/my-reports/${report.publicId}/edit`} disabled={busyKey !== null}>
                    Edit
                  </Button>
                  <Button size="sm" to={`/reports/${report.publicId}`} disabled={busyKey !== null}>
                    View
                  </Button>
                  {report.status === 'DRAFT' ? (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={isBusy('publish')}
                      disabled={busyKey !== null && !isBusy('publish')}
                      onClick={() => publish(report)}
                    >
                      Publish
                    </Button>
                  ) : null}
                  {canArchive ? (
                    <Button
                      size="sm"
                      loading={isBusy('status')}
                      disabled={busyKey !== null && !isBusy('status')}
                      onClick={() => changeStatus(report, 'ARCHIVED', 'Report archived.')}
                    >
                      Archive
                    </Button>
                  ) : null}
                  {canRestore ? (
                    <Button
                      size="sm"
                      variant="primary"
                      loading={isBusy('status')}
                      disabled={busyKey !== null && !isBusy('status')}
                      onClick={() => changeStatus(report, 'ACTIVE', 'Report restored to Active.')}
                    >
                      Restore
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busyKey !== null}
                    onClick={() => setDeleteTarget(report)}
                  >
                    Delete
                  </Button>
                </div>
              </article>
            );
          })}

          {pagination ? (
            <div className="card px-4 py-3">
              <PaginationBar
                page={pagination.page}
                pages={pagination.pages}
                total={pagination.total}
                onChange={setPage}
              />
            </div>
          ) : null}
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title={`Delete “${deleteTarget?.title ?? ''}”?`}
        message="Deleting permanently removes this report. If it already has claims or an active match, the server archives it instead of deleting it, so the claim history and chain of custody are never destroyed."
        confirmLabel="Delete report"
        tone="danger"
        loading={deletePending}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
