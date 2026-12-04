import { and, desc, eq, getTableColumns, isNotNull, isNull, sql } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  apiKeys,
  tenantMembers,
  webhookDeliveries,
  webhookEndpoints,
  type ApiKeyRecord,
  type NewApiKeyRecord,
  type NewWebhookDeliveryRecord,
  type NewWebhookEndpointRecord,
  type WebhookDeliveryRecord,
  type WebhookEndpointRecord,
} from '@/db/schema/index';
import { assertTenantScope, tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import {
  enforceProposedResource,
  resourcePolicyWhere,
  resourceRequest,
} from '@/modules/pbac/pbac.resource-scope';

import { apiKeyActionColumns, webhookActionColumns } from './developers.policy';

export const publicApiKey = {
  id: apiKeys.id,
  tenantId: apiKeys.tenantId,
  name: apiKeys.name,
  prefix: apiKeys.prefix,
  scopes: apiKeys.scopes,
  createdByMemberId: apiKeys.createdByMemberId,
  lastUsedAt: apiKeys.lastUsedAt,
  lastUsedIp: apiKeys.lastUsedIp,
  expiresAt: apiKeys.expiresAt,
  revokedAt: apiKeys.revokedAt,
  rateLimitPerMin: apiKeys.rateLimitPerMin,
  allowedIps: apiKeys.allowedIps,
  createdAt: apiKeys.createdAt,
  updatedAt: apiKeys.updatedAt,
};

export type PublicApiKey = typeof publicApiKey;

/** Public directory scope excludes private profile/employment/contact fields. */
export async function findPublicApiMembers(tenantId: string) {
  assertTenantScope(tenantId);
  return tenantDb()
    .select({
      id: tenantMembers.id,
      userId: tenantMembers.userId,
      displayName: tenantMembers.displayName,
      status: tenantMembers.status,
      joinedAt: tenantMembers.joinedAt,
    })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        isNull(tenantMembers.deletedAt),
        eq(tenantMembers.status, 'ACTIVE'),
      ),
    );
}

// ─── API Keys ─────────────────────────────────────────────────────────────

/**
 * Creates api key.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createApiKey(
  data: NewApiKeyRecord,
  executor: DbExecutor = tenantDb(),
): Promise<ApiKeyRecord> {
  assertTenantScope(data.tenantId);
  const actorUserId = resourceRequest()?.user?.id;
  const defaults = actorUserId
    ? await memberOrgDefaults(data.tenantId, actorUserId, executor)
    : { departmentId: null, shiftId: null };
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, executor);
  await enforceProposedResource('api-keys', { ...data, ...scope });
  const [created] = await executor
    .insert(apiKeys)
    .values({ ...data, ...scope })
    .returning();
  if (!created) throw new Error('Failed to create API key');
  return created;
}

/**
 * Finds api key by id.
 * @param tenantId - Input parameter.
 * @param keyId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findApiKeyById(
  tenantId: string,
  keyId: string,
  executor: DbExecutor = tenantDb(),
): Promise<ApiKeyRecord | null> {
  assertTenantScope(tenantId);
  const [key] = await executor
    .select({ ...getTableColumns(apiKeys), ...(await apiKeyActionColumns(tenantId)) })
    .from(apiKeys)
    .where(
      and(
        eq(apiKeys.tenantId, tenantId),
        eq(apiKeys.id, keyId),
        await resourcePolicyWhere(tenantId, 'api-keys', getTableColumns(apiKeys)),
      ),
    )
    .limit(1);
  return key ?? null;
}

/**
 * Finds api key by key hash.
 * @param keyHash - Input parameter.
 * @param executor - Input parameter.
 */
export async function findApiKeyByKeyHash(
  keyHash: string,
  executor: DbExecutor = tenantDb(),
): Promise<ApiKeyRecord | null> {
  const [key] = await executor.select().from(apiKeys).where(eq(apiKeys.keyHash, keyHash)).limit(1);
  return key ?? null;
}

/**
 * Lists api keys.
 * @param tenantId - Input parameter.
 * @param filter - Input parameter.
 * @param executor - Input parameter.
 */
export async function listApiKeys(
  tenantId: string,
  filter: { status?: 'active' | 'revoked' | 'expired' | 'all'; page: number; limit: number },
  executor: DbExecutor = tenantDb(),
): Promise<{ items: ApiKeyRecord[]; total: number; page: number; limit: number }> {
  assertTenantScope(tenantId);

  const conditions = [eq(apiKeys.tenantId, tenantId)];
  const scope = await resourcePolicyWhere(tenantId, 'api-keys', getTableColumns(apiKeys));
  if (scope) conditions.push(scope);

  if (filter.status === 'active') {
    conditions.push(isNull(apiKeys.revokedAt));
  } else if (filter.status === 'revoked') {
    conditions.push(isNotNull(apiKeys.revokedAt));
  }

  const offset = (filter.page - 1) * filter.limit;

  const [items, countResult] = await Promise.all([
    executor
      .select({ ...getTableColumns(apiKeys), ...(await apiKeyActionColumns(tenantId)) })
      .from(apiKeys)
      .where(and(...conditions))
      .orderBy(desc(apiKeys.createdAt))
      .limit(filter.limit)
      .offset(offset),
    executor
      .select({ count: sql<number>`count(*)::int` })
      .from(apiKeys)
      .where(and(...conditions)),
  ]);

  return {
    items,
    total: countResult[0]?.count ?? 0,
    page: filter.page,
    limit: filter.limit,
  };
}

