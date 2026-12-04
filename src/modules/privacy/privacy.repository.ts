import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  notInArray,
  or,
  sql,
} from 'drizzle-orm';

import type { Database, DbExecutor } from '@/config/db';
import { env } from '@/config/env';
import * as schema from '@/db/schema';
import {
  accountDeletionRequests,
  consentRecords,
  dataExportRequests,
  legalDocuments,
  tenantLegalHolds,
  tenants,
  tenantTombstones,
  users,
} from '@/db/schema';
import { platformDb } from '@/db/tenancy/context';
import { closeDedicatedPool, getTenantDb } from '@/db/tenancy/tenant-db';
import { TENANT_TABLES } from '@/db/tenancy/tenant-tables';
import { AppError } from '@/lib/errors';
import { deleteObject } from '@/lib/s3';
import { forEachConcurrent } from '@/lib/utils';

/**
 * Creates data export request.
 * @param data - Input parameter.
 */
export async function createDataExportRequest(data: {
  userId: string;
  tenantId?: string | null;
  scope: 'USER' | 'TENANT';
  status?: 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';
}) {
  const [created] = await platformDb()
    .insert(dataExportRequests)
    .values({
      userId: data.userId,
      tenantId: data.tenantId ?? null,
      scope: data.scope,
      status: data.status ?? 'PENDING',
    })
    .returning();
  return created;
}

/**
 * Retrieves data export by id.
 * @param id - Input parameter.
 */
export async function getDataExportById(id: string) {
  const [found] = await platformDb()
    .select()
    .from(dataExportRequests)
    .where(eq(dataExportRequests.id, id))
    .limit(1);
  return found ?? null;
}

/**
 * Retrieves recent user data export.
 * @param userId - Input parameter.
 * @param hoursAgo - Input parameter.
 */
export async function getRecentUserDataExport(userId: string, hoursAgo = 24) {
  const cutoff = new Date(Date.now() - hoursAgo * 3600 * 1000);
  const [found] = await platformDb()
    .select()
    .from(dataExportRequests)
    .where(
      and(
        eq(dataExportRequests.userId, userId),
        eq(dataExportRequests.scope, 'USER'),
        sql`${dataExportRequests.createdAt} >= ${cutoff}`,
      ),
    )
    .orderBy(desc(dataExportRequests.createdAt))
    .limit(1);
  return found ?? null;
}

/**
 * Lists user data exports.
 * @param userId - Input parameter.
 */
export async function listUserDataExports(userId: string) {
  return platformDb()
    .select()
    .from(dataExportRequests)
    .where(and(eq(dataExportRequests.userId, userId), eq(dataExportRequests.scope, 'USER')))
    .orderBy(desc(dataExportRequests.createdAt))
    .limit(20);
}

/**
 * Lists tenant data exports.
 * @param tenantId - Input parameter.
 */
export async function listTenantDataExports(tenantId: string) {
  return platformDb()
    .select()
    .from(dataExportRequests)
    .where(and(eq(dataExportRequests.tenantId, tenantId), eq(dataExportRequests.scope, 'TENANT')))
    .orderBy(desc(dataExportRequests.createdAt))
    .limit(20);
}

/**
 * Updates data export request.
 * @param id - Input parameter.
 * @param data - Input parameter.
 */
export async function updateDataExportRequest(
  id: string,
  data: Partial<typeof dataExportRequests.$inferInsert>,
) {
  const [updated] = await platformDb()
    .update(dataExportRequests)
    .set(data)
    .where(eq(dataExportRequests.id, id))
    .returning();
  return updated;
}

// Account Deletion Requests
/**
 * Creates account deletion request.
 * @param data - Input parameter.
 */
export async function createAccountDeletionRequest(data: {
  userId: string;
  reason?: string;
  cancellationSecretHash?: string;
  graceEndsAt: Date;
}) {
  const [created] = await platformDb()
    .insert(accountDeletionRequests)
    .values({
      userId: data.userId,
      reason: data.reason,
      cancellationSecretHash: data.cancellationSecretHash,
      graceEndsAt: data.graceEndsAt,
      status: 'COOLING_PERIOD',
    })
    .returning();
  return created;
}

