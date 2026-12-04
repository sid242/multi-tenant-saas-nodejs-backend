import { and, desc, eq, getTableColumns, sql } from 'drizzle-orm';

import {
  platformWhatsAppAccountRegistry,
  whatsAppBusinessAccounts,
  whatsAppPhoneNumbers,
  type NewPlatformWhatsAppAccountRegistryRecord,
  type NewWhatsAppBusinessAccountRecord,
  type NewWhatsAppPhoneNumberRecord,
  type WhatsAppBusinessAccountRecord,
  type WhatsAppPhoneNumberRecord,
} from '@/db/schema';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { primaryDbHandle, tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults, validateOrgScope } from '@/db/tenancy/org-scope';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import { mergeDefined } from '@/lib/merge-defined';
import {
  enforceProposedResource,
  resourceActionFlag,
  resourcePolicyWhere,
} from '@/modules/pbac/pbac.resource-scope';

import { WHATSAPP_PERMISSIONS as P } from '../whatsapp.permissions';

/**
 * Handles account policy where.
 * @param tenantId - Input parameter.
 * @param actionOverride - Input parameter.
 */
export async function accountPolicyWhere(tenantId: string, actionOverride?: 'read') {
  return resourcePolicyWhere(
    tenantId,
    'whatsapp-accounts',
    getTableColumns(whatsAppBusinessAccounts),
    actionOverride,
  );
}
async function phonePolicyWhere(tenantId: string, actionOverride?: 'read') {
  const scope = await accountPolicyWhere(tenantId, actionOverride);
  return sql`EXISTS (SELECT 1 FROM ${whatsAppBusinessAccounts} WHERE ${whatsAppBusinessAccounts.tenantId} = ${whatsAppPhoneNumbers.tenantId} AND ${whatsAppBusinessAccounts.id} = ${whatsAppPhoneNumbers.businessAccountId} ${scope ? sql`AND ${scope}` : sql``})`;
}
/**
 * Handles account actions.
 * @param tenantId - Input parameter.
 * @param permission - Input parameter.
 */
export async function accountActions(tenantId: string, permission: string = P.ACCOUNT_MANAGE) {
  return {
    canManage: await resourceActionFlag(
      tenantId,
      'whatsapp-accounts',
      'update',
      getTableColumns(whatsAppBusinessAccounts),
      permission,
    ),
  };
}
async function phoneActions(tenantId: string) {
  const { canManage } = await accountActions(tenantId, P.PHONE_NUMBER_MANAGE);
  return {
    canManage: sql<boolean>`EXISTS (SELECT 1 FROM ${whatsAppBusinessAccounts} WHERE ${whatsAppBusinessAccounts.tenantId} = ${whatsAppPhoneNumbers.tenantId} AND ${whatsAppBusinessAccounts.id} = ${whatsAppPhoneNumbers.businessAccountId} AND ${canManage})`,
  };
}

/**
 * Finds account by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function findAccountById(tenantId: string, id: string) {
  const [record] = await tenantDb()
    .select()
    .from(whatsAppBusinessAccounts)
    .where(
      and(
        eq(whatsAppBusinessAccounts.tenantId, tenantId),
        eq(whatsAppBusinessAccounts.id, id),
        await accountPolicyWhere(tenantId),
      ),
    )
    .limit(1);
  return record;
}

export type { WhatsAppBusinessAccountRecord, WhatsAppPhoneNumberRecord };

/**
 * Finds account by tenant id.
 * @param tenantId - Input parameter.
 */
export async function findAccountByTenantId(
  tenantId: string,
): Promise<(WhatsAppBusinessAccountRecord & { canManage?: boolean }) | undefined> {
  const [account] = await tenantDb()
    .select({ ...getTableColumns(whatsAppBusinessAccounts), ...(await accountActions(tenantId)) })
    .from(whatsAppBusinessAccounts)
    .where(and(eq(whatsAppBusinessAccounts.tenantId, tenantId), await accountPolicyWhere(tenantId)))
    .limit(1);
  return account;
}

/**
 * Finds account by waba id.
 * @param tenantId - Input parameter.
 * @param wabaId - Input parameter.
 */
export async function findAccountByWabaId(
  tenantId: string,
  wabaId: string,
): Promise<WhatsAppBusinessAccountRecord | undefined> {
  const [account] = await tenantDb()
    .select()
    .from(whatsAppBusinessAccounts)
    .where(
      and(
        eq(whatsAppBusinessAccounts.tenantId, tenantId),
        eq(whatsAppBusinessAccounts.wabaId, wabaId),
        await accountPolicyWhere(tenantId),
      ),
    )
    .limit(1);
  return account;
}

