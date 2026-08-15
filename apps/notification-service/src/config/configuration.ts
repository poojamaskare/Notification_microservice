export interface NotificationServiceConfig {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  internalApiKey: string;
  nats: { url: string; user: string; password: string; stream: string; durable: string };
  /** Which transport actually delivers: real SMTP, or the simulator. */
  provider: 'smtp' | 'mock';
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    user?: string;
    password?: string;
    from: string;
  };
  delivery: {
    maxAttempts: number;
    retryBaseDelayMs: number;
    failureRate: number;
    timeoutRate: number;
    latencyMs: number;
  };
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function rate(name: string, fallback: number): number {
  const parsed = Number(process.env[name] ?? fallback);
  if (Number.isNaN(parsed) || parsed < 0 || parsed > 1) {
    throw new Error(`${name} must be a number between 0 and 1`);
  }
  return parsed;
}

export function loadConfig(): NotificationServiceConfig {
  const maxAttempts = Number(process.env.NOTIFICATION_MAX_ATTEMPTS ?? 3);
  if (!Number.isInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > 10) {
    // A hard ceiling here is what makes "no infinite retries" a property of the
    // system rather than a promise in a comment.
    throw new Error('NOTIFICATION_MAX_ATTEMPTS must be an integer between 1 and 10');
  }

  const provider = process.env.NOTIFICATION_PROVIDER ?? 'smtp';
  if (provider !== 'smtp' && provider !== 'mock') {
    throw new Error("NOTIFICATION_PROVIDER must be 'smtp' or 'mock'");
  }

  const smtpPort = Number(process.env.SMTP_PORT ?? 1025);
  if (!Number.isInteger(smtpPort) || smtpPort < 1 || smtpPort > 65535) {
    throw new Error('SMTP_PORT must be a valid port number');
  }

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4002),
    databaseUrl: required('NOTIFICATION_DATABASE_URL'),
    internalApiKey: required('INTERNAL_API_KEY'),
    provider,
    smtp: {
      host: process.env.SMTP_HOST ?? 'mailpit',
      port: smtpPort,
      // Port 465 is implicit TLS; 587 and 1025 negotiate with STARTTLS instead.
      secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : smtpPort === 465,
      user: process.env.SMTP_USER || undefined,
      password: process.env.SMTP_PASSWORD || undefined,
      from: process.env.SMTP_FROM ?? 'Platform <no-reply@platform.local>',
    },
    nats: {
      url: required('NATS_URL'),
      user: required('NATS_NOTIFICATION_SERVICE_USER'),
      password: required('NATS_NOTIFICATION_SERVICE_PASSWORD'),
      stream: process.env.NATS_STREAM ?? 'EVENTS',
      durable: process.env.NATS_DURABLE_CONSUMER ?? 'notification-service',
    },
    delivery: {
      maxAttempts,
      retryBaseDelayMs: Number(process.env.NOTIFICATION_RETRY_BASE_DELAY_MS ?? 2000),
      // Mock-provider knobs. Server-side only — never sent to the frontend.
      failureRate: rate('MOCK_NOTIFICATION_FAILURE_RATE', 0),
      timeoutRate: rate('MOCK_NOTIFICATION_TIMEOUT_RATE', 0),
      latencyMs: Number(process.env.MOCK_NOTIFICATION_LATENCY_MS ?? 100),
    },
  };
}

export const CONFIG = Symbol('NOTIFICATION_SERVICE_CONFIG');
