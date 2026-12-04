import { and, desc, eq, getTableColumns } from 'drizzle-orm';

import { db } from '@/config/db';
import * as schema from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { mergeDefined } from '@/lib/merge-defined';
import { enforceProposedResource, resourcePolicyWhere } from '@/modules/pbac/pbac.resource-scope';

import { ticketActionColumns } from './support.policy';

/** Handles generate ticket ref. */
export function generateTicketRef(): string {
  const time = Date.now().toString(36).toUpperCase();
  const rand = Math.floor(100 + Math.random() * 900);
  return `TICK-${time}-${rand}`;
}

/**
 * Creates ticket.
 * @param data - Input parameter.
 */
export async function createTicket(data: {
  tenantId: string;
  userId: string;
  ticketRef: string;
  subject: string;
  description: string;
  priority: string;
  category: string;
  departmentId?: string | null;
  shiftId?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const exec = tenantDb();
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.userId, exec);
  const defaults = await memberOrgDefaults(data.tenantId, data.userId, exec);
  const scope = {
    departmentId: data.departmentId === undefined ? defaults.departmentId : data.departmentId,
    shiftId: data.shiftId === undefined ? defaults.shiftId : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, exec);
  await enforceProposedResource('support-tickets', {
    ...data,
    ...scope,
    createdByMemberId,
    status: 'OPEN',
  });

  const [ticket] = await exec
    .insert(schema.supportTickets)
    .values({
      tenantId: data.tenantId,
      userId: data.userId,
      createdByMemberId,
      updatedByMemberId: createdByMemberId,
      departmentId: scope.departmentId,
      shiftId: scope.shiftId,
      ticketRef: data.ticketRef,
      subject: data.subject,
      description: data.description,
      priority: data.priority,
      category: data.category,
      metadata: data.metadata ?? {},
      status: 'OPEN',
    })
    .returning();

  return ticket;
}

/**
 * Retrieves ticket by id.
 * @param tenantId - Input parameter.
 * @param ticketId - Input parameter.
 */
export async function getTicketById(tenantId: string, ticketId: string) {
  const [ticket] = await tenantDb()
    .select({
      ...getTableColumns(schema.supportTickets),
      ...(await ticketActionColumns(tenantId)),
    })
    .from(schema.supportTickets)
    .where(
      and(
        eq(schema.supportTickets.tenantId, tenantId),
        eq(schema.supportTickets.id, ticketId),
        await resourcePolicyWhere(
          tenantId,
          'support-tickets',
          getTableColumns(schema.supportTickets),
        ),
      ),
    )
    .limit(1);

  return ticket;
}

/**
 * Lists tenant tickets.
 * @param tenantId - Input parameter.
 * @param status - Input parameter.
 */
export async function listTenantTickets(tenantId: string, status?: string) {
  const conditions = [eq(schema.supportTickets.tenantId, tenantId)];
  const scope = await resourcePolicyWhere(
    tenantId,
    'support-tickets',
    getTableColumns(schema.supportTickets),
  );
  if (scope) conditions.push(scope);
  if (status) conditions.push(eq(schema.supportTickets.status, status));

  return tenantDb()
    .select({
      ...getTableColumns(schema.supportTickets),
      ...(await ticketActionColumns(tenantId)),
    })
    .from(schema.supportTickets)
    .where(and(...conditions))
    .orderBy(desc(schema.supportTickets.createdAt))
    .limit(100);
}

/**
 * Lists all platform tickets.
 * @param status - Input parameter.
 */
export async function listAllPlatformTickets(status?: string) {
  const conditions = [];
  if (status) conditions.push(eq(schema.supportTickets.status, status));

  return db
    .select()
    .from(schema.supportTickets)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(schema.supportTickets.createdAt))
    .limit(100);
}

