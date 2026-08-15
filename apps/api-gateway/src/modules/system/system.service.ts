import { Inject, Injectable } from '@nestjs/common';
import { Logger } from '@platform/common';
import type { ActivityItem, ComponentHealth, ComponentStatus, NotificationMetrics, UserDto } from '@platform/contracts';
import { CONFIG, type GatewayConfig } from '../../config/configuration';
import { NOTIFICATION_SERVICE_CLIENT, ServiceClient, USER_SERVICE_CLIENT } from '../../infrastructure/service-client';

interface DependencyReport {
  status?: ComponentStatus;
  latencyMs?: number | null;
  error?: string;
}

interface ServiceHealthBody {
  data?: {
    status?: ComponentStatus;
    dependencies?: { database?: DependencyReport; nats?: DependencyReport };
    consumer?: { stream?: string; durable?: string; subject?: string; pending?: number | null; connected?: boolean };
  };
}

export interface DashboardOverview {
  users: { total: number };
  notifications: NotificationMetrics;
  activity: ActivityItem[];
}

/**
 * Aggregates the distributed system's health into one view for the frontend.
 * Every probe is best-effort: a component being down produces an OFFLINE row,
 * never a failed request — a status page that goes down with the system is
 * worse than useless.
 */
@Injectable()
export class SystemService {
  constructor(
    @Inject(USER_SERVICE_CLIENT) private readonly userService: ServiceClient,
    @Inject(NOTIFICATION_SERVICE_CLIENT) private readonly notificationService: ServiceClient,
    @Inject(CONFIG) private readonly config: GatewayConfig,
    private readonly logger: Logger,
  ) {}

  async components(): Promise<ComponentHealth[]> {
    const checkedAt = new Date().toISOString();
    const [userHealth, notificationHealth, nats] = await Promise.all([
      this.userService.health(),
      this.notificationService.health(),
      this.probeNats(),
    ]);

    const userBody = userHealth.body as ServiceHealthBody | undefined;
    const notificationBody = notificationHealth.body as ServiceHealthBody | undefined;
    const consumer = notificationBody?.data?.consumer;

    return [
      {
        name: 'API Gateway',
        kind: 'service',
        status: 'ONLINE', // if this endpoint answered, the gateway is up
        latencyMs: 0,
        lastCheckedAt: checkedAt,
        details: { environment: this.config.nodeEnv, uptimeSeconds: Math.round(process.uptime()) },
      },
      {
        name: 'User Service',
        kind: 'service',
        status: userHealth.ok ? (userBody?.data?.status ?? 'ONLINE') : 'OFFLINE',
        latencyMs: userHealth.latencyMs,
        lastCheckedAt: checkedAt,
        ...(userHealth.error ? { error: userHealth.error } : {}),
      },
      {
        name: 'Notification Service',
        kind: 'service',
        status: notificationHealth.ok ? (notificationBody?.data?.status ?? 'ONLINE') : 'OFFLINE',
        latencyMs: notificationHealth.latencyMs,
        lastCheckedAt: checkedAt,
        ...(notificationHealth.error ? { error: notificationHealth.error } : {}),
      },
      {
        name: 'NATS',
        kind: 'broker',
        status: nats.status,
        latencyMs: nats.latencyMs,
        lastCheckedAt: checkedAt,
        details: { server: nats.serverName ?? null, connections: nats.connections ?? null },
        ...(nats.error ? { error: nats.error } : {}),
      },
      {
        name: 'NATS JetStream',
        kind: 'broker',
        status: nats.jetstreamEnabled ? nats.status : 'OFFLINE',
        latencyMs: nats.latencyMs,
        lastCheckedAt: checkedAt,
        details: {
          stream: consumer?.stream ?? 'EVENTS',
          consumer: consumer?.durable ?? 'notification-service',
          subject: consumer?.subject ?? 'user.created',
          messages: nats.messages ?? null,
          pending: consumer?.pending ?? null,
        },
      },
      this.databaseComponent('User Database', userHealth.ok, userBody?.data?.dependencies?.database, checkedAt),
      this.databaseComponent(
        'Notification Database',
        notificationHealth.ok,
        notificationBody?.data?.dependencies?.database,
        checkedAt,
      ),
    ];
  }

  private databaseComponent(
    name: string,
    ownerReachable: boolean,
    report: DependencyReport | undefined,
    checkedAt: string,
  ): ComponentHealth {
    return {
      name,
      kind: 'database',
      // A database is only observable through the service that owns it — that
      // is the point of database-per-service.
      status: !ownerReachable ? 'OFFLINE' : (report?.status ?? 'OFFLINE'),
      latencyMs: report?.latencyMs ?? null,
      lastCheckedAt: checkedAt,
      ...(report?.error ? { error: report.error } : {}),
      ...(ownerReachable ? {} : { error: 'Owning service is unreachable.' }),
    };
  }

  /** Reads NATS' own HTTP monitoring endpoints (varz/jsz). */
  private async probeNats(): Promise<{
    status: ComponentStatus;
    latencyMs: number | null;
    serverName?: string;
    connections?: number;
    messages?: number;
    jetstreamEnabled: boolean;
    error?: string;
  }> {
    const startedAt = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const [varz, jsz] = await Promise.all([
        fetch(new URL('/varz', this.config.nats.monitoringUrl), { signal: controller.signal }).then((r) => r.json()),
        fetch(new URL('/jsz', this.config.nats.monitoringUrl), { signal: controller.signal }).then((r) => r.json()),
      ]);
      clearTimeout(timer);

      return {
        status: 'ONLINE',
        latencyMs: Date.now() - startedAt,
        serverName: varz?.server_name,
        connections: varz?.connections,
        messages: jsz?.messages,
        jetstreamEnabled: !!jsz && typeof jsz.streams === 'number',
      };
    } catch (error) {
      this.logger.warn('NATS monitoring probe failed', { reason: error instanceof Error ? error.message : 'unknown' });
      return {
        status: 'OFFLINE',
        latencyMs: null,
        jetstreamEnabled: false,
        error: 'NATS monitoring endpoint unreachable.',
      };
    }
  }

  /** Everything the dashboard needs, in one round trip from the browser. */
  async overview(requestId?: string): Promise<DashboardOverview> {
    const [users, metrics, notificationActivity, recentUsers] = await Promise.all([
      this.userService
        .call<{ total: number }>({ path: '/users/count', requestId })
        .then((r) => r.data)
        .catch(() => ({ total: 0 })),
      this.notificationService
        .call<NotificationMetrics>({ path: '/notifications/metrics', requestId })
        .then((r) => r.data)
        .catch(() => emptyMetrics()),
      this.notificationService
        .call<ActivityItem[]>({ path: '/notifications/activity', requestId })
        .then((r) => r.data)
        .catch(() => [] as ActivityItem[]),
      this.userService
        .call<UserDto[]>({ path: '/users', query: { page: 1, limit: 5 }, requestId })
        .then((r) => r.data)
        .catch(() => [] as UserDto[]),
    ]);

    const userActivity: ActivityItem[] = recentUsers.map((user) => ({
      id: `${user.id}-created`,
      type: 'USER_CREATED',
      message: `${user.name} created an account`,
      occurredAt: user.createdAt,
    }));

    const activity = [...userActivity, ...notificationActivity]
      .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
      .slice(0, 12);

    return { users, notifications: metrics, activity };
  }
}

const emptyMetrics = (): NotificationMetrics => ({
  total: 0,
  pending: 0,
  processing: 0,
  sent: 0,
  failed: 0,
  messagesProcessed: 0,
  messagesRetried: 0,
  averageProcessingMs: null,
});
