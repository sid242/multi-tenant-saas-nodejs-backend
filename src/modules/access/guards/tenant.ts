import type { NextFunction, Request, Response } from 'express';

import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { redis } from '@/config/redis';
import { getLatestSchemaTag, isSchemaVersionCurrent } from '@/db/schema-version';
import { runWithTenantDb, tenantDb } from '@/db/tenancy/context';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { hasValidBffSecret } from '@/lib/bff-secret';
import { cache } from '@/lib/cache';
import { getClientIp } from '@/lib/client-ip';
import { AppError } from '@/lib/errors';
import { resolveLocale } from '@/lib/i18n';
import { setRequestLocale } from '@/lib/request-context';
import { SUPPORT_SCOPE_PRESETS } from '@/middleware/support';
import { resolveUserPermissions, SYSTEM_ROLES } from '@/modules/access/rbac/rbac.service';
import { isSsoAuthMethod } from '@/modules/identity/sso/sso.auth-method';
import { ssoRepo } from '@/modules/identity/sso/sso.repository';
import * as usersRepo from '@/modules/identity/users/users.repository';
import * as platformRepo from '@/modules/platform/platform.repository';
import * as tenantSettingsRepo from '@/modules/tenants/tenant-settings.repository';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    num = (num << 8) | octet;
  }
  return num >>> 0;
}

function isIpAllowedByList(clientIp: string | undefined, allowlist: string[]): boolean {
  if (!clientIp) return false;
  const normalizedClient = clientIp.replace(/^::ffff:/, '').trim();
  for (const rawEntry of allowlist) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    if (entry.includes('/')) {
      const [network, prefixStr] = entry.split('/');
      const prefix = Number(prefixStr);
      const clientInt = ipv4ToInt(normalizedClient);
      const netInt = network ? ipv4ToInt(network) : null;
      if (
        clientInt !== null &&
        netInt !== null &&
        Number.isInteger(prefix) &&
        prefix >= 0 &&
        prefix <= 32
      ) {
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        if ((clientInt & mask) === (netInt & mask)) return true;
      }
    } else if (entry === normalizedClient) {
      return true;
    }
  }
  return false;
}

/**
 * Checks whether rls pilot enabled.
 */
export function isRlsPilotEnabled(
  tenant?: { databaseMode?: string; metadata?: unknown },
  req?: Request,
): boolean {
  const mode = tenant?.databaseMode ?? req?.tenant?.databaseMode;
  // Dedicated database mode is already isolated at the database instance level
  if (mode === 'dedicated') {
    return false;
  }

  // Shared production databases must always enforce tenant row isolation.
  if (env.NODE_ENV === 'production') return true;

  const meta = (tenant?.metadata ?? req?.tenant?.metadata) as Record<string, unknown> | undefined;

  // Audited kill switch: explicit metadata.enforceRls === false disables RLS if ever needed
  if (meta && typeof meta === 'object' && meta.enforceRls === false) {
    logger.warn(
      { tenantId: req?.tenant?.id },
      'RLS enforcement bypassed via explicit tenant metadata.enforceRls=false kill switch',
    );
    return false;
  }

  // 1. Global toggle via environment variable
  if (env.RLS_ENFORCEMENT_PILOT) {
    return true;
  }

  // 2. Per-tenant metadata flag (canary rollout)
  if (meta && typeof meta === 'object') {
    if (meta.enforceRls === true || meta.rlsPilot === true || meta.enableRlsTransaction === true) {
      return true;
    }
  }

  // 3. Request-level canary header (non-production only)
  const pilotHeader = req?.headers?.['x-rls-pilot'] || req?.headers?.['x-enforce-rls'];
  if (pilotHeader === 'true' || pilotHeader === '1') {
    return true;
  }

  return false;
}

export { hasValidBffSecret } from '@/lib/bff-secret';

async function extractTenantIdentifier(req: Request): Promise<string | undefined> {
  const rawHeader = req.headers?.['x-tenant-id'];
  const headerTenantId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (headerTenantId && hasValidBffSecret(req)) {
    return headerTenantId;
  }

  if (typeof req.params?.tenantId === 'string') {
    return req.params.tenantId;
  }

  if (req.user && 'tenantId' in req.user) {
    const userTenantId = (req.user as { tenantId?: unknown }).tenantId;
    if (typeof userTenantId === 'string') return userTenantId;
  }

  if (req.user?.id) {
    try {
      const userTenants = await tenantsRepo.findUserTenants(req.user.id);
      if (userTenants?.length === 1 && userTenants?.[0]?.id) {
        return userTenants[0].id;
      }
    } catch {
      /* ignore lookup failure */
    }
  }

  return undefined;
}

