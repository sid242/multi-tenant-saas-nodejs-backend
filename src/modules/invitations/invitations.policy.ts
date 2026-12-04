import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { tenantInvitations } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { requireResourcePolicy, resourceActionFlag } from '@/modules/pbac/pbac.resource-scope';

import { createInvitationDto } from './invitations.dto';

function parseInvitationId(req: Request): string {
  const raw =
    (Array.isArray(req.params?.invId) ? req.params.invId[0] : req.params?.invId) ??
    (Array.isArray(req.params?.invitationId)
      ? req.params.invitationId[0]
      : req.params?.invitationId) ??
    (Array.isArray(req.params?.id) ? req.params.id[0] : req.params?.id);
  return z.string().uuid().parse(raw);
}

/**
 * Handles invitation action columns.
 * @param tenantId - Input parameter.
 */
export async function invitationActionColumns(tenantId: string) {
  const columns = getTableColumns(tenantInvitations);
  return {
    canRevoke: await resourceActionFlag(
      tenantId,
      'invitations',
      'delete',
      columns,
      'members:invite',
    ),
    canResend: await resourceActionFlag(
      tenantId,
      'invitations',
      'update',
      columns,
      'members:invite',
    ),
  };
}

async function invitationTarget(req: Request) {
  const invitationId = parseInvitationId(req);
  const [record] = await tenantDb()
    .select()
    .from(tenantInvitations)
    .where(
      and(eq(tenantInvitations.tenantId, req.tenant!.id), eq(tenantInvitations.id, invitationId)),
    )
    .limit(1);
  return record ?? null;
}

export const requireInvitationRead = requireResourcePolicy({
  resource: 'invitations',
  action: 'read',
});

export const requireInvitationCreate = requireResourcePolicy({
  resource: 'invitations',
  action: 'create',
  getTargetResource: async (req) => {
    const data = createInvitationDto.parse(req.valid?.body ?? req.body);
    const defaults = await memberOrgDefaults(req.tenant!.id, req.user?.id, tenantDb());
    const scope = {
      departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
      shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
    };
    await validateOrgScope(req.tenant!.id, scope, tenantDb());
    return {
      ...data,
      ...scope,
      tenantId: req.tenant!.id,
      invitedByMemberId: req.membership?.id,
      createdByMemberId: req.membership?.id,
      status: 'PENDING',
    };
  },
});

export const requireInvitationRevoke = requireResourcePolicy({
  resource: 'invitations',
  action: 'delete',
  getTargetResource: invitationTarget,
});

export const requireInvitationResend = requireResourcePolicy({
  resource: 'invitations',
  action: 'update',
  getTargetResource: invitationTarget,
});
