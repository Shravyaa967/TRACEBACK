import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  Select,
  TextArea,
  TextInput,
  formatDateTime,
} from '@/components/ui';
import { AdminLayout, dash } from './AdminLayout';

interface CustodyRecord {
  id: string;
  reportPublicId?: string;
  reportTitle?: string;
  holderLabel?: string;
  state?: string;
  conditionNote?: string | null;
  receivedAt?: string;
  releasedAt?: string | null;
  createdAt?: string;
}

const STATES = ['RECEIVED', 'TRANSFERRED', 'STORED', 'RELEASED'] as const;

function stateBadge(state: string | undefined): string {
  if (!state) return 'badge-neutral';
  if (state === 'RECEIVED') return 'badge-signal';
  if (state === 'STORED') return 'badge-good';
  if (state === 'RELEASED') return 'badge-neutral';
  return 'badge-alert';
}

function CreateCustodyForm({ onCreated }: { onCreated: () => void }) {
  const toast = useToast();
  const [reportPublicId, setReportPublicId] = useState('');
  const [holderLabel, setHolderLabel] = useState('');
  const [state, setState] = useState<string>('RECEIVED');
  const [conditionNote, setConditionNote] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const blocked = reportPublicId.trim().length === 0 || holderLabel.trim().length === 0;

  async function submit() {
    if (blocked) return;
    setPending(true);
    setError('');
    try {
      await api.post('/api/v1/admin/custody', {
        reportPublicId: reportPublicId.trim(),
        holderLabel: holderLabel.trim(),
        state,
        conditionNote: conditionNote.trim() || undefined,
      });
      toast.success('Custody record created.');
      setReportPublicId('');
      setHolderLabel('');
      setConditionNote('');
      setState('RECEIVED');
      onCreated();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="card p-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h2 className="panel-title">New custody record</h2>
      <p className="mt-1 text-sm text-haze-500">
        Records who is holding an item right now, in what state and condition.
      </p>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <TextInput
          label="Report public ID"
          required
          hint="For example rep_Ab12Cd34Ef56 — open the report and copy it from the address bar."
          value={reportPublicId}
          onChange={(e) => setReportPublicId(e.target.value)}
          placeholder="rep_…"
          maxLength={64}
        />
        <TextInput
          label="Holder"
          required
          hint="Who is holding the item — a desk, an office, a person."
          value={holderLabel}
          onChange={(e) => setHolderLabel(e.target.value)}
          placeholder="Security desk, North gate"
          maxLength={120}
        />
        <Select
          label="State"
          required
          value={state}
          onChange={(e) => setState(e.target.value)}
        >
          {STATES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </Select>
        <TextArea
          label="Condition note"
          hint="Optional — visible to administrators with this record."
          value={conditionNote}
          onChange={(e) => setConditionNote(e.target.value)}
          maxLength={500}
          rows={3}
        />
      </div>

      {error ? (
        <p className="error-text mt-3" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex justify-end">
        <Button type="submit" variant="primary" loading={pending} disabled={blocked}>
          Create record
        </Button>
      </div>
    </form>
  );
}

export default function AdminCustody() {
  useTitle('Admin · Custody');
  const state = useAsync<{ records: CustodyRecord[] }>(
    (signal) => api.get<{ records: CustodyRecord[] }>('/api/v1/admin/custody', { signal }),
    [],
  );

  const records = state.data?.records ?? [];

  const byReport = new Map<string, CustodyRecord[]>();
  for (const record of records) {
    const key = record.reportPublicId ?? record.id;
    const bucket = byReport.get(key);
    if (bucket) bucket.push(record);
    else byReport.set(key, [record]);
  }
  const groups = [...byReport.entries()].sort((a, b) => {
    const aLast = a[1][a[1].length - 1]?.createdAt ?? '';
    const bLast = b[1][b[1].length - 1]?.createdAt ?? '';
    return bLast.localeCompare(aLast);
  });

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">
              Chain of custody
            </h1>
            <p className="mt-1 text-sm text-haze-500">
              Who is holding each item, when it arrived and when it was released.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        <CreateCustodyForm onCreated={state.reload} />

        {state.error ? (
          <ErrorState
            message={state.error}
            onRetry={state.reload}
            title="Could not load custody records"
          />
        ) : null}

        {state.loading && !state.data ? <CardSkeleton rows={5} /> : null}

        {state.data ? (
          records.length === 0 ? (
            <EmptyState
              title="No custody records"
              description="Create a record above to start tracking who is holding an item."
            />
          ) : (
            <div className="stack">
              {groups.map(([key, group]) => {
                const sorted = [...group].sort((a, b) =>
                  (a.receivedAt ?? a.createdAt ?? '').localeCompare(
                    b.receivedAt ?? b.createdAt ?? '',
                  ),
                );
                const first = sorted[0];
                return (
                  <section key={key} className="card p-5" aria-label={`Custody for ${key}`}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="panel-title truncate">
                          {first?.reportTitle || dash(first?.reportPublicId)}
                        </h2>
                        {first?.reportPublicId ? (
                          <Link
                            to={`/reports/${first.reportPublicId}`}
                            className="text-xs font-medium text-signal-600 hover:text-signal-700"
                          >
                            Open the report
                          </Link>
                        ) : null}
                      </div>
                      <span className="badge badge-neutral">
                        {sorted.length} {sorted.length === 1 ? 'record' : 'records'}
                      </span>
                    </div>

                    <ol className="timeline mt-5">
                      {sorted.map((r) => (
                        <li key={r.id} className="timeline-item">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={stateBadge(r.state)}>{dash(r.state)}</span>
                            <span className="text-sm font-medium text-ink-900">
                              {dash(r.holderLabel)}
                            </span>
                          </div>
                          <p className="mt-1 text-xs text-haze-500">
                            Received {formatDateTime(r.receivedAt ?? r.createdAt)}
                            {r.releasedAt ? (
                              <>
                                {' '}
                                · Released {formatDateTime(r.releasedAt)}
                              </>
                            ) : null}
                          </p>
                          {r.conditionNote ? (
                            <p className="mt-1 text-sm leading-relaxed text-haze-600">
                              {r.conditionNote}
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </section>
                );
              })}
            </div>
          )
        ) : null}

        {state.data && records.length > 0 ? (
          <p className="text-xs text-haze-400">
            Records are grouped by report. A release time is shown only when the server has one.
          </p>
        ) : null}
      </div>
    </AdminLayout>
  );
}
