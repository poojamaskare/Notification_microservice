import { backoffDelayMs, Logger } from '@platform/common';
import type { NotificationServiceConfig } from '../../../config/configuration';
import { MockEmailProvider } from './mock-email.provider';
import { DeliveryError } from './notification-provider';

const silentLogger = new Logger('test', 'error');

const configWith = (overrides: Partial<NotificationServiceConfig['delivery']>) =>
  ({
    delivery: { maxAttempts: 3, retryBaseDelayMs: 10, failureRate: 0, timeoutRate: 0, latencyMs: 0, ...overrides },
  }) as NotificationServiceConfig;

describe('MockEmailProvider', () => {
  it('delivers when the failure rate is 0', async () => {
    const provider = new MockEmailProvider(configWith({}), silentLogger);
    await expect(provider.sendWelcomeEmail({ recipient: 'a@b.com', name: 'A' })).resolves.toMatchObject({
      providerMessageId: expect.stringMatching(/^mock-/),
    });
  });

  it('always fails with a retryable error when the failure rate is 1', async () => {
    const provider = new MockEmailProvider(configWith({ failureRate: 1 }), silentLogger);
    await expect(provider.sendWelcomeEmail({ recipient: 'a@b.com', name: 'A' })).rejects.toBeInstanceOf(DeliveryError);
  });

  it('reports a timeout when the timeout rate is 1', async () => {
    const provider = new MockEmailProvider(configWith({ timeoutRate: 1 }), silentLogger);
    await expect(provider.sendWelcomeEmail({ recipient: 'a@b.com', name: 'A' })).rejects.toThrow(/timeout/i);
  });
});

describe('backoffDelayMs', () => {
  it('grows exponentially and stays within the jitter window', () => {
    for (const [attempt, ceiling] of [
      [1, 1000],
      [2, 2000],
      [3, 4000],
    ] as const) {
      const delay = backoffDelayMs(attempt, 1000, 60_000);
      expect(delay).toBeGreaterThanOrEqual(ceiling / 2);
      expect(delay).toBeLessThanOrEqual(ceiling);
    }
  });

  it('never exceeds the cap, however many attempts have failed', () => {
    expect(backoffDelayMs(50, 1000, 30_000)).toBeLessThanOrEqual(30_000);
  });
});
