import { randomInt } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { z } from 'zod';

import { db, type Database } from '@/config/db';
import { env } from '@/config/env';
import { geoEntities } from '@/db/geo';

const source = 'local-test-fixture';

async function withFixtureDatabase<T>(run: (database: Database) => Promise<T>): Promise<T> {
  const url = env.DATABASE_MIGRATION_URL ?? env.DATABASE_URL;
  if (
    env.NODE_ENV === 'production' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname)
  ) {
    throw new Error('Geo fixtures require a local non-production database');
  }
  const client = postgres(url, { max: 1 });
  try {
    return await run(drizzle({ client }));
  } finally {
    await client.end({ timeout: 5 });
  }
}

/** The reference geo dataset is external to Drizzle migrations; tests seed only their own rows. */
export async function createGeoFixture(): Promise<number> {
  const [role] = z
    .array(z.object({ role: z.string() }))
    .parse(await db.execute(sql`SELECT current_user AS role`));
  if (!role) throw new Error('Missing test database role');
  const id = randomInt(1_000_000_000_000, 2_000_000_000_000);
  await withFixtureDatabase((database) =>
    database.transaction(async (tx) => {
      // Two test files may initialize the empty CI database concurrently.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(2601205123)`);
      await tx.execute(sql`CREATE SCHEMA IF NOT EXISTS geo`);
      await tx.execute(sql`CREATE TABLE IF NOT EXISTS geo.geo_entities (
      id bigint PRIMARY KEY, level_id smallint NOT NULL, parent_id bigint,
      name text NOT NULL, local_name text, source text NOT NULL,
      source_code text, is_active boolean NOT NULL
    )`);
      await tx.execute(sql`GRANT USAGE ON SCHEMA geo TO ${sql.identifier(role.role)}`);
      await tx.execute(sql`GRANT SELECT ON geo.geo_entities TO ${sql.identifier(role.role)}`);
      await tx
        .insert(geoEntities)
        .values({ id, levelId: 2, name: `Test state ${id}`, source, isActive: true });
    }),
  );
  return id;
}

export async function removeGeoFixture(id: number): Promise<void> {
  await withFixtureDatabase(async (database) => {
    await database
      .delete(geoEntities)
      .where(and(eq(geoEntities.id, id), eq(geoEntities.source, source)));
  });
}
