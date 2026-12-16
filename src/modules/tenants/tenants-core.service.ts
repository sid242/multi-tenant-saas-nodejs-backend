import { eq } from 'drizzle-orm';

import { db } from '@/config/db';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { tenantSsoConfigs, type PublicTenant, type Tenant } from '@/db/schema/index';
import { currentTenantCtx } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { cache } from '@/lib/cache';
import { AppError } from '@/lib/errors';
import * as auditRepo from '@/modules/audit/audit.repository';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import { billingRepo } from '@/modules/billing/billing.repository';
import * as billingService from '@/modules/billing/billing.service';
import * as signupIntentRepo from '@/modules/identity/auth/signup-intent.repository';

import { tenantBrandingRepo } from './tenant-branding.repository';
import * as tenantSettingsRepo from './tenant-settings.repository';
import { buildPlatformUrl, buildTenantUrl, getEffectiveUrlMode } from './tenant-url.service';
import { isReservedSlug, type CreateTenantDto, type UpdateTenantDto } from './tenants.dto';
import { tenantsRepo } from './tenants.repository';

export const DEFAULT_TENANT_PLAN = 'FREE';
export const MAX_OWNED_TENANTS_PER_USER = Math.max(
  1,
  Number(process.env.MAX_OWNED_TENANTS_PER_USER ?? 5) || 5,
);

/**
 * Creates tenant organization.
 */
export async function createTenantOrganization(
  creatorUserId: string,
  data: CreateTenantDto,
): Promise<PublicTenant> {
  const cleanSlug = data?.slug?.toLowerCase?.()?.trim?.() ?? '';
  const ownedCount = await tenantsRepo.countUserOwnedTenants(creatorUserId);
  if (ownedCount >= MAX_OWNED_TENANTS_PER_USER) {
    throw AppError.forbidden(
      `Workspace limit reached. You can own up to ${MAX_OWNED_TENANTS_PER_USER} workspaces.`,
    );
  }

  const existing = await tenantsRepo.findTenantBySlug(cleanSlug);
  if (existing) {
    throw AppError.conflict('A tenant with this slug already exists');
  }

  // Provision tenant, owner membership, role, modules, and active subscription atomically in repository
  let tenantRecord: Tenant;
  try {
    tenantRecord = await tenantsRepo.provisionTenantTransaction({
      creatorUserId,
      name: data.name,
      slug: cleanSlug,
      planKey: DEFAULT_TENANT_PLAN,
    });
  } catch (err: unknown) {
    const errObj = (typeof err === 'object' && err !== null ? err : {}) as Record<string, unknown>;
    const errMsg = typeof errObj.message === 'string' ? errObj.message : '';
    if (
      errObj?.code === '23505' ||
      errMsg.includes('duplicate key') ||
      errMsg.includes('already exists')
    ) {
      throw AppError.conflict('A tenant with this slug already exists');
    }
    throw err;
  }

  // 6. External side effects: Record security audit event & clear signup intent outside the DB transaction
  try {
    await signupIntentRepo.deleteSignupIntent(creatorUserId);
  } catch {
    /* ignore cleanup failure */
  }
  try {
    await logSecurityEvent({
      tenantId: tenantRecord.id,
      userId: creatorUserId,
      action: 'TENANT.CREATED',
      entityType: 'Tenant',
      entityId: tenantRecord.id,
      metadata: { name: tenantRecord.name, slug: tenantRecord.slug },
    });
  } catch {
    /* ignore logging failure */
  }

  return {
    id: tenantRecord.id,
    name: tenantRecord.name,
    slug: tenantRecord.slug,
    status: tenantRecord.status,
    plan: tenantRecord.plan,
    createdAt: tenantRecord.createdAt,
  };
}

/**
 * Returns the validated, non-expired signup plan hint for a user, or null.
 */
