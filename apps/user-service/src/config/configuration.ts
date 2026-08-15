/**
 * Every environment-dependent value is read exactly once, here. Nothing else in
 * the service touches `process.env`, so configuration mistakes fail loudly at
 * boot instead of at 3am inside a request handler.
 */
export interface UserServiceConfig {
  nodeEnv: string;
  port: number;
  databaseUrl: string;
  internalApiKey: string;
  nats: { url: string; user: string; password: string; stream: string };
  admin: { email: string; password: string; name: string };
  bcryptRounds: number;
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

export function loadConfig(): UserServiceConfig {
  return {
    nodeEnv: process.env.NODE_ENV ?? 'development',
    port: Number(process.env.PORT ?? 4001),
    databaseUrl: required('USER_DATABASE_URL'),
    internalApiKey: required('INTERNAL_API_KEY'),
    nats: {
      url: required('NATS_URL'),
      user: required('NATS_USER_SERVICE_USER'),
      password: required('NATS_USER_SERVICE_PASSWORD'),
      stream: process.env.NATS_STREAM ?? 'EVENTS',
    },
    admin: {
      email: (process.env.ADMIN_EMAIL ?? 'admin@example.com').toLowerCase(),
      password: required('ADMIN_PASSWORD'),
      name: process.env.ADMIN_NAME ?? 'Platform Admin',
    },
    // 10 rounds keeps local logins snappy; raise via env in production.
    bcryptRounds: Number(process.env.BCRYPT_ROUNDS ?? 10),
  };
}

export const CONFIG = Symbol('USER_SERVICE_CONFIG');
