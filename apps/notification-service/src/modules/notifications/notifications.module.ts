import { Module } from '@nestjs/common';
import { Logger } from '@platform/common';
import { CONFIG, type NotificationServiceConfig } from '../../config/configuration';
import { NotificationsController } from './notifications.controller';
import { NotificationsRepository } from './notifications.repository';
import { NotificationsService } from './notifications.service';
import { UserCreatedHandler } from './processing/user-created.handler';
import { MockEmailProvider } from './providers/mock-email.provider';
import { NOTIFICATION_PROVIDER } from './providers/notification-provider';
import { SmtpEmailProvider } from './providers/smtp-email.provider';

@Module({
  controllers: [NotificationsController],
  providers: [
    NotificationsService,
    NotificationsRepository,
    UserCreatedHandler,
    // The only place the transport is chosen. NOTIFICATION_PROVIDER=smtp
    // delivers real mail; =mock simulates failures so the retry and FAILED
    // paths can be demonstrated on demand.
    {
      provide: NOTIFICATION_PROVIDER,
      useFactory: (config: NotificationServiceConfig, logger: Logger) =>
        config.provider === 'smtp' ? new SmtpEmailProvider(config, logger) : new MockEmailProvider(config, logger),
      inject: [CONFIG, Logger],
    },
  ],
  exports: [UserCreatedHandler, NotificationsService],
})
export class NotificationsModule {}
