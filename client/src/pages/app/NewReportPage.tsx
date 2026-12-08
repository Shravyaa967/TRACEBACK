import { Link } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import type { ReportType } from '@/lib/types';
import { useAuth } from '@/lib/auth';
import { ReportWizard } from '@/components/ReportWizard';

/**
 * Route wrapper for /report/lost and /report/found.
 * The wizard does the heavy lifting; this page owns the header and the
 * honesty banner for unverified emails.
 */
export default function NewReportPage({ kind }: { kind: ReportType }) {
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">
          {kind === 'lost' ? 'Lost item' : 'Found item'}
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          {kind === 'lost' ? 'Report something you lost' : 'Report something you found'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-haze-600">
          {kind === 'lost'
            ? 'The more precise your details and ownership questions, the stronger every match and claim against this report will be.'
            : 'Found items are matched against every open lost report. Ownership questions keep the item with its real owner.'}
        </p>
      </header>

      {user && !user.emailVerified ? (
        <div
          className="flex items-start gap-3 rounded-2xl border border-signal-200 bg-signal-50 px-4 py-3"
          role="status"
        >
          <ShieldAlert size={18} className="mt-0.5 shrink-0 text-signal-700" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-signal-800">
            Your email is not verified yet — you can still post, but verification increases trust.{' '}
            <Link to="/settings" className="font-semibold underline underline-offset-2">
              Verify it in Settings
            </Link>
            .
          </p>
        </div>
      ) : null}

      <ReportWizard kind={kind} />
    </div>
  );
}