/**
 * Retrieves active account deletion request.
 * @param userId - Input parameter.
 */
export async function getActiveAccountDeletionRequest(userId: string) {
  const [found] = await platformDb()
    .select()
    .from(accountDeletionRequests)
    .where(
      and(
        eq(accountDeletionRequests.userId, userId),
        eq(accountDeletionRequests.status, 'COOLING_PERIOD'),
      ),
    )
    .orderBy(desc(accountDeletionRequests.requestedAt))
    .limit(1);
  return found ?? null;
}

/**
 * Cancels account deletion request.
 * @param id - Input parameter.
 */
export async function cancelAccountDeletionRequest(id: string) {
  const [updated] = await platformDb()
    .update(accountDeletionRequests)
    .set({
      status: 'CANCELED',
      canceledAt: new Date(),
    })
    .where(eq(accountDeletionRequests.id, id))
    .returning();
  return updated;
}

/** Retrieves expired cooling period requests. */
export async function getExpiredCoolingPeriodRequests() {
  const now = new Date();
  return platformDb()
    .select()
    .from(accountDeletionRequests)
    .where(
      and(
        eq(accountDeletionRequests.status, 'COOLING_PERIOD'),
        lte(accountDeletionRequests.graceEndsAt, now),
      ),
    );
}

/**
 * Handles mark account deletion anonymized.
 * @param id - Input parameter.
 */
export async function markAccountDeletionAnonymized(id: string) {
  const [updated] = await platformDb()
    .update(accountDeletionRequests)
    .set({
      status: 'ANONYMIZED',
      completedAt: new Date(),
    })
    .where(eq(accountDeletionRequests.id, id))
    .returning();
  return updated;
}

// Check sole ownership across active tenants
/**
 * Retrieves user sole owner tenants.
 * @param userId - Input parameter.
 */
export async function getUserSoleOwnerTenants(userId: string) {
  const ownerMemberships = await platformDb()
    .select({
      memberId: schema.tenantMembers.id,
      tenantId: schema.tenantMembers.tenantId,
      tenantName: tenants.name,
      tenantSlug: tenants.slug,
    })
    .from(schema.tenantMembers)
    .innerJoin(
      schema.tenantMemberRoles,
      eq(schema.tenantMembers.id, schema.tenantMemberRoles.memberId),
    )
    .innerJoin(schema.roles, eq(schema.tenantMemberRoles.roleId, schema.roles.id))
    .innerJoin(tenants, eq(schema.tenantMembers.tenantId, tenants.id))
    .where(
      and(
        eq(schema.tenantMembers.userId, userId),
        eq(schema.tenantMembers.status, 'ACTIVE'),
        eq(schema.roles.code, 'OWNER'),
        eq(schema.roles.isSystem, true),
        eq(schema.roles.scope, 'TENANT'),
        isNull(schema.roles.tenantId),
        isNull(tenants.deletedAt),
      ),
    );

  const soleOwnerTenants: { id: string; name: string; slug: string }[] = [];

  for (const m of ownerMemberships) {
    const [result] = await platformDb()
      .select({ count: sql<number>`count(distinct ${schema.tenantMembers.id})::int` })
      .from(schema.tenantMembers)
      .innerJoin(
        schema.tenantMemberRoles,
        eq(schema.tenantMembers.id, schema.tenantMemberRoles.memberId),
      )
      .innerJoin(schema.roles, eq(schema.tenantMemberRoles.roleId, schema.roles.id))
      .where(
        and(
          eq(schema.tenantMembers.tenantId, m.tenantId),
          eq(schema.tenantMembers.status, 'ACTIVE'),
          eq(schema.roles.code, 'OWNER'),
          eq(schema.roles.isSystem, true),
          eq(schema.roles.scope, 'TENANT'),
          isNull(schema.roles.tenantId),
        ),
      );

    const ownerCount = Number(result?.count ?? 0);
    if (ownerCount <= 1) {
      soleOwnerTenants.push({ id: m.tenantId, name: m.tenantName, slug: m.tenantSlug });
    }
  }

  return soleOwnerTenants;
}

