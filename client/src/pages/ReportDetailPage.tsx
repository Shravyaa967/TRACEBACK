import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bookmark,
  Calendar,
  Camera,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Lock,
  MapPin,
  Pencil,
} from 'lucide-react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Avatar,
  Button,
  ErrorState,
  LoadingBlock,
  Modal,
  SmartImage,
  StatusBadge,
  TextArea,
  TypeBadge,
  formatDate,
  formatDateTime,
} from '@/components/ui';
import type { Report, ReportImage, ReportStatus } from '@/lib/types';

/* ── Response shapes (docs/CONTRACT.md §2.3) ───────────────────────────── */

interface DetailResponse {
  report: Report;
  images?: ReportImage[];
  isOwner?: boolean;
  saved?: boolean;
  allowedNext?: ReportStatus[];
}

/** Tolerates both camelCase and snake_case history rows. */
interface HistoryEntry {
  id?: string;
  fromStatus?: ReportStatus | null;
  from_status?: ReportStatus | null;
  toStatus?: ReportStatus;
  to_status?: ReportStatus;
  reason?: string | null;
  createdAt?: string;
  created_at?: string;
}

interface HistoryResponse {
  history?: HistoryEntry[];
}

const STATUS_LABELS: Record<ReportStatus, string> = {
  DRAFT: 'Draft',
  ACTIVE: 'Active',
  MATCH_FOUND: 'Possible match',
  CLAIM_PENDING: 'Claim in review',
  UNDER_VERIFICATION: 'Verifying ownership',
  CLAIM_APPROVED: 'Claim approved',
  CLAIM_REJECTED: 'Claim declined',
  HANDOVER_PENDING: 'Handover pending',
  RECOVERED: 'Recovered',
  EXPIRED: 'Expired',
  ARCHIVED: 'Archived',
  DISPUTED: 'Disputed',
};

/** Owner-facing labels for the transitions the server reports as allowed. */
const STATUS_ACTIONS: Record<ReportStatus, string> = {
  DRAFT: 'Publish draft',
  ACTIVE: 'Reopen as active',
  MATCH_FOUND: 'Mark possible match',
  CLAIM_PENDING: 'Send to claim review',
  UNDER_VERIFICATION: 'Begin verification',
  CLAIM_APPROVED: 'Approve the claim',
  CLAIM_REJECTED: 'Decline the claim',
  HANDOVER_PENDING: 'Start the handover',
  RECOVERED: 'Mark as recovered',
  EXPIRED: 'Mark as expired',
  ARCHIVED: 'Archive this report',
  DISPUTED: 'Mark as disputed',
};

