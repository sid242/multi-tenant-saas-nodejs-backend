import { and, asc, eq, gt, inArray, isNull, notInArray, sql } from 'drizzle-orm';

import type { Database, DatabaseTransaction } from '@/config/db';
import { logger } from '@/config/logger';
import { cacheRedis } from '@/config/redis';
import { memberHierarchy, tenantMembers, users } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { maintenanceQueue, QUEUES } from '@/queues/index';

type DbExec = Database | DatabaseTransaction;

const ACTOR_CONTEXT_VERSION_TTL_SECONDS = 30 * 24 * 3600;

/**
 * Handles actor context version key.
 * @param tenantId - Input parameter.
 */
export function actorContextVersionKey(tenantId: string): string {
  return `pbac:actor_ver:${tenantId}`;
}

/**
 * Handles bump tenant actor context version.
 * @param tenantId - Input parameter.
 */
export async function bumpTenantActorContextVersion(tenantId: string): Promise<void> {
  try {
    const key = actorContextVersionKey(tenantId);
    await cacheRedis.incr(key);
    await cacheRedis.expire(key, ACTOR_CONTEXT_VERSION_TTL_SECONDS);
  } catch (err) {
    logger.warn({ err, tenantId }, 'Failed to bump PBAC actor context version');
  }
}

/**
 * Sets manager.
 * @param tenantId - Input parameter.
 * @param memberId - Input parameter.
 * @param newManagerId - Input parameter.
 * @param db - Input parameter.
 */
export async function setManager(
  tenantId: string,
  memberId: string,
  newManagerId: string | null,
  db?: DbExec,
): Promise<void> {
  if (newManagerId === memberId) {
    throw AppError.badRequest('A member cannot be assigned as their own manager');
  }

  const run = async (tx: DbExec) => {
    const [member] = await tx
      .select({ id: tenantMembers.id })
      .from(tenantMembers)
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.id, memberId),
          isNull(tenantMembers.deletedAt),
        ),
      )
      .limit(1);

    if (!member) {
      throw AppError.notFound('Member not found in this tenant');
    }

    if (newManagerId !== null) {
      const [manager] = await tx
        .select({ id: tenantMembers.id })
        .from(tenantMembers)
        .where(
          and(
            eq(tenantMembers.tenantId, tenantId),
            eq(tenantMembers.id, newManagerId),
            isNull(tenantMembers.deletedAt),
          ),
        )
        .limit(1);

      if (!manager) {
        throw AppError.badRequest('Manager member not found in this tenant');
      }

      // Cycle detection: reject if newManagerId is already a descendant of memberId
      const [cycle] = await tx
        .select({ descendantId: memberHierarchy.descendantId })
        .from(memberHierarchy)
        .where(
          and(
            eq(memberHierarchy.tenantId, tenantId),
            eq(memberHierarchy.ancestorId, memberId),
            eq(memberHierarchy.descendantId, newManagerId),
          ),
        )
        .limit(1);

      if (cycle) {
        throw AppError.badRequest('Cannot assign a subordinate as manager (hierarchy cycle)');
      }
    }

    // Ensure self-closure rows exist for member (and manager) before splicing
    const selfRows = [{ tenantId, ancestorId: memberId, descendantId: memberId, depth: 0 }];
    if (newManagerId) {
      selfRows.push({
        tenantId,
        ancestorId: newManagerId,
        descendantId: newManagerId,
        depth: 0,
      });
    }
    await tx
      .insert(memberHierarchy)
      .values(selfRows)
      .onConflictDoNothing({
        target: [memberHierarchy.ancestorId, memberHierarchy.descendantId],
      });

    // Collect all descendants in memberId's subtree (includes memberId at depth 0)
    const subtreeRows = await tx
      .select({ descendantId: memberHierarchy.descendantId })
      .from(memberHierarchy)
      .where(and(eq(memberHierarchy.tenantId, tenantId), eq(memberHierarchy.ancestorId, memberId)));

    const subtreeIds = subtreeRows.map((r) => r.descendantId);
    if (subtreeIds.length > 0) {
      // Remove all links from outside the subtree into the subtree
      await tx
        .delete(memberHierarchy)
        .where(
          and(
            eq(memberHierarchy.tenantId, tenantId),
            inArray(memberHierarchy.descendantId, subtreeIds),
            notInArray(memberHierarchy.ancestorId, subtreeIds),
          ),
        );
    }

    // Update source-of-truth FK on TenantMember
    await tx
      .update(tenantMembers)
      .set({ managerMemberId: newManagerId, updatedAt: new Date() })
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId)));

    if (newManagerId !== null) {
      // Splice Cartesian product: (ancestors of newManagerId) x (descendants of memberId)
      await tx.execute(sql`
        INSERT INTO "MemberHierarchy" ("tenantId", "ancestorId", "descendantId", "depth")
        SELECT ${tenantId}::uuid, p."ancestorId", s."descendantId", p."depth" + 1 + s."depth"
        FROM "MemberHierarchy" p
        CROSS JOIN "MemberHierarchy" s
        WHERE p."tenantId" = ${tenantId}::uuid
          AND p."descendantId" = ${newManagerId}::uuid
          AND s."tenantId" = ${tenantId}::uuid
          AND s."ancestorId" = ${memberId}::uuid
        ON CONFLICT ("ancestorId", "descendantId") DO UPDATE
        SET "depth" = EXCLUDED."depth",
            "updatedAt" = now()
      `);
    }
  };

  if (db) {
    await run(db);
  } else {
    await withTenantTransaction(tenantId, async (tx) => {
      await run(tx);
    });
  }

  await bumpTenantActorContextVersion(tenantId);
}

