import { sql } from 'drizzle-orm';

import { db as defaultDb, type Database, type DatabaseTransaction } from '@/config/db';
import { logger } from '@/config/logger';
import {
  currentPlatformTransaction,
  currentTenantCtx,
  runWithPlatformDb,
  runWithTenantDb,
  tenantDb,
} from '@/db/tenancy/context';

/**
 * Executes a callback within a transaction where `app.tenant_id` is set locally.
 * Setting `is_local = true` ensures the configuration parameter is scoped strictly to
 * the active transaction and reset when the connection returns to the pool, preventing
 * cross-request leakage.
 *
 * Switches to `tenant_app_role` within the transaction so PostgreSQL kernel-level
 * Row-Level Security (RLS) is strictly enforced even if the pool connection connects
 * as a superuser.
 */
export async function withTenantTransaction<T>(
  tenantId: string,
  callback: (tx: DatabaseTransaction) => Promise<T>,
  dbInstance?: Database,
): Promise<T> {
  const currentCtx = currentTenantCtx();
  if (currentCtx && currentCtx.tenantId !== tenantId)
    throw new Error('Cannot change tenants inside an active tenant context');
  if (currentCtx?.tx) return callback(currentCtx.tx);
  const targetDb = dbInstance ?? (currentCtx?.tenantId === tenantId ? tenantDb() : defaultDb);

  return targetDb.transaction(async (tx) => {
    // Switch to non-superuser role so Postgres kernel enforces RLS
    await tx.execute(sql`SET LOCAL ROLE tenant_app_role`);
    // Transaction-local configuration (third argument `true` specifies transaction-scope)
    await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenantId}, true)`);

    // Propagate transaction-bound executor to tenantDb() callers within the callback
    return runWithTenantDb(
      {
        tenantId,
        db: tx as unknown as Database,
        tx,
        databaseMode: currentCtx?.databaseMode ?? 'shared',
      },
      () => callback(tx),
    );
  });
}

/** Personal addresses belong to a global user, independently of any workspace. */
export async function withUserTransaction<T>(
  userId: string,
  callback: (tx: DatabaseTransaction) => Promise<T>,
): Promise<T> {
  return defaultDb.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE tenant_app_role`);
    await tx.execute(
      sql`SELECT set_config('app.user_id', ${userId}, true), set_config('app.tenant_id', '', true)`,
    );
    return callback(tx);
  });
}

/**
 * Executes a callback within a transaction switched to `app_platform_role` to perform
 * cross-tenant maintenance tasks (e.g. billing reconciliation, retention purges).
 */
export async function withPlatformTransaction<T>(
  callback: (tx: DatabaseTransaction) => Promise<T>,
  dbInstance?: Database,
): Promise<T> {
  const targetDb = dbInstance ?? defaultDb;
  const existing = currentPlatformTransaction();
  if (existing && !dbInstance) return callback(existing);
  return targetDb.transaction(async (tx) => {
    await tx.execute(sql`SET LOCAL ROLE app_platform_role`);
    return runWithPlatformDb(tx, () => callback(tx));
  });
}

/**
 * SQL statements generator to configure PostgreSQL Row-Level Security (RLS) on tenant-owned tables.
 * Strict semantics:
 * - When app.tenant_id is missing or empty, evaluates to false/no rows visible.
 * - For tables like AppRole where system roles have tenantId IS NULL, allows read access only (USING).
 * - WITH CHECK enforces that tenantId is strictly bound to app.tenant_id (never NULL).
 * - Generates permissive bypass policy for app_platform_role.
 */
