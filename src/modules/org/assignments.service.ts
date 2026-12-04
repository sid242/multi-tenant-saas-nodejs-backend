import { and, eq, isNull } from 'drizzle-orm';

import type { Database, DatabaseTransaction } from '@/config/db';
import { entityAssignments, tenantMembers } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';

type DbExec = Database | DatabaseTransaction;

/**
 * Assigns entity.
 * @param tenantId - Input parameter.
 * @param entityType - Input parameter.
 * @param entityId - Input parameter.
 * @param assigneeMemberId - Input parameter.
 * @param assignedByMemberId - Input parameter.
 * @param db - Input parameter.
 */
export async function assignEntity(
  tenantId: string,
  entityType: string,
  entityId: string,
  assigneeMemberId: string,
  assignedByMemberId?: string | null,
  db?: DbExec,
) {
  const exec = db ?? tenantDb();

  const [assignee] = await exec
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.id, assigneeMemberId),
        isNull(tenantMembers.deletedAt),
      ),
    )
    .limit(1);

  if (!assignee) {
    throw AppError.badRequest('Assignee member not found in this tenant');
  }

  const [inserted] = await exec
    .insert(entityAssignments)
    .values({
      tenantId,
      entityType,
      entityId,
      assigneeMemberId,
      assignedByMemberId: assignedByMemberId ?? null,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted) return inserted;

  const [existing] = await exec
    .select()
    .from(entityAssignments)
    .where(
      and(
        eq(entityAssignments.tenantId, tenantId),
        eq(entityAssignments.entityType, entityType),
        eq(entityAssignments.entityId, entityId),
        eq(entityAssignments.assigneeMemberId, assigneeMemberId),
        isNull(entityAssignments.unassignedAt),
      ),
    )
    .limit(1);

  return existing ?? null;
}

/**
 * Handles unassign entity.
 * @param tenantId - Input parameter.
 * @param entityType - Input parameter.
 * @param entityId - Input parameter.
 * @param assigneeMemberId - Input parameter.
 * @param db - Input parameter.
 */
export async function unassignEntity(
  tenantId: string,
  entityType: string,
  entityId: string,
  assigneeMemberId: string,
  db?: DbExec,
): Promise<boolean> {
  const exec = db ?? tenantDb();
  const [updated] = await exec
    .update(entityAssignments)
    .set({ unassignedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(entityAssignments.tenantId, tenantId),
        eq(entityAssignments.entityType, entityType),
        eq(entityAssignments.entityId, entityId),
        eq(entityAssignments.assigneeMemberId, assigneeMemberId),
        isNull(entityAssignments.unassignedAt),
      ),
    )
    .returning({ id: entityAssignments.id });

  return !!updated;
}

/**
 * Lists entity assignees.
 * @param tenantId - Input parameter.
 * @param entityType - Input parameter.
 * @param entityId - Input parameter.
 * @param db - Input parameter.
 */
export async function listEntityAssignees(
  tenantId: string,
  entityType: string,
  entityId: string,
  db?: DbExec,
) {
  const exec = db ?? tenantDb();
  return exec
    .select()
    .from(entityAssignments)
    .where(
      and(
        eq(entityAssignments.tenantId, tenantId),
        eq(entityAssignments.entityType, entityType),
        eq(entityAssignments.entityId, entityId),
        isNull(entityAssignments.unassignedAt),
      ),
    );
}

/**
 * Lists member assigned entity ids.
 * @param tenantId - Input parameter.
 * @param memberId - Input parameter.
 * @param entityType - Input parameter.
 * @param db - Input parameter.
 */
export async function listMemberAssignedEntityIds(
  tenantId: string,
  memberId: string,
  entityType?: string,
  db?: DbExec,
): Promise<string[]> {
  const exec = db ?? tenantDb();
  const conditions = [
    eq(entityAssignments.tenantId, tenantId),
    eq(entityAssignments.assigneeMemberId, memberId),
    isNull(entityAssignments.unassignedAt),
  ];
  if (entityType) {
    conditions.push(eq(entityAssignments.entityType, entityType));
  }
  const rows = await exec
    .select({ entityId: entityAssignments.entityId })
    .from(entityAssignments)
    .where(and(...conditions));

  return rows.map((r) => r.entityId);
}

/**
 * Handles reassign all entities.
 * @param tenantId - Input parameter.
 * @param fromMemberId - Input parameter.
 * @param toMemberId - Input parameter.
 * @param assignedByMemberId - Input parameter.
 * @param tx - Input parameter.
 */
export async function reassignAllEntities(
  tenantId: string,
  fromMemberId: string,
  toMemberId: string,
  assignedByMemberId?: string | null,
  tx?: DbExec,
): Promise<number> {
  const run = async (exec: DbExec): Promise<number> => {
    const active = await exec
      .update(entityAssignments)
      .set({ unassignedAt: new Date(), updatedAt: new Date() })
      .where(
        and(
          eq(entityAssignments.tenantId, tenantId),
          eq(entityAssignments.assigneeMemberId, fromMemberId),
          isNull(entityAssignments.unassignedAt),
        ),
      )
      .returning({
        entityType: entityAssignments.entityType,
        entityId: entityAssignments.entityId,
      });

    if (active.length === 0) return 0;

    await exec
      .insert(entityAssignments)
      .values(
        active.map((a) => ({
          tenantId,
          entityType: a.entityType,
          entityId: a.entityId,
          assigneeMemberId: toMemberId,
          assignedByMemberId: assignedByMemberId ?? null,
        })),
      )
      .onConflictDoNothing();

    return active.length;
  };

  if (tx) return run(tx);
  return withTenantTransaction(tenantId, async (t) => run(t));
}
