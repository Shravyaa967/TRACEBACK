import { useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useAction, useAsync, useTitle } from '@/lib/hooks';
import { Button, Field, Select, StatusBadge, TextArea, TextInput, TypeBadge } from '@/components/ui';
import type { Category, Report } from '@/lib/types';

/**
 * `/quick-report` — file a report with no account (CHG-012).
 *
 * Everything beyond the essentials is optional: the form asks for what the
 * owner of the item actually needs to recognise it, plus an optional contact
 * email for claim notifications. The recovery code shown on success is the
 * only credential — it is never stored in a recoverable form.
 */

const GUEST_SESSION_KEY = 'tb_guest_token';

interface GuestCreateResponse {
  report: Report;
  recoveryCode: string;
}

export default function GuestReportPage() {
  useTitle('Report an item');
  const { user, loading } = useAuth();
  const [params] = useSearchParams();
  const type = params.get('type') === 'lost' ? 'lost' : 'found';

  /* Signed-in users get the full wizard — same destination as before. */
  if (!loading && user) return <Navigate to={`/report/${type}`} replace />;

  return <QuickForm initialType={type} />;
}

function QuickForm({ initialType }: { initialType: 'found' | 'lost' }) {
  const [type, setType] = useState<'found' | 'lost'>(initialType);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categorySlug, setCategorySlug] = useState('');
  const [placeLabel, setPlaceLabel] = useState('');
  const [occurredOn, setOccurredOn] = useState(() => new Date().toISOString().slice(0, 10));
  const [contactEmail, setContactEmail] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [result, setResult] = useState<GuestCreateResponse | null>(null);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  const categoriesQuery = useAsync(
    (signal) => api.get<{ categories: Category[] }>('/api/v1/categories', { signal }),
    [],
  );
  const categories = categoriesQuery.data?.categories ?? [];

  const action = useAction(async () => {
    setFieldErrors({});
    setPhotoNote(null);
    try {
      const created = await api.post<GuestCreateResponse>('/api/v1/reports/guest', {
        type,
        title: title.trim(),
        description: description.trim(),
        placeLabel: placeLabel.trim(),
        occurredAt: new Date(occurredOn).toISOString(),
        occurredPrecision: 'day',
        locationPrecision: 'approx',
        ...(categorySlug ? { categorySlug } : {}),
        ...(contactEmail.trim() ? { contactEmail: contactEmail.trim() } : {}),
      });

      // Mint the report-scoped guest token once: it powers the optional photo
      // upload now and lets the reporter return to /track later without the
      // code (stored only in this tab's sessionStorage). Best-effort — the
      // recovery code still works if this fails.
      let guestToken: string | null = null;
      try {
        const session = await api.post<{ token: string }>('/api/v1/guest/session', {
          code: created.recoveryCode,
        });
        guestToken = session.token;
        sessionStorage.setItem(GUEST_SESSION_KEY, session.token);
      } catch {
        setPhotoNote('The report is live. If you lose your recovery code, you cannot reopen it — copy it now.');
      }

      // Optional photo: the upload route takes the guest bearer token.
      if (photo && guestToken) {
        try {
          const fd = new FormData();
          fd.append('image', photo);
          await api.upload(`/api/v1/reports/${created.report.publicId}/images`, fd, {
            headers: { Authorization: `Bearer ${guestToken}` },
          });
        } catch {
          setPhotoNote('The report is live, but the photo could not be uploaded — you can add it from the track page.');
        }
      } else if (photo && !guestToken) {
        setPhotoNote('The report is live, but the photo could not be uploaded — you can add it from the track page.');
      }

      setResult(created);
      return created;
    } catch (err) {
      if (err instanceof ApiError) setFieldErrors(err.fieldErrors);
      throw err;
    }
  });

  if (result) {
    return <SuccessPanel result={result} photoNote={photoNote} onAgain={() => {
      setResult(null);
      setTitle('');
      setDescription('');
      setContactEmail('');
      setPhoto(null);
      if (photoInput.current) photoInput.current.value = '';
    }} />;
  }

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    void action.run();
  };

  return (
    <div className="container-page max-w-2xl py-10">
      <div className="animate-rise">
        <p className="text-xs font-semibold uppercase tracking-wide text-signal-600">
          No account needed
        </p>
        <h1 className="mt-1 font-display text-3xl font-bold tracking-tight text-ink-900">
          Report an item in 30 seconds
        </h1>
        <p className="mt-2 text-sm text-haze-600">
          Filed publicly right away. You get a recovery code instead of a password — use it
          later to see claims and hand the item back. Your email is never shown.
        </p>

        <form className="card mt-6 space-y-4 p-6" onSubmit={onSubmit} noValidate>
          <div className="flex gap-2" role="group" aria-label="What happened?">
            <button
              type="button"
              onClick={() => setType('found')}
              className={`btn flex-1 ${type === 'found' ? 'btn-signal' : 'btn-ghost'}`}
              aria-pressed={type === 'found'}
            >
              I found something
            </button>
            <button
              type="button"
              onClick={() => setType('lost')}
              className={`btn flex-1 ${type === 'lost' ? 'btn-signal' : 'btn-ghost'}`}
              aria-pressed={type === 'lost'}
            >
              I lost something
            </button>
          </div>

          <TextInput
            label="What is it?"
            required
            name="title"
            placeholder="e.g. Black Sony WH-1000XM4 headphones"
            value={title}
            error={fieldErrors['title']}
            onChange={(e) => setTitle(e.target.value)}
          />

          <TextArea
            label="Describe it"
            required
            rows={3}
            name="description"
            placeholder="One sentence is enough — colour, marks, what's with it."
            value={description}
            error={fieldErrors['description']}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Category"
              required={false}
              value={categorySlug}
              error={fieldErrors['categorySlug']}
              onChange={(e) => setCategorySlug(e.target.value)}
            >
              <option value="">Not sure</option>
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </Select>

            <TextInput
              label="Where?"
              required
              name="placeLabel"
              placeholder="e.g. Campus library, 2nd floor"
              value={placeLabel}
              error={fieldErrors['placeLabel']}
              onChange={(e) => setPlaceLabel(e.target.value)}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextInput
              label="Date"
              required
              type="date"
              name="occurredAt"
              max={new Date().toISOString().slice(0, 10)}
              value={occurredOn}
              error={fieldErrors['occurredAt']}
              onChange={(e) => setOccurredOn(e.target.value)}
            />
            <TextInput
              label="Email for claim alerts"
              type="email"
              name="contactEmail"
              autoComplete="email"
              placeholder="you@example.com"
              hint="Optional — only used to tell you someone filed a claim."
              value={contactEmail}
              error={fieldErrors['contactEmail']}
              onChange={(e) => setContactEmail(e.target.value)}
            />
          </div>

          <Field label="Photo" hint="Optional, but it doubles your chances.">
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              className="input"
              onChange={(e) => setPhoto(e.target.files?.[0] ?? null)}
            />
          </Field>

          {action.error ? (
            <p className="error-text" role="alert">
              {action.error}
            </p>
          ) : null}

          <Button variant="primary" type="submit" className="w-full" loading={action.pending}>
            Publish report
          </Button>

          <p className="text-center text-xs text-haze-500">
            Already have an account?{' '}
            <Link to="/signin" className="font-medium text-signal-600 hover:text-signal-700">
              Sign in
            </Link>{' '}
            to use the full report wizard.
          </p>
        </form>
      </div>
    </div>
  );
}

