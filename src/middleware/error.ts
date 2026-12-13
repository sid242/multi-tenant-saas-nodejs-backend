import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { ZodError } from 'zod';

import { AppError, DEFAULT_ERROR_MESSAGES } from '@/lib/errors';
import { t } from '@/lib/i18n';
import { localizeZodError } from '@/lib/i18n/zod-error-map';
import { getLocale } from '@/lib/request-context';
import { captureException } from '@/observability/sentry';

/**
 * Handles not found.
 */
export function notFound(req: Request, res: Response): void {
  const localized = t('errors.NOT_FOUND');
  const base = localized !== 'errors.NOT_FOUND' ? localized : 'Resource not found';
  res.status(404).json({
    error: { code: 'NOT_FOUND', message: `${base}: ${req.method} ${req.originalUrl}` },
    requestId: req.id,
  });
}

interface ErrorDescriptor {
  status: number;
  code: string;
  message: string;
  details?: unknown;
  params?: Record<string, unknown>;
}

function resolveErrorDescriptor(err: unknown): ErrorDescriptor {
  if (err instanceof AppError) {
    return {
      status: err.status,
      code: err.code,
      message: err.message,
      details: err.details,
      params: err.params,
    };
  }
  if (err instanceof ZodError) {
    const localizedErr = localizeZodError(err, getLocale());
    const localizedCodeMsg = t('errors.VALIDATION_ERROR');
    return {
      status: 400,
      code: 'VALIDATION_ERROR',
      message:
        localizedCodeMsg !== 'errors.VALIDATION_ERROR' ? localizedCodeMsg : 'Invalid request',
      details: localizedErr.flatten(),
    };
  }
  if (err instanceof jwt.TokenExpiredError) {
    return { status: 401, code: 'TOKEN_EXPIRED', message: 'Token expired' };
  }
  if (err instanceof jwt.JsonWebTokenError) {
    return { status: 401, code: 'UNAUTHORIZED', message: 'Invalid token' };
  }

  const errObj = (typeof err === 'object' && err !== null ? err : {}) as Record<string, unknown>;
  const visited = new Set<object>();
  let cause: unknown = err;
  for (let depth = 0; depth < 5 && typeof cause === 'object' && cause !== null; depth++) {
    if (visited.has(cause)) break;
    visited.add(cause);
    const databaseError = cause as Record<string, unknown>;
    if (databaseError.code === '23505') {
      return { status: 409, code: 'CONFLICT', message: 'Resource already exists' };
    }
    cause = databaseError.cause;
  }
  const expressBodyErrors: Record<string, ErrorDescriptor> = {
    'entity.parse.failed': { status: 400, code: 'BAD_JSON', message: 'Malformed JSON body' },
    'entity.too.large': { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'Payload too large' },
  };
  const errType = typeof errObj.type === 'string' ? errObj.type : '';
  return (
    expressBodyErrors[errType] ?? {
      status: 500,
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong',
    }
  );
}

/**
 * Handles error handler.
 */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const resolved = resolveErrorDescriptor(err);
  const { status, code, details, params } = resolved;
  let { message } = resolved;

  // Look up localized error text for the resolved error code.
  // Only override with the generic i18n text when the error carries the
  // default placeholder (e.g. "Bad request"); preserve specific messages like
  // "24-hour customer service window is closed" so the client and logs see
  // the actionable reason.
  if (!(err instanceof ZodError)) {
    const localizedMsg = t(`errors.${code}`, params);
    if (localizedMsg && localizedMsg !== `errors.${code}`) {
      // AppError with a specific message that differs from the generic i18n
      // default should NOT be overwritten.
      const defaultMessage = t(`errors.${code}`, { ...params, lng: 'en' });
      const hasSpecificMessage =
        err instanceof AppError &&
        message !== defaultMessage &&
        message !== DEFAULT_ERROR_MESSAGES[code];
      if (!hasSpecificMessage) {
        message = localizedMsg;
      }
    }
  }

  const log = req?.log;
  if (log) {
    if (status >= 500) log.error({ err }, 'unhandled error');
    else log.warn({ code, message, details }, 'request failed');
  }

  // Report 5xx unexpected server errors to Sentry
  if (status >= 500) {
    captureException(err, { req });
  }

  res.status(status).json({ error: { code, message, details }, requestId: req?.id });
}
