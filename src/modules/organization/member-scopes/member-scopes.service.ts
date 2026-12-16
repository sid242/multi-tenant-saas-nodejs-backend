import { and, eq, inArray, isNull, sql } from 'drizzle-orm';

import { db } from '@/config/db';
import { departments, memberDataScopes, shifts, tenantMembers } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import { expandDepartmentIds, expandGeoDescendants } from '../geo-scopes/geo-expansion';
import { bumpTenantActorContextVersion } from '../hierarchy/hierarchy.service';
import type { GeoScopeItemDto, UpdateMemberScopesDto } from '../org.dto';

interface HeldOperatorScopes {
  departmentIds: Set<string>;
  departmentNames: Set<string>;
  shiftIds: Set<string>;
  canGrantGeo: (requested: GeoScopeItemDto) => boolean;
}

async function resolveHeldOperatorScopes(
  tenantId: string,
  operatorMemberId: string,
  exec: Pick<typeof db, 'select'> = tenantDb(),
): Promise<HeldOperatorScopes> {
  const [[member], scopeRows, activeDeptRows] = await Promise.all([
    exec
      .select({
        primaryDepartmentId: tenantMembers.primaryDepartmentId,
        shiftId: tenantMembers.shiftId,
      })
      .from(tenantMembers)
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.id, operatorMemberId),
          isNull(tenantMembers.deletedAt),
        ),
      )
      .limit(1),
    exec
      .select()
      .from(memberDataScopes)
      .where(
        and(
          eq(memberDataScopes.tenantId, tenantId),
          eq(memberDataScopes.memberId, operatorMemberId),
        ),
      ),
    exec
      .select({
        id: departments.id,
        parentId: departments.parentId,
        name: departments.name,
        code: departments.code,
      })
      .from(departments)
      .where(and(eq(departments.tenantId, tenantId), isNull(departments.deletedAt))),
  ]);

  const deptSeeds: Array<{ departmentId: string; includeChildren: boolean }> = [];
  if (member?.primaryDepartmentId) {
    deptSeeds.push({ departmentId: member.primaryDepartmentId, includeChildren: false });
  }
  for (const row of scopeRows) {
    if (row.dimension === 'DEPARTMENT' && row.departmentId) {
      deptSeeds.push({ departmentId: row.departmentId, includeChildren: row.includeChildren });
    }
  }
  const departmentIds = expandDepartmentIds(activeDeptRows, deptSeeds);
  const departmentNames = new Set<string>();
  for (const d of activeDeptRows) {
    if (departmentIds.has(d.id)) {
      if (d.name) departmentNames.add(d.name.trim().toLowerCase());
      if (d.code) departmentNames.add(d.code.trim().toLowerCase());
    }
  }

  const shiftIds = new Set<string>();
  if (member?.shiftId) shiftIds.add(member.shiftId);
  for (const row of scopeRows) {
    if (row.dimension === 'SHIFT' && row.shiftId) {
      shiftIds.add(row.shiftId);
    }
  }

  const geoRows = scopeRows
    .filter((r) => r.dimension === 'GEO' && r.geoLevel !== null && r.geoEntityId !== null)
    .map((r) => ({
      geoLevel: r.geoLevel!,
      geoEntityId: r.geoEntityId!,
      includeChildren: r.includeChildren,
    }));
  const expandableGeo = geoRows.filter((g) => g.includeChildren);
  const expandedWithChildren = await expandGeoDescendants(expandableGeo);
  const directGeoOnly = new Set(
    geoRows.filter((g) => !g.includeChildren).map((g) => `${g.geoLevel}:${g.geoEntityId}`),
  );

  return {
    departmentIds,
    departmentNames,
    shiftIds,
    canGrantGeo: (requested: GeoScopeItemDto) => {
      const expandedLevel = expandedWithChildren.get(String(requested.geoEntityId));
      if (expandedLevel !== undefined && expandedLevel === requested.geoLevel) {
        return true;
      }
      return (
        !requested.includeChildren &&
        directGeoOnly.has(`${requested.geoLevel}:${requested.geoEntityId}`)
      );
    },
  };
}

/**
 * Resolves an optional CSV/text department label to a tenant department ID, checks operator scope
 * delegation for non-Owners, and validates the resulting primary department & shift.
 */
