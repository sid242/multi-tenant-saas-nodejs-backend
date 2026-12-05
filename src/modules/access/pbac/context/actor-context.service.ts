import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import type { Request } from 'express';

import { db } from '@/config/db';
import { logger } from '@/config/logger';
import { cacheRedis } from '@/config/redis';
import {
  departments,
  memberDataScopes,
  memberHierarchy,
  tenantGeoAccess,
  tenantMembers,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import type { ActorContext } from '@/modules/access/pbac/engine/pbac.types';
import { actorContextVersionKey } from '@/modules/organization/hierarchy/hierarchy.service';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ACTOR_CONTEXT_TTL_SECONDS = 300;
const TEAM_MEMBER_CAP = 5000;

export interface BuildActorContextInput {
  tenantId: string;
  userId: string;
  memberId?: string;
  roleKeys: string[];
  groupIds?: string[];
  groupSlugs?: string[];
  legacyDepartmentId?: string | null;
  legacyRegionId?: string | null;
}

async function expandGeoDescendants(
  seeds: Array<{ geoLevel?: number; geoEntityId: number; includeChildren: boolean }>,
): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  if (seeds.length === 0) return result;

  for (const s of seeds) {
    result.set(String(s.geoEntityId), s.geoLevel ?? 0);
  }

  const expandIds = seeds.filter((s) => s.includeChildren).map((s) => s.geoEntityId);
  if (expandIds.length === 0) return result;

  try {
    const idList = sql.join(
      expandIds.map((id) => sql`${id}::bigint`),
      sql`, `,
    );
    const rows = await db.execute(sql`
      WITH RECURSIVE tree AS (
        SELECT id, level_id FROM geo.geo_entities WHERE id IN (${idList})
        UNION ALL
        SELECT e.id, e.level_id FROM geo.geo_entities e JOIN tree t ON e.parent_id = t.id
      )
      SELECT id::text AS id, level_id::int AS "levelId" FROM tree
    `);
    for (const row of rows) {
      const r = row as { id?: string; levelId?: number };
      if (r.id) {
        result.set(r.id, r.levelId ?? result.get(r.id) ?? 0);
      }
    }
  } catch (err) {
    // Dedicated/test DBs without geo schema or seeded rows gracefully keep explicit IDs
    logger.debug({ err }, 'Geo descendant expansion skipped; using explicit geo IDs');
  }

  return result;
}

async function getActorContextVersion(tenantId: string): Promise<string> {
  try {
    return (await cacheRedis.get(actorContextVersionKey(tenantId))) ?? '0';
  } catch {
    return '0';
  }
}

/**
 * Builds actor context for member.
 */
