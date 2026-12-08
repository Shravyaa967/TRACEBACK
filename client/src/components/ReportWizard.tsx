import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, ApiError, errorMessage } from '@/lib/api';
import type { Category, Place, Report, ReportImage, ReportType } from '@/lib/types';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  ConfirmDialog,
  ErrorState,
  Field,
  Select,
  Skeleton,
  TextArea,
  TextInput,
} from '@/components/ui';

/* ────────────────────────────── Types ─────────────────────────────── */

type OccurredPrecision = 'minute' | 'hour' | 'day' | 'range';
type LocationPrecision = 'exact' | 'approx' | 'none';
type SignalKind = 'TEXT' | 'CHOICE' | 'NUMBER' | 'DATE' | 'PHOTO_HINT';

interface FormState {
  type: ReportType;
  title: string;
  description: string;
  categorySlug: string;
  color: string;
  brand: string;
  distinctive: string;
  placeMode: 'list' | 'other';
  placeId: string;
  placeLabel: string;
  occurredAt: string; // datetime-local value
  occurredPrecision: OccurredPrecision;
  locationPrecision: LocationPrecision;
  publish: boolean;
}

interface SignalRow {
  key: string;
  question: string;
  kind: SignalKind;
  answer: string;
  hint: string;
  isRequired: boolean;
}

/** Metadata returned by GET /reports/:publicId/signals — never an answer. */
interface SignalMeta {
  id: string;
  question: string;
  kind: SignalKind;
  hint?: string | null;
  isRequired?: boolean;
}

interface ReportDetailResponse {
  report: Report;
  images: ReportImage[];
  isOwner: boolean;
  saved: boolean;
}

interface SignalsResponse {
  signals: SignalMeta[];
}

export type ReportWizardProps =
  | { kind: ReportType; editPublicId?: never }
  | { kind?: never; editPublicId: string };

/* ──────────────────────────── Constants ───────────────────────────── */

const ACCEPTED_IMAGE_TYPES = 'image/jpeg,image/png,image/webp,image/avif';
const ACCEPTED_TYPE_LIST = ['image/jpeg', 'image/png', 'image/webp', 'image/avif'];
const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

const OCCURRED_OPTIONS: Array<{ value: OccurredPrecision; label: string }> = [
  { value: 'minute', label: 'To the minute' },
  { value: 'hour', label: 'To the hour' },
  { value: 'day', label: 'To the day' },
  { value: 'range', label: 'A range of days' },
];

const LOCATION_OPTIONS: Array<{ value: LocationPrecision; label: string }> = [
  { value: 'exact', label: 'Exact spot' },
  { value: 'approx', label: 'Approximate area' },
  { value: 'none', label: 'No precise location' },
];

const SIGNAL_KIND_OPTIONS: Array<{ value: SignalKind; label: string }> = [
  { value: 'TEXT', label: 'Text' },
  { value: 'CHOICE', label: 'Choice' },
  { value: 'NUMBER', label: 'Number' },
  { value: 'DATE', label: 'Date' },
  { value: 'PHOTO_HINT', label: 'Photo hint' },
];

const PRECISION_VALUES: OccurredPrecision[] = ['minute', 'hour', 'day', 'range'];