export async function resolveAndAssertPrimaryScopes(
  tenantId: string,
  actorUserId: string,
  input: {
    primaryDepartmentId?: string | null;
    shiftId?: string | null;
    departmentLabel?: string | null;
    defaultDepartmentId?: string | null;
    defaultShiftId?: string | null;
  },
): Promise<{ primaryDepartmentId: string | null; shiftId: string | null }> {
  let primaryDepartmentId =
    input.primaryDepartmentId === undefined
      ? (input.defaultDepartmentId ?? null)
      : input.primaryDepartmentId;
  const shiftId = input.shiftId === undefined ? (input.defaultShiftId ?? null) : input.shiftId;

  const trimmedLabel = input.departmentLabel?.trim();
  const effective = await rbacRepo.getEffectivePermissions(tenantId, actorUserId);
  const isOwner = effective.roles.some((role) => role.toUpperCase() === 'OWNER');

  let matchedDeptId: string | null = null;
  if (input.primaryDepartmentId === undefined && trimmedLabel) {
    const activeDeptRows = await tenantDb()
      .select({ id: departments.id, name: departments.name, code: departments.code })
      .from(departments)
      .where(and(eq(departments.tenantId, tenantId), isNull(departments.deletedAt)));
    const normalized = trimmedLabel.toLowerCase();
    const matched = activeDeptRows.find(
      (d) =>
        d.name?.trim().toLowerCase() === normalized ||
        (d.code && d.code.trim().toLowerCase() === normalized),
    );
    if (matched) {
      matchedDeptId = matched.id;
      primaryDepartmentId = matched.id;
    }
  }

  if (
    !isOwner &&
    (primaryDepartmentId || shiftId || (input.primaryDepartmentId === undefined && trimmedLabel))
  ) {
    const actorMemberId = await findOperatorMemberId(tenantId, actorUserId);
    if (!actorMemberId) throw AppError.forbidden('An active workspace membership is required');
    const held = await resolveHeldOperatorScopes(tenantId, actorMemberId);
    if (primaryDepartmentId && !held.departmentIds.has(primaryDepartmentId)) {
      throw AppError.forbidden('You cannot grant department scopes you do not hold');
    }
    if (
      input.primaryDepartmentId === undefined &&
      trimmedLabel &&
      !matchedDeptId &&
      held.departmentIds.size > 0 &&
      !held.departmentNames.has(trimmedLabel.toLowerCase())
    ) {
      throw AppError.forbidden('You cannot grant department scopes you do not hold');
    }
    if (shiftId && !held.shiftIds.has(shiftId)) {
      throw AppError.forbidden('You cannot grant shift scopes you do not hold');
    }
  }

  return { primaryDepartmentId, shiftId };
}

export async function assertPrimaryScopesGrantable(
  tenantId: string,
  actorUserId: string,
  scopes: { departmentId?: string | null; shiftId?: string | null; departmentName?: string | null },
): Promise<void> {
  await resolveAndAssertPrimaryScopes(tenantId, actorUserId, {
    primaryDepartmentId: scopes.departmentId,
    shiftId: scopes.shiftId,
    departmentLabel: scopes.departmentName,
  });
}

/**
 * Retrieves member scopes.
 */
export async function getMemberScopes(tenantId: string, memberId: string) {
  const [member] = await tenantDb()
    .select({
      id: tenantMembers.id,
      primaryDepartmentId: tenantMembers.primaryDepartmentId,
      shiftId: tenantMembers.shiftId,
    })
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

  const rows = await tenantDb()
    .select()
    .from(memberDataScopes)
    .where(and(eq(memberDataScopes.tenantId, tenantId), eq(memberDataScopes.memberId, memberId)));

  return {
    memberId,
    primaryDepartmentId: member.primaryDepartmentId,
    shiftId: member.shiftId,
    departmentIds: rows
      .filter((r) => r.dimension === 'DEPARTMENT' && r.departmentId)
      .map((r) => r.departmentId!),
    shiftIds: rows.filter((r) => r.dimension === 'SHIFT' && r.shiftId).map((r) => r.shiftId!),
    geoScopes: rows
      .filter((r) => r.dimension === 'GEO' && r.geoLevel !== null && r.geoEntityId !== null)
      .map((r) => ({
        geoLevel: r.geoLevel!,
        geoEntityId: r.geoEntityId!,
        includeChildren: r.includeChildren,
      })),
  };
}

/**
 * Handles replace member scopes.
 */