/**
 * Revokes api key.
 * @param tenantId - Input parameter.
 * @param keyId - Input parameter.
 * @param executor - Input parameter.
 */
export async function revokeApiKey(
  tenantId: string,
  keyId: string,
  executor: DbExecutor = tenantDb(),
): Promise<ApiKeyRecord | null> {
  assertTenantScope(tenantId);
  const [revoked] = await executor
    .update(apiKeys)
    .set({ revokedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(apiKeys.tenantId, tenantId),
        eq(apiKeys.id, keyId),
        await resourcePolicyWhere(tenantId, 'api-keys', getTableColumns(apiKeys)),
      ),
    )
    .returning();
  return revoked ?? null;
}

/**
 * Updates api key usage.
 * @param keyId - Input parameter.
 * @param ip - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateApiKeyUsage(
  keyId: string,
  ip: string,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<void> {
  const conditions = [eq(apiKeys.id, keyId)];
  if (tenantId) {
    assertTenantScope(tenantId);
    conditions.push(eq(apiKeys.tenantId, tenantId));
  }
  await executor
    .update(apiKeys)
    .set({ lastUsedAt: new Date(), lastUsedIp: ip, updatedAt: new Date() })
    .where(and(...conditions));
}

/**
 * Counts active api keys.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function countActiveApiKeys(
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<number> {
  assertTenantScope(tenantId);
  const [result] = await executor
    .select({ count: sql<number>`count(*)::int` })
    .from(apiKeys)
    .where(and(eq(apiKeys.tenantId, tenantId), isNull(apiKeys.revokedAt)));
  return result?.count ?? 0;
}

// ─── Webhooks ─────────────────────────────────────────────────────────────

/**
 * Creates webhook endpoint.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createWebhookEndpoint(
  data: NewWebhookEndpointRecord,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookEndpointRecord> {
  assertTenantScope(data.tenantId);
  const actorUserId = resourceRequest()?.user?.id;
  const defaults = actorUserId
    ? await memberOrgDefaults(data.tenantId, actorUserId, executor)
    : { departmentId: null, shiftId: null };
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, executor);
  await enforceProposedResource('webhooks', { ...data, ...scope });
  const [created] = await executor
    .insert(webhookEndpoints)
    .values({ ...data, ...scope })
    .returning();
  if (!created) throw new Error('Failed to create webhook endpoint');
  return created;
}

/**
 * Finds webhook endpoint by id.
 * @param tenantId - Input parameter.
 * @param endpointId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findWebhookEndpointById(
  tenantId: string,
  endpointId: string,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookEndpointRecord | null> {
  assertTenantScope(tenantId);
  const [endpoint] = await executor
    .select({ ...getTableColumns(webhookEndpoints), ...(await webhookActionColumns(tenantId)) })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.tenantId, tenantId),
        eq(webhookEndpoints.id, endpointId),
        await resourcePolicyWhere(tenantId, 'webhooks', getTableColumns(webhookEndpoints)),
      ),
    )
    .limit(1);
  return endpoint ?? null;
}

/**
 * Lists webhook endpoints.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function listWebhookEndpoints(
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookEndpointRecord[]> {
  assertTenantScope(tenantId);
  return executor
    .select({ ...getTableColumns(webhookEndpoints), ...(await webhookActionColumns(tenantId)) })
    .from(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.tenantId, tenantId),
        await resourcePolicyWhere(tenantId, 'webhooks', getTableColumns(webhookEndpoints)),
      ),
    )
    .orderBy(desc(webhookEndpoints.createdAt));
}

/**
 * Updates webhook endpoint.
 * @param tenantId - Input parameter.
 * @param endpointId - Input parameter.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateWebhookEndpoint(
  tenantId: string,
  endpointId: string,
  data: Partial<NewWebhookEndpointRecord>,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookEndpointRecord | null> {
  assertTenantScope(tenantId);
  await validateOrgScope(
    tenantId,
    { departmentId: data.departmentId, shiftId: data.shiftId },
    executor,
  );
  const [updated] = await executor
    .update(webhookEndpoints)
    .set({ ...data, updatedAt: new Date() })
    .where(
      and(
        eq(webhookEndpoints.tenantId, tenantId),
        eq(webhookEndpoints.id, endpointId),
        await resourcePolicyWhere(tenantId, 'webhooks', getTableColumns(webhookEndpoints)),
      ),
    )
    .returning();
  return updated ?? null;
}

/**
 * Deletes webhook endpoint.
 * @param tenantId - Input parameter.
 * @param endpointId - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteWebhookEndpoint(
  tenantId: string,
  endpointId: string,
  executor: DbExecutor = tenantDb(),
): Promise<boolean> {
  assertTenantScope(tenantId);
  const result = await executor
    .delete(webhookEndpoints)
    .where(
      and(
        eq(webhookEndpoints.tenantId, tenantId),
        eq(webhookEndpoints.id, endpointId),
        await resourcePolicyWhere(tenantId, 'webhooks', getTableColumns(webhookEndpoints)),
      ),
    )
    .returning({ id: webhookEndpoints.id });
  return result.length > 0;
}

/**
 * Finds active endpoints for event.
 * @param tenantId - Input parameter.
 * @param eventType - Input parameter.
 * @param executor - Input parameter.
 */
