import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { BellRing, Lock, ShieldCheck } from 'lucide-react';
import { ApiError, api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import { Button, ConfirmDialog } from '@/components/ui';

function passwordProblem(pw: string): string | null {
  if (pw.length < 10) return 'Use at least 10 characters.';
  if (pw.length > 200) return 'Passwords are capped at 200 characters.';
  if (!/[a-z]/.test(pw)) return 'Include at least one lowercase letter.';
  if (!/[A-Z]/.test(pw)) return 'Include at least one uppercase letter.';
  if (!/[0-9]/.test(pw)) return 'Include at least one number.';
  return null;
}

export default function SettingsPage() {
  useTitle('Settings');
  const navigate = useNavigate();
  const { user, refreshUser, setUser } = useAuth();
  const toast = useToast();

  /* Change password */
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [pwPending, setPwPending] = useState(false);

  /* Email verification */
  const [resendPending, setResendPending] = useState(false);

  /* Sign out everywhere */
  const [logoutAllOpen, setLogoutAllOpen] = useState(false);
  const [logoutAllPending, setLogoutAllPending] = useState(false);

  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    if (!currentPassword) errs['currentPassword'] = 'Enter your current password.';
    const problem = passwordProblem(newPassword);
    if (problem) errs['newPassword'] = problem;
    if (confirmPassword !== newPassword) errs['confirmPassword'] = 'The two passwords do not match.';
    setPwErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setPwPending(true);
    try {
      await api.post('/api/v1/auth/change-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success('Password changed — please sign in again.');
      const stillSignedIn = await refreshUser();
      if (!stillSignedIn) navigate('/signin', { replace: true });
    } catch (err) {
      if (err instanceof ApiError) setPwErrors(err.fieldErrors);
      toast.error(errorMessage(err));
    } finally {
      setPwPending(false);
    }
  }

  async function resendVerification() {
    setResendPending(true);
    try {
      await api.post('/api/v1/auth/resend-verification', {});
      toast.success('Verification email sent — check your inbox.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setResendPending(false);
    }
  }

  async function signOutEverywhere() {
    setLogoutAllPending(true);
    try {
      await api.post('/api/v1/auth/logout-all', {});
      setUser(null);
      toast.success('Signed out on every device.');
      navigate('/signin', { replace: true });
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setLogoutAllPending(false);
      setLogoutAllOpen(false);
    }
  }

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Settings</h1>
        <p className="mt-1 text-sm text-haze-600">
          Security and account controls. Everything here talks to the real auth endpoints — nothing is stored
          only in your browser.
        </p>
      </header>

      {/* Change password */}
      <section aria-labelledby="password-heading" className="card p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <Lock size={17} className="text-haze-500" aria-hidden="true" />
          <h2 id="password-heading" className="panel-title">
            Change password
          </h2>
        </div>
        <p className="mt-1 text-sm text-haze-600">
          Changing your password signs you out everywhere — you will be asked to sign in again.
        </p>

        <form onSubmit={changePassword} noValidate className="mt-3 max-w-md space-y-4">
          <div className="field">
            <label className="label" htmlFor="current-password">
              Current password<span className="ml-0.5 text-flag-500">*</span>
            </label>
            <input
              id="current-password"
              type="password"
              className="input"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              aria-invalid={Boolean(pwErrors['currentPassword'])}
              disabled={pwPending}
            />
            {pwErrors['currentPassword'] ? (
              <p className="error-text" role="alert">
                {pwErrors['currentPassword']}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="label" htmlFor="new-password">
              New password<span className="ml-0.5 text-flag-500">*</span>
            </label>
            <input
              id="new-password"
              type="password"
              className="input"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              aria-invalid={Boolean(pwErrors['newPassword'])}
              disabled={pwPending}
            />
            {pwErrors['newPassword'] ? (
              <p className="error-text" role="alert">
                {pwErrors['newPassword']}
              </p>
            ) : (
              <p className="hint">At least 10 characters with an uppercase letter, a lowercase letter and a number.</p>
            )}
          </div>

          <div className="field">
            <label className="label" htmlFor="confirm-password">
              Confirm new password<span className="ml-0.5 text-flag-500">*</span>
            </label>
            <input
              id="confirm-password"
              type="password"
              className="input"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              aria-invalid={Boolean(pwErrors['confirmPassword'])}
              disabled={pwPending}
            />
            {pwErrors['confirmPassword'] ? (
              <p className="error-text" role="alert">
                {pwErrors['confirmPassword']}
              </p>
            ) : null}
          </div>

          <div>
            <Button type="submit" variant="primary" loading={pwPending}>
              Change password
            </Button>
          </div>
        </form>
      </section>

      {/* Email verification */}
      <section aria-labelledby="verify-heading" className="card p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <ShieldCheck size={17} className="text-haze-500" aria-hidden="true" />
          <h2 id="verify-heading" className="panel-title">
            Email verification
          </h2>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <span className={user?.emailVerified ? 'badge badge-good' : 'badge badge-alert'}>
            {user?.emailVerified ? 'Verified' : 'Not verified'}
          </span>
          <p className="min-w-0 flex-1 text-sm text-haze-600">
            {user?.emailVerified
              ? `${user.email} is verified. Verification increases trust when you file claims.`
              : `We sent a confirmation link to ${user?.email ?? 'your address'}. Verifying increases trust when you file claims — you can keep posting without it.`}
          </p>
          {user && !user.emailVerified ? (
            <Button size="sm" loading={resendPending} onClick={() => void resendVerification()}>
              Resend email
            </Button>
          ) : null}
        </div>
      </section>

      {/* Notification preferences — honest note, no fake toggles */}
      <section aria-labelledby="notifications-heading" className="card p-4 sm:p-5">
        <div className="flex items-center gap-2">
          <BellRing size={17} className="text-haze-500" aria-hidden="true" />
          <h2 id="notifications-heading" className="panel-title">
            Notification preferences
          </h2>
        </div>
        <p className="mt-2 rounded-xl border border-haze-200 bg-haze-50 px-3.5 py-3 text-sm leading-relaxed text-haze-600">
          Per-category notification preferences are not yet wired to a server endpoint in this build, so there
          are no toggles here — a toggle that does not save anything would be worse than none. You can review
          everything that has been sent on the{' '}
          <Link to="/notifications" className="font-semibold text-signal-600 underline underline-offset-2">
            notifications page
          </Link>
          .
        </p>
      </section>

      {/* Sessions / sign out everywhere */}
      <section aria-labelledby="sessions-heading" className="card p-4 sm:p-5">
        <h2 id="sessions-heading" className="panel-title">
          Active sessions
        </h2>
        <p className="mt-1 text-sm text-haze-600">
          Sign out on every device you have used — useful if you think someone else has access to your account.
        </p>
        <div className="mt-3">
          <Button variant="danger" onClick={() => setLogoutAllOpen(true)}>
            Sign out everywhere
          </Button>
        </div>
      </section>

      {/* Privacy */}
      <section aria-labelledby="privacy-heading" className="card p-4 sm:p-5">
        <h2 id="privacy-heading" className="panel-title">
          Privacy controls
        </h2>
        <p className="mt-1 text-sm text-haze-600">
          Precise coordinates stay with you; everyone else sees a rounded location. Nothing on TraceBack ever
          exposes your email or phone number.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" to="/privacy">
            Read the privacy policy
          </Button>
          <Button size="sm" to="/how-it-works">
            How verification works
          </Button>
        </div>
      </section>

      <ConfirmDialog
        open={logoutAllOpen}
        title="Sign out everywhere?"
        message="This ends every active session, including this one. You will need your password to sign back in."
        confirmLabel="Sign out everywhere"
        tone="danger"
        loading={logoutAllPending}
        onConfirm={() => void signOutEverywhere()}
        onCancel={() => setLogoutAllOpen(false)}
      />
    </div>
  );
}
