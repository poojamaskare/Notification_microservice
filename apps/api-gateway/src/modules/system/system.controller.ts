import { Controller, Get, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ok } from '@platform/common';
import type { Request } from 'express';
import { Public } from '../auth/jwt-auth.guard';
import { SystemService } from './system.service';

@ApiTags('system')
@Controller('system')
export class SystemController {
  constructor(private readonly system: SystemService) {}

  @Public()
  @Get('health')
  @ApiOperation({ summary: 'Gateway liveness — public so orchestrators can probe it' })
  health() {
    return ok({
      status: 'ok',
      service: 'api-gateway',
      uptimeSeconds: Math.round(process.uptime()),
      checkedAt: new Date().toISOString(),
    });
  }

  @Get('services')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Status, latency and topology for every component of the platform' })
  async services() {
    return ok(await this.system.components());
  }

  @Get('overview')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Dashboard counters, processing metrics and recent activity' })
  async overview(@Req() req: Request) {
    return ok(await this.system.overview(req.requestId));
  }
}
