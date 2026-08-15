import { Inject, Injectable } from '@nestjs/common';
import { Logger, sleep } from '@platform/common';
import { randomUUID } from 'node:crypto';
import { CONFIG, type NotificationServiceConfig } from '../../../config/configuration';
import { DeliveryError, type NotificationProvider, type SendResult, type SendWelcomeInput } from './notification-provider';

/**
 * Local stand-in for a real email provider. Failure and timeout rates are
 * configured through the environment so the retry and failure paths can be
 * demonstrated without an external dependency:
 *
 *   MOCK_NOTIFICATION_FAILURE_RATE=0    always succeeds
 *   MOCK_NOTIFICATION_FAILURE_RATE=0.5  roughly half the attempts fail → retries
 *   MOCK_NOTIFICATION_FAILURE_RATE=1    every attempt fails → status FAILED
 *
 * These values are read server-side only and are never returned to the frontend.
 */
@Injectable()
export class MockEmailProvider implements NotificationProvider {
  readonly name = 'mock-email';

  constructor(
    @Inject(CONFIG) private readonly config: NotificationServiceConfig,
    private readonly logger: Logger,
  ) {}

  async sendWelcomeEmail(input: SendWelcomeInput): Promise<SendResult> {
    const { failureRate, timeoutRate, latencyMs } = this.config.delivery;
    const startedAt = Date.now();

    await sleep(latencyMs);

    if (Math.random() < timeoutRate) {
      throw new DeliveryError('Connection timeout while contacting the email provider.', true);
    }
    if (Math.random() < failureRate) {
      throw new DeliveryError('Email provider unavailable (503).', true);
    }

    const providerMessageId = `mock-${randomUUID()}`;
    this.logger.info('Welcome email delivered', {
      provider: this.name,
      recipient: input.recipient,
      providerMessageId,
      correlationId: input.correlationId,
    });

    return { providerMessageId, durationMs: Date.now() - startedAt };
  }
}
