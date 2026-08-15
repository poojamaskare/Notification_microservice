/**
 * Delivery transport abstraction.
 *
 * Business logic depends on this interface only, so swapping the mock for SES,
 * SendGrid or an SMS gateway is a one-line change in the module providers.
 */
export interface SendWelcomeInput {
  recipient: string;
  name: string;
  correlationId?: string;
}

export interface SendResult {
  providerMessageId: string;
  durationMs: number;
}

export interface NotificationProvider {
  readonly name: string;
  sendWelcomeEmail(input: SendWelcomeInput): Promise<SendResult>;
}

export const NOTIFICATION_PROVIDER = Symbol('NOTIFICATION_PROVIDER');

/**
 * Raised when a delivery attempt fails in a way that is worth retrying
 * (timeouts, 5xx, provider outages). Anything else is treated as permanent.
 */
export class DeliveryError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean = true,
  ) {
    super(message);
    this.name = 'DeliveryError';
  }
}
