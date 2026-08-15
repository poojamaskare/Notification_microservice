import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ComponentStatus } from '@platform/contracts';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { EventConsumer } from '../../infrastructure/messaging/event-consumer';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly consumer: EventConsumer,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe' })
  live() {
    return {
      success: true,
      data: { status: 'ok', service: 'notification-service', uptimeSeconds: Math.round(process.uptime()) },
    };
  }

  @Get()
  @ApiOperation({ summary: 'Readiness probe: database, NATS and consumer topology' })
  async ready() {
    const [database, nats, consumer] = await Promise.all([
      this.probe(() => this.db.ping()),
      this.probe(() => this.consumer.ping()),
      this.consumer.status(),
    ]);
    const healthy = database.status === 'ONLINE' && nats.status === 'ONLINE';

    return {
      success: true,
      data: {
        service: 'notification-service',
        status: healthy ? 'ONLINE' : 'DEGRADED',
        uptimeSeconds: Math.round(process.uptime()),
        checkedAt: new Date().toISOString(),
        dependencies: { database, nats },
        consumer,
      },
    };
  }

  private async probe(check: () => Promise<number>): Promise<{ status: ComponentStatus; latencyMs: number | null; error?: string }> {
    try {
      return { status: 'ONLINE', latencyMs: await check() };
    } catch (error) {
      return { status: 'OFFLINE', latencyMs: null, error: error instanceof Error ? error.message : 'unknown error' };
    }
  }
}
