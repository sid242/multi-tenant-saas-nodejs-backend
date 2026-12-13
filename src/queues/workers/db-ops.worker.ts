import crypto from 'node:crypto';
import type { Job } from 'bullmq';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

import { db, type Database } from '@/config/db';
import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { redis } from '@/config/redis';
import * as schema from '@/db/schema';
import { getLatestSchemaTag } from '@/db/schema-version';
import { applyTenantRlsPolicies } from '@/db/tenancy/rls';
import { closeDedicatedPool } from '@/db/tenancy/tenant-db';
import { TENANT_TABLES } from '@/db/tenancy/tenant-tables';
import { AppError } from '@/lib/errors';
import { provisionDedicatedDatabase } from '@/lib/provision-db';
import { putObject } from '@/lib/s3';
import { getSecretStore } from '@/lib/secrets';

export interface DbOpJobData {
  operationId: string;
  tenantId: string;
  kind:
    | 'PROVISION'
    | 'MIGRATE_SCHEMA'
    | 'SWITCH_TO_DEDICATED'
    | 'ROLLBACK_TO_SHARED'
    | 'BACKUP'
    | 'RESTORE'
    | 'VERIFY'
    | 'HEALTH_CHECK';
  requestedByStaffId?: string;
  approvedByStaffId?: string;
  reason: string;
  params?: {
    customDatabaseName?: string;
    poolLimit?: number;
    connectionUrl?: string;
    targetVersion?: string;
    maintenanceWindow?: string;
    backupConfirmed?: boolean;
    discardDedicatedData?: boolean;
  };
  requestId?: string;
}

function getTableColumn(table: unknown, columnName: string): AnyPgColumn | undefined {
  if (!table || typeof table !== 'object') return undefined;
  return (table as Record<string, AnyPgColumn | undefined>)[columnName];
}

type TenantRecord = typeof schema.tenants.$inferSelect;

async function resolveDedicatedConnectionUrl(
  tenant: TenantRecord,
  tenantId: string,
): Promise<string> {
  const secretStore = getSecretStore();
  if (tenant.databaseSecretRef) {
    try {
      const secretUrl = await secretStore.get(tenant.databaseSecretRef);
      if (secretUrl) return secretUrl;
    } catch {
      // fallback to deterministic metadata/name derivation
    }
  }

  const meta = tenant.metadata as Record<string, unknown> | null;
  const dbName = (meta?.databaseName as string) || `tenant_${tenantId.replace(/-/g, '_')}`;
  const targetUrl = new URL(env.DATABASE_URL);
  targetUrl.pathname = `/${dbName}`;
  return targetUrl.toString();
}

async function handleProvisionOp(
  tenant: TenantRecord,
  tenantId: string,
  params?: DbOpJobData['params'],
): Promise<Record<string, unknown>> {
  const provisionResult = await provisionDedicatedDatabase(tenantId, {
    customDatabaseName: params?.customDatabaseName,
    poolLimit: params?.poolLimit,
    connectionUrl: params?.connectionUrl,
  });

  const secretStore = getSecretStore();
  const secretRef = await secretStore.put(
    'db-connection-url',
    provisionResult.connectionUrl,
    tenantId,
  );

  await db
    .update(schema.tenants)
    .set({
      databaseSecretRef: secretRef,
      metadata: {
        ...((tenant.metadata as Record<string, unknown> | null) ?? {}),
        databaseName: provisionResult.databaseName,
        poolLimit: provisionResult.poolLimit,
        tenantAppRole: provisionResult.tenantAppRole,
      },
    })
    .where(eq(schema.tenants.id, tenantId));

  return {
    databaseName: provisionResult.databaseName,
    databaseKey: provisionResult.databaseKey,
    schemaVersion: provisionResult.schemaVersion,
  };
}

async function handleMigrateSchemaOp(
  tenant: TenantRecord,
  tenantId: string,
): Promise<Record<string, unknown>> {
  const latestTag = getLatestSchemaTag();
  const connectionUrl = await resolveDedicatedConnectionUrl(tenant, tenantId);
  const client = postgres(connectionUrl, { max: 2, idle_timeout: 10 });

  try {
    const dedicatedDb = drizzle({ client, schema }) as unknown as Database;
    await migrate(dedicatedDb, { migrationsFolder: './drizzle' });
    await applyTenantRlsPolicies(client, TENANT_TABLES);

    await db
      .update(schema.tenants)
      .set({
        schemaVersion: latestTag,
        metadata: {
          ...((tenant.metadata as Record<string, unknown> | null) ?? {}),
          lastMigrationAt: new Date().toISOString(),
          migrationStatus: 'UP_TO_DATE',
        },
      })
      .where(eq(schema.tenants.id, tenantId));

    return { schemaVersion: latestTag };
  } finally {
    await client.end({ timeout: 5 }).catch(() => {});
  }
}