/**
 * Updates ticket.
 * @param tenantId - Input parameter.
 * @param ticketId - Input parameter.
 * @param data - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function updateTicket(
  tenantId: string,
  ticketId: string,
  data: {
    status?: string;
    priority?: string;
    assigneeStaffId?: string | null;
    departmentId?: string | null;
    shiftId?: string | null;
  },
  actorUserId?: string,
) {
  const exec = tenantDb();
  const [existing] = await exec
    .select()
    .from(schema.supportTickets)
    .where(
      and(
        eq(schema.supportTickets.tenantId, tenantId),
        eq(schema.supportTickets.id, ticketId),
        await resourcePolicyWhere(
          tenantId,
          'support-tickets',
          getTableColumns(schema.supportTickets),
        ),
      ),
    )
    .limit(1);
  if (!existing) return undefined;

  await validateOrgScope(
    tenantId,
    { departmentId: data.departmentId, shiftId: data.shiftId },
    exec,
  );
  await enforceProposedResource('support-tickets', {
    ...mergeDefined(existing, data),
    tenantId,
    id: ticketId,
    createdByMemberId: existing.createdByMemberId,
  });

  const updatedByMemberId =
    actorUserId === undefined ? undefined : await resolveActorMemberId(tenantId, actorUserId, exec);

  const [updated] = await exec
    .update(schema.supportTickets)
    .set({
      ...data,
      ...(updatedByMemberId !== undefined ? { updatedByMemberId } : {}),
      resolvedAt: data.status === 'RESOLVED' ? new Date() : undefined,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(schema.supportTickets.tenantId, tenantId),
        eq(schema.supportTickets.id, ticketId),
        await resourcePolicyWhere(
          tenantId,
          'support-tickets',
          getTableColumns(schema.supportTickets),
        ),
      ),
    )
    .returning();

  return updated;
}

/**
 * Creates ticket message.
 * @param data - Input parameter.
 */
export async function createTicketMessage(data: {
  ticketId: string;
  tenantId: string;
  senderType: 'USER' | 'STAFF' | 'SYSTEM';
  senderId: string;
  senderName?: string;
  message: string;
  attachments?: Record<string, unknown>[];
  isInternal?: boolean;
}) {
  const [msg] = await tenantDb()
    .insert(schema.supportTicketMessages)
    .values({
      ticketId: data.ticketId,
      tenantId: data.tenantId,
      senderType: data.senderType,
      senderId: data.senderId,
      senderName: data.senderName ?? null,
      message: data.message,
      attachments: data.attachments ?? [],
      isInternal: data.isInternal ?? false,
    })
    .returning();

  return msg;
}

/**
 * Lists ticket messages.
 * @param tenantId - Input parameter.
 * @param ticketId - Input parameter.
 */
export async function listTicketMessages(tenantId: string, ticketId: string) {
  return tenantDb()
    .select()
    .from(schema.supportTicketMessages)
    .where(
      and(
        eq(schema.supportTicketMessages.tenantId, tenantId),
        eq(schema.supportTicketMessages.ticketId, ticketId),
      ),
    )
    .orderBy(schema.supportTicketMessages.createdAt);
}

/**
 * Creates feedback item.
 * @param data - Input parameter.
 */
export async function createFeedbackItem(data: {
  tenantId?: string | null;
  userId?: string | null;
  rating: number;
  category: string;
  comment: string;
  metadata?: Record<string, unknown>;
}) {
  const [item] = await db
    .insert(schema.feedbackItems)
    .values({
      tenantId: data.tenantId ?? null,
      userId: data.userId ?? null,
      rating: data.rating,
      category: data.category,
      comment: data.comment,
      metadata: data.metadata ?? {},
    })
    .returning();

  return item;
}

/**
 * Lists feedback items.
 * @param limit - Input parameter.
 */
export async function listFeedbackItems(limit = 50) {
  return db
    .select()
    .from(schema.feedbackItems)
    .orderBy(desc(schema.feedbackItems.createdAt))
    .limit(limit);
}