export async function getUserSignupIntent(
  userId: string,
): Promise<{ planKey: string; interval: 'monthly' | 'yearly'; couponCode?: string } | null> {
  const intent = await signupIntentRepo.findActiveSignupIntent(userId);
  if (!intent) return null;

  const plan = await billingRepo.findPlanByKey(intent.planKey.toUpperCase());
  if (!plan || !plan.isPublic || !plan.isActive) {
    await signupIntentRepo.deleteSignupIntent(userId).catch(() => undefined);
    return null;
  }

  return {
    planKey: plan.key,
    interval: intent.interval === 'yearly' ? 'yearly' : 'monthly',
    ...(intent.couponCode ? { couponCode: intent.couponCode } : {}),
  };
}

/**
 * Clears any stored signup plan hint for a user.
 */
export async function clearUserSignupIntent(userId: string): Promise<void> {
  await signupIntentRepo.deleteSignupIntent(userId);
}

/**
 * Retrieves user tenants.
 */
export async function getUserTenants(
  userId: string,
): Promise<Array<PublicTenant & { canonicalBase: string }>> {
  const tenants = await tenantsRepo.findUserTenants(userId);
  return Promise.all(
    tenants.map(async (tenant) => ({
      ...tenant,
      canonicalBase: (await buildTenantUrl(tenant.id, '')).replace(/\/+$/, ''),
    })),
  );
}

/**
 * Retrieves tenant details.
 */
export async function getTenantDetails(tenantId: string): Promise<PublicTenant> {
  const tenant = await tenantsRepo.findTenantById(tenantId);
  if (!tenant || tenant.deletedAt) throw AppError.notFound('Tenant not found');

  const ctx = currentTenantCtx();
  const settings =
    ctx?.tenantId === tenantId
      ? await tenantSettingsRepo.findSettingsByTenantId(tenantId)
      : await withTenantTransaction(
          tenantId,
          () => tenantSettingsRepo.findSettingsByTenantId(tenantId),
          await getTenantDb({
            id: tenant.id,
            databaseMode: tenant.databaseMode,
            databaseKey: tenant.databaseKey,
          }),
        ).catch(() => undefined);

  return {
    id: tenant.id,
    name: tenant.name,
    slug: tenant.slug,
    status: tenant.status,
    plan: tenant.plan,
    allowSupportAccess: tenant.allowSupportAccess,
    legalName: settings?.legalName ?? tenant.legalName,
    country: settings?.country ?? tenant.country,
    timezone: settings?.timezone ?? tenant.timezone,
    locale: settings?.locale ?? tenant.locale,
    currency: settings?.currency ?? tenant.currency,
    supportEmail: settings?.supportEmail ?? tenant.supportEmail,
    createdAt: tenant.createdAt,
  };
}

/**
 * Updates tenant details.
 */
