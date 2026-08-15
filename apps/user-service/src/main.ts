import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger } from '@platform/common';
import { AppModule } from './app.module';
import { CONFIG, type UserServiceConfig } from './config/configuration';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, logger: false });
  const config = app.get<UserServiceConfig>(CONFIG);
  const logger = app.get(Logger);

  // Internal service: no browser ever calls it, so no CORS is configured.
  const swagger = new DocumentBuilder()
    .setTitle('User Service (internal)')
    .setDescription('Owns user identity and publishes user.* domain events. Requires the x-internal-key header.')
    .setVersion('1.0')
    .addApiKey({ type: 'apiKey', name: 'x-internal-key', in: 'header' }, 'internal-key')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger));

  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  logger.info('user-service listening', { port: config.port, env: config.nodeEnv });
}

bootstrap().catch((error) => {
  new Logger('user-service').error('Fatal startup error', error);
  process.exit(1);
});
