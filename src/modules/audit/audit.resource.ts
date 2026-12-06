import { auditLogs } from '@/db/schema/audit/audit-logs';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const auditResource = definePolicyResource({
  table: auditLogs,
  resource: 'audit',
  displayName: 'Audit Trail',
  description: 'Workspace security audit logs, exports, and retention policy',
  actions: ['read', 'export', 'manage', '*'],
  attributes: [
    'id',
    'tenantId',
    'userId',
    'actorUserId',
    'action',
    'entityType',
    'result',
    'source',
  ],
});
