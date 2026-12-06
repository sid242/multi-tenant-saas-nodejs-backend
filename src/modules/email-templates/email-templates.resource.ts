import {
  emailMessages,
  emailSuppressions,
  emailTemplates,
} from '@/db/schema/content/email-templates';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const emailTemplateResource = definePolicyResource({
  table: emailTemplates,
  resource: 'email-templates',
  displayName: 'Email templates',
  description: 'Workspace template content and inherited version history',
  actions: ['read', 'create', 'update', 'delete', 'send', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'category',
    'status',
    'locale',
  ],
});

export const emailSuppressionResource = definePolicyResource({
  table: emailSuppressions,
  resource: 'email-suppressions',
  displayName: 'Email Suppressions',
  description: 'Scoped email suppression entries',
  actions: ['read', 'create', 'delete', '*'],
  attributes: ['id', 'tenantId', 'createdByMemberId', 'departmentId', 'shiftId', 'reason', 'email'],
});

export const emailDeliveryResource = definePolicyResource({
  table: emailMessages,
  resource: 'email-delivery-logs',
  displayName: 'Email Delivery Logs',
  description: 'Outbound email message logs with inherited template scope',
  actions: ['read', '*'],
  attributes: [
    'id',
    'tenantId',
    'templateId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'status',
    'provider',
  ],
});
