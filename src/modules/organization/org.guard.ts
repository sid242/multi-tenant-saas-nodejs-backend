import { and, eq, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { departments, shifts } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';

async function departmentTarget(req: Request) {
  const departmentId = z.string().uuid().parse(req.params?.departmentId);
  const [record] = await tenantDb()
    .select()
    .from(departments)
    .where(
      and(
        eq(departments.tenantId, req.tenant!.id),
        eq(departments.id, departmentId),
        isNull(departments.deletedAt),
      ),
    )
    .limit(1);
  return record ? { ...record, targetType: 'Department' } : null;
}

async function shiftTarget(req: Request) {
  const shiftId = z.string().uuid().parse(req.params?.shiftId);
  const [record] = await tenantDb()
    .select()
    .from(shifts)
    .where(and(eq(shifts.tenantId, req.tenant!.id), eq(shifts.id, shiftId)))
    .limit(1);
  return record ? { ...record, targetType: 'Shift' } : null;
}

export const requireOrgDeptList = requireResourcePolicy({
  resource: 'org',
  action: 'read',
});

export const requireOrgDeptCreate = requireResourcePolicy({
  resource: 'org',
  action: 'create',
  getTargetResource: (req: Request) => ({
    ...(req.valid?.body ?? req.body),
    targetType: 'Department',
    tenantId: req.tenant!.id,
  }),
});

export const requireOrgDeptUpdate = requireResourcePolicy({
  resource: 'org',
  action: 'update',
  getTargetResource: departmentTarget,
});

export const requireOrgDeptDelete = requireResourcePolicy({
  resource: 'org',
  action: 'delete',
  getTargetResource: departmentTarget,
});

export const requireOrgShiftList = requireResourcePolicy({
  resource: 'org',
  action: 'read',
});

export const requireOrgShiftCreate = requireResourcePolicy({
  resource: 'org',
  action: 'create',
  getTargetResource: (req: Request) => ({
    ...(req.valid?.body ?? req.body),
    targetType: 'Shift',
    tenantId: req.tenant!.id,
  }),
});

export const requireOrgShiftUpdate = requireResourcePolicy({
  resource: 'org',
  action: 'update',
  getTargetResource: shiftTarget,
});

export const requireOrgShiftDelete = requireResourcePolicy({
  resource: 'org',
  action: 'delete',
  getTargetResource: shiftTarget,
});

export const requireOrgReadTarget = requireResourcePolicy({
  resource: 'org',
  action: 'read',
  getTargetResource: (req: Request) => ({
    tenantId: req.tenant!.id,
    memberId: req.params?.memberId,
    targetType: 'Workspace',
  }),
});

export const requireOrgUpdateTarget = requireResourcePolicy({
  resource: 'org',
  action: 'update',
  getTargetResource: (req: Request) => ({
    tenantId: req.tenant!.id,
    memberId: req.params?.memberId,
    targetType: 'Workspace',
  }),
});
