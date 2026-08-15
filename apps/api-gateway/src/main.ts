import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Logger, REQUEST_ID_HEADER } from '@platform/common';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { CONFIG, type GatewayConfig } from './config/configuration';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { bufferLogs: true, logger: false });
  const config = app.get<GatewayConfig>(CONFIG);
  const logger = app.get(Logger);

  // Every public route lives under /api; Swagger stays at /docs.
  app.setGlobalPrefix('api', { exclude: ['docs'] });

  app.use(helmet({ contentSecurityPolicy: false })); // Swagger UI needs inline styles

  // Explicit origin allow-list — never '*', which would also disable
  // credentialed requests from behaving predictably.
  app.enableCors({
    origin: config.frontendUrl.split(',').map((origin) => origin.trim()),
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['content-type', 'authorization', REQUEST_ID_HEADER],
    exposedHeaders: [REQUEST_ID_HEADER],
    credentials: true,
    maxAge: 600,
  });

  // The gateway sits behind a proxy in most deployments; trusting it is what
  // makes per-IP rate limiting count the real client.
  app.getHttpAdapter().getInstance().set('trust proxy', 1);

  const swagger = new DocumentBuilder()
    .setTitle('Microservices Platform API')
    .setDescription(
      'Public API for the User & Notification platform. All responses use the envelope ' +
        '`{ success, data | error, requestId }`. Authenticate with `POST /api/auth/login`, then send ' +
        '`Authorization: Bearer <token>`.',
    )
    .setVersion('1.0')
    .addBearerAuth()
    .addServer('/')
    .build();
  SwaggerModule.setup('docs', app, SwaggerModule.createDocument(app, swagger), {
    swaggerOptions: { persistAuthorization: true },
  });

  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  logger.info('api-gateway listening', { port: config.port, env: config.nodeEnv, docs: '/docs' });
}

bootstrap().catch((error) => {
  new Logger('api-gateway').error('Fatal startup error', error);
  process.exit(1);
});
