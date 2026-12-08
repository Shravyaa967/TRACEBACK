import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAsync, useDebounced, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import type { Pagination, Role, UserStats } from '@/lib/types';
import {
  Avatar,
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  Modal,
  PaginationBar,
  Select,
  TextArea,
  formatDate,
} from '@/components/ui';
import { AdminLayout, dash } from './AdminLayout';

interface AdminUserRow {
  id: string;
  displayName?: string;
  email?: string;
  role?: Role;
  status?: string;
  reputation?: number;
  createdAt?: string;
  stats?: UserStats;
}

const ROLES: Role[] = ['visitor', 'user', 'moderator', 'admin'];
const STATUSES = ['pending', 'active', 'suspended', 'deleted'];

function RoleModal({
  target,
  isSelf,
  onClose,
  onDone,
}: {
  target: AdminUserRow;
  isSelf: boolean;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [role, setRole] = useState<Role>(target.role ?? 'user');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    setPending(true);
    setError('');
    try {
      await api.post(`/api/v1/admin/users/${target.id}/role`, { role });
      toast.success(`Role updated for ${target.displayName ?? target.email ?? target.id}.`);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Change role"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void save()}
            loading={pending}
            disabled={isSelf || pending}
          >
            Save role
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="rounded-xl border border-haze-200 bg-haze-50 p-3 text-sm text-haze-600">
          <span className="font-medium text-ink-900">{target.displayName ?? target.email ?? target.id}</span>
          {target.email ? <span className="block text-xs text-haze-500">{target.email}</span> : null}
        </div>

        <Select
          label="Role"
          required
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
          disabled={isSelf}
          error={error || undefined}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </Select>

        {isSelf ? (
          <p className="rounded-xl border border-signal-100 bg-signal-50 p-3 text-xs leading-relaxed text-signal-700">
            You cannot change your own role — the server rejects it. Ask another administrator to
            make this change.
          </p>
        ) : (
          <p className="hint">
            Roles decide what the signed-in user can see: moderators can review reports and claims;
            administrators can also manage users, audit and settings.
          </p>
        )}
      </div>
    </Modal>
  );
}

function StatusModal({
  target,
  onClose,
  onDone,
}: {
  target: AdminUserRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState(target.status ?? 'active');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const blocked = reason.trim().length === 0;

  async function save() {
    if (blocked) return;
    setPending(true);
    setError('');
    try {
      await api.post(`/api/v1/admin/users/${target.id}/status`, {
        status,
        reason: reason.trim(),
      });
      toast.success(`Status updated for ${target.displayName ?? target.email ?? target.id}.`);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Change account status"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={pending} disabled={blocked}>
            Save status
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="rounded-xl border border-haze-200 bg-haze-50 p-3 text-sm text-haze-600">
          <span className="font-medium text-ink-900">{target.displayName ?? target.email ?? target.id}</span>
          {target.email ? <span className="block text-xs text-haze-500">{target.email}</span> : null}
        </div>

        <Select
          label="Status"
          required
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        >
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>

        <TextArea
          label="Reason"
          required
          hint="Stored with the account change and written to the audit log."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={1000}
          rows={3}
          placeholder="Why is this status changing?"
        />

        {error ? (
          <p className="error-text" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

export default function AdminUsers() {
  useTitle('Admin · Users');
  const { user: me } = useAuth();
  const [params, setParams] = useSearchParams();

  const query = params.get('q') ?? '';
  const role = params.get('role') ?? '';
  const status = params.get('status') ?? '';
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);

  const [draft, setDraft] = useState(query);
  const debounced = useDebounced(draft);
  const [roleTarget, setRoleTarget] = useState<AdminUserRow | null>(null);
  const [statusTarget, setStatusTarget] = useState<AdminUserRow | null>(null);

  const state = useAsync<{ users: AdminUserRow[]; pagination: Pagination }>(
    (signal) =>
      api.get<{ users: AdminUserRow[]; pagination: Pagination }>('/api/v1/admin/users', {
        query: {
          q: debounced || undefined,
          role: role || undefined,
          status: status || undefined,
          page,
        },
        signal,
      }),
    [debounced, role, status, page],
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

  const users = state.data?.users ?? [];
  const pagination = state.data?.pagination;

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Users</h1>
            <p className="mt-1 text-sm text-haze-500">
              Accounts, roles and account status across the platform.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        <div className="card grid gap-3 p-4 md:grid-cols-3">
          <div className="field">
            <label className="label" htmlFor="admin-user-search">
              Search
            </label>
            <input
              id="admin-user-search"
              type="search"
              className="input"
              placeholder="Name or email"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                update({ q: e.target.value }, true);
              }}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="admin-user-role">
              Role
            </label>
            <select
              id="admin-user-role"
              className="select"
              value={role}
              onChange={(e) => update({ role: e.target.value }, true)}
            >
              <option value="">All roles</option>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label className="label" htmlFor="admin-user-status">
              Status
            </label>
            <select
              id="admin-user-status"
              className="select"
              value={status}
              onChange={(e) => update({ status: e.target.value }, true)}
            >
              <option value="">All statuses</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>

        <p className="text-xs text-haze-500">
          The role of your own account cannot be changed from this screen — the server rejects a
          role change made by the acting administrator. Ask another administrator to update it.
        </p>

        {state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} title="Could not load users" />
        ) : null}

        {state.loading && !state.data ? <CardSkeleton rows={6} /> : null}

        {state.data ? (
          users.length === 0 ? (
            <EmptyState
              title="No users match these filters"
              description="Try a different search term, role or status."
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="admin-table min-w-[900px]">
                  <caption className="sr-only">Platform accounts</caption>
                  <thead>
                    <tr>
                      <th scope="col">Name</th>
                      <th scope="col">Email</th>
                      <th scope="col">Role</th>
                      <th scope="col">Status</th>
                      <th scope="col">Reputation</th>
                      <th scope="col">Joined</th>
                      <th scope="col">Reports</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map((u) => {
                      const isSelf = me?.id === u.id;
                      const reportCount = u.stats
                        ? u.stats.lostReports + u.stats.foundReports
                        : undefined;
                      return (
                        <tr key={u.id}>
                          <td>
                            <span className="flex items-center gap-2">
                              <Avatar name={u.displayName ?? u.email ?? '?'} size={28} />
                              <span className="font-medium text-ink-900">
                                {dash(u.displayName)}
                                {isSelf ? (
                                  <span className="ml-1.5 text-[10px] uppercase tracking-wide text-signal-600">
                                    you
                                  </span>
                                ) : null}
                              </span>
                            </span>
                          </td>
                          <td className="max-w-[220px] truncate">{dash(u.email)}</td>
                          <td>
                            <span className="badge badge-neutral">{dash(u.role)}</span>
                          </td>
                          <td>{dash(u.status)}</td>
                          <td className="tabular-nums">{dash(u.reputation)}</td>
                          <td className="whitespace-nowrap text-haze-600">
                            {formatDate(u.createdAt)}
                          </td>
                          <td className="tabular-nums">{dash(reportCount)}</td>
                          <td>
                            <details className="admin-menu relative print:hidden">
                              <summary className="btn btn-ghost btn-sm">Actions</summary>
                              <div className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-haze-200 bg-white p-1 shadow-lift">
                                <button
                                  type="button"
                                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink-800 hover:bg-haze-50 disabled:opacity-50"
                                  disabled={isSelf}
                                  title={
                                    isSelf
                                      ? 'You cannot change your own role — the server rejects it.'
                                      : undefined
                                  }
                                  onClick={(e) => {
                                    const menu = e.currentTarget.closest('details');
                                    if (menu instanceof HTMLDetailsElement) menu.open = false;
                                    setRoleTarget(u);
                                  }}
                                >
                                  Change role…
                                </button>
                                <button
                                  type="button"
                                  className="block w-full rounded-lg px-3 py-2 text-left text-sm text-ink-800 hover:bg-haze-50"
                                  onClick={(e) => {
                                    const menu = e.currentTarget.closest('details');
                                    if (menu instanceof HTMLDetailsElement) menu.open = false;
                                    setStatusTarget(u);
                                  }}
                                >
                                  Change status…
                                </button>
                              </div>
                            </details>
                          </td>
                        </tr>
                      );
                    })}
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

      {roleTarget ? (
        <RoleModal
          target={roleTarget}
          isSelf={me?.id === roleTarget.id}
          onClose={() => setRoleTarget(null)}
          onDone={() => {
            setRoleTarget(null);
            state.reload();
          }}
        />
      ) : null}

      {statusTarget ? (
        <StatusModal
          target={statusTarget}
          onClose={() => setStatusTarget(null)}
          onDone={() => {
            setStatusTarget(null);
            state.reload();
          }}
        />
      ) : null}
    </AdminLayout>
  );
}