/* ──────────────────────────── Helpers ─────────────────────────────── */

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** ISO timestamp → value for <input type="datetime-local"> (local time). */
function toLocalInput(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function toIso(local: string): string {
  return new Date(local).toISOString();
}

function normalizePrecision(value: string): OccurredPrecision {
  return (PRECISION_VALUES as string[]).includes(value) ? (value as OccurredPrecision) : 'day';
}

function validateForm(f: FormState, signalRows: SignalRow[]): Record<string, string> {
  const errs: Record<string, string> = {};

  const title = f.title.trim();
  if (title.length < 3) errs['title'] = 'Titles need at least 3 characters.';
  else if (title.length > 120) errs['title'] = 'Titles are capped at 120 characters.';

  const description = f.description.trim();
  if (description.length < 10) errs['description'] = 'Describe the item in at least 10 characters.';
  else if (description.length > 4000) errs['description'] = 'Descriptions are capped at 4000 characters.';

  if (!f.occurredAt) {
    errs['occurredAt'] = 'Tell us when this happened.';
  } else {
    const when = new Date(f.occurredAt);
    if (Number.isNaN(when.getTime())) errs['occurredAt'] = 'Enter a valid date and time.';
    else if (when.getTime() > Date.now()) errs['occurredAt'] = 'The date cannot be in the future.';
  }

  if (f.placeMode === 'list' && !f.placeId) {
    errs['placeId'] = 'Choose a place from the list, or switch to “Other location”.';
  }
  if (f.placeMode === 'other' && f.placeLabel.trim().length < 2) {
    errs['placeLabel'] = 'Describe the location in at least 2 characters.';
  }

  signalRows.forEach((row, i) => {
    const touched =
      row.question.trim().length > 0 || row.answer.trim().length > 0 || row.hint.trim().length > 0;
    if (!touched) return;
    if (row.question.trim().length < 3) {
      errs[`signal.${i}.question`] = 'Questions need at least 3 characters.';
    }
    if (!row.answer.trim()) {
      errs[`signal.${i}.answer`] = 'Add the answer only you would know.';
    }
  });

  return errs;
}

function Section({
  index,
  title,
  description,
  children,
}: {
  index: number;
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <span
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-ink-900 text-xs font-bold text-white"
          aria-hidden="true"
        >
          {index}
        </span>
        <div className="min-w-0">
          <h2 className="panel-title">{title}</h2>
          {description ? <p className="mt-0.5 text-xs leading-relaxed text-haze-500">{description}</p> : null}
        </div>
      </div>
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

/* ─────────────────────────── Wizard ───────────────────────────────── */

export function ReportWizard(props: ReportWizardProps) {
  const navigate = useNavigate();
  const toast = useToast();
  const editPublicId = 'editPublicId' in props ? props.editPublicId : undefined;
  const isEdit = Boolean(editPublicId);
  const initialKind: ReportType = props.kind ?? 'lost';

  useTitle(isEdit ? 'Edit report' : 'New report');

  const [form, setForm] = useState<FormState>({
    type: initialKind,
    title: '',
    description: '',
    categorySlug: '',
    color: '',
    brand: '',
    distinctive: '',
    placeMode: 'list',
    placeId: '',
    placeLabel: '',
    occurredAt: '',
    occurredPrecision: 'day',
    locationPrecision: 'approx',
    publish: true,
  });
  const patchForm = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  const [files, setFiles] = useState<
    Array<{ key: string; file: File; previewUrl: string; status: 'queued' | 'uploading' | 'done' | 'error'; message?: string }>
  >([]);
  const previewUrls = useRef<Set<string>>(new Set());
  const fileSeq = useRef(0);
  const signalSeq = useRef(0);

  const [signalRows, setSignalRows] = useState<SignalRow[]>([]);
  const [existingSignals, setExistingSignals] = useState<SignalMeta[]>([]);
  const [removingSignalId, setRemovingSignalId] = useState<string | null>(null);

  const [existingImages, setExistingImages] = useState<ReportImage[]>([]);
  const [imageToDelete, setImageToDelete] = useState<ReportImage | null>(null);

  /* ── Data ─────────────────────────────────────────────────────────── */

  const categoriesQuery = useAsync(
    (signal) => api.get<{ categories: Category[] }>('/api/v1/categories', { signal }),
    [],
  );
  const placesQuery = useAsync((signal) => api.get<{ places: Place[] }>('/api/v1/places', { signal }), []);

  const reportQuery = useAsync<ReportDetailResponse | null>(
    (signal) =>
      editPublicId
        ? api.get<ReportDetailResponse>(`/api/v1/reports/${editPublicId}`, { signal })
        : Promise.resolve(null),
    [editPublicId],
  );

  const signalsQuery = useAsync<SignalsResponse | null>(
    (signal) =>
      editPublicId
        ? api.get<SignalsResponse>(`/api/v1/reports/${editPublicId}/signals`, { signal })
        : Promise.resolve(null),
    [editPublicId],
  );

  // One empty row to start; up to six.
  useEffect(() => {
    setSignalRows([
      { key: `s${signalSeq.current++}`, question: '', kind: 'TEXT', answer: '', hint: '', isRequired: true },
    ]);
  }, []);

  // Prefill the form when editing.
  useEffect(() => {
    const report = reportQuery.data?.report;
    if (!report) return;
    setForm({
      type: report.type,
      title: report.title,
      description: report.description,
      categorySlug: report.categorySlug ?? '',
      color: report.color ?? '',
      brand: report.brand ?? '',
      distinctive: report.distinctive ?? '',
      placeMode: report.placeId ? 'list' : 'other',
      placeId: report.placeId ?? '',
      placeLabel: report.placeLabel ?? '',
      occurredAt: toLocalInput(report.occurredAt),
      occurredPrecision: normalizePrecision(report.occurredPrecision),
      locationPrecision: report.locationPrecision,
      publish: false,
    });
    setExistingImages(report.images ?? []);
    setErrors({});
  }, [reportQuery.data]);

  // If the stored place is not in the taxonomy, fall back to free text.
  useEffect(() => {
    const places = placesQuery.data?.places;
    if (!places || form.placeMode !== 'list' || !form.placeId) return;
    if (!places.some((p) => p.id === form.placeId)) {
      setForm((f) => ({ ...f, placeMode: 'other', placeId: '' }));
    }
  }, [placesQuery.data, form.placeMode, form.placeId]);

  // Load existing signal metadata (question/hint/kind only — never answers).
  useEffect(() => {
    if (!signalsQuery.data) return;
    setExistingSignals(signalsQuery.data.signals ?? []);
  }, [signalsQuery.data]);

  // Revoke object URLs on unmount.
  useEffect(() => {
    const urls = previewUrls.current;
    return () => {
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, []);

  /* ── Signals editor ───────────────────────────────────────────────── */

  const updateSignalRow = (key: string, patch: Partial<SignalRow>) =>
    setSignalRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const addSignalRow = () =>
    setSignalRows((prev) =>
      prev.length >= 6
        ? prev
        : [...prev, { key: `s${signalSeq.current++}`, question: '', kind: 'TEXT', answer: '', hint: '', isRequired: true }],
    );

  const removeSignalRow = (key: string) =>
    setSignalRows((prev) => (prev.length > 1 ? prev.filter((r) => r.key !== key) : prev));

  async function deleteExistingSignal(signalId: string) {
    if (!editPublicId) return;
    setRemovingSignalId(signalId);
    try {
      await api.del(`/api/v1/reports/${editPublicId}/signals/${signalId}`);
      setExistingSignals((prev) => prev.filter((s) => s.id !== signalId));
      toast.success('Question removed.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemovingSignalId(null);
    }
  }

  /* ── Photos ───────────────────────────────────────────────────────── */

  const photoCapacity = MAX_IMAGES - existingImages.length;

  function onFilesSelected(event: ChangeEvent<HTMLInputElement>) {
    const list = event.target.files;
    if (!list) return;
    const rejected: string[] = [];
    const accepted: typeof files = [];
    for (const file of Array.from(list)) {
      if (files.length + accepted.length >= photoCapacity) {
        rejected.push(`Photo limit reached (${MAX_IMAGES} total).`);
        break;
      }
      if (!ACCEPTED_TYPE_LIST.includes(file.type)) {
        rejected.push(`${file.name}: use JPEG, PNG, WebP or AVIF.`);
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        rejected.push(`${file.name}: larger than 5 MB.`);
        continue;
      }
      const url = URL.createObjectURL(file);
      previewUrls.current.add(url);
      accepted.push({
        key: `f${fileSeq.current++}`,
        file,
        previewUrl: url,
        status: 'queued',
      });
    }
    if (accepted.length) setFiles((prev) => [...prev, ...accepted]);
    if (rejected.length) toast.error(rejected.join(' '));
    event.target.value = '';
  }

  function removePendingFile(key: string) {
    setFiles((prev) => {
      const target = prev.find((f) => f.key === key);
      if (target) {
        URL.revokeObjectURL(target.previewUrl);
        previewUrls.current.delete(target.previewUrl);
      }
      return prev.filter((f) => f.key !== key);
    });
  }

  async function deleteExistingImage(image: ReportImage) {
    if (!editPublicId) return;
    try {
      await api.del(`/api/v1/reports/${editPublicId}/images/${image.id}`);
      setExistingImages((prev) => prev.filter((i) => i.id !== image.id));
      toast.success('Photo removed.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setImageToDelete(null);
    }
  }

  /* ── Submit ───────────────────────────────────────────────────────── */

  function buildPayload(publish: boolean | undefined) {
    const place = form.placeMode === 'list' ? placesQuery.data?.places.find((p) => p.id === form.placeId) : undefined;
    const placeLabel =
      form.placeMode === 'other' ? form.placeLabel.trim() : (place?.name ?? form.placeLabel.trim());
    return {
      type: form.type,
      title: form.title.trim(),
      description: form.description.trim(),
      ...(form.placeMode === 'list' && form.placeId ? { placeId: form.placeId } : {}),
      placeLabel,
      occurredAt: toIso(form.occurredAt),
      occurredPrecision: form.occurredPrecision,
      locationPrecision: form.locationPrecision,
      ...(form.categorySlug ? { categorySlug: form.categorySlug } : {}),
      ...(form.color.trim() ? { color: form.color.trim() } : {}),
      ...(form.brand.trim() ? { brand: form.brand.trim() } : {}),
      ...(form.distinctive.trim() ? { distinctive: form.distinctive.trim() } : {}),
      ...(publish !== undefined ? { publish } : {}),
    };
  }

  /** Upload every queued/failed photo. Returns the number of failures. */
  async function uploadPendingPhotos(publicId: string): Promise<number> {
    let failed = 0;
    for (const item of files) {
      if (item.status === 'done') continue;
      setFiles((prev) => prev.map((f) => (f.key === item.key ? { ...f, status: 'uploading', message: undefined } : f)));
      try {
        const fd = new FormData();
        fd.append('image', item.file);
        await api.upload(`/api/v1/reports/${publicId}/images`, fd);
        setFiles((prev) => prev.map((f) => (f.key === item.key ? { ...f, status: 'done' } : f)));
      } catch (err) {
        failed += 1;
        setFiles((prev) =>
          prev.map((f) => (f.key === item.key ? { ...f, status: 'error', message: errorMessage(err) } : f)),
        );
      }
    }
    return failed;
  }

  async function submitNewSignals(publicId: string): Promise<void> {
    const rows = signalRows.filter((r) => r.question.trim() || r.answer.trim());
    if (rows.length === 0) return;
    await api.post(`/api/v1/reports/${publicId}/signals`, {
      signals: rows.map((r) => ({
        question: r.question.trim(),
        kind: r.kind,
        answer: r.answer.trim(),
        ...(r.hint.trim() ? { hint: r.hint.trim() } : {}),
        isRequired: r.isRequired,
      })),
    });
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clientErrors = validateForm(form, signalRows);
    setErrors(clientErrors);
    if (Object.keys(clientErrors).length > 0) {
      const first = document.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      first?.focus({ preventScroll: true });
      return;
    }

    setSubmitting(true);
    try {
      let publicId: string;
      if (isEdit && editPublicId) {
        await api.patch<{ report: Report }>(`/api/v1/reports/${editPublicId}`, buildPayload(undefined));
        if (form.publish) {
          const report = reportQuery.data?.report;
          if (report?.status === 'DRAFT') {
            await api.post<{ report: Report }>(`/api/v1/reports/${editPublicId}/publish`);
          }
        }
        publicId = editPublicId;
      } else {
        const created = await api.post<{ report: Report }>('/api/v1/reports', buildPayload(form.publish));
        publicId = created.report.publicId;
      }

      const photoFailures = await uploadPendingPhotos(publicId);

      let signalFailure = '';
      try {
        await submitNewSignals(publicId);
      } catch (err) {
        signalFailure = errorMessage(err);
      }

      if (photoFailures > 0 && signalFailure) {
        toast.error(`Report saved, but ${photoFailures} photo(s) and the ownership questions could not be saved: ${signalFailure}`);
      } else if (photoFailures > 0) {
        toast.error(`Report saved, but ${photoFailures} photo(s) failed to upload. Re-open the report to try again.`);
      } else if (signalFailure) {
        toast.error(`Report saved, but the ownership questions could not be saved: ${signalFailure}`);
      } else if (isEdit) {
        toast.success('Report updated.');
      } else if (form.publish) {
        toast.success('Report published — matching is running now.');
      } else {
        toast.success('Draft saved. You can publish it any time from My reports.');
      }

      navigate(`/reports/${publicId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const fieldErrors = err.fieldErrors;
        setErrors(fieldErrors);
        toast.error(
          Object.keys(fieldErrors).length > 0
            ? `${err.message} Check the highlighted fields.`
            : err.message,
        );
      } else {
        toast.error(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  /* ── Render ───────────────────────────────────────────────────────── */

  if (isEdit && reportQuery.loading) {
    return (
      <div className="space-y-4" aria-busy="true">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-40 w-full rounded-2xl" />
      </div>
    );
  }

  if (isEdit && reportQuery.error) {
    return <ErrorState message={reportQuery.error} onRetry={reportQuery.reload} title="Could not load this report" />;
  }

  const categories = categoriesQuery.data?.categories ?? [];
  const places = placesQuery.data?.places ?? [];

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {/* 1 · Basics */}
      <Section
        index={1}
        title="Basics"
        description="What kind of report this is. It decides which matches you will be compared against."
      >
        <fieldset className="field">
          <legend className="label">
            Report type<span className="ml-0.5 text-flag-500">*</span>
          </legend>
          <div className="mt-1.5 flex gap-2" role="group" aria-label="Report type">
            {(['lost', 'found'] as ReportType[]).map((t) => {
              const active = form.type === t;
              return (
                <button
                  key={t}
                  type="button"
                  aria-pressed={active}
                  disabled={!isEdit || submitting}
                  onClick={() => patchForm({ type: t })}
                  className={`btn ${active ? 'btn-primary' : 'btn-ghost'} flex-1 disabled:opacity-100 ${
                    !isEdit && !active ? 'cursor-not-allowed' : ''
                  }`}
                >
                  {t === 'lost' ? 'I lost something' : 'I found something'}
                </button>
              );
            })}
          </div>
          <p className="hint">
            {isEdit
              ? 'Changing the type re-runs matching against the opposite side.'
              : 'Locked to the option you chose from the menu — this keeps reports honest.'}
          </p>
        </fieldset>
      </Section>

      {/* 2 · Details */}
      <Section index={2} title="Details" description="Enough detail that a stranger can recognise the item.">
        <TextInput
          label="Title"
          required
          maxLength={120}
          value={form.title}
          error={errors['title']}
          onChange={(e) => patchForm({ title: e.target.value })}
          placeholder="e.g. Navy Sony WH-1000XM4 headphones"
          disabled={submitting}
        />
        <TextArea
          label="Description"
          required
          maxLength={4000}
          rows={6}
          value={form.description}
          error={errors['description']}
          onChange={(e) => patchForm({ description: e.target.value })}
          placeholder="Where you had it, what is distinctive about it, any scratches or stickers…"
          disabled={submitting}
        />

        {categoriesQuery.loading ? (
          <Skeleton className="h-10 w-full" />
        ) : categoriesQuery.error ? (
          <ErrorState
            message={categoriesQuery.error}
            onRetry={categoriesQuery.reload}
            title="Categories could not be loaded"
          />
        ) : (
          <Select
            label="Category"
            value={form.categorySlug}
            onChange={(e) => patchForm({ categorySlug: e.target.value })}
            disabled={submitting}
            hint="Used by the matcher — pick the closest one."
          >
            <option value="">No category</option>
            {categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.label}
              </option>
            ))}
          </Select>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <TextInput
            label="Colour"
            value={form.color}
            maxLength={60}
            onChange={(e) => patchForm({ color: e.target.value })}
            placeholder="e.g. navy blue"
            disabled={submitting}
          />
          <TextInput
            label="Brand"
            value={form.brand}
            maxLength={60}
            onChange={(e) => patchForm({ brand: e.target.value })}
            placeholder="e.g. Sony"
            disabled={submitting}
          />
          <TextInput
            label="Serial or asset tag"
            value={form.distinctive}
            maxLength={200}
            onChange={(e) => patchForm({ distinctive: e.target.value })}
            placeholder="if you know it"
            disabled={submitting}
          />
        </div>
        <p className="hint">
          Never include a password, PIN or the full serial number of an item you do not own yet — it weakens
          ownership verification.
        </p>
      </Section>

      {/* 3 · When & where */}
      <Section
        index={3}
        title="When & where"
        description="Time and place drive the location and time signals in every match score."
      >
        <fieldset className="field">
          <legend className="label">Location</legend>
          <div className="mt-1.5 flex gap-2" role="group" aria-label="Location entry mode">
            <button
              type="button"
              aria-pressed={form.placeMode === 'list'}
              disabled={submitting}
              onClick={() => patchForm({ placeMode: 'list' })}
              className={`btn ${form.placeMode === 'list' ? 'btn-primary' : 'btn-ghost'} flex-1`}
            >
              Pick from the list
            </button>
            <button
              type="button"
              aria-pressed={form.placeMode === 'other'}
              disabled={submitting}
              onClick={() => patchForm({ placeMode: 'other' })}
              className={`btn ${form.placeMode === 'other' ? 'btn-primary' : 'btn-ghost'} flex-1`}
            >
              Other location
            </button>
          </div>
        </fieldset>

        {form.placeMode === 'list' ? (
          placesQuery.loading ? (
            <Skeleton className="h-10 w-full" />
          ) : placesQuery.error ? (
            <ErrorState message={placesQuery.error} onRetry={placesQuery.reload} title="Places could not be loaded" />
          ) : (
            <Select
              label="Place"
              required
              value={form.placeId}
              error={errors['placeId']}
              onChange={(e) => patchForm({ placeId: e.target.value })}
              disabled={submitting}
              hint="Campus buildings, transit stops and landmarks on the platform."
            >
              <option value="">Choose a place…</option>
              {places.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
          )
        ) : (
          <TextInput
            label="Place description"
            required
            maxLength={160}
            value={form.placeLabel}
            error={errors['placeLabel']}
            onChange={(e) => patchForm({ placeLabel: e.target.value })}
            placeholder="e.g. Bench outside the north gate, Central Library"
            disabled={submitting}
          />
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <TextInput
            label="When it happened"
            required
            type="datetime-local"
            value={form.occurredAt}
            error={errors['occurredAt']}
            onChange={(e) => patchForm({ occurredAt: e.target.value })}
            disabled={submitting}
          />
          <Select
            label="Time precision"
            required
            value={form.occurredPrecision}
            onChange={(e) => patchForm({ occurredPrecision: e.target.value as OccurredPrecision })}
            disabled={submitting}
            hint="How precise the time above is."
          >
            {OCCURRED_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </div>

        <Select
          label="Location precision"
          required
          value={form.locationPrecision}
          onChange={(e) => patchForm({ locationPrecision: e.target.value as LocationPrecision })}
          disabled={submitting}
          hint="Precise coordinates are only ever shown to you; everyone else sees a rounded location."
        >
          {LOCATION_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
      </Section>

      {/* 4 · Photos */}
      <Section
        index={4}
        title="Photos"
        description={`Up to ${MAX_IMAGES} photos in total, 5 MB each. Photos are uploaded after the report is saved.`}
      >
        {existingImages.length > 0 ? (
          <div>
            <p className="label mb-2">Current photos</p>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {existingImages.map((img) => (
                <div key={img.id} className="overflow-hidden rounded-xl border border-haze-200 bg-haze-50">
                  <img src={img.publicUrl} alt="Report photo" className="aspect-[4/3] w-full object-cover" loading="lazy" />
                  <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wide text-haze-500">
                      {img.isPrimary ? 'Primary' : 'Photo'}
                    </span>
                    <button
                      type="button"
                      className="text-[11px] font-semibold text-flag-600 hover:text-flag-500"
                      onClick={() => setImageToDelete(img)}
                      disabled={submitting}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <Field
          label="Add photos"
          htmlFor="report-photos"
          hint={
            photoCapacity > 0
              ? `${photoCapacity} of ${MAX_IMAGES} slots left — JPEG, PNG, WebP or AVIF, max 5 MB each.`
              : 'All photo slots are used. Remove one to add another.'
          }
        >
          <input
            id="report-photos"
            type="file"
            multiple
            accept={ACCEPTED_IMAGE_TYPES}
            onChange={onFilesSelected}
            disabled={submitting || photoCapacity <= 0}
            className="block w-full rounded-xl border border-dashed border-haze-300 bg-haze-50 px-3 py-3 text-sm text-haze-600 file:mr-3 file:rounded-lg file:border-0 file:bg-white file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-ink-800 hover:border-haze-400"
          />
        </Field>

        {files.length > 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {files.map((f) => (
              <div key={f.key} className="overflow-hidden rounded-xl border border-haze-200 bg-white">
                <div className="relative">
                  <img src={f.previewUrl} alt={`Preview of ${f.file.name}`} className="aspect-[4/3] w-full object-cover" />
                  <span
                    className={`absolute left-1.5 top-1.5 badge ${
                      f.status === 'done'
                        ? 'badge-good'
                        : f.status === 'error'
                          ? 'badge-alert'
                          : f.status === 'uploading'
                            ? 'badge-signal'
                            : 'badge-neutral'
                    }`}
                  >
                    {f.status === 'done'
                      ? 'Uploaded'
                      : f.status === 'uploading'
                        ? 'Uploading…'
                        : f.status === 'error'
                          ? 'Failed'
                          : 'Waiting'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 px-2 py-1.5">
                  <span className="truncate text-[11px] text-haze-500">{f.file.name}</span>
                  <button
                    type="button"
                    className="shrink-0 text-[11px] font-semibold text-flag-600 hover:text-flag-500"
                    onClick={() => removePendingFile(f.key)}
                    disabled={f.status === 'uploading' || submitting}
                  >
                    Remove
                  </button>
                </div>
                {f.status === 'error' && f.message ? (
                  <p className="error-text px-2 pb-2" role="alert">
                    {f.message}
                  </p>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </Section>

      {/* 5 · Verification */}
      <Section
        index={5}
        title="Ownership questions"
        description="Secret signals only the real owner can answer. They are the backbone of claim verification."
      >
        <div className="rounded-xl border border-signal-200 bg-signal-50 px-3.5 py-3 text-xs leading-relaxed text-signal-800">
          <strong className="font-semibold">How answers are stored:</strong> answers are salted-hashed on the
          server and can never be shown again — not to you, not to anyone else. Write your own copy down somewhere
          safe before you publish. The hint is visible to anyone who starts a claim, so never put the answer in it.
        </div>

        {existingSignals.length > 0 ? (
          <div className="rounded-xl border border-haze-200 bg-haze-50 p-3.5">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">Saved questions</p>
            <ul className="mt-2 space-y-2">
              {existingSignals.map((s) => (
                <li key={s.id} className="flex items-start justify-between gap-3 rounded-lg border border-haze-200 bg-white px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-ink-900">{s.question}</p>
                    <p className="mt-0.5 text-[11px] text-haze-500">
                      {SIGNAL_KIND_OPTIONS.find((k) => k.value === s.kind)?.label ?? s.kind}
                      {s.hint ? ` · hint: ${s.hint}` : ' · no hint'}
                      {s.isRequired === false ? ' · optional' : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    className="shrink-0 text-xs font-semibold text-flag-600 hover:text-flag-500 disabled:opacity-50"
                    onClick={() => deleteExistingSignal(s.id)}
                    disabled={removingSignalId === s.id || submitting}
                  >
                    {removingSignalId === s.id ? 'Removing…' : 'Remove'}
                  </button>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-haze-500">
              Answers are never sent to this page, so they cannot be shown or edited here.
            </p>
          </div>
        ) : null}

        {signalRows.map((row, i) => (
          <div key={row.key} className="rounded-xl border border-haze-200 p-3.5">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-haze-500">Question {i + 1}</p>
              {signalRows.length > 1 ? (
                <button
                  type="button"
                  className="text-xs font-semibold text-flag-600 hover:text-flag-500"
                  onClick={() => removeSignalRow(row.key)}
                  disabled={submitting}
                >
                  Remove
                </button>
              ) : null}
            </div>
            <div className="mt-2.5 grid gap-3 sm:grid-cols-2">
              <Field label="Question" required htmlFor={`sig-q-${row.key}`} error={errors[`signal.${i}.question`]}>
                <input
                  id={`sig-q-${row.key}`}
                  className="input"
                  maxLength={200}
                  value={row.question}
                  onChange={(e) => updateSignalRow(row.key, { question: e.target.value })}
                  aria-invalid={Boolean(errors[`signal.${i}.question`])}
                  placeholder="e.g. What is printed inside the case?"
                  disabled={submitting}
                />
              </Field>
              <Field label="Answer" required htmlFor={`sig-a-${row.key}`} error={errors[`signal.${i}.answer`]}>
                <input
                  id={`sig-a-${row.key}`}
                  className="input"
                  maxLength={200}
                  value={row.answer}
                  onChange={(e) => updateSignalRow(row.key, { answer: e.target.value })}
                  aria-invalid={Boolean(errors[`signal.${i}.answer`])}
                  placeholder="Only you know this"
                  disabled={submitting}
                />
              </Field>
              <Select
                label="Answer type"
                required
                value={row.kind}
                onChange={(e) => updateSignalRow(row.key, { kind: e.target.value as SignalKind })}
                disabled={submitting}
              >
                {SIGNAL_KIND_OPTIONS.map((k) => (
                  <option key={k.value} value={k.value}>
                    {k.label}
                  </option>
                ))}
              </Select>
              <Field label="Hint" htmlFor={`sig-h-${row.key}`} hint="Shown to the claimant — never the answer.">
                <input
                  id={`sig-h-${row.key}`}
                  className="input"
                  maxLength={120}
                  value={row.hint}
                  onChange={(e) => updateSignalRow(row.key, { hint: e.target.value })}
                  placeholder="optional nudge"
                  disabled={submitting}
                />
              </Field>
            </div>
            <label className="mt-2.5 flex items-center gap-2 text-xs text-haze-600">
              <input
                type="checkbox"
                checked={row.isRequired}
                onChange={(e) => updateSignalRow(row.key, { isRequired: e.target.checked })}
                className="h-4 w-4 rounded border-haze-300"
                disabled={submitting}
              />
              This question must pass before a claim can be approved
            </label>
          </div>
        ))}

        <div>
          <Button size="sm" onClick={addSignalRow} disabled={signalRows.length >= 6 || submitting}>
            {signalRows.length >= 6 ? 'Maximum 6 questions' : 'Add another question'}
          </Button>
          <p className="hint mt-1.5">
            One question is enough. Two or three make verification much stronger.
          </p>
        </div>
      </Section>

      {/* 6 · Publish */}
      <Section
        index={6}
        title="Publish"
        description="Drafts are only visible to you. Publishing makes the report matchable and claimable."
      >
        <label className="flex items-start gap-2.5 text-sm text-ink-800">
          <input
            type="checkbox"
            checked={form.publish}
            onChange={(e) => patchForm({ publish: e.target.checked })}
            className="mt-0.5 h-4 w-4 rounded border-haze-300"
            disabled={submitting}
          />
          <span>
            <span className="font-semibold">Publish immediately as ACTIVE</span>
            <span className="block text-xs text-haze-500">
              {form.publish
                ? 'The report goes live and the matcher starts comparing it right away.'
                : 'Saved as a draft — only you can see it until you publish from My reports.'}
            </span>
          </span>
        </label>

        {isEdit && reportQuery.data?.report.status !== 'DRAFT' ? (
          <p className="hint">
            This report is already published ({reportQuery.data?.report.status.replace('_', ' ').toLowerCase()}), so
            the publish choice only applies while it is still a draft.
          </p>
        ) : null}

        <div className="flex flex-wrap gap-3 border-t border-haze-200 pt-4">
          <Button type="submit" variant="primary" loading={submitting}>
            {isEdit ? 'Save changes' : form.publish ? 'Publish report' : 'Save draft'}
          </Button>
          <Button onClick={() => navigate(-1)} disabled={submitting}>
            Cancel
          </Button>
        </div>
      </Section>

      <ConfirmDialog
        open={imageToDelete !== null}
        title="Remove this photo?"
        message="The photo will be deleted from this report. You can upload a replacement afterwards."
        confirmLabel="Remove photo"
        tone="danger"
        loading={false}
        onConfirm={() => {
          if (imageToDelete) void deleteExistingImage(imageToDelete);
        }}
        onCancel={() => setImageToDelete(null)}
      />
    </form>
  );
}
