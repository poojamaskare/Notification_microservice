import { Global, MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import {
  AllExceptionsFilter,
  InternalApiKeyGuard,
  Logger,
  RequestIdMiddleware,
  RequestLoggingInterceptor,
} from '@platform/common';
import { CONFIG, loadConfig, type NotificationServiceConfig } from './config/configuration';
import { DatabaseService } from './infrastructure/database/database.service';
import { EventConsumer } from './infrastructure/messaging/event-consumer';
import { HealthController } from './modules/health/health.controller';
import { NotificationsModule } from './modules/notifications/notifications.module';

@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: loadConfig },
    { provide: Logger, useFactory: () => new Logger('notification-service') },
    DatabaseService,
  ],
  exports: [CONFIG, Logger, DatabaseService],
})
class InfrastructureModule {}

@Module({
  imports: [InfrastructureModule, NotificationsModule],
  controllers: [HealthController],
  providers: [
    EventConsumer,
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    },
    { provide: APP_FILTER, useFactory: (logger: Logger) => new AllExceptionsFilter(logger), inject: [Logger] },
    { provide: APP_INTERCEPTOR, useFactory: (logger: Logger) => new RequestLoggingInterceptor(logger), inject: [Logger] },
    {
      provide: APP_GUARD,
      useFactory: (config: NotificationServiceConfig) => new InternalApiKeyGuard(config.internalApiKey),
      inject: [CONFIG],
    },
  ],
  exports: [EventConsumer],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*splat');
  }
}
