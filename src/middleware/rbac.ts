import type { NextFunction, Request, RequestHandler, Response } from 'express';

import { AppError } from '@/lib/errors';

/**
 * Express middleware requiring permission.
 * @param permission - Input parameter.
 */
export function requirePermission(permission: string): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.permissions) {
      return next(AppError.forbidden('Tenant context and permissions not established'));
    }

    const hasWildcard = req.permissions.includes('*');
    const hasExplicitPerm = req.permissions.includes(permission);

    if (!hasWildcard && !hasExplicitPerm) {
      return next(AppError.forbidden(`Missing required permission: ${permission}`));
    }

    next();
  };
}

/**
 * Express middleware requiring permissions.
 * @param permissionsList - Input parameter.
 */
export function requirePermissions(permissionsList: string[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.permissions) {
      return next(AppError.forbidden('Tenant context and permissions not established'));
    }

    const hasWildcard = req.permissions.includes('*');
    if (hasWildcard) return next();

    const missing = permissionsList.filter((p) => !req.permissions!.includes(p));
    if (missing.length > 0) {
      return next(AppError.forbidden(`Missing required permissions: ${missing.join(', ')}`));
    }

    next();
  };
}

/**
 * Express middleware requiring any permission.
 * @param permissionsList - Input parameter.
 */
export function requireAnyPermission(permissionsList: string[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.permissions) {
      return next(AppError.forbidden('Tenant context and permissions not established'));
    }

    const hasWildcard = req.permissions.includes('*');
    if (hasWildcard) return next();

    const hasAny = permissionsList.some((p) => req.permissions!.includes(p));
    if (!hasAny) {
      return next(AppError.forbidden(`Requires at least one of: ${permissionsList.join(', ')}`));
    }

    next();
  };
}
