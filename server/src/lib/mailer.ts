import { createTransport } from 'nodemailer';
import { env } from '../config/env.js';
import { logger } from './logger.js';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/**
 * Development default (`EMAIL_DRIVER=log`) prints the message to the console
 * so the whole verification/reset flow is testable without SMTP credentials.
 * Set EMAIL_DRIVER=smtp plus SMTP_* to deliver real mail.
 */
export async function sendMail(msg: MailMessage): Promise<void> {
  if (env.EMAIL_DRIVER === 'log') {
    logger.info('email (logged, not sent)', {
      to: msg.to,
      subject: msg.subject,
      preview: msg.text.slice(0, 400),
    });
    return;
  }
  try {
    const transport = createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS } : undefined,
    });
    await transport.sendMail({ from: env.EMAIL_FROM, ...msg });
  } catch (err) {
    logger.error('email delivery failed', { message: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}
