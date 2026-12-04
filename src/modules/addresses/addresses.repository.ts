import { and, desc, eq, getTableColumns, isNull, sql } from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import { addresses, type Address, type NewAddress } from '@/db/schema/index';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { assertTenantScope, primaryDbHandle, tenantDb } from '@/db/tenancy/context';
import { AppError } from '@/lib/errors';
import { mergeDefined } from '@/lib/merge-defined';
import {
  enforceProposedResource,
  resourceActionFlag,
  resourcePolicyWhere,
} from '@/modules/pbac/pbac.resource-scope';

import { normalizeAddressResource } from './addresses.policy';

export interface OwnerScope {
  ownerType: 'USER' | 'TENANT' | 'MEMBER';
  ownerId: string;
  tenantId?: string | null;
}

async function addressActionColumns(scope: OwnerScope) {
  if (!scope.tenantId) return { canUpdate: sql<boolean>`true`, canDelete: sql<boolean>`true` };
  const columns = getTableColumns(addresses);
  const member = scope.ownerType === 'MEMBER';
  return {
    canUpdate: await resourceActionFlag(
      scope.tenantId,
      'addresses',
      'update',
      columns,
      member ? 'member-addresses:update' : 'addresses:write',
    ),
    canDelete: await resourceActionFlag(
      scope.tenantId,
      'addresses',
      'delete',
      columns,
      member ? 'member-addresses:update' : 'addresses:delete',
    ),
  };
}

function resolveAddressExecutor(
  scope?: OwnerScope,
  tenantId?: string | null,
  executor?: DbExecutor,
): DbExecutor {
  if (executor) return executor;
  const tid = scope?.tenantId ?? tenantId;
  if (tid) {
    assertTenantScope(tid);
    return tenantDb();
  }
  if (scope?.ownerType === 'TENANT' || scope?.ownerType === 'MEMBER') {
    return tenantDb();
  }
  return primaryDbHandle();
}

/**
 * Finds many by owner.
 * @param scope - Input parameter.
 * @param executor - Input parameter.
 */
export async function findManyByOwner(
  scope: OwnerScope,
  executor?: DbExecutor,
): Promise<Address[]> {
  const exec = resolveAddressExecutor(scope, undefined, executor);
  const conditions = [
    eq(addresses.ownerType, scope.ownerType),
    eq(addresses.ownerId, scope.ownerId),
    isNull(addresses.deletedAt),
  ];

  if (scope.tenantId) {
    conditions.push(eq(addresses.tenantId, scope.tenantId));
    conditions.push(
      (await resourcePolicyWhere(scope.tenantId, 'addresses', getTableColumns(addresses))) ??
        sql`true`,
    );
  } else if (scope.tenantId === null) {
    conditions.push(isNull(addresses.tenantId));
  }

  return exec
    .select({ ...getTableColumns(addresses), ...(await addressActionColumns(scope)) })
    .from(addresses)
    .where(and(...conditions))
    .orderBy(desc(addresses.isDefault), desc(addresses.createdAt));
}

/**
 * Finds by id.
 * @param id - Input parameter.
 * @param scope - Input parameter.
 * @param executor - Input parameter.
 */
export async function findById(
  id: string,
  scope: OwnerScope,
  executor?: DbExecutor,
): Promise<Address | null> {
  const exec = resolveAddressExecutor(scope, undefined, executor);
  const conditions = [
    eq(addresses.id, id),
    eq(addresses.ownerType, scope.ownerType),
    eq(addresses.ownerId, scope.ownerId),
    isNull(addresses.deletedAt),
  ];

  if (scope.tenantId) {
    conditions.push(eq(addresses.tenantId, scope.tenantId));
    conditions.push(
      (await resourcePolicyWhere(scope.tenantId, 'addresses', getTableColumns(addresses))) ??
        sql`true`,
    );
  } else if (scope.tenantId === null) {
    conditions.push(isNull(addresses.tenantId));
  }

  const [record] = await exec
    .select({ ...getTableColumns(addresses), ...(await addressActionColumns(scope)) })
    .from(addresses)
    .where(and(...conditions))
    .limit(1);

  return record ?? null;
}

/**
 * Creates address.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function createAddress(
  data: NewAddress,
  executor?: DbExecutor,
  actorUserId?: string,
): Promise<Address> {
  const exec = resolveAddressExecutor(undefined, data.tenantId, executor);
  const payload: NewAddress = {
    ...data,
    createdByMemberId: await resolveActorMemberId(data.tenantId, actorUserId, exec),
    updatedByMemberId: await resolveActorMemberId(data.tenantId, actorUserId, exec),
    ...(data.ownerType === 'USER' && data.userId === undefined ? { userId: data.ownerId } : {}),
    ...(data.ownerType === 'MEMBER' && data.memberId === undefined
      ? { memberId: data.ownerId }
      : {}),
  };
  if (data.tenantId) await enforceProposedResource('addresses', normalizeAddressResource(payload));
  const [created] = await exec.insert(addresses).values(payload).returning();
  if (!created) {
    throw new Error('Failed to insert address');
  }
  return created;
}

/**
 * Updates address.
 * @param id - Input parameter.
 * @param scope - Input parameter.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 * @param actorUserId - Input parameter.
 */
