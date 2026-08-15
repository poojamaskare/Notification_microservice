export interface GatewayConfig {
  nodeEnv: string;
  port: number;
  frontendUrl: string;
  internalApiKey: string;
  jwt: { secret: string; expiresIn: string };
  services: { user: string; notification: string };
  nats: { monitoringUrl: string };
  rateLimit: { ttlSeconds: number; max: number; authMax: number };
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function loadConfig(): GatewayConfig {
  const secret = required('JWT_SECRET');
  // A short secret is the difference between "signed" and "forgeable".
  if (secret.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');

  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4000),
    frontendUrl: required('FRONTEND_URL'),
    internalApiKey: required('INTERNAL_API_KEY'),
    jwt: { secret, expiresIn: process.env.JWT_EXPIRES_IN ?? '1h' },
    services: {
      user: required('USER_SERVICE_URL'),
      notification: required('NOTIFICATION_SERVICE_URL'),
    },
    // NATS' own HTTP monitoring port, used to report broker health.
    nats: { monitoringUrl: process.env.NATS_MONITORING_URL ?? 'http://nats:8222' },
    rateLimit: {
      ttlSeconds: Number(process.env.RATE_LIMIT_TTL_SECONDS ?? 60),
      max: Number(process.env.RATE_LIMIT_MAX ?? 120),
      authMax: Number(process.env.AUTH_RATE_LIMIT_MAX ?? 10),
    },
  };
}

export const CONFIG = Symbol('GATEWAY_CONFIG');
