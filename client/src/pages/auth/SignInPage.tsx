import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useTitle } from '@/lib/hooks';
import { Brand } from '@/components/chrome';
import { Button, TextInput } from '@/components/ui';

/** Only same-origin paths may be used as a post-sign-in destination. */
function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  return raw;
}

export default function SignInPage() {
  useTitle('Sign in');
  const { signIn, user, loading } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const next = safeNext(searchParams.get('next'));

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  /* Already signed in (or just signed in) → go where the user was headed. */
  useEffect(() => {
    if (!loading && user) navigate(next, { replace: true });
  }, [loading, user, next, navigate]);

  const action = useAction(async () => {
    setFieldErrors({});
    try {
      return await signIn(email, password);
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      throw err;
    }
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void action.run().then((signedIn) => {
      if (signedIn) navigate(next, { replace: true });
    });
  };

  return (
    <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
      <div className="w-full max-w-md animate-rise">
        <div className="card p-6 sm:p-8">
          <div className="flex justify-center">
            <Brand />
          </div>

          <h1 className="mt-5 text-center font-display text-2xl font-bold tracking-tight text-ink-900">
            Welcome back
          </h1>
          <p className="mt-1.5 text-center text-sm text-haze-600">
            Sign in to file reports, claim items and message other users.
          </p>

          <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
            <TextInput
              label="Email"
              required
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              error={fieldErrors['email']}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextInput
              label="Password"
              required
              type="password"
              name="password"
              autoComplete="current-password"
              value={password}
              error={fieldErrors['password']}
              onChange={(e) => setPassword(e.target.value)}
            />

            {action.error ? (
              <p className="error-text" role="alert">
                {action.error}
              </p>
            ) : null}

            <Button variant="primary" type="submit" className="w-full" loading={action.pending}>
              Sign in
            </Button>
          </form>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-haze-100 pt-4 text-sm">
            <Link
              to="/forgot-password"
              className="font-medium text-signal-600 hover:text-signal-700"
            >
              Forgot password?
            </Link>
            <Link
              to={`/register?next=${encodeURIComponent(next)}`}
              className="font-medium text-ink-800 hover:text-ink-950"
            >
              Create an account
            </Link>
          </div>
        </div>

          <p className="mt-4 text-center text-xs text-haze-500">
            In a hurry?{' '}
            <Link to="/quick-report" className="font-medium text-signal-600 hover:text-signal-700">
              Report an item in 30 seconds — no account needed
            </Link>
          </p>
          <p className="mt-2 text-center text-xs text-haze-500">
            Reports stay public, your contact details never are.
          </p>
      </div>
    </div>
  );
}
