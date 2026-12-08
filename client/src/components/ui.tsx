import {
  useEffect,
  useId,
  useRef,
  type ButtonHTMLAttributes,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import type { ClaimStatus, ReportStatus } from '@/lib/types';

/* ────────────────────────────── Loading ─────────────────────────────── */

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.22" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function LoadingBlock({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-14 text-haze-500" role="status">
      <Spinner />
      <span className="text-sm">{label}</span>
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="card space-y-3 p-5" aria-hidden="true">
      <Skeleton className="h-5 w-1/3" />
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-3.5 w-full" />
      ))}
    </div>
  );
}

/* ───────────────────────────── Feedback ────────────────────────────── */

export function ErrorState({
  message,
  onRetry,
  title = 'Something went wrong',
}: {
  message: string;
  onRetry?: () => void;
  title?: string;
}) {
  return (
    <div className="empty-state border-flag-100 bg-flag-50" role="alert">
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-flag-100 text-flag-500">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v5M12 16.5h.01" />
        </svg>
      </div>
      <div>
        <p className="font-display font-semibold text-ink-900">{title}</p>
        <p className="mt-1 max-w-md text-sm text-haze-600">{message}</p>
      </div>
      {onRetry ? (
        <button type="button" onClick={onRetry} className="btn-ghost btn-sm">
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="flex h-11 w-11 items-center justify-center rounded-full bg-haze-100 text-haze-500">
        {icon ?? (
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M3 7h18M3 12h12M3 17h7" />
          </svg>
        )}
      </div>
      <div>
        <p className="font-display font-semibold text-ink-900">{title}</p>
        {description ? <p className="mt-1 max-w-md text-sm text-haze-600">{description}</p> : null}
      </div>
      {action}
    </div>
  );
}

/* ───────────────────────────── Buttons ─────────────────────────────── */

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'signal' | 'ghost' | 'danger';
  loading?: boolean;
  size?: 'sm' | 'md';
  to?: string;
  href?: string;
}

export function Button({
  variant = 'ghost',
  loading = false,
  size = 'md',
  to,
  href,
  children,
  className = '',
  disabled,
  ...rest
}: ButtonProps) {
  const cls = [
    variant === 'primary' ? 'btn-primary' : variant === 'signal' ? 'btn-signal' : variant === 'danger' ? 'btn-danger' : 'btn-ghost',
    size === 'sm' ? '!px-3 !py-1.5 !text-xs' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  const inner = (
    <>
      {loading ? <Spinner className="h-4 w-4" /> : null}
      <span>{children}</span>
    </>
  );

  if (to && !disabled && !loading) {
    return (
      <Link to={to} className={cls}>
        {inner}
      </Link>
    );
  }
  if (href && !disabled && !loading) {
    return (
      <a href={href} className={cls} target="_blank" rel="noreferrer">
        {inner}
      </a>
    );
  }
  return (
    <button type="button" className={cls} disabled={disabled || loading} {...rest}>
      {inner}
    </button>
  );
}

/* ────────────────────────────── Forms ──────────────────────────────── */

export function Field({
  label,
  hint,
  error,
  required,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div className={`field ${error ? 'fieldset-error' : ''}`}>
      <label className="label" htmlFor={htmlFor}>
        {label}
        {required ? <span className="ml-0.5 text-flag-500">*</span> : <span className="ml-1 text-haze-400">(optional)</span>}
      </label>
      {children}
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="hint">{hint}</p>
      ) : null}
    </div>
  );
}

/** Accessible input with an automatically linked label id. */
export function TextInput({
  label,
  hint,
  error,
  required,
  ...rest
}: {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
} & React.InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  if (!label) return <input className="input" {...rest} />;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={`${id}-i`}>
      <input id={`${id}-i`} className="input" aria-invalid={Boolean(error)} {...rest} />
    </Field>
  );
}

export function TextArea({
  label,
  hint,
  error,
  required,
  ...rest
}: {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
} & React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const id = useId();
  if (!label) return <textarea className="textarea" {...rest} />;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={`${id}-t`}>
      <textarea id={`${id}-t`} className="textarea" aria-invalid={Boolean(error)} {...rest} />
    </Field>
  );
}

