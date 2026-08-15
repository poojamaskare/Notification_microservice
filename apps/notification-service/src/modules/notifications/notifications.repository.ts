import { Injectable } from '@nestjs/common';
import type {
  ActivityItem,
  NotificationAttemptDto,
  NotificationDto,
  NotificationMetrics,
  NotificationStatus,
} from '@platform/contracts';
import { DatabaseService } from '../../infrastructure/database/database.service';

export interface NotificationRecord {
  id: string;
  event_id: string;
  user_id: string;
  user_name: string;
  recipient: string;
  type: 'WELCOME';
  status: NotificationStatus;
  attempt_count: number;
  last_error: string | null;
  last_attempt_at: Date | null;
  correlation_id: string | null;
  created_at: Date;
  updated_at: Date;
}

interface AttemptRow {
  attempt_number: number;
  status: 'SUCCESS' | 'FAILED';
  error: string | null;
  duration_ms: number | null;
  created_at: Date;
}

export function toNotificationDto(row: NotificationRecord, attempts?: AttemptRow[]): NotificationDto {
  return {
    id: row.id,
    eventId: row.event_id,
    userId: row.user_id,
    recipient: row.recipient,
    type: row.type,
    status: row.status,
    attemptCount: row.attempt_count,
    lastError: row.last_error,
    lastAttemptAt: row.last_attempt_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    ...(attempts ? { attempts: attempts.map(toAttemptDto) } : {}),
  };
}

const toAttemptDto = (row: AttemptRow): NotificationAttemptDto => ({
  attemptNumber: row.attempt_number,
  status: row.status,
  error: row.error,
  durationMs: row.duration_ms,
  createdAt: row.created_at.toISOString(),
});

export interface ListNotificationsFilter {
  page: number;
  limit: number;
  status?: NotificationStatus;
  userId?: string;
  search?: string;
}

@Injectable()
export class NotificationsRepository {
  constructor(private readonly db: DatabaseService) {}

  // --- idempotency ---------------------------------------------------------

  async findProcessedEvent(eventId: string): Promise<{ outcome: string; processed_at: Date } | null> {
    const rows = await this.db.query<{ outcome: string; processed_at: Date }>(
      'SELECT outcome, processed_at FROM processed_events WHERE event_id = $1',
      [eventId],
    );
    return rows[0] ?? null;
  }

  /** Records a terminal outcome. Re-running for the same event is a no-op. */
  async markEventProcessed(eventId: string, eventType: string, outcome: 'SENT' | 'FAILED' | 'SKIPPED'): Promise<void> {
    await this.db.query(
      `INSERT INTO processed_events (event_id, event_type, outcome)
       VALUES ($1, $2, $3)
       ON CONFLICT (event_id) DO NOTHING`,
      [eventId, eventType, outcome],
    );
  }

  // --- notification lifecycle ---------------------------------------------

  /**
   * Returns the notification for this event, creating it on first sight.
   * `ON CONFLICT (event_id) DO NOTHING` means a redelivery — or two consumer
   * replicas racing on the same message — still yields exactly one row.
   */
  async findOrCreateForEvent(input: {
    eventId: string;
    userId: string;
    userName: string;
    recipient: string;
    type: 'WELCOME';
    correlationId?: string;
  }): Promise<{ notification: NotificationRecord; created: boolean }> {
    const inserted = await this.db.query<NotificationRecord>(
      `INSERT INTO notifications (event_id, user_id, user_name, recipient, type, status, correlation_id)
       VALUES ($1, $2, $3, $4, $5, 'PENDING', $6)
       ON CONFLICT (event_id) DO NOTHING
       RETURNING *`,
      [input.eventId, input.userId, input.userName, input.recipient, input.type, input.correlationId ?? null],
    );
    if (inserted[0]) return { notification: inserted[0], created: true };

    const existing = await this.db.query<NotificationRecord>('SELECT * FROM notifications WHERE event_id = $1', [
      input.eventId,
    ]);
    return { notification: existing[0], created: false };
  }

  async markProcessing(id: string): Promise<NotificationRecord> {
    const rows = await this.db.query<NotificationRecord>(
      `UPDATE notifications
       SET status = 'PROCESSING', attempt_count = attempt_count + 1, last_attempt_at = now()
       WHERE id = $1
       RETURNING *`,
      [id],
    );
    return rows[0];
  }

  async markSent(id: string): Promise<void> {
    await this.db.query(`UPDATE notifications SET status = 'SENT', last_error = NULL WHERE id = $1`, [id]);
  }

  /** `PENDING` puts the notification back in the queue for another delivery. */
  async markAttemptFailed(id: string, error: string, terminal: boolean): Promise<void> {
    await this.db.query(`UPDATE notifications SET status = $2, last_error = $3 WHERE id = $1`, [
      id,
      terminal ? 'FAILED' : 'PENDING',
      error.slice(0, 1000),
    ]);
  }