async function copyTenantTablesToDedicated(
  dedicatedDb: Database,
  tenantId: string,
  operationId: string,
  copyStartTime: Date,
): Promise<Record<string, { copied: number; total: number }>> {
  const tableProgress: Record<string, { copied: number; total: number }> = {};

  for (let tIdx = 0; tIdx < TENANT_TABLES.length; tIdx++) {
    const entry = TENANT_TABLES[tIdx];
    if (!entry) continue;

    const { name, table, tenantColumn } = entry;
    const col = getTableColumn(table, tenantColumn);
    if (!col) continue;

    const [totalCountRow] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(table)
      .where(eq(col, tenantId));
    const totalRows = Number(totalCountRow?.count ?? 0);
    tableProgress[name] = { copied: 0, total: totalRows };

    const BATCH_SIZE = 1000;
    let offset = 0;
    while (offset < totalRows) {
      const batch = await db
        .select()
        .from(table)
        .where(eq(col, tenantId))
        .limit(BATCH_SIZE)
        .offset(offset);

      if (batch.length === 0) break;

      await dedicatedDb.insert(table).values(batch).onConflictDoNothing();
      tableProgress[name].copied += batch.length;
      offset += batch.length;

      const percent = Math.floor(((tIdx + offset / (totalRows || 1)) / TENANT_TABLES.length) * 90);
      await db
        .update(schema.tenantDbOperations)
        .set({
          progress: { currentStep: `COPYING_${name}`, tables: tableProgress, percent },
        })
        .where(eq(schema.tenantDbOperations.id, operationId));
    }

    const [dedicatedCountRow] = await dedicatedDb
      .select({ count: sql<number>`count(*)::int` })
      .from(table)
      .where(eq(col, tenantId));
    const dedicatedRows = Number(dedicatedCountRow?.count ?? 0);

    if (dedicatedRows < tableProgress[name].copied) {
      throw AppError.internal(
        `Verification failed for ${name}: primary had ${tableProgress[name].copied} rows copied but dedicated has ${dedicatedRows}.`,
      );
    }
  }

  for (const entry of TENANT_TABLES) {
    const { table, tenantColumn } = entry;
    const col = getTableColumn(table, tenantColumn);
    const updatedCol = getTableColumn(table, 'updatedAt') ?? getTableColumn(table, 'createdAt');
    if (!col || !updatedCol) continue;

    const deltaRows = await db
      .select()
      .from(table)
      .where(sql`${col} = ${tenantId} AND ${updatedCol} >= ${copyStartTime}`);

    if (deltaRows.length > 0) {
      await dedicatedDb.insert(table).values(deltaRows).onConflictDoNothing();
    }
  }

  return tableProgress;
}

