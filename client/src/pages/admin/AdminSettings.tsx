import { useState } from 'react';
import { Save, SlidersHorizontal } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import {
  Button,
  CardSkeleton,
  ErrorState,
  Select,
  TextArea,
  TextInput,
  formatDateTime,
} from '@/components/ui';
import { AdminLayout, humanize } from './AdminLayout';

interface Setting {
  key: string;
  value: unknown;
  updatedAt: string | null;
}

interface SettingsResponse {
  settings: Record<string, Setting>;
}

interface UpdateResponse {
  setting: Setting;
  settings: Record<string, Setting>;
}

/** Stable identity for "no data yet" so render comparisons cannot loop. */
const EMPTY_SETTINGS: Record<string, Setting> = {};

type FieldKind = 'number' | 'boolean' | 'text';

/**
 * Per-key field metadata. The server whitelists exactly these five keys
 * (admin.schemas.ts) and validates types server-side; this only decides how
 * each one is rendered.
 */
const FIELD_KIND: Record<string, FieldKind> = {
  match_threshold: 'number',
  report_expiry_days: 'number',
  unclaimed_escalation_days: 'number',
  registration_open: 'boolean',
  announcement: 'text',
};

const FIELD_HINT: Record<string, string> = {
  match_threshold:
    'Minimum score (0–100) a pairing must reach before it is shown as a possible match.',
  report_expiry_days: 'Days before an unclaimed report is marked expired automatically.',
  unclaimed_escalation_days:
    'Days of inactivity before an unclaimed found item is escalated to moderators.',
  registration_open: 'Turn off to stop new sign-ups while still letting existing users in.',
  announcement: 'Shown to every signed-in user. Leave empty to show nothing.',
};

/** Server-enforced bounds, mirrored here so the form can validate before sending. */
const BOUNDS: Record<string, { min: number; max: number }> = {
  match_threshold: { min: 0, max: 100 },
  report_expiry_days: { min: 1, max: 3650 },
  unclaimed_escalation_days: { min: 1, max: 3650 },
};

