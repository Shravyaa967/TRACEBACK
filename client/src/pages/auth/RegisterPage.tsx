import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { useAction, useTitle } from '@/lib/hooks';
import { Brand } from '@/components/chrome';
import { Button, TextInput } from '@/components/ui';

function safeNext(raw: string | null): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  return raw;
}

interface FormState {
  displayName: string;
  email: string;
  institution: string;
  password: string;
  confirm: string;
}

type FormErrors = Partial<Record<keyof FormState, string>>;

/** Mirrors the server rules in `auth.schemas.ts` exactly. */
function passwordRules(password: string): Array<{ ok: boolean; text: string }> {
  return [
    { ok: password.length >= 10, text: 'At least 10 characters' },
    { ok: /[A-Z]/.test(password), text: 'One uppercase letter' },
    { ok: /[a-z]/.test(password), text: 'One lowercase letter' },
    { ok: /[0-9]/.test(password), text: 'One number' },
  ];
}

function validate(form: FormState): FormErrors {
  const errors: FormErrors = {};
  if (form.displayName.trim().length < 2) errors.displayName = 'Tell us at least 2 characters.';
  else if (form.displayName.trim().length > 60) errors.displayName = 'Names are capped at 60 characters.';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.email.trim())) errors.email = 'Enter a valid email address.';
  if (form.institution.length > 120) errors.institution = 'Keep it under 120 characters.';
  const rules = passwordRules(form.password);
  const failed = rules.find((r) => !r.ok);
  if (failed) errors.password = `Password needs: ${failed.text.toLowerCase()}.`;
  else if (form.password.length > 200) errors.password = 'Passwords are capped at 200 characters.';
  if (form.confirm !== form.password) errors.confirm = 'Both passwords must match.';
  return errors;
}

export default function RegisterPage() {
  useTitle('Create account');
  const { register } = useAuth();
  const [searchParams] = useSearchParams();
  const next = safeNext(searchParams.get('next'));

  const [form, setForm] = useState<FormState>({
    displayName: '',
    email: '',
    institution: '',
    password: '',
    confirm: '',
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [completed, setCompleted] = useState(false);

  const action = useAction(async () => {
    await register({
      displayName: form.displayName.trim(),
      email: form.email.trim(),
      password: form.password,
      ...(form.institution.trim() ? { institution: form.institution.trim() } : {}),
    });
    return true;
  });

  const patch = (key: keyof FormState) => (value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const nextErrors = { ...prev };
      delete nextErrors[key];
      return nextErrors;
    });
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    void action.run().then((result) => {
      if (result === true) setCompleted(true);
    });
  };

  const rules = passwordRules(form.password);

  if (completed) {
    return (
      <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
        <div className="w-full max-w-md animate-rise">
          <div className="card p-6 text-center sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-recover-100 text-recover-600">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M4 6h16v12H4z" />
                <path d="m4 7 8 6 8-6" />
              </svg>
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-900">
              Check your email
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-haze-600">
              We sent a confirmation link to{' '}
              <strong className="font-semibold text-ink-800">{form.email.trim()}</strong>. It
              expires in 24 hours — open it to verify your address.
            </p>
            <p className="mt-3 rounded-xl border border-haze-200 bg-haze-50 p-3 text-left text-xs leading-relaxed text-haze-600">
              Your account has been created, but you are not signed in yet. In development the
              server prints the confirmation link to its console instead of delivering mail, so ask
              whoever is running TraceBack if nothing arrives.
            </p>
            <Button
              variant="primary"
              className="mt-5 w-full"
              to={`/signin?next=${encodeURIComponent(next)}`}
            >
              Continue to sign in
            </Button>
          </div>
          <p className="mt-4 text-center text-sm text-haze-600">
            Wrong address?{' '}
            <Link
              to="/register"
              className="font-medium text-signal-600 hover:text-signal-700"
              onClick={() => setCompleted(false)}
            >
              Start over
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
            Create your account
          </h1>
          <p className="mt-1.5 text-center text-sm text-haze-600">
            Free, no card, and your contact details stay private.
          </p>

          <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
            <TextInput
              label="Display name"
              required
              name="displayName"
              autoComplete="nickname"
              placeholder="How other users will see you"
              value={form.displayName}
              error={errors.displayName}
              onChange={(e) => patch('displayName')(e.target.value)}
            />
            <TextInput
              label="Email"
              required
              type="email"
              name="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={form.email}
              error={errors.email}
              onChange={(e) => patch('email')(e.target.value)}
            />
            <TextInput
              label="Institution"
              name="institution"
              autoComplete="organization"
              hint="Optional — a school, company or venue you want shown on your reports."
              placeholder="e.g. Central Library"
              value={form.institution}
              error={errors.institution}
              onChange={(e) => patch('institution')(e.target.value)}
            />
            <div className="field">
              <label className="label" htmlFor="register-password">
                Password<span className="ml-0.5 text-flag-500">*</span>
              </label>
              <input
                id="register-password"
                name="password"
                type="password"
                autoComplete="new-password"
                className="input"
                aria-invalid={Boolean(errors.password)}
                aria-describedby="register-password-rules"
                value={form.password}
                onChange={(e) => patch('password')(e.target.value)}
              />
              <ul
                id="register-password-rules"
                className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2"
              >
                {rules.map((rule) => (
                  <li
                    key={rule.text}
                    className={`flex items-center gap-1.5 text-xs ${
                      rule.ok ? 'text-recover-600' : 'text-haze-500'
                    }`}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      aria-hidden="true"
                    >
                      <path d="m5 13 4 4L19 7" />
                    </svg>
                    {rule.text}
                  </li>
                ))}
              </ul>
              {errors.password ? (
                <p className="error-text" role="alert">
                  {errors.password}
                </p>
              ) : null}
            </div>
            <TextInput
              label="Confirm password"
              required
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              value={form.confirm}
              error={errors.confirm}
              onChange={(e) => patch('confirm')(e.target.value)}
            />

            {action.error ? (
              <p className="error-text" role="alert">
                {action.error}
              </p>
            ) : null}

            <Button variant="primary" type="submit" className="w-full" loading={action.pending}>
              Create account
            </Button>
          </form>

          <div className="mt-5 border-t border-haze-100 pt-4 text-center text-sm text-haze-600">
            Already have an account?{' '}
            <Link
              to={`/signin?next=${encodeURIComponent(next)}`}
              className="font-medium text-signal-600 hover:text-signal-700"
            >
              Sign in
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
