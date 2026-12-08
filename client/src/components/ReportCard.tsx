import { Link } from 'react-router-dom';
import { Bookmark, Calendar, MapPin, Users } from 'lucide-react';
import type { Report } from '@/lib/types';
import { Avatar, SmartImage, StatusBadge, TypeBadge, formatDate } from '@/components/ui';

export interface ReportCardProps {
  report: Report;
  className?: string;
}

/**
 * Public-facing report card used by Browse, Saved and any other report grid.
 * The whole card links to the report detail page; the footer row carries the
 * owner identity and claim activity so they stay readable without the image.
 */
export function ReportCard({ report, className = '' }: ReportCardProps) {
  const primaryImage =
    report.images.find((img) => img.isPrimary)?.publicUrl ?? report.images[0]?.publicUrl ?? null;
  const typeLabel = report.type === 'lost' ? 'Lost' : 'Found';

  const ariaLabel = [
    `${typeLabel} item: ${report.title}.`,
    report.categoryLabel ? `${report.categoryLabel}.` : '',
    `${report.placeLabel}, ${formatDate(report.occurredAt)}.`,
    `${report.claimCount} claim${report.claimCount === 1 ? '' : 's'}.`,
    report.saved ? 'Saved by you.' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <article
      aria-label={ariaLabel}
      className={`card group flex flex-col overflow-hidden transition-shadow hover:shadow-lift ${className}`}
    >
      <Link to={`/reports/${report.publicId}`} className="block">
        <div className="relative overflow-hidden">
          <SmartImage
            src={primaryImage}
            alt={`${typeLabel} item: ${report.title}`}
            className="transition-transform duration-300 group-hover:scale-[1.03]"
          />
          <div className="absolute left-2 top-2 flex flex-wrap gap-1.5">
            <TypeBadge type={report.type} />
            <StatusBadge status={report.status} />
          </div>
          {report.saved ? (
            <span className="badge absolute right-2 top-2 gap-1 bg-white/95 text-ink-800 shadow-card">
              <Bookmark size={11} aria-hidden="true" /> Saved
            </span>
          ) : null}
        </div>

        <div className="flex-1 p-4">
          <div className="flex flex-wrap gap-1.5">
            {report.categoryLabel ? (
              <span className="badge badge-neutral">{report.categoryLabel}</span>
            ) : null}
            {report.brand ? <span className="badge badge-neutral">{report.brand}</span> : null}
          </div>

          <h3 className="mt-2 line-clamp-2 font-display font-semibold text-ink-900">
            {report.title}
          </h3>

          <p className="mt-2 flex items-start gap-1.5 text-xs text-haze-500">
            <MapPin size={13} className="mt-px shrink-0" aria-hidden="true" />
            <span>{report.placeLabel}</span>
          </p>
          <p className="mt-1 flex items-center gap-1.5 text-xs text-haze-500">
            <Calendar size={13} className="shrink-0" aria-hidden="true" />
            <span>Occurred {formatDate(report.occurredAt)}</span>
          </p>
        </div>
      </Link>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-haze-100 px-4 py-3">
        <span className="flex min-w-0 items-center gap-2">
          <Avatar name={report.owner.displayName} size={22} />
          <span className="truncate text-xs font-medium text-ink-800">
            {report.owner.displayName}
          </span>
          {report.owner.reputationGrade ? (
            <span className="shrink-0 rounded-full bg-recover-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-recover-700">
              {report.owner.reputationGrade}
            </span>
          ) : null}
        </span>

        <span className="flex items-center gap-3 text-xs text-haze-500">
          {report.claimCount > 0 ? (
            <span className="flex items-center gap-1">
              <Users size={13} aria-hidden="true" />
              {report.claimCount} claim{report.claimCount === 1 ? '' : 's'}
            </span>
          ) : null}
        </span>
      </div>
    </article>
  );
}

export default ReportCard;
