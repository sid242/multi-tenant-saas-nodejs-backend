import { and, eq, inArray, isNull } from 'drizzle-orm';

import {
  platformStaff,
  platformTaskAssignees,
  platformTasks,
  tenantMembers,
  tenants,
  tenantTaskAssignees,
  tenantTasks,
} from '@/db/schema';
import { primaryDbHandle } from '@/db/tenancy/context';
import { getTenantDb } from '@/db/tenancy/tenant-db';
import { AppError } from '@/lib/errors';
import { notify, notifyStaffPush } from '@/modules/notifications/notifications.service';
import { emitToStaff, emitToWorkspaceUser } from '@/sockets/emitter';

export interface TaskOutboxEventInput {
  id: string;
  tenantId: string | null;
  eventType: string;
  payload: unknown;
}

const TASK_EVENT_MESSAGES: Record<string, (title: string) => string> = {
  'task.assigned': (title) => `You were assigned to "${title}"`,
  'task.unassigned': (title) => `You were unassigned from "${title}"`,
  'task.status_changed': (title) => `Task "${title}" status was updated`,
  'task.schedule_changed': (title) => `Task "${title}" schedule was updated`,
  'task.commented': (title) => `New comment on "${title}"`,
  'task.completed': (title) => `Task "${title}" was completed`,
  'task.reopened': (title) => `Task "${title}" was reopened`,
};

/**
 * Handles task.* transactional outbox events.
 * Never trusts the outbox payload as authorization: reloads task & active recipients,
 * excludes the actor, deduplicates via `${eventId}:${recipientId}`, calls `notify()`,
 * and emits per-user realtime updates (never tenant-wide rooms).
 */
export async function handleTaskOutboxEvent(event: TaskOutboxEventInput): Promise<void> {
  const payload =
    event.payload && typeof event.payload === 'object'
      ? (event.payload as Record<string, unknown>)
      : {};
  const scope = payload.scope === 'PLATFORM' ? 'PLATFORM' : 'TENANT';
  const taskId = typeof payload.taskId === 'string' ? payload.taskId : null;
  if (!taskId) return;

  if (scope === 'PLATFORM') {
    if (event.tenantId) throw AppError.badRequest('Task event scope does not match its tenant');
    await handlePlatformTaskOutbox(event.id, event.eventType, taskId, payload);
    return;
  }

  const tenantId = event.tenantId;
  if (!tenantId || payload.tenantId !== tenantId) {
    throw AppError.badRequest('Task event scope does not match its tenant');
  }
  await handleTenantTaskOutbox(event.id, event.eventType, tenantId, taskId, payload);
}

