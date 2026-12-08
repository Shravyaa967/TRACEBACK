import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import type { ReportOwner } from '@/lib/types';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  Modal,
  Select,
  TextArea,
  formatDate,
  timeAgo,
} from '@/components/ui';
import { AdminLayout, dash } from './AdminLayout';

type FlagDecision = '' | 'CONFIRMED' | 'DISMISSED';

interface FlagRow {
  id: string;
  targetType?: string;
  targetId?: string;
  detector?: string;
  reason?: string;
  details?: Record<string, unknown> | string | null;
  status?: string;
  createdAt?: string;
}

interface AbuseRow {
  id: string;
  targetType?: string;
  targetId?: string;
  reason?: string;
  details?: string | null;
  status?: string;
  resolution?: string | null;
  createdAt?: string;
}

interface DisputeRow {
  id?: string;
  claimPublicId?: string;
  reportTitle?: string;
  claimant?: ReportOwner;
  holder?: ReportOwner;
  status?: string;
  reason?: string;
  createdAt?: string;
}

function StatusPill({ value }: { value?: string }) {
  if (!value) return <span className="text-haze-400">—</span>;
  const cls =
    value === 'OPEN' || value === 'IN_REVIEW'
      ? 'badge-signal'
      : value === 'CONFIRMED' || value === 'RESOLVED'
        ? 'badge-good'
        : value === 'DISMISSED'
          ? 'badge-neutral'
          : 'badge-alert';
  return <span className={cls}>{value}</span>;
}