  async recordAttempt(input: {
    notificationId: string;
    attemptNumber: number;
    status: 'SUCCESS' | 'FAILED';
    error?: string | null;
    durationMs?: number | null;
  }): Promise<void> {
    await this.db.query(
      `INSERT INTO notification_attempts (notification_id, attempt_number, status, error, duration_ms)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (notification_id, attempt_number) DO NOTHING`,
      [input.notificationId, input.attemptNumber, input.status, input.error?.slice(0, 1000) ?? null, input.durationMs ?? null],
    );
  }

  // --- queries -------------------------------------------------------------

  async findById(id: string): Promise<NotificationDto | null> {
    const rows = await this.db.query<NotificationRecord>('SELECT * FROM notifications WHERE id = $1', [id]);
    if (!rows[0]) return null;
    const attempts = await this.db.query<AttemptRow>(
      `SELECT attempt_number, status, error, duration_ms, created_at
       FROM notification_attempts WHERE notification_id = $1 ORDER BY attempt_number ASC`,
      [id],
    );
    return toNotificationDto(rows[0], attempts);
  }

  async list(filter: ListNotificationsFilter): Promise<{ rows: NotificationDto[]; total: number }> {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (filter.status) {
      params.push(filter.status);
      conditions.push(`status = $${params.length}`);
    }
    if (filter.userId) {
      params.push(filter.userId);
      conditions.push(`user_id = $${params.length}`);
    }
    if (filter.search) {
      params.push(`%${filter.search.toLowerCase()}%`);
      conditions.push(`(LOWER(recipient) LIKE $${params.length} OR LOWER(user_name) LIKE $${params.length})`);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const [{ count }] = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM notifications ${where}`,
      params,
    );

    const rows = await this.db.query<NotificationRecord>(
      `SELECT * FROM notifications ${where}
       ORDER BY created_at DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, filter.limit, (filter.page - 1) * filter.limit],
    );

    return { rows: rows.map((row) => toNotificationDto(row)), total: Number(count) };
  }

  /** Dashboard counters, computed in one pass over the table. */
  async metrics(): Promise<NotificationMetrics> {
    const [row] = await this.db.query<{
      total: string;
      pending: string;
      processing: string;
      sent: string;
      failed: string;
      retried: string;
      avg_ms: string | null;
    }>(`
      SELECT
        COUNT(*)::text                                              AS total,
        (COUNT(*) FILTER (WHERE status = 'PENDING'))::text          AS pending,
        (COUNT(*) FILTER (WHERE status = 'PROCESSING'))::text       AS processing,
        (COUNT(*) FILTER (WHERE status = 'SENT'))::text             AS sent,
        (COUNT(*) FILTER (WHERE status = 'FAILED'))::text           AS failed,
        (COUNT(*) FILTER (WHERE attempt_count > 1))::text           AS retried,
        (AVG(EXTRACT(EPOCH FROM (updated_at - created_at)) * 1000)
           FILTER (WHERE status = 'SENT'))::text                    AS avg_ms
      FROM notifications
    `);

    const [{ processed }] = await this.db.query<{ processed: string }>(
      'SELECT COUNT(*)::text AS processed FROM processed_events',
    );

    return {
      total: Number(row.total),
      pending: Number(row.pending),
      processing: Number(row.processing),
      sent: Number(row.sent),
      failed: Number(row.failed),
      messagesProcessed: Number(processed),
      messagesRetried: Number(row.retried),
      averageProcessingMs: row.avg_ms === null ? null : Math.round(Number(row.avg_ms)),
    };
  }

  /** Recent notification-side activity for the dashboard feed. */
  async recentActivity(limit: number): Promise<ActivityItem[]> {
    const rows = await this.db.query<{
      id: string;
      user_name: string;
      recipient: string;
      status: NotificationStatus;
      attempt_count: number;
      updated_at: Date;
    }>(
      `SELECT id, user_name, recipient, status, attempt_count, updated_at
       FROM notifications
       ORDER BY updated_at DESC
       LIMIT $1`,
      [limit],
    );

    return rows.map((row) => {
      if (row.status === 'SENT') {
        return {
          id: `${row.id}-sent`,
          type: 'NOTIFICATION_SENT' as const,
          message:
            row.attempt_count > 1
              ? `Welcome notification sent to ${row.user_name} after ${row.attempt_count} attempts`
              : `Welcome notification sent to ${row.user_name}`,
          occurredAt: row.updated_at.toISOString(),
        };
      }
      if (row.status === 'FAILED') {
        return {
          id: `${row.id}-failed`,
          type: 'NOTIFICATION_FAILED' as const,
          message: `Welcome notification to ${row.recipient} failed after ${row.attempt_count} attempts`,
          occurredAt: row.updated_at.toISOString(),
        };
      }
      return {
        id: `${row.id}-retry`,
        type: 'NOTIFICATION_RETRY' as const,
        message:
          row.attempt_count > 0
            ? `Notification retry attempt #${row.attempt_count} for ${row.user_name}`
            : `Notification queued for ${row.user_name}`,
        occurredAt: row.updated_at.toISOString(),
      };
    });
  }
}
