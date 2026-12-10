import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, api, errorMessage } from '@/lib/api';
import type { User } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Avatar,
  Button,
  CardSkeleton,
  ErrorState,
  StatCard,
  formatDate,
  formatDateTime,
} from '@/components/ui';

interface ProfileResponse {
  user: User;
}

interface SessionRow {
  id: string;
  user_agent: string | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
}

interface SessionsResponse {
  sessions: SessionRow[];
}

function sessionState(row: SessionRow): { label: string; cls: string } {
  if (row.revoked_at) return { label: 'Signed out', cls: 'badge-neutral' };
  if (new Date(row.expires_at).getTime() < Date.now()) return { label: 'Expired', cls: 'badge-neutral' };
  return { label: 'Active', cls: 'badge-good' };
}

function deviceName(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser =
    /edg\//i.test(ua) ? 'Edge'
    : /chrome\//i.test(ua) ? 'Chrome'
    : /safari\//i.test(ua) && !/chrome/i.test(ua) ? 'Safari'
    : /firefox\//i.test(ua) ? 'Firefox'
    : 'Browser';
  const os =
    /windows/i.test(ua) ? 'Windows'
    : /mac os/i.test(ua) ? 'macOS'
    : /android/i.test(ua) ? 'Android'
    : /iphone|ipad|ios/i.test(ua) ? 'iOS'
    : /linux/i.test(ua) ? 'Linux'
    : 'Unknown OS';
  return `${browser} on ${os}`;
}

