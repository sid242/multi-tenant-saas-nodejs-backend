import { and, eq, getTableColumns, getTableName, isNull, or } from 'drizzle-orm';

import { entityAssignments, fileFolders, payments, shifts, subscriptions } from '@/db/schema';
import { primaryDbHandle, primaryTenantPolicyDb, tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';
import { getPolicyTable } from '@/modules/access/pbac/registry/define-policy-resource';
import { PBAC_REGISTRY } from '@/modules/access/pbac/registry/pbac.registry';

/** Resolve identifiers only against registered tables, never against a supplied record body. */
export async function loadPolicyTarget(
  tenantId: string,
  resource: string,
  recordId: string,
  targetType?: string,
): Promise<Record<string, unknown>> {
  const definition = PBAC_REGISTRY.resources.find((entry) => entry.resource === resource);
  let table = getPolicyTable(resource);
  if (resource === 'files' && targetType === 'FileFolder') table = fileFolders;
  if (resource === 'org' && targetType === 'Shift') table = shifts;
  if (resource === 'billing' && targetType === 'Payment') table = payments;
  if (resource === 'billing' && targetType === 'Subscription') table = subscriptions;
  if (!definition || !table) throw AppError.badRequest('This resource has no stored record target');
  const tableName = getTableName(table);
  if (targetType && tableName !== targetType)
    throw AppError.badRequest('Target type is not valid for this policy resource');
  const columns = getTableColumns(table);
  if (!columns.id) throw AppError.badRequest('This resource has no record identifier');
  const conditions = [eq(columns.id, recordId)];
  if (columns.tenantId) {
    conditions.push(
      resource === 'roles'
        ? or(eq(columns.tenantId, tenantId), isNull(columns.tenantId))!
        : eq(columns.tenantId, tenantId),
    );
  } else if (resource === 'tenants') {
    conditions.push(eq(columns.id, tenantId));
  } else {
    throw AppError.badRequest('This resource has no tenant boundary');
  }
  if (columns.deletedAt) conditions.push(isNull(columns.deletedAt));
  if (resource === 'roles' && columns.scope) conditions.push(eq(columns.scope, 'TENANT'));
  if (resource === 'groups' && columns.scope) conditions.push(eq(columns.scope, 'TENANT'));
  const executor =
    resource === 'policies'
      ? primaryTenantPolicyDb(tenantId)
      : ['tenants', 'billing'].includes(resource)
        ? primaryDbHandle()
        : tenantDb();
  const [stored] = await executor
    .select()
    .from(table)
    .where(and(...conditions))
    .limit(1);
  if (!stored) throw AppError.notFound('Record not found in this workspace');
  const record: Record<string, unknown> = { ...stored, targetType: tableName };
  if (resource === 'tenants') record.tenantId = record.id;
  if (resource === 'roles') record.tenantId = tenantId;
  if (resource === 'files') {
    record.createdByMemberId = Object.hasOwn(record, 'ownerMemberId')
      ? record.ownerMemberId
      : record.createdByMemberId;
    record.ownerMemberId = record.ownerMemberId ?? record.createdByMemberId;
    record.folderId = Object.hasOwn(record, 'folderId') ? record.folderId : record.parentId;
  }
  return record;
}

export function policyAssignmentType(resource: string): string {
  // Preserve existing saved template identifiers outside the original Lead resource.
  return resource === 'leads' ? 'Lead' : resource;
}

/** Single-record evaluation uses the same active assignments as the SQL EXISTS compiler. */
export async function withPolicyAssignments(
  tenantId: string,
  resource: string,
  record: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (typeof record.id !== 'string') return record;
  const assignments = await tenantDb()
    .select({ memberId: entityAssignments.assigneeMemberId })
    .from(entityAssignments)
    .where(
      and(
        eq(entityAssignments.tenantId, tenantId),
        eq(entityAssignments.entityType, policyAssignmentType(resource)),
        eq(entityAssignments.entityId, record.id),
        isNull(entityAssignments.unassignedAt),
      ),
    );
  return { ...record, assignedMemberIds: assignments.map((row) => row.memberId) };
}
