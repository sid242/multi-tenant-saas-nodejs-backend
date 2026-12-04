import { and, count, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { tenantMembers, users } from '@/db/schema/index';
import { assertTenantScope, primaryDbHandle, tenantDb } from '@/db/tenancy/context';

export interface ScimListMembersOptions {
  startIndex: number;
  count: number;
  externalId?: string;
}

/**
 * Drizzle repository for SCIM 2.0 user and group provisioning queries within a tenant.
 */
export class ScimRepository {
  /**
   * Finds member by user id.
   * @param tenantId - Input parameter.
   * @param userId - Input parameter.
   */
  async findMemberByUserId(tenantId: string, userId: string) {
    assertTenantScope(tenantId);
    const [member] = await tenantDb()
      .select()
      .from(tenantMembers)
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.userId, userId),
          isNull(tenantMembers.deletedAt),
        ),
      )
      .limit(1);

    return member ?? null;
  }

  /**
   * Finds member by external id.
   * @param tenantId - Input parameter.
   * @param externalId - Input parameter.
   */
  async findMemberByExternalId(tenantId: string, externalId: string) {
    assertTenantScope(tenantId);
    const [member] = await tenantDb()
      .select()
      .from(tenantMembers)
      .where(
        and(
          eq(tenantMembers.tenantId, tenantId),
          eq(tenantMembers.externalId, externalId),
          isNull(tenantMembers.deletedAt),
        ),
      )
      .limit(1);

    return member ?? null;
  }

  /**
   * Lists members.
   * @param tenantId - Input parameter.
   * @param options - Input parameter.
   */
  async listMembers(tenantId: string, options: ScimListMembersOptions) {
    assertTenantScope(tenantId);

    const conditions = [eq(tenantMembers.tenantId, tenantId), isNull(tenantMembers.deletedAt)];

    if (options.externalId) {
      conditions.push(eq(tenantMembers.externalId, options.externalId));
    }

    const [totalRow] = await tenantDb()
      .select({ count: count() })
      .from(tenantMembers)
      .where(and(...conditions));

    const total = Number(totalRow?.count ?? 0);

    const offset = Math.max(0, options.startIndex - 1);
    const members = await tenantDb()
      .select()
      .from(tenantMembers)
      .where(and(...conditions))
      .orderBy(desc(tenantMembers.createdAt))
      .limit(options.count)
      .offset(offset);

    return {
      total,
      members,
    };
  }

  /**
   * Creates member.
   * @param data - Input parameter.
   */
  async createMember(data: {
    tenantId: string;
    userId: string;
    status: 'ACTIVE' | 'SUSPENDED';
    externalId?: string;
  }) {
    assertTenantScope(data.tenantId);
    const [member] = await tenantDb()
      .insert(tenantMembers)
      .values({
        tenantId: data.tenantId,
        userId: data.userId,
        status: data.status,
        externalId: data.externalId ?? null,
        joinedAt: new Date(),
      })
      .returning();

    return member!;
  }

  /**
   * Updates member.
   * @param tenantId - Input parameter.
   * @param memberId - Input parameter.
   * @param data - Input parameter.
   */
  async updateMember(
    tenantId: string,
    memberId: string,
    data: {
      status?: 'ACTIVE' | 'SUSPENDED' | 'INVITED';
      externalId?: string | null;
      displayName?: string | null;
      tokenVersion?: number;
      statusChangedAt?: Date | null;
    },
  ) {
    assertTenantScope(tenantId);
    const updatePayload: Partial<typeof tenantMembers.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (data.displayName !== undefined) updatePayload.displayName = data.displayName;
    if (data.status !== undefined) {
      updatePayload.status = data.status;
    }
    if (data.externalId !== undefined) {
      updatePayload.externalId = data.externalId;
    }
    if (data.tokenVersion !== undefined) {
      updatePayload.tokenVersion = data.tokenVersion;
    }
    if (data.statusChangedAt !== undefined) {
      updatePayload.statusChangedAt = data.statusChangedAt;
    }

    const [updated] = await tenantDb()
      .update(tenantMembers)
      .set(updatePayload)
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId)))
      .returning();

    return updated ?? null;
  }

  /**
   * Removes member.
   * @param tenantId - Input parameter.
   * @param memberId - Input parameter.
   */
  async removeMember(tenantId: string, memberId: string) {
    assertTenantScope(tenantId);
    const [deleted] = await tenantDb()
      .update(tenantMembers)
      .set({
        deletedAt: new Date(),
        status: 'SUSPENDED',
        tokenVersion: sql`${tenantMembers.tokenVersion} + 1`,
        statusChangedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(eq(tenantMembers.tenantId, tenantId), eq(tenantMembers.id, memberId)))
      .returning();

    return deleted ?? null;
  }

  // Primary Database Identity Lookups (Primary DB Handle)
  /**
   * Finds user by id.
   * @param userId - Input parameter.
   */
  async findUserById(userId: string) {
    const [user] = await primaryDbHandle()
      .select()
      .from(users)
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .limit(1);

    return user ?? null;
  }

  /**
   * Finds user by email.
   * @param email - Input parameter.
   */
  async findUserByEmail(email: string) {
    const [user] = await primaryDbHandle()
      .select()
      .from(users)
      .where(and(eq(users.email, email.trim().toLowerCase()), isNull(users.deletedAt)))
      .limit(1);

    return user ?? null;
  }

  /**
   * Finds users by ids.
   * @param userIds - Input parameter.
   */
  async findUsersByIds(userIds: string[]) {
    if (!userIds.length) return [];
    return primaryDbHandle()
      .select()
      .from(users)
      .where(and(inArray(users.id, userIds), isNull(users.deletedAt)));
  }

  /**
   * Creates managed user.
   * @param data - Input parameter.
   */
  async createManagedUser(data: {
    email: string;
    name?: string;
    firstName?: string;
    lastName?: string;
    authMethod?: 'SCIM' | 'SSO' | 'PASSWORD';
    status?: 'ACTIVE' | 'PENDING_VERIFICATION';
  }) {
    const first =
      data.firstName ?? (data.name ? data.name.split(' ')[0] : data.email.split('@')[0])!;
    const last =
      data.lastName ?? (data.name ? data.name.split(' ').slice(1).join(' ') || 'User' : 'User');

    const [created] = await primaryDbHandle()
      .insert(users)
      .values({
        email: data.email.trim().toLowerCase(),
        firstName: first,
        lastName: last,
        passwordHash: null,
        status: data.status ?? 'ACTIVE',
        authMethod: data.authMethod ?? 'SCIM',
        emailVerifiedAt: new Date(),
      })
      .returning();

    return created!;
  }

  /**
   * Updates user display name.
   * @param userId - Input parameter.
   * @param name - Input parameter.
   */
  async updateUserDisplayName(userId: string, name: string) {
    const parts = name.trim().split(/\s+/);
    const firstName = parts[0] ?? name;
    const lastName = parts.slice(1).join(' ') || 'User';

    const [updated] = await primaryDbHandle()
      .update(users)
      .set({
        firstName,
        lastName,
        updatedAt: new Date(),
      })
      .where(eq(users.id, userId))
      .returning();

    return updated ?? null;
  }
}

export const scimRepo = new ScimRepository();
