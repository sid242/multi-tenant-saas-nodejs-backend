import { policies } from '@/db/schema/access/policies';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const policyResource = definePolicyResource({
  table: policies,
  resource: 'policies',
  displayName: 'Access Policies',
  description: 'PBAC policy definitions and role attachments',
  actions: ['read', 'create', 'update', 'delete', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'resource', 'action', 'effect'],
});