function FlagModal({ flag, onClose, onDone }: { flag: FlagRow; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [decision, setDecision] = useState<FlagDecision>('');
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function resolve() {
    if (!decision) return;
    setPending(true);
    setError('');
    try {
      await api.post(`/api/v1/admin/flags/${flag.id}/resolve`, {
        status: decision,
        reason: reason.trim() || undefined,
      });
      toast.success(`Flag marked ${decision.toLowerCase()}.`);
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
      title="Review flag"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            onClick={() => void resolve()}
            loading={pending}
            disabled={!decision}
          >
            Record decision
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="rounded-xl border border-haze-200 bg-haze-50 p-3 text-sm">
          <p className="font-medium text-ink-900">{dash(flag.reason)}</p>
          <p className="mt-1 text-xs text-haze-500">
            {dash(flag.targetType)} · {dash(flag.targetId)} · raised {flag.createdAt ? timeAgo(flag.createdAt) : '—'}
          </p>
        </div>

        <fieldset className="stack gap-2">
          <legend className="label">Decision</legend>
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-haze-200 p-3">
            <input
              type="radio"
              name="flag-decision"
              className="mt-1"
              checked={decision === 'CONFIRMED'}
              onChange={() => setDecision('CONFIRMED')}
            />
            <span className="text-sm text-ink-800">
              <span className="block font-medium">Confirmed</span>
              <span className="block text-xs text-haze-500">
                The signal was accurate and is worth acting on.
              </span>
            </span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-haze-200 p-3">
            <input
              type="radio"
              name="flag-decision"
              className="mt-1"
              checked={decision === 'DISMISSED'}
              onChange={() => setDecision('DISMISSED')}
            />
            <span className="text-sm text-ink-800">
              <span className="block font-medium">Dismissed</span>
              <span className="block text-xs text-haze-500">
                The signal was a false positive — nothing to act on.
              </span>
            </span>
          </label>
        </fieldset>

        <TextArea
          label="Note"
          hint="Optional. Kept with the flag for the next reviewer."
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          maxLength={1000}
          rows={3}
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

function AbuseModal({
  report,
  onClose,
  onDone,
}: {
  report: AbuseRow;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [status, setStatus] = useState('RESOLVED');
  const [resolution, setResolution] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const blocked = resolution.trim().length === 0;

  async function resolve() {
    if (blocked) return;
    setPending(true);
    setError('');
    try {
      await api.post(`/api/v1/admin/abuse/${report.id}/resolve`, {
        status,
        resolution: resolution.trim(),
      });
      toast.success('Abuse report resolved.');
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
      title="Resolve abuse report"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => void resolve()} loading={pending} disabled={blocked}>
            Save resolution
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="rounded-xl border border-haze-200 bg-haze-50 p-3 text-sm">
          <p className="font-medium text-ink-900">{dash(report.reason)}</p>
          <p className="mt-1 text-xs text-haze-500">
            {dash(report.targetType)} · {dash(report.targetId)} · filed{' '}
            {report.createdAt ? formatDate(report.createdAt) : '—'}
          </p>
          {report.details ? <p className="mt-2 text-xs text-haze-600">{report.details}</p> : null}
        </div>

        <Select label="Outcome" required value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="RESOLVED">Resolved — action taken</option>
          <option value="DISMISSED">Dismissed — no action needed</option>
          <option value="IN_REVIEW">Still in review</option>
        </Select>

        <TextArea
          label="Resolution"
          required
          hint="Stored with the report and written to the audit log."
          value={resolution}
          onChange={(e) => setResolution(e.target.value)}
          maxLength={2000}
          rows={3}
          placeholder="What was decided, and why?"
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

function FlagsSection() {
  const state = useAsync<{ flags: FlagRow[] }>(
    (signal) => api.get<{ flags: FlagRow[] }>('/api/v1/admin/flags', { signal }),
    [],
  );
  const [open, setOpen] = useState<FlagRow | null>(null);
  const flags = state.data?.flags ?? [];

  return (
    <div className="stack">
      <div className="rounded-xl border border-haze-200 bg-haze-50 p-4 text-sm text-haze-600">
        Flags are automated signals for a human to review. They are not findings, and nothing here
        is a verdict about the person or report involved.
      </div>

      {state.error ? (
        <ErrorState message={state.error} onRetry={state.reload} title="Could not load flags" />
      ) : null}
      {state.loading && !state.data ? <CardSkeleton rows={5} /> : null}

      {state.data ? (
        flags.length === 0 ? (
          <EmptyState
            title="No flags"
            description="Nothing has been flagged for review. New signals appear here as they are raised."
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="admin-table min-w-[760px]">
                <caption className="sr-only">Flags awaiting review</caption>
                <thead>
                  <tr>
                    <th scope="col">Raised</th>
                    <th scope="col">Detector</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Target</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Review</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {flags.map((f) => (
                    <tr key={f.id}>
                      <td className="whitespace-nowrap text-haze-600">
                        {f.createdAt ? timeAgo(f.createdAt) : '—'}
                      </td>
                      <td>{dash(f.detector)}</td>
                      <td className="max-w-[260px]">{dash(f.reason)}</td>
                      <td className="max-w-[200px] truncate">
                        {dash(f.targetType)}
                        <span className="block text-[11px] text-haze-400">{dash(f.targetId)}</span>
                      </td>
                      <td>
                        <StatusPill value={f.status} />
                      </td>
                      <td>
                        <Button size="sm" onClick={() => setOpen(f)}>
                          Review
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {open ? (
        <FlagModal
          flag={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            state.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function AbuseSection() {
  const state = useAsync<{ reports: AbuseRow[] }>(
    (signal) => api.get<{ reports: AbuseRow[] }>('/api/v1/admin/abuse', { signal }),
    [],
  );
  const [open, setOpen] = useState<AbuseRow | null>(null);
  const reports = state.data?.reports ?? [];

  return (
    <div className="stack">
      <div className="rounded-xl border border-haze-200 bg-haze-50 p-4 text-sm text-haze-600">
        Abuse reports are filed by members of the community. They are signals for human review —
        the outcome is recorded with a written resolution.
      </div>

      {state.error ? (
        <ErrorState message={state.error} onRetry={state.reload} title="Could not load abuse reports" />
      ) : null}
      {state.loading && !state.data ? <CardSkeleton rows={5} /> : null}

      {state.data ? (
        reports.length === 0 ? (
          <EmptyState
            title="No abuse reports"
            description="Nothing has been reported. Reports filed by members appear here."
          />
        ) : (
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="admin-table min-w-[760px]">
                <caption className="sr-only">Abuse reports</caption>
                <thead>
                  <tr>
                    <th scope="col">Filed</th>
                    <th scope="col">Reason</th>
                    <th scope="col">Details</th>
                    <th scope="col">Target</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Resolve</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap text-haze-600">
                        {r.createdAt ? formatDate(r.createdAt) : '—'}
                      </td>
                      <td>{dash(r.reason)}</td>
                      <td className="max-w-[240px]">
                        {r.details ? (
                          <span className="line-clamp-2 text-haze-600">{r.details}</span>
                        ) : (
                          <span className="text-haze-400">—</span>
                        )}
                      </td>
                      <td className="max-w-[200px] truncate">
                        {dash(r.targetType)}
                        <span className="block text-[11px] text-haze-400">{dash(r.targetId)}</span>
                      </td>
                      <td>
                        <StatusPill value={r.status} />
                      </td>
                      <td>
                        <Button size="sm" onClick={() => setOpen(r)}>
                          Resolve
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : null}

      {open ? (
        <AbuseModal
          report={open}
          onClose={() => setOpen(null)}
          onDone={() => {
            setOpen(null);
            state.reload();
          }}
        />
      ) : null}
    </div>
  );
}

function DisputesSection() {
  const state = useAsync<{ disputes: DisputeRow[] }>(
    (signal) => api.get<{ disputes: DisputeRow[] }>('/api/v1/admin/disputes', { signal }),
    [],
  );
  const disputes = state.data?.disputes ?? [];

  return (
    <div className="stack">
      <div className="rounded-xl border border-haze-200 bg-haze-50 p-4 text-sm text-haze-600">
        A dispute means one party has challenged a claim decision. Both sides are listed so the
        reviewer can read each account before deciding.
      </div>

      {state.error ? (
        <ErrorState message={state.error} onRetry={state.reload} title="Could not load disputes" />
      ) : null}
      {state.loading && !state.data ? <CardSkeleton rows={4} /> : null}

      {state.data ? (
        disputes.length === 0 ? (
          <EmptyState
            title="No open disputes"
            description="Disputed claims appear here with both parties and a link to the claim."
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {disputes.map((d, i) => (
              <li key={d.id ?? d.claimPublicId ?? String(i)} className="card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-display font-semibold text-ink-900">
                    {d.reportTitle || 'Disputed claim'}
                  </p>
                  <StatusPill value={d.status} />
                </div>

                <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-haze-500">Claimant</dt>
                    <dd className="mt-0.5 text-ink-900">{dash(d.claimant?.displayName)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs uppercase tracking-wide text-haze-500">Report owner</dt>
                    <dd className="mt-0.5 text-ink-900">{dash(d.holder?.displayName)}</dd>
                  </div>
                </dl>

                {d.reason ? (
                  <p className="mt-3 rounded-xl bg-haze-50 p-3 text-sm text-haze-600">{d.reason}</p>
                ) : null}

                <div className="mt-4 flex items-center justify-between gap-3">
                  <span className="text-xs text-haze-400">
                    {d.createdAt ? formatDate(d.createdAt) : '—'}
                  </span>
                  {d.claimPublicId ? (
                    <Link to={`/claims/${d.claimPublicId}`} className="btn btn-ghost btn-sm">
                      Open claim
                    </Link>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

type View = 'flags' | 'abuse' | 'disputes';

const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'flags', label: 'Flags' },
  { id: 'abuse', label: 'Abuse reports' },
  { id: 'disputes', label: 'Disputes' },
];

export default function AdminModeration() {
  useTitle('Admin · Moderation');
  const [view, setView] = useState<View>('flags');

  return (
    <AdminLayout>
      <div className="stack">
        <header>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Moderation</h1>
          <p className="mt-1 text-sm text-haze-500">
            Signals and reports for human review — every decision is recorded with a reason.
          </p>
        </header>

        <div role="group" aria-label="Moderation views" className="flex flex-wrap gap-2 print:hidden">
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              aria-pressed={view === v.id}
              onClick={() => setView(v.id)}
              className={
                view === v.id
                  ? 'btn btn-primary btn-sm'
                  : 'btn btn-ghost btn-sm'
              }
            >
              {v.label}
            </button>
          ))}
        </div>

        <section aria-label={VIEWS.find((v) => v.id === view)?.label ?? 'Moderation'}>
          {view === 'flags' ? <FlagsSection /> : null}
          {view === 'abuse' ? <AbuseSection /> : null}
          {view === 'disputes' ? <DisputesSection /> : null}
        </section>
      </div>
    </AdminLayout>
  );
}