export default function AdminSettings() {
  useTitle('Admin · Settings');
  const toast = useToast();

  const query = useAsync<SettingsResponse>(
    (signal) => api.get<SettingsResponse>('/api/v1/admin/settings', { signal }),
    [],
  );

  const settings = query.data?.settings ?? EMPTY_SETTINGS;
  const keys = Object.keys(settings).sort();

  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  // Seed the editable drafts from the server whenever fresh values arrive.
  // Guarded render adjustment: comparing against the previous payload avoids a
  // synchronous setState inside an effect (and an unstable `settings` identity
  // would otherwise re-run it on every render while the query loads).
  const [seededSettings, setSeededSettings] = useState(settings);
  if (settings !== seededSettings) {
    setSeededSettings(settings);
    const next: Record<string, string> = {};
    for (const [key, setting] of Object.entries(settings)) {
      next[key] = setting.value === null || setting.value === undefined ? '' : String(setting.value);
    }
    setDrafts(next);
  }

  function validate(key: string, raw: string): string | null {
    const kind = FIELD_KIND[key] ?? 'text';
    if (kind === 'number') {
      if (raw.trim() === '') return 'Enter a number.';
      const value = Number(raw);
      if (!Number.isFinite(value)) return 'Enter a valid number.';
      const bounds = BOUNDS[key];
      if (bounds && (value < bounds.min || value > bounds.max)) {
        return `Enter a value between ${bounds.min} and ${bounds.max}.`;
      }
      if (!Number.isInteger(value)) return 'Enter a whole number.';
    }
    if (kind === 'text' && raw.length > 500) return 'Keep it under 500 characters.';
    return null;
  }

  /** Whether the draft differs from what the server currently holds. */
  function isDirty(key: string): boolean {
    const setting = settings[key];
    if (!setting) return false;
    return drafts[key] !== undefined && drafts[key] !== String(setting.value ?? '');
  }

  async function save(key: string) {
    const kind = FIELD_KIND[key] ?? 'text';
    const raw = drafts[key] ?? '';
    const error = validate(key, raw);
    if (error) {
      setFieldErrors((prev) => ({ ...prev, [key]: error }));
      return;
    }
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });

    setSavingKey(key);
    try {
      const value: unknown =
        kind === 'number' ? Number(raw) : kind === 'boolean' ? raw === 'true' : raw;
      const res = await api.put<UpdateResponse>('/api/v1/admin/settings', { key, value });
      query.setData({ settings: res.settings });
      toast.success(`${humanize(key)} saved.`);
    } catch (err) {
      const message = errorMessage(err);
      setFieldErrors((prev) => ({ ...prev, [key]: message }));
      toast.error(message);
    } finally {
      setSavingKey(null);
    }
  }

  function reset(key: string) {
    const setting = settings[key];
    setDrafts((prev) => ({ ...prev, [key]: String(setting?.value ?? '') }));
    setFieldErrors((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }

  return (
    <AdminLayout>
      <div className="stack">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900">
              Platform settings
            </h1>
            <p className="mt-1 text-sm text-haze-500">
              Each change is written to the audit log with your identity and the previous value.
            </p>
          </div>
          <Button size="sm" onClick={query.reload} loading={query.loading && !query.error}>
            Refresh
          </Button>
        </header>

        {query.error ? (
          <ErrorState
            title="Settings could not load"
            message={query.error}
            onRetry={query.reload}
          />
        ) : null}

        {query.loading && !query.data ? <CardSkeleton rows={6} /> : null}

        {query.data ? (
          <div className="grid gap-4 lg:grid-cols-2">
            {keys.map((key) => {
              const setting = settings[key]!;
              const kind = FIELD_KIND[key] ?? 'text';
              const dirty = isDirty(key);
              const error = fieldErrors[key];

              return (
                <section key={key} className="card p-5" aria-label={humanize(key)}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="panel-title flex items-center gap-2">
                        <SlidersHorizontal size={15} className="text-haze-400" aria-hidden="true" />
                        {humanize(key)}
                      </h2>
                      <p className="mt-1 text-xs text-haze-500">
                        {FIELD_HINT[key] ?? 'Platform configuration.'}
                      </p>
                    </div>
                    {dirty ? <span className="badge badge-signal">Unsaved</span> : null}
                  </div>

                  <div className="mt-4">
                    {kind === 'boolean' ? (
                      <Select
                        label="Value"
                        required
                        value={drafts[key] ?? ''}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        error={error}
                      >
                        <option value="true">On</option>
                        <option value="false">Off</option>
                      </Select>
                    ) : kind === 'number' ? (
                      <TextInput
                        label="Value"
                        required
                        type="number"
                        inputMode="numeric"
                        min={BOUNDS[key]?.min}
                        max={BOUNDS[key]?.max}
                        value={drafts[key] ?? ''}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        error={error}
                      />
                    ) : (
                      <TextArea
                        label="Value"
                        rows={3}
                        maxLength={500}
                        value={drafts[key] ?? ''}
                        onChange={(e) =>
                          setDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                        }
                        error={error}
                        placeholder="Empty — nothing is shown."
                      />
                    )}
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-haze-100 pt-3">
                    <p className="text-[11px] text-haze-500">
                      {setting.updatedAt
                        ? `Last changed ${formatDateTime(setting.updatedAt)}`
                        : 'Never changed — still at the default.'}
                    </p>
                    <div className="flex gap-2">
                      <Button size="sm" disabled={!dirty || savingKey !== null} onClick={() => reset(key)}>
                        Reset
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        loading={savingKey === key}
                        disabled={!dirty || (savingKey !== null && savingKey !== key)}
                        onClick={() => void save(key)}
                      >
                        <Save size={14} />
                        Save
                      </Button>
                    </div>
                  </div>
                </section>
              );
            })}
          </div>
        ) : null}

        {query.data ? (
          <p className="text-xs text-haze-400">
            Settings are read on demand by the matching engine and the expiry sweep, so a change
            takes effect on the next run rather than requiring a restart.
          </p>
        ) : null}
      </div>
    </AdminLayout>
  );
}
