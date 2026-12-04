import { and, eq, getTableColumns } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';

import { supportTickets } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { ONBOARDING_PERMISSIONS } from '@/modules/onboarding/onboarding.permissions';
import { requireResourcePolicy, resourceActionFlag } from '@/modules/pbac/pbac.resource-scope';

import { createTicketDto } from './support.dto';

/**
 * Handles ticket action columns.
 * @param tenantId - Input parameter.
 */
export async function ticketActionColumns(tenantId: string) {
  const columns = getTableColumns(supportTickets);
  return {
    canReply: await resourceActionFlag(
      tenantId,
      'support-tickets',
      'reply',
      columns,
      ONBOARDING_PERMISSIONS.SUPPORT_REPLY,
    ),
    canUpdate: await resourceActionFlag(
      tenantId,
      'support-tickets',
      'update',
      columns,
      ONBOARDING_PERMISSIONS.SUPPORT_CREATE,
    ),
  };
}

async function ticketTarget(req: Request) {
  const ticketId = z.string().uuid().parse(req.params.ticketId);
  const [record] = await tenantDb()
    .select()
    .from(supportTickets)
    .where(and(eq(supportTickets.tenantId, req.tenant!.id), eq(supportTickets.id, ticketId)))
    .limit(1);
  return record ?? null;
}

export const requireSupportTicketRead = requireResourcePolicy({
  resource: 'support-tickets',
  action: 'read',
});
export const requireSupportTicketCreate = requireResourcePolicy({
  resource: 'support-tickets',
  action: 'create',
  getTargetResource: async (req) => {
    const data = createTicketDto.parse(req.valid?.body ?? req.body);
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
      createdByMemberId: req.membership?.id,
      status: 'OPEN',
    };
  },
});
export const requireSupportTicketGet = requireResourcePolicy({
  resource: 'support-tickets',
  action: 'read',
  getTargetResource: ticketTarget,
});
export const requireSupportTicketReply = requireResourcePolicy({
  resource: 'support-tickets',
  action: 'reply',
  getTargetResource: ticketTarget,
});
export const requireSupportTicketUpdate = requireResourcePolicy({
  resource: 'support-tickets',
  action: 'update',
  getTargetResource: ticketTarget,
});
