import { activityFeed } from '@/db/schema/analytics/activity';
import { usageEvents } from '@/db/schema/analytics/usage';
import { definePolicyResource } from '@/modules/access/pbac/registry/define-policy-resource';

export const activityResource = definePolicyResource({
  table: activityFeed,
  resource: 'activity',
  displayName: 'Activity feed',
  description: 'Immutable workspace activity scoped by actor and organization',
  actions: ['read', '*'],
  attributes: ['id', 'tenantId', 'actorMemberId', 'departmentId', 'shiftId', 'entityType', 'verb'],
});

export const usageResource = definePolicyResource({
  table: usageEvents,
  resource: 'usage',
  displayName: 'Metered usage',
  description: 'Workspace meter aggregates; scope by meter rather than individual actor',
  actions: ['read', 'create', '*'],
  attributes: ['tenantId', 'meter', 'unit'],
});
