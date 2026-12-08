import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api } from '@/lib/api';
import { useAction, useTitle } from '@/lib/hooks';
import { Brand } from '@/components/chrome';
import { Button, TextInput } from '@/components/ui';

export default function ForgotPasswordPage() {
  useTitle('Reset your password');
  const [email, setEmail] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [sent, setSent] = useState(false);

  const action = useAction(async () => {
    setFieldErrors({});
    try {
      await api.post<{ sent: boolean }>('/api/v1/auth/forgot-password', { email: email.trim() });
      return true;
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      throw err;
    }
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!email.trim()) {
      setFieldErrors({ email: 'Enter the address you signed up with.' });
      return;
    }
    void action.run().then((result) => {
      if (result === true) setSent(true);
    });
  };

  if (sent) {
    return (
      <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
        <div className="w-full max-w-md animate-rise">
          <div className="card p-6 text-center sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-signal-100 text-signal-600">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 6h16v12H4z" />
                <path d="m4 7 8 6 8-6" />
              </svg>
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-900">
              Check your inbox
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-haze-600">
              If an account exists for that address, a reset link has been sent. The link expires
              in 30 minutes and can be used once.
            </p>
            <p className="mt-3 rounded-xl border border-haze-200 bg-haze-50 p-3 text-left text-xs leading-relaxed text-haze-600">
              We send the same answer whether or not the address is registered, so this page never
              reveals who has an account. In development the server prints the link to its console
              instead of delivering mail.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <Button variant="primary" to="/signin">
                Back to sign in
              </Button>
              <Button onClick={() => setSent(false)}>Use a different address</Button>
            </div>
          </div>
          <p className="mt-4 text-center text-sm text-haze-600">
            Remembered it?{' '}
            <Link to="/signin" className="font-medium text-signal-600 hover:text-signal-700">
              Sign in
            </Link>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
      <div className="w-full max-w-md animate-rise">
        <div className="card p-6 sm:p-8">
          <div className="flex justify-center">
            <Brand />
          </div>

          <h1 className="mt-5 text-center font-display text-2xl font-bold tracking-tight text-ink-900">
            Reset your password
          </h1>
          <p className="mt-1.5 text-center text-sm text-haze-600">
            Enter your email and we will send a one-time link to set a new password.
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

            {action.error ? (
              <p className="error-text" role="alert">
                {action.error}
              </p>
            ) : null}

            <Button variant="primary" type="submit" className="w-full" loading={action.pending}>
              Send reset link
            </Button>
          </form>

          <div className="mt-5 border-t border-haze-100 pt-4 text-center text-sm text-haze-600">
            <Link to="/signin" className="font-medium text-signal-600 hover:text-signal-700">
              Back to sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