/**
 * Serializes privacy hold and erasure operations per tenant using a transaction-scoped
 * 64-bit PostgreSQL advisory lock.
 */
export async function acquireTenantPrivacyLock(executor: DbExecutor, tenantId: string) {
  const lockKey = `privacy:tenant:${tenantId}`;
  await executor.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`);
}

/**
 * Retrieves user membership tenant ids.
 * @param userId - Input parameter.
 */
export async function getUserMembershipTenantIds(userId: string): Promise<string[]> {
  const rows = await platformDb()
    .select({ tenantId: schema.tenantMembers.tenantId })
    .from(schema.tenantMembers)
    .where(eq(schema.tenantMembers.userId, userId));
  return [...new Set(rows.map((r) => r.tenantId))].sort();
}

/**
 * Retrieves user dedicated tenants.
 * @param userId - Input parameter.
 */
export async function getUserDedicatedTenants(userId: string) {
  const rows = await platformDb()
    .select({
      id: tenants.id,
      databaseMode: tenants.databaseMode,
      databaseKey: tenants.databaseKey,
      databaseSecretRef: tenants.databaseSecretRef,
      metadata: tenants.metadata,
    })
    .from(schema.tenantMembers)
    .innerJoin(tenants, eq(schema.tenantMembers.tenantId, tenants.id))
    .where(
      and(
        eq(schema.tenantMembers.userId, userId),
        eq(tenants.databaseMode, 'dedicated'),
        isNull(tenants.deletedAt),
      ),
    );
  const byId = new Map(rows.map((r) => [r.id, r]));
  return [...byId.values()];
}

async function scrubUserMembershipData(executor: DbExecutor, userId: string, now: Date) {
  const memberRows = await executor
    .select({ id: schema.tenantMembers.id })
    .from(schema.tenantMembers)
    .where(eq(schema.tenantMembers.userId, userId));
  const memberIds = memberRows.map((m) => m.id);

  if (memberIds.length > 0) {
    await executor
      .delete(schema.addresses)
      .where(
        and(inArray(schema.addresses.ownerId, memberIds), eq(schema.addresses.ownerType, 'MEMBER')),
      );
  }

  await executor
    .delete(schema.addresses)
    .where(and(eq(schema.addresses.ownerId, userId), eq(schema.addresses.ownerType, 'USER')));

  await executor
    .update(schema.tenantMembers)
    .set({
      status: 'SUSPENDED',
      deletedAt: now,
      tokenVersion: sql`${schema.tenantMembers.tokenVersion} + 1`,
      statusChangedAt: now,
      phone: null,
      workEmail: null,
      displayName: null,
      jobTitle: null,
      avatarUrl: null,
    })
    .where(eq(schema.tenantMembers.userId, userId));
}

async function scrubUserRecord(executor: DbExecutor, userId: string, now: Date) {
  const anonymizedEmail = `deleted+${userId}@invalid`;
  const [updatedUser] = await executor
    .update(users)
    .set({
      email: anonymizedEmail,
      firstName: 'Deleted',
      lastName: 'User',
      phoneNumber: null,
      avatarUrl: null,
      passwordHash: null,
      twoFactorSecret: null,
      twoFactorRecoveryCodes: null,
      status: 'DEACTIVATED',
      deletedAt: now,
      updatedAt: now,
    })
    .where(eq(users.id, userId))
    .returning();
  return updatedUser;
}

// Anonymize user profile & purge personal credentials across primary and dedicated fleet DBs
/**
 * Handles anonymize user.
 * @param userId - Input parameter.
 */
export async function anonymizeUser(userId: string) {
  const now = new Date();

  // 1. Invalidate sessions, verification tokens, push subscriptions, and preferences
  await platformDb().delete(schema.sessions).where(eq(schema.sessions.userId, userId));
  await platformDb()
    .delete(schema.verificationTokens)
    .where(eq(schema.verificationTokens.userId, userId));
  await platformDb()
    .delete(schema.pushSubscriptions)
    .where(eq(schema.pushSubscriptions.userId, userId));
  await platformDb()
    .delete(schema.notificationPreferences)
    .where(eq(schema.notificationPreferences.userId, userId));
  await platformDb()
    .delete(schema.userSsoIdentities)
    .where(eq(schema.userSsoIdentities.userId, userId));

  // 2. Scrub personal addresses and tenant memberships in dedicated tenant databases
  const dedicatedTenants = await getUserDedicatedTenants(userId);
  for (const tenant of dedicatedTenants) {
    const dedicatedDb = await getTenantDb({
      id: tenant.id,
      databaseMode: tenant.databaseMode,
      databaseKey: tenant.databaseKey,
      databaseSecretRef: tenant.databaseSecretRef,
      metadata: tenant.metadata as Record<string, unknown> | null,
    });
    await dedicatedDb.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenant.id}, true)`);
      await scrubUserMembershipData(tx, userId, now);
      await scrubUserRecord(tx, userId, now);
    });
  }

  // 3. Scrub personal addresses and memberships on primary DB
  await scrubUserMembershipData(platformDb(), userId, now);

  // 4. Anonymize primary user record
  return scrubUserRecord(platformDb(), userId, now);
}

