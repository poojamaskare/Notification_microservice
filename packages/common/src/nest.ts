import {
  ArgumentsHost,
  CallHandler,
  CanActivate,
  Catch,
  ExceptionFilter,
  ExecutionContext,
  HttpException,
  Injectable,
  NestInterceptor,
  NestMiddleware,
} from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { Observable, tap } from 'rxjs';
import { AppError, ERROR_CODES, type ErrorCode } from './errors';
import { Logger } from './logger';

export const REQUEST_ID_HEADER = 'x-request-id';
export const INTERNAL_KEY_HEADER = 'x-internal-key';

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
    authUser?: { sub: string; email: string; role: string };
  }
}

/** Envelope helpers so every service returns the same response shape. */
export const ok = <T>(data: T) => ({ success: true as const, data });
export const paginated = <T>(data: T[], page: number, limit: number, total: number) => ({
  success: true as const,
  data,
  pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
});

/**
 * Assigns (or adopts) a request ID so a single frontend action can be traced
 * across gateway → service → NATS event → consumer logs.
 */
@Injectable()
export class RequestIdMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction) {
    const incoming = req.header(REQUEST_ID_HEADER);
    const requestId = incoming && incoming.length <= 128 ? incoming : randomUUID();
    req.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    next();
  }
}

/** Logs one structured line per completed request. */
@Injectable()
export class RequestLoggingInterceptor implements NestInterceptor {
  constructor(private readonly logger: Logger) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    if (req.path === '/health' || req.path === '/health/live') return next.handle();

    const startedAt = Date.now();
    return next.handle().pipe(
      tap({
        next: () =>
          this.logger.info('Request completed', {
            requestId: req.requestId,
            method: req.method,
            path: req.path,
            status: http.getResponse<Response>().statusCode,
            durationMs: Date.now() - startedAt,
          }),
        error: (error: unknown) =>
          this.logger.warn('Request failed', {
            requestId: req.requestId,
            method: req.method,
            path: req.path,
            durationMs: Date.now() - startedAt,
            reason: error instanceof Error ? error.message : String(error),
          }),
      }),
    );
  }
}

interface NestValidationBody {
  message?: string | string[];
  error?: string;
  code?: string;
}

/**
 * Single exit point for errors. Clients get `{ success, error: { code, message }, requestId }`
 * and never a stack trace; the stack is logged server-side instead.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  constructor(private readonly logger: Logger) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();
    const requestId = req.requestId ?? randomUUID();

    let status = 500;
    let code: ErrorCode | string = ERROR_CODES.INTERNAL_ERROR;
    let message = 'An unexpected error occurred.';
    let details: unknown;

    if (exception instanceof AppError) {
      status = exception.status;
      code = exception.code;
      message = exception.message;
      details = exception.details;
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse() as string | NestValidationBody;
      if (typeof body === 'string') {
        message = body;
      } else {
        const raw = body.message;
        message = Array.isArray(raw) ? 'Request validation failed.' : (raw ?? exception.message);
        if (Array.isArray(raw)) details = raw;
      }
      code = statusToCode(status);
    }

    if (status >= 500) {
      this.logger.error('Unhandled exception', exception, { requestId, path: req.path, method: req.method });
    } else {
      this.logger.warn('Request rejected', { requestId, path: req.path, method: req.method, status, code });
    }

    res.status(status).json({ success: false, error: { code, message, ...(details ? { details } : {}) }, requestId });
  }
}

function statusToCode(status: number): ErrorCode {
  switch (status) {
    case 400:
      return ERROR_CODES.VALIDATION_ERROR;
    case 401:
      return ERROR_CODES.UNAUTHORIZED;
    case 403:
      return ERROR_CODES.FORBIDDEN;
    case 404:
      return ERROR_CODES.NOT_FOUND;
    case 429:
      return ERROR_CODES.RATE_LIMIT_EXCEEDED;
    case 503:
      return ERROR_CODES.SERVICE_UNAVAILABLE;
    default:
      return status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.VALIDATION_ERROR;
  }
}

/**
 * Internal services are only reachable from the gateway inside the compose
 * network, but they still verify a shared key so a leaked port or a rogue pod
 * cannot call them directly. Health endpoints stay open for probes.
 */
@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  constructor(private readonly expectedKey: string) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<Request>();
    if (req.path.startsWith('/health') || req.path.startsWith('/docs')) return true;
    const provided = req.header(INTERNAL_KEY_HEADER);
    if (!provided || !timingSafeEqual(provided, this.expectedKey)) {
      throw AppError.unauthorized('Invalid or missing internal service credentials.');
    }
    return true;
  }
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}
