import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import type { ClaimStatus, ClaimView, Pagination } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  CardSkeleton,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  PaginationBar,
} from '@/components/ui';
import { ClaimCard } from '@/components/ClaimCard';

type Scope = 'mine' | 'on_reports';

interface ClaimsResponse {
  claims: ClaimView[];
  pagination?: Pagination;
}

const SCOPE_TABS: Array<{ key: Scope; label: string; description: string }> = [
  {
    key: 'mine',
    label: 'Claims I filed',
    description: 'Claims you opened on items someone else found.',
  },
  {
    key: 'on_reports',
    label: 'Claims on my reports',
    description: 'People claiming the items you reported as found.',
  },
];

const WITHDRAWABLE: ClaimStatus[] = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW'];
const DISPUTABLE: ClaimStatus[] = ['UNDER_REVIEW', 'VERIFICATION_PENDING', 'APPROVED', 'REJECTED'];

/** Server-provided transition list, with a conservative fallback for older rows. */
function allowedTransitions(claim: ClaimView): ClaimStatus[] | null {
  return claim.allowedNext ?? claim.allowedTransitions ?? null;
}

export default function ClaimsPage() {
  useTitle('Claims');
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const scope: Scope = params.get('scope') === 'on_reports' ? 'on_reports' : 'mine';

  const [page, setPage] = useState(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [withdrawTarget, setWithdrawTarget] = useState<ClaimView | null>(null);
  const [withdrawPending, setWithdrawPending] = useState(false);

  const query = useAsync<ClaimsResponse>(
    (signal) =>
      api.get<ClaimsResponse>('/api/v1/claims', { query: { scope, page }, signal }),
    [scope, page],
  );

  const claims = query.data?.claims ?? [];
  const pagination = query.data?.pagination;
  const activeTab = SCOPE_TABS.find((t) => t.key === scope) ?? {
    key: scope,
    label: 'Claims',
    description: 'Every claim connected to your account.',
  };

  function selectScope(next: Scope) {
    setParams({ scope: next });
    setPage(1);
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

  const submitClaim = (claim: ClaimView) =>
    runAction(
      `submit:${claim.publicId}`,
      () => api.post(`/api/v1/claims/${claim.publicId}/submit`, {}).then(() => undefined),
      'Claim submitted — the item holder has been notified.',
    );

  const disputeClaim = (claim: ClaimView) =>
    runAction(
      `dispute:${claim.publicId}`,
      () => api.post(`/api/v1/claims/${claim.publicId}/dispute`, {}).then(() => undefined),
      'Dispute opened — a moderator will review it.',
    );

  async function confirmWithdraw() {
    if (!withdrawTarget) return;
    setWithdrawPending(true);
    try {
      await api.post(`/api/v1/claims/${withdrawTarget.publicId}/withdraw`, {});
      toast.success('Claim withdrawn.');
      setWithdrawTarget(null);
      query.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setWithdrawPending(false);
    }
  }

  function actionsFor(claim: ClaimView) {
    const allowed = allowedTransitions(claim);
    const permits = (to: ClaimStatus) => (allowed ? allowed.includes(to) : null);
    const canSubmit =
      claim.isClaimant && claim.status === 'DRAFT' && (permits('SUBMITTED') ?? true);
    const canWithdraw =
      claim.isClaimant &&
      (permits('WITHDRAWN') ?? WITHDRAWABLE.includes(claim.status));
    const canDispute =
      claim.isClaimant &&
      (permits('DISPUTED') ?? DISPUTABLE.includes(claim.status));

    const isBusy = (action: string) => busyKey === `${action}:${claim.publicId}`;

    return (
      <>
        <Button size="sm" variant="primary" to={`/claims/${claim.publicId}`}>
          Open claim
        </Button>
        {canSubmit ? (
          <Button
            size="sm"
            loading={isBusy('submit')}
            disabled={busyKey !== null && !isBusy('submit')}
            onClick={() => submitClaim(claim)}
          >
            Submit claim
          </Button>
        ) : null}
        {canWithdraw ? (
          <Button
            size="sm"
            loading={isBusy('withdraw')}
            disabled={busyKey !== null && !isBusy('withdraw')}
            onClick={() => setWithdrawTarget(claim)}
          >
            Withdraw
          </Button>
        ) : null}
        {canDispute ? (
          <Button
            size="sm"
            variant="danger"
            loading={isBusy('dispute')}
            disabled={busyKey !== null && !isBusy('dispute')}
            onClick={() => disputeClaim(claim)}
          >
            Dispute
          </Button>
        ) : null}
      </>
    );
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Claims</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-haze-600">
          {activeTab.description} Nothing here is decided by a score — every claim ends with an explicit
          decision from the item holder or an administrator.
        </p>
      </header>

      <div className="flex flex-wrap gap-1 rounded-xl border border-haze-200 bg-white p-1 shadow-card" role="tablist" aria-label="Claim scope">
        {SCOPE_TABS.map((tab) => {
          const active = tab.key === scope;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectScope(tab.key)}
              className={`rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors ${
                active ? 'bg-ink-900 text-white' : 'text-haze-600 hover:bg-haze-100 hover:text-ink-900'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {query.loading && !query.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      ) : query.error ? (
        <ErrorState message={query.error} onRetry={query.reload} title="Claims could not load" />
      ) : claims.length === 0 ? (
        <EmptyState
          title={scope === 'mine' ? 'You have not filed any claims' : 'No one has claimed your items yet'}
          description={
            scope === 'mine'
              ? 'When a match looks right, open it and choose “Start a claim”. You will then answer the owner’s ownership questions privately.'
              : 'When somebody claims an item you found, it lands here with their evidence and the ownership challenge for you to review.'
          }
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="primary" to="/matches">
                Look at matches
              </Button>
              <Button size="sm" to="/browse">
                Browse reports
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-3">
          {claims.map((claim) => (
            <ClaimCard key={claim.publicId} claim={claim} showClaimant={scope === 'on_reports'} actions={actionsFor(claim)} />
          ))}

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
        open={withdrawTarget !== null}
        title="Withdraw this claim?"
        message="Withdrawing closes your claim. The item stays with the holder, and you can file a new claim later only if the report is still open."
        confirmLabel="Withdraw claim"
        tone="danger"
        loading={withdrawPending}
        onConfirm={() => void confirmWithdraw()}
        onCancel={() => setWithdrawTarget(null)}
      />
    </div>
  );
}