// Tenant Closures & Tombstones
/**
 * Sets tenant closed.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 */
export async function setTenantClosed(
  tenantId: string,
  data: { closedAt: Date; purgeScheduledAt: Date; status: 'DEACTIVATED' | 'SUSPENDED' },
) {
  const [updated] = await platformDb()
    .update(tenants)
    .set({
      status: data.status,
      closedAt: data.closedAt,
      purgeScheduledAt: data.purgeScheduledAt,
    })
    .where(eq(tenants.id, tenantId))
    .returning();
  return updated;
}

/**
 * Cancels tenant closed.
 * @param tenantId - Input parameter.
 */
export async function cancelTenantClosed(tenantId: string) {
  const [updated] = await platformDb()
    .update(tenants)
    .set({
      status: 'ACTIVE',
      closedAt: null,
      purgeScheduledAt: null,
    })
    .where(eq(tenants.id, tenantId))
    .returning();
  return updated;
}

/** Retrieves tenants due for purge. */
export async function getTenantsDueForPurge() {
  const now = new Date();
  return platformDb()
    .select()
    .from(tenants)
    .where(and(lte(tenants.purgeScheduledAt, now), isNull(tenants.deletedAt)));
}

/**
 * Creates tenant tombstone.
 * @param data - Input parameter.
 */
export async function createTenantTombstone(data: {
  tenantId: string;
  slug: string;
  name: string;
  reason?: string;
  closedAt: Date;
  purgedAt?: Date;
  closedByUserId?: string;
}) {
  const [tombstone] = await platformDb()
    .insert(tenantTombstones)
    .values({
      tenantId: data.tenantId,
      slug: data.slug,
      name: data.name,
      reason:
        (data.reason as (typeof tenantTombstones.$inferInsert)['reason']) || 'REQUESTED_BY_OWNER',
      closedAt: data.closedAt,
      purgedAt: data.purgedAt ?? new Date(),
      closedByUserId: data.closedByUserId,
    })
    .returning();
  return tombstone;
}

// Legal Holds
/**
 * Handles place legal hold.
 * @param data - Input parameter.
 */
export async function placeLegalHold(data: {
  tenantId: string;
  reason: string;
  placedByStaffId: string;
}) {
  const [created] = await platformDb()
    .insert(tenantLegalHolds)
    .values({
      tenantId: data.tenantId,
      reason: data.reason,
      placedByStaffId: data.placedByStaffId,
    })
    .returning();
  return created;
}

/**
 * Handles release legal hold.
 * @param data - Input parameter.
 */
export async function releaseLegalHold(data: {
  id: string;
  releasedByStaffId: string;
  releaseReason?: string;
}) {
  const [updated] = await platformDb()
    .update(tenantLegalHolds)
    .set({
      releasedAt: new Date(),
      releasedByStaffId: data.releasedByStaffId,
      releaseReason: data.releaseReason,
    })
    .where(eq(tenantLegalHolds.id, data.id))
    .returning();
  return updated;
}

