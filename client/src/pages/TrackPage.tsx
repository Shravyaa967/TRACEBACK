import { useCallback, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '@/lib/api';
import { useAction, useAsync, useTitle } from '@/lib/hooks';
import {
  Button,
  ClaimBadge,
  Field,
  LoadingBlock,
  StatusBadge,
  TextArea,
  TextInput,
  TypeBadge,
  formatDate,
} from '@/components/ui';
import type { ClaimView, Report } from '@/lib/types';

/**
 * `/track` — manage a report filed without an account (CHG-012).
 *
 * The recovery code is the only credential: exchanging it for a
 * report-scoped session token happens here, and the token is kept in
 * sessionStorage (cleared when the tab closes or the user signs out).
 * Every request carries it as a Bearer token, so it can never collide
 * with a real account session.
 */

const GUEST_TOKEN_KEY = 'tb_guest_token';

function readToken(): string | null {
  try {
    return sessionStorage.getItem(GUEST_TOKEN_KEY);
  } catch {
    return null;
  }
}

function writeToken(token: string | null): void {
  try {
    if (token) sessionStorage.setItem(GUEST_TOKEN_KEY, token);
    else sessionStorage.removeItem(GUEST_TOKEN_KEY);
  } catch {
    /* storage unavailable — the session simply won't survive a reload */
  }
}

const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });

export default function TrackPage() {
  useTitle('Track your report');
  const [token, setToken] = useState<string | null>(readToken);
  const [expired, setExpired] = useState(false);

  const signOut = useCallback(() => {
    writeToken(null);
    setToken(null);
  }, []);

  if (!token) {
    return <CodeEntry onOpen={(t) => { writeToken(t); setToken(t); setExpired(false); }} expired={expired} />;
  }
  return <GuestDashboard token={token} onSignOut={signOut} onExpired={() => { writeToken(null); setToken(null); setExpired(true); }} />;
}

/* ── Step 1: enter the recovery code ────────────────────────────────────── */