export default function ReportDetailPage() {
  const params = useParams<{ publicId: string }>();
  const publicId = params.publicId ?? '';

  const { user, loading: authLoading } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();

  const [notFound, setNotFound] = useState(false);
  const detail = useAsync<DetailResponse>(
    (signal) =>
      api
        .get<DetailResponse>(`/api/v1/reports/${publicId}`, { signal })
        .then(
          (res) => {
            setNotFound(false);
            return res;
          },
          (err: unknown) => {
            // 404 = deleted, hidden, or a typo'd link — a terminal state, not a
            // retryable outage. Anything else stays retryable.
            setNotFound(err instanceof ApiError && err.status === 404);
            throw err;
          },
        ),
    [publicId],
  );

  const report = detail.data?.report ?? null;
  const isOwner = detail.data?.isOwner ?? report?.isOwner ?? false;
  const allowedNext = detail.data?.allowedNext ?? report?.allowedNext ?? [];
  const images = detail.data
    ? detail.data.images && detail.data.images.length > 0
      ? detail.data.images
      : report?.images ?? []
    : [];

  useTitle(report?.title ?? 'Report');

  const [activeIndex, setActiveIndex] = useState(0);
  const [saved, setSaved] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  const [evidenceText, setEvidenceText] = useState('');
  const [evidenceError, setEvidenceError] = useState('');

  // A fresh detail payload resets the gallery position and re-derives the
  // saved flag. Comparing against the previous payload during render is the
  // documented alternative to two synchronous setStates inside an effect.
  const [lastDetail, setLastDetail] = useState(detail.data);
  if (detail.data !== lastDetail) {
    setLastDetail(detail.data);
    setActiveIndex(0);
    if (detail.data) setSaved(detail.data.saved ?? detail.data.report.saved);
  }

  const historyState = useAsync<HistoryResponse>(
    isOwner
      ? (signal) => api.get<HistoryResponse>(`/api/v1/reports/${publicId}/history`, { signal })
      : () => Promise.resolve<HistoryResponse>({ history: [] }),
    [publicId, isOwner],
  );

  const saveAction = useAction(async () => {
    const next = !saved;
    const res = next
      ? await api.post<{ saved?: boolean }>(`/api/v1/reports/${publicId}/save`)
      : await api.del<{ saved?: boolean }>(`/api/v1/reports/${publicId}/save`);
    setSaved(res?.saved ?? next);
    toast.success(next ? 'Saved to your list.' : 'Removed from your saved list.');
  });

  const claimAction = useAction(async () => {
    const text = evidenceText.trim();
    if (!text) {
      setEvidenceError('Describe how you know this item is yours.');
      return;
    }
    setEvidenceError('');
    const res = await api.post<{ claim?: { publicId: string } }>('/api/v1/claims', {
      reportPublicId: publicId,
      evidenceText: text,
    });
    const claimId = res?.claim?.publicId;
    toast.success('Claim saved as a draft — open it and submit when you are ready.');
    if (claimId) navigate(`/claims/${claimId}`);
    else navigate('/claims');
  });

  const statusAction = useAction(async (next: ReportStatus) => {
    await api.post(`/api/v1/reports/${publicId}/status`, { status: next });
    toast.success('Status updated.');
    detail.reload();
    historyState.reload();
  });

  const actionsError = [detail.error, saveAction.error, claimAction.error, statusAction.error]
    .filter(Boolean)
    .join(' ');

  /* ── Terminal states ─────────────────────────────────────────────────── */

  if (!publicId) {
    return (
      <div className="container-page py-16">
        <ErrorState title="Report not found" message="That address does not point at a report." />
      </div>
    );
  }

  if (detail.loading && !detail.data) {
    return (
      <div className="container-page py-8">
        <LoadingBlock label="Loading report…" />
      </div>
    );
  }

  if (notFound && detail.error) {
    return (
      <div className="container-page py-8">
        <ErrorState
          title="This report is not available"
          message="It may have been deleted, hidden by a moderator, or the link is out of date."
        />
        <div className="mt-4 flex justify-center gap-2">
          <Button variant="primary" to="/browse">
            Browse reports
          </Button>
          <Button to="/">Back home</Button>
        </div>
      </div>
    );
  }

  if (detail.error || !report) {
    return (
      <div className="container-page py-8">
        <ErrorState
          title="We could not load this report"
          message={detail.error || 'Something went wrong while loading this listing.'}
          onRetry={detail.reload}
        />
      </div>
    );
  }

  /* ── Loaded ──────────────────────────────────────────────────────────── */

  const activeImage = images[activeIndex] ?? images[0] ?? null;
  const historyEntries = (historyState.data?.history ?? []).map((entry, index) => ({
    key: `${index}-${entry.createdAt ?? entry.created_at ?? entry.toStatus ?? entry.to_status ?? ''}`,
    from: entry.fromStatus ?? entry.from_status ?? null,
    to: entry.toStatus ?? entry.to_status ?? null,
    reason: entry.reason ?? null,
    at: entry.createdAt ?? entry.created_at ?? null,
  }));

  const signInHref = `/signin?next=/reports/${publicId}`;

  return (
    <div className="container-page py-8 lg:py-10">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        {/* ── Left: gallery, description, timeline ─────────────────────── */}
        <div className="space-y-6">
          <div className="card overflow-hidden p-4">
            <div className="relative overflow-hidden rounded-xl bg-haze-100">
              <SmartImage
                src={activeImage?.publicUrl ?? null}
                alt={
                  activeImage
                    ? `${report.type === 'lost' ? 'Lost' : 'Found'} item: ${report.title} (photo ${(activeIndex ?? 0) + 1})`
                    : `${report.type === 'lost' ? 'Lost' : 'Found'} item: ${report.title} — no photo supplied`
                }
                ratio="aspect-[4/3]"
              />
              {images.length > 1 ? (
                <>
                  <button
                    type="button"
                    aria-label="Previous photo"
                    disabled={activeIndex <= 0}
                    onClick={() => setActiveIndex((i) => Math.max(0, i - 1))}
                    className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-ink-900 shadow-card transition hover:bg-white disabled:opacity-40"
                  >
                    <ChevronLeft size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next photo"
                    disabled={activeIndex >= images.length - 1}
                    onClick={() => setActiveIndex((i) => Math.min(images.length - 1, i + 1))}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/90 p-2 text-ink-900 shadow-card transition hover:bg-white disabled:opacity-40"
                  >
                    <ChevronRight size={18} aria-hidden="true" />
                  </button>
                  <span className="absolute bottom-2 right-2 rounded-full bg-ink-950/70 px-2.5 py-1 text-[11px] font-semibold text-white">
                    {activeIndex + 1} / {images.length}
                  </span>
                </>
              ) : null}
            </div>

            {images.length > 1 ? (
              <ul className="mt-3 flex gap-2 overflow-x-auto" aria-label="Photos">
                {images.map((img, index) => (
                  <li key={img.id}>
                    <button
                      type="button"
                      aria-pressed={index === activeIndex}
                      aria-label={`Show photo ${index + 1} of ${images.length}`}
                      onClick={() => setActiveIndex(index)}
                      className={`block shrink-0 overflow-hidden rounded-lg border-2 transition ${
                        index === activeIndex
                          ? 'border-signal-400'
                          : 'border-transparent hover:border-haze-300'
                      }`}
                    >
                      <SmartImage src={img.publicUrl} alt="" ratio="aspect-square" className="h-16 w-16" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <TypeBadge type={report.type} />
              <StatusBadge status={report.status} />
              {report.categoryLabel ? (
                <span className="badge badge-neutral">{report.categoryLabel}</span>
              ) : null}
              {report.brand ? <span className="badge badge-neutral">{report.brand}</span> : null}
            </div>
            <h1 className="mt-3 font-display text-3xl font-bold leading-tight tracking-tight text-ink-950">
              {report.title}
            </h1>
            <p className="mt-1 text-sm text-haze-500">
              Posted {formatDate(report.createdAt)}
              {report.viewCount > 0 ? ` · ${report.viewCount} view${report.viewCount === 1 ? '' : 's'}` : ''}
            </p>
          </div>

          <section className="card p-5" aria-labelledby="report-description">
            <h2 className="panel-title" id="report-description">
              Description
            </h2>
            <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-haze-700">
              {report.description}
            </p>
            {report.distinctive ? (
              <>
                <h3 className="mt-5 text-sm font-semibold text-ink-900">Distinctive features</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-haze-700">{report.distinctive}</p>
              </>
            ) : null}
          </section>

          {isOwner ? (
            <section className="card p-5" aria-labelledby="report-history">
              <h2 className="panel-title" id="report-history">
                Status history
              </h2>
              {historyState.loading ? (
                <p className="mt-3 text-sm text-haze-500">Loading status history…</p>
              ) : historyState.error ? (
                <p className="mt-3 error-text" role="alert">
                  {historyState.error}
                </p>
              ) : historyEntries.length === 0 ? (
                <p className="mt-3 text-sm text-haze-600">
                  No status changes recorded yet. Status changes you make appear here with the
                  reason you gave.
                </p>
              ) : (
                <ol className="mt-4 space-y-4 border-l border-haze-200 pl-4">
                  {historyEntries.map((entry) => (
                    <li key={entry.key} className="relative">
                      <span
                        className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-signal-400 ring-4 ring-white"
                        aria-hidden="true"
                      />
                      <div className="flex flex-wrap items-baseline gap-x-2">
                        <span className="text-sm font-medium text-ink-900">
                          {entry.from ? `${STATUS_LABELS[entry.from]} → ` : ''}
                          {entry.to ? STATUS_LABELS[entry.to] : 'Status changed'}
                        </span>
                        <span className="text-xs text-haze-500">{formatDateTime(entry.at)}</span>
                      </div>
                      {entry.reason ? (
                        <p className="mt-0.5 text-xs text-haze-600">Reason: {entry.reason}</p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ) : null}
        </div>

        {/* ── Right: status, place, owner, actions ──────────────────────── */}
        <aside className="space-y-4" aria-label="Report details">
          <section className="card p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="panel-title">Status</h2>
              <StatusBadge status={report.status} />
            </div>
            <dl className="mt-4 space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <MapPin size={15} className="mt-0.5 shrink-0 text-haze-400" aria-hidden="true" />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-haze-500">Place</dt>
                  <dd className="text-ink-800">{report.placeLabel}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Calendar size={15} className="mt-0.5 shrink-0 text-haze-400" aria-hidden="true" />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-haze-500">
                    Occurred
                  </dt>
                  <dd className="text-ink-800">
                    {formatDate(report.occurredAt)}
                    {report.occurredPrecision !== 'minute' ? (
                      <span className="text-haze-500"> ({report.occurredPrecision})</span>
                    ) : null}
                  </dd>
                </div>
              </div>
            </dl>
            <p className="mt-4 border-t border-haze-100 pt-3 text-xs text-haze-500">
              {report.locationPrecision === 'exact'
                ? 'Exact coordinates are shared with you because you own this report.'
                : report.locationPrecision === 'approx'
                  ? 'Coordinates are rounded for non-owners — only the owner sees the precise spot.'
                  : 'No coordinates were recorded for this report.'}
            </p>
          </section>

          <section className="card p-5">
            <h2 className="panel-title">Reported by</h2>
            <div className="mt-3 flex items-center gap-3">
              <Avatar name={report.owner.displayName} size={40} />
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-2 truncate text-sm font-semibold text-ink-900">
                  {report.owner.displayName}
                  {report.isGuest ? (
                    <span
                      className="rounded-full bg-haze-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-haze-600"
                      title="Filed without an account — the reporter's identity has not been verified."
                    >
                      Unverified reporter
                    </span>
                  ) : null}
                </p>
                {report.owner.reputationGrade ? (
                  <p className="text-xs text-haze-500">
                    {report.owner.reputationGrade}
                    {typeof report.owner.reputation === 'number'
                      ? ` · ${report.owner.reputation} reputation`
                      : ''}
                  </p>
                ) : null}
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-haze-500">
              Contact happens inside TraceBack's relay — your email address and phone number are
              never shown to the other party.
            </p>
          </section>

          <section className="card p-5">
            <h2 className="panel-title">Actions</h2>

            {actionsError ? (
              <p className="mt-3 error-text" role="alert">
                {actionsError}
              </p>
            ) : null}

            {report.hasSecretSignals ? (
              <p className="mt-3 flex items-start gap-2 rounded-xl border border-haze-200 bg-haze-50 p-3 text-xs leading-relaxed text-haze-700">
                <Lock size={14} className="mt-0.5 shrink-0 text-signal-600" aria-hidden="true" />
                The owner has set ownership verification questions.
              </p>
            ) : null}

            <div className="mt-4 space-y-2">
              {authLoading ? (
                <p className="text-sm text-haze-500">Checking your session…</p>
              ) : isOwner ? (
                <>
                  <Button variant="primary" to={`/my-reports/${publicId}/edit`} className="w-full">
                    <Pencil size={15} aria-hidden="true" /> Edit
                  </Button>
                  <Button to={`/my-reports/${publicId}/edit#photos`} className="w-full">
                    <Camera size={15} aria-hidden="true" /> Add photos
                  </Button>
                  <Button to={`/my-reports/${publicId}/edit#signals`} className="w-full">
                    <KeyRound size={15} aria-hidden="true" /> Set secret signals
                  </Button>

                  {allowedNext.length > 0 ? (
                    <div className="pt-2">
                      <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">
                        Move this report to
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2">
                        {allowedNext.map((next) => (
                          <Button
                            key={next}
                            size="sm"
                            loading={statusAction.pending}
                            onClick={() => void statusAction.run(next)}
                          >
                            {STATUS_ACTIONS[next] ?? next}
                          </Button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </>
              ) : user ? (
                <>
                  {report.type === 'found' ? (
                    <Button variant="signal" className="w-full" onClick={() => setClaimOpen(true)}>
                      I think this is mine
                    </Button>
                  ) : null}
                  <Button
                    className="w-full"
                    loading={saveAction.pending}
                    onClick={() => void saveAction.run()}
                    aria-pressed={saved}
                  >
                    <Bookmark size={15} aria-hidden="true" />
                    {saved ? 'Saved' : 'Save this report'}
                  </Button>
                </>
              ) : (
                <>
                  {report.type === 'found' ? (
                    <Button variant="primary" to={signInHref} className="w-full">
                      Sign in to claim this item
                    </Button>
                  ) : null}
                  <Button to={signInHref} className="w-full">
                    Sign in to save
                  </Button>
                </>
              )}
            </div>

            <p className="mt-4 border-t border-haze-100 pt-3 text-xs text-haze-500">
              {report.claimCount > 0
                ? `${report.claimCount} claim${report.claimCount === 1 ? ' has' : 's have'} been filed on this report.`
                : 'No claims have been filed on this report yet.'}
            </p>
          </section>
        </aside>
      </div>

      {/* ── Claim modal ─────────────────────────────────────────────────── */}
      <Modal
        open={claimOpen}
        onClose={() => setClaimOpen(false)}
        title="Claim this item"
        footer={
          <>
            <Button onClick={() => setClaimOpen(false)} disabled={claimAction.pending}>
              Cancel
            </Button>
            <Button variant="primary" loading={claimAction.pending} onClick={() => void claimAction.run()}>
              Submit claim
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-haze-600">
            Tell the owner how you know this item is yours. Write only what a genuine owner would
            know — you will answer their secret-signal questions next, and no answer is ever
            revealed to the other side.
          </p>
          <TextArea
            label="Your evidence"
            required
            rows={6}
            maxLength={4000}
            placeholder="e.g. The serial number ends in 4471 and there is a hairline scratch above the right ear pad."
            value={evidenceText}
            error={evidenceError}
            onChange={(e) => {
              setEvidenceText(e.target.value);
              if (evidenceError) setEvidenceError('');
            }}
          />
        </div>
      </Modal>
    </div>
  );
}