/**
 * Retrieves active legal hold.
 * @param tenantId - Input parameter.
 */
export async function getActiveLegalHold(tenantId: string) {
  const [found] = await platformDb()
    .select()
    .from(tenantLegalHolds)
    .where(and(eq(tenantLegalHolds.tenantId, tenantId), isNull(tenantLegalHolds.releasedAt)))
    .limit(1);
  return found ?? null;
}

/**
 * Lists legal holds.
 * @param tenantId - Input parameter.
 */
export async function listLegalHolds(tenantId?: string) {
  if (tenantId) {
    return platformDb()
      .select()
      .from(tenantLegalHolds)
      .where(eq(tenantLegalHolds.tenantId, tenantId))
      .orderBy(desc(tenantLegalHolds.placedAt));
  }
  return platformDb()
    .select()
    .from(tenantLegalHolds)
    .orderBy(desc(tenantLegalHolds.placedAt))
    .limit(100);
}

/**
 * Checks whether tenant under legal hold.
 * @param tenantId - Input parameter.
 */
export async function isTenantUnderLegalHold(tenantId: string): Promise<boolean> {
  const hold = await getActiveLegalHold(tenantId);
  return hold !== null;
}

/**
 * Handles does user belong to legal hold tenant.
 * @param userId - Input parameter.
 */
export async function doesUserBelongToLegalHoldTenant(userId: string): Promise<boolean> {
  const userMemberships = await platformDb()
    .select({ tenantId: schema.tenantMembers.tenantId })
    .from(schema.tenantMembers)
    .where(eq(schema.tenantMembers.userId, userId));

  for (const m of userMemberships) {
    if (await isTenantUnderLegalHold(m.tenantId)) {
      return true;
    }
  }
  return false;
}

// Consent Records & Legal Documents
/**
 * Records consent.
 * @param data - Input parameter.
 */
export async function recordConsent(data: {
  userId: string;
  tenantId?: string | null;
  type: 'TERMS' | 'PRIVACY' | 'MARKETING' | 'COOKIES';
  version: string;
  ip?: string;
  userAgent?: string;
}) {
  const [record] = await platformDb()
    .insert(consentRecords)
    .values({
      userId: data.userId,
      tenantId: data.tenantId ?? null,
      type: data.type,
      version: data.version,
      ip: data.ip,
      userAgent: data.userAgent,
    })
    .returning();

  if (data.type === 'TERMS') {
    await platformDb()
      .update(users)
      .set({
        termsAcceptedAt: new Date(),
        termsVersion: data.version,
      })
      .where(eq(users.id, data.userId));
  } else if (data.type === 'MARKETING') {
    await platformDb().update(users).set({ marketingOptIn: true }).where(eq(users.id, data.userId));
  }

  return record;
}

/**
 * Retrieves user consent records.
 * @param userId - Input parameter.
 */
export async function getUserConsentRecords(userId: string) {
  return platformDb()
    .select()
    .from(consentRecords)
    .where(eq(consentRecords.userId, userId))
    .orderBy(desc(consentRecords.acceptedAt));
}

/** Lists active legal documents. */
export async function listActiveLegalDocuments() {
  return platformDb()
    .select()
    .from(legalDocuments)
    .where(eq(legalDocuments.isActive, true))
    .orderBy(desc(legalDocuments.effectiveAt));
}

/**
 * Upserts legal document.
 * @param data - Input parameter.
 */
export async function upsertLegalDocument(data: {
  type: 'TERMS' | 'PRIVACY' | 'MARKETING' | 'COOKIES';
  version: string;
  title: string;
  url: string;
  contentSummary?: string;
  effectiveAt?: Date;
}) {
  const [doc] = await platformDb()
    .insert(legalDocuments)
    .values({
      type: data.type,
      version: data.version,
      title: data.title,
      url: data.url,
      contentSummary: data.contentSummary,
      effectiveAt: data.effectiveAt ?? new Date(),
      isActive: true,
    })
    .onConflictDoUpdate({
      target: [legalDocuments.type, legalDocuments.version],
      set: {
        title: data.title,
        url: data.url,
        contentSummary: data.contentSummary,
        effectiveAt: data.effectiveAt ?? new Date(),
        isActive: true,
      },
    })
    .returning();
  return doc;
}