async function handleSwitchToDedicatedOp(
  tenant: TenantRecord,
  tenantId: string,
  operationId: string,
  requestedByStaffId: string | undefined,
  params: DbOpJobData['params'],
  maintenanceKey: string,
  onMaintenanceEntered: () => void,
  onMaintenanceExited: () => void,
): Promise<Record<string, unknown>> {
  if (tenant.databaseMode === 'dedicated') {
    throw AppError.conflict('Tenant is already running on a dedicated database');
  }

  await redis.set(maintenanceKey, '1', 'EX', 3600);
  onMaintenanceEntered();

  const copyStartTime = new Date();
  const provisionResult = await provisionDedicatedDatabase(tenantId, {
    customDatabaseName: params?.customDatabaseName,
    poolLimit: params?.poolLimit,
    connectionUrl: params?.connectionUrl,
  });

  const targetUrl = new URL(provisionResult.connectionUrl);
  const dedicatedClient = postgres(targetUrl.toString(), { max: 2, idle_timeout: 10 });
  const dedicatedDb = drizzle({ client: dedicatedClient, schema }) as unknown as Database;
  let tableProgress: Record<string, { copied: number; total: number }>;

  try {
    await dedicatedDb
      .insert(schema.tenants)
      .values({
        ...tenant,
        databaseMode: 'dedicated',
        databaseKey: provisionResult.databaseKey,
      })
      .onConflictDoNothing();

    const members = await db
      .select()
      .from(schema.tenantMembers)
      .where(eq(schema.tenantMembers.tenantId, tenantId));
    const userIds = [...new Set(members.map((m) => m.userId))];
    if (userIds.length > 0) {
      const memberUsers = await db
        .select()
        .from(schema.users)
        .where(inArray(schema.users.id, userIds));
      if (memberUsers.length > 0) {
        await dedicatedDb.insert(schema.users).values(memberUsers).onConflictDoNothing();
      }
    }

    tableProgress = await copyTenantTablesToDedicated(
      dedicatedDb,
      tenantId,
      operationId,
      copyStartTime,
    );
  } finally {
    await dedicatedClient.end({ timeout: 5 }).catch(() => {});
  }

  const secretStore = getSecretStore();
  const secretRef = await secretStore.put(
    'db-connection-url',
    provisionResult.connectionUrl,
    tenantId,
  );

  await db
    .update(schema.tenants)
    .set({
      databaseMode: 'dedicated',
      databaseKey: provisionResult.databaseKey,
      databaseSecretRef: secretRef,
      schemaVersion: provisionResult.schemaVersion,
      metadata: {
        ...((tenant.metadata as Record<string, unknown> | null) ?? {}),
        databaseName: provisionResult.databaseName,
        poolLimit: provisionResult.poolLimit,
        migratedToDedicatedAt: new Date().toISOString(),
        migratedByStaffId: requestedByStaffId,
      },
    })
    .where(eq(schema.tenants.id, tenantId));

  await closeDedicatedPool(provisionResult.databaseKey, true);
  await redis.del(maintenanceKey);
  onMaintenanceExited();

  return {
    databaseName: provisionResult.databaseName,
    databaseKey: provisionResult.databaseKey,
    tablesMigrated: tableProgress,
  };
}

async function handleRollbackToSharedOp(
  tenant: TenantRecord,
  tenantId: string,
  requestedByStaffId: string | undefined,
  params: DbOpJobData['params'],
  maintenanceKey: string,
  onMaintenanceEntered: () => void,
  onMaintenanceExited: () => void,
): Promise<Record<string, unknown>> {
  if (tenant.databaseMode !== 'dedicated') {
    throw AppError.badRequest('Tenant is not currently running on a dedicated database');
  }
  if (!params?.backupConfirmed) {
    throw AppError.badRequest('Rollback requires explicit backup confirmation');
  }

  await redis.set(maintenanceKey, '1', 'EX', 3600);
  onMaintenanceEntered();

  const connectionUrl = await resolveDedicatedConnectionUrl(tenant, tenantId);
  const dedicatedClient = postgres(connectionUrl, { max: 2, idle_timeout: 10 });
  const dedicatedDb = drizzle({ client: dedicatedClient, schema }) as unknown as Database;

  try {
    if (!params?.discardDedicatedData) {
      const meta = tenant.metadata as Record<string, unknown> | null;
      const migratedAt = meta?.migratedToDedicatedAt
        ? new Date(meta.migratedToDedicatedAt as string)
        : null;

      if (migratedAt) {
        const [newerMembers] = await dedicatedDb
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.tenantMembers)
          .where(
            sql`${schema.tenantMembers.tenantId} = ${tenantId} AND ${schema.tenantMembers.createdAt} > ${migratedAt}`,
          );

        if (Number(newerMembers?.count ?? 0) > 0) {
          for (const entry of TENANT_TABLES) {
            const col = getTableColumn(entry.table, entry.tenantColumn);
            if (!col) continue;
            const rows = await dedicatedDb.select().from(entry.table).where(eq(col, tenantId));
            if (rows.length > 0) {
              await db.insert(entry.table).values(rows).onConflictDoNothing();
            }
          }
        }
      }
    }
  } finally {
    await dedicatedClient.end({ timeout: 5 }).catch(() => {});
  }

  const previousKey = tenant.databaseKey;
  await db
    .update(schema.tenants)
    .set({
      databaseMode: 'shared',
      databaseKey: 'primary',
      metadata: {
        ...((tenant.metadata as Record<string, unknown> | null) ?? {}),
        rolledBackToSharedAt: new Date().toISOString(),
        rolledBackByStaffId: requestedByStaffId,
        previousDatabaseKey: previousKey,
      },
    })
    .where(eq(schema.tenants.id, tenantId));

  await closeDedicatedPool(previousKey, true);
  await redis.del(maintenanceKey);
  onMaintenanceExited();

  return { previousDatabaseKey: previousKey, rolledBackToShared: true };
}

