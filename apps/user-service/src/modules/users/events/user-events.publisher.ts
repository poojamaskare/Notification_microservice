import { Injectable } from '@nestjs/common';
import { Logger } from '@platform/common';
import { EVENT_SUBJECTS, USER_CREATED_VERSION, userCreatedEventSchema, type UserCreatedEvent } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import { EventPublisher } from '../../../infrastructure/messaging/event-publisher';
import type { UserRecord } from '../users.repository';

/**
 * Translates domain facts into versioned events. The publisher validates its own
 * output against the shared contract, so a bad payload fails here rather than in
 * the consumer where it would sit in a redelivery loop.
 */
@Injectable()
export class UserEventsPublisher {
  constructor(
    private readonly publisher: EventPublisher,
    private readonly logger: Logger,
  ) {}

  async publishUserCreated(user: UserRecord, correlationId?: string): Promise<void> {
    const event: UserCreatedEvent = userCreatedEventSchema.parse({
      eventId: randomUUID(),
      eventType: EVENT_SUBJECTS.USER_CREATED,
      version: USER_CREATED_VERSION,
      occurredAt: new Date().toISOString(),
      source: 'user-service',
      correlationId,
      data: { userId: user.id, name: user.name, email: user.email },
    } satisfies UserCreatedEvent);

    await this.publisher.publish(EVENT_SUBJECTS.USER_CREATED, event);
    this.logger.info('user.created published', { eventId: event.eventId, userId: user.id, correlationId });
  }
}