export interface PurgeTenantOptions {
  deleteObjectKeys?: (keys: string[]) => Promise<void>;
}

/**
 * Handles collect tenant object keys.
 * @param executor - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function collectTenantObjectKeys(
  executor: DbExecutor,
  tenantId: string,
): Promise<string[]> {
  const [fileRows, versionRows, attachmentRows, waAttachmentRows] = await Promise.all([
    executor
      .select({ key: schema.files.key })
      .from(schema.files)
      .where(eq(schema.files.tenantId, tenantId)),
    executor
      .select({ key: schema.fileVersions.key })
      .from(schema.fileVersions)
      .where(eq(schema.fileVersions.tenantId, tenantId)),
    executor
      .select({ key: schema.chatMessageAttachments.storageKey })
      .from(schema.chatMessageAttachments)
      .where(eq(schema.chatMessageAttachments.tenantId, tenantId)),
    executor
      .select({ key: schema.whatsAppMessageAttachments.storageKey })
      .from(schema.whatsAppMessageAttachments)
      .where(eq(schema.whatsAppMessageAttachments.tenantId, tenantId)),
  ]);

  return [
    ...new Set([
      ...fileRows.map((r) => r.key),
      ...versionRows.map((r) => r.key),
      ...attachmentRows.map((r) => r.key),
      ...waAttachmentRows
        .map((r) => r.key)
        .filter((key) => key && !key.startsWith('whatsapp-inbound/')),
    ]),
  ].filter(Boolean);
}

async function eraseObjectKeysStrict(
  keys: string[],
  customEraser?: (keys: string[]) => Promise<void>,
) {
  if (keys.length === 0) return;
  if (customEraser) {
    await customEraser(keys);
    return;
  }

  let failed = 0;
  let lastError: unknown;
  await forEachConcurrent(keys, env.S3_DELETE_CONCURRENCY, async (key) => {
    try {
      await deleteObject(key);
    } catch (err) {
      failed++;
      lastError = err;
    }
  });

  if (failed > 0) {
    throw AppError.serviceUnavailable(
      'Stored file erasure must complete before purging file metadata',
      { failedCount: failed, cause: lastError instanceof Error ? lastError.message : undefined },
    );
  }
}

async function deleteTenantRowsInExecutor(executor: DbExecutor, tenantId: string) {
  await executor.execute(sql`SELECT set_config('app.allow_audit_purge', 'true', true)`);
  const reversedTables = [...TENANT_TABLES].reverse();

  for (const reg of reversedTables) {
    try {
      const col = (reg.table as unknown as Record<string, unknown>)[reg.tenantColumn];
      if (col) {
        await executor.delete(reg.table).where(eq(col as typeof schema.files.tenantId, tenantId));
      }
    } catch (error) {
      // Never claim a successful purge after a table failed to delete.
      throw new Error(`Tenant purge failed for ${reg.name}`, { cause: error });
    }
  }
}

// Purge Tenant Rows & stored objects/versions across shared or dedicated DBs
/**
 * Purges tenant data.
 * @param tenantId - Input parameter.
 * @param options - Input parameter.
 */
