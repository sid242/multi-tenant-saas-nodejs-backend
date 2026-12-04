import type { NextFunction, Request, Response } from 'express';

import { ACCESS_TOKEN_COOKIE, AUTH_HEADERS } from '@/constants/index';
import { AppError } from '@/lib/errors';
import { requireSupportOrUser } from '@/middleware/support';
import {
  assertAccessTokenActive,
  verifyAccessToken,
  verifySupportToken,
} from '@/modules/auth/tokens';

/**
 * Express middleware requiring auth.
 * @param req - Input parameter.
 * @param next - Input parameter.
 */
export async function requireAuth(req: Request, _res: Response, next: NextFunction): Promise<void> {
  let token: string | undefined;

  const header = req.headers.authorization;
  if (header?.startsWith(AUTH_HEADERS.PREFIX)) {
    token = header.slice(AUTH_HEADERS.PREFIX.length).trim();
  } else if (req.cookies?.[ACCESS_TOKEN_COOKIE]) {
    token = req.cookies[ACCESS_TOKEN_COOKIE];
  }

  if (!token) return next(AppError.unauthorized());

  try {
    try {
      const payload = verifyAccessToken(token);
      if (payload?.typ !== 'USER') {
        return next(AppError.unauthorized('Invalid access token type'));
      }
      await assertAccessTokenActive(payload, {
        legacyImpersonationCleanup: req.baseUrl + req.path === '/api/v1/auth/stop-impersonate',
      });
      req.user = { id: payload.sub as string, authMethod: payload.authMethod ?? 'PASSWORD' };
      req.authMethod = payload.authMethod ?? 'PASSWORD';
      req.tokenIat = payload.iat;
      req.sid = typeof payload.sid === 'string' ? payload.sid : undefined;

      if (payload.impersonated) {
        req.isImpersonated = true;
        req.impersonator = {
          userId: String(payload.impersonatorId ?? ''),
          role: String(payload.impersonatorType ?? 'USER'),
          reason: 'Active impersonation session',
          sessionId: String(payload.sessionId ?? ''),
        };
      }

      return next();
    } catch (primaryErr) {
      // Fallback: Check if the token is a valid active support token
      try {
        verifySupportToken(token);
        return requireSupportOrUser(req, _res, next);
      } catch {
        throw primaryErr;
      }
    }
  } catch (error) {
    if (error instanceof AppError) return next(error);
    next(AppError.unauthorized('Invalid or expired access token'));
  }
}

/**
 * Handles optional auth.
 * @param req - Input parameter.
 * @param next - Input parameter.
 */
export async function optionalAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    let token: string | undefined;
    const header = req.headers.authorization;
    if (header?.startsWith(AUTH_HEADERS.PREFIX)) {
      token = header.slice(AUTH_HEADERS.PREFIX.length).trim();
    } else if (req.cookies?.[ACCESS_TOKEN_COOKIE]) {
      token = req.cookies[ACCESS_TOKEN_COOKIE];
    }
    if (token) {
      const payload = verifyAccessToken(token);
      if (payload?.typ === 'USER') {
        await assertAccessTokenActive(payload);
        req.user = { id: payload.sub as string, authMethod: payload.authMethod ?? 'PASSWORD' };
        req.authMethod = payload.authMethod ?? 'PASSWORD';
        req.tokenIat = payload.iat;
      }
    }
  } catch {
    // Soft failure for optional auth: proceed unauthenticated
  }
  next();
}
