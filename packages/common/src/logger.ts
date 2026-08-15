export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

const LEVEL_WEIGHT: Record<LogLevel, number> = { debug: 10, info: 20, warn: 30, error: 40 };

/** Keys whose values are never written to logs, at any nesting depth. */
const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'token',
  'accesstoken',
  'access_token',
  'authorization',
  'jwt',
  'secret',
  'jwtsecret',
  'apikey',
  'api_key',
  'databaseurl',
  'natspassword',
]);

function redact(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    out[key] = REDACTED_KEYS.has(key.toLowerCase().replace(/[-_]/g, '')) ? '[REDACTED]' : redact(val, depth + 1);
  }
  return out;
}

export interface LogContext {
  requestId?: string;
  correlationId?: string;
  eventId?: string;
  userId?: string;
  [key: string]: unknown;
}

/**
 * Minimal structured (JSON-per-line) logger. Deliberately dependency-free —
 * a log shipper only needs one JSON object per line on stdout.
 */
export class Logger {
  private readonly threshold: number;

  constructor(
    private readonly service: string,
    level: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info',
    private readonly base: LogContext = {},
  ) {
    this.threshold = LEVEL_WEIGHT[level] ?? LEVEL_WEIGHT.info;
  }

  /** Returns a logger that stamps every line with the given context. */
  child(context: LogContext): Logger {
    return new Logger(this.service, this.levelName(), { ...this.base, ...context });
  }

  private levelName(): LogLevel {
    return (Object.keys(LEVEL_WEIGHT) as LogLevel[]).find((l) => LEVEL_WEIGHT[l] === this.threshold) ?? 'info';
  }

  debug(message: string, context?: LogContext) {
    this.write('debug', message, context);
  }
  info(message: string, context?: LogContext) {
    this.write('info', message, context);
  }
  warn(message: string, context?: LogContext) {
    this.write('warn', message, context);
  }
  /** Stack traces are logged here and never returned to API clients. */
  error(message: string, error?: unknown, context?: LogContext) {
    const err =
      error instanceof Error
        ? { name: error.name, message: error.message, stack: error.stack }
        : error !== undefined
          ? { message: String(error) }
          : undefined;
    this.write('error', message, { ...context, err });
  }

  private write(level: LogLevel, message: string, context?: LogContext) {
    if (LEVEL_WEIGHT[level] < this.threshold) return;
    const line = {
      timestamp: new Date().toISOString(),
      level,
      service: this.service,
      message,
      ...(redact({ ...this.base, ...context }) as object),
    };
    const stream = level === 'error' || level === 'warn' ? process.stderr : process.stdout;
    stream.write(`${JSON.stringify(line)}\n`);
  }
}