export async function updateTenantDetails(
  tenantId: string,
  data: UpdateTenantDto,
  actorUserId?: string,
): Promise<PublicTenant> {
  const current = await tenantsRepo.findTenantById(tenantId);
  if (!current) throw AppError.notFound('Tenant not found');

  if (data.slug && data.slug.toLowerCase() !== current.slug.toLowerCase()) {
    const normalizedSlug = data.slug.toLowerCase();
    const existingWithSlug = await tenantsRepo.findTenantBySlug(normalizedSlug);
    if (existingWithSlug && existingWithSlug.id !== tenantId) {
      throw AppError.conflict('Workspace slug is already taken by another organization.');
    }

    const activeRedirect = await tenantsRepo.findActiveSlugRedirect(normalizedSlug);
    if (activeRedirect && activeRedirect.tenantId !== tenantId) {
      throw AppError.conflict(
        'Workspace slug is currently reserved by a recent organization URL redirect.',
      );
    }

    // Save previous slug in history for 90-day redirect
    await tenantsRepo.recordSlugChange(tenantId, current.slug, 90);

    // Invalidate Redis caches
    await cache.del(`branding:resolve:slug:${current.slug}`);
    await cache.del(`branding:resolve:slug:${normalizedSlug}`);

    if (actorUserId) {
      await auditRepo.createAuditLog({
        tenantId,
        action: 'TENANT.SLUG_CHANGED',
        entityType: 'Tenant',
        entityId: tenantId,
        actorType: 'USER',
        actorUserId,
        metadata: {
          previousSlug: current.slug,
          newSlug: normalizedSlug,
        },
      });
    }
  }

  const updated = await tenantsRepo.updateTenant(tenantId, {
    ...data,
    slug: data.slug ? data.slug.toLowerCase() : undefined,
  });
  if (!updated) throw AppError.notFound('Tenant not found');

  if (data.allowSupportAccess !== undefined) {
    await withTenantTransaction(
      tenantId,
      () =>
        tenantSettingsRepo.upsertSecurityPolicy(tenantId, {
          allowSupportAccess: data.allowSupportAccess,
        }),
      await getTenantDb({
        id: updated.id,
        databaseMode: updated.databaseMode,
        databaseKey: updated.databaseKey,
      }),
    ).catch((err) => {
      logger.warn({ err, tenantId }, 'Failed to sync allowSupportAccess to TenantSecurityPolicy');
    });
  }

  await tenantsRepo.invalidateTenantContextCache(tenantId, current.slug, updated.slug);

  return {
    id: updated.id,
    name: updated.name,
    slug: updated.slug,
    status: updated.status,
    plan: updated.plan,
    allowSupportAccess: updated.allowSupportAccess,
    createdAt: updated.createdAt,
  };
}

/**
 * Checks whether tenant unavailable.
 */
export function isTenantUnavailable(status?: string | null): boolean {
  return status === 'SUSPENDED' || status === 'DEACTIVATED';
}

export interface PublicTenantResolution {
  kind: 'platform' | 'tenant';
  tenantId?: string;
  slug?: string;
  name?: string;
  status?: string;
  isRedirect?: boolean;
  redirectedFromSlug?: string;
  pathOnly?: boolean;
  canonicalBase?: string;
  urlMode?: 'path' | 'subdomain' | 'customDomain';
  allowed?: {
    path: true;
    subdomain: boolean;
    customDomain: boolean;
  };
  tenant?: {
    id: string;
    name: string;
    slug: string;
    ssoConfigured?: boolean;
  };
  branding?: {
    companyName: string;
    logoUrl: string | null;
    logoDarkUrl: string | null;
    faviconUrl: string | null;
    primaryColor: string;
    accentColor: string;
    secondaryColor?: string | null;
    primaryDarkColor?: string | null;
    accentDarkColor?: string | null;
    secondaryDarkColor?: string | null;
    fontFamily?: string | null;
    sidebarTheme?: string | null;
    borderRadius: string;
    authHeadline?: string | null;
    authSubtitle?: string | null;
    authCoverUrl?: string | null;
    authLayout?: string | null;
    hideWatermark?: boolean;
    customDomain: string | null;
    supportEmail: string | null;
  };
}

function normalizeResolutionHost(rawHost: string): string {
  const stripped = (rawHost.split(':')[0] ?? rawHost).replace(/\.+$/, '');
  try {
    return new URL(`http://${stripped}`).hostname.toLowerCase();
  } catch {
    throw AppError.badRequest('Invalid host format');
  }
}

async function findTenantWithSlugRedirect(slug: string): Promise<{
  tenant: Tenant | null;
  isRedirect: boolean;
  redirectedFromSlug?: string;
}> {
  const direct = await tenantsRepo.findTenantBySlug(slug);
  if (direct) return { tenant: direct, isRedirect: false };

  const redirectRecord = await tenantsRepo.findActiveSlugRedirect(slug);
  if (!redirectRecord) return { tenant: null, isRedirect: false };

  const target = await tenantsRepo.findTenantById(redirectRecord.tenantId);
  return target
    ? { tenant: target, isRedirect: true, redirectedFromSlug: slug }
    : { tenant: null, isRedirect: false };
}

