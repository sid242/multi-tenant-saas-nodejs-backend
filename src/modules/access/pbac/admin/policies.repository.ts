import { and, asc, desc, eq, getTableColumns, ilike, isNull, or, sql, SQL } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import { platformRolePolicies, policies, Policy, rolePolicies } from '@/db/schema/access/policies';
import { roles } from '@/db/schema/access/rbac';
import { platformRoles } from '@/db/schema/platform/platform-roles';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import {
  assertTenantScope,
  primaryPlatformPolicyDb,
  primaryTenantPolicyDb,
} from '@/db/tenancy/context';
import { resourcePolicyWhere } from '@/modules/access/pbac/context/pbac.resource-scope';

import { CreatePolicyDto, ListPoliciesQueryDto, UpdatePolicyDto } from './policies.dto';

/**
 * Drizzle repository for PBAC policies and role/platform-role policy attachments.
 */
export class PoliciesRepository {
  /**
   * Finds policy by id.
   */
  async findPolicyById(tenantId: string, policyId: string): Promise<Policy | null> {
    const [record] = await primaryTenantPolicyDb(tenantId)
      .select()
      .from(policies)
      .where(and(eq(policies.id, policyId), eq(policies.tenantId, tenantId)))
      .limit(1);

    return record ?? null;
  }

  /**
   * Finds policy by name.
   */
  async findPolicyByName(tenantId: string, name: string): Promise<Policy | null> {
    const [record] = await primaryTenantPolicyDb(tenantId)
      .select()
      .from(policies)
      .where(and(eq(policies.name, name), eq(policies.tenantId, tenantId)))
      .limit(1);

    return record ?? null;
  }

  /**
   * Lists policies.
   */
  async listPolicies(
    tenantId: string,
    filters: ListPoliciesQueryDto,
  ): Promise<{ items: Policy[]; total: number; page: number; limit: number }> {
    const policyWhere = await resourcePolicyWhere(tenantId, 'policies', getTableColumns(policies));
    const conditions: SQL[] = [eq(policies.tenantId, tenantId)];
    if (policyWhere) conditions.push(policyWhere);

    if (filters?.resource) {
      conditions.push(eq(policies.resource, filters.resource));
    }
    if (filters?.action) {
      conditions.push(eq(policies.action, filters.action));
    }
    if (filters?.effect) {
      conditions.push(eq(policies.effect, filters.effect));
    }
    if (filters?.isActive !== undefined) {
      conditions.push(eq(policies.isActive, filters.isActive));
    }
    if (filters?.search) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(or(ilike(policies.name, pattern), ilike(policies.description, pattern))!);
    }

    const whereClause = and(...conditions);
    const limit = filters?.limit ?? 20;
    const page = filters?.page ?? 1;
    const offset = (page - 1) * limit;

    const [countResult] = await primaryTenantPolicyDb(tenantId)
      .select({ count: sql<number>`count(*)::int` })
      .from(policies)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const items = await primaryTenantPolicyDb(tenantId)
      .select()
      .from(policies)
      .where(whereClause)
      .orderBy(desc(policies.priority), desc(policies.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: items ?? [],
      total,
      page,
      limit,
    };
  }

  /**
   * Creates policy.
   */
  async createPolicy(
    tenantId: string,
    data: CreatePolicyDto,
    createdByUserId?: string,
    executor: DbExecutor = primaryTenantPolicyDb(tenantId),
  ): Promise<Policy> {
    assertTenantScope(tenantId);
    // Policies are primary-only; resolve their FK attribution on that same executor.
    const createdByMemberId = await resolveActorMemberId(tenantId, createdByUserId, executor);
    const [created] = await executor
      .insert(policies)
      .values({
        tenantId,
        name: data.name,
        description: data.description,
        resource: data.resource,
        action: data.action,
        effect: data.effect,
        conditions: data.conditions,
        priority: data.priority,
        isActive: data.isActive,
        createdBy: createdByUserId,
        updatedBy: createdByUserId,
        createdByMemberId,
        updatedByMemberId: createdByMemberId,
      })
      .returning();

    if (!created) {
      throw new Error('Failed to create policy');
    }

    return created;
  }

