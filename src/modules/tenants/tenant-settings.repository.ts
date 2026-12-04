import { eq } from 'drizzle-orm';

import {
  tenantSecurityPolicies,
  tenantSettings,
  type NewTenantSecurityPolicyRecord,
  type NewTenantSettingRecord,
  type TenantSecurityPolicyRecord,
  type TenantSettingRecord,
} from '@/db/schema/index';
import { tenantDb } from '@/db/tenancy/context';

import type { UpdateTenantSecurityPolicyDto, UpdateTenantSettingsDto } from './tenants.dto';

/**
 * Finds settings by tenant id.
 * @param tenantId - Input parameter.
 */
export async function findSettingsByTenantId(
  tenantId: string,
): Promise<TenantSettingRecord | undefined> {
  const [record] = await tenantDb()
    .select()
    .from(tenantSettings)
    .where(eq(tenantSettings.tenantId, tenantId));
  return record;
}

/**
 * Upserts settings.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 */
export async function upsertSettings(
  tenantId: string,
  data: UpdateTenantSettingsDto,
): Promise<TenantSettingRecord> {
  const payload: Partial<NewTenantSettingRecord> = {
    ...data,
    tenantId,
    updatedAt: new Date(),
  };

  const [record] = await tenantDb()
    .insert(tenantSettings)
    .values({
      tenantId,
      ...data,
    })
    .onConflictDoUpdate({
      target: [tenantSettings.tenantId],
      set: payload,
    })
    .returning();

  return record!;
}

/**
 * Finds security policy by tenant id.
 * @param tenantId - Input parameter.
 */
export async function findSecurityPolicyByTenantId(
  tenantId: string,
): Promise<TenantSecurityPolicyRecord | undefined> {
  const [record] = await tenantDb()
    .select()
    .from(tenantSecurityPolicies)
    .where(eq(tenantSecurityPolicies.tenantId, tenantId));
  return record;
}

/**
 * Upserts security policy.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 */
export async function upsertSecurityPolicy(
  tenantId: string,
  data: UpdateTenantSecurityPolicyDto,
): Promise<TenantSecurityPolicyRecord> {
  const payload: Partial<NewTenantSecurityPolicyRecord> = {
    ...data,
    tenantId,
    updatedAt: new Date(),
  };

  const [record] = await tenantDb()
    .insert(tenantSecurityPolicies)
    .values({
      tenantId,
      ...data,
    })
    .onConflictDoUpdate({
      target: [tenantSecurityPolicies.tenantId],
      set: payload,
    })
    .returning();

  return record!;
}
