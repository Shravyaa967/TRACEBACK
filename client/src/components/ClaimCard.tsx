import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { ClaimView } from '@/lib/types';
import { ClaimBadge, ProgressBar, formatDate, formatDateTime } from '@/components/ui';

export interface ClaimCardProps {
  claim: ClaimView;
  /** Applied to the root <article> for list layout control. */
  className?: string;
  /** Page-supplied action buttons rendered in the card footer. */
  actions?: ReactNode;
  /** Show the claimant's display name (used in the holder's scope list). */
  showClaimant?: boolean;
}

const OPEN_STATUSES = new Set(['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'VERIFICATION_PENDING', 'ESCALATED', 'DISPUTED']);

/**
 * Presentational claim row: report link, status badge, verification progress,
 * risk indicators (party-only, review-ordering copy) and timestamps.
 */
export function ClaimCard({ claim, className = '', actions, showClaimant = false }: ClaimCardProps) {
  const challenge = claim.challenge ?? null;
  const questionTotal = challenge?.requiredTotal ?? 0;
  const questionPassed = challenge?.requiredPassed ?? 0;
  const party = claim.isClaimant ? 'You are the claimant' : claim.isHolder ? 'You are the item holder' : null;
  const showRisk = claim.isHolder || claim.isClaimant;

  return (
    <article className={`card p-4 sm:p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={`/reports/${claim.reportPublicId}`}
            className="block font-display text-base font-semibold text-ink-900 hover:text-signal-600"
          >
            <span className="line-clamp-1">{claim.reportTitle}</span>
          </Link>
          <p className="mt-1 text-xs text-haze-500">
            {claim.reportType === 'lost' ? 'Lost item' : 'Found item'} · filed {formatDate(claim.createdAt)}
            {showClaimant ? ` · by ${claim.claimant.displayName}` : ''}
          </p>
        </div>
        <ClaimBadge status={claim.status} />
      </div>

      {party ? <p className="mt-2 text-xs font-medium text-signal-700">{party}</p> : null}

      <div className="mt-3 space-y-2.5">
        {questionTotal > 0 ? (
          <div>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-ink-800">Ownership questions</span>
              <span className="text-haze-500">
                {questionPassed}/{questionTotal} passed
              </span>
            </div>
            <div className="mt-1">
              <ProgressBar value={(questionPassed / questionTotal) * 100} tone="good" />
            </div>
          </div>
        ) : claim.verificationScore > 0 ? (
          <div>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-ink-800">Verification score</span>
              <span className="text-haze-500">{claim.verificationScore}/100</span>
            </div>
            <div className="mt-1">
              <ProgressBar value={claim.verificationScore} />
            </div>
          </div>
        ) : null}

        {showRisk ? (
          <div className="rounded-xl border border-haze-200 bg-haze-50 px-3 py-2">
            <p className="text-xs font-semibold text-ink-800">
              Risk indicators: {claim.riskScore}/100
            </p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-haze-500">
              Risk indicators (review ordering only — never an automatic rejection).
            </p>
          </div>
        ) : null}

        {claim.decisionReason ? (
          <p className="text-xs text-haze-600">
            <span className="font-medium text-ink-800">Decision note:</span> {claim.decisionReason}
          </p>
        ) : null}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-haze-500">
        <span>Filed {formatDateTime(claim.createdAt)}</span>
        {claim.decidedAt ? <span>Decided {formatDateTime(claim.decidedAt)}</span> : null}
        <span className={OPEN_STATUSES.has(claim.status) ? 'font-semibold text-signal-700' : undefined}>
          {OPEN_STATUSES.has(claim.status) ? 'Needs review' : 'No action needed'}
        </span>
      </div>

      {actions ? <div className="mt-3.5 flex flex-wrap gap-2 border-t border-haze-200 pt-3.5">{actions}</div> : null}
    </article>
  );
}
