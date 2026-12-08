/** Fallback messages used by the factories below. The error handler replaces these with translated text. */
export const DEFAULT_ERROR_MESSAGES: Record<string, string> = {
  BAD_REQUEST: 'Bad request',
  UNAUTHORIZED: 'Unauthorized',
  FORBIDDEN: 'Forbidden',
  NOT_FOUND: 'Not found',
  CONFLICT: 'Conflict',
  TOO_MANY_REQUESTS: 'Too many requests',
  INTERNAL_SERVER_ERROR: 'Internal server error',
  SERVICE_UNAVAILABLE: 'Service unavailable',
};

/**
 * Domain error carrying an HTTP status code, machine-readable error code,
 * optional structured details, and i18n interpolation parameters.
 */
export class AppError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;
  public readonly params?: Record<string, unknown>;

  constructor(
    status: number,
    message: string,
    code = 'ERROR',
    details?: unknown,
    params?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
    this.params = params;
  }

  /**
   * Handles bad request.
   */
  static badRequest(
    msg = 'Bad request',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(400, msg, 'BAD_REQUEST', details, params);
  }

  /**
   * Handles unauthorized.
   */
  static unauthorized(
    msg = 'Unauthorized',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(401, msg, 'UNAUTHORIZED', details, params);
  }

  /**
   * Handles forbidden.
   */
  static forbidden(
    msg = 'Forbidden',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(403, msg, 'FORBIDDEN', details, params);
  }

  /**
   * Handles not found.
   */
  static notFound(
    msg = 'Not found',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(404, msg, 'NOT_FOUND', details, params);
  }

  /**
   * Handles conflict.
   */
  static conflict(msg = 'Conflict', details?: unknown, params?: Record<string, unknown>): AppError {
    return new AppError(409, msg, 'CONFLICT', details, params);
  }

  /**
   * Handles too many requests.
   */
  static tooManyRequests(
    msg = 'Too many requests',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(429, msg, 'TOO_MANY_REQUESTS', details, params);
  }

  /**
   * Handles internal.
   */
  static internal(
    msg = 'Internal server error',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(500, msg, 'INTERNAL_SERVER_ERROR', details, params);
  }

  /**
   * Handles service unavailable.
   */
  static serviceUnavailable(
    msg = 'Service unavailable',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(503, msg, 'SERVICE_UNAVAILABLE', details, params);
  }
}
