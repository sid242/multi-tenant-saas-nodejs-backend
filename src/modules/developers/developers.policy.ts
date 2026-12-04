import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { apiKeys, webhookEndpoints } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { requireResourcePolicy, resourceActionFlag } from '@/modules/pbac/pbac.resource-scope';

import { createApiKeyDto, createWebhookEndpointDto } from './developers.dto';
import { DEVELOPERS_PERMISSIONS as P } from './developers.permissions';

/**
 * Handles api key action columns.
 * @param tenantId - Input parameter.
 */
export async function apiKeyActionColumns(tenantId: string) {
  const columns = getTableColumns(apiKeys);
  return {
    canRotate: await resourceActionFlag(tenantId, 'api-keys', 'update', columns, P.API_KEYS_MANAGE),
    canRevoke: await resourceActionFlag(tenantId, 'api-keys', 'delete', columns, P.API_KEYS_MANAGE),
  };
}

/**
 * Handles webhook action columns.
 * @param tenantId - Input parameter.
 */
export async function webhookActionColumns(tenantId: string) {
  const columns = getTableColumns(webhookEndpoints);
  return {
    canUpdate: await resourceActionFlag(tenantId, 'webhooks', 'update', columns, P.WEBHOOKS_MANAGE),
    canDelete: await resourceActionFlag(tenantId, 'webhooks', 'delete', columns, P.WEBHOOKS_MANAGE),
    canManage: await resourceActionFlag(tenantId, 'webhooks', 'manage', columns, P.WEBHOOKS_MANAGE),
  };
}

async function apiKeyTarget(req: Request) {
  const keyId = z.string().uuid().parse(req.params.keyId);
  const [record] = await tenantDb()
    .select()
    .from(apiKeys)
    .where(and(eq(apiKeys.tenantId, req.tenant!.id), eq(apiKeys.id, keyId)))
    .limit(1);
  return record ?? null;
}

async function webhookTarget(req: Request) {
  const endpointId = z.string().uuid().parse(req.params.endpointId);
  const [record] = await tenantDb()
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.tenantId, req.tenant!.id), eq(webhookEndpoints.id, endpointId)))
    .limit(1);
  return record ?? null;
}

export const requireApiKeyRead = requireResourcePolicy({ resource: 'api-keys', action: 'read' });
export const requireApiKeyCreate = requireResourcePolicy({
  resource: 'api-keys',
  action: 'create',
  getTargetResource: async (req) => {
    const data = createApiKeyDto.parse(req.valid?.body ?? req.body);
    const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
    const scope = {
      departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
      shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
    };
    await validateOrgScope(req.tenant!.id, scope, tenantDb());
    return {
      ...data,
      ...scope,
      tenantId: req.tenant!.id,
      createdByMemberId: req.membership?.id,
    };
  },
});
export const requireApiKeyGet = requireResourcePolicy({
  resource: 'api-keys',
  action: 'read',
  getTargetResource: apiKeyTarget,
});
export const requireApiKeyRotate = requireResourcePolicy({
  resource: 'api-keys',
  action: 'update',
  getTargetResource: apiKeyTarget,
});
export const requireApiKeyRevoke = requireResourcePolicy({
  resource: 'api-keys',
  action: 'delete',
  getTargetResource: apiKeyTarget,
});

export const requireWebhookRead = requireResourcePolicy({ resource: 'webhooks', action: 'read' });
export const requireWebhookCreate = requireResourcePolicy({
  resource: 'webhooks',
  action: 'create',
  getTargetResource: async (req) => {
    const data = createWebhookEndpointDto.parse(req.valid?.body ?? req.body);
    const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
    const scope = {
      departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
      shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
    };
    await validateOrgScope(req.tenant!.id, scope, tenantDb());
    return {
      ...data,
      ...scope,
      tenantId: req.tenant!.id,
      createdByMemberId: req.membership?.id,
      status: 'ACTIVE',
    };
  },
});
export const requireWebhookGet = requireResourcePolicy({
  resource: 'webhooks',
  action: 'read',
  getTargetResource: webhookTarget,
});
export const requireWebhookUpdate = requireResourcePolicy({
  resource: 'webhooks',
  action: 'update',
  getTargetResource: webhookTarget,
});
export const requireWebhookDelete = requireResourcePolicy({
  resource: 'webhooks',
  action: 'delete',
  getTargetResource: webhookTarget,
});
export const requireWebhookManage = requireResourcePolicy({
  resource: 'webhooks',
  action: 'manage',
  getTargetResource: webhookTarget,
});
