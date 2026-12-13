import { queryOne } from '../../db/pool.js';
import { sendMail } from '../../lib/mailer.js';
import { logger } from '../../lib/logger.js';

/**
 * Email the guest reporter behind a report, when they left a contact address
 * (CHG-012). Guests have no dashboard and no account, so a claim filed against
 * their report would otherwise dead-end with nobody ever finding out.
 *
 * Best-effort by design: delivery failures are logged and never thrown — the
 * calling flow (claim creation) must not fail because SMTP is down, and the
 * contact address is never exposed through any API.
 */
export async function notifyGuestReporter(
  reportId: string,
  subject: string,
  text: string,
): Promise<void> {
  const guest = await queryOne<{ contact_email: string | null }>(
    'SELECT contact_email FROM guest_reporters WHERE report_id = $1',
    [reportId],
  );
  if (!guest?.contact_email) return;
  try {
    await sendMail({ to: guest.contact_email, subject, text });
  } catch (err) {
    logger.error('guest notification email failed', {
      message: err instanceof Error ? err.message : String(err),
    });
  }
}
