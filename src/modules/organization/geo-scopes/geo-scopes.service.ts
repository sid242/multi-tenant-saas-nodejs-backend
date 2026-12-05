import { asc, eq } from 'drizzle-orm';

import { tenantGeoAccess } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';

import { bumpTenantActorContextVersion } from '../hierarchy/hierarchy.service';
import type { GeoScopeItemDto } from '../org.dto';

/**
 * Retrieves tenant geo access.
 */
export async function getTenantGeoAccess(tenantId: string) {
  return tenantDb()
    .select()
    .from(tenantGeoAccess)
    .where(eq(tenantGeoAccess.tenantId, tenantId))
    .orderBy(asc(tenantGeoAccess.geoLevel), asc(tenantGeoAccess.geoEntityId));
}

/**
 * Handles replace tenant geo access.
 */
export async function replaceTenantGeoAccess(tenantId: string, items: GeoScopeItemDto[]) {
  const deduped = new Map<string, GeoScopeItemDto>();
  for (const item of items) {
    deduped.set(`${item.geoLevel}:${item.geoEntityId}`, item);
  }
  const uniqueItems = Array.from(deduped.values());

  await withTenantTransaction(tenantId, async (tx) => {
    await tx.delete(tenantGeoAccess).where(eq(tenantGeoAccess.tenantId, tenantId));
    if (uniqueItems.length > 0) {
      await tx.insert(tenantGeoAccess).values(
        uniqueItems.map((item) => ({
          tenantId,
          geoLevel: item.geoLevel,
          geoEntityId: item.geoEntityId,
          includeChildren: item.includeChildren,
        })),
      );
    }
  });

  await bumpTenantActorContextVersion(tenantId);
  return getTenantGeoAccess(tenantId);
}
