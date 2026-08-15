import { Inject, Injectable } from '@nestjs/common';
import { Logger } from '@platform/common';
import { createTransport, type Transporter } from 'nodemailer';
import { CONFIG, type NotificationServiceConfig } from '../../../config/configuration';
import { DeliveryError, type NotificationProvider, type SendResult, type SendWelcomeInput } from './notification-provider';

/**
 * Decides whether a failed SMTP attempt is worth retrying.
 *
 * SMTP already encodes this: 4xx is a transient refusal ("try later"), 5xx is a
 * permanent rejection (no such mailbox, message refused). Retrying a 5xx just
 * burns attempts on a message the server will never accept. Socket-level
 * failures have no response code and are always transient; a rejected login is
 * not — it will fail identically on every redelivery.
 */
export function isRetryableSmtpError(error: unknown): boolean {
  const { responseCode, code } = (error ?? {}) as { responseCode?: number; code?: string };
  if (code === 'EAUTH') return false;
  if (typeof responseCode === 'number') return responseCode < 500;
  return true;
}

/** Plain-text body keeps this readable in Mailpit and in a real client alike. */
function welcomeBody(name: string): string {
  return [
    `Hi ${name},`,
    '',
    'Your account has been created and is ready to use.',
    '',
    '— The Platform Team',
  ].join('\n');
}

/**
 * Real email delivery over SMTP.
 *
 * Selected with NOTIFICATION_PROVIDER=smtp. Points at the local Mailpit
 * container by default; set SMTP_HOST/PORT/USER/PASS to a real provider
 * (Gmail, SES, Mailgun) and the same code delivers to a real inbox.
 */
@Injectable()
export class SmtpEmailProvider implements NotificationProvider {
  readonly name = 'smtp';
  private readonly transporter: Transporter;

  constructor(
    @Inject(CONFIG) private readonly config: NotificationServiceConfig,
    private readonly logger: Logger,
  ) {
    const { host, port, secure, user, password } = this.config.smtp;
    this.transporter = createTransport({
      host,
      port,
      secure,
      // Mailpit accepts unauthenticated mail; a real provider will not.
      auth: user ? { user, pass: password } : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
    });
    this.logger.info('SMTP transport configured', { host, port, secure, authenticated: Boolean(user) });
  }

  async sendWelcomeEmail(input: SendWelcomeInput): Promise<SendResult> {
    const startedAt = Date.now();

    try {
      const info = await this.transporter.sendMail({
        from: this.config.smtp.from,
        to: input.recipient,
        subject: 'Welcome to the Platform',
        text: welcomeBody(input.name),
      });

      this.logger.info('Welcome email delivered', {
        provider: this.name,
        recipient: input.recipient,
        providerMessageId: info.messageId,
        correlationId: input.correlationId,
      });

      return { providerMessageId: info.messageId, durationMs: Date.now() - startedAt };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown SMTP error';
      throw new DeliveryError(message, isRetryableSmtpError(error));
    }
  }
}