  /**
   * Updates policy.
   */
  async updatePolicy(
    tenantId: string,
    policyId: string,
    data: UpdatePolicyDto,
    updatedByUserId?: string,
    executor: DbExecutor = primaryTenantPolicyDb(tenantId),
  ): Promise<Policy | null> {
    assertTenantScope(tenantId);
    const updatedByMemberId =
      updatedByUserId === undefined
        ? undefined
        : await resolveActorMemberId(tenantId, updatedByUserId, executor);
    const updateValues: Record<string, unknown> = {
      updatedBy: updatedByUserId,
      updatedByMemberId,
      updatedAt: new Date(),
    };

    if (data.name !== undefined) updateValues.name = data.name;
    if (data.description !== undefined) updateValues.description = data.description;
    if (data.resource !== undefined) updateValues.resource = data.resource;
    if (data.action !== undefined) updateValues.action = data.action;
    if (data.effect !== undefined) updateValues.effect = data.effect;
    if (data.conditions !== undefined) updateValues.conditions = data.conditions;
    if (data.priority !== undefined) updateValues.priority = data.priority;
    if (data.isActive !== undefined) updateValues.isActive = data.isActive;

    const [updated] = await executor
      .update(policies)
      .set(updateValues)
      .where(and(eq(policies.id, policyId), eq(policies.tenantId, tenantId)))
      .returning();

    return updated ?? null;
  }

  /**
   * Deletes policy.
   */
  async deletePolicy(tenantId: string, policyId: string): Promise<boolean> {
    const [deleted] = await primaryTenantPolicyDb(tenantId)
      .delete(policies)
      .where(and(eq(policies.id, policyId), eq(policies.tenantId, tenantId)))
      .returning();

    return !!deleted;
  }

  /**
   * Attaches policy to role.
   */
  async attachPolicyToRole(tenantId: string, roleId: string, policyId: string): Promise<void> {
    await primaryTenantPolicyDb(tenantId)
      .insert(rolePolicies)
      .values({
        tenantId,
        roleId,
        policyId,
      })
      .onConflictDoNothing();
  }

  /**
   * Detaches policy from role.
   */
  async detachPolicyFromRole(tenantId: string, roleId: string, policyId: string): Promise<boolean> {
    const [deleted] = await primaryTenantPolicyDb(tenantId)
      .delete(rolePolicies)
      .where(
        and(
          eq(rolePolicies.tenantId, tenantId),
          eq(rolePolicies.roleId, roleId),
          eq(rolePolicies.policyId, policyId),
        ),
      )
      .returning();

    return !!deleted;
  }

  /**
   * Retrieves policies by role id.
   */
  async getPoliciesByRoleId(tenantId: string, roleId: string): Promise<Policy[]> {
    const rows = await primaryTenantPolicyDb(tenantId)
      .select({ policy: policies })
      .from(rolePolicies)
      .innerJoin(policies, eq(rolePolicies.policyId, policies.id))
      .where(and(eq(rolePolicies.tenantId, tenantId), eq(rolePolicies.roleId, roleId)))
      .orderBy(desc(policies.priority), desc(policies.createdAt));

    return rows?.map((r) => r.policy) ?? [];
  }

  /**
   * Retrieves roles by policy id.
   */
  async getRolesByPolicyId(
    tenantId: string,
    policyId: string,
  ): Promise<Array<{ id: string; name: string; code: string | null }>> {
    const rows = await primaryTenantPolicyDb(tenantId)
      .select({
        id: roles.id,
        name: roles.name,
        code: roles.code,
      })
      .from(rolePolicies)
      .innerJoin(roles, eq(rolePolicies.roleId, roles.id))
      .where(and(eq(rolePolicies.tenantId, tenantId), eq(rolePolicies.policyId, policyId)));

    return rows ?? [];
  }

  // ==========================================
  // Platform-Scoped Policies
  // ==========================================

  /**
   * Finds platform policy by id.
   */
  async findPlatformPolicyById(policyId: string): Promise<Policy | null> {
    const [record] = await primaryPlatformPolicyDb()
      .select()
      .from(policies)
      .where(and(eq(policies.id, policyId), isNull(policies.tenantId)))
      .limit(1);

    return record ?? null;
  }

  /**
   * Finds platform policy by name.
   */
  async findPlatformPolicyByName(name: string): Promise<Policy | null> {
    const [record] = await primaryPlatformPolicyDb()
      .select()
      .from(policies)
      .where(and(eq(policies.name, name), isNull(policies.tenantId)))
      .limit(1);

    return record ?? null;
  }

