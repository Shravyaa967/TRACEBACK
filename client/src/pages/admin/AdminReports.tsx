import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import type { Pagination, Report, ReportStatus } from '@/lib/types';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  Modal,
  PaginationBar,
  StatusBadge,
  TextArea,
  TypeBadge,
  formatDate,
} from '@/components/ui';
import { AdminLayout, dash } from './AdminLayout';

const REPORT_STATUSES: ReportStatus[] = [
  'DRAFT',
  'ACTIVE',
  'MATCH_FOUND',
  'CLAIM_PENDING',
  'UNDER_VERIFICATION',
  'CLAIM_APPROVED',
  'CLAIM_REJECTED',
  'HANDOVER_PENDING',
  'RECOVERED',
  'EXPIRED',
  'ARCHIVED',
  'DISPUTED',
];

type ModerateAction = 'hide' | 'restore' | 'archive' | 'expire' | 'feature' | 'delete';

const ACTION_LABELS: Record<ModerateAction, string> = {
  hide: 'Hide',
  restore: 'Restore',
  archive: 'Archive',
  expire: 'Expire',
  feature: 'Feature',
  delete: 'Delete',
};

interface ModerationOption {
  action: ModerateAction;
  label: string;
  /** The server rejects these without a reason (400). */
  needsReason: boolean;
  danger?: boolean;
}

const ACTIONS: ModerationOption[] = [
  { action: 'hide', label: 'Hide from listings', needsReason: true },
  { action: 'restore', label: 'Restore', needsReason: false },
  { action: 'archive', label: 'Archive', needsReason: false },
  { action: 'expire', label: 'Expire now', needsReason: false },
  { action: 'feature', label: 'Feature on the landing page', needsReason: false },
  { action: 'delete', label: 'Delete permanently', needsReason: true, danger: true },
];

