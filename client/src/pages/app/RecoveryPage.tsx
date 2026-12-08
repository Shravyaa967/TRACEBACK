import { Link } from 'react-router-dom';
import { api } from '@/lib/api';
import type { ClaimView, HandoverView } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import {
  Button,
  CardSkeleton,
  ClaimBadge,
  EmptyState,
  ErrorState,
  formatDateTime,
} from '@/components/ui';

interface ClaimsResponse {
  claims: ClaimView[];
}

interface CustodyEvent {
  key: string;
  title: string;
  detail: string;
  at: string;
  state: 'done' | 'current';
}

/**
 * Build the chain-of-custody timeline from a claim + its handover.
 * The admin custody ledger is admin-only, so the user-facing timeline is
 * derived purely from timestamps the claim API already returns.
 */
function buildTimeline(claim: ClaimView, handover: HandoverView | null): CustodyEvent[] {
  const events: CustodyEvent[] = [];
  const claimantWord = claim.isClaimant ? 'You' : 'The claimant';
  const holderWord = claim.isHolder ? 'you' : 'the item holder';

  events.push({
    key: 'submitted',
    title: 'Claim submitted',
    detail: `${claimantWord} filed a claim on “${claim.reportTitle}”.`,
    at: claim.createdAt,
    state: 'done',
  });

  if (claim.decidedAt) {
    events.push({
      key: 'decided',
      title: claim.status === 'REJECTED' ? 'Claim declined' : 'Claim approved',
      detail:
        claim.status === 'REJECTED'
          ? `${holderWord === 'you' ? 'You' : 'The item holder'} declined the claim.${
              claim.decisionReason ? ` Reason: ${claim.decisionReason}` : ''
            }`
          : `${holderWord === 'you' ? 'You' : 'The item holder'} approved the claim after reviewing the evidence.${
              claim.decisionReason ? ` Reason: ${claim.decisionReason}` : ''
            }`,
      at: claim.decidedAt,
      state: 'done',
    });
  }

  if (handover) {
    events.push({
      key: 'handover-created',
      title: 'Handover started',
      detail: 'A one-time code was generated for the physical exchange.',
      at: handover.createdAt,
      state: 'done',
    });

    if (handover.claimantConfirmedAt) {
      events.push({
        key: 'claimant-confirmed',
        title: claim.isClaimant ? 'You confirmed the handover' : 'Claimant confirmed the handover',
        detail: 'The code was entered on this side.',
        at: handover.claimantConfirmedAt,
        state: 'done',
      });
    }
    if (handover.holderConfirmedAt) {
      events.push({
        key: 'holder-confirmed',
        title: claim.isHolder ? 'You confirmed the handover' : 'Item holder confirmed the handover',
        detail: 'The code was entered on the other side.',
        at: handover.holderConfirmedAt,
        state: 'done',
      });
    }
    if (handover.completedAt) {
      events.push({
        key: 'completed',
        title: 'Item recovered',
        detail: 'Both sides confirmed — the report is now RECOVERED and the chain of custody is closed.',
        at: handover.completedAt,
        state: 'done',
      });
    } else {
      events.push({
        key: 'pending-completion',
        title: 'Awaiting the final confirmation',
        detail: 'The chain closes when both parties enter the code.',
        at: handover.expiresAt,
        state: 'current',
      });
    }
  }

  return events;
}

export default function RecoveryPage() {
  useTitle('Recoveries');

  const query = useAsync<ClaimsResponse>(
    (signal) => api.get<ClaimsResponse>('/api/v1/claims', { query: { scope: 'mine' }, signal }),
    [],
  );

  const claims = (query.data?.claims ?? []).filter(
    (c) => c.status === 'APPROVED' || c.status === 'CLOSED',
  );

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Recoveries &amp; chain of custody
        </h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-haze-600">
          Every step below comes from timestamps the claims API returns — submitted, decided, handover created,
          both confirmations, recovered. Nothing here is estimated or back-filled.
        </p>
      </header>

      {query.loading && !query.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={5} />
          <CardSkeleton rows={5} />
        </div>
      ) : query.error ? (
        <ErrorState message={query.error} onRetry={query.reload} title="Recoveries could not load" />
      ) : claims.length === 0 ? (
        <EmptyState
          title="No recoveries yet"
          description="Once a claim you filed is approved and both sides confirm the handover, the full chain of custody appears here — from the moment the claim was submitted to the moment the item changed hands."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="primary" to="/matches">
                Check matches
              </Button>
              <Button size="sm" to="/claims">
                Open claims
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-5">
          {claims.map((claim) => {
            const handover = claim.handover ?? null;
            const events = buildTimeline(claim, handover);
            const isComplete = claim.status === 'CLOSED' || handover?.status === 'COMPLETED';

            return (
              <article key={claim.publicId} className="card p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <Link
                      to={`/claims/${claim.publicId}`}
                      className="block font-display text-base font-semibold text-ink-900 hover:text-signal-600"
                    >
                      <span className="line-clamp-1">{claim.reportTitle}</span>
                    </Link>
                    <p className="mt-0.5 text-xs text-haze-500">
                      Claim filed {formatDateTime(claim.createdAt)} ·{' '}
                      <Link to={`/reports/${claim.reportPublicId}`} className="text-signal-600 hover:underline">
                        view report
                      </Link>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <ClaimBadge status={claim.status} />
                    <span className={isComplete ? 'badge badge-good' : 'badge badge-signal'}>
                      {isComplete ? 'Recovered' : 'In progress'}
                    </span>
                  </div>
                </div>

                <ol className="mt-4 space-y-0">
                  {events.map((event, i) => (
                    <li key={event.key} className="relative flex gap-3 pb-5 last:pb-0">
                      {i < events.length - 1 ? (
                        <span
                          className={`absolute left-[7px] top-4 h-full w-0.5 ${event.state === 'done' ? 'bg-recover-400' : 'bg-haze-200'}`}
                          aria-hidden="true"
                        />
                      ) : null}
                      <span
                        className={`relative mt-1 h-4 w-4 shrink-0 rounded-full border-2 ${
                          event.state === 'done'
                            ? 'border-recover-500 bg-recover-500'
                            : 'border-haze-300 bg-white'
                        }`}
                        aria-hidden="true"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <p className="text-sm font-semibold text-ink-900">{event.title}</p>
                          <p className="text-[11px] text-haze-500">
                            {event.state === 'current' ? 'expected by ' : ''}
                            {formatDateTime(event.at)}
                          </p>
                        </div>
                        <p className="mt-0.5 text-xs leading-relaxed text-haze-600">{event.detail}</p>
                      </div>
                    </li>
                  ))}
                </ol>

                <div className="mt-4 flex flex-wrap gap-2 border-t border-haze-200 pt-3.5">
                  <Button size="sm" to={`/claims/${claim.publicId}`}>
                    Open claim
                  </Button>
                  {claim.status === 'APPROVED' && !handover ? (
                    <Button size="sm" variant="primary" to={`/claims/${claim.publicId}`}>
                      Start handover
                    </Button>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="text-center text-xs text-haze-500">
        The administrator custody ledger (condition notes, holder records) is a separate, admin-only view — it is
        not part of this timeline.
      </p>
    </div>
  );
}
