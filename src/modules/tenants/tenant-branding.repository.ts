import { eq } from 'drizzle-orm';

import { db } from '@/config/db';
import { tenantBrandings, type NewTenantBranding, type TenantBranding } from '@/db/schema/index';

/**
 * Finds branding by tenant id.
 * @param tenantId - Input parameter.
 */
export async function findBrandingByTenantId(tenantId: string): Promise<TenantBranding | null> {
  const [record] = await db
    .select()
    .from(tenantBrandings)
    .where(eq(tenantBrandings.tenantId, tenantId))
    .limit(1);
  return record ?? null;
}

/**
 * Finds branding by custom domain.
 * @param domain - Input parameter.
 */
export async function findBrandingByCustomDomain(domain: string): Promise<TenantBranding | null> {
  const [record] = await db
    .select()
    .from(tenantBrandings)
    .where(eq(tenantBrandings.customDomain, domain.toLowerCase()))
    .limit(1);
  return record ?? null;
}

/**
 * Upserts tenant branding.
 * @param data - Input parameter.
 */
export async function upsertTenantBranding(data: NewTenantBranding): Promise<TenantBranding> {
  const [record] = await db
    .insert(tenantBrandings)
    .values(data)
    .onConflictDoUpdate({
      target: tenantBrandings.tenantId,
      set: {
        companyName: data?.companyName ?? null,
        logoUrl: data?.logoUrl ?? null,
        logoDarkUrl: data?.logoDarkUrl ?? null,
        faviconUrl: data?.faviconUrl ?? null,
        primaryColor: data?.primaryColor ?? '#4F46E5',
        accentColor: data?.accentColor ?? '#06B6D4',
        secondaryColor: data?.secondaryColor ?? null,
        primaryDarkColor: data?.primaryDarkColor ?? null,
        accentDarkColor: data?.accentDarkColor ?? null,
        secondaryDarkColor: data?.secondaryDarkColor ?? null,
        fontFamily: data?.fontFamily ?? 'Inter',
        sidebarTheme: data?.sidebarTheme ?? 'DARK',
        borderRadius: data?.borderRadius ?? '0.5rem',
        authHeadline: data?.authHeadline ?? null,
        authSubtitle: data?.authSubtitle ?? null,
        authCoverUrl: data?.authCoverUrl ?? null,
        authLayout: data?.authLayout ?? 'SPLIT',
        hideWatermark: data?.hideWatermark ?? false,
        customDomain: data?.customDomain ? data.customDomain.toLowerCase() : null,
        customDomainStatus: data?.customDomainStatus ?? 'PENDING',
        customDomainVerifiedAt: data?.customDomainVerifiedAt ?? null,
        customDomainTlsStatus: data?.customDomainTlsStatus ?? null,
        supportEmail: data?.supportEmail ?? null,
        updatedAt: new Date(),
      },
    })
    .returning();
  return record!;
}

/**
 * Deletes tenant branding.
 * @param tenantId - Input parameter.
 */
export async function deleteTenantBranding(tenantId: string): Promise<boolean> {
  const [deleted] = await db
    .delete(tenantBrandings)
    .where(eq(tenantBrandings.tenantId, tenantId))
    .returning();
  return !!deleted;
}

/**
 * Updates custom domain status.
 * @param tenantId - Input parameter.
 * @param status - Input parameter.
 * @param verifiedAt - Input parameter.
 * @param tlsStatus - Input parameter.
 */
export async function updateCustomDomainStatus(
  tenantId: string,
  status: 'PENDING' | 'VERIFIED' | 'FAILED',
  verifiedAt?: Date | null,
  tlsStatus?: string | null,
): Promise<TenantBranding | null> {
  const [record] = await db
    .insert(tenantBrandings)
    .values({
      tenantId,
      customDomainStatus: status,
      customDomainVerifiedAt: verifiedAt ?? null,
      customDomainTlsStatus: tlsStatus ?? null,
    })
    .onConflictDoUpdate({
      target: tenantBrandings.tenantId,
      set: {
        customDomainStatus: status,
        ...(verifiedAt !== undefined ? { customDomainVerifiedAt: verifiedAt } : {}),
        ...(tlsStatus !== undefined ? { customDomainTlsStatus: tlsStatus } : {}),
        updatedAt: new Date(),
      },
    })
    .returning();
  return record ?? null;
}

/**
 * Updates custom domain.
 * @param tenantId - Input parameter.
 * @param domain - Input parameter.
 */
export async function updateCustomDomain(
  tenantId: string,
  domain: string | null,
): Promise<TenantBranding | null> {
  const [record] = await db
    .insert(tenantBrandings)
    .values({
      tenantId,
      customDomain: domain ? domain.toLowerCase() : null,
      customDomainStatus: 'PENDING',
      customDomainVerifiedAt: null,
      customDomainTlsStatus: null,
    })
    .onConflictDoUpdate({
      target: tenantBrandings.tenantId,
      set: {
        customDomain: domain ? domain.toLowerCase() : null,
        customDomainStatus: 'PENDING',
        customDomainVerifiedAt: null,
        customDomainTlsStatus: null,
        updatedAt: new Date(),
      },
    })
    .returning();
  return record ?? null;
}

export const tenantBrandingRepo = {
  findBrandingByTenantId,
  findBrandingByCustomDomain,
  upsertTenantBranding,
  updateCustomDomainStatus,
  updateCustomDomain,
  deleteTenantBranding,
};
