import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api } from '@/lib/api';
import { useAsync, useDebounced, useTitle } from '@/lib/hooks';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  PaginationBar,
  formatDateTime,
} from '@/components/ui';
import type { Pagination } from '@/lib/types';
import { AdminLayout, dash } from './AdminLayout';

interface AuditEvent {
  id: string;
  createdAt?: string;
  actorName?: string;
  actorRole?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  metadata?: Record<string, unknown> | null;
}

function MetadataCell({ value }: { value: AuditEvent['metadata'] }) {
  if (!value || Object.keys(value).length === 0) {
    return <span className="text-haze-400">—</span>;
  }
  return (
    <details className="admin-menu max-w-[280px]">
      <summary className="cursor-pointer text-xs font-medium text-signal-600 hover:text-signal-700">
        Details
      </summary>
      <pre className="mt-2 max-h-56 overflow-auto rounded-lg bg-haze-50 p-2 text-[11px] leading-relaxed text-haze-600">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

export default function AdminAudit() {
  useTitle('Admin · Audit log');
  const [params, setParams] = useSearchParams();

  const action = params.get('action') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);

  const [draft, setDraft] = useState(action);
  const debounced = useDebounced(draft);

  const state = useAsync<{ events: AuditEvent[]; pagination: Pagination }>(
    (signal) =>
      api.get<{ events: AuditEvent[]; pagination: Pagination }>('/api/v1/admin/audit', {
        query: { action: debounced || undefined, page },
        signal,
      }),
    [debounced, page],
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

  const events = state.data?.events ?? [];
  const pagination = state.data?.pagination;

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">
              Audit log
            </h1>
            <p className="mt-1 text-sm text-haze-500">
              Every state change a moderator would care about, in the order it happened.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        <div className="card p-4">
          <div className="field max-w-md">
            <label className="label" htmlFor="admin-audit-action">
              Filter by action
            </label>
            <input
              id="admin-audit-action"
              type="search"
              className="input"
              placeholder="report.status_changed, claim.decided…"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                update({ action: e.target.value }, true);
              }}
            />
            <p className="hint">
              Partial matches are accepted. IP addresses are never shown in this view — they are
              stored hashed.
            </p>
          </div>
        </div>

        {state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} title="Could not load the audit log" />
        ) : null}

        {state.loading && !state.data ? <CardSkeleton rows={7} /> : null}

        {state.data ? (
          events.length === 0 ? (
            <EmptyState
              title="No audit entries"
              description={
                action
                  ? `Nothing matches “${action}”. Try a different action name.`
                  : 'Audit entries appear as soon as state changes are recorded.'
              }
              action={
                action ? (
                  <Button
                    onClick={() => {
                      setDraft('');
                      update({ action: '' });
                    }}
                  >
                    Clear filter
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="admin-table min-w-[900px]">
                  <caption className="sr-only">Audit log entries</caption>
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      <th scope="col">Actor</th>
                      <th scope="col">Role</th>
                      <th scope="col">Action</th>
                      <th scope="col">Entity</th>
                      <th scope="col">Metadata</th>
                      <th scope="col">IP</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((e, i) => (
                      <tr key={e.id ?? `${e.createdAt}-${i}`}>
                        <td className="whitespace-nowrap text-haze-600">
                          {formatDateTime(e.createdAt)}
                        </td>
                        <td className="max-w-[180px] truncate">{dash(e.actorName)}</td>
                        <td>{dash(e.actorRole)}</td>
                        <td>
                          <code className="rounded bg-haze-100 px-1.5 py-0.5 text-xs text-ink-700">
                            {dash(e.action)}
                          </code>
                        </td>
                        <td className="max-w-[220px]">
                          {dash(e.entityType)}
                          <span className="block truncate text-[11px] text-haze-400">
                            {dash(e.entityId)}
                          </span>
                        </td>
                        <td>
                          <MetadataCell value={e.metadata} />
                        </td>
                        <td className="text-haze-400">—</td>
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
    </AdminLayout>
  );
}
