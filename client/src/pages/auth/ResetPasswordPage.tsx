import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '@/lib/api';
import { useAction, useTitle } from '@/lib/hooks';
import { Brand } from '@/components/chrome';
import { Button, TextInput } from '@/components/ui';

interface FormState {
  password: string;
  confirm: string;
}

type FormErrors = Partial<Record<keyof FormState, string>>;

/** Same rules as the server (`auth.schemas.ts`). */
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
  const failed = passwordRules(form.password).find((r) => !r.ok);
  if (failed) errors.password = `Password needs: ${failed.text.toLowerCase()}.`;
  else if (form.password.length > 200) errors.password = 'Passwords are capped at 200 characters.';
  if (form.confirm !== form.password) errors.confirm = 'Both passwords must match.';
  return errors;
}

export default function ResetPasswordPage() {
  useTitle('Choose a new password');
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') ?? '';

  const [form, setForm] = useState<FormState>({ password: '', confirm: '' });
  const [errors, setErrors] = useState<FormErrors>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [done, setDone] = useState(false);

  const action = useAction(async () => {
    setFieldErrors({});
    try {
      await api.post<{ reset: boolean }>('/api/v1/auth/reset-password', {
        token,
        password: form.password,
      });
      return true;
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      throw err;
    }
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    void action.run().then((result) => {
      if (result === true) setDone(true);
    });
  };

  /* No token in the URL — nothing can be reset. */
  if (!token) {
    return (
      <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
        <div className="w-full max-w-md animate-rise">
          <div className="card p-6 text-center sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-flag-100 text-flag-500">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v5M12 16.5h.01" />
              </svg>
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-900">
              That link is incomplete
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-haze-600">
              This page needs the reset token from your email. Open the link we sent you, or
              request a fresh one.
            </p>
            <div className="mt-5 flex flex-col gap-2">
              <Button variant="primary" to="/forgot-password">
                Request a new link
              </Button>
              <Button to="/signin">Back to sign in</Button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (done) {
    return (
      <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
        <div className="w-full max-w-md animate-rise">
          <div className="card p-6 text-center sm:p-8">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-recover-100 text-recover-600">
              <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
                <path d="m5 13 4 4L19 7" />
              </svg>
            </div>
            <h1 className="mt-4 font-display text-2xl font-bold tracking-tight text-ink-900">
              Password updated
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-haze-600">
              Your new password is active and every other session was signed out for safety.
            </p>
            <Button variant="primary" className="mt-5 w-full" to="/signin">
              Sign in
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const rules = passwordRules(form.password);

  return (
    <div className="container-page flex min-h-[72vh] items-center justify-center py-10">
      <div className="w-full max-w-md animate-rise">
        <div className="card p-6 sm:p-8">
          <div className="flex justify-center">
            <Brand />
          </div>

          <h1 className="mt-5 text-center font-display text-2xl font-bold tracking-tight text-ink-900">
            Choose a new password
          </h1>
          <p className="mt-1.5 text-center text-sm text-haze-600">
            This link works once. Pick something you have not used before.
          </p>

          <form className="mt-6 space-y-4" onSubmit={onSubmit} noValidate>
            <div className="field">
              <label className="label" htmlFor="reset-password">
                New password<span className="ml-0.5 text-flag-500">*</span>
              </label>
              <input
                id="reset-password"
                name="password"
                type="password"
                autoComplete="new-password"
                className="input"
                aria-invalid={Boolean(errors.password ?? fieldErrors['password'])}
                aria-describedby="reset-password-rules"
                value={form.password}
                onChange={(e) => {
                  setForm((prev) => ({ ...prev, password: e.target.value }));
                  setErrors((prev) => ({ ...prev, password: undefined }));
                }}
              />
              <ul id="reset-password-rules" className="mt-1 grid grid-cols-1 gap-1 sm:grid-cols-2">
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
              {errors.password ?? fieldErrors['password'] ? (
                <p className="error-text" role="alert">
                  {errors.password ?? fieldErrors['password']}
                </p>
              ) : null}
            </div>

            <TextInput
              label="Confirm new password"
              required
              type="password"
              name="confirmPassword"
              autoComplete="new-password"
              value={form.confirm}
              error={errors.confirm}
              onChange={(e) => {
                setForm((prev) => ({ ...prev, confirm: e.target.value }));
                setErrors((prev) => ({ ...prev, confirm: undefined }));
              }}
            />

            {action.error ? (
              <p className="error-text" role="alert">
                {action.error}
              </p>
            ) : null}

            <Button variant="primary" type="submit" className="w-full" loading={action.pending}>
              Set new password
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
