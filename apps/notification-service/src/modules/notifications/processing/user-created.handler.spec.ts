import { Logger } from '@platform/common';
import { EVENT_SUBJECTS, userCreatedEventSchema, type UserCreatedEvent } from '@platform/contracts';
import { randomUUID } from 'node:crypto';
import type { NotificationServiceConfig } from '../../../config/configuration';
import type { NotificationRecord, NotificationsRepository } from '../notifications.repository';
import { DeliveryError, type NotificationProvider } from '../providers/notification-provider';
import { UserCreatedHandler } from './user-created.handler';

const silentLogger = new Logger('test', 'error');

const config = { delivery: { maxAttempts: 3, retryBaseDelayMs: 10 } } as NotificationServiceConfig;

function makeEvent(overrides: Partial<UserCreatedEvent> = {}): UserCreatedEvent {
  return {
    eventId: randomUUID(),
    eventType: EVENT_SUBJECTS.USER_CREATED,
    version: 1,
    occurredAt: new Date().toISOString(),
    source: 'user-service',
    correlationId: 'req-abc',
    data: { userId: randomUUID(), name: 'Pooja', email: 'pooja@example.com' },
    ...overrides,
  } as UserCreatedEvent;
}

function makeNotification(overrides: Partial<NotificationRecord> = {}): NotificationRecord {
  return {
    id: randomUUID(),
    event_id: randomUUID(),
    user_id: randomUUID(),
    user_name: 'Pooja',
    recipient: 'pooja@example.com',
    type: 'WELCOME',
    status: 'PENDING',
    attempt_count: 0,
    last_error: null,
    last_attempt_at: null,
    correlation_id: 'req-abc',
    created_at: new Date(),
    updated_at: new Date(),
    ...overrides,
  };
}

/**
 * In-memory stand-in for the repository that keeps just enough state to model
 * the invariants under test: one notification per event, a monotonic attempt
 * counter, and an append-only ledger of processed events.
 */
function makeRepository() {
  const notifications = new Map<string, NotificationRecord>();
  const processed = new Map<string, { outcome: string; processed_at: Date }>();
  const attempts: { notificationId: string; attemptNumber: number; status: string; error?: string | null }[] = [];

  const repository = {
    findProcessedEvent: jest.fn(async (eventId: string) => processed.get(eventId) ?? null),
    markEventProcessed: jest.fn(async (eventId: string, _type: string, outcome: string) => {
      if (!processed.has(eventId)) processed.set(eventId, { outcome, processed_at: new Date() });
    }),
    findOrCreateForEvent: jest.fn(async (input: { eventId: string; userId: string; userName: string; recipient: string }) => {
      const existing = [...notifications.values()].find((n) => n.event_id === input.eventId);
      if (existing) return { notification: existing, created: false };
      const created = makeNotification({
        event_id: input.eventId,
        user_id: input.userId,
        user_name: input.userName,
        recipient: input.recipient,
      });
      notifications.set(created.id, created);
      return { notification: created, created: true };
    }),
    markProcessing: jest.fn(async (id: string) => {
      const record = notifications.get(id)!;
      record.attempt_count += 1;
      record.status = 'PROCESSING';
      record.last_attempt_at = new Date();
      return { ...record };
    }),
    markSent: jest.fn(async (id: string) => {
      notifications.get(id)!.status = 'SENT';
    }),
    markAttemptFailed: jest.fn(async (id: string, error: string, terminal: boolean) => {
      const record = notifications.get(id)!;
      record.status = terminal ? 'FAILED' : 'PENDING';
      record.last_error = error;
    }),
    recordAttempt: jest.fn(async (input: { notificationId: string; attemptNumber: number; status: string; error?: string | null }) => {
      attempts.push(input);
    }),
  } as unknown as jest.Mocked<NotificationsRepository>;

  return { repository, notifications, processed, attempts };
}

const makeProvider = (impl: NotificationProvider['sendWelcomeEmail']): jest.Mocked<NotificationProvider> =>
  ({ name: 'test', sendWelcomeEmail: jest.fn(impl) }) as unknown as jest.Mocked<NotificationProvider>;

describe('UserCreatedHandler — happy path', () => {
  it('sends the notification and acknowledges only after it is SENT', async () => {
    const { repository, notifications, processed } = makeRepository();
    const provider = makeProvider(async () => ({ providerMessageId: 'mock-1', durationMs: 12 }));
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);

    const event = makeEvent();
    const decision = await handler.handle(event);

    expect(decision).toEqual({ action: 'ACK', outcome: 'SENT' });
    expect([...notifications.values()][0].status).toBe('SENT');
    expect(processed.get(event.eventId)?.outcome).toBe('SENT');
    // The ledger write happens before the caller is told it may acknowledge.
    expect(repository.markEventProcessed).toHaveBeenCalled();
  });
});

