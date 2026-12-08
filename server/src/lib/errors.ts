/**
 * Application error taxonomy.
 * Every failure the API can produce maps to one of these so the HTTP layer
 * never has to guess a status code and clients always get a stable `code`.
 */
export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly expose: boolean;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.expose = status < 500;
  }
}

export const badRequest = (message: string, details?: unknown) =>
  new AppError(400, 'BAD_REQUEST', message, details);

export const validationFailed = (details: unknown) =>
  new AppError(422, 'VALIDATION_FAILED', 'The submitted data is invalid.', details);

export const unauthorized = (message = 'Authentication is required.') =>
  new AppError(401, 'UNAUTHENTICATED', message);

export const forbidden = (message = 'You do not have permission to perform this action.') =>
  new AppError(403, 'FORBIDDEN', message);

export const notFound = (message = 'The requested resource does not exist.') =>
  new AppError(404, 'NOT_FOUND', message);

export const conflict = (message: string, details?: unknown) =>
  new AppError(409, 'CONFLICT', message, details);

export const tooManyRequests = (message: string, retryAfterSeconds: number) =>
  new AppError(429, 'RATE_LIMITED', message, { retryAfterSeconds });

export const serverError = (message = 'An unexpected error occurred.') =>
  new AppError(500, 'INTERNAL_ERROR', message);

export const isAppError = (e: unknown): e is AppError => e instanceof AppError;