export function Select({
  label,
  hint,
  error,
  required,
  children,
  ...rest
}: {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
} & React.SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  if (!label) return <select className="select" {...rest}>{children}</select>;
  return (
    <Field label={label} hint={hint} error={error} required={required} htmlFor={`${id}-s`}>
      <select id={`${id}-s`} className="select" aria-invalid={Boolean(error)} {...rest}>
        {children}
      </select>
    </Field>
  );
}

/* ─────────────────────────────── Badges ────────────────────────────── */

const REPORT_LABELS: Record<ReportStatus, { text: string; cls: string }> = {
  DRAFT: { text: 'Draft', cls: 'badge-neutral' },
  ACTIVE: { text: 'Active', cls: 'badge-signal' },
  MATCH_FOUND: { text: 'Possible match', cls: 'badge-signal' },
  CLAIM_PENDING: { text: 'Claim in review', cls: 'badge-signal' },
  UNDER_VERIFICATION: { text: 'Verifying ownership', cls: 'badge-signal' },
  CLAIM_APPROVED: { text: 'Claim approved', cls: 'badge-good' },
  CLAIM_REJECTED: { text: 'Claim declined', cls: 'badge-alert' },
  HANDOVER_PENDING: { text: 'Handover pending', cls: 'badge-good' },
  RECOVERED: { text: 'Recovered', cls: 'badge-good' },
  EXPIRED: { text: 'Expired', cls: 'badge-neutral' },
  ARCHIVED: { text: 'Archived', cls: 'badge-neutral' },
  DISPUTED: { text: 'Disputed', cls: 'badge-alert' },
};

const CLAIM_LABELS: Record<ClaimStatus, { text: string; cls: string }> = {
  DRAFT: { text: 'Draft', cls: 'badge-neutral' },
  SUBMITTED: { text: 'Submitted', cls: 'badge-signal' },
  UNDER_REVIEW: { text: 'Under review', cls: 'badge-signal' },
  VERIFICATION_PENDING: { text: 'Verification', cls: 'badge-signal' },
  APPROVED: { text: 'Approved', cls: 'badge-good' },
  REJECTED: { text: 'Declined', cls: 'badge-alert' },
  DISPUTED: { text: 'Disputed', cls: 'badge-alert' },
  WITHDRAWN: { text: 'Withdrawn', cls: 'badge-neutral' },
  ESCALATED: { text: 'Escalated', cls: 'badge-alert' },
  CLOSED: { text: 'Closed', cls: 'badge-neutral' },
};

export function StatusBadge({ status }: { status: ReportStatus }) {
  const cfg = REPORT_LABELS[status] ?? REPORT_LABELS.DRAFT;
  return <span className={cfg.cls}>{cfg.text}</span>;
}

export function ClaimBadge({ status }: { status: ClaimStatus }) {
  const cfg = CLAIM_LABELS[status] ?? CLAIM_LABELS.DRAFT;
  return <span className={cfg.cls}>{cfg.text}</span>;
}

export function TypeBadge({ type }: { type: 'lost' | 'found' }) {
  return (
    <span className={type === 'lost' ? 'badge bg-ink-900 text-white' : 'badge bg-recover-100 text-recover-700'}>
      {type === 'lost' ? 'Lost' : 'Found'}
    </span>
  );
}

/* ─────────────────────────── Score visual ───────────────────────────── */

export function ScoreRing({ score, size = 56 }: { score: number; size?: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const r = (size - 8) / 2;
  const c = 2 * Math.PI * r;
  const tone = clamped >= 75 ? '#10B981' : clamped >= 55 ? '#F5A524' : '#94A3BD';
  return (
    <div className="relative inline-flex items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E2E8F2" strokeWidth="5" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={tone}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c - (clamped / 100) * c}
        />
      </svg>
      <span className="absolute font-display text-sm font-bold text-ink-900">{clamped}</span>
      <span className="sr-only">{clamped} percent match</span>
    </div>
  );
}

