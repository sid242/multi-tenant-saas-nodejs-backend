import { apiKeys } from '@/db/schema/developers/api-keys';
import { webhookEndpoints } from '@/db/schema/developers/webhooks';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const apiKeyResource = definePolicyResource({
  table: apiKeys,
  resource: 'api-keys',
  displayName: 'Developer API Keys',
  description: 'Scoped workspace API keys',
  actions: ['read', 'create', 'update', 'delete', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'prefix'],
});

export const webhookResource = definePolicyResource({
  table: webhookEndpoints,
  resource: 'webhooks',
  displayName: 'Developer Webhooks',
  description: 'Scoped webhook endpoints and delivery logs',
  actions: ['read', 'create', 'update', 'delete', 'manage', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'status'],
});