function ModerateModal({
  report,
  option,
  onClose,
  onDone,
}: {
  report: Report;
  option: ModerationOption;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState('');

  const blocked = option.needsReason && reason.trim().length === 0;

  async function submit(action: ModerateAction = option.action) {
    if (blocked) return;
    setPending(true);
    setError('');
    setConflict('');
    try {
      await api.post(`/api/v1/admin/reports/${report.publicId}/moderate`, {
        action,
        reason: reason.trim() || undefined,
      });
      toast.success(`${ACTION_LABELS[action]} applied to “${report.title}”.`);
      onDone();
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setConflict(err.message);
      else setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`${option.label} — report`}
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={option.danger ? 'danger' : 'primary'}
            onClick={() => void submit()}
            loading={pending}
            disabled={blocked}
          >
            {option.label}
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="rounded-xl border border-haze-200 bg-haze-50 p-3">
          <p className="text-sm font-medium text-ink-900">{report.title}</p>
          <p className="mt-1 text-xs text-haze-500">
            {report.publicId} · created {report.createdAt ? report.createdAt.slice(0, 10) : '—'}
          </p>
        </div>

        <TextArea
          label="Reason"
          required={option.needsReason}
          hint={
            option.needsReason
              ? 'Recorded in the moderation log — required by the server for this action.'
              : 'Optional. Recorded in the moderation log.'
          }
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Why is this action being taken?"
        />

        {error ? (
          <p className="error-text" role="alert">
            {error}
          </p>
        ) : null}

        {conflict ? (
          <div className="rounded-xl border border-flag-100 bg-flag-50 p-3" role="alert">
            <p className="text-sm text-flag-600">{conflict}</p>
            <p className="mt-1 text-xs text-flag-600">
              Claims are attached to this report, so it cannot be deleted. Archiving keeps the
              record and removes it from public listings.
            </p>
            {option.action === 'delete' ? (
              <Button
                size="sm"
                className="mt-2"
                onClick={() => void submit('archive')}
                loading={pending}
              >
                Archive instead
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

export default function AdminReports() {
  useTitle('Admin · Reports');
  const [params, setParams] = useSearchParams();

  const status = params.get('status') ?? '';
  const type = params.get('type') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);

  const [moderating, setModerating] = useState<{ report: Report; option: ModerationOption } | null>(
    null,
  );

  const state = useAsync<{ reports: Report[]; pagination: Pagination }>(
    (signal) =>
      api.get<{ reports: Report[]; pagination: Pagination }>('/api/v1/admin/reports', {
        query: { status: status || undefined, type: type || undefined, page },
        signal,
      }),
    [status, type, page],
  );

  function update(next: Record<string, string>, resetPage = false) {
    const p = new URLSearchParams(params);
    for (const [key, value] of Object.entries(next)) {
      if (value) p.set(key, value);
      else p.delete(key);
    }
    if (resetPage) p.delete('page');
    setParams(p, { replace: true });
  }

  const reports = state.data?.reports ?? [];
  const pagination = state.data?.pagination;

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Reports</h1>
            <p className="mt-1 text-sm text-haze-500">
              Every report on the platform, with moderation actions.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        <div className="card grid gap-3 p-4 sm:grid-cols-2 lg:max-w-xl">
          <div className="field">
            <label className="label" htmlFor="admin-report-status">
              Status
            </label>
            <select
              id="admin-report-status"
              className="select"
              value={status}
              onChange={(e) => update({ status: e.target.value }, true)}
            >
              <option value="">All statuses</option>
              {REPORT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="admin-report-type">
              Type
            </label>
            <select
              id="admin-report-type"
              className="select"
              value={type}
              onChange={(e) => update({ type: e.target.value }, true)}
            >
              <option value="">Lost and found</option>
              <option value="lost">Lost only</option>
              <option value="found">Found only</option>
            </select>
          </div>
        </div>

        {state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} title="Could not load reports" />
        ) : null}

        {state.loading && !state.data ? <CardSkeleton rows={6} /> : null}

        {state.data && !state.error ? (
          reports.length === 0 ? (
            <EmptyState
              title="No reports match these filters"
              description="Try a different status or type, or clear the filters."
              action={
                <Button onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="admin-table min-w-[820px]">
                  <caption className="sr-only">Reports matching the selected filters</caption>
                  <thead>
                    <tr>
                      <th scope="col">Title</th>
                      <th scope="col">Type</th>
                      <th scope="col">Status</th>
                      <th scope="col">Owner</th>
                      <th scope="col">Created</th>
                      <th scope="col">Claims</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.map((r) => (
                      <tr key={r.publicId}>
                        <td className="max-w-[260px]">
                          <Link
                            to={`/reports/${r.publicId}`}
                            className="font-medium text-ink-900 hover:text-signal-600"
                          >
                            {r.title}
                          </Link>
                          <p className="mt-0.5 text-[11px] text-haze-400">{r.publicId}</p>
                        </td>
                        <td>
                          <TypeBadge type={r.type} />
                        </td>
                        <td>
                          <StatusBadge status={r.status} />
                        </td>
                        <td className="max-w-[160px] truncate">{dash(r.owner?.displayName)}</td>
                        <td className="whitespace-nowrap text-haze-600">{formatDate(r.createdAt)}</td>
                        <td className="tabular-nums">{dash(r.claimCount)}</td>
                        <td>
                          <details className="admin-menu relative print:hidden">
                            <summary className="btn btn-ghost btn-sm">Actions</summary>
                            <div className="absolute right-0 z-20 mt-1 w-56 rounded-xl border border-haze-200 bg-white p-1 shadow-lift">
                              {ACTIONS.map((option) => (
                                <button
                                  key={option.action}
                                  type="button"
                                  className={`block w-full rounded-lg px-3 py-2 text-left text-sm ${
                                    option.danger
                                      ? 'text-flag-600 hover:bg-flag-50'
                                      : 'text-ink-800 hover:bg-haze-50'
                                  }`}
                                  onClick={(e) => {
                                    const menu = e.currentTarget.closest('details');
                                    if (menu instanceof HTMLDetailsElement) menu.open = false;
                                    setModerating({ report: r, option });
                                  }}
                                >
                                  {option.label}
                                  {option.needsReason ? (
                                    <span className="ml-1 text-[10px] uppercase tracking-wide text-haze-400">
                                      · reason
                                    </span>
                                  ) : null}
                                </button>
                              ))}
                            </div>
                          </details>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {pagination ? (
                <div className="border-t border-haze-200 px-4 py-3">
                  <PaginationBar
                    page={pagination.page}
                    pages={pagination.pages}
                    total={pagination.total}
                    onChange={(next) => update({ page: String(next) })}
                  />
                </div>
              ) : null}
            </div>
          )
        ) : null}
      </div>

      {moderating ? (
        <ModerateModal
          report={moderating.report}
          option={moderating.option}
          onClose={() => setModerating(null)}
          onDone={() => {
            setModerating(null);
            state.reload();
          }}
        />
      ) : null}
    </AdminLayout>
  );
}