function mapPublicBranding(
  tenant: Tenant,
  branding: Awaited<ReturnType<typeof tenantBrandingRepo.findBrandingByTenantId>>,
): NonNullable<PublicTenantResolution['branding']> {
  return {
    companyName: branding?.companyName ?? tenant.name,
    logoUrl: branding?.logoUrl ?? null,
    logoDarkUrl: branding?.logoDarkUrl ?? null,
    faviconUrl: branding?.faviconUrl ?? null,
    primaryColor: branding?.primaryColor ?? '#4F46E5',
    accentColor: branding?.accentColor ?? '#06B6D4',
    secondaryColor: branding?.secondaryColor ?? null,
    primaryDarkColor: branding?.primaryDarkColor ?? null,
    accentDarkColor: branding?.accentDarkColor ?? null,
    secondaryDarkColor: branding?.secondaryDarkColor ?? null,
    fontFamily: branding?.fontFamily ?? 'Inter',
    sidebarTheme: branding?.sidebarTheme ?? 'DARK',
    borderRadius: branding?.borderRadius ?? '0.5rem',
    authHeadline: branding?.authHeadline ?? null,
    authSubtitle: branding?.authSubtitle ?? null,
    authCoverUrl: branding?.authCoverUrl ?? null,
    authLayout: branding?.authLayout ?? 'SPLIT',
    hideWatermark: branding?.hideWatermark ?? false,
    customDomain: branding?.customDomain ?? null,
    supportEmail: branding?.supportEmail ?? null,
  };
}

/**
 * Returns non-secret workspace display branding for authenticated workspace members.
 */
export async function getPublicTenantBranding(tenant: Pick<Tenant, 'id' | 'name'>) {
  const branding = await tenantBrandingRepo.findBrandingByTenantId(tenant.id);
  return mapPublicBranding(tenant as Tenant, branding);
}

async function isSsoConfiguredForTenant(tenantId: string): Promise<boolean> {
  const [ssoConfig] = await db
    .select({ status: tenantSsoConfigs.status })
    .from(tenantSsoConfigs)
    .where(eq(tenantSsoConfigs.tenantId, tenantId))
    .limit(1);
  return ssoConfig?.status === 'ACTIVE';
}

async function buildTenantResolution(
  tenant: Tenant,
  options: {
    isRedirect?: boolean;
    redirectedFromSlug?: string;
    requireMode?: 'subdomain' | 'customDomain';
    prefetchedBranding?: Awaited<ReturnType<typeof tenantBrandingRepo.findBrandingByTenantId>>;
  } = {},
): Promise<PublicTenantResolution> {
  const branding =
    options.prefetchedBranding ?? (await tenantBrandingRepo.findBrandingByTenantId(tenant.id));
  const entitlements = await billingService.getTenantEntitlements(tenant.id);
  const effective = getEffectiveUrlMode(tenant, branding, entitlements, env);

  if (
    options.requireMode &&
    (!effective.allowed[options.requireMode] || effective.mode !== options.requireMode)
  ) {
    return {
      kind: 'tenant',
      tenantId: tenant.id,
      slug: tenant.slug,
      name: tenant.name,
      status: tenant.status,
      ...(options.isRedirect
        ? { isRedirect: true, redirectedFromSlug: options.redirectedFromSlug }
        : {}),
      pathOnly: true,
      canonicalBase: effective.canonicalBase,
      urlMode: effective.mode,
      allowed: effective.allowed,
    };
  }

  const ssoConfigured = await isSsoConfiguredForTenant(tenant.id);
  return {
    kind: 'tenant',
    tenantId: tenant.id,
    slug: tenant.slug,
    name: tenant.name,
    status: tenant.status,
    ...(options.isRedirect !== undefined ? { isRedirect: options.isRedirect } : {}),
    ...(options.redirectedFromSlug !== undefined
      ? { redirectedFromSlug: options.redirectedFromSlug }
      : {}),
    tenant: { id: tenant.id, name: tenant.name, slug: tenant.slug, ssoConfigured },
    branding: mapPublicBranding(tenant, branding),
    urlMode: effective.mode,
    canonicalBase: effective.canonicalBase,
    allowed: effective.allowed,
  };
}

