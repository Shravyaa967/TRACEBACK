import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Printer, QrCode, Tag, XCircle } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { useAsync, useTitle } from '@/lib/hooks';
import { useToast } from '@/lib/toast';
import type { QrTag } from '@/lib/types';
import {
  Button,
  CardSkeleton,
  EmptyState,
  ErrorState,
  Select,
  TextInput,
  formatDate,
  formatDateTime,
} from '@/components/ui';

interface TagsResponse {
  tags: QrTag[];
}

interface CreatedTagResponse {
  tag: QrTag;
  url: string;
  pngDataUrl: string;
}

const PURPOSES: Array<{ value: QrTag['purpose']; label: string; hint: string }> = [
  {
    value: 'label',
    label: 'Label tag',
    hint: 'A general return tag for an item — print it, stick it on, and a finder can reach you anonymously.',
  },
  {
    value: 'claim',
    label: 'Claim tag',
    hint: 'Linked to a specific report, so scanning it opens the right listing for the finder.',
  },
  {
    value: 'handover',
    label: 'Handover tag',
    hint: 'Used at the meeting point to confirm the exchange with the other party.',
  },
];

const STATUS_BADGE: Record<QrTag['status'], string> = {
  ACTIVE: 'badge-good',
  BOUND: 'badge-signal',
  USED: 'badge-neutral',
  REVOKED: 'badge-alert',
  EXPIRED: 'badge-neutral',
};

