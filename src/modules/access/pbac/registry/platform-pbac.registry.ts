import { getTableColumns } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';

import {
  platformAuditLogs,
  platformRoles,
  platformStaff,
  platformTasks,
  tenants,
  userGroups,
  users,
} from '@/db/schema';

import { arePolicyConditionsValid, type ResourceDefinition } from './pbac.registry';

/** Only these surfaces have trusted target loaders and pre-pagination SQL scoping. */
export const PLATFORM_POLICY_TABLES: Readonly<
  Record<string, { table: PgTable; path: string; attributes: string[] }>
> = {
  tenants: {
    table: tenants,
    path: 'tenants',
    attributes: ['id', 'name', 'slug', 'status', 'plan', 'databaseMode', 'region', 'createdAt'],
  },
  platform_staff: {
    table: platformStaff,
    path: 'staff',
    attributes: ['id', 'roleId', 'status', 'department', 'createdAt'],
  },
  platform_users: { table: users, path: 'users', attributes: ['id', 'status', 'createdAt'] },
  platform_roles: {
    table: platformRoles,
    path: 'roles',
    attributes: ['id', 'key', 'name', 'isActive', 'createdAt'],
  },
  platform_groups: {
    table: userGroups,
    path: 'groups',
    attributes: ['id', 'name', 'slug', 'status', 'createdAt'],
  },
  platform_audit: {
    table: platformAuditLogs,
    path: 'audit-logs',
    attributes: ['id', 'actorStaffId', 'action', 'targetType', 'targetId', 'tenantId', 'createdAt'],
  },
  platform_tasks: {
    table: platformTasks,
    path: 'tasks',
    attributes: [
      'id',
      'status',
      'priority',
      'visibility',
      'isAllDay',
      'startDate',
      'dueDate',
      'createdByStaffId',
      'updatedByStaffId',
      'createdAt',
    ],
  },
};

export const PLATFORM_POLICY_RESOURCES: ResourceDefinition[] = Object.entries(
  PLATFORM_POLICY_TABLES,
).map(([resource, target]) => {
  const columns = getTableColumns(target.table);
  return {
    resource,
    displayName: resource,
    description: 'Platform record policy fields',
    actions: ['*'],
    attributes: target.attributes.map((name) => {
      const type = columns[name]?.dataType;
      if (!type || !['string', 'number', 'boolean', 'date', 'array'].includes(type))
        throw new Error(`Unsupported platform policy column ${resource}.${name}`);
      return {
        name,
        path: `resource.${name}`,
        type: type as 'string' | 'number' | 'boolean' | 'date' | 'array',
        description: name,
      };
    }),
  };
});

export function arePlatformPolicyConditionsValid(resource: string, conditions: unknown): boolean {
  // Wildcards are safe only for unconditional policies: platform tables have different shapes.
  if (resource === '*')
    return (
      typeof conditions === 'object' &&
      conditions !== null &&
      'always' in conditions &&
      conditions.always === true &&
      Object.keys(conditions).length === 1
    );
  if (!arePolicyConditionsValid(resource, conditions, 0, PLATFORM_POLICY_RESOURCES)) return false;
  const supportedReferences = (tree: unknown): boolean => {
    if (!tree || typeof tree !== 'object' || Array.isArray(tree)) return false;
    const node = tree as Record<string, unknown>;
    if (typeof node.attribute === 'string') {
      if (node.operator === '$assignedTo' || node.operator === '$inTeamOf') return false;
      return (
        typeof node.value !== 'string' ||
        !node.value.startsWith('actor.') ||
        node.value === 'actor.userId'
      );
    }
    return Object.values(node).every(
      (value) => !Array.isArray(value) || value.every(supportedReferences),
    );
  };
  return supportedReferences(conditions);
}
