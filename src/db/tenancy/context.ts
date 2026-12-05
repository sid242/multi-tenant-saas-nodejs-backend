import { AsyncLocalStorage } from 'node:async_hooks';
import { sql } from 'drizzle-orm';

import {
  db as primaryDb,
  type Database,
  type DatabaseTransaction,
  type DbExecutor,
} from '@/config/db';
import { AppError } from '@/lib/errors';

import { createScopedDatabase } from './scoped-database';

export interface TenantExecutionContext {
  tenantId: string;
  db: Database;
  databaseMode?: 'shared' | 'dedicated' | string;
  tx?: DatabaseTransaction;
  enforceRls?: boolean;
  scopedDb?: Database;
}

const tenantAsyncStorage = new AsyncLocalStorage<TenantExecutionContext>();
const platformAsyncStorage = new AsyncLocalStorage<DatabaseTransaction>();

/** Handles current platform transaction. */
export function currentPlatformTransaction(): DatabaseTransaction | undefined {
  return platformAsyncStorage.getStore();
}
/**
 * Runs with platform db.
 */
export function runWithPlatformDb<T>(tx: DatabaseTransaction, fn: () => T): T {
  return platformAsyncStorage.run(tx, fn);
}

/**
 * Runs a function within the context of a specific tenant database.
 * Supports async calls, Promises, and Express route execution chains.
 */
export function runWithTenantDb<T>(ctx: TenantExecutionContext, fn: () => T): T {
  return tenantAsyncStorage.run(ctx, fn);
}

/**
 * Returns the current request/worker tenant database context, if active.
 */
export function currentTenantCtx(): TenantExecutionContext | undefined {
  return tenantAsyncStorage.getStore();
}

/**
 * For tenant-scoped repositories and queries:
 * Returns the tenant-specific database pool (dedicated database for enterprise tenants,
 * or primary shared database with tenant scoping for shared tenants).
 */
export function tenantDb(): Database {
  const store = tenantAsyncStorage.getStore();
  if (store?.tx) return store.tx as unknown as Database;
  if (!store?.enforceRls) return store?.db ?? primaryDb;
  store.scopedDb ??= createScopedDatabase(store.db, async (callback, config) =>
    store.db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE tenant_app_role`);
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${store.tenantId}, true)`);
      return runWithTenantDb({ ...store, tx }, () => callback(tx));
    }, config),
  );
  return store.scopedDb;
}

/**
 * For registry, identity, and platform tables that ALWAYS reside on the primary database cluster
 * (e.g. Tenant registry, Plans, Subscriptions, PlatformStaff, User credentials).
 */
export function primaryDbHandle(): Database {
  return primaryDb;
}

/** Primary-only policy records still require the caller's tenant RLS context. */
export function primaryTenantPolicyDb(tenantId: string): Database {
  assertTenantScope(tenantId);
  return createScopedDatabase(primaryDb, async (callback, config) =>
    primaryDb.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE tenant_app_role`);
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);
      return callback(tx);
    }, config),
  );
}

/** Primary-only platform policy records use the audited platform database role. */
export function primaryPlatformPolicyDb(): Database {
  return createScopedDatabase(primaryDb, async (callback, config) =>
    primaryDb.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL ROLE app_platform_role`);
      return callback(tx);
    }, config),
  );
}

/**
 * Returns the platform database handle for background workers and maintenance tasks.
 */
export function platformDb(): DbExecutor {
  return platformAsyncStorage.getStore() ?? primaryDb;
}

/**
 * Write-path scope assertion guard:
 * Throws a 403 error if the current execution context is bound to a different tenant
 * than the target resource's tenantId, preventing accidental cross-tenant data pollution.
 */
export function assertTenantScope(targetTenantId?: string | null): void {
  if (!targetTenantId) return;

  const ctx = tenantAsyncStorage.getStore();
  if (ctx?.tenantId && ctx.tenantId !== targetTenantId) {
    throw AppError.forbidden(
      `Cross-tenant access violation: operation on tenant '${targetTenantId}' is not permitted within context of tenant '${ctx.tenantId}'`,
      {
        contextTenantId: ctx.tenantId,
        targetTenantId,
      },
    );
  }
}