describe('UserCreatedHandler — retries', () => {
  it('does not acknowledge a retryable failure and reports the attempt number', async () => {
    const { repository, notifications } = makeRepository();
    const provider = makeProvider(async () => {
      throw new DeliveryError('Connection timeout');
    });
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);

    const decision = await handler.handle(makeEvent());

    expect(decision).toMatchObject({ action: 'RETRY', attempt: 1 });
    // PENDING, not FAILED — the notification is still eligible for redelivery.
    expect([...notifications.values()][0].status).toBe('PENDING');
  });

  it('succeeds on the second delivery of the same event (attempt 1 fails, attempt 2 succeeds)', async () => {
    const { repository, notifications, attempts } = makeRepository();
    let calls = 0;
    const provider = makeProvider(async () => {
      if (++calls === 1) throw new DeliveryError('Provider unavailable');
      return { providerMessageId: 'mock-2', durationMs: 8 };
    });
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);

    const event = makeEvent();
    expect(await handler.handle(event)).toMatchObject({ action: 'RETRY', attempt: 1 });
    expect(await handler.handle(event)).toEqual({ action: 'ACK', outcome: 'SENT' });

    const notification = [...notifications.values()][0];
    expect(notification.status).toBe('SENT');
    expect(notification.attempt_count).toBe(2);
    // The full history is retained for the notification detail view.
    expect(attempts.map((a) => a.status)).toEqual(['FAILED', 'SUCCESS']);
    expect(notifications.size).toBe(1);
  });

  it('gives up after maxAttempts and marks the notification FAILED', async () => {
    const { repository, notifications, processed, attempts } = makeRepository();
    const provider = makeProvider(async () => {
      throw new DeliveryError('Provider unavailable');
    });
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);
    const event = makeEvent();

    expect(await handler.handle(event)).toMatchObject({ action: 'RETRY', attempt: 1 });
    expect(await handler.handle(event)).toMatchObject({ action: 'RETRY', attempt: 2 });
    // Third attempt exhausts the budget: acknowledge so it is never redelivered.
    expect(await handler.handle(event)).toEqual({ action: 'ACK', outcome: 'FAILED' });

    expect([...notifications.values()][0].status).toBe('FAILED');
    expect([...notifications.values()][0].attempt_count).toBe(3);
    expect(processed.get(event.eventId)?.outcome).toBe('FAILED');
    expect(attempts).toHaveLength(3);
  });

  it('does not retry a permanent (non-retryable) error', async () => {
    const { repository, notifications } = makeRepository();
    const provider = makeProvider(async () => {
      throw new DeliveryError('Recipient address rejected', false);
    });
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);

    expect(await handler.handle(makeEvent())).toEqual({ action: 'ACK', outcome: 'FAILED' });
    expect([...notifications.values()][0].attempt_count).toBe(1);
  });

  it('never exceeds the configured attempt budget (no infinite retry loop)', async () => {
    const { repository, attempts } = makeRepository();
    const provider = makeProvider(async () => {
      throw new DeliveryError('always down');
    });
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);
    const event = makeEvent();

    for (let i = 0; i < 10; i++) await handler.handle(event);

    expect(attempts).toHaveLength(config.delivery.maxAttempts);
    expect(provider.sendWelcomeEmail).toHaveBeenCalledTimes(config.delivery.maxAttempts);
  });
});

describe('UserCreatedHandler — idempotency', () => {
  it('creates exactly one notification when the same event is delivered twice', async () => {
    const { repository, notifications } = makeRepository();
    const provider = makeProvider(async () => ({ providerMessageId: 'mock-3', durationMs: 5 }));
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);
    const event = makeEvent();

    const first = await handler.handle(event);
    const second = await handler.handle(event);

    expect(first).toEqual({ action: 'ACK', outcome: 'SENT' });
    expect(second).toEqual({ action: 'ACK', outcome: 'DUPLICATE' });
    expect(notifications.size).toBe(1);
    // The provider is not called a second time — no duplicate email.
    expect(provider.sendWelcomeEmail).toHaveBeenCalledTimes(1);
  });

  it('skips an event that previously failed permanently instead of restarting it', async () => {
    const { repository, processed } = makeRepository();
    const event = makeEvent();
    processed.set(event.eventId, { outcome: 'FAILED', processed_at: new Date() });

    const provider = makeProvider(async () => ({ providerMessageId: 'mock-4', durationMs: 5 }));
    const handler = new UserCreatedHandler(repository, provider, config, silentLogger);

    expect(await handler.handle(event)).toEqual({ action: 'ACK', outcome: 'DUPLICATE' });
    expect(provider.sendWelcomeEmail).not.toHaveBeenCalled();
  });
});

describe('user.created event contract', () => {
  it('accepts a well-formed event', () => {
    expect(() => userCreatedEventSchema.parse(makeEvent())).not.toThrow();
  });

  it.each([
    ['a non-uuid eventId', { eventId: 'not-a-uuid' }],
    ['an unexpected version', { version: 2 }],
    ['the wrong event type', { eventType: 'user.updated' }],
    ['a malformed email', { data: { userId: randomUUID(), name: 'Pooja', email: 'nope' } }],
  ])('rejects %s', (_label, override) => {
    expect(() => userCreatedEventSchema.parse(makeEvent(override as Partial<UserCreatedEvent>))).toThrow();
  });
});
