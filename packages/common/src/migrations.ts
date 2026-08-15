import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Pool } from 'pg';
import type { Logger } from './logger';

/**
 * Forward-only SQL migration runner.
 *
 * Each service owns a `migrations/` folder of `NNN_name.sql` files. Applied
 * filenames are recorded in `schema_migrations`, so re-running is a no-op and
 * nothing is ever created implicitly by application code. Each file runs in a
 * transaction: a failing migration leaves the database untouched.
 */
export async function runMigrations(pool: Pool, directory: string, logger: Logger): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      name        TEXT PRIMARY KEY,
      applied_at  TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const { rows } = await pool.query<{ name: string }>('SELECT name FROM schema_migrations');
  const applied = new Set(rows.map((r) => r.name));

  const files = readdirSync(directory)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(join(directory, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
      await client.query('COMMIT');
      logger.info('Migration applied', { migration: file });
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Migration failed', error, { migration: file });
      throw error;
    } finally {
      client.release();
    }
  }
}
