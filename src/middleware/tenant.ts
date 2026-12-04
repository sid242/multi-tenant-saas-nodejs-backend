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
import * as platformRepo from '@/modules/platform/platform.repository';
import { resolveUserPermissions, SYSTEM_ROLES } from '@/modules/rbac/rbac.service';
import { ssoRepo } from '@/modules/sso/sso.repository';
import * as tenantSettingsRepo from '@/modules/tenants/tenant-settings.repository';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';
import * as usersRepo from '@/modules/users/users.repository';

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

export function isRlsPilotEnabled(
  tenant?: { databaseMode?: string; metadata?: unknown },
  req?: Request,
): boolean {
  const mode = tenant?.databaseMode ?? req?.tenant?.databaseMode;
  // Dedicated database mode is already isolated at the database instance level
  if (mode === 'dedicated') {
    return false;
  }

  const meta = (tenant?.metadata ?? req?.tenant?.metadata) as Record<string, unknown> | undefined;

  // Audited kill switch: explicit metadata.enforceRls === false disables RLS if ever needed
  if (meta && typeof meta === 'object' && meta.enforceRls === false) {
    logger.warn(
      { tenantId: req?.tenant?.id },
      'RLS enforcement bypassed via explicit tenant metadata.enforceRls=false kill switch',
    );
    return false;
  }

  // In production, strict RLS is default-on for shared-mode tenants; request headers are ignored.
  if (env.NODE_ENV === 'production') {
    return true;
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

export async function resolveTenantContext(
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> {
  if (req.isSupportSession && req.tenant) {
    return next();
  }

  if (!req.user && !req.staff) {
    return next();
  }

  // 1. Identify tenant from accepted sources in strict order:
  // (a) x-tenant-id ONLY when carrying valid x-bff-secret header
  // (b) route param :tenantId
  // (c) token claim / single-tenant auto-fallback
  let tenantIdentifier: string | undefined;

  const rawHeader = req.headers?.['x-tenant-id'];
  const headerTenantId = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;

  if (headerTenantId && hasValidBffSecret(req)) {
    tenantIdentifier = headerTenantId;
  }

  if (!tenantIdentifier && typeof req.params?.tenantId === 'string') {
    tenantIdentifier = req.params.tenantId;
  }

  if (!tenantIdentifier && (req.user as any)?.tenantId) {
    tenantIdentifier = (req.user as any).tenantId;
  }

  // If omitted and user is authenticated, auto-resolve if user has exactly one active tenant
  if (!tenantIdentifier && req.user?.id) {
    try {
      const userTenants = await tenantsRepo.findUserTenants(req.user.id);
      if (userTenants?.length === 1 && userTenants?.[0]?.id) {
        tenantIdentifier = userTenants[0].id;
      }
    } catch {
      /* ignore lookup failure */
    }
  }

  if (!tenantIdentifier) {
    return next();
  }

  try {
    // 2. Fetch tenant by UUID or by slug (short-TTL cache, invalidated on tenant mutations)
    const normalizedIdentifier = tenantIdentifier.trim().toLowerCase();
    const tenant = await cache.wrap(`tenant:ctx:${normalizedIdentifier}`, 30, async () => {
      const byId = await tenantsRepo.findTenantById(tenantIdentifier);
      if (byId) return byId;
      return tenantsRepo.findTenantBySlug(normalizedIdentifier);
    });

    if (!tenant || tenant.deletedAt) {
      return next(AppError.notFound('Tenant organization not found'));
    }

    if (tenant.status !== 'ACTIVE' && tenant.status !== 'TRIALING') {
      return next(AppError.forbidden(`Tenant is currently ${tenant.status.toLowerCase()}`));
    }

    // Maintenance window check: during database switchover / migrations, block mutation writes
    const isMaintenance = await redis.get(`tenant:${tenant.id}:maintenance`);
    if (isMaintenance && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      return next(
        AppError.serviceUnavailable(
          'Tenant organization is undergoing database maintenance. Write operations are temporarily disabled.',
          { code: 'TENANT_MAINTENANCE', retryAfter: 30 },
        ),
      );
    }

    // Schema version check for dedicated database tenants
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

    // 3. Check for an active, audited support delegation session
    // Strict caller binding: only honor support session if caller is authenticated as platform staff
    // and the support session belongs to that specific staff member.
    const supportSessionHeader = req.headers['x-support-session-id'];
    const supportSessionId = Array.isArray(supportSessionHeader)
      ? supportSessionHeader[0]
      : supportSessionHeader;

    let activeSupportSession = null;
    if (supportSessionId && req.staff?.id) {
      const session = await platformRepo.findSupportSessionById(supportSessionId);
      if (
        session &&
        session.status === 'ACTIVE' &&
        session.tenantId === tenant.id &&
        session.staffId === req.staff.id &&
        new Date(session.expiresAt) > new Date()
      ) {
        activeSupportSession = session;
        req.supportSession = {
          id: session.id,
          sessionId: session.id,
          staffId: session.staffId,
          tenantId: session.tenantId,
          mode: session.mode as any,
          scope: session.scope as any,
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
            req.user = {
              id: targetUser.id,
              status: targetUser.status,
            };
          }
        }
      }
    }

    // 4. Verify user membership in tenant (Strict isolation: no blanket platform staff bypass)
    let member = null;
    if (req.user?.id) {
      member = await tenantsRepo.findTenantMember(tenant.id, req.user.id);
    }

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

    // 4b. Mandatory SSO enforcement check for existing user sessions
    if (member && req.user?.id) {
      const ssoConfig = await ssoRepo.findConfigByTenantId(tenant.id);
      if (ssoConfig?.status === 'ACTIVE' && ssoConfig?.enforceSso) {
        const resolved = await resolveUserPermissions(tenant.id, req.user.id);
        const isOwner = resolved.roles.some((r) => r.toUpperCase() === SYSTEM_ROLES.OWNER);

        if (member.ssoBypass && isOwner) {
          // Break-glass owner allowed
        } else {
          const enforcedAt = ssoConfig.enforcedAt ? new Date(ssoConfig.enforcedAt).getTime() : 0;
          const now = Date.now();
          const isPastGracePeriod = now - enforcedAt > 24 * 60 * 60 * 1000;
          const tokenIat = (req.tokenIat ?? 0) * 1000;
          const authMethod = req.authMethod || req.user?.authMethod || 'PASSWORD';

          if (authMethod === 'PASSWORD' || (tokenIat > 0 && tokenIat < enforcedAt)) {
            if (isPastGracePeriod) {
              return next(
                new AppError(
                  403,
                  'Single Sign-On is required for this workspace. Please re-authenticate via SSO.',
                  'SSO_REQUIRED',
                  {
                    ssoRequired: true,
                    ssoLoginUrl: `/api/v1/auth/sso/initiate?tenantId=${tenant.id}`,
                    tenantId: tenant.id,
                    tenantSlug: tenant.slug,
                  },
                ),
              );
            }
          }
        }
      }
    }

    // 5. Resolve permissions
    let effectivePermissions: string[] = [];
    let roles: string[] = [];
    let roleIds: string[] = [];
    let groupIds: string[] = [];
    let groupSlugs: string[] = [];

    if (activeSupportSession) {
      // Under audited support delegation, staff access is granted with specific support scope
      roles = ['SUPPORT_STAFF'];
      roleIds = [];
      const scopeKey =
        (activeSupportSession.scope as keyof typeof SUPPORT_SCOPE_PRESETS) || 'READ_ONLY';
      const preset = SUPPORT_SCOPE_PRESETS[scopeKey] ?? SUPPORT_SCOPE_PRESETS.READ_ONLY;
      effectivePermissions = [...preset];
    } else if (member && req.user?.id) {
      const resolved = await resolveUserPermissions(tenant.id, req.user.id);
      roles = resolved.roles;
      roleIds = resolved.roleIds ?? [];
      groupIds = resolved.groupIds ?? [];
      groupSlugs = resolved.groupSlugs ?? [];
      effectivePermissions = roles.includes(SYSTEM_ROLES.OWNER) ? ['*'] : resolved.permissions;

      // Enforce workspace security policy (H4)
      const policy = await tenantSettingsRepo.findSecurityPolicyByTenantId(tenant.id);
      if (policy) {
        if (Array.isArray(policy.ipAllowlist) && policy.ipAllowlist.length > 0) {
          const clientIp = getClientIp(req);
          if (!isIpAllowedByList(clientIp, policy.ipAllowlist)) {
            return next(
              new AppError(
                403,
                'Access denied from your IP address by workspace security policy.',
                'IP_NOT_ALLOWED',
              ),
            );
          }
        }

        if (Array.isArray(policy.allowedAuthMethods) && policy.allowedAuthMethods.length > 0) {
          const rawMethod = req.authMethod || req.user?.authMethod || 'PASSWORD';
          const normalizedMethod = rawMethod === 'MAGIC_LINK' ? 'MAGIC' : rawMethod;
          if (!policy.allowedAuthMethods.includes(normalizedMethod)) {
            return next(
              new AppError(
                403,
                'Your sign-in method is not permitted by this workspace security policy.',
                'AUTH_METHOD_NOT_ALLOWED',
              ),
            );
          }
        }

        if (policy.sessionMaxHours && req.tokenIat) {
          const sessionAgeMs = Date.now() - req.tokenIat * 1000;
          if (sessionAgeMs > policy.sessionMaxHours * 3600 * 1000) {
            return next(
              AppError.unauthorized(
                'Session exceeded workspace maximum lifetime. Please sign in again.',
              ),
            );
          }
        }

        const needsMfa =
          policy.requireMfa === 'ALL' ||
          (policy.requireMfa === 'ADMINS' &&
            (roles.includes(SYSTEM_ROLES.OWNER) || roles.includes(SYSTEM_ROLES.ADMIN)));
        if (needsMfa) {
          const userRecord = await usersRepo.findById(req.user.id);
          if (!userRecord?.twoFactorEnabledAt) {
            return next(
              new AppError(
                403,
                'Two-factor authentication is required by this workspace security policy.',
                'MFA_REQUIRED',
              ),
            );
          }
        }
      }
    }

    req.tenant = {
      id: tenant.id,
      name: tenant.name,
      slug: tenant.slug,
      status: tenant.status,
      plan: tenant.plan,
      databaseMode: (tenant as any).databaseMode ?? 'shared',
      metadata: (tenant as any).metadata,
    };

    req.db = await getTenantDb({
      id: tenant.id,
      databaseMode: (tenant as any).databaseMode ?? 'shared',
      databaseKey: (tenant as any).databaseKey,
      databaseSecretRef: (tenant as any).databaseSecretRef,
      metadata: (tenant as any).metadata,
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
        databaseMode: (tenant as any).databaseMode ?? 'shared',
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