async function handleTenantTaskOutbox(
  eventId: string,
  eventType: string,
  tenantId: string,
  taskId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const db = await getTenantDb(tenantId);
  const [task] = await db
    .select()
    .from(tenantTasks)
    .where(
      and(
        eq(tenantTasks.tenantId, tenantId),
        eq(tenantTasks.id, taskId),
        isNull(tenantTasks.deletedAt),
      ),
    )
    .limit(1);
  if (!task) return;

  const actorMemberId = typeof payload.actorMemberId === 'string' ? payload.actorMemberId : null;
  const actorUserId = typeof payload.actorUserId === 'string' ? payload.actorUserId : null;
  const explicitMembers = Array.isArray(payload.recipientMemberIds)
    ? payload.recipientMemberIds.filter((v): v is string => typeof v === 'string')
    : [];

  const candidateMemberIds = new Set<string>(explicitMembers);
  if (candidateMemberIds.size === 0) {
    candidateMemberIds.add(task.createdByMemberId);
    const assignees = await db
      .select({ memberId: tenantTaskAssignees.memberId })
      .from(tenantTaskAssignees)
      .where(
        and(
          eq(tenantTaskAssignees.tenantId, tenantId),
          eq(tenantTaskAssignees.taskId, taskId),
          isNull(tenantTaskAssignees.removedAt),
        ),
      );
    for (const a of assignees) candidateMemberIds.add(a.memberId);
  }

  if (actorMemberId) candidateMemberIds.delete(actorMemberId);
  if (candidateMemberIds.size === 0) return;

  // Validate active memberships (re-check authorization at delivery time)
  const activeMembers = await db
    .select({ id: tenantMembers.id, userId: tenantMembers.userId })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        inArray(tenantMembers.id, Array.from(candidateMemberIds)),
        eq(tenantMembers.status, 'ACTIVE'),
      ),
    );

  const [tenantRow] = await primaryDbHandle()
    .select({ slug: tenants.slug })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  const link = tenantRow?.slug
    ? `/w/${encodeURIComponent(tenantRow.slug)}/tasks?taskId=${encodeURIComponent(taskId)}`
    : `/tasks?taskId=${encodeURIComponent(taskId)}`;
  const catalogType = eventType === 'task.commented' ? 'task.comment_added' : eventType;
  const body = (TASK_EVENT_MESSAGES[eventType] ?? (() => `Task "${task.title}" updated`))(
    task.title,
  );

  for (const member of activeMembers) {
    if (actorUserId && member.userId === actorUserId) continue;

    await notify({
      tenantId,
      recipients: [{ userId: member.userId, memberId: member.id }],
      type: catalogType,
      title: body,
      body,
      link,
      actorUserId: actorUserId ?? undefined,
      dedupeKey: `${eventId}:${member.id}`,
      throwOnError: true,
      data: { taskId, eventType },
    });

    emitToWorkspaceUser(tenantId, member.userId, eventType, { taskId });
  }
}

async function handlePlatformTaskOutbox(
  eventId: string,
  eventType: string,
  taskId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const db = primaryDbHandle();
  const [task] = await db
    .select()
    .from(platformTasks)
    .where(and(eq(platformTasks.id, taskId), isNull(platformTasks.deletedAt)))
    .limit(1);
  if (!task) return;

  const actorStaffId = typeof payload.actorStaffId === 'string' ? payload.actorStaffId : null;
  const explicitStaff = Array.isArray(payload.recipientStaffIds)
    ? payload.recipientStaffIds.filter((v): v is string => typeof v === 'string')
    : [];

  const candidateStaffIds = new Set<string>(explicitStaff);
  if (candidateStaffIds.size === 0) {
    candidateStaffIds.add(task.createdByStaffId);
    const assignees = await db
      .select({ staffId: platformTaskAssignees.staffId })
      .from(platformTaskAssignees)
      .where(
        and(eq(platformTaskAssignees.taskId, taskId), isNull(platformTaskAssignees.removedAt)),
      );
    for (const a of assignees) candidateStaffIds.add(a.staffId);
  }

  if (actorStaffId) candidateStaffIds.delete(actorStaffId);
  if (candidateStaffIds.size === 0) return;

  const activeStaff = await db
    .select({ id: platformStaff.id })
    .from(platformStaff)
    .where(
      and(
        inArray(platformStaff.id, Array.from(candidateStaffIds)),
        eq(platformStaff.status, 'ACTIVE'),
      ),
    );

  if (activeStaff.length === 0) return;

  const catalogType = eventType === 'task.commented' ? 'task.comment_added' : eventType;
  const body = (TASK_EVENT_MESSAGES[eventType] ?? (() => `Task "${task.title}" updated`))(
    task.title,
  );
  const link = `/platform/tasks?taskId=${encodeURIComponent(taskId)}`;

  await notifyStaffPush({
    staffIds: activeStaff.map((s) => s.id),
    type: catalogType,
    title: body,
    body,
    link,
    referenceId: eventId,
  }).catch(() => undefined);

  for (const staff of activeStaff) {
    emitToStaff(staff.id, eventType, { taskId, title: task.title });
  }
}
