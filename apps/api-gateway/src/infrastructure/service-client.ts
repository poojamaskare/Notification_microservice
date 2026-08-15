import { Injectable } from '@nestjs/common';
import { AppError, ERROR_CODES, INTERNAL_KEY_HEADER, Logger, REQUEST_ID_HEADER, type ErrorCode } from '@platform/common';
import type { ApiError, Pagination } from '@platform/contracts';

export interface UpstreamResult<T> {
  data: T;
  pagination?: Pagination;
}

export interface CallOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  requestId?: string;
  timeoutMs?: number;
}

/**
 * Typed HTTP client for internal services.
 *
 * Everything the gateway needs from a downstream call is handled once, here:
 * the shared internal key, correlation-ID propagation, a request timeout, and
 * translating an upstream error envelope back into an `AppError` so the client
 * sees the original code (`USER_ALREADY_EXISTS`) rather than a flat 500.
 */
@Injectable()
export class ServiceClient {
  constructor(
    private readonly baseUrl: string,
    private readonly internalApiKey: string,
    private readonly serviceName: string,
    private readonly logger: Logger,
  ) {}

  async call<T>(options: CallOptions): Promise<UpstreamResult<T>> {
    const { method = 'GET', path, body, query, requestId, timeoutMs = 10_000 } = options;

    const url = new URL(path, this.baseUrl);
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value !== undefined && value !== '') url.searchParams.set(key, String(value));
    }

    // Without a timeout a slow dependency turns into a gateway-wide stall.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const startedAt = Date.now();

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          'content-type': 'application/json',
          [INTERNAL_KEY_HEADER]: this.internalApiKey,
          ...(requestId ? { [REQUEST_ID_HEADER]: requestId } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      this.logger.error('Upstream request failed', error, { service: this.serviceName, path, requestId });
      throw AppError.unavailable(`${this.serviceName} is currently unavailable.`);
    } finally {
      clearTimeout(timer);
    }

    const payload = (await response.json().catch(() => null)) as
      | (UpstreamResult<T> & { success: boolean })
      | ApiError
      | null;

    this.logger.debug('Upstream call completed', {
      service: this.serviceName,
      path,
      status: response.status,
      durationMs: Date.now() - startedAt,
      requestId,
    });

    if (!response.ok || !payload || payload.success === false) {
      const upstream = payload as ApiError | null;
      throw new AppError(
        (upstream?.error?.code as ErrorCode) ?? ERROR_CODES.INTERNAL_ERROR,
        response.status >= 400 ? response.status : 502,
        upstream?.error?.message ?? `${this.serviceName} returned an unexpected response.`,
        upstream?.error?.details,
      );
    }

    const success = payload as UpstreamResult<T>;
    return { data: success.data, pagination: success.pagination };
  }

  /** Health probe used by the System Status page; never throws. */
  async health(): Promise<{ ok: boolean; latencyMs: number | null; body?: unknown; error?: string }> {
    const startedAt = Date.now();
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const response = await fetch(new URL('/health', this.baseUrl), {
        headers: { [INTERNAL_KEY_HEADER]: this.internalApiKey },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const body = await response.json().catch(() => null);
      return { ok: response.ok, latencyMs: Date.now() - startedAt, body };
    } catch (error) {
      return { ok: false, latencyMs: null, error: error instanceof Error ? error.message : 'unreachable' };
    }
  }
}

export const USER_SERVICE_CLIENT = Symbol('USER_SERVICE_CLIENT');
export const NOTIFICATION_SERVICE_CLIENT = Symbol('NOTIFICATION_SERVICE_CLIENT');