export async function replaceMemberScopes(
  tenantId: string,
  memberId: string,
  grantedByMemberId: string | null,
  dto: UpdateMemberScopesDto,
) {
  await withTenantTransaction(tenantId, async (tx) => {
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

    // Grant rule check: non-Owners may only assign scopes they themselves hold
    if (grantedByMemberId) {
      const [operator] = await tx
        .select({ userId: tenantMembers.userId })
        .from(tenantMembers)
        .where(
          and(
            eq(tenantMembers.id, grantedByMemberId),
            eq(tenantMembers.tenantId, tenantId),
            eq(tenantMembers.status, 'ACTIVE'),
            isNull(tenantMembers.deletedAt),
          ),
        )
        .limit(1);
      if (!operator) throw AppError.forbidden('An active workspace membership is required');
      const effective = await rbacRepo.getEffectivePermissions(tenantId, operator.userId);
      const operatorIsOwner = effective.roles.some((role) => role.toUpperCase() === 'OWNER');
      if (!operatorIsOwner) {
        const held = await resolveHeldOperatorScopes(tenantId, grantedByMemberId, tx);

        if (dto.departmentIds?.some((id) => !held.departmentIds.has(id))) {
          throw AppError.forbidden('You cannot grant department scopes you do not hold');
        }
        if (dto.shiftIds?.some((id) => !held.shiftIds.has(id))) {
          throw AppError.forbidden('You cannot grant shift scopes you do not hold');
        }
        if (dto.geoScopes?.some((g) => !held.canGrantGeo(g))) {
          throw AppError.forbidden('You cannot grant geo scopes you do not hold');
        }
      }
    }

    if (dto.departmentIds !== undefined) {
      const uniqueDeptIds = Array.from(new Set(dto.departmentIds));
      if (uniqueDeptIds.length > 0) {
        const foundDepts = await tx
          .select({ id: departments.id })
          .from(departments)
          .where(
            and(
              eq(departments.tenantId, tenantId),
              inArray(departments.id, uniqueDeptIds),
              isNull(departments.deletedAt),
            ),
          );
        if (foundDepts.length !== uniqueDeptIds.length) {
          throw AppError.badRequest('One or more departments do not belong to this tenant');
        }
      }

      await tx
        .delete(memberDataScopes)
        .where(
          and(
            eq(memberDataScopes.tenantId, tenantId),
            eq(memberDataScopes.memberId, memberId),
            eq(memberDataScopes.dimension, 'DEPARTMENT'),
          ),
        );

      if (uniqueDeptIds.length > 0) {
        await tx.insert(memberDataScopes).values(
          uniqueDeptIds.map((departmentId) => ({
            tenantId,
            memberId,
            dimension: 'DEPARTMENT' as const,
            departmentId,
            grantedByMemberId,
          })),
        );
      }
    }

    if (dto.shiftIds !== undefined) {
      const uniqueShiftIds = Array.from(new Set(dto.shiftIds));
      if (uniqueShiftIds.length > 0) {
        const foundShifts = await tx
          .select({ id: shifts.id })
          .from(shifts)
          .where(and(eq(shifts.tenantId, tenantId), inArray(shifts.id, uniqueShiftIds)));
        if (foundShifts.length !== uniqueShiftIds.length) {
          throw AppError.badRequest('One or more shifts do not belong to this tenant');
        }
      }

      await tx
        .delete(memberDataScopes)
        .where(
          and(
            eq(memberDataScopes.tenantId, tenantId),
            eq(memberDataScopes.memberId, memberId),
            eq(memberDataScopes.dimension, 'SHIFT'),
          ),
        );

      if (uniqueShiftIds.length > 0) {
        await tx.insert(memberDataScopes).values(
          uniqueShiftIds.map((shiftId) => ({
            tenantId,
            memberId,
            dimension: 'SHIFT' as const,
            shiftId,
            grantedByMemberId,
          })),
        );
      }
    }

    if (dto.geoScopes !== undefined) {
      const deduped = new Map<string, GeoScopeItemDto>();
      for (const item of dto.geoScopes) {
        deduped.set(`${item.geoLevel}:${item.geoEntityId}`, item);
      }
      const uniqueGeo = Array.from(deduped.values());

      if (uniqueGeo.length > 0) {
        const geoIds = Array.from(new Set(uniqueGeo.map((g) => g.geoEntityId)));
        const idList = sql.join(
          geoIds.map((id) => sql`${id}::bigint`),
          sql`, `,
        );
        const existingGeoRows = await db.execute(
          sql`SELECT id::bigint AS id FROM geo.geo_entities WHERE id IN (${idList})`,
        );
        const existingGeoIds = new Set(
          existingGeoRows.map((row) => Number((row as { id: string | number }).id)),
        );
        const missingGeo = geoIds.filter((id) => !existingGeoIds.has(id));
        if (missingGeo.length > 0) {
          throw AppError.badRequest(
            `One or more geo entity IDs do not exist: ${missingGeo.join(', ')}`,
          );
        }
      }

      await tx
        .delete(memberDataScopes)
        .where(
          and(
            eq(memberDataScopes.tenantId, tenantId),
            eq(memberDataScopes.memberId, memberId),
            eq(memberDataScopes.dimension, 'GEO'),
          ),
        );

      if (uniqueGeo.length > 0) {
        await tx.insert(memberDataScopes).values(
          uniqueGeo.map((g) => ({
            tenantId,
            memberId,
            dimension: 'GEO' as const,
            geoLevel: g.geoLevel,
            geoEntityId: g.geoEntityId,
            includeChildren: g.includeChildren,
            grantedByMemberId,
          })),
        );
      }
    }
  });

  await bumpTenantActorContextVersion(tenantId);
  await logSecurityEvent({
    tenantId,
    action: 'ORG.MEMBER_SCOPES_UPDATED',
    entityType: 'TenantMember',
    entityId: memberId,
    metadata: {
      grantedByMemberId,
      departmentIds: dto.departmentIds,
      shiftIds: dto.shiftIds,
      geoScopes: dto.geoScopes,
    },
  });
  return getMemberScopes(tenantId, memberId);
}

/**
 * Finds operator member id.
 */
export async function findOperatorMemberId(
  tenantId: string,
  userId: string,
): Promise<string | null> {
  const [row] = await tenantDb()
    .select({ id: tenantMembers.id })
    .from(tenantMembers)
    .where(
      and(
        eq(tenantMembers.tenantId, tenantId),
        eq(tenantMembers.userId, userId),
        eq(tenantMembers.status, 'ACTIVE'),
        sql`${tenantMembers.deletedAt} IS NULL`,
      ),
    )
    .limit(1);
  return row?.id ?? null;
}