/**
 * Re-parents direct reports of an offboarded member to the offboarded member's manager
 * and rebuilds the tenant's closure table inside the provided transaction.
 */
export async function reparentDirectReportsOnOffboard(
  tenantId: string,
  offboardedMemberId: string,
  tx: DbExec,
): Promise<number> {
  const [member] = await tx
    .select({ managerMemberId: tenantMembers.managerMemberId })
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, offboardedMemberId)))
    .limit(1);

  const nextManagerId =
    member?.managerMemberId && member.managerMemberId !== offboardedMemberId
      ? member.managerMemberId
      : null;

  const reparented = await tx
    .update(tenantMembers)
    .set({ managerMemberId: nextManagerId, updatedAt: new Date() })
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.managerMemberId, offboardedMemberId),
        isNull(tenantMembers.deletedAt),
      ),
    )
    .returning({ id: tenantMembers.id });

  // Also clear the offboarded member's own manager link so they drop out of the active chain
  await tx
    .update(tenantMembers)
    .set({ managerMemberId: null, updatedAt: new Date() })
    .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, offboardedMemberId)));

  await rebuildTenantHierarchy(tenantId, tx);
  return reparented.length;
}

/**
 * Handles rebuild tenant hierarchy.
 * @param tenantId - Input parameter.
 * @param db - Input parameter.
 */
export async function rebuildTenantHierarchy(tenantId: string, db?: DbExec): Promise<number> {
  const run = async (tx: DbExec): Promise<number> => {
    await tx.delete(memberHierarchy).where(eq(memberHierarchy.tenantId, tenantId));

    // Self rows for all non-deleted members
    await tx.execute(sql`
      INSERT INTO "MemberHierarchy" ("tenantId", "ancestorId", "descendantId", "depth")
      SELECT ${tenantId}::uuid, tm."id", tm."id", 0
      FROM "TenantMember" tm
      WHERE tm."tenantId" = ${tenantId}::uuid
        AND tm."deletedAt" IS NULL
      ON CONFLICT ("ancestorId", "descendantId") DO NOTHING
    `);

    // Transitive closure from managerMemberId with cycle guard
    await tx.execute(sql`
      WITH RECURSIVE chain AS (
        SELECT
          tm."tenantId",
          tm."managerMemberId" AS "ancestorId",
          tm."id" AS "descendantId",
          1 AS "depth",
          ARRAY[tm."id", tm."managerMemberId"]::uuid[] AS "visited"
        FROM "TenantMember" tm
        JOIN "TenantMember" mgr
          ON mgr."tenantId" = tm."tenantId"
         AND mgr."id" = tm."managerMemberId"
         AND mgr."deletedAt" IS NULL
        WHERE tm."tenantId" = ${tenantId}::uuid
          AND tm."deletedAt" IS NULL
          AND tm."managerMemberId" IS NOT NULL
          AND tm."managerMemberId" <> tm."id"
        UNION ALL
        SELECT
          c."tenantId",
          mgr."managerMemberId" AS "ancestorId",
          c."descendantId",
          c."depth" + 1,
          c."visited" || mgr."managerMemberId"
        FROM chain c
        JOIN "TenantMember" mgr
          ON mgr."tenantId" = c."tenantId"
         AND mgr."id" = c."ancestorId"
         AND mgr."deletedAt" IS NULL
        WHERE mgr."managerMemberId" IS NOT NULL
          AND NOT (mgr."managerMemberId" = ANY(c."visited"))
          AND c."depth" < 50
      )
      INSERT INTO "MemberHierarchy" ("tenantId", "ancestorId", "descendantId", "depth")
      SELECT "tenantId", "ancestorId", "descendantId", "depth"
      FROM chain
      ON CONFLICT ("ancestorId", "descendantId") DO UPDATE
      SET "depth" = LEAST("MemberHierarchy"."depth", EXCLUDED."depth"),
          "updatedAt" = now()
    `);

    const countRows = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(memberHierarchy)
      .where(eq(memberHierarchy.tenantId, tenantId));

    return countRows[0]?.count ?? 0;
  };

  const total = db ? await run(db) : await withTenantTransaction(tenantId, async (tx) => run(tx));

  await bumpTenantActorContextVersion(tenantId);
  return total;
}