export function generateTenantRlsDdl(
  tableName: string,
  tenantIdColumn = 'tenantId',
  allowNullTenant = false,
): string {
  // Read condition: tenant matches app.tenant_id (or NULL for system roles if allowNullTenant=true)
  let readCondition = allowNullTenant
    ? `("${tenantIdColumn}" = NULLIF(current_setting('app.tenant_id', true), '')::uuid OR "${tenantIdColumn}" IS NULL)`
    : `("${tenantIdColumn}" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)`;

  // Write condition (WITH CHECK): NEVER allows NULL tenantId
  let writeCondition = `("${tenantIdColumn}" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)`;
  switch (tableName) {
    case 'Address': {
      // A null tenant never grants general access: it requires an exact global owner.
      const tenantOwner = `("ownerType" IN ('TENANT', 'MEMBER') AND "${tenantIdColumn}" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)`;
      const personalOwner = `("${tenantIdColumn}" IS NULL AND "ownerType" = 'USER' AND "ownerId" = NULLIF(current_setting('app.user_id', true), '')::uuid)`;
      readCondition = `(${tenantOwner} OR ${personalOwner})`;
      writeCondition = readCondition;
      break;
    }
    case 'RolePermission':
      readCondition = `EXISTS (SELECT 1 FROM "AppRole" r WHERE r.id = "roleId" AND (r."tenantId" IS NULL OR r."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid))`;
      writeCondition = `EXISTS (SELECT 1 FROM "AppRole" r WHERE r.id = "roleId" AND r."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)`;
      break;
    case 'UserGroupRole':
      readCondition = `EXISTS (SELECT 1 FROM "UserGroup" g WHERE g.id = "groupId" AND g."tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid)`;
      writeCondition = readCondition;
      break;
  }

  return `
-- Enable Row Level Security (RLS)
ALTER TABLE "${tableName}" ENABLE ROW LEVEL SECURITY;

-- Force RLS even for table owners (prevents bypass when application role owns the table)
ALTER TABLE "${tableName}" FORCE ROW LEVEL SECURITY;

-- Drop existing policies if present
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "${tableName}";
DROP POLICY IF EXISTS "platform_bypass_policy" ON "${tableName}";

-- Create kernel-level strict tenant isolation policy
CREATE POLICY "tenant_isolation_policy" ON "${tableName}"
  FOR ALL
  TO tenant_app_role, app_runtime, public
  USING (${readCondition})
  WITH CHECK (${writeCondition});

-- Create permissive platform bypass policy for maintenance & platform operator tasks
CREATE POLICY "platform_bypass_policy" ON "${tableName}"
  FOR ALL
  TO app_platform_role
  USING (true)
  WITH CHECK (true);
`;
}

export interface SqlQueryClient {
  unsafe: (query: string) => Promise<unknown>;
}

/**
 * Applies RLS policies across all tenant-scoped tables on the target PostgreSQL connection.
 * Idempotent: ensures `tenant_app_role` and `app_platform_role` exist, grants privileges, enables RLS, and applies policies.
 */
export async function applyTenantRlsPolicies(
  client: SqlQueryClient,
  tenantTables: { name: string; table?: unknown; tenantColumn: string }[],
): Promise<void> {
  // Ensure roles exist
  await client.unsafe(`
    DO $$ 
    BEGIN 
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tenant_app_role') THEN 
        CREATE ROLE tenant_app_role NOINHERIT NOSUPERUSER NOBYPASSRLS; 
      END IF; 
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_platform_role') THEN 
        CREATE ROLE app_platform_role NOINHERIT NOSUPERUSER NOBYPASSRLS; 
      END IF; 
      IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'app_runtime') THEN 
        CREATE ROLE app_runtime NOINHERIT NOSUPERUSER NOBYPASSRLS; 
      END IF; 
    END $$;
  `);

  for (const { name, table, tenantColumn } of tenantTables) {
    try {
      const allowNullTenant = name === 'AppRole';
      const sqlColumn =
        (table as Record<string, { name?: string }> | undefined)?.[tenantColumn]?.name ??
        tenantColumn;
      const ddl = generateTenantRlsDdl(name, sqlColumn, allowNullTenant);
      await client.unsafe(ddl);

      // Narrow explicit grants on this table
      await client.unsafe(`
        GRANT SELECT, INSERT, UPDATE, DELETE ON "${name}" TO tenant_app_role, app_runtime, app_platform_role;
      `);
    } catch (err: unknown) {
      logger.warn(
        { err, table: name },
        'Could not apply RLS policy to table (table may not exist yet or privileges restricted)',
      );
    }
  }

  // Grant sequence usage
  try {
    await client.unsafe(`
      GRANT USAGE ON SCHEMA public TO tenant_app_role, app_runtime, app_platform_role;
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO tenant_app_role, app_runtime, app_platform_role;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO tenant_app_role, app_runtime, app_platform_role;
    `);
  } catch (err: unknown) {
    logger.warn({ err }, 'Could not grant schema/sequence privileges to tenant roles');
  }
}
