import { Inject, Injectable, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { backoffDelayMs, Logger, retryAsync } from '@platform/common';
import { EVENT_SUBJECTS, userCreatedEventSchema } from '@platform/contracts';
import {
  AckPolicy,
  connect,
  DeliverPolicy,
  JSONCodec,
  ReplayPolicy,
  RetentionPolicy,
  StorageType,
  type ConsumerMessages,
  type JsMsg,
  type NatsConnection,
} from 'nats';
import { CONFIG, type NotificationServiceConfig } from '../../config/configuration';
import { UserCreatedHandler } from '../../modules/notifications/processing/user-created.handler';
import { ensureConsumer, ensureStream } from './jetstream-topology';

const codec = JSONCodec<unknown>();
const NANOS_PER_MS = 1_000_000;

export interface ConsumerStatus {
  connected: boolean;
  stream: string;
  durable: string;
  subject: string;
  pending: number | null;
  redelivered: number | null;
}

/**
 * The bridge between NATS JetStream and the domain handler.
 *
 * Everything broker-specific lives here: connection, stream/consumer topology,
 * envelope decoding, and ack/nak/term. `UserCreatedHandler` knows nothing about
 * NATS and is unit-testable without a broker.
 */
@Injectable()
export class EventConsumer implements OnApplicationBootstrap, OnModuleDestroy {
  private connection?: NatsConnection;
  private messages?: ConsumerMessages;
  private stopping = false;
  private redelivered = 0;

  constructor(
    @Inject(CONFIG) private readonly config: NotificationServiceConfig,
    private readonly handler: UserCreatedHandler,
    private readonly logger: Logger,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    const { url, user, password, stream, durable } = this.config.nats;

    this.connection = await retryAsync(
      () =>
        connect({
          servers: url,
          user,
          pass: password,
          name: 'notification-service',
          maxReconnectAttempts: -1,
          reconnectTimeWait: 1000,
        }),
      {
        attempts: 15,
        onRetry: (_e, attempt, delayMs) => this.logger.warn('NATS not ready, retrying', { attempt, delayMs }),
      },
    );

    void this.watchConnection(this.connection);

    const manager = await this.connection.jetstreamManager();

    // Declared by both publisher and consumer; whichever boots first creates it.
    await ensureStream(
      manager,
      {
        name: stream,
        subjects: ['user.>'],
        storage: StorageType.File,
        retention: RetentionPolicy.Limits,
        max_age: 7 * 24 * 60 * 60 * 1000 * NANOS_PER_MS,
        duplicate_window: 2 * 60 * 1000 * NANOS_PER_MS,
      },
      this.logger,
    );

    // A *durable* consumer: its cursor lives on the server, so events published
    // while this service is down are still delivered when it comes back.
    await ensureConsumer(
      manager,
      stream,
      {
        durable_name: durable,
        filter_subject: EVENT_SUBJECTS.USER_CREATED,
        ack_policy: AckPolicy.Explicit, // nothing is ever auto-acknowledged
        deliver_policy: DeliverPolicy.All,
        replay_policy: ReplayPolicy.Instant,
        ack_wait: 30_000 * NANOS_PER_MS, // unacked after 30s → redelivered
        // Hard ceiling on redelivery. The handler normally terminates earlier
        // via its own attempt budget; this is the safety net for crash loops.
        max_deliver: this.config.delivery.maxAttempts + 2,
        max_ack_pending: 50,
      },
      this.logger,
    );

    this.logger.info('Consumer subscribed', { stream, durable, subject: EVENT_SUBJECTS.USER_CREATED });
    void this.consumeForever();
  }

  private async watchConnection(connection: NatsConnection): Promise<void> {
    for await (const status of connection.status()) {
      this.logger.warn('NATS connection status changed', { type: status.type });
    }
  }

  /** Keeps the consume loop alive across transient broker errors. */
  private async consumeForever(): Promise<void> {
    const { stream, durable } = this.config.nats;
    while (!this.stopping) {
      try {
        const consumer = await this.connection!.jetstream().consumers.get(stream, durable);
        this.messages = await consumer.consume();
        for await (const message of this.messages) {
          if (this.stopping) break;
          await this.dispatch(message);
        }
      } catch (error) {
        if (this.stopping) return;
        this.logger.error('Consume loop error, restarting', error);
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
  }

  private async dispatch(message: JsMsg): Promise<void> {
    const deliveryCount = message.info.redeliveryCount;
    if (deliveryCount > 1) this.redelivered += 1;

    let event;
    try {
      // Validate before doing anything else: a malformed payload must never
      // reach domain logic.
      event = userCreatedEventSchema.parse(codec.decode(message.data));
    } catch (error) {
      // Poison message. Redelivering it forever would just block the consumer,
      // so it is terminated explicitly and loudly.
      this.logger.error('Rejected malformed event', error, {
        subject: message.subject,
        streamSequence: message.seq,
        deliveryCount,
      });
      message.term();
      return;
    }

    try {
      const decision = await this.handler.handle(event);

      if (decision.action === 'ACK') {
        // The ACK happens only here — after the notification reached a terminal
        // state in the database.
        message.ack();
        return;
      }

      // Not acknowledged: JetStream redelivers after the backoff below.
      const delay = backoffDelayMs(decision.attempt, this.config.delivery.retryBaseDelayMs, 60_000);
      this.logger.info('Scheduling redelivery', {
        eventId: event.eventId,
        attempt: decision.attempt,
        delayMs: delay,
      });
      message.nak(delay);
    } catch (error) {
      // Infrastructure failure (database down, etc.). The message stays
      // unacknowledged so no event is lost while the dependency recovers.
      this.logger.error('Processing error, message not acknowledged', error, {
        eventId: event.eventId,
        deliveryCount,
      });
      message.nak(backoffDelayMs(deliveryCount, this.config.delivery.retryBaseDelayMs, 60_000));
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.stopping = true;
    // Stop pulling, then drain: in-flight messages finish and anything
    // unacknowledged is simply redelivered to the next instance.
    this.messages?.stop();
    await this.connection?.drain().catch(() => this.connection?.close());
  }

  isConnected(): boolean {
    return !!this.connection && !this.connection.isClosed();
  }

  async ping(): Promise<number> {
    if (!this.connection) throw new Error('Not connected to NATS');
    const startedAt = Date.now();
    await this.connection.flush();
    return Date.now() - startedAt;
  }

  /** Consumer topology + backlog, surfaced on the System Status page. */
  async status(): Promise<ConsumerStatus> {
    const { stream, durable } = this.config.nats;
    const base: ConsumerStatus = {
      connected: this.isConnected(),
      stream,
      durable,
      subject: EVENT_SUBJECTS.USER_CREATED,
      pending: null,
      redelivered: this.redelivered,
    };
    if (!this.connection) return base;

    try {
      const manager = await this.connection.jetstreamManager();
      const info = await manager.consumers.info(stream, durable);
      return { ...base, pending: info.num_pending + info.num_ack_pending };
    } catch {
      return base;
    }
  }
}