async function applySupportSessionContext(
  req: Request,
  tenantId: string,
): Promise<Awaited<ReturnType<typeof platformRepo.findSupportSessionById>> | null> {
  const supportSessionHeader = req.headers['x-support-session-id'];
  const supportSessionId = Array.isArray(supportSessionHeader)
    ? supportSessionHeader[0]
    : supportSessionHeader;

  if (!supportSessionId || !req.staff?.id) return null;

  const session = await platformRepo.findSupportSessionById(supportSessionId);
  if (
    !session ||
    session.status !== 'ACTIVE' ||
    session.tenantId !== tenantId ||
    session.staffId !== req.staff.id ||
    new Date(session.expiresAt) <= new Date()
  ) {
    return null;
  }

  req.supportSession = {
    id: session.id,
    sessionId: session.id,
    staffId: session.staffId,
    tenantId: session.tenantId,
    mode: session.mode as 'TENANT_SCOPED' | 'AS_MEMBER',
    scope: session.scope as 'READ_ONLY' | 'ASSIST' | 'FULL' | 'FULL_ADMIN',
    targetUserId: session.targetUserId,
    targetMemberId: session.targetMemberId,
    reason: session.reason,
    expiresAt: session.expiresAt,
  };
  req.isImpersonated = true;

  if (session.targetUserId) {
    const targetUser = await usersRepo.findById(session.targetUserId);
    if (targetUser) {
      req.impersonator = {
        userId: req.user?.id ?? req.staff?.id ?? session.staffId,
        role: 'SUPPORT_STAFF',
        reason: session.reason,
        sessionId: session.id,
      };
      req.user = { id: targetUser.id, status: targetUser.status };
    }
  }

  return session;
}

async function enforceWorkspaceSso(
  req: Request,
  tenant: NonNullable<Awaited<ReturnType<typeof tenantsRepo.findTenantById>>>,
  member: NonNullable<Awaited<ReturnType<typeof tenantsRepo.findTenantMember>>>,
): Promise<void> {
  if (!req.user?.id) return;

  const ssoConfig = await ssoRepo.findConfigByTenantId(tenant.id);
  if (ssoConfig?.status !== 'ACTIVE' || !ssoConfig?.enforceSso) return;

  const resolved = await resolveUserPermissions(tenant.id, req.user.id);
  const isOwner = resolved.roles.some((r) => r.toUpperCase() === SYSTEM_ROLES.OWNER);
  if (member.ssoBypass && isOwner) return;

  const enforcedAt = ssoConfig.enforcedAt ? new Date(ssoConfig.enforcedAt).getTime() : 0;
  const isPastGracePeriod = Date.now() - enforcedAt > 24 * 60 * 60 * 1000;
  const tokenIat = (req.tokenIat ?? 0) * 1000;
  const authMethod = req.authMethod || req.user?.authMethod || 'PASSWORD';

  const sessionBeforeEnforcement = tokenIat > 0 && tokenIat < enforcedAt;

  if ((!isSsoAuthMethod(authMethod) || sessionBeforeEnforcement) && isPastGracePeriod) {
    throw new AppError(
      403,
      'Single Sign-On is required for this workspace. Please re-authenticate via SSO.',
      'SSO_REQUIRED',
      {
        ssoRequired: true,
        ssoLoginUrl: `/api/v1/auth/sso/initiate?tenantId=${tenant.id}`,
        tenantId: tenant.id,
        tenantSlug: tenant.slug,
      },
    );
  }
}