export async function purgeTenantData(tenantId: string, options?: PurgeTenantOptions) {
  const [tenant] = await platformDb()
    .select({
      id: tenants.id,
      databaseMode: tenants.databaseMode,
      databaseKey: tenants.databaseKey,
      databaseSecretRef: tenants.databaseSecretRef,
      metadata: tenants.metadata,
    })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);

  if (!tenant) {
    throw AppError.notFound('Workspace not found');
  }

  const exportRows = await platformDb()
    .select({ fileKey: dataExportRequests.fileKey })
    .from(dataExportRequests)
    .where(and(eq(dataExportRequests.tenantId, tenantId), isNotNull(dataExportRequests.fileKey)));
  const primaryExportKeys = exportRows.map((r) => r.fileKey).filter((k): k is string => Boolean(k));

  if (tenant.databaseMode === 'dedicated') {
    let dedicatedDb: Database;
    try {
      dedicatedDb = await getTenantDb({
        id: tenant.id,
        databaseMode: tenant.databaseMode,
        databaseKey: tenant.databaseKey,
        databaseSecretRef: tenant.databaseSecretRef,
        metadata: tenant.metadata as Record<string, unknown> | null,
      });
    } catch (err) {
      throw AppError.serviceUnavailable(
        'Dedicated database erasure must complete before marking a workspace purged',
        { cause: err instanceof Error ? err.message : undefined },
      );
    }

    const dedicatedKeys = await dedicatedDb.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
      return collectTenantObjectKeys(tx, tenantId);
    });
    const sharedMirroredKeys = await collectTenantObjectKeys(platformDb(), tenantId);
    const allKeys = [...new Set([...dedicatedKeys, ...sharedMirroredKeys, ...primaryExportKeys])];

    await eraseObjectKeysStrict(allKeys, options?.deleteObjectKeys);

    await dedicatedDb.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
      await deleteTenantRowsInExecutor(tx, tenantId);
    });

    await closeDedicatedPool(tenant.databaseKey, true).catch(() => {});
  } else {
    const sharedKeys = await collectTenantObjectKeys(platformDb(), tenantId);
    const allKeys = [...new Set([...sharedKeys, ...primaryExportKeys])];
    await eraseObjectKeysStrict(allKeys, options?.deleteObjectKeys);
  }

  // Delete any remaining tenant-scoped rows on primary DB (and clear export links/keys)
  await deleteTenantRowsInExecutor(platformDb(), tenantId);

  await platformDb()
    .update(dataExportRequests)
    .set({ fileKey: null, downloadUrl: null })
    .where(eq(dataExportRequests.tenantId, tenantId));

  // Soft delete tenant
  await platformDb()
    .update(tenants)
    .set({
      status: 'DEACTIVATED',
      deletedAt: new Date(),
    })
    .where(eq(tenants.id, tenantId));
}

/** Lists active dedicated tenants. */
export async function listActiveDedicatedTenants() {
  return platformDb()
    .select({
      id: tenants.id,
      databaseMode: tenants.databaseMode,
      databaseKey: tenants.databaseKey,
      databaseSecretRef: tenants.databaseSecretRef,
      metadata: tenants.metadata,
    })
    .from(tenants)
    .where(and(eq(tenants.databaseMode, 'dedicated'), isNull(tenants.deletedAt)));
}

/**
 * Retrieves pending export objects for erasure.
 * @param exportCutoff - Input parameter.
 * @param holdTenantIds - Input parameter.
 * @param limit - Input parameter.
 */
export async function getPendingExportObjectsForErasure(
  exportCutoff: Date,
  holdTenantIds: Set<string>,
  limit = 100,
) {
  return platformDb()
    .select({
      id: dataExportRequests.id,
      userId: dataExportRequests.userId,
      tenantId: dataExportRequests.tenantId,
      fileKey: dataExportRequests.fileKey,
    })
    .from(dataExportRequests)
    .where(
      and(
        lt(dataExportRequests.createdAt, exportCutoff),
        inArray(dataExportRequests.status, ['COMPLETED', 'FAILED']),
        isNull(dataExportRequests.downloadUrl),
        isNotNull(dataExportRequests.fileKey),
        holdTenantIds.size
          ? or(
              isNull(dataExportRequests.tenantId),
              notInArray(dataExportRequests.tenantId, [...holdTenantIds]),
            )
          : undefined,
        sql`NOT EXISTS (SELECT 1 FROM "TenantMember" member JOIN "TenantLegalHold" hold ON hold."tenantId" = member."tenantId" WHERE member."userId" = ${dataExportRequests.userId} AND hold."releasedAt" IS NULL)`,
      ),
    )
    .orderBy(dataExportRequests.createdAt, dataExportRequests.id)
    .limit(limit);
}

/**
 * Clears export object key.
 * @param id - Input parameter.
 */
export async function clearExportObjectKey(id: string) {
  await platformDb()
    .update(dataExportRequests)
    .set({ fileKey: null })
    .where(eq(dataExportRequests.id, id));
}