export async function buildActorContextForMember(
  input: BuildActorContextInput,
): Promise<ActorContext> {
  const baseContext: ActorContext = {
    userId: input.userId,
    tenantId: input.tenantId,
    memberId: input.memberId,
    roleKeys: input.roleKeys,
    groupIds: input.groupIds ?? [],
    groupSlugs: input.groupSlugs ?? [],
    departmentId: input.legacyDepartmentId ?? null,
    primaryDepartmentId: null,
    departmentIds: [],
    shiftId: null,
    shiftIds: [],
    regionId: input.legacyRegionId ?? null,
    geoIds: [],
    teamMemberIds: input.memberId ? [input.memberId] : [],
  };

  if (!input.memberId || !UUID_RE.test(input.tenantId) || !UUID_RE.test(input.memberId)) {
    return baseContext;
  }

  const version = await getActorContextVersion(input.tenantId);
  const cacheKey = `pbac:actor_ctx:v2:${input.tenantId}:${version}:${input.memberId}`;

  try {
    const cached = await cacheRedis.get(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached) as Partial<ActorContext>;
      return {
        ...baseContext,
        ...parsed,
        userId: input.userId,
        tenantId: input.tenantId,
        memberId: input.memberId,
        roleKeys: input.roleKeys,
        groupIds: input.groupIds ?? [],
        groupSlugs: input.groupSlugs ?? [],
      };
    }
  } catch {
    // Cache read failure falls through to DB query
  }

  const [memberRows, scopeRows, hierarchyRows, tenantGeoRows, activeDeptRows] =
    await withTenantTransaction(input.tenantId, async (exec) =>
      Promise.all([
        exec
          .select({
            primaryDepartmentId: tenantMembers.primaryDepartmentId,
            shiftId: tenantMembers.shiftId,
            departmentId: tenantMembers.departmentId,
            regionId: tenantMembers.regionId,
          })
          .from(tenantMembers)
          .where(
            and(eq(tenantMembers.tenantId, input.tenantId), eq(tenantMembers.id, input.memberId!)),
          )
          .limit(1),
        exec
          .select()
          .from(memberDataScopes)
          .where(
            and(
              eq(memberDataScopes.tenantId, input.tenantId),
              eq(memberDataScopes.memberId, input.memberId!),
            ),
          ),
        exec
          .select({ descendantId: memberHierarchy.descendantId })
          .from(memberHierarchy)
          .where(
            and(
              eq(memberHierarchy.tenantId, input.tenantId),
              eq(memberHierarchy.ancestorId, input.memberId!),
              gt(memberHierarchy.depth, 0),
            ),
          )
          .limit(TEAM_MEMBER_CAP + 1),
        exec
          .select({
            geoEntityId: tenantGeoAccess.geoEntityId,
            includeChildren: tenantGeoAccess.includeChildren,
          })
          .from(tenantGeoAccess)
          .where(eq(tenantGeoAccess.tenantId, input.tenantId)),
        exec
          .select({
            id: departments.id,
            parentId: departments.parentId,
          })
          .from(departments)
          .where(and(eq(departments.tenantId, input.tenantId), isNull(departments.deletedAt))),
      ]),
    );

  const activeDeptIds = new Set(activeDeptRows.map((d) => d.id));
  const deptChildren = new Map<string, string[]>();
  for (const d of activeDeptRows) {
    if (d.parentId && activeDeptIds.has(d.parentId)) {
      const list = deptChildren.get(d.parentId) ?? [];
      list.push(d.id);
      deptChildren.set(d.parentId, list);
    }
  }

  const memberRow = memberRows[0];
  const rawPrimaryDeptId = memberRow?.primaryDepartmentId ?? null;
  const primaryDepartmentId =
    rawPrimaryDeptId && activeDeptIds.has(rawPrimaryDeptId) ? rawPrimaryDeptId : null;
  const shiftId = memberRow?.shiftId ?? null;
  const rawLegacyDeptId = memberRow?.departmentId ?? input.legacyDepartmentId ?? null;
  const legacyDeptId =
    rawLegacyDeptId && (!UUID_RE.test(rawLegacyDeptId) || activeDeptIds.has(rawLegacyDeptId))
      ? rawLegacyDeptId
      : null;
  const legacyRegionId = memberRow?.regionId ?? input.legacyRegionId ?? null;

  const deptSet = new Set<string>();
  const deptQueue: string[] = [];
  const expandedDepartments = new Set<string>();
  const addActiveDept = (id: string, includeChildren: boolean) => {
    if (!activeDeptIds.has(id)) return;
    deptSet.add(id);
    if (includeChildren && !expandedDepartments.has(id)) {
      expandedDepartments.add(id);
      deptQueue.push(id);
    }
  };
  if (primaryDepartmentId) addActiveDept(primaryDepartmentId, false);
  for (const s of scopeRows) {
    if (s.dimension === 'DEPARTMENT' && s.departmentId) {
      addActiveDept(s.departmentId, s.includeChildren);
    }
  }
  while (deptQueue.length > 0) {
    const current = deptQueue.shift()!;
    for (const childId of deptChildren.get(current) ?? []) {
      addActiveDept(childId, true);
    }
  }

  const shiftSet = new Set<string>();
  if (shiftId) shiftSet.add(shiftId);
  for (const s of scopeRows) {
    if (s.dimension === 'SHIFT' && s.shiftId) {
      shiftSet.add(s.shiftId);
    }
  }

  const memberGeoSeeds = scopeRows
    .filter((s) => s.dimension === 'GEO' && s.geoEntityId !== null)
    .map((s) => ({
      geoLevel: s.geoLevel ?? 0,
      geoEntityId: s.geoEntityId!,
      includeChildren: s.includeChildren,
    }));

  const expandedMemberGeo = await expandGeoDescendants(memberGeoSeeds);
  if (tenantGeoRows.length > 0 && expandedMemberGeo.size > 0) {
    const allowedTenantGeo = await expandGeoDescendants(tenantGeoRows);
    for (const id of Array.from(expandedMemberGeo.keys())) {
      if (!allowedTenantGeo.has(id)) {
        expandedMemberGeo.delete(id);
      }
    }
  }

  const geoStateIds: number[] = [];
  const geoDistrictIds: number[] = [];
  const geoLocalityIds: number[] = [];
  for (const [idStr, level] of expandedMemberGeo.entries()) {
    const num = Number(idStr);
    if (!Number.isFinite(num)) continue;
    if (level === 2) geoStateIds.push(num);
    else if (level === 3) geoDistrictIds.push(num);
    else if (level >= 4) geoLocalityIds.push(num);
  }

  let teamMemberIds: string[] | null;
  if (hierarchyRows.length > TEAM_MEMBER_CAP) {
    logger.warn(
      { tenantId: input.tenantId, memberId: input.memberId, cap: TEAM_MEMBER_CAP },
      'Member hierarchy subtree exceeds cap; deferring to PBAC $inTeamOf SQL subquery',
    );
    teamMemberIds = null;
  } else {
    teamMemberIds = Array.from(
      new Set([input.memberId, ...hierarchyRows.map((r) => r.descendantId)]),
    );
  }

  const resolved: ActorContext = {
    userId: input.userId,
    tenantId: input.tenantId,
    memberId: input.memberId,
    roleKeys: input.roleKeys,
    groupIds: input.groupIds ?? [],
    groupSlugs: input.groupSlugs ?? [],
    departmentId: primaryDepartmentId ?? legacyDeptId,
    primaryDepartmentId,
    departmentIds: Array.from(deptSet),
    shiftId,
    shiftIds: Array.from(shiftSet),
    regionId: legacyRegionId,
    geoIds: Array.from(expandedMemberGeo.keys()),
    geoStateIds,
    geoDistrictIds,
    geoLocalityIds,
    teamMemberIds,
  };

  try {
    await cacheRedis.set(
      cacheKey,
      JSON.stringify({
        departmentId: resolved.departmentId,
        primaryDepartmentId: resolved.primaryDepartmentId,
        departmentIds: resolved.departmentIds,
        shiftId: resolved.shiftId,
        shiftIds: resolved.shiftIds,
        regionId: resolved.regionId,
        geoIds: resolved.geoIds,
        geoStateIds: resolved.geoStateIds,
        geoDistrictIds: resolved.geoDistrictIds,
        geoLocalityIds: resolved.geoLocalityIds,
        teamMemberIds: resolved.teamMemberIds,
      }),
      'EX',
      ACTOR_CONTEXT_TTL_SECONDS,
    );
  } catch {
    // Non-fatal cache write error
  }

  return resolved;
}

/**
 * Builds actor context.
 */
export async function buildActorContext(req: Request): Promise<ActorContext> {
  return buildActorContextForMember({
    tenantId: req.tenant?.id ?? '',
    userId: req.user?.id ?? '',
    memberId: req.membership?.id,
    roleKeys: req.membership?.roles ?? [],
    groupIds: req.membership?.groupIds ?? [],
    groupSlugs: req.membership?.groupSlugs ?? [],
    legacyDepartmentId: req.membership?.departmentId ?? null,
    legacyRegionId: req.membership?.regionId ?? null,
  });
}
