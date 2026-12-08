import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import type {
  ClaimEvidence,
  ClaimStatus,
  ClaimView,
  HandoverView,
  Pagination,
  ReportOwner,
  VerificationChallengeView,
} from '@/lib/types';
import {
  Button,
  CardSkeleton,
  ClaimBadge,
  EmptyState,
  ErrorState,
  LoadingBlock,
  Modal,
  PaginationBar,
  TextArea,
  timeAgo,
} from '@/components/ui';
import { AdminLayout, dash } from './AdminLayout';

/** Row shape returned by `GET /admin/reports`-style admin listings. */
interface AdminClaimRow {
  publicId: string;
  reportPublicId?: string;
  reportTitle?: string;
  status?: ClaimStatus;
  verificationScore?: number;
  riskScore?: number;
  createdAt?: string;
  claimant?: ReportOwner;
  /** Report owner (the party holding the item), when the payload includes it. */
  holder?: ReportOwner;
}

interface ClaimDetail {
  claim?: ClaimView;
  evidence?: ClaimEvidence[];
  challenge?: VerificationChallengeView | null;
  handover?: HandoverView | null;
}

function ClaimDetailModal({
  publicId,
  holder,
  onClose,
  onDecided,
}: {
  publicId: string;
  holder?: ReportOwner;
  onClose: () => void;
  onDecided: () => void;
}) {
  const toast = useToast();
  const state = useAsync<ClaimDetail>(
    (signal) => api.get<ClaimDetail>(`/api/v1/claims/${publicId}`, { signal }),
    [publicId],
  );
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  const detail = state.data;
  const claim = detail?.claim;
  const evidence = detail?.evidence;
  const challenge = detail?.challenge;
  const handover = detail?.handover;
  const blocked = reason.trim().length === 0;

  async function overrideApprove() {
    if (blocked) return;
    setPending(true);
    setError('');
    try {
      await api.post(`/api/v1/admin/claims/${publicId}/decision`, {
        decision: 'APPROVED',
        reason: reason.trim(),
        adminOverride: true,
      });
      toast.success('Claim approved with an administrator override.');
      onDecided();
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
      title="Claim detail"
      footer={
        <>
          <Button onClick={onClose} disabled={pending}>
            Close
          </Button>
          <Button
            variant="primary"
            onClick={() => void overrideApprove()}
            loading={pending}
            disabled={blocked || !claim}
          >
            Override approve
          </Button>
        </>
      }
    >
      <div className="stack">
        {state.loading ? <LoadingBlock label="Loading claim…" /> : null}

        {state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} title="Could not load this claim" />
        ) : null}

        {claim ? (
          <>
            <div className="rounded-xl border border-haze-200 bg-haze-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-display font-semibold text-ink-900">{claim.reportTitle}</p>
                <ClaimBadge status={claim.status} />
              </div>
              <p className="mt-1 text-xs text-haze-500">
                {claim.publicId} · filed {timeAgo(claim.createdAt) || '—'}
              </p>
              {claim.reportPublicId ? (
                <Link
                  to={`/reports/${claim.reportPublicId}`}
                  className="mt-2 inline-block text-xs font-medium text-signal-600 hover:text-signal-700"
                >
                  Open the report
                </Link>
              ) : null}
            </div>

            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-xs uppercase tracking-wide text-haze-500">Claimant</dt>
                <dd className="mt-0.5 text-ink-900">{dash(claim.claimant?.displayName)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-haze-500">Report owner</dt>
                <dd className="mt-0.5 text-ink-900">{dash(holder?.displayName)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-haze-500">Verification score</dt>
                <dd className="mt-0.5 tabular-nums text-ink-900">{dash(claim.verificationScore)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-haze-500">Risk score</dt>
                <dd className="mt-0.5 tabular-nums text-ink-900">{dash(claim.riskScore)}</dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-haze-500">Challenge</dt>
                <dd className="mt-0.5 text-ink-900">
                  {challenge
                    ? `${dash(challenge.status)} · ${dash(challenge.attemptsLeft)} attempts left`
                    : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs uppercase tracking-wide text-haze-500">Handover</dt>
                <dd className="mt-0.5 text-ink-900">
                  {handover ? dash(handover.status) : '—'}
                </dd>
              </div>
            </dl>

            {claim.riskReasons && claim.riskReasons.length > 0 ? (
              <div className="rounded-xl border border-haze-200 p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">
                  Risk indicators
                </p>
                <ul className="mt-2 space-y-1.5">
                  {claim.riskReasons.map((r) => (
                    <li key={`${r.factor}-${r.points}`} className="text-sm text-haze-600">
                      <span className="font-medium text-ink-800">{r.factor}</span>{' '}
                      <span className="tabular-nums text-haze-500">+{r.points}</span>
                      {r.detail ? <span className="block text-xs text-haze-500">{r.detail}</span> : null}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <div className="rounded-xl border border-haze-200 p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Evidence</p>
              {evidence && evidence.length > 0 ? (
                <ul className="mt-2 space-y-2">
                  {evidence.map((e) => (
                    <li key={e.id} className="text-sm text-haze-600">
                      <span className="badge badge-neutral mr-2">{e.kind}</span>
                      {e.body ? e.body : <span className="text-haze-400">Image attachment</span>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-haze-500">—</p>
              )}
            </div>

            {claim.decisionReason ? (
              <p className="rounded-xl bg-haze-50 p-3 text-sm text-haze-600">
                <span className="font-medium text-ink-800">Previous decision reason:</span>{' '}
                {claim.decisionReason}
              </p>
            ) : null}

            <div className="rounded-xl border border-signal-100 bg-signal-50 p-3">
              <p className="text-sm font-semibold text-signal-700">Administrator override</p>
              <p className="mt-1 text-xs leading-relaxed text-signal-700/80">
                An override bypasses the owner decision and the verification challenge. It always
                requires a written reason, which is stored with the claim and in the audit log.
              </p>
            </div>

            <TextArea
              label="Override reason"
              required
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Why is this claim being approved by an administrator?"
              error={error || undefined}
            />
          </>
        ) : null}

        {!state.loading && !state.error && !claim ? (
          <p className="text-sm text-haze-500">This claim could not be loaded. —</p>
        ) : null}
      </div>
    </Modal>
  );
}

export default function AdminClaims() {
  useTitle('Admin · Claims');
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page') ?? '1') || 1);
  const [openRow, setOpenRow] = useState<AdminClaimRow | null>(null);

  const state = useAsync<{ claims: AdminClaimRow[]; pagination: Pagination }>(
    (signal) =>
      api.get<{ claims: AdminClaimRow[]; pagination: Pagination }>('/api/v1/admin/claims', {
        query: { page },
        signal,
      }),
    [page],
  );

  function goToPage(next: number) {
    const p = new URLSearchParams(params);
    if (next > 1) p.set('page', String(next));
    else p.delete('page');
    setParams(p, { replace: true });
  }

  const claims = state.data?.claims ?? [];
  const pagination = state.data?.pagination;

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">Claims</h1>
            <p className="mt-1 text-sm text-haze-500">
              Open a claim to inspect its evidence, then approve with a reason if the owner cannot.
            </p>
          </div>
          <Button size="sm" onClick={state.reload} loading={state.loading && !state.error}>
            Refresh
          </Button>
        </header>

        {state.error ? (
          <ErrorState message={state.error} onRetry={state.reload} title="Could not load claims" />
        ) : null}

        {state.loading && !state.data ? <CardSkeleton rows={6} /> : null}

        {state.data ? (
          claims.length === 0 ? (
            <EmptyState
              title="No claims"
              description="Claims appear here as soon as someone files one against a report."
            />
          ) : (
            <div className="card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="admin-table min-w-[880px]">
                  <caption className="sr-only">Claims awaiting review</caption>
                  <thead>
                    <tr>
                      <th scope="col">Report</th>
                      <th scope="col">Claimant</th>
                      <th scope="col">Holder</th>
                      <th scope="col">Status</th>
                      <th scope="col">Verification</th>
                      <th scope="col">Risk</th>
                      <th scope="col">Age</th>
                      <th scope="col">
                        <span className="sr-only">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {claims.map((c) => (
                      <tr
                        key={c.publicId}
                        className="is-clickable"
                        onClick={() => setOpenRow(c)}
                      >
                        <td className="max-w-[240px]">
                          {c.reportPublicId ? (
                            <Link
                              to={`/reports/${c.reportPublicId}`}
                              className="font-medium text-ink-900 hover:text-signal-600"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {dash(c.reportTitle)}
                            </Link>
                          ) : (
                            <span className="font-medium text-ink-900">{dash(c.reportTitle)}</span>
                          )}
                          <p className="mt-0.5 text-[11px] text-haze-400">{c.publicId}</p>
                        </td>
                        <td>{dash(c.claimant?.displayName)}</td>
                        <td>{dash(c.holder?.displayName)}</td>
                        <td>{c.status ? <ClaimBadge status={c.status} /> : '—'}</td>
                        <td className="tabular-nums">{dash(c.verificationScore)}</td>
                        <td className="tabular-nums">{dash(c.riskScore)}</td>
                        <td className="whitespace-nowrap text-haze-600">
                          {c.createdAt ? timeAgo(c.createdAt) : '—'}
                        </td>
                        <td>
                          <Button
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenRow(c);
                            }}
                          >
                            Open
                          </Button>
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
                    onChange={goToPage}
                  />
                </div>
              ) : null}
            </div>
          )
        ) : null}

        <p className="text-xs text-haze-400">
          Decisions made here are written to the audit log together with your reason.
        </p>
      </div>

      {openRow ? (
        <ClaimDetailModal
          publicId={openRow.publicId}
          holder={openRow.holder}
          onClose={() => setOpenRow(null)}
          onDecided={() => {
            setOpenRow(null);
            state.reload();
          }}
        />
      ) : null}
    </AdminLayout>
  );
}