export default function ProfilePage() {
  useTitle('Profile');
  const { user, setUser } = useAuth();
  const toast = useToast();

  const profileQuery = useAsync<ProfileResponse>(
    (signal) => api.get<ProfileResponse>('/api/v1/profile', { signal }),
    [],
  );
  const sessionsQuery = useAsync<SessionsResponse>(
    (signal) => api.get<SessionsResponse>('/api/v1/profile/sessions', { signal }),
    [],
  );

  const [displayName, setDisplayName] = useState('');
  const [institution, setInstitution] = useState('');
  const [bio, setBio] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  // Seed the form from the account whenever the user object changes (sign-in,
  // refresh). Comparing during render is React's documented alternative to a
  // synchronous setState inside an effect.
  const [seededUser, setSeededUser] = useState<typeof user>(null);
  if (user !== seededUser) {
    setSeededUser(user);
    if (user) {
      setDisplayName(user.displayName);
      setInstitution(user.institution ?? '');
      setBio(user.bio ?? '');
    }
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    if (displayName.trim().length < 2) errs['displayName'] = 'Tell us at least 2 characters.';
    else if (displayName.trim().length > 60) errs['displayName'] = 'Names are capped at 60 characters.';
    if (institution.trim().length > 120) errs['institution'] = 'Capped at 120 characters.';
    if (bio.trim().length > 300) errs['bio'] = 'Bios are capped at 300 characters.';
    setErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSaving(true);
    try {
      const res = await api.patch<ProfileResponse>('/api/v1/profile', {
        displayName: displayName.trim(),
        institution: institution.trim(),
        bio: bio.trim(),
      });
      setUser(res.user);
      toast.success('Profile updated.');
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fieldErrors);
      }
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  /* Pull fresh reputation/stats from GET /profile into the auth context. */
  useEffect(() => {
    const fresh = profileQuery.data?.user;
    if (!fresh) return;
    const stale =
      !user ||
      fresh.displayName !== user.displayName ||
      fresh.institution !== user.institution ||
      fresh.bio !== user.bio ||
      fresh.emailVerified !== user.emailVerified ||
      fresh.reputation !== user.reputation ||
      fresh.stats.lostReports !== user.stats.lostReports ||
      fresh.stats.foundReports !== user.stats.foundReports ||
      fresh.stats.recoveries !== user.stats.recoveries ||
      fresh.stats.claimsFiled !== user.stats.claimsFiled;
    if (stale) setUser(fresh);
  }, [profileQuery.data, user, setUser]);

  const sessions = sessionsQuery.data?.sessions ?? [];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">Profile</h1>
        <p className="mt-1 text-sm text-haze-600">
          How you appear to other people on TraceBack. Contact details are never shown — only your display name
          and reputation.
        </p>
      </header>

      {/* Identity card */}
      <section className="card p-4 sm:p-5" aria-labelledby="identity-heading">
        <div className="flex flex-wrap items-start gap-4">
          <Avatar name={user?.displayName ?? '?'} size={64} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id="identity-heading" className="font-display text-lg font-bold text-ink-900">
                {user?.displayName}
              </h2>
              <span className="badge badge-signal">{user?.reputationGrade}</span>
              {user?.role === 'admin' || user?.role === 'moderator' ? (
                <span className="badge badge-alert">{user.role}</span>
              ) : null}
              <span className={user?.emailVerified ? 'badge badge-good' : 'badge badge-alert'}>
                {user?.emailVerified ? 'Email verified' : 'Email not verified'}
              </span>
            </div>
            <p className="mt-1 text-sm text-haze-600">{user?.email}</p>
            {user?.institution ? <p className="text-sm text-haze-600">{user.institution}</p> : null}
            {user?.bio ? <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-800">{user.bio}</p> : null}
            <p className="mt-2 text-xs text-haze-500">Member since {formatDate(user?.createdAt)}</p>
          </div>
          <div className="shrink-0 rounded-xl border border-haze-200 bg-haze-50 px-4 py-3 text-center">
            <p className="font-display text-2xl font-bold text-ink-900">{user?.reputation ?? '—'}</p>
            <p className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">Reputation</p>
            <p className="mt-1 max-w-[10rem] text-[10px] leading-tight text-haze-500">
              Earned from verified returns and moderated outcomes — never for posting.
            </p>
          </div>
        </div>
      </section>

      {/* Stats */}
      <section aria-labelledby="stats-heading">
        <h2 id="stats-heading" className="panel-title">
          Your numbers
        </h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Lost reports" value={user?.stats.lostReports ?? '—'} />
          <StatCard label="Found reports" value={user?.stats.foundReports ?? '—'} />
          <StatCard label="Recoveries" value={user?.stats.recoveries ?? '—'} tone="good" />
          <StatCard label="Claims filed" value={user?.stats.claimsFiled ?? '—'} tone="signal" />
        </div>
      </section>

      {/* Edit form */}
      <section aria-labelledby="edit-heading" className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="edit-heading" className="panel-title">
            Edit profile
          </h2>
          <Link to="/settings" className="text-xs font-semibold text-signal-600 hover:text-signal-700">
            Password &amp; security live in Settings →
          </Link>
        </div>

        <form onSubmit={saveProfile} noValidate className="mt-3 space-y-4">
          <div className="field">
            <label className="label" htmlFor="profile-name">
              Display name<span className="ml-0.5 text-flag-500">*</span>
            </label>
            <input
              id="profile-name"
              className="input"
              value={displayName}
              maxLength={60}
              onChange={(e) => setDisplayName(e.target.value)}
              aria-invalid={Boolean(errors['displayName'])}
              disabled={saving}
            />
            {errors['displayName'] ? (
              <p className="error-text" role="alert">
                {errors['displayName']}
              </p>
            ) : (
              <p className="hint">2–60 characters. This is the only name other users see.</p>
            )}
          </div>

          <div className="field">
            <label className="label" htmlFor="profile-institution">
              Institution<span className="ml-1 text-haze-400">(optional)</span>
            </label>
            <input
              id="profile-institution"
              className="input"
              value={institution}
              maxLength={120}
              onChange={(e) => setInstitution(e.target.value)}
              aria-invalid={Boolean(errors['institution'])}
              disabled={saving}
              placeholder="e.g. Northbridge University"
            />
            {errors['institution'] ? (
              <p className="error-text" role="alert">
                {errors['institution']}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label className="label" htmlFor="profile-bio">
              Bio<span className="ml-1 text-haze-400">(optional)</span>
            </label>
            <textarea
              id="profile-bio"
              className="textarea"
              value={bio}
              maxLength={300}
              rows={3}
              onChange={(e) => setBio(e.target.value)}
              aria-invalid={Boolean(errors['bio'])}
              disabled={saving}
              placeholder="A line about how you use TraceBack — no contact details, please."
            />
            <p className={errors['bio'] ? 'error-text' : 'hint'} role={errors['bio'] ? 'alert' : undefined}>
              {errors['bio'] ?? `${bio.length}/300 characters`}
            </p>
          </div>

          <div>
            <Button type="submit" variant="primary" loading={saving}>
              Save profile
            </Button>
          </div>
        </form>
      </section>

      {/* Sessions */}
      <section aria-labelledby="sessions-heading" className="card p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sessions-heading" className="panel-title">
            Signed-in devices
          </h2>
          <Link to="/settings" className="text-xs font-semibold text-signal-600 hover:text-signal-700">
            Sign out everywhere →
          </Link>
        </div>

        {sessionsQuery.loading && !sessionsQuery.data ? (
          <div className="mt-3 space-y-2">
            <CardSkeleton rows={2} />
          </div>
        ) : sessionsQuery.error ? (
          <div className="mt-3">
            <ErrorState
              message={sessionsQuery.error}
              onRetry={sessionsQuery.reload}
              title="Sessions could not load"
            />
          </div>
        ) : sessions.length === 0 ? (
          <p className="mt-3 text-sm text-haze-600">No sessions recorded.</p>
        ) : (
          <ul className="mt-3 divide-y divide-haze-200">
            {sessions.map((row) => {
              const state = sessionState(row);
              return (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink-900">{deviceName(row.user_agent)}</p>
                    <p className="truncate text-xs text-haze-500" title={row.user_agent ?? ''}>
                      Started {formatDateTime(row.created_at)} · expires {formatDateTime(row.expires_at)}
                    </p>
                  </div>
                  <span className={state.cls}>{state.label}</span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
