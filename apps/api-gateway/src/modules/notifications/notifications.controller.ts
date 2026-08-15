import { Controller, Get, Inject, Param, ParseUUIDPipe, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ok, paginated } from '@platform/common';
import type { NotificationDto, NotificationMetrics } from '@platform/contracts';
import type { Request } from 'express';
import { NOTIFICATION_SERVICE_CLIENT, ServiceClient } from '../../infrastructure/service-client';
import { ListNotificationsQueryDto } from './dto/notification.dto';

@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(NOTIFICATION_SERVICE_CLIENT) private readonly notificationService: ServiceClient) {}

  @Get()
  @ApiOperation({ summary: 'List notifications with status filter, search and pagination' })
  async list(@Query() query: ListNotificationsQueryDto, @Req() req: Request) {
    const { data, pagination } = await this.notificationService.call<NotificationDto[]>({
      path: '/notifications',
      query: { ...query },
      requestId: req.requestId,
    });
    return paginated(data, pagination?.page ?? query.page, pagination?.limit ?? query.limit, pagination?.total ?? data.length);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Processing metrics: sent, pending, failed, retried, average duration' })
  async metrics(@Req() req: Request) {
    const { data } = await this.notificationService.call<NotificationMetrics>({
      path: '/notifications/metrics',
      requestId: req.requestId,
    });
    return ok(data);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Notification detail including the full per-attempt history' })
  @ApiResponse({ status: 404, description: 'Notification not found.' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string, @Req() req: Request) {
    const { data } = await this.notificationService.call<NotificationDto>({
      path: `/notifications/${id}`,
      requestId: req.requestId,
    });
    return ok(data);
  }
}