/**
 * Creates or update account.
 * @param data - Input parameter.
 */
export async function createOrUpdateAccount(
  data: NewWhatsAppBusinessAccountRecord,
): Promise<WhatsAppBusinessAccountRecord> {
  const [existing] = await tenantDb()
    .select()
    .from(whatsAppBusinessAccounts)
    .where(
      and(
        eq(whatsAppBusinessAccounts.tenantId, data.tenantId),
        eq(whatsAppBusinessAccounts.wabaId, data.wabaId),
      ),
    )
    .limit(1);
  const connectedByMemberId = await resolveActorMemberId(
    data.tenantId,
    data.connectedBy,
    tenantDb(),
  );
  const defaults = await memberOrgDefaults(
    data.tenantId,
    data.connectedBy ?? undefined,
    tenantDb(),
  );
  const scope = {
    departmentId:
      data.departmentId === undefined
        ? (existing?.departmentId ?? (existing ? null : defaults.departmentId))
        : data.departmentId,
    shiftId:
      data.shiftId === undefined
        ? (existing?.shiftId ?? (existing ? null : defaults.shiftId))
        : data.shiftId,
  };
  await validateOrgScope(data.tenantId, scope, tenantDb());
  const payload = {
    ...data,
    ...scope,
    createdByMemberId: existing ? existing.createdByMemberId : connectedByMemberId,
    updatedByMemberId:
      data.connectedBy === undefined ? (existing?.updatedByMemberId ?? null) : connectedByMemberId,
    connectedByMemberId:
      data.connectedBy === undefined
        ? (existing?.connectedByMemberId ?? null)
        : connectedByMemberId,
  };
  if (existing) {
    await enforceProposedResource('whatsapp-accounts', existing);
    await enforceProposedResource('whatsapp-accounts', {
      ...mergeDefined(existing, payload),
      id: existing.id,
      tenantId: existing.tenantId,
      wabaId: existing.wabaId,
    });
    const [updated] = await tenantDb()
      .update(whatsAppBusinessAccounts)
      .set({
        ...payload,
        id: undefined,
        tenantId: undefined,
        wabaId: undefined,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(whatsAppBusinessAccounts.id, existing.id),
          eq(whatsAppBusinessAccounts.tenantId, data.tenantId),
          await accountPolicyWhere(data.tenantId),
        ),
      )
      .returning();
    return updated!;
  }
  await enforceProposedResource('whatsapp-accounts', payload);

  const [created] = await tenantDb().insert(whatsAppBusinessAccounts).values(payload).returning();
  return created!;
}

/**
 * Disconnects account.
 * @param tenantId - Input parameter.
 * @param accountId - Input parameter.
 */
export async function disconnectAccount(
  tenantId: string,
  accountId: string,
): Promise<WhatsAppBusinessAccountRecord | undefined> {
  const existing = await assertDisconnectAllowed(tenantId, accountId);
  if (!existing) return undefined;
  const [updated] = await tenantDb()
    .update(whatsAppBusinessAccounts)
    .set({
      connectionStatus: 'DISCONNECTED',
      encryptedAccessToken: '',
      tokenExpiresAt: null,
      disconnectedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(whatsAppBusinessAccounts.id, accountId),
        eq(whatsAppBusinessAccounts.tenantId, tenantId),
        await accountPolicyWhere(tenantId),
      ),
    )
    .returning();

  if (updated) {
    await primaryDbHandle()
      .update(platformWhatsAppAccountRegistry)
      .set({
        connectionStatus: 'DISCONNECTED',
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(platformWhatsAppAccountRegistry.tenantId, tenantId),
          eq(platformWhatsAppAccountRegistry.wabaId, updated.wabaId),
        ),
      );
  }

  return updated;
}

/**
 * Asserts disconnect allowed.
 * @param tenantId - Input parameter.
 * @param accountId - Input parameter.
 */
export async function assertDisconnectAllowed(tenantId: string, accountId: string) {
  const account = await findAccountById(tenantId, accountId);
  if (account)
    await enforceProposedResource('whatsapp-accounts', {
      ...account,
      connectionStatus: 'DISCONNECTED',
    });
  return account;
}

/**
 * Lists phone numbers.
 * @param tenantId - Input parameter.
 * @param businessAccountId - Input parameter.
 * @param readOnly - Input parameter.
 */