function SuccessPanel({
  result,
  photoNote,
  onAgain,
}: {
  result: GuestCreateResponse;
  photoNote: string | null;
  onAgain: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(result.recoveryCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — the code is selectable on screen */
    }
  };

  return (
    <div className="container-page max-w-2xl py-10">
      <div className="animate-rise card p-6 sm:p-8">
        <div className="flex items-center gap-2">
          <TypeBadge type={result.report.type} />
          <StatusBadge status={result.report.status} />
        </div>
        <h1 className="mt-3 font-display text-2xl font-bold tracking-tight text-ink-900">
          Your report is live
        </h1>
        <p className="mt-1 text-sm text-haze-600">
          “{result.report.title}” is now public and searchable. {photoNote ?? ''}
        </p>

        <div className="mt-6 rounded-2xl border-2 border-signal-300 bg-signal-50 p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-signal-700">
            Your recovery code — save it now
          </p>
          <p className="mt-2 break-all font-mono text-xl font-bold tracking-wider text-ink-900 sm:text-2xl">
            {result.recoveryCode}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Button variant="signal" size="sm" onClick={() => void copy()}>
              {copied ? 'Copied ✓' : 'Copy code'}
            </Button>
            <Link to="/track" className="btn btn-ghost btn-sm">
              Track this report
            </Link>
            <Link to={`/reports/${result.report.publicId}`} className="btn btn-ghost btn-sm">
              View report
            </Link>
          </div>
          <p className="mt-3 text-xs text-signal-800">
            Nobody — not even TraceBack — can link this report to you without this code, and it
            cannot be recovered if lost. Consider pasting it into a note only you can read.
          </p>
        </div>

        <div className="mt-5 flex items-center justify-between gap-3 border-t border-haze-100 pt-4">
          <p className="text-sm text-haze-500">Found something else later?</p>
          <Button size="sm" onClick={onAgain}>
            Report another item
          </Button>
        </div>
      </div>
    </div>
  );
}