async function resolveByHost(
  host: string,
  baseDomain: string,
  platformHost: string,
): Promise<PublicTenantResolution | { notFound: true } | null> {
  if (host === baseDomain || host === platformHost) {
    return { kind: 'platform', canonicalBase: buildPlatformUrl() };
  }

  const isSubdomainOfBase = host.endsWith(`.${baseDomain}`);
  const isSubdomainOfLocalhost =
    (baseDomain === 'localhost' || baseDomain.includes('localhost')) && host.endsWith('.localhost');

  if (isSubdomainOfBase || isSubdomainOfLocalhost) {
    const label = isSubdomainOfBase
      ? host.slice(0, -(baseDomain.length + 1))
      : (host.split('.')[0] ?? '');

    if (label && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) {
      if (isReservedSlug(label)) {
        if (['www', 'app', 'platform'].includes(label)) {
          return { kind: 'platform', canonicalBase: buildPlatformUrl() };
        }
        return { notFound: true };
      }

      const { tenant, isRedirect, redirectedFromSlug } = await findTenantWithSlugRedirect(label);
      if (!tenant) return null;
      return buildTenantResolution(tenant, {
        isRedirect,
        redirectedFromSlug,
        requireMode: 'subdomain',
      });
    }
  }

  const branding = await tenantBrandingRepo.findBrandingByCustomDomain(host);
  if (branding?.tenantId && branding.customDomainStatus === 'VERIFIED') {
    const tenant = await tenantsRepo.findTenantById(branding.tenantId);
    if (tenant) {
      return buildTenantResolution(tenant, {
        requireMode: 'customDomain',
        prefetchedBranding: branding,
      });
    }
  }

  return null;
}

/**
 * Resolves a tenant by slug (path /:slug) or subdomain/custom domain with Redis caching.
 */
export async function resolvePublicTenant(options: {
  slug?: string;
  domain?: string;
  host?: string;
}): Promise<PublicTenantResolution> {
  const rawHost = options?.host?.trim().toLowerCase() || options?.domain?.trim().toLowerCase();
  const rawSlug = options?.slug?.trim().toLowerCase();

  if (!rawHost && !rawSlug) {
    throw AppError.badRequest('Either host, domain, or slug must be provided for resolution');
  }

  const host = rawHost ? normalizeResolutionHost(rawHost) : undefined;
  const cacheKey = rawSlug
    ? `branding:resolve:slug:${rawSlug}`
    : host
      ? `branding:resolve:${host}`
      : 'branding:resolve:unknown';

  const cached = await cache.get<PublicTenantResolution | { notFound: true }>(cacheKey);
  if (cached) {
    if ('notFound' in cached && cached.notFound) {
      throw new AppError(404, 'Workspace not found', 'TENANT_NOT_FOUND');
    }
    return cached as PublicTenantResolution;
  }

  if (rawSlug) {
    const { tenant, isRedirect, redirectedFromSlug } = await findTenantWithSlugRedirect(rawSlug);
    if (tenant) {
      const result = await buildTenantResolution(tenant, { isRedirect, redirectedFromSlug });
      await cache.set(cacheKey, result, 300);
      return result;
    }
  }

  if (host) {
    const baseDomain = env.APP_BASE_DOMAIN.toLowerCase().split(':')[0] ?? 'localhost';
    const platformHost = env.PLATFORM_HOST.toLowerCase().split(':')[0] ?? 'localhost';
    const result = await resolveByHost(host, baseDomain, platformHost);
    if (result && 'notFound' in result) {
      await cache.set(cacheKey, { notFound: true }, 30);
      throw new AppError(404, 'Workspace not found', 'TENANT_NOT_FOUND');
    }
    if (result) {
      await cache.set(cacheKey, result, 300);
      return result;
    }
  }

  // Negative cache for 30s
  await cache.set(cacheKey, { notFound: true }, 30);
  throw new AppError(404, 'Workspace not found', 'TENANT_NOT_FOUND');
}
