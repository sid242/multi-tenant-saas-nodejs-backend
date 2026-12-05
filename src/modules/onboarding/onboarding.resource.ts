import { onboardingProgress, supportTickets } from '@/db/schema/onboarding';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const onboardingResource = definePolicyResource({
  table: onboardingProgress,
  resource: 'onboarding',
  displayName: 'Workspace Onboarding',
  description: 'Workspace onboarding checklist progress',
  actions: ['read', 'update', '*'],
  attributes: ['id', 'tenantId', 'updatedByMemberId'],
});

export const supportTicketResource = definePolicyResource({
  table: supportTickets,
  resource: 'support-tickets',
  displayName: 'Support Tickets',
  description: 'Scoped tenant support tickets and replies',
  actions: ['read', 'create', 'reply', 'update', '*'],
  attributes: [
    'id',
    'tenantId',
    'createdByMemberId',
    'departmentId',
    'shiftId',
    'status',
    'priority',
    'category',
  ],
});
