import type { ApiError, Pagination } from '@platform/contracts';

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

/**
 * The JWT lives in sessionStorage: it is cleared when the tab closes and is
 * never sent to a third-party origin.
 *
 * ponytail: the stronger option is an httpOnly, SameSite=Strict cookie issued
 * by a Next.js route handler acting as a BFF, which puts the token out of reach
 * of any XSS. That is the upgrade path if this ever handles real accounts.
 */
const TOKEN_KEY = 'platform.access_token';
const USER_KEY = 'platform.user';

export const tokenStore = {
  get: () => (typeof window === 'undefined' ? null : window.sessionStorage.getItem(TOKEN_KEY)),
  set: (token: string) => window.sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => {
    window.sessionStorage.removeItem(TOKEN_KEY);
    window.sessionStorage.removeItem(USER_KEY);
  },
  getUser: <T>(): T | null => {
    if (typeof window === 'undefined') return null;
    const raw = window.sessionStorage.getItem(USER_KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  },
  setUser: (user: unknown) => window.sessionStorage.setItem(USER_KEY, JSON.stringify(user)),
};

/** Error carrying the gateway's machine-readable code and request id. */
export class ApiRequestError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }

  get isAuthError() {
    return this.status === 401;
  }
}

export interface ApiResult<T> {
  data: T;
  pagination?: Pagination;
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  query?: Record<string, string | number | undefined | null>;
  signal?: AbortSignal;
}

/**
 * Single place the browser talks to the API Gateway. Internal service endpoints
 * are never called directly from the frontend.
 */
export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const { method = 'GET', body, query, signal } = options;

  const url = new URL(`/api${path}`, API_URL);
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value));
  }

  const token = tokenStore.get();

  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch {
    // Distinguish "the network/gateway is unreachable" from an API-level error
    // so the UI can offer a retry rather than a validation message.
    throw new ApiRequestError('NETWORK_ERROR', 0, 'Unable to reach the API Gateway. Check that the platform is running.');
  }

  const payload = (await response.json().catch(() => null)) as (ApiResult<T> & { success: boolean }) | ApiError | null;

  if (!response.ok || !payload || payload.success === false) {
    const error = payload as ApiError | null;
    throw new ApiRequestError(
      error?.error?.code ?? 'UNKNOWN_ERROR',
      response.status,
      error?.error?.message ?? 'Something went wrong. Please try again.',
      error?.requestId,
    );
  }

  const success = payload as ApiResult<T>;
  return { data: success.data, pagination: success.pagination };
}