export default function QrTagsPage() {
  useTitle('QR return tags');
  const toast = useToast();

  const tags = useAsync<TagsResponse>(
    (signal) => api.get<TagsResponse>('/api/v1/qr/tags', { signal }),
    [],
  );

  const [purpose, setPurpose] = useState<QrTag['purpose']>('label');
  const [reportPublicId, setReportPublicId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');
  const [revoking, setRevoking] = useState<string | null>(null);

  /** Shown once, right after creation — the PNG is only returned then. */
  const [justCreated, setJustCreated] = useState<CreatedTagResponse | null>(null);

  const list = tags.data?.tags ?? [];
  const activeCount = list.filter((t) => t.status === 'ACTIVE' || t.status === 'BOUND').length;

  async function createTag() {
    if (creating) return;
    setCreating(true);
    setCreateError('');
    try {
      const res = await api.post<CreatedTagResponse>('/api/v1/qr/tags', {
        purpose,
        ...(reportPublicId.trim() ? { reportPublicId: reportPublicId.trim() } : {}),
      });
      setJustCreated(res);
      setReportPublicId('');
      tags.reload();
      toast.success('Tag created — print it and attach it to the item.');
    } catch (err) {
      setCreateError(errorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  async function revokeTag(tag: QrTag) {
    setRevoking(tag.publicId);
    try {
      await api.post(`/api/v1/qr/tags/${tag.publicId}/revoke`);
      toast.success('Tag revoked. Scans will now be refused.');
      setJustCreated((prev) => (prev?.tag.publicId === tag.publicId ? null : prev));
      tags.reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRevoking(null);
    }
  }

  async function copyUrl(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Tag link copied.');
    } catch {
      toast.push(`Copy this link: ${url}`, 'info');
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            QR return tags
          </h1>
          <p className="mt-1 text-sm text-haze-600">
            Printable tags that let a finder reach you without either of you sharing a phone number.
          </p>
        </div>
        {list.length > 0 ? (
          <span className="badge badge-neutral">
            {activeCount} active · {list.length} total
          </span>
        ) : null}
      </header>

      {/* ── Create ─────────────────────────────────────────────────────── */}
      <form
        className="card p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void createTag();
        }}
      >
        <h2 className="panel-title">Print a new tag</h2>
        <p className="mt-1 text-sm text-haze-500">
          Each tag carries an unguessable id. Revoking it stops further scans immediately.
        </p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Select
            label="Tag purpose"
            required
            value={purpose}
            onChange={(e) => setPurpose(e.target.value as QrTag['purpose'])}
            hint={PURPOSES.find((p) => p.value === purpose)?.hint}
          >
            {PURPOSES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </Select>

          <TextInput
            label="Link to a report"
            hint="Optional — paste a rep_… id to bind this tag to one listing."
            value={reportPublicId}
            onChange={(e) => setReportPublicId(e.target.value)}
            placeholder="rep_…"
            maxLength={64}
          />
        </div>

        {createError ? (
          <p className="error-text mt-3" role="alert">
            {createError}
          </p>
        ) : null}

        <div className="mt-4 flex justify-end">
          <Button type="submit" variant="primary" loading={creating}>
            Create tag
          </Button>
        </div>
      </form>

      {/* ── Just-created preview ───────────────────────────────────────── */}
      {justCreated ? (
        <section className="card border-recover-200 p-5" aria-label="New tag">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="panel-title">Your new tag is ready</h2>
              <p className="mt-1 text-sm text-haze-500">
                Print it now — the image is generated once and not stored on the server.
              </p>
            </div>
            <Button size="sm" onClick={() => setJustCreated(null)}>
              <XCircle size={14} />
              Dismiss
            </Button>
          </div>

          <div className="mt-4 flex flex-wrap items-start gap-6">
            <img
              src={justCreated.pngDataUrl}
              alt="QR code for the new return tag"
              className="h-44 w-44 rounded-xl border border-haze-200 bg-white p-2"
              width={176}
              height={176}
            />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">Link</p>
                <code className="mt-1 block break-all rounded-lg bg-haze-50 px-3 py-2 text-xs text-ink-800">
                  {justCreated.url}
                </code>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void copyUrl(justCreated.url)}>
                  <Copy size={14} />
                  Copy link
                </Button>
                <Button size="sm" href={justCreated.url}>
                  <Printer size={14} />
                  Open to print
                </Button>
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* ── List ───────────────────────────────────────────────────────── */}
      {tags.loading && !tags.data ? (
        <div className="space-y-3">
          <CardSkeleton rows={3} />
          <CardSkeleton rows={3} />
        </div>
      ) : tags.error ? (
        <ErrorState title="Tags could not load" message={tags.error} onRetry={tags.reload} />
      ) : list.length === 0 ? (
        <EmptyState
          icon={<QrCode size={22} />}
          title="No tags yet"
          description="Create one above. Print it, attach it to the item, and anybody who finds the item can scan it to open a private conversation with you — no phone number, no email, no name."
          action={
            <Button size="sm" variant="primary" onClick={() => window.scrollTo({ top: 0 })}>
              Create your first tag
            </Button>
          }
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.map((tag) => (
            <li key={tag.publicId} className="card flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-signal-100 text-signal-700">
                    <Tag size={16} />
                  </span>
                  <div>
                    <p className="text-sm font-semibold capitalize text-ink-900">{tag.purpose}</p>
                    <p className="text-[11px] text-haze-500">Created {formatDate(tag.createdAt)}</p>
                  </div>
                </div>
                <span className={STATUS_BADGE[tag.status] ?? 'badge-neutral'}>{tag.status}</span>
              </div>

              {tag.reportTitle || tag.reportPublicId ? (
                <p className="mt-3 truncate text-sm text-haze-600">
                  Bound to{' '}
                  {tag.reportPublicId ? (
                    <Link
                      to={`/reports/${tag.reportPublicId}`}
                      className="font-medium text-signal-600 hover:text-signal-700"
                    >
                      {tag.reportTitle || tag.reportPublicId}
                    </Link>
                  ) : (
                    tag.reportTitle
                  )}
                </p>
              ) : (
                <p className="mt-3 text-sm text-haze-500">Not linked to a report.</p>
              )}

              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-haze-50 px-2.5 py-2">
                  <dt className="text-haze-500">Scans</dt>
                  <dd className="font-semibold tabular-nums text-ink-900">{tag.scanCount}</dd>
                </div>
                <div className="rounded-lg bg-haze-50 px-2.5 py-2">
                  <dt className="text-haze-500">Last scanned</dt>
                  <dd className="font-medium text-ink-900">
                    {tag.lastScannedAt ? formatDateTime(tag.lastScannedAt) : 'Never'}
                  </dd>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap gap-2 border-t border-haze-100 pt-3">
                <Button size="sm" onClick={() => void copyUrl(tag.url)}>
                  <Copy size={14} />
                  Copy link
                </Button>
                <Button size="sm" href={tag.url}>
                  Open
                </Button>
                {tag.status === 'ACTIVE' || tag.status === 'BOUND' ? (
                  <Button
                    size="sm"
                    variant="danger"
                    loading={revoking === tag.publicId}
                    onClick={() => void revokeTag(tag)}
                  >
                    Revoke
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      {list.length > 0 ? (
        <p className="text-xs text-haze-400">
          A revoked or expired tag stops working straight away; any conversation it already opened
          stays in your inbox.
        </p>
      ) : null}
    </div>
  );
}
