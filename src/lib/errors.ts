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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
   */
  static conflict(msg = 'Conflict', details?: unknown, params?: Record<string, unknown>): AppError {
    return new AppError(409, msg, 'CONFLICT', details, params);
  }

  /**
   * Handles too many requests.
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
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
   * @param msg - Input parameter.
   * @param details - Input parameter.
   * @param params - Input parameter.
   */
  static serviceUnavailable(
    msg = 'Service unavailable',
    details?: unknown,
    params?: Record<string, unknown>,
  ): AppError {
    return new AppError(503, msg, 'SERVICE_UNAVAILABLE', details, params);
  }
}