export async function listPhoneNumbers(
  tenantId: string,
  businessAccountId?: string,
  readOnly = false,
): Promise<WhatsAppPhoneNumberRecord[]> {
  const conditions = [eq(whatsAppPhoneNumbers.tenantId, tenantId)];
  if (businessAccountId) {
    conditions.push(eq(whatsAppPhoneNumbers.businessAccountId, businessAccountId));
  }

  return tenantDb()
    .select({ ...getTableColumns(whatsAppPhoneNumbers), ...(await phoneActions(tenantId)) })
    .from(whatsAppPhoneNumbers)
    .where(and(...conditions, await phonePolicyWhere(tenantId, readOnly ? 'read' : undefined)))
    .orderBy(desc(whatsAppPhoneNumbers.createdAt));
}

/**
 * Finds phone number by id.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function findPhoneNumberById(
  tenantId: string,
  id: string,
): Promise<WhatsAppPhoneNumberRecord | undefined> {
  const [record] = await tenantDb()
    .select()
    .from(whatsAppPhoneNumbers)
    .where(
      and(
        eq(whatsAppPhoneNumbers.id, id),
        eq(whatsAppPhoneNumbers.tenantId, tenantId),
        await phonePolicyWhere(tenantId),
      ),
    )
    .limit(1);
  return record;
}

/**
 * Finds phone number by provider id.
 * @param tenantId - Input parameter.
 * @param phoneNumberId - Input parameter.
 */
export async function findPhoneNumberByProviderId(
  tenantId: string,
  phoneNumberId: string,
): Promise<WhatsAppPhoneNumberRecord | undefined> {
  const [record] = await tenantDb()
    .select()
    .from(whatsAppPhoneNumbers)
    .where(
      and(
        eq(whatsAppPhoneNumbers.phoneNumberId, phoneNumberId),
        eq(whatsAppPhoneNumbers.tenantId, tenantId),
        await phonePolicyWhere(tenantId),
      ),
    )
    .limit(1);
  return record;
}

/**
 * Upserts phone number.
 * @param data - Input parameter.
 */
export async function upsertPhoneNumber(
  data: NewWhatsAppPhoneNumberRecord,
): Promise<WhatsAppPhoneNumberRecord> {
  const parent = await findAccountById(data.tenantId, data.businessAccountId);
  if (!parent) throw AppError.badRequest('Business account is unavailable');
  const [existing] = await tenantDb()
    .select()
    .from(whatsAppPhoneNumbers)
    .where(
      and(
        eq(whatsAppPhoneNumbers.tenantId, data.tenantId),
        eq(whatsAppPhoneNumbers.phoneNumberId, data.phoneNumberId),
      ),
    )
    .limit(1);

  if (existing) {
    if (existing.businessAccountId !== data.businessAccountId)
      throw AppError.badRequest('Phone number belongs to another account');
    const [updated] = await tenantDb()
      .update(whatsAppPhoneNumbers)
      .set({
        displayPhoneNumber: data.displayPhoneNumber,
        verifiedName: data.verifiedName,
        qualityRating: data.qualityRating,
        messagingLimit: data.messagingLimit,
        registrationStatus: data.registrationStatus,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(whatsAppPhoneNumbers.id, existing.id),
          eq(whatsAppPhoneNumbers.tenantId, data.tenantId),
          await phonePolicyWhere(data.tenantId),
        ),
      )
      .returning();
    return updated!;
  }

  const [created] = await tenantDb().insert(whatsAppPhoneNumbers).values(data).returning();
  return created!;
}

/**
 * Sets default phone number.
 * @param tenantId - Input parameter.
 * @param phoneNumberId - Input parameter.
 */
export async function setDefaultPhoneNumber(
  tenantId: string,
  phoneNumberId: string,
): Promise<void> {
  await withTenantTransaction(tenantId, async (tx) => {
    await tx
      .select({ id: whatsAppPhoneNumbers.id })
      .from(whatsAppPhoneNumbers)
      .where(eq(whatsAppPhoneNumbers.tenantId, tenantId))
      .for('update');
    const scope = await phonePolicyWhere(tenantId);
    const target = await findPhoneNumberByProviderId(tenantId, phoneNumberId);
    if (!target) throw AppError.notFound('Phone number not found');
    const [hiddenDefault] = await tx
      .select({ id: whatsAppPhoneNumbers.id })
      .from(whatsAppPhoneNumbers)
      .where(
        and(
          eq(whatsAppPhoneNumbers.tenantId, tenantId),
          eq(whatsAppPhoneNumbers.isDefault, true),
          sql`NOT (${scope})`,
        ),
      )
      .limit(1);
    if (hiddenDefault)
      throw AppError.forbidden(
        'The current default number cannot be changed with your permissions',
      );
    await tx
      .update(whatsAppPhoneNumbers)
      .set({ isDefault: false, updatedAt: new Date() })
      .where(
        and(
          eq(whatsAppPhoneNumbers.tenantId, tenantId),
          eq(whatsAppPhoneNumbers.isDefault, true),
          scope,
        ),
      );
    await tx
      .update(whatsAppPhoneNumbers)
      .set({ isDefault: true, updatedAt: new Date() })
      .where(
        and(
          eq(whatsAppPhoneNumbers.tenantId, tenantId),
          eq(whatsAppPhoneNumbers.phoneNumberId, phoneNumberId),
          scope,
        ),
      );
  });
}

