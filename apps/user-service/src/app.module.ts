import { Global, MiddlewareConsumer, Module, NestModule, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR, APP_PIPE } from '@nestjs/core';
import {
  AllExceptionsFilter,
  InternalApiKeyGuard,
  Logger,
  RequestIdMiddleware,
  RequestLoggingInterceptor,
} from '@platform/common';
import { CONFIG, loadConfig, type UserServiceConfig } from './config/configuration';
import { DatabaseService } from './infrastructure/database/database.service';
import { EventPublisher } from './infrastructure/messaging/event-publisher';
import { HealthController } from './modules/health/health.controller';
import { UsersModule } from './modules/users/users.module';

/** Configuration, logging, database and messaging — available everywhere. */
@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: loadConfig },
    { provide: Logger, useFactory: () => new Logger('user-service') },
    DatabaseService,
    EventPublisher,
  ],
  exports: [CONFIG, Logger, DatabaseService, EventPublisher],
})
class InfrastructureModule {}

@Module({
  imports: [InfrastructureModule, UsersModule],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_PIPE,
      useValue: new ValidationPipe({
        whitelist: true, // drop unknown properties rather than persisting them
        forbidNonWhitelisted: true, // ...and reject requests that send them
        transform: true,
        transformOptions: { enableImplicitConversion: false },
      }),
    },
    { provide: APP_FILTER, useFactory: (logger: Logger) => new AllExceptionsFilter(logger), inject: [Logger] },
    {
      provide: APP_INTERCEPTOR,
      useFactory: (logger: Logger) => new RequestLoggingInterceptor(logger),
      inject: [Logger],
    },
    {
      provide: APP_GUARD,
      useFactory: (config: UserServiceConfig) => new InternalApiKeyGuard(config.internalApiKey),
      inject: [CONFIG],
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestIdMiddleware).forRoutes('*splat');
  }
}
