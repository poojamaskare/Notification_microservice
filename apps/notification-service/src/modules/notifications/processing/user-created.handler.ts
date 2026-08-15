import { Inject, Injectable } from '@nestjs/common';
import { Logger } from '@platform/common';
import type { UserCreatedEvent } from '@platform/contracts';
import { CONFIG, type NotificationServiceConfig } from '../../../config/configuration';
import { NotificationsRepository } from '../notifications.repository';
import {
  DeliveryError,
  NOTIFICATION_PROVIDER,
  type NotificationProvider,
} from '../providers/notification-provider';

/** What the consumer should do with the message once the handler returns. */
export type ProcessingDecision =
  | { action: 'ACK'; outcome: 'SENT' | 'FAILED' | 'DUPLICATE' }
  | { action: 'RETRY'; attempt: number; error: string };

/**
 * Processes one delivery of a `user.created` event.
 *
 * Exactly one provider call happens per delivery. Retries are driven by NATS
 * redelivery rather than an in-process loop, which means a crash mid-retry
 * loses nothing: the message is still unacknowledged in the stream and comes
 * back. `attempt_count` in the database — not a local variable — is the single
 * source of truth for how many attempts have been made.
 */
@Injectable()
export class UserCreatedHandler {
  constructor(
    private readonly repository: NotificationsRepository,
    @Inject(NOTIFICATION_PROVIDER) private readonly provider: NotificationProvider,
    @Inject(CONFIG) private readonly config: NotificationServiceConfig,
    private readonly logger: Logger,
  ) {}

  async handle(event: UserCreatedEvent): Promise<ProcessingDecision> {
    const log = this.logger.child({
      eventId: event.eventId,
      correlationId: event.correlationId,
      userId: event.data.userId,
    });

    // 1. Idempotency: has this exact event already reached a terminal outcome?
    const alreadyProcessed = await this.repository.findProcessedEvent(event.eventId);
    if (alreadyProcessed) {
      log.info('Duplicate event ignored', { previousOutcome: alreadyProcessed.outcome });
      return { action: 'ACK', outcome: 'DUPLICATE' };
    }

    // 2. One notification per event, enforced by a unique index on event_id.
    const { notification, created } = await this.repository.findOrCreateForEvent({
      eventId: event.eventId,
      userId: event.data.userId,
      userName: event.data.name,
      recipient: event.data.email,
      type: 'WELCOME',
      correlationId: event.correlationId,
    });

    if (created) log.info('Notification created', { notificationId: notification.id, status: 'PENDING' });

    // Belt and braces: a crash after sending but before the ledger write would
    // leave a SENT notification with no processed_events row.
    if (notification.status === 'SENT') {
      await this.repository.markEventProcessed(event.eventId, event.eventType, 'SENT');
      return { action: 'ACK', outcome: 'DUPLICATE' };
    }

    // 3. Claim this delivery as an attempt.
    const processing = await this.repository.markProcessing(notification.id);
    const attempt = processing.attempt_count;
    log.info('Delivery attempt started', { notificationId: notification.id, attempt });

    try {
      const result = await this.provider.sendWelcomeEmail({
        recipient: notification.recipient,
        name: notification.user_name,
        correlationId: event.correlationId,
      });

      await this.repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber: attempt,
        status: 'SUCCESS',
        durationMs: result.durationMs,
      });
      await this.repository.markSent(notification.id);
      await this.repository.markEventProcessed(event.eventId, event.eventType, 'SENT');

      log.info('Notification sent', { notificationId: notification.id, attempt, durationMs: result.durationMs });
      return { action: 'ACK', outcome: 'SENT' };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown delivery error';
      const retryable = error instanceof DeliveryError ? error.retryable : true;
      const exhausted = attempt >= this.config.delivery.maxAttempts;
      const terminal = !retryable || exhausted;

      await this.repository.recordAttempt({
        notificationId: notification.id,
        attemptNumber: attempt,
        status: 'FAILED',
        error: message,
      });
      await this.repository.markAttemptFailed(notification.id, message, terminal);

      if (terminal) {
        // Bounded retries: the ledger is written so the message is acknowledged
        // and can never be redelivered into an infinite loop.
        await this.repository.markEventProcessed(event.eventId, event.eventType, 'FAILED');
        log.error('Notification permanently failed', error, {
          notificationId: notification.id,
          attempt,
          maxAttempts: this.config.delivery.maxAttempts,
          reason: retryable ? 'attempts exhausted' : 'permanent error',
        });
        return { action: 'ACK', outcome: 'FAILED' };
      }

      log.warn('Delivery attempt failed, will retry', {
        notificationId: notification.id,
        attempt,
        maxAttempts: this.config.delivery.maxAttempts,
        reason: message,
      });
      return { action: 'RETRY', attempt, error: message };
    }
  }
}