function CodeEntry({ onOpen, expired }: { onOpen: (token: string) => void; expired: boolean }) {
  const [code, setCode] = useState('');

  const action = useAction(async () => {
    const res = await api.post<{ token: string }>('/api/v1/guest/session', { code: code.trim() });
    onOpen(res.token);
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void action.run();
  };

  return (
    <div className="container-page flex min-h-[60vh] max-w-md items-center justify-center py-10">
      <div className="w-full animate-rise card p-6 sm:p-8">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">
          Track your report
        </h1>
        <p className="mt-1.5 text-sm text-haze-600">
          Enter the recovery code you got when you filed the report — no account needed.
        </p>

        {expired ? (
          <p className="mt-4 rounded-xl bg-haze-100 px-3 py-2 text-sm text-haze-700" role="status">
            Your session expired. Enter the code again to continue.
          </p>
        ) : null}

        <form className="mt-5 space-y-4" onSubmit={onSubmit} noValidate>
          <TextInput
            label="Recovery code"
            required
            name="code"
            autoComplete="off"
            spellCheck={false}
            placeholder="trc_…"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {action.error ? (
            <p className="error-text" role="alert">
              {action.error}
            </p>
          ) : null}
          <Button variant="primary" type="submit" className="w-full" loading={action.pending}>
            Open my report
          </Button>
        </form>

        <p className="mt-4 border-t border-haze-100 pt-4 text-center text-xs text-haze-500">
          No code yet?{' '}
          <Link to="/quick-report" className="font-medium text-signal-600 hover:text-signal-700">
            Report an item in 30 seconds
          </Link>
        </p>
      </div>
    </div>
  );
}

/* ── Step 2: the report, its claims, and the decisions ──────────────────── */

interface ClaimsResponse {
  claims: ClaimView[];
}

/** The guest token is a JWT — its payload carries the scoped report's public id. */
function reportIdFromToken(token: string): string | null {
  try {
    const b64 = token.split('.')[1]?.replace(/-/g, '+').replace(/_/g, '/') ?? '';
    const payload = JSON.parse(atob(b64)) as { grp?: string };
    return payload.grp ?? null;
  } catch {
    return null;
  }
}

function GuestDashboard({
  token,
  onSignOut,
  onExpired,
}: {
  token: string;
  onSignOut: () => void;
  onExpired: () => void;
}) {
  const [busyClaim, setBusyClaim] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // useAsync resets loading/error during render rather than inside this
  // effect (react-hooks/set-state-in-effect), and aborts on unmount.
  const dashboard = useAsync<{ report: Report; claims: ClaimView[] }>(
    async () => {
      const publicId = reportIdFromToken(token);
      if (!publicId) {
        throw new ApiError(400, {
          code: 'BAD_REQUEST',
          message: 'This session token is not valid. Enter your recovery code again.',
        });
      }
      try {
        const [detail, claimsRes] = await Promise.all([
          api.get<{ report: Report }>(`/api/v1/reports/${publicId}`, auth(token)),
          api.get<ClaimsResponse>('/api/v1/claims?scope=on_reports', auth(token)),
        ]);
        return { report: detail.report, claims: claimsRes.claims };
      } catch (err) {
        // An expired guest token sends the reporter back to the code entry.
        if (err instanceof ApiError && err.status === 401) onExpired();
        throw err;
      }
    },
    [token, onExpired],
  );

  const report = dashboard.data?.report ?? null;
  const claims = dashboard.data?.claims ?? [];
  const load = dashboard.reload;

  if (dashboard.loading) return <div className="container-page py-16"><LoadingBlock label="Loading your report…" /></div>;

  if (dashboard.error) {
    return (
      <div className="container-page max-w-lg py-16 text-center">
        <p className="error-text" role="alert">{dashboard.error}</p>
        <div className="mt-4 flex justify-center gap-2">
          <Button onClick={() => load()}>Try again</Button>
          <Button variant="ghost" onClick={onSignOut}>Use a different code</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page max-w-3xl py-10">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-signal-600">
            Managing as guest
          </p>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">
            Your report
          </h1>
        </div>
        <Button variant="ghost" size="sm" onClick={onSignOut}>
          Sign out of guest session
        </Button>
      </div>

      {report ? (
        <div className="card mt-4 p-5">
          <div className="flex flex-wrap items-center gap-2">
            <TypeBadge type={report.type} />
            <StatusBadge status={report.status} />
            <span className="text-sm text-haze-500">Filed {formatDate(report.createdAt)}</span>
          </div>
          <h2 className="mt-2 font-display text-lg font-semibold text-ink-900">{report.title}</h2>
          <p className="mt-1 whitespace-pre-line text-sm text-haze-600">{report.description}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs text-haze-500">
            <span>📍 {report.placeLabel}</span>
            {report.claimCount > 0 ? <span>• {report.claimCount} claim(s)</span> : null}
            <Link to={`/reports/${report.publicId}`} className="font-medium text-signal-600 hover:text-signal-700">
              View public page →
            </Link>
          </div>

          {report.allowedNext && report.allowedNext.length > 0 ? (
            <StatusChanger
              token={token}
              report={report}
              onDone={(updated) => dashboard.setData((prev) => (prev ? { ...prev, report: updated } : prev))}
            />
          ) : null}
        </div>
      ) : null}

      <h2 className="mt-8 font-display text-lg font-semibold text-ink-900">
        Claims on your item
      </h2>

      {actionError ? (
        <p className="mt-3 error-text" role="alert">{actionError}</p>
      ) : null}

      {claims.length === 0 ? (
        <p className="mt-3 rounded-2xl border border-dashed border-haze-300 p-5 text-sm text-haze-500">
          No claims yet. When someone claims this item you will see it here — and get an email
          if you left a contact address.
        </p>
      ) : (
        <ul className="mt-3 space-y-3">
          {claims.map((claim) => (
            <li key={claim.publicId} className="card p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ClaimBadge status={claim.status} />
                  <span className="text-sm font-medium text-ink-800">
                    {claim.claimant.displayName}
                  </span>
                </div>
                <span className="text-xs text-haze-500">{formatDate(claim.createdAt)}</span>
              </div>

              {claim.evidenceText ? (
                <p className="mt-2 rounded-xl bg-haze-50 px-3 py-2 text-sm text-haze-700">
                  “{claim.evidenceText}”
                </p>
              ) : null}

              {claim.status === 'SUBMITTED' ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    variant="primary"
                    size="sm"
                    loading={busyClaim === claim.publicId}
                    onClick={async () => {
                      setBusyClaim(claim.publicId);
                      setActionError(null);
                      try {
                        await api.post(`/api/v1/claims/${claim.publicId}/decision`, { decision: 'APPROVED' }, auth(token));
                        load();
                      } catch (err) {
                        setActionError(err instanceof ApiError ? err.message : 'Could not approve this claim.');
                      } finally {
                        setBusyClaim(null);
                      }
                    }}
                  >
                    Approve — it's theirs
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setRejecting(rejecting === claim.publicId ? null : claim.publicId);
                      setRejectReason('');
                    }}
                  >
                    Reject
                  </Button>
                </div>
              ) : null}

              {rejecting === claim.publicId ? (
                <div className="mt-3 space-y-2">
                  <TextArea
                    label="Why are you rejecting it?"
                    required
                    rows={2}
                    placeholder="The claimant is told why — be specific."
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                  <div className="flex gap-2">
                    <Button
                      variant="primary"
                      size="sm"
                      loading={busyClaim === claim.publicId}
                      onClick={async () => {
                        setBusyClaim(claim.publicId);
                        setActionError(null);
                        try {
                          await api.post(
                            `/api/v1/claims/${claim.publicId}/decision`,
                            { decision: 'REJECTED', reason: rejectReason.trim() },
                            auth(token),
                          );
                          setRejecting(null);
                          load();
                        } catch (err) {
                          setActionError(err instanceof ApiError ? err.message : 'Could not reject this claim.');
                        } finally {
                          setBusyClaim(null);
                        }
                      }}
                    >
                      Confirm rejection
                    </Button>
                    <Button variant="ghost" size="sm" onClick={() => setRejecting(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── Status control (owner view of their own report) ────────────────────── */

function StatusChanger({
  token,
  report,
  onDone,
}: {
  token: string;
  report: Report;
  onDone: (updated: Report) => void;
}) {
  const [next, setNext] = useState('');
  const action = useAction(async () => {
    const res = await api.post<{ report: Report }>(
      `/api/v1/reports/${report.publicId}/status`,
      { status: next },
      auth(token),
    );
    onDone(res.report);
  });

  return (
    <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-haze-100 pt-4">
      <Field label="Update status" hint="e.g. you handed it in, or it's back with its owner.">
        <select className="input" value={next} onChange={(e) => setNext(e.target.value)}>
          <option value="">Choose…</option>
          {(report.allowedNext ?? []).map((s) => (
            <option key={s} value={s}>
              {s.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
      </Field>
      <Button
        size="sm"
        disabled={!next}
        loading={action.pending}
        onClick={() => void action.run()}
      >
        Apply
      </Button>
      {action.error ? (
        <p className="w-full error-text" role="alert">{action.error}</p>
      ) : null}
    </div>
  );
}