/**
 * Updates phone number status.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param isEnabled - Input parameter.
 */
export async function updatePhoneNumberStatus(
  tenantId: string,
  id: string,
  isEnabled: boolean,
): Promise<WhatsAppPhoneNumberRecord | undefined> {
  const [updated] = await tenantDb()
    .update(whatsAppPhoneNumbers)
    .set({ isEnabled, updatedAt: new Date() })
    .where(
      and(
        eq(whatsAppPhoneNumbers.id, id),
        eq(whatsAppPhoneNumbers.tenantId, tenantId),
        await phonePolicyWhere(tenantId),
      ),
    )
    .returning();
  return updated;
}

// Central Platform Registry Queries (Primary DB)
/**
 * Registers platform account.
 * @param data - Input parameter.
 */
export async function registerPlatformAccount(
  data: NewPlatformWhatsAppAccountRegistryRecord,
): Promise<void> {
  const [existing] = await primaryDbHandle()
    .select()
    .from(platformWhatsAppAccountRegistry)
    .where(eq(platformWhatsAppAccountRegistry.phoneNumberId, data.phoneNumberId))
    .limit(1);

  if (existing) {
    if (existing.tenantId !== data.tenantId && existing.connectionStatus === 'CONNECTED') {
      throw AppError.conflict(
        `WhatsApp Phone Number ID ${data.phoneNumberId} is already connected to another tenant. The current owner must disconnect it first.`,
        { code: 'WHATSAPP_PHONE_ALREADY_REGISTERED' },
      );
    }

    await primaryDbHandle()
      .update(platformWhatsAppAccountRegistry)
      .set({
        tenantId: data.tenantId,
        wabaId: data.wabaId,
        databaseRoutingKey: data.databaseRoutingKey,
        connectionStatus: data.connectionStatus,
        updatedAt: new Date(),
      })
      .where(eq(platformWhatsAppAccountRegistry.id, existing.id));
  } else {
    await primaryDbHandle().insert(platformWhatsAppAccountRegistry).values(data);
  }
}

/**
 * Resolves tenant by phone number id.
 * @param phoneNumberId - Input parameter.
 */
export async function resolveTenantByPhoneNumberId(phoneNumberId: string): Promise<
  | {
      tenantId: string;
      wabaId: string;
      connectionStatus: string;
      databaseRoutingKey?: string | null;
    }
  | undefined
> {
  const [record] = await primaryDbHandle()
    .select({
      tenantId: platformWhatsAppAccountRegistry.tenantId,
      wabaId: platformWhatsAppAccountRegistry.wabaId,
      connectionStatus: platformWhatsAppAccountRegistry.connectionStatus,
      databaseRoutingKey: platformWhatsAppAccountRegistry.databaseRoutingKey,
    })
    .from(platformWhatsAppAccountRegistry)
    .where(eq(platformWhatsAppAccountRegistry.phoneNumberId, phoneNumberId))
    .limit(1);

  return record;
}

/**
 * Resolves tenant by waba id.
 * @param wabaId - Input parameter.
 */
export async function resolveTenantByWabaId(wabaId: string): Promise<
  | {
      tenantId: string;
      wabaId: string;
      connectionStatus: string;
      databaseRoutingKey?: string | null;
    }
  | undefined
> {
  const [record] = await primaryDbHandle()
    .select({
      tenantId: platformWhatsAppAccountRegistry.tenantId,
      wabaId: platformWhatsAppAccountRegistry.wabaId,
      connectionStatus: platformWhatsAppAccountRegistry.connectionStatus,
      databaseRoutingKey: platformWhatsAppAccountRegistry.databaseRoutingKey,
    })
    .from(platformWhatsAppAccountRegistry)
    .where(eq(platformWhatsAppAccountRegistry.wabaId, wabaId))
    .limit(1);

  return record;
}
