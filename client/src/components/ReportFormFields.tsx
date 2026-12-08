import type { Category, Place, ReportType } from '@/lib/types';
import { Select, TextArea, TextInput } from '@/components/ui';

/**
 * Shared, fully-controlled form controls for the report create/edit forms.
 * Every control is labelled, links its error message to the input through the
 * shared `Field` wrapper and reports changes upward — no internal state lives
 * here so create and edit screens can keep a single source of truth.
 */

export type OccurredPrecision = 'minute' | 'hour' | 'day' | 'range';

/* ── Report type ───────────────────────────────────────────────────────── */

export function TypeSelect({
  value,
  onChange,
  error,
}: {
  value: ReportType;
  onChange: (value: ReportType) => void;
  error?: string;
}) {
  const options: Array<{ value: ReportType; label: string; hint: string }> = [
    { value: 'lost', label: 'I lost something', hint: 'You are looking for it' },
    { value: 'found', label: 'I found something', hint: 'You are holding it' },
  ];

  return (
    <fieldset className={`field ${error ? 'fieldset-error' : ''}`}>
      <legend className="label">
        What happened?<span className="ml-0.5 text-flag-500">*</span>
      </legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <label
              key={opt.value}
              className={`cursor-pointer rounded-xl border px-4 py-3 text-left transition-colors ${
                active
                  ? 'border-signal-400 bg-signal-100 ring-4 ring-signal-100'
                  : 'border-haze-300 bg-white hover:border-haze-400 hover:bg-haze-50'
              }`}
            >
              <input
                type="radio"
                name="report-type"
                value={opt.value}
                checked={active}
                onChange={() => onChange(opt.value)}
                className="sr-only"
              />
              <span className={`block text-sm font-semibold ${active ? 'text-ink-950' : 'text-ink-800'}`}>
                {opt.label}
              </span>
              <span className="mt-0.5 block text-xs text-haze-500">{opt.hint}</span>
            </label>
          );
        })}
      </div>
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

/* ── Taxonomy selects ──────────────────────────────────────────────────── */

export function CategorySelect({
  categories,
  value,
  onChange,
  label = 'Category',
  required = false,
  error,
  emptyLabel = 'Uncategorised',
}: {
  categories: Category[];
  value: string;
  onChange: (slug: string) => void;
  label?: string;
  required?: boolean;
  error?: string;
  emptyLabel?: string;
}) {
  return (
    <Select
      label={label}
      required={required}
      error={error}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={categories.length === 0}
    >
      <option value="">{categories.length === 0 ? 'Loading categories…' : emptyLabel}</option>
      {categories.map((c) => (
        <option key={c.id} value={c.slug}>
          {c.label}
        </option>
      ))}
    </Select>
  );
}

export function PlaceSelect({
  places,
  value,
  onChange,
  label = 'Place',
  required = false,
  error,
  emptyLabel = 'Choose a place',
}: {
  places: Place[];
  value: string;
  onChange: (id: string) => void;
  label?: string;
  required?: boolean;
  error?: string;
  emptyLabel?: string;
}) {
  return (
    <Select
      label={label}
      required={required}
      error={error}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      disabled={places.length === 0}
    >
      <option value="">{places.length === 0 ? 'Loading places…' : emptyLabel}</option>
      {places.map((p) => (
        <option key={p.id} value={p.id}>
          {p.name}
        </option>
      ))}
    </Select>
  );
}

/* ── When it happened ──────────────────────────────────────────────────── */

const PRECISION_OPTIONS: Array<{ value: OccurredPrecision; label: string }> = [
  { value: 'minute', label: 'Exact time (to the minute)' },
  { value: 'hour', label: 'Approximate — to the hour' },
  { value: 'day', label: 'Approximate — to the day' },
  { value: 'range', label: 'Approximate — a range of days' },
];

/**
 * `value` is a `datetime-local` string (`YYYY-MM-DDTHH:mm`); send
 * `new Date(value).toISOString()` to the API.
 */
export function OccurredAtFields({
  value,
  precision,
  onValueChange,
  onPrecisionChange,
  error,
}: {
  value: string;
  precision: OccurredPrecision;
  onValueChange: (value: string) => void;
  onPrecisionChange: (precision: OccurredPrecision) => void;
  error?: string;
}) {
  const known = PRECISION_OPTIONS.some((o) => o.value === precision);

  return (
    <div className={`grid gap-4 sm:grid-cols-2 ${error ? 'fieldset-error' : ''}`}>
      <TextInput
        label="When did it happen?"
        required
        type="datetime-local"
        value={value}
        error={error}
        onChange={(e) => onValueChange(e.target.value)}
      />
      <Select
        label="How precise is that?"
        required
        value={precision}
        onChange={(e) => {
          const next = PRECISION_OPTIONS.find((o) => o.value === e.target.value);
          if (next) onPrecisionChange(next.value);
        }}
      >
        {!known ? <option value={precision}>Approximate — a range of days</option> : null}
        {PRECISION_OPTIONS.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </div>
  );
}

/* ── Free-text basics ──────────────────────────────────────────────────── */

export interface ReportBasicsDraft {
  title: string;
  description: string;
  color: string;
  brand: string;
  distinctive: string;
}

export type ReportBasicsErrors = Partial<Record<keyof ReportBasicsDraft, string>>;

/**
 * Title, description and the three free-text detail fields, controlled as a
 * single patch so the caller can spread it straight into its draft state.
 */
export function ReportBasicsFields({
  value,
  onChange,
  errors = {},
}: {
  value: ReportBasicsDraft;
  onChange: (patch: Partial<ReportBasicsDraft>) => void;
  errors?: ReportBasicsErrors;
}) {
  return (
    <>
      <TextInput
        label="Title"
        required
        maxLength={120}
        placeholder="e.g. Navy Sony WH-1000XM4 headphones"
        value={value.title}
        error={errors.title}
        onChange={(e) => onChange({ title: e.target.value })}
      />
      <TextArea
        label="Description"
        required
        rows={5}
        maxLength={4000}
        placeholder="What happened, where exactly, and anything that would help someone identify the item."
        value={value.description}
        error={errors.description}
        onChange={(e) => onChange({ description: e.target.value })}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput
          label="Colour"
          maxLength={60}
          placeholder="e.g. navy blue"
          value={value.color}
          error={errors.color}
          onChange={(e) => onChange({ color: e.target.value })}
        />
        <TextInput
          label="Brand"
          maxLength={60}
          placeholder="e.g. Sony"
          value={value.brand}
          error={errors.brand}
          onChange={(e) => onChange({ brand: e.target.value })}
        />
      </div>
      <TextInput
        label="Distinctive features"
        maxLength={300}
        hint="Scratches, stickers, engravings, a missing ear pad — details only the real owner would recognise."
        placeholder="e.g. deep scratch on the left cup"
        value={value.distinctive}
        error={errors.distinctive}
        onChange={(e) => onChange({ distinctive: e.target.value })}
      />
    </>
  );
}
