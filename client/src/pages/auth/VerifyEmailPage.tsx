import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import { Brand } from '@/components/chrome';
import { Button, Spinner } from '@/components/ui';

type Phase = 'verifying' | 'verified' | 'failed';

export default function VerifyEmailPage() {
  useTitle('Confirm your email');
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';
  const { user } = useAuth();
  const toast = useToast();

  const [phase, setPhase] = useState<Phase>(token ? 'verifying' : 'failed');
  const [message, setMessage] = useState(() =>
    token ? '' : 'This confirmation link is missing its token. Copy the full link from the email.',
  );

  const resend = useAction(async () => {
    await api.post<{ sent: boolean }>('/api/v1/auth/resend-verification');
    toast.success('A new confirmation link is on its way.');
    return true;
  });

  useEffect(() => {
    // Without a token the initial state above already says `failed` with the
    // missing-token message — there is nothing to set here.
    if (!token) return;
    let alive = true;
    api
      .post<{ verified: boolean }>('/api/v1/auth/verify-email', { token })
      .then(() => {
        if (alive) setPhase('verified');
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setPhase('failed');
        setMessage(errorMessage(err) || 'That link could not be verified.');
      });
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
      <div className="w-full max-w-md animate-rise">
        <div className="card p-6 text-center sm:p-8">
          <div className="flex justify-center">
            <Brand />
          </div>

          {phase === 'verifying' ? (
            <div className="py-8" role="status">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-haze-100 text-signal-600">
                <Spinner className="h-6 w-6" />
              </div>
              <h1 className="mt-4 font-display text-xl font-bold text-ink-900">
                Confirming your email…
              </h1>
              <p className="mt-2 text-sm text-haze-600">This only takes a moment.</p>
            </div>
          ) : null}

          {phase === 'verified' ? (
            <div className="py-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-recover-100 text-recover-600">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                  <path d="m5 13 4 4L19 7" />
                </svg>
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-900">
                Email confirmed
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-haze-600">
                Your address is verified. You can now file reports, claim items and message other
                users.
              </p>
              <Button variant="primary" className="mt-5 w-full" to="/signin">
                Continue to sign in
              </Button>
            </div>
          ) : null}

          {phase === 'failed' ? (
            <div className="py-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-flag-100 text-flag-500">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M12 8v5M12 16.5h.01" />
                </svg>
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-900">
                That link did not work
              </h1>
              <p className="mt-2 text-sm leading-relaxed text-haze-600" role="alert">
                {message ||
                  'The confirmation link is invalid or has expired. Confirmation links last 24 hours and can be used once.'}
              </p>
              {user ? (
                <div className="mt-5 flex flex-col gap-2">
                  {resend.error ? (
                    <p className="error-text" role="alert">
                      {resend.error}
                    </p>
                  ) : null}
                  <Button
                    variant="primary"
                    loading={resend.pending}
                    onClick={() => void resend.run()}
                  >
                    Send a new confirmation link
                  </Button>
                  <Button to="/dashboard">Back to dashboard</Button>
                </div>
              ) : (
                <>
                  <p className="mt-3 text-sm text-haze-600">
                    Sign in first and you can request a fresh confirmation link.
                  </p>
                  <div className="mt-5 flex flex-col gap-2">
                    <Button variant="primary" to="/signin">
                      Go to sign in
                    </Button>
                    <Button to="/">Back to TraceBack</Button>
                  </div>
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
