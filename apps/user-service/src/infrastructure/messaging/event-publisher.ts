import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Logger, retryAsync } from '@platform/common';
import type { EventEnvelope } from '@platform/contracts';
import { connect, JSONCodec, RetentionPolicy, StorageType, type JetStreamClient, type NatsConnection } from 'nats';
import { CONFIG, type UserServiceConfig } from '../../config/configuration';

const codec = JSONCodec();

/**
 * The only place in the service that knows NATS exists. Domain code calls
 * `publish(subject, event)`; swapping the broker means rewriting this file
 * and nothing else.
 */
@Injectable()
export class EventPublisher implements OnModuleInit, OnModuleDestroy {
  private connection?: NatsConnection;
  private jetstream?: JetStreamClient;

  constructor(
    @Inject(CONFIG) private readonly config: UserServiceConfig,
    private readonly logger: Logger,
  ) {}

  async onModuleInit(): Promise<void> {
    const { url, user, password, stream } = this.config.nats;

    this.connection = await retryAsync(
      () =>
        connect({
          servers: url,
          user,
          pass: password,
          name: 'user-service',
          // The client keeps reconnecting for the life of the process rather
          // than giving up after the default 10 attempts.
          maxReconnectAttempts: -1,
          reconnectTimeWait: 1000,
        }),
      {
        attempts: 15,
        onRetry: (_e, attempt, delayMs) => this.logger.warn('NATS not ready, retrying', { attempt, delayMs }),
      },
    );

    void this.watchConnection(this.connection);

    // Whichever service boots first creates the stream; the other updates it.
    // `add` rejects when the stream already exists with different settings, so
    // the update fallback is what keeps a config change from bricking startup.
    const manager = await this.connection.jetstreamManager();
    const streamConfig = {
      name: stream,
      subjects: ['user.>'],
      storage: StorageType.File, // survives a broker restart
      retention: RetentionPolicy.Limits,
      max_age: 7 * 24 * 60 * 60 * 1_000_000_000, // 7 days, in nanoseconds
      duplicate_window: 2 * 60 * 1_000_000_000, // 2 min server-side msgId dedupe
    };
    try {
      await manager.streams.add(streamConfig);
    } catch (error) {
      await manager.streams.update(stream, streamConfig);
      this.logger.info('Stream configuration updated', {
        stream,
        reason: error instanceof Error ? error.message : 'unknown',
      });
    }

    this.jetstream = this.connection.jetstream();
    this.logger.info('Connected to NATS JetStream', { stream });
  }

  private async watchConnection(connection: NatsConnection): Promise<void> {
    for await (const status of connection.status()) {
      this.logger.warn('NATS connection status changed', { type: status.type });
    }
  }

  async onModuleDestroy(): Promise<void> {
    // `drain` flushes in-flight publishes before the socket closes.
    await this.connection?.drain().catch(() => this.connection?.close());
  }

  /**
   * Publishes with `msgID` set to the event ID: if a publish is retried after a
   * network blip, JetStream deduplicates it inside the stream's duplicate
   * window. Consumers still enforce their own idempotency for the general case.
   */
  async publish<T extends EventEnvelope>(subject: string, event: T): Promise<void> {
    if (!this.jetstream) throw new Error('EventPublisher used before initialisation');
    const ack = await this.jetstream.publish(subject, codec.encode(event), { msgID: event.eventId });
    this.logger.info('Event published', {
      subject,
      eventId: event.eventId,
      correlationId: event.correlationId,
      streamSequence: ack.seq,
      duplicate: ack.duplicate,
    });
  }

  isConnected(): boolean {
    return !!this.connection && !this.connection.isClosed();
  }

  /** RTT to the broker, for the health endpoint. */
  async ping(): Promise<number> {
    if (!this.connection) throw new Error('Not connected to NATS');
    const startedAt = Date.now();
    await this.connection.flush();
    return Date.now() - startedAt;
  }
}
