import type { Logger } from '@platform/common';
import type { ConsumerConfig, JetStreamManager, StreamConfig } from 'nats';

/**
 * Declaring JetStream topology is idempotent *only* while the configuration is
 * unchanged — `add` fails once a stream or consumer already exists with
 * different settings. Since both services declare the stream and the consumer
 * config is env-driven (`NOTIFICATION_MAX_ATTEMPTS` feeds `max_deliver`), each
 * declaration falls back to an update instead of crashing the service on boot.
 */
export async function ensureStream(
  manager: JetStreamManager,
  config: Partial<StreamConfig> & { name: string },
  logger: Logger,
): Promise<void> {
  try {
    await manager.streams.add(config);
    logger.info('Stream ready', { stream: config.name });
  } catch (error) {
    await manager.streams.update(config.name, config);
    logger.info('Stream configuration updated', { stream: config.name, reason: describe(error) });
  }
}

export async function ensureConsumer(
  manager: JetStreamManager,
  stream: string,
  config: Partial<ConsumerConfig> & { durable_name: string },
  logger: Logger,
): Promise<void> {
  try {
    await manager.consumers.add(stream, config);
    logger.info('Durable consumer ready', { stream, durable: config.durable_name });
  } catch (error) {
    // An existing durable keeps its cursor; only the settings are updated, so
    // no already-delivered event is replayed.
    await manager.consumers.update(stream, config.durable_name, config);
    logger.info('Durable consumer configuration updated', {
      stream,
      durable: config.durable_name,
      reason: describe(error),
    });
  }
}

const describe = (error: unknown) => (error instanceof Error ? error.message : 'unknown');
