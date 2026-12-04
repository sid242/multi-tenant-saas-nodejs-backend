import { eq } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import { tenants, tenantSettings } from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { memberOrgDefaults } from '@/db/tenancy/org-scope';

import type { CreateLeadDto } from './leads.dto';

/**
 * Normalizes lead resource.
 * @param record - Input parameter.
 */
export function normalizeLeadResource(record: Record<string, unknown>): Record<string, unknown> {
  return {
    ...record,
    ...Object.fromEntries(
      ['stateGeoId', 'districtGeoId', 'localityGeoId'].map((key) => [
        key,
        record[key] == null ? null : String(record[key]),
      ]),
    ),
  };
}

/**
 * Handles lead create resource.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 * @param userId - Input parameter.
 * @param executor - Input parameter.
 */
export async function leadCreateResource(
  tenantId: string,
  data: CreateLeadDto,
  userId: string | undefined,
  executor: DbExecutor,
) {
  const defaults = await memberOrgDefaults(tenantId, userId, executor);
  const memberId = await resolveActorMemberId(tenantId, userId, executor);
  const [settings] = await executor
    .select({ currency: tenantSettings.currency })
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId))
    .limit(1);
  const [tenant] = settings
    ? []
    : await executor
        .select({ currency: tenants.currency })
        .from(tenants)
        .where(eq(tenants.id, tenantId))
        .limit(1);
  return {
    ...data,
    tenantId,
    departmentScopeId:
      data.departmentScopeId === undefined ? defaults.departmentId : data.departmentScopeId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
    currency: data.currency ?? settings?.currency ?? tenant?.currency ?? undefined,
    createdByMemberId: memberId,
    updatedByMemberId: memberId,
  };
}