  /**
   * Lists platform policies.
   */
  async listPlatformPolicies(
    filters: ListPoliciesQueryDto,
  ): Promise<{ items: Policy[]; total: number; page: number; limit: number }> {
    const conditions: SQL[] = [isNull(policies.tenantId)];

    if (filters?.resource) {
      conditions.push(eq(policies.resource, filters.resource));
    }
    if (filters?.action) {
      conditions.push(eq(policies.action, filters.action));
    }
    if (filters?.effect) {
      conditions.push(eq(policies.effect, filters.effect));
    }
    if (filters?.isActive !== undefined) {
      conditions.push(eq(policies.isActive, filters.isActive));
    }
    if (filters?.search) {
      const pattern = `%${filters.search.trim()}%`;
      conditions.push(or(ilike(policies.name, pattern), ilike(policies.description, pattern))!);
    }

    const whereClause = and(...conditions);
    const limit = filters?.limit ?? 20;
    const page = filters?.page ?? 1;
    const offset = (page - 1) * limit;

    const [countResult] = await primaryPlatformPolicyDb()
      .select({ count: sql<number>`count(*)::int` })
      .from(policies)
      .where(whereClause);

    const total = countResult?.count ?? 0;

    const items = await primaryPlatformPolicyDb()
      .select()
      .from(policies)
      .where(whereClause)
      .orderBy(desc(policies.priority), desc(policies.createdAt))
      .limit(limit)
      .offset(offset);

    return {
      items: items ?? [],
      total,
      page,
      limit,
    };
  }

  /**
   * Creates platform policy.
   */
  async createPlatformPolicy(
    data: CreatePolicyDto,
    createdByStaffId?: string,
    executor: DbExecutor = primaryPlatformPolicyDb(),
  ): Promise<Policy> {
    const [created] = await executor
      .insert(policies)
      .values({
        tenantId: null,
        createdByStaffId,
        name: data.name,
        description: data.description,
        resource: data.resource,
        action: data.action,
        effect: data.effect,
        conditions: data.conditions,
        priority: data.priority,
        isActive: data.isActive,
      })
      .returning();

    return created!;
  }

  /**
   * Updates platform policy.
   */
  async updatePlatformPolicy(policyId: string, data: UpdatePolicyDto): Promise<Policy | null> {
    const updateValues: Partial<typeof policies.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (data?.name !== undefined) updateValues.name = data.name;
    if (data?.description !== undefined) updateValues.description = data.description;
    if (data?.resource !== undefined) updateValues.resource = data.resource;
    if (data?.action !== undefined) updateValues.action = data.action;
    if (data?.effect !== undefined) updateValues.effect = data.effect;
    if (data?.conditions !== undefined) updateValues.conditions = data.conditions;
    if (data?.priority !== undefined) updateValues.priority = data.priority;
    if (data?.isActive !== undefined) updateValues.isActive = data.isActive;

    const [updated] = await primaryPlatformPolicyDb()
      .update(policies)
      .set(updateValues)
      .where(and(eq(policies.id, policyId), isNull(policies.tenantId)))
      .returning();

    return updated ?? null;
  }

  /**
   * Deletes platform policy.
   */
  async deletePlatformPolicy(policyId: string): Promise<boolean> {
    const [deleted] = await primaryPlatformPolicyDb()
      .delete(policies)
      .where(and(eq(policies.id, policyId), isNull(policies.tenantId)))
      .returning();

    return !!deleted;
  }

  /**
   * Attaches policy to platform role.
   */
  async attachPolicyToPlatformRole(roleId: string, policyId: string): Promise<void> {
    await primaryPlatformPolicyDb()
      .insert(platformRolePolicies)
      .values({
        roleId,
        policyId,
      })
      .onConflictDoNothing();
  }

  /**
   * Detaches policy from platform role.
   */
  async detachPolicyFromPlatformRole(roleId: string, policyId: string): Promise<boolean> {
    const [deleted] = await primaryPlatformPolicyDb()
      .delete(platformRolePolicies)
      .where(
        and(eq(platformRolePolicies.roleId, roleId), eq(platformRolePolicies.policyId, policyId)),
      )
      .returning();

    return !!deleted;
  }

  /**
   * Retrieves policies by platform role id.
   */
  async getPoliciesByPlatformRoleId(roleId: string): Promise<Policy[]> {
    const rows = await primaryPlatformPolicyDb()
      .select({ policy: policies })
      .from(platformRolePolicies)
      .innerJoin(policies, eq(platformRolePolicies.policyId, policies.id))
      .where(eq(platformRolePolicies.roleId, roleId))
      .orderBy(desc(policies.priority), desc(policies.createdAt));

    return rows?.map((r) => r.policy) ?? [];
  }

  /**
   * Retrieves platform roles by policy id.
   */
  async getPlatformRolesByPolicyId(
    policyId: string,
  ): Promise<Array<{ id: string; name: string; key: string }>> {
    const rows = await primaryPlatformPolicyDb()
      .select({
        id: platformRoles.id,
        name: platformRoles.name,
        key: platformRoles.key,
      })
      .from(platformRolePolicies)
      .innerJoin(platformRoles, eq(platformRolePolicies.roleId, platformRoles.id))
      .where(eq(platformRolePolicies.policyId, policyId));

    return rows ?? [];
  }
}

export const policiesRepo = new PoliciesRepository();
