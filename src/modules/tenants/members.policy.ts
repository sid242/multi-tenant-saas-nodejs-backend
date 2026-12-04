import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { tenantMembers } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { requireResourcePolicy, resourceActionFlag } from '@/modules/pbac/pbac.resource-scope';

import { addMemberDto } from './tenants.dto';

function parseMemberId(req: Request): string {
  return z.string().uuid().parse(req.params?.memberId);
}

/**
 * Handles member action columns.
 * @param tenantId - Input parameter.
 */
export async function memberActionColumns(tenantId: string) {
  const columns = getTableColumns(tenantMembers);
  return {
    canUpdate: await resourceActionFlag(tenantId, 'members', 'update', columns, 'members:update'),
    canDelete: await resourceActionFlag(tenantId, 'members', 'delete', columns, 'members:delete'),
    canAssignRole: await resourceActionFlag(tenantId, 'members', 'update', columns, 'roles:assign'),
  };
}

async function memberTarget(req: Request) {
  const memberId = parseMemberId(req);
  const [record] = await tenantDb()
    .select()
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, req.tenant!.id), eq(tenantMembers.id, memberId)))
    .limit(1);
  return record ?? null;
}

async function memberCreateDefaultTarget(req: Request) {
  const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
  return {
    tenantId: req.tenant!.id,
    primaryDepartmentId: defaults.departmentId,
    shiftId: defaults.shiftId,
    managerMemberId: req.membership?.id,
  };
}

export const requireMemberRead = requireResourcePolicy({
  resource: 'members',
  action: 'read',
});

export const requireMemberExport = requireResourcePolicy({
  resource: 'members',
  action: 'export',
});

export const requireMemberGet = requireResourcePolicy({
  resource: 'members',
  action: 'read',
  getTargetResource: memberTarget,
});

export const requireMemberCreate = requireResourcePolicy({
  resource: 'members',
  action: 'create',
  getTargetResource: async (req) => {
    const data = addMemberDto.parse(req.valid?.body ?? req.body);
    const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
    const primaryDepartmentId =
      data.primaryDepartmentId === undefined ? defaults.departmentId : data.primaryDepartmentId;
    const shiftId = data.shiftId === undefined ? defaults.shiftId : data.shiftId;
    await validateOrgScope(
      req.tenant!.id,
      { departmentId: primaryDepartmentId, shiftId },
      tenantDb(),
    );
    return {
      ...data,
      tenantId: req.tenant!.id,
      primaryDepartmentId,
      shiftId,
      departmentId: primaryDepartmentId,
      managerMemberId: req.membership?.id,
      createdByMemberId: req.membership?.id,
      status: 'INVITED',
    };
  },
});

export const requireMemberBulkCreate = requireResourcePolicy({
  resource: 'members',
  action: 'create',
  getTargetResource: memberCreateDefaultTarget,
});

export const requireMemberImportJobRead = requireResourcePolicy({
  resource: 'members',
  action: 'read',
  getTargetResource: memberCreateDefaultTarget,
});

export const requireMemberUpdate = requireResourcePolicy({
  resource: 'members',
  action: 'update',
  getTargetResource: memberTarget,
});

export const requireMemberDelete = requireResourcePolicy({
  resource: 'members',
  action: 'delete',
  getTargetResource: memberTarget,
});
