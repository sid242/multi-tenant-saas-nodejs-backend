import type { NextFunction, Request, RequestHandler, Response } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';

import { env } from '@/config/env';
import { AUTH_HEADERS, PLATFORM_STAFF_TOKEN_COOKIE } from '@/constants/index';
import { getClientIp } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { authorizePlatformPolicy } from '@/modules/access/pbac/context/platform-policy.context';
import { runWithPolicyEnvironment } from '@/modules/access/pbac/context/policy-environment';
import { isStaffSessionActive } from '@/modules/platform/identity/staff-sessions.repository';
import * as platformRepo from '@/modules/platform/platform.repository';

export { PLATFORM_STAFF_TOKEN_COOKIE };

export interface PlatformStaffJwtPayload extends JwtPayload {
  sub: string;
  email: string;
  type: 'PLATFORM_STAFF';
  roleKey?: string;
  roleId?: string;
}

/**
 * Platform Authentication Guard: Ensures caller is a verified internal SaaS staff member.
 * Platform staff sessions and identities are strictly decoupled from tenant customer users.
 */
export async function requirePlatformAuth(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  let token: string | undefined;

  const header = req.headers.authorization;
  if (header?.startsWith(AUTH_HEADERS.PREFIX)) {
    token = header.slice(AUTH_HEADERS.PREFIX.length).trim();
  } else if (req.cookies?.[PLATFORM_STAFF_TOKEN_COOKIE]) {
    token = req.cookies[PLATFORM_STAFF_TOKEN_COOKIE];
  }

  if (!token) {
    return next(AppError.unauthorized('Platform staff authentication required'));
  }

  try {
    const decoded = jwt.verify(token, env.JWT_PLATFORM_SECRET, {
      audience: ['platform-api', 'platform-enrollment'],
      algorithms: ['HS256'],
    });
    if (!decoded || typeof decoded !== 'object') {
      return next(AppError.unauthorized('Malformed platform staff token'));
    }

    const payload = decoded as PlatformStaffJwtPayload & { typ?: string };

    // Strict boundary enforcement: require explicit STAFF token typ.
    const enrollment = payload.typ === 'ENROLL_2FA' && payload.aud === 'platform-enrollment';
    const enrollmentPaths = ['/auth/2fa/setup', '/auth/2fa/enable', '/auth/logout'];
    if (
      (enrollment && !enrollmentPaths.includes(req.path)) ||
      (!enrollment && (payload.typ !== 'STAFF' || payload.aud !== 'platform-api'))
    ) {
      return next(AppError.unauthorized('Invalid platform staff token type'));
    }

    const staffId = payload.sub;
    if (!staffId) {
      return next(AppError.unauthorized('Platform staff token missing subject'));
    }
    if (!payload.jti || !(await isStaffSessionActive(staffId, payload.jti))) {
      return next(AppError.unauthorized('Platform staff session revoked or expired'));
    }
    req.staffSessionId = payload.jti;

    const staffMember = await platformRepo.findStaffById(staffId);
    if (!staffMember || staffMember.status !== 'ACTIVE') {
      return next(AppError.unauthorized('Platform staff account is deactivated or suspended'));
    }

    if (enrollment && staffMember.twoFactorEnabledAt)
      return next(AppError.unauthorized('Enrollment already completed'));
    if (!enrollment && !staffMember.twoFactorEnabledAt)
      return next(AppError.unauthorized('Two-factor authentication required'));
    const permissions = enrollment
      ? []
      : await platformRepo.getEffectiveStaffPermissionKeys(staffMember.id, staffMember.roleId);
    req.staff = {
      id: staffMember.id,
      email: staffMember.email,
      displayName: staffMember.displayName,
      avatarUrl: staffMember.avatarUrl,
      department: staffMember.department,
      jobTitle: staffMember.jobTitle,
      roleId: staffMember.roleId,
      roleKey: staffMember.roleKey ?? 'STAFF',
      roleName: staffMember.roleName ?? staffMember.roleKey ?? 'Staff',
      permissions,
    };

    return next();
  } catch {
    next(AppError.unauthorized('Invalid or expired platform staff token'));
  }
}

/**
 * Server-Side Platform Permission Check:
 * Enforces deny-by-default authorization for protected platform operations.
 */
export function requirePlatformPermission(requiredPermission: string | string[]): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.staff) {
      return next(AppError.unauthorized('Platform staff authentication required'));
    }

    const isSuperAdmin = req.staff.roleKey === 'SUPER_ADMIN';
    const hasWildcard = req.staff.permissions?.includes('*') ?? false;
    const hasPermission = Array.isArray(requiredPermission)
      ? requiredPermission.some((perm) => req.staff?.permissions?.includes(perm))
      : (req.staff.permissions?.includes(requiredPermission) ?? false);

    if (!isSuperAdmin && !hasWildcard && !hasPermission) {
      const needed = Array.isArray(requiredPermission)
        ? requiredPermission.join(' or ')
        : requiredPermission;
      return next(AppError.forbidden(`Missing required platform permission: ${needed}`));
    }

    try {
      const candidates = (
        Array.isArray(requiredPermission) ? requiredPermission : [requiredPermission]
      ).filter(
        (permission) => isSuperAdmin || hasWildcard || req.staff?.permissions?.includes(permission),
      );
      for (const permission of candidates) {
        if (
          await runWithPolicyEnvironment({ currentTime: new Date(), ip: getClientIp(req) }, () =>
            authorizePlatformPolicy(req, res, permission, next),
          )
        )
          return;
      }
      return next(AppError.forbidden('Access denied by platform policy'));
    } catch (error) {
      return next(error);
    }
  };
}