export async function findActiveEndpointsForEvent(
  tenantId: string,
  eventType: string,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookEndpointRecord[]> {
  assertTenantScope(tenantId);
  const endpoints = await executor
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.tenantId, tenantId), eq(webhookEndpoints.status, 'ACTIVE')));

  return endpoints.filter((ep) => ep.events?.includes(eventType) || ep.events?.includes('*'));
}

// ─── Webhook Deliveries ────────────────────────────────────────────────────

/**
 * Creates webhook delivery.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createWebhookDelivery(
  data: NewWebhookDeliveryRecord,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookDeliveryRecord> {
  assertTenantScope(data.tenantId);
  const [created] = await executor.insert(webhookDeliveries).values(data).returning();
  if (!created) throw new Error('Failed to create webhook delivery record');
  return created;
}

/**
 * Lists webhook deliveries.
 * @param tenantId - Input parameter.
 * @param endpointId - Input parameter.
 * @param filter - Input parameter.
 * @param executor - Input parameter.
 */
export async function listWebhookDeliveries(
  tenantId: string,
  endpointId: string,
  filter: { status?: 'PENDING' | 'SUCCESS' | 'FAILED' | 'all'; page: number; limit: number },
  executor: DbExecutor = tenantDb(),
): Promise<{ items: WebhookDeliveryRecord[]; total: number; page: number; limit: number }> {
  assertTenantScope(tenantId);

  const conditions = [
    eq(webhookDeliveries.tenantId, tenantId),
    eq(webhookDeliveries.endpointId, endpointId),
  ];
  const endpointScope = await resourcePolicyWhere(
    tenantId,
    'webhooks',
    getTableColumns(webhookEndpoints),
    'read',
  );
  if (endpointScope) {
    conditions.push(
      sql`EXISTS (SELECT 1 FROM ${webhookEndpoints} WHERE ${webhookEndpoints.tenantId} = ${webhookDeliveries.tenantId} AND ${webhookEndpoints.id} = ${webhookDeliveries.endpointId} AND ${endpointScope})`,
    );
  }

  if (filter.status && filter.status !== 'all') {
    conditions.push(eq(webhookDeliveries.status, filter.status));
  }

  const offset = (filter.page - 1) * filter.limit;

  const [items, countResult] = await Promise.all([
    executor
      .select()
      .from(webhookDeliveries)
      .where(and(...conditions))
      .orderBy(desc(webhookDeliveries.createdAt))
      .limit(filter.limit)
      .offset(offset),
    executor
      .select({ count: sql<number>`count(*)::int` })
      .from(webhookDeliveries)
      .where(and(...conditions)),
  ]);

  return {
    items,
    total: countResult[0]?.count ?? 0,
    page: filter.page,
    limit: filter.limit,
  };
}

/**
 * Finds webhook delivery by id.
 * @param tenantId - Input parameter.
 * @param endpointId - Input parameter.
 * @param deliveryId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findWebhookDeliveryById(
  tenantId: string,
  endpointId: string,
  deliveryId: string,
  executor: DbExecutor = tenantDb(),
): Promise<WebhookDeliveryRecord | null> {
  assertTenantScope(tenantId);
  const endpointScope = await resourcePolicyWhere(
    tenantId,
    'webhooks',
    getTableColumns(webhookEndpoints),
    'read',
  );
  const [delivery] = await executor
    .select()
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.tenantId, tenantId),
        eq(webhookDeliveries.endpointId, endpointId),
        eq(webhookDeliveries.id, deliveryId),
        endpointScope
          ? sql`EXISTS (SELECT 1 FROM ${webhookEndpoints} WHERE ${webhookEndpoints.tenantId} = ${webhookDeliveries.tenantId} AND ${webhookEndpoints.id} = ${webhookDeliveries.endpointId} AND ${endpointScope})`
          : undefined,
      ),
    )
    .limit(1);
  return delivery ?? null;
}
