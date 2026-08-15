import { Controller, Get, HttpCode } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import type { ComponentStatus } from '@platform/contracts';
import { DatabaseService } from '../../infrastructure/database/database.service';
import { EventPublisher } from '../../infrastructure/messaging/event-publisher';

interface DependencyReport {
  status: ComponentStatus;
  latencyMs: number | null;
  error?: string;
}

/**
 * Liveness answers "is the process alive" (never checks dependencies, or a
 * database blip would get the container killed). Readiness answers "can this
 * instance do useful work" and does check them.
 */
@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(
    private readonly db: DatabaseService,
    private readonly events: EventPublisher,
  ) {}

  @Get('live')
  @ApiOperation({ summary: 'Liveness probe' })
  live() {
    return { success: true, data: { status: 'ok', service: 'user-service', uptimeSeconds: Math.round(process.uptime()) } };
  }

  @Get()
  @HttpCode(200)
  @ApiOperation({ summary: 'Readiness probe: database and NATS connectivity' })
  async ready() {
    const [database, nats] = await Promise.all([this.probe(() => this.db.ping()), this.probe(() => this.events.ping())]);
    const healthy = database.status === 'ONLINE' && nats.status === 'ONLINE';

    return {
      success: true,
      data: {
        service: 'user-service',
        status: healthy ? 'ONLINE' : 'DEGRADED',
        uptimeSeconds: Math.round(process.uptime()),
        checkedAt: new Date().toISOString(),
        dependencies: { database, nats },
      },
    };
  }

  private async probe(check: () => Promise<number>): Promise<DependencyReport> {
    try {
      return { status: 'ONLINE', latencyMs: await check() };
    } catch (error) {
      return { status: 'OFFLINE', latencyMs: null, error: error instanceof Error ? error.message : 'unknown error' };
    }
  }
}