async function enforceWorkspaceSecurityPolicy(
  req: Request,
  tenantId: string,
  userId: string,
  roles: string[],
): Promise<void> {
  const policy = await tenantSettingsRepo.findSecurityPolicyByTenantId(tenantId);
  if (!policy) return;

  if (Array.isArray(policy.ipAllowlist) && policy.ipAllowlist.length > 0) {
    if (!isIpAllowedByList(getClientIp(req), policy.ipAllowlist)) {
      throw new AppError(
        403,
        'Access denied from your IP address by workspace security policy.',
        'IP_NOT_ALLOWED',
      );
    }
  }

  if (Array.isArray(policy.allowedAuthMethods) && policy.allowedAuthMethods.length > 0) {
    const rawMethod = req.authMethod || req.user?.authMethod || 'PASSWORD';
    const normalizedMethod = rawMethod === 'MAGIC_LINK' ? 'MAGIC' : rawMethod;
    if (!policy.allowedAuthMethods.includes(normalizedMethod)) {
      throw new AppError(
        403,
        'Your sign-in method is not permitted by this workspace security policy.',
        'AUTH_METHOD_NOT_ALLOWED',
      );
    }
  }

  if (policy.sessionMaxHours && req.tokenIat) {
    const sessionAgeMs = Date.now() - req.tokenIat * 1000;
    if (sessionAgeMs > policy.sessionMaxHours * 3600 * 1000) {
      throw AppError.unauthorized(
        'Session exceeded workspace maximum lifetime. Please sign in again.',
      );
    }
  }

  const needsMfa =
    policy.requireMfa === 'ALL' ||
    (policy.requireMfa === 'ADMINS' &&
      (roles.includes(SYSTEM_ROLES.OWNER) || roles.includes(SYSTEM_ROLES.ADMIN)));
  if (needsMfa) {
    const userRecord = await usersRepo.findById(userId);
    if (!userRecord?.twoFactorEnabledAt) {
      throw new AppError(
        403,
        'Two-factor authentication is required by this workspace security policy.',
        'MFA_REQUIRED',
      );
    }
  }
}

/**
 * Resolves the active tenant workspace, enforces maintenance/schema/SSO/security policies,
 * and binds the tenant database context and effective permissions onto `req`.
 */
