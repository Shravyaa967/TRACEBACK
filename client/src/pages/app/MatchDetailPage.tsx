import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import type { ExplanationItem, MatchView } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  CardSkeleton,
  ErrorState,
  Modal,
  ScoreRing,
  SmartImage,
  TextArea,
  TypeBadge,
  formatDate,
  formatDateTime,
} from '@/components/ui';

interface MatchDetailResponse {
  match: MatchView;
  explanation?: ExplanationItem[];
}

/** Signals at or above this raw value count as agreement between the two reports. */
const SHARED_RAW = 0.7;

const STATUS_BADGES: Record<MatchView['status'], { text: string; cls: string }> = {
  SUGGESTED: { text: 'Suggested', cls: 'badge-signal' },
  ACCEPTED: { text: 'Accepted', cls: 'badge-signal' },
  DISMISSED: { text: 'Dismissed', cls: 'badge-neutral' },
  CONFIRMED: { text: 'Confirmed', cls: 'badge-good' },
  MISMATCH: { text: 'Not a match', cls: 'badge-alert' },
};

function SideCard({ side, label }: { side: MatchView['lost']; label: string }) {
  return (
    <div className="card overflow-hidden">
      <SmartImage src={side.primaryImage} alt={side.title} className="w-full" ratio="aspect-[16/9]" />
      <div className="p-4">
        <div className="flex items-center gap-2">
          <TypeBadge type={side.type} />
          <span className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">{label}</span>
        </div>
        <Link
          to={`/reports/${side.publicId}`}
          className="mt-2 block font-display text-base font-semibold text-ink-900 hover:text-signal-600"
        >
          <span className="line-clamp-2">{side.title}</span>
        </Link>
        <dl className="mt-3 space-y-1.5 text-xs text-haze-600">
          <div className="flex justify-between gap-3">
            <dt className="text-haze-500">Place</dt>
            <dd className="text-right font-medium text-ink-800">{side.placeLabel}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-haze-500">Occurred</dt>
            <dd className="text-right font-medium text-ink-800">{formatDate(side.occurredAt)}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

export default function MatchDetailPage() {
  const { matchId } = useParams<{ matchId: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  useTitle('Match breakdown');

  const query = useAsync<MatchDetailResponse>(
    (signal) => api.get<MatchDetailResponse>(`/api/v1/matches/${matchId}`, { signal }),
    [matchId],
  );

  const [pending, setPending] = useState<string | null>(null);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [mismatchNote, setMismatchNote] = useState('');

  const match = query.data?.match ?? null;
  const explanation = query.data?.explanation ?? match?.explanation ?? [];
  const contributionSum = explanation.reduce((total, item) => total + item.contribution, 0);

  async function sendFeedback(verdict: 'CONFIRMED' | 'DISMISSED' | 'MISMATCH', note?: string) {
    if (!match) return;
    setPending(verdict);
    try {
      await api.post(`/api/v1/matches/${match.id}/feedback`, {
        verdict,
        ...(note && note.trim() ? { note: note.trim().slice(0, 500) } : {}),
      });
      toast.success(
        verdict === 'CONFIRMED'
          ? 'Confirmed — thanks, that helps both sides.'
          : verdict === 'DISMISSED'
            ? 'Dismissed — you will not be shown this pair again.'
            : 'Reported as not a match — a moderator can review it.',
      );
      setMismatchOpen(false);
      setMismatchNote('');
      query.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  }

  async function startClaim() {
    if (!match) return;
    setPending('claim');
    try {
      await api.post('/api/v1/claims', {
        reportPublicId: match.found.publicId,
        matchId: match.id,
      });
      toast.success(`Claim started for “${match.found.title}”.`);
      navigate('/claims');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPending(null);
    }
  }

  if (query.loading && !query.data) {
    return (
      <div className="space-y-4" aria-busy="true">
        <CardSkeleton rows={3} />
        <CardSkeleton rows={6} />
      </div>
    );
  }

  if (query.error || !match) {
    return (
      <ErrorState
        message={query.error || 'This match could not be found. It may have been recomputed or removed.'}
        onRetry={query.reload}
        title="Match could not load"
      />
    );
  }

  const badge = STATUS_BADGES[match.status] ?? STATUS_BADGES.SUGGESTED;
  const sharedSignals = explanation.filter((e) => e.raw >= SHARED_RAW).map((e) => e.signal);

  return (
    <div className="space-y-5">
      <header>
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Match breakdown</p>
          <span className={badge.cls}>{badge.text}</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            {Math.round(match.score)}% match
          </h1>
          <ScoreRing score={match.score} size={56} />
        </div>
        <p className="mt-1 text-sm text-haze-600">
          Suggested {formatDateTime(match.createdAt)} · engine <code className="rounded bg-haze-100 px-1.5 py-0.5 text-xs">{match.engineVersion}</code>
        </p>
      </header>

      <div className="rounded-2xl border border-haze-200 bg-white px-4 py-3 text-sm leading-relaxed text-haze-600">
        <strong className="font-semibold text-ink-800">How this score is produced:</strong> this score is
        produced by a deterministic, weighted feature engine — not a generative AI model. The weights are fixed
        and published. The same two reports always score the same number.
      </div>

      {/* Two-column comparison */}
      <div className="grid gap-4 md:grid-cols-2">
        <SideCard side={match.lost} label="Lost report" />
        <SideCard side={match.found} label="Found report" />
      </div>

      {/* Explainability table */}
      <section aria-labelledby="explain-heading">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="explain-heading" className="panel-title">
            Why this score
          </h2>
          {sharedSignals.length > 0 ? (
            <p className="text-xs text-haze-500">
              Highlighted rows are the signals both reports agree on ({sharedSignals.join(', ')}).
            </p>
          ) : null}
        </div>

        {explanation.length === 0 ? (
          <p className="mt-3 rounded-2xl border border-dashed border-haze-300 bg-white/60 px-4 py-6 text-center text-sm text-haze-600">
            This match has no stored explanation yet.
          </p>
        ) : (
          <div className="card mt-3 overflow-x-auto p-0">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-haze-200 text-[11px] uppercase tracking-wide text-haze-500">
                  <th scope="col" className="px-4 py-3 font-semibold">Signal</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Weight</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Raw score</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Contribution</th>
                  <th scope="col" className="px-4 py-3 font-semibold">What it means</th>
                </tr>
              </thead>
              <tbody>
                {explanation.map((row) => (
                  <tr
                    key={row.signal}
                    className={`border-b border-haze-100 last:border-b-0 ${
                      row.raw >= SHARED_RAW ? 'bg-signal-50/70' : ''
                    }`}
                  >
                    <td className="px-4 py-3">
                      <span className="font-semibold capitalize text-ink-900">{row.signal}</span>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-haze-600">{row.weight.toFixed(2)}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-haze-200" aria-hidden="true">
                          <div
                            className="h-full rounded-full bg-signal-400"
                            style={{ width: `${Math.round(Math.max(0, Math.min(100, row.raw * 100)))}%` }}
                          />
                        </div>
                        <span className="tabular-nums text-xs text-haze-600">{Math.round(row.raw * 100)}%</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 font-semibold tabular-nums text-ink-900">
                      {row.contribution.toFixed(1)} pts
                    </td>
                    <td className="px-4 py-3 text-xs text-haze-600">{row.note}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-haze-50 text-xs">
                  <td colSpan={3} className="px-4 py-3 font-semibold text-ink-900">
                    Contributions sum to the score above.
                  </td>
                  <td className="px-4 py-3 font-bold tabular-nums text-ink-900">
                    {contributionSum.toFixed(1)} pts → {Math.round(match.score)}
                  </td>
                  <td className="px-4 py-3 text-haze-500">
                    Engine {match.engineVersion} · created {formatDate(match.createdAt)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Actions */}
      <section aria-labelledby="actions-heading" className="card p-4 sm:p-5">
        <h2 id="actions-heading" className="panel-title">
          Your call
        </h2>
        <p className="mt-1 text-sm text-haze-600">
          Feedback retrains nothing automatically — it records your verdict so the same pair is not suggested
          again, and moderators can review disagreements.
        </p>
        <div className="mt-3.5 flex flex-wrap gap-2">
          <Button
            variant="primary"
            loading={pending === 'CONFIRMED'}
            disabled={pending !== null && pending !== 'CONFIRMED'}
            onClick={() => void sendFeedback('CONFIRMED')}
          >
            Confirm match
          </Button>
          <Button
            loading={pending === 'DISMISSED'}
            disabled={pending !== null && pending !== 'DISMISSED'}
            onClick={() => void sendFeedback('DISMISSED')}
          >
            Dismiss
          </Button>
          <Button
            variant="danger"
            loading={pending === 'MISMATCH'}
            disabled={pending !== null && pending !== 'MISMATCH'}
            onClick={() => setMismatchOpen(true)}
          >
            Report mismatch
          </Button>
          <span className="mx-1 hidden w-px self-stretch bg-haze-200 sm:block" aria-hidden="true" />
          <Button
            variant="signal"
            loading={pending === 'claim'}
            disabled={pending !== null && pending !== 'claim'}
            onClick={() => void startClaim()}
          >
            Start a claim for the found item
          </Button>
        </div>
      </section>

      <Modal
        open={mismatchOpen}
        onClose={() => setMismatchOpen(false)}
        title="Report a mismatch"
        footer={
          <>
            <Button onClick={() => setMismatchOpen(false)} disabled={pending !== null}>
              Cancel
            </Button>
            <Button
              variant="danger"
              loading={pending === 'MISMATCH'}
              onClick={() => void sendFeedback('MISMATCH', mismatchNote)}
            >
              Submit
            </Button>
          </>
        }
      >
        <p className="text-sm text-haze-600">
          Tell us why these two are not the same item. This is optional, but even one line helps a moderator
          understand the engine's mistake.
        </p>
        <TextArea
          label="Note"
          rows={4}
          maxLength={500}
          value={mismatchNote}
          onChange={(e) => setMismatchNote(e.target.value)}
          placeholder="e.g. Different model year — mine has the silver hinge."
          className="mt-3"
        />
      </Modal>
    </div>
  );
}
