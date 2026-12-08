import { useParams } from 'react-router-dom';
import { ReportWizard } from '@/components/ReportWizard';
import { ErrorState } from '@/components/ui';

/**
 * Route wrapper for /my-reports/:publicId/edit — hands the public id to the
 * shared wizard, which prefills from GET /api/v1/reports/:publicId.
 */
export default function EditReportPage() {
  const { publicId } = useParams<{ publicId: string }>();

  if (!publicId) {
    return (
      <div className="mx-auto max-w-3xl">
        <ErrorState
          message="This edit link is missing the report id. Open the report from My reports and choose Edit."
          title="No report selected"
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wide text-haze-500">My reports</p>
        <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Edit report
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-haze-600">
          Changes re-run matching against the updated details. Photos and ownership questions are managed
          separately from the report body.
        </p>
      </header>
      <ReportWizard editPublicId={publicId} />
    </div>
  );
}
