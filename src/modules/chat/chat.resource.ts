import { chatChannels } from '@/db/schema/chat/tenant-chat';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const chatResource = definePolicyResource({
  table: chatChannels,
  resource: 'chat',
  displayName: 'Tenant Team Chat',
  description: 'Scoped workspace chat channels, messages, and attachments',
  actions: ['read', 'create', 'update', 'write', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'type'],
});