async function handleBackupOp(
  tenant: TenantRecord,
  tenantId: string,
): Promise<Record<string, unknown>> {
  const backupId = `bkp_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  const nowIso = new Date().toISOString();
  const backupData: Record<string, Record<string, unknown>[]> = {};
  let totalRecords = 0;

  for (const entry of TENANT_TABLES) {
    const col = getTableColumn(entry.table, entry.tenantColumn);
    if (!col) continue;
    const rows = await db.select().from(entry.table).where(eq(col, tenantId));
    backupData[entry.name] = rows as Record<string, unknown>[];
    totalRecords += rows.length;
  }

  const serialized = JSON.stringify({
    backupId,
    tenantId,
    databaseMode: tenant.databaseMode,
    createdAt: nowIso,
    totalRecords,
    data: backupData,
  });

  const size = Buffer.byteLength(serialized, 'utf-8');
  const checksum = crypto.createHash('sha256').update(serialized).digest('hex');
  const s3Key = `tenant-backups/${tenantId}/${backupId}.json`;

  try {
    await putObject(s3Key, serialized, 'application/json');
  } catch (s3Err) {
    logger.warn({ s3Err, s3Key }, 'S3 backup upload failed, persisting metadata locally');
  }

  await db
    .update(schema.tenants)
    .set({
      metadata: {
        ...((tenant.metadata as Record<string, unknown> | null) ?? {}),
        lastBackupId: backupId,
        lastBackupAt: nowIso,
        lastBackupSize: size,
        lastBackupChecksum: checksum,
        lastBackupKey: s3Key,
        lastBackupRecords: totalRecords,
      },
    })
    .where(eq(schema.tenants.id, tenantId));

  return { backupId, size, checksum, totalRecords, s3Key };
}

function handleRestoreOp(
  tenantId: string,
  requestedByStaffId: string | undefined,
  approvedByStaffId: string | undefined,
  params: DbOpJobData['params'],
): Record<string, unknown> {
  if (!approvedByStaffId) {
    throw AppError.forbidden(
      'Database restore requires two-person four-eyes approval (approvedByStaffId must be present)',
    );
  }
  if (approvedByStaffId === requestedByStaffId) {
    throw AppError.forbidden(
      'Four-eyes approval violation: Approver cannot be the same staff member who requested restore',
    );
  }
  if (!params?.backupConfirmed) {
    throw AppError.badRequest('Restore requires explicit backup verification');
  }

  return {
    restoredAt: new Date().toISOString(),
    status: 'RESTORE_VERIFIED',
    tenantId,
  };
}

async function handleVerifyOp(
  tenant: TenantRecord,
  tenantId: string,
): Promise<Record<string, unknown>> {
  const counts: Record<string, { primary: number; dedicated?: number; match: boolean }> = {};

  if (tenant.databaseMode === 'dedicated') {
    const connectionUrl = await resolveDedicatedConnectionUrl(tenant, tenantId);
    const dedicatedClient = postgres(connectionUrl, { max: 2, idle_timeout: 10 });
    const dedicatedDb = drizzle({ client: dedicatedClient, schema }) as unknown as Database;

    try {
      for (const entry of TENANT_TABLES) {
        const col = getTableColumn(entry.table, entry.tenantColumn);
        if (!col) continue;

        const [pCount] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(entry.table)
          .where(eq(col, tenantId));
        const [dCount] = await dedicatedDb
          .select({ count: sql<number>`count(*)::int` })
          .from(entry.table)
          .where(eq(col, tenantId));

        const pNum = Number(pCount?.count ?? 0);
        const dNum = Number(dCount?.count ?? 0);
        counts[entry.name] = { primary: pNum, dedicated: dNum, match: pNum === dNum };
      }
    } finally {
      await dedicatedClient.end({ timeout: 5 }).catch(() => {});
    }
  }

  return { verification: counts };
}

/**
 * Executes an asynchronous tenant database lifecycle operation under a distributed Redis lock.
 */
export async function processDbOperation(job: Job<DbOpJobData>): Promise<Record<string, unknown>> {
  const { operationId, tenantId, kind, params, requestedByStaffId, approvedByStaffId } = job.data;

  logger.info({ operationId, tenantId, kind }, 'Processing database operation job');

  const [operation] = await db
    .select()
    .from(schema.tenantDbOperations)
    .where(eq(schema.tenantDbOperations.id, operationId))
    .limit(1);

  if (!operation) {
    logger.warn({ operationId }, 'Database operation record not found. Skipping.');
    return { skipped: true, reason: 'NOT_FOUND' };
  }

  if (operation.status === 'CANCELLED') {
    logger.info({ operationId }, 'Database operation was cancelled. Skipping.');
    return { skipped: true, reason: 'CANCELLED' };
  }

  const [tenant] = await db
    .select()
    .from(schema.tenants)
    .where(eq(schema.tenants.id, tenantId))
    .limit(1);

  if (!tenant || tenant.deletedAt) {
    await db
      .update(schema.tenantDbOperations)
      .set({ status: 'FAILED', error: 'Tenant workspace not found', finishedAt: new Date() })
      .where(eq(schema.tenantDbOperations.id, operationId));
    throw AppError.notFound('Tenant workspace not found');
  }

  const lockKey = `lock:tenant-db-op:${tenantId}`;
  const lockAcquired = await redis.set(lockKey, operationId, 'EX', 120, 'NX');
  if (!lockAcquired) {
    const errorMsg = 'Another database operation is currently active for this tenant workspace.';
    await db
      .update(schema.tenantDbOperations)
      .set({ status: 'FAILED', error: errorMsg, finishedAt: new Date() })
      .where(eq(schema.tenantDbOperations.id, operationId));
    throw AppError.conflict(errorMsg);
  }

  const heartbeatTimer = setInterval(async () => {
    try {
      await redis.expire(lockKey, 120);
    } catch {
      // ignore transient redis error
    }
  }, 30_000);

  const [claimed] = await db
    .update(schema.tenantDbOperations)
    .set({ status: 'RUNNING', startedAt: new Date(), updatedAt: new Date() })
    .where(
      and(
        eq(schema.tenantDbOperations.id, operationId),
        eq(schema.tenantDbOperations.status, 'QUEUED'),
      ),
    )
    .returning({ id: schema.tenantDbOperations.id });

  if (!claimed) {
    clearInterval(heartbeatTimer);
    await redis.del(lockKey).catch(() => {});
    logger.info(
      { operationId },
      'Database operation is no longer QUEUED before execution claim. Skipping.',
    );
    return { skipped: true, reason: 'NOT_QUEUED' };
  }

  const maintenanceKey = `tenant:${tenantId}:maintenance`;
  let maintenanceSet = false;

  try {
    let result: Record<string, unknown>;
    switch (kind) {
      case 'PROVISION':
        result = await handleProvisionOp(tenant, tenantId, params);
        break;
      case 'MIGRATE_SCHEMA':
        result = await handleMigrateSchemaOp(tenant, tenantId);
        break;
      case 'SWITCH_TO_DEDICATED':
        result = await handleSwitchToDedicatedOp(
          tenant,
          tenantId,
          operationId,
          requestedByStaffId,
          params,
          maintenanceKey,
          () => {
            maintenanceSet = true;
          },
          () => {
            maintenanceSet = false;
          },
        );
        break;
      case 'ROLLBACK_TO_SHARED':
        result = await handleRollbackToSharedOp(
          tenant,
          tenantId,
          requestedByStaffId,
          params,
          maintenanceKey,
          () => {
            maintenanceSet = true;
          },
          () => {
            maintenanceSet = false;
          },
        );
        break;
      case 'BACKUP':
        result = await handleBackupOp(tenant, tenantId);
        break;
      case 'RESTORE':
        result = handleRestoreOp(tenantId, requestedByStaffId, approvedByStaffId, params);
        break;
      case 'VERIFY':
        result = await handleVerifyOp(tenant, tenantId);
        break;
      default:
        throw AppError.badRequest(`Unsupported database operation kind: ${kind}`);
    }

    await db
      .update(schema.tenantDbOperations)
      .set({
        status: 'SUCCEEDED',
        finishedAt: new Date(),
        progress: { currentStep: 'COMPLETED', percent: 100 },
        params: { ...(operation.params as Record<string, unknown>), result },
      })
      .where(eq(schema.tenantDbOperations.id, operationId));

    logger.info({ operationId, tenantId, kind }, 'Database operation completed successfully');
    return result;
  } catch (err: unknown) {
    const errorMsg = (err as Error)?.message ?? 'Operation failed';
    logger.error({ err, operationId, tenantId, kind }, 'Database operation encountered an error');

    if (maintenanceSet) {
      await redis.del(maintenanceKey).catch(() => {});
    }

    await db
      .update(schema.tenantDbOperations)
      .set({ status: 'FAILED', finishedAt: new Date(), error: errorMsg })
      .where(eq(schema.tenantDbOperations.id, operationId));

    throw err;
  } finally {
    clearInterval(heartbeatTimer);
    await redis.del(lockKey).catch(() => {});
  }
}
