import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import type { MatchView, Pagination } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import { Button, CardSkeleton, EmptyState, ErrorState, PaginationBar, Select } from '@/components/ui';
import { MatchCard } from '@/components/MatchCard';

type StatusFilter = 'SUGGESTED' | 'CONFIRMED' | 'DISMISSED' | 'MISMATCH' | '';

const CHIPS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'SUGGESTED', label: 'Suggested' },
  { value: 'CONFIRMED', label: 'Confirmed' },
  { value: 'DISMISSED', label: 'Dismissed' },
  { value: 'MISMATCH', label: 'Not a match' },
  { value: '', label: 'All' },
];

const EMPTY_COPY: Record<StatusFilter, { title: string; description: string }> = {
  SUGGESTED: {
    title: 'No suggested matches',
    description:
      'Nothing crossed the scoring threshold yet. Matching runs when a report is published or updated — publish another report or check back later.',
  },
  CONFIRMED: {
    title: 'No confirmed matches',
    description: 'When a suggestion turns out to be right, mark it “Looks right” and it will appear here.',
  },
  DISMISSED: {
    title: 'No dismissed matches',
    description: 'Suggestions you dismissed will be listed here so you never re-review the same pair.',
  },
  MISMATCH: {
    title: 'No mismatch reports',
    description: 'When you tell us a pair is not the same item, it appears here and helps you avoid it next time.',
  },
  '': {
    title: 'No matches yet',
    description: 'As soon as a lost and a found report score well against each other, the pair shows up here.',
  },
};

interface MatchesResponse {
  matches: MatchView[];
  pagination?: Pagination;
}

const MIN_SCORE_OPTIONS = [
  { value: '0', label: 'Any score' },
  { value: '50', label: '50% and above' },
  { value: '60', label: '60% and above' },
  { value: '70', label: '70% and above' },
  { value: '80', label: '80% and above' },
  { value: '90', label: '90% and above' },
];

export default function MatchesPage() {
  useTitle('Matches');
  const toast = useToast();

  const [status, setStatus] = useState<StatusFilter>('SUGGESTED');
  const [minScore, setMinScore] = useState('0');
  const [page, setPage] = useState(1);
  const [pendingId, setPendingId] = useState<string | null>(null);

  const query = useAsync<MatchesResponse>(
    (signal) =>
      api.get<MatchesResponse>('/api/v1/matches', {
        query: {
          ...(status ? { status } : {}),
          ...(minScore !== '0' ? { minScore: Number(minScore) } : {}),
          page,
        },
        signal,
      }),
    [status, minScore, page],
  );

  const matches = query.data?.matches ?? [];
  const pagination = query.data?.pagination;

  async function giveFeedback(match: MatchView, verdict: 'CONFIRMED' | 'MISMATCH') {
    setPendingId(match.id);
    try {
      await api.post(`/api/v1/matches/${match.id}/feedback`, { verdict });
      toast.success(
        verdict === 'CONFIRMED'
          ? 'Thanks — recorded as a confirmed match.'
          : 'Thanks — recorded as not a match. You will not see this pair again.',
      );
      query.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setPendingId(null);
    }
  }

  function selectStatus(next: StatusFilter) {
    setStatus(next);
    setPage(1);
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Matches</h1>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-haze-600">
          Every suggestion comes from a deterministic, weighted feature engine. Open a match to see the full
          per-signal breakdown before you decide.
        </p>
      </header>

      {/* Filters */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter matches by status">
          {CHIPS.map((chip) => {
            const active = chip.value === status;
            return (
              <button
                key={chip.label}
                type="button"
                aria-pressed={active}
                onClick={() => selectStatus(chip.value)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-ink-900 bg-ink-900 text-white'
                    : 'border-haze-200 bg-white text-haze-600 hover:border-haze-300 hover:text-ink-900'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <Select
          label="Minimum score"
          value={minScore}
          onChange={(e) => {
            setMinScore(e.target.value);
            setPage(1);
          }}
        >
          {MIN_SCORE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </div>

      {/* List */}
      {query.loading && !query.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={4} />
          <CardSkeleton rows={4} />
        </div>
      ) : query.error ? (
        <ErrorState message={query.error} onRetry={query.reload} title="Matches could not load" />
      ) : matches.length === 0 ? (
        <EmptyState
          title={EMPTY_COPY[status].title}
          description={EMPTY_COPY[status].description}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button size="sm" variant="primary" to="/report/lost">
                Report lost
              </Button>
              <Button size="sm" to="/browse">
                Browse reports
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-3">
          {matches.map((match) => (
            <MatchCard
              key={match.id}
              match={match}
              onFeedback={giveFeedback}
              feedbackPending={pendingId === match.id}
            />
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
    </div>
  );
}
