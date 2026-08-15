/**
 * Exponential backoff with full jitter, capped.
 *
 * Jitter matters here: without it every consumer replica retries a downstream
 * outage in lockstep and re-creates the thundering herd that caused it.
 */
export function backoffDelayMs(attempt: number, baseMs = 1000, maxMs = 60_000): number {
  const exponential = Math.min(maxMs, baseMs * 2 ** Math.max(0, attempt - 1));
  return Math.round(exponential / 2 + Math.random() * (exponential / 2));
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Retries an operation until it succeeds or `attempts` is exhausted.
 * Used for infrastructure connections at boot — containers start in parallel,
 * so Postgres/NATS are routinely not ready when a service first dials them.
 */
export async function retryAsync<T>(
  operation: () => Promise<T>,
  options: { attempts?: number; baseMs?: number; maxMs?: number; onRetry?: (error: unknown, attempt: number, delayMs: number) => void } = {},
): Promise<T> {
  const { attempts = 10, baseMs = 500, maxMs = 10_000, onRetry } = options;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      const delay = backoffDelayMs(attempt, baseMs, maxMs);
      onRetry?.(error, attempt, delay);
      await sleep(delay);
    }
  }
  throw lastError;
}