export function ProgressBar({ value, tone = 'signal' }: { value: number; tone?: 'signal' | 'good' | 'alert' }) {
  const pct = Math.max(0, Math.min(100, value));
  const bg = tone === 'good' ? 'bg-recover-500' : tone === 'alert' ? 'bg-flag-500' : 'bg-signal-400';
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-haze-200" role="progressbar" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={`h-full rounded-full transition-all duration-500 ${bg}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

/* ────────────────────────────── Avatar ──────────────────────────────── */

export function Avatar({ name, size = 36 }: { name: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-ink-900 font-semibold text-white"
      style={{ width: size, height: size, fontSize: size * 0.38 }}
      aria-hidden="true"
    >
      {initials || '?'}
    </span>
  );
}

/* ─────────────────────────────── Modal ──────────────────────────────── */

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink-950/55 p-0 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-lg animate-rise rounded-t-2xl bg-white shadow-lift outline-none sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-4 border-b border-haze-200 px-5 py-4">
          <h2 className="panel-title">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="-m-1 rounded-lg p-1 text-haze-500 hover:bg-haze-100 hover:text-ink-900"
            aria-label="Close dialog"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex justify-end gap-2 border-t border-haze-200 px-5 py-4">{footer}</div> : null}
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  tone = 'primary',
  loading,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  tone?: 'primary' | 'danger';
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      footer={
        <>
          <Button onClick={onCancel} disabled={loading}>
            Cancel
          </Button>
          <Button variant={tone} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-haze-600">{message}</p>
    </Modal>
  );
}

/* ───────────────────────────── Stats ────────────────────────────────── */

export function StatCard({
  label,
  value,
  hint,
  tone = 'default',
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: 'default' | 'good' | 'signal';
}) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">{label}</p>
      <p
        className={`mt-2 font-display text-2xl font-bold ${
          tone === 'good' ? 'text-recover-600' : tone === 'signal' ? 'text-signal-600' : 'text-ink-900'
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-1 text-xs text-haze-500">{hint}</p> : null}
    </div>
  );
}

/* ─────────────────────────── Pagination ─────────────────────────────── */

export function PaginationBar({
  page,
  pages,
  total,
  onChange,
}: {
  page: number;
  pages: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (pages <= 1) return null;
  return (
    <nav className="flex items-center justify-between gap-3 pt-2" aria-label="Pagination">
      <p className="text-xs text-haze-500">
        Page {page} of {pages} · {total} results
      </p>
      <div className="flex gap-2">
        <Button size="sm" onClick={() => onChange(page - 1)} disabled={page <= 1}>
          Previous
        </Button>
        <Button size="sm" onClick={() => onChange(page + 1)} disabled={page >= pages}>
          Next
        </Button>
      </div>
    </nav>
  );
}

/* ───────────────────────────── Images ───────────────────────────────── */

export function SmartImage({
  src,
  alt,
  className = '',
  ratio = 'aspect-[4/3]',
}: {
  src: string | null | undefined;
  alt: string;
  className?: string;
  ratio?: string;
}) {
  if (!src) {
    return (
      <div className={`${ratio} flex items-center justify-center bg-haze-100 text-haze-400 ${className}`} aria-hidden="true">
        <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
          <rect x="3" y="5" width="18" height="14" rx="2" />
          <circle cx="8.5" cy="10" r="1.5" />
          <path d="m21 16-5-5-5 5-2-2-6 5" />
        </svg>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={`${ratio} w-full object-cover ${className}`}
      onError={(e) => {
        const el = e.currentTarget;
        el.style.display = 'none';
      }}
    />
  );
}

/* ───────────────────────────── Time ─────────────────────────────────── */

export function formatDate(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function timeAgo(value: string | null | undefined): string {
  if (!value) return '';
  const d = new Date(value).getTime();
  if (Number.isNaN(d)) return '';
  const diff = Math.max(0, Date.now() - d);
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  return `${Math.floor(months / 12)}y ago`;
}

export function hoursAgo(value: string | null | undefined): number {
  if (!value) return 0;
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return 0;
  return Math.round((Date.now() - t) / 3_600_000);
}