/**
 * Enqueues hierarchy rebuild.
 * @param tenantId - Input parameter.
 */
export async function enqueueHierarchyRebuild(tenantId: string): Promise<{ jobId: string | null }> {
  const job = await maintenanceQueue.add(
    'rebuild-member-hierarchy',
    { tenantId },
    { jobId: `rebuild-member-hierarchy:${tenantId}:${Date.now()}` },
  );
  return { jobId: job.id ?? null };
}

/**
 * Retrieves subtree member ids.
 * @param tenantId - Input parameter.
 * @param managerMemberId - Input parameter.
 * @param options - Input parameter.
 */
export async function getSubtreeMemberIds(
  tenantId: string,
  managerMemberId: string,
  options?: { includeSelf?: boolean; maxDepth?: number },
): Promise<string[]> {
  const conditions = [
    eq(memberHierarchy.tenantId, tenantId),
    eq(memberHierarchy.ancestorId, managerMemberId),
  ];
  if (!options?.includeSelf) {
    conditions.push(gt(memberHierarchy.depth, 0));
  }
  if (options?.maxDepth !== undefined) {
    conditions.push(sql`${memberHierarchy.depth} <= ${options.maxDepth}`);
  }

  const rows = await tenantDb()
    .select({ descendantId: memberHierarchy.descendantId })
    .from(memberHierarchy)
    .where(and(...conditions));

  return rows.map((r) => r.descendantId);
}

/**
 * Retrieves reporting chain.
 * @param tenantId - Input parameter.
 * @param memberId - Input parameter.
 */
export async function getReportingChain(tenantId: string, memberId: string) {
  const rows = await tenantDb()
    .select({
      memberId: memberHierarchy.ancestorId,
      depth: memberHierarchy.depth,
      displayName: tenantMembers.displayName,
      jobTitle: tenantMembers.jobTitle,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(memberHierarchy)
    .innerJoin(
      tenantMembers,
      and(
        eq(tenantMembers.tenantId, memberHierarchy.tenantId),
        eq(tenantMembers.id, memberHierarchy.ancestorId),
      ),
    )
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(and(eq(memberHierarchy.tenantId, tenantId), eq(memberHierarchy.descendantId, memberId)))
    .orderBy(asc(memberHierarchy.depth));

  return rows;
}

/**
 * Retrieves hierarchy nodes.
 * @param tenantId - Input parameter.
 */
export async function getHierarchyNodes(tenantId: string) {
  return tenantDb()
    .select({
      id: tenantMembers.id,
      userId: tenantMembers.userId,
      managerMemberId: tenantMembers.managerMemberId,
      primaryDepartmentId: tenantMembers.primaryDepartmentId,
      shiftId: tenantMembers.shiftId,
      jobTitle: tenantMembers.jobTitle,
      displayName: tenantMembers.displayName,
      status: tenantMembers.status,
      email: users.email,
      firstName: users.firstName,
      lastName: users.lastName,
    })
    .from(tenantMembers)
    .innerJoin(users, eq(users.id, tenantMembers.userId))
    .where(and(eq(tenantMembers.tenantId, tenantId), isNull(tenantMembers.deletedAt)))
    .orderBy(asc(users.firstName), asc(users.lastName));
}