export async function updateAddress(
  id: string,
  scope: OwnerScope,
  data: Partial<NewAddress>,
  executor?: DbExecutor,
  actorUserId?: string,
): Promise<Address | null> {
  const exec = resolveAddressExecutor(scope, data.tenantId, executor);
  if (scope.tenantId) {
    const existing = await findById(id, scope, exec);
    if (!existing) return null;
    await enforceProposedResource(
      'addresses',
      normalizeAddressResource({ ...mergeDefined(existing, data), tenantId: existing.tenantId }),
    );
  }
  const conditions = [
    eq(addresses.id, id),
    eq(addresses.ownerType, scope.ownerType),
    eq(addresses.ownerId, scope.ownerId),
    isNull(addresses.deletedAt),
  ];
  if (scope.tenantId) {
    conditions.push(eq(addresses.tenantId, scope.tenantId));
  } else if (scope.tenantId === null) {
    conditions.push(isNull(addresses.tenantId));
  }

  const [updated] = await exec
    .update(addresses)
    .set({
      ...data,
      createdByMemberId: undefined,
      updatedByMemberId:
        actorUserId === undefined
          ? undefined
          : await resolveActorMemberId(scope.tenantId, actorUserId, exec),
      tenantId: undefined,
      ownerType: undefined,
      ownerId: undefined,
      userId: undefined,
      memberId: undefined,
      updatedAt: new Date(),
    })
    .where(and(...conditions))
    .returning();

  return updated ?? null;
}

/**
 * Clears default for owner and type.
 * @param scope - Input parameter.
 * @param type - Input parameter.
 * @param executor - Input parameter.
 */
export async function clearDefaultForOwnerAndType(
  scope: OwnerScope,
  type: (typeof addresses.$inferSelect)['type'],
  executor?: DbExecutor,
): Promise<void> {
  const exec = resolveAddressExecutor(scope, undefined, executor);
  const conditions = [
    eq(addresses.ownerType, scope.ownerType),
    eq(addresses.ownerId, scope.ownerId),
    eq(addresses.type, type),
    eq(addresses.isDefault, true),
    isNull(addresses.deletedAt),
  ];

  if (scope.tenantId) {
    conditions.push(eq(addresses.tenantId, scope.tenantId));
  } else if (scope.tenantId === null) {
    conditions.push(isNull(addresses.tenantId));
  }

  const existing = await exec
    .select({ id: addresses.id })
    .from(addresses)
    .where(and(...conditions))
    .limit(1);
  if (scope.tenantId)
    conditions.push(
      (await resourcePolicyWhere(scope.tenantId, 'addresses', getTableColumns(addresses))) ??
        sql`true`,
    );
  const cleared = await exec
    .update(addresses)
    .set({ isDefault: false, updatedAt: new Date() })
    .where(and(...conditions))
    .returning({ id: addresses.id });
  if (existing.length > 0 && cleared.length === 0)
    throw AppError.forbidden('Default address is outside the allowed workspace policy');
}

/**
 * Handles soft delete address.
 * @param id - Input parameter.
 * @param scope - Input parameter.
 * @param executor - Input parameter.
 */
export async function softDeleteAddress(
  id: string,
  scope: OwnerScope,
  executor?: DbExecutor,
): Promise<Address | null> {
  const exec = resolveAddressExecutor(scope, undefined, executor);
  const conditions = [
    eq(addresses.id, id),
    eq(addresses.ownerType, scope.ownerType),
    eq(addresses.ownerId, scope.ownerId),
    isNull(addresses.deletedAt),
  ];
  if (scope.tenantId) {
    conditions.push(eq(addresses.tenantId, scope.tenantId));
    conditions.push(
      (await resourcePolicyWhere(scope.tenantId, 'addresses', getTableColumns(addresses))) ??
        sql`true`,
    );
  } else if (scope.tenantId === null) {
    conditions.push(isNull(addresses.tenantId));
  }

  const [deleted] = await exec
    .update(addresses)
    .set({ deletedAt: new Date(), updatedAt: new Date(), isDefault: false })
    .where(and(...conditions))
    .returning();

  return deleted ?? null;
}

export const addressRepo = {
  findManyByOwner,
  findById,
  createAddress,
  updateAddress,
  clearDefaultForOwnerAndType,
  softDeleteAddress,
};
