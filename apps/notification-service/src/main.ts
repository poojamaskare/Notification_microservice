import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from '@platform/common';
import { AppModule } from './app.module';
import { CONFIG, type NotificationServiceConfig } from './config/configuration';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, logger: false });
  const config = app.get<NotificationServiceConfig>(CONFIG);
  const logger = app.get(Logger);

  const swagger = new DocumentBuilder()
    .setTitle('Notification Service (internal)')
    .setDescription(
      'Consumes user.created from NATS JetStream and delivers notifications. HTTP surface is read-only; ' +
        'notifications are created by events, never by API calls. Requires the x-internal-key header.',
    )
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', name: 'x-internal-key', in: 'header' }, 'internal-key')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger));

  // Lets the consumer stop pulling and drain in-flight messages on SIGTERM.
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  logger.info('notification-service listening', {
    port: config.port,
    env: config.nodeEnv,
    maxAttempts: config.delivery.maxAttempts,
    mockFailureRate: config.delivery.failureRate,
  });
}

bootstrap().catch((error) => {
  new Logger('notification-service').error('Fatal startup error', error);
  process.exit(1);
});