export async function resolveTenantContext(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.isSupportSession && req.tenant) return next();
  if (!req.user && !req.staff) return next();

  const tenantIdentifier = await extractTenantIdentifier(req);
  if (!tenantIdentifier) return next();

  try {
    const normalizedIdentifier = tenantIdentifier.trim().toLowerCase();
    const tenant = await cache.wrap(`tenant:ctx:${normalizedIdentifier}`, 30, async () => {
      const byId = await tenantsRepo.findTenantById(tenantIdentifier);
      return byId ?? tenantsRepo.findTenantBySlug(normalizedIdentifier);
    });

    if (!tenant || tenant.deletedAt) {
      return next(AppError.notFound('Tenant organization not found'));
    }

    const requestedParam =
      typeof req.params?.tenantId === 'string' ? req.params.tenantId.trim().toLowerCase() : '';
    if (
      requestedParam &&
      requestedParam !== tenant.id.toLowerCase() &&
      requestedParam !== tenant.slug.toLowerCase()
    ) {
      return next(
        new AppError(
          403,
          'Workspace context mismatch between request scope and route parameter',
          'TENANT_CONTEXT_MISMATCH',
        ),
      );
    }

    if (tenant.status !== 'ACTIVE' && tenant.status !== 'TRIALING') {
      return next(AppError.forbidden(`Tenant is currently ${tenant.status.toLowerCase()}`));
    }

    const isMaintenance = await redis.get(`tenant:${tenant.id}:maintenance`);
    if (isMaintenance && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return next(
        AppError.serviceUnavailable(
          'Tenant organization is undergoing database maintenance. Write operations are temporarily disabled.',
          { code: 'TENANT_MAINTENANCE', retryAfter: 30 },
        ),
      );
    }

    if (tenant.databaseMode === 'dedicated' && !isSchemaVersionCurrent(tenant.schemaVersion)) {
      logger.error(
        {
          tenantId: tenant.id,
          tenantSchemaVersion: tenant.schemaVersion,
          latestSchemaTag: getLatestSchemaTag(),
        },
        'Dedicated tenant database is outdated and requires schema migration',
      );
      return next(
        AppError.serviceUnavailable(
          'Tenant database is running on an outdated schema and requires platform migration.',
          {
            code: 'TENANT_DB_OUTDATED',
            requiredVersion: getLatestSchemaTag(),
            currentVersion: tenant.schemaVersion,
          },
        ),
      );
    }

    const activeSupportSession = await applySupportSessionContext(req, tenant.id);
    const member = req.user?.id ? await tenantsRepo.findTenantMember(tenant.id, req.user.id) : null;

    if (!member && !activeSupportSession) {
      return next(
        AppError.forbidden(
          'You are not a member of this tenant. Support staff require an active, audited support session.',
        ),
      );
    }

    if (member && member.status !== 'ACTIVE') {
      return next(
        AppError.forbidden(`Your membership in this tenant is ${member.status.toLowerCase()}`),
      );
    }

    if (member) {
      await enforceWorkspaceSso(req, tenant, member);
    }

    let effectivePermissions: string[] = [];
    let roles: string[] = [];
    let roleIds: string[] = [];
    let groupIds: string[] = [];
    let groupSlugs: string[] = [];

    if (activeSupportSession) {
      roles = ['SUPPORT_STAFF'];
      const scopeKey =
        (activeSupportSession.scope as keyof typeof SUPPORT_SCOPE_PRESETS) || 'READ_ONLY';
      effectivePermissions = [
        ...(SUPPORT_SCOPE_PRESETS[scopeKey] ?? SUPPORT_SCOPE_PRESETS.READ_ONLY),
      ];
    } else if (member && req.user?.id) {
      const resolved = await resolveUserPermissions(tenant.id, req.user.id);
      roles = resolved.roles;
      roleIds = resolved.roleIds ?? [];
      groupIds = resolved.groupIds ?? [];
      groupSlugs = resolved.groupSlugs ?? [];
      effectivePermissions = roles.includes(SYSTEM_ROLES.OWNER) ? ['*'] : resolved.permissions;
      await enforceWorkspaceSecurityPolicy(req, tenant.id, req.user.id, roles);
    }

    const databaseMode = tenant.databaseMode === 'dedicated' ? 'dedicated' : 'shared';
    const tenantMetadata =
      typeof tenant.metadata === 'object' && tenant.metadata !== null
        ? (tenant.metadata as Record<string, unknown>)
        : null;
    req.tenant = {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      plan: tenant.plan,
      databaseMode,
      metadata: tenantMetadata,
    };

    req.db = await getTenantDb({
      id: tenant.id,
      databaseMode,
      databaseKey: tenant.databaseKey,
      databaseSecretRef: tenant.databaseSecretRef,
      metadata: tenantMetadata,
    });

    if (member) {
      req.membership = {
        id: member.id,
        status: member.status,
        roles,
        roleIds,
        groupIds,
        groupSlugs,
        departmentId: member.departmentId ?? member.department ?? null,
        regionId: member.regionId ?? member.location ?? null,
      };
    }

    req.permissions = effectivePermissions;

    const resolvedLocale = resolveLocale({
      header: (req.headers['x-locale'] as string | undefined) || undefined,
      userLocale: (req.user as { locale?: string } | undefined)?.locale,
      tenantLocale: (tenant as { locale?: string } | undefined)?.locale,
      acceptLanguage: (req.headers['accept-language'] as string | undefined) || undefined,
    });
    setRequestLocale(resolvedLocale);

    return runWithTenantDb(
      {
        tenantId: tenant.id,
        db: req.db,
        enforceRls: isRlsPilotEnabled(req.tenant, req),
        databaseMode,
      },
      () => {
        req.db = tenantDb();
        next();
      },
    );
  } catch (error) {
    next(error);
  }
}

/**
 * Express middleware requiring tenant.
 */
export async function requireTenant(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.isSupportSession && req.tenant) {
    const requested = req.params?.tenantId;
    if (requested && requested !== req.tenant.id && requested !== req.tenant.slug) {
      return next(AppError.forbidden('Support session is scoped to another workspace'));
    }
    if (!req.db) {
      req.db = await getTenantDb({
        id: req.tenant.id,
        databaseMode: req.tenant.databaseMode ?? 'shared',
      });
    }

    return runWithTenantDb(
      {
        tenantId: req.tenant.id,
        db: req.db,
        enforceRls: isRlsPilotEnabled(req.tenant, req),
        databaseMode: req.tenant.databaseMode ?? 'shared',
      },
      () => {
        req.db = tenantDb();
        next();
      },
    );
  }

  if (!req.user && !req.staff && !req.isSupportSession) {
    return next(AppError.unauthorized('Authentication required to access tenant resources'));
  }

  await resolveTenantContext(req, res, (err) => {
    if (err) return next(err);
    if (!req.tenant) {
      return next(
        new AppError(
          400,
          'Tenant identifier required (provide x-tenant-id header or tenantId parameter)',
          'TENANT_REQUIRED',
        ),
      );
    }
    next();
  });
}
