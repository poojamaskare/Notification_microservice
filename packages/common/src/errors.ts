/**
 * Domain error codes surfaced to API clients. The code is part of the public
 * API contract — the message is for humans and may change.
 */
export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  USER_NOT_FOUND: 'USER_NOT_FOUND',
  USER_ALREADY_EXISTS: 'USER_ALREADY_EXISTS',
  NOTIFICATION_NOT_FOUND: 'NOTIFICATION_NOT_FOUND',
  RATE_LIMIT_EXCEEDED: 'RATE_LIMIT_EXCEEDED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type ErrorCode = (typeof ERROR_CODES)[keyof typeof ERROR_CODES];

/** Error carrying both an HTTP status and a stable machine-readable code. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message: string, details?: unknown) {
    return new AppError(ERROR_CODES.VALIDATION_ERROR, 400, message, details);
  }
  static unauthorized(message = 'Authentication is required.') {
    return new AppError(ERROR_CODES.UNAUTHORIZED, 401, message);
  }
  static forbidden(message = 'You do not have access to this resource.') {
    return new AppError(ERROR_CODES.FORBIDDEN, 403, message);
  }
  static notFound(code: ErrorCode, message: string) {
    return new AppError(code, 404, message);
  }
  static conflict(code: ErrorCode, message: string) {
    return new AppError(code, 409, message);
  }
  static unavailable(message: string) {
    return new AppError(ERROR_CODES.SERVICE_UNAVAILABLE, 503, message);
  }
}
