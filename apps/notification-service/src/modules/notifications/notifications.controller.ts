import { Controller, Get, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ok, paginated } from '@platform/common';
import { ListNotificationsQueryDto } from './dto/list-notifications.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'List notifications (paginated, filterable)' })
  async list(@Query() query: ListNotificationsQueryDto) {
    const { notifications, total } = await this.notifications.list(query);
    return paginated(notifications, query.page, query.limit, total);
  }

  @Get('metrics')
  @ApiOperation({ summary: 'Aggregate processing metrics for the dashboard' })
  async metrics() {
    return ok(await this.notifications.metrics());
  }

  @Get('activity')
  @ApiOperation({ summary: 'Recent notification activity feed' })
  async activity() {
    return ok(await this.notifications.recentActivity(10));
  }

  @Get(':id')
  @ApiOperation({ summary: 'Notification detail including per-attempt history' })
  @ApiResponse({ status: 404, description: 'Notification not found.' })
  async findOne(@Param('id', new ParseUUIDPipe({ version: '4' })) id: string) {
    return ok(await this.notifications.findById(id));
  }
}
