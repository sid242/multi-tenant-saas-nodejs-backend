import { and, eq, getTableColumns, isNull, sql } from 'drizzle-orm';

import { departments, policies, shifts, tenantMembers } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';

export async function getOrgSummary(tenantId: string, permissions: readonly string[]) {
  const can = (permission: string) => permissions.includes('*') || permissions.includes(permission);
  const db = tenantDb();
  const [departmentCount, shiftCount, unassignedMembers, scopedPolicies] = await Promise.all([
    can('departments:read')
      ? db.$count(
          departments,
          and(
            eq(departments.tenantId, tenantId),
            isNull(departments.deletedAt),
            await resourcePolicyWhere(tenantId, 'org', {
              ...getTableColumns(departments),
              targetType: sql`'Department'`,
            }),
          ),
        )
      : null,
    can('shifts:read')
      ? db.$count(
          shifts,
          and(
            eq(shifts.tenantId, tenantId),
            await resourcePolicyWhere(tenantId, 'org', {
              ...getTableColumns(shifts),
              targetType: sql`'Shift'`,
              code: sql`NULL`,
            }),
          ),
        )
      : null,
    can('members:read')
      ? db.$count(
          tenantMembers,
          and(
            eq(tenantMembers.tenantId, tenantId),
            eq(tenantMembers.status, 'ACTIVE'),
            isNull(tenantMembers.primaryDepartmentId),
            isNull(tenantMembers.shiftId),
            await resourcePolicyWhere(tenantId, 'members', getTableColumns(tenantMembers)),
          ),
        )
      : null,
    can('roles:read')
      ? db.$count(
          policies,
          and(
            eq(policies.tenantId, tenantId),
            eq(policies.isActive, true),
            eq(policies.resource, 'org'),
            await resourcePolicyWhere(tenantId, 'policies', getTableColumns(policies)),
          ),
        )
      : null,
  ]);
  return { departmentCount, shiftCount, unassignedMembers, scopedPolicies };
}

export {
  listDepartments,
  createDepartment,
  updateDepartment,
  deleteDepartment,
  validateDepartmentBelongsToTenant,
} from './departments/departments.service';
export {
  listShifts,
  createShift,
  updateShift,
  deleteShift,
  validateShiftBelongsToTenant,
} from './shifts/shifts.service';
export { getTenantGeoAccess, replaceTenantGeoAccess } from './geo-scopes/geo-scopes.service';
export {
  getMemberScopes,
  replaceMemberScopes,
  findOperatorMemberId,
} from './member-scopes/member-scopes.service';
