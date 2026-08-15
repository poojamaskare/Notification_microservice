import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Logger, retryAsync, runMigrations } from '@platform/common';
import { join } from 'node:path';
import { Pool, type PoolClient, type QueryResultRow } from 'pg';
import { CONFIG, type NotificationServiceConfig } from '../../config/configuration';

/**
 * Owns the connection pool to `notification_db`. This service has no credentials
 * for `user_db` at all — database isolation is enforced by configuration, not by
 * convention.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly pool: Pool;

  constructor(
    @Inject(CONFIG) private readonly config: NotificationServiceConfig,
    private readonly logger: Logger,
  ) {
    this.pool = new Pool({ connectionString: config.databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
    this.pool.on('error', (error) => this.logger.error('Idle database client error', error));
  }

  async onModuleInit(): Promise<void> {
    await retryAsync(() => this.pool.query('SELECT 1'), {
      attempts: 15,
      onRetry: (_e, attempt, delayMs) => this.logger.warn('Database not ready, retrying', { attempt, delayMs }),
    });
    await runMigrations(this.pool, join(__dirname, '../../../migrations'), this.logger);
    this.logger.info('Database ready');
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async query<T extends QueryResultRow>(text: string, params: unknown[] = []): Promise<T[]> {
    const result = await this.pool.query<T>(text, params);
    return result.rows;
  }

  /**
   * Runs `work` inside a transaction. The idempotency check and the notification
   * insert must land atomically, otherwise a crash between them would let a
   * redelivery create a second notification.
   */
  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<number> {
    const startedAt = Date.now();
    await this.pool.query('SELECT 1');
    return Date.now() - startedAt;
  }
}
