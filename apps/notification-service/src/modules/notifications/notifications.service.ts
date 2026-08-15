import { Injectable } from '@nestjs/common';
import { AppError, ERROR_CODES } from '@platform/common';
import type { ActivityItem, NotificationDto, NotificationMetrics } from '@platform/contracts';
import type { ListNotificationsQueryDto } from './dto/list-notifications.dto';
import { NotificationsRepository } from './notifications.repository';

/**
 * Read-side of the notification domain. Writes happen only through the event
 * handler — there is deliberately no HTTP endpoint that creates a notification,
 * because notifications exist as a consequence of events, not of API calls.
 */
@Injectable()
export class NotificationsService {
  constructor(private readonly repository: NotificationsRepository) {}

  async list(query: ListNotificationsQueryDto): Promise<{ notifications: NotificationDto[]; total: number }> {
    const { rows, total } = await this.repository.list(query);
    return { notifications: rows, total };
  }

  async findById(id: string): Promise<NotificationDto> {
    const notification = await this.repository.findById(id);
    if (!notification) throw AppError.notFound(ERROR_CODES.NOTIFICATION_NOT_FOUND, 'Notification not found.');
    return notification;
  }

  metrics(): Promise<NotificationMetrics> {
    return this.repository.metrics();
  }

  recentActivity(limit = 10): Promise<ActivityItem[]> {
    return this.repository.recentActivity(limit);
  }
}
