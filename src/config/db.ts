import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

import { env } from '@/config/env';

// Per-process pool caps prevent horizontal API/worker scaling from exhausting Postgres.
const client = postgres(env.DATABASE_URL, {
  max: env.DB_POOL_MAX,
  connect_timeout: env.DB_CONNECT_TIMEOUT_SECONDS,
  idle_timeout: env.DB_IDLE_TIMEOUT_SECONDS,
  max_lifetime: env.DB_MAX_LIFETIME_SECONDS,
  connection: { TimeZone: 'UTC' },
});

export const db = drizzle({ client });
export type Database = typeof db;
export type DatabaseTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type DbExecutor = Database | DatabaseTransaction;

/** Closes db. */
export const closeDb = (): Promise<void> => client.end({ timeout: 5 });
