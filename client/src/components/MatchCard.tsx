import { Link } from 'react-router-dom';
import type { MatchView, MatchSide } from '@/lib/types';
import { Button, ScoreRing, SmartImage, formatDate } from '@/components/ui';

export interface MatchCardProps {
  match: MatchView;
  /** Applied to the root <article> for list layout control. */
  className?: string;
  /** How many explanation signals are shown as mini-bars (default 3). */
  topSignals?: number;
  /**
   * When provided the viewer gets quick feedback actions.
   * Omit on read-only surfaces (e.g. embeds inside other pages).
   */
  onFeedback?: (match: MatchView, verdict: 'CONFIRMED' | 'MISMATCH') => void;
  /** Disables the feedback buttons while a request is in flight. */
  feedbackPending?: boolean;
}

const STATUS_BADGES: Record<MatchView['status'], { text: string; cls: string }> = {
  SUGGESTED: { text: 'Suggested', cls: 'badge-signal' },
  ACCEPTED: { text: 'Accepted', cls: 'badge-signal' },
  DISMISSED: { text: 'Dismissed', cls: 'badge-neutral' },
  CONFIRMED: { text: 'Confirmed', cls: 'badge-good' },
  MISMATCH: { text: 'Not a match', cls: 'badge-alert' },
};

function SideColumn({ side }: { side: MatchSide }) {
  return (
    <div className="rounded-xl border border-haze-200 bg-haze-50 p-3">
      <SmartImage src={side.primaryImage} alt={side.title} className="rounded-lg" />
      <p className="mt-2.5 text-[11px] font-semibold uppercase tracking-wide text-haze-500">
        {side.type === 'lost' ? 'Lost report' : 'Found report'}
      </p>
      <Link
        to={`/reports/${side.publicId}`}
        className="mt-0.5 block text-sm font-semibold text-ink-900 hover:text-signal-600"
      >
        <span className="line-clamp-2">{side.title}</span>
      </Link>
      <p className="mt-1 text-xs text-haze-500">
        {side.placeLabel} · {formatDate(side.occurredAt)}
      </p>
    </div>
  );
}

/**
 * Presentational match row: score ring, both sides of the pair, the top
 * explanation signals as mini-bars, and optional quick feedback actions.
 */
export function MatchCard({
  match,
  className = '',
  topSignals = 3,
  onFeedback,
  feedbackPending = false,
}: MatchCardProps) {
  const signals = [...match.explanation]
    .sort((a, b) => b.contribution - a.contribution)
    .slice(0, Math.max(0, topSignals));
  const badge = STATUS_BADGES[match.status] ?? STATUS_BADGES.SUGGESTED;

  return (
    <article className={`card p-4 sm:p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <ScoreRing score={match.score} size={56} />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">Match score</p>
            <p className="mt-0.5 text-sm text-haze-600">Suggested {formatDate(match.createdAt)}</p>
          </div>
        </div>
        <span className={badge.cls}>{badge.text}</span>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <SideColumn side={match.lost} />
        <SideColumn side={match.found} />
      </div>

      {signals.length > 0 ? (
        <div className="mt-4 space-y-2.5">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">Strongest signals</p>
          {signals.map((s) => (
            <div key={s.signal}>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="font-medium capitalize text-ink-800">{s.signal}</span>
                <span className="shrink-0 text-haze-500">
                  {Math.round(s.raw * 100)}% raw · {s.contribution.toFixed(1)} pts
                </span>
              </div>
              <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-haze-200" aria-hidden="true">
                <div
                  className="h-full rounded-full bg-signal-400 transition-all duration-500"
                  style={{ width: `${Math.round(Math.max(0, Math.min(100, s.raw * 100)))}%` }}
                />
              </div>
              <p className="mt-0.5 text-[11px] text-haze-500">{s.note}</p>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2 border-t border-haze-200 pt-3.5">
        {onFeedback ? (
          <>
            <Button
              size="sm"
              variant="primary"
              disabled={feedbackPending}
              onClick={() => onFeedback(match, 'CONFIRMED')}
            >
              Looks right
            </Button>
            <Button size="sm" disabled={feedbackPending} onClick={() => onFeedback(match, 'MISMATCH')}>
              Not a match
            </Button>
          </>
        ) : null}
        <Button size="sm" to={`/matches/${match.id}`}>
          View breakdown
        </Button>
      </div>
    </article>
  );
}
