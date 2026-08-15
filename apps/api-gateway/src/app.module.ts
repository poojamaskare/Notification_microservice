import { Global, MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AllExceptionsFilter, Logger, RequestIdMiddleware, RequestLoggingInterceptor } from '@platform/common';
import { CONFIG, loadConfig, type GatewayConfig } from './config/configuration';
import {
  NOTIFICATION_SERVICE_CLIENT,
  ServiceClient,
  USER_SERVICE_CLIENT,
} from './infrastructure/service-client';
import { AuthModule } from './modules/auth/auth.module';
import { JwtAuthGuard } from './modules/auth/jwt-auth.guard';
import { NotificationsController } from './modules/notifications/notifications.controller';
import { SystemController } from './modules/system/system.controller';
import { SystemService } from './modules/system/system.service';
import { UsersController } from './modules/users/users.controller';

/** Config, logging and the two downstream service clients. */
@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: loadConfig },
    { provide: Logger, useFactory: () => new Logger('api-gateway') },
    {
      provide: USER_SERVICE_CLIENT,
      useFactory: (config: GatewayConfig, logger: Logger) =>
        new ServiceClient(config.services.user, config.internalApiKey, 'user-service', logger),
      inject: [CONFIG, Logger],
    },
    {
      provide: NOTIFICATION_SERVICE_CLIENT,
      useFactory: (config: GatewayConfig, logger: Logger) =>
        new ServiceClient(config.services.notification, config.internalApiKey, 'notification-service', logger),
      inject: [CONFIG, Logger],
    },
  ],
  exports: [CONFIG, Logger, USER_SERVICE_CLIENT, NOTIFICATION_SERVICE_CLIENT],
})
class InfrastructureModule {}

@Module({
  imports: [
    InfrastructureModule,
    AuthModule,
    ThrottlerModule.forRootAsync({
      inject: [CONFIG],
      useFactory: (config: GatewayConfig) => ({
        throttlers: [{ ttl: config.rateLimit.ttlSeconds * 1000, limit: config.rateLimit.max }],
      }),
    }),
  ],
  controllers: [UsersController, NotificationsController, SystemController],
  providers: [
    SystemService,
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    },
    { provide: APP_FILTER, useFactory: (logger: Logger) => new AllExceptionsFilter(logger), inject: [Logger] },
    { provide: APP_INTERCEPTOR, useFactory: (logger: Logger) => new RequestLoggingInterceptor(logger), inject: [Logger] },
    // Order matters: rate limiting runs before authentication so a flood of
    // unauthenticated requests is rejected without any JWT work.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*splat');
  }
}
