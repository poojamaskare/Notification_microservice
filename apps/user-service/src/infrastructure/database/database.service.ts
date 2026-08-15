import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Logger, retryAsync, runMigrations } from '@platform/common';
import { join } from 'node:path';
import { Pool, type QueryResultRow } from 'pg';
import { CONFIG, type UserServiceConfig } from '../../config/configuration';

/**
 * Owns the single connection pool to `user_db` and runs migrations at boot.
 * Repositories depend on this, never on `pg` directly.
 */
@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private pool: Pool;

  constructor(
    @Inject(CONFIG) private readonly config: UserServiceConfig,
    private readonly logger: Logger,
  ) {
    this.pool = new Pool({ connectionString: config.databaseUrl, max: 10, idleTimeoutMillis: 30_000 });
    // A pool-level error (e.g. server restart) must not take down the process.
    this.pool.on('error', (error) => this.logger.error('Idle database client error', error));
  }

  async onModuleInit(): Promise<void> {
    // Compose starts containers in parallel; Postgres is routinely not ready yet.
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

  /** Round-trip latency probe used by the health endpoint. */
  async ping(): Promise<number> {
    const startedAt = Date.now();
    await this.pool.query('SELECT 1');
    return Date.now() - startedAt;
  }
}
