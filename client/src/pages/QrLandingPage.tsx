import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { MessageCircle, QrCode, ShieldCheck } from 'lucide-react';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import { Brand } from '@/components/chrome';
import { Button, ErrorState, Spinner, StatusBadge, TypeBadge } from '@/components/ui';
import type { Report } from '@/lib/types';

interface QrTagView {
  publicId: string;
  purpose?: string;
  status?: string;
  reportPublicId?: string | null;
}

interface QrLandingResponse {
  tag?: QrTagView;
  message?: string;
  report?: Report | null;
  canClaim?: boolean;
}

interface ScanResponse {
  conversationId?: string;
  report?: Report | null;
  message?: string;
  ownTag?: boolean;
}

/**
 * Rendered bare (no PublicShell) — this is the page a finder lands on after
 * scanning a printed TraceBack tag. Mobile-first, single column, one action.
 */
export default function QrLandingPage() {
  const params = useParams<{ publicId: string }>();
  const publicId = params.publicId ?? '';

  const { user, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  useTitle('Scanned tag');

  const [notFound, setNotFound] = useState(false);
  const state = useAsync<QrLandingResponse>(
    (signal) =>
      api.get<QrLandingResponse>(`/api/v1/qr/${publicId}`, { signal }).then(
        (res) => {
          setNotFound(false);
          return res;
        },
        (err: unknown) => {
          // 404 = revoked/unknown tag, 400 = the id is not a well-formed tag id
          // at all. Both are terminal for a printed link, so show the terminal
          // state rather than a retryable error for a typo'd URL; anything else
          // stays retryable.
          setNotFound(err instanceof ApiError && (err.status === 404 || err.status === 400));
          throw err;
        },
      ),
    [publicId],
  );

  const [ownTag, setOwnTag] = useState(false);
  const [scanMessage, setScanMessage] = useState('');

  const scanAction = useAction(async () => {
    const res = await api.post<ScanResponse>(`/api/v1/qr/${publicId}/scan`);
    if (res?.ownTag) {
      setOwnTag(true);
      return;
    }
    if (res?.conversationId) {
      toast.success('Anonymous conversation opened.');
      navigate(`/messages/${res.conversationId}`);
      return;
    }
    setScanMessage(res?.message ?? 'This tag could not open a conversation just now. Try again shortly.');
  });

  const report = state.data?.report ?? null;
  const message = state.data?.message ?? '';

  /* ── Terminal states ─────────────────────────────────────────────────── */

  if (!publicId || (notFound && state.error)) {
    return (
      <Shell>
        <div className="card p-6 text-center sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-haze-100 text-haze-500">
            <QrCode size={22} aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-xl font-bold text-ink-900">
            This tag is no longer active
          </h1>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-haze-600">
            It may have been revoked by its owner, already used, or the printed link is out of
            date. Nothing has been sent to anyone.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button variant="primary" to="/browse">
              Browse reports
            </Button>
            <Button to="/">Back to TraceBack</Button>
          </div>
        </div>
      </Shell>
    );
  }

  if (state.loading && !state.data) {
    return (
      <Shell>
        <div className="flex justify-center py-16 text-haze-500" role="status">
          <Spinner className="h-7 w-7 text-signal-500" />
          <span className="ml-3 self-center text-sm">Resolving this tag…</span>
        </div>
      </Shell>
    );
  }

  if (state.error || !state.data) {
    return (
      <Shell>
        <ErrorState
          title="We could not open this tag"
          message={state.error || 'Something went wrong while resolving the QR link.'}
          onRetry={state.reload}
        />
      </Shell>
    );
  }

  /* ── Ready ───────────────────────────────────────────────────────────── */

  return (
    <Shell>
      <div className="card p-6 sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <span className="badge badge-signal">
            <QrCode size={12} aria-hidden="true" /> Return tag
          </span>
          {state.data.tag?.status ? (
            <span className="text-[11px] font-semibold uppercase tracking-wide text-haze-400">
              {state.data.tag.status}
            </span>
          ) : null}
        </div>

        <h1 className="mt-4 font-display text-2xl font-bold leading-snug tracking-tight text-ink-950">
          {message || 'You scanned a TraceBack return tag.'}
        </h1>

        {report ? (
          <div className="mt-4 rounded-xl border border-haze-200 bg-haze-50 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <TypeBadge type={report.type} />
              <StatusBadge status={report.status} />
            </div>
            <p className="mt-2 font-display font-semibold text-ink-900">{report.title}</p>
            <p className="mt-1 text-xs text-haze-500">{report.placeLabel}</p>
            <Link
              to={`/reports/${report.publicId}`}
              className="mt-3 inline-flex text-sm font-semibold text-signal-600 hover:text-signal-700"
            >
              View report →
            </Link>
          </div>
        ) : null}

        {ownTag ? (
          <div className="mt-5 rounded-xl border border-signal-200 bg-signal-50 p-4">
            <p className="font-display font-semibold text-ink-900">This is your own tag</p>
            <p className="mt-1.5 text-sm leading-relaxed text-haze-600">
              Scanning a tag you created does not open a conversation. You can manage or revoke it
              from your QR tags page.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button variant="primary" to="/qr-tags">
                Manage my tags
              </Button>
              {report ? (
                <Button to={`/reports/${report.publicId}`}>View report</Button>
              ) : null}
            </div>
          </div>
        ) : scanMessage ? (
          <p className="mt-5 rounded-xl border border-haze-200 bg-haze-50 p-4 text-sm text-haze-600" role="status">
            {scanMessage}
          </p>
        ) : null}

        {!ownTag ? (
          <div className="mt-6 space-y-3">
            {authLoading ? (
              <p className="flex items-center gap-2 text-sm text-haze-500" role="status">
                <Spinner className="h-4 w-4" /> Checking your session…
              </p>
            ) : user ? (
              <>
                <Button
                  variant="signal"
                  className="w-full !py-3"
                  loading={scanAction.pending}
                  onClick={() => void scanAction.run()}
                >
                  <MessageCircle size={16} aria-hidden="true" /> Open anonymous conversation
                </Button>
                {scanAction.error ? (
                  <p className="error-text" role="alert">
                    {scanAction.error}
                  </p>
                ) : null}
              </>
            ) : (
              <>
                <Button variant="primary" className="w-full !py-3" to={`/signin?next=/t/${publicId}`}>
                  Sign in to reach the owner
                </Button>
                <p className="text-sm leading-relaxed text-haze-600">
                  Signing in lets us open a relay conversation between you and the owner —{' '}
                  <strong className="font-semibold text-ink-800">
                    no phone number or email address is ever shared
                  </strong>
                  . Everything stays inside TraceBack until both sides agree otherwise.
                </p>
              </>
            )}
          </div>
        ) : null}

        <p className="mt-6 flex items-start gap-2 border-t border-haze-100 pt-4 text-xs leading-relaxed text-haze-500">
          <ShieldCheck size={14} className="mt-0.5 shrink-0 text-recover-600" aria-hidden="true" />
          Messages are relayed and contact patterns are held for review until a claim is approved,
          so neither side has to reveal personal details to proceed.
        </p>
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-haze-50">
      <main className="flex flex-1 flex-col items-center justify-center px-4 py-10">
        <div className="mb-6 w-full max-w-md">
          <Brand />
        </div>
        <div className="w-full max-w-md animate-rise">{children}</div>
      </main>
      <footer className="border-t border-haze-200 bg-white px-4 py-4 text-center text-xs text-haze-500">
        Returned safely via{' '}
        <Link to="/" className="font-semibold text-ink-800 hover:text-ink-950">
          TraceBack
        </Link>
      </footer>
    </div>
  );
}
