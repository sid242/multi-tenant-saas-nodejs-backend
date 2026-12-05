import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { tenants } from '@/db/schema';
import { drainDedicatedPools, getTenantDb } from '@/db/tenancy/tenant-db';
import { backfillScimTokens } from '@/modules/identity/sso/scim-token-backfill';

if (!process.argv.includes('--writes-frozen'))
  throw new Error('Freeze SCIM token management and pass --writes-frozen; see the rollout guide');

try {
  const workspaces = await db.select().from(tenants).where(eq(tenants.databaseMode, 'dedicated'));
  for (const tenant of workspaces) {
    if (!tenant.databaseKey) throw new Error(`Dedicated database key missing for ${tenant.id}`);
    const source = await getTenantDb(tenant.id);
    const copied = await backfillScimTokens(tenant.id, source);
    console.log(JSON.stringify({ tenantId: tenant.id, copied }));
  }
} finally {
  await Promise.allSettled([drainDedicatedPools(), closeDb(), closeRedisClients()]);
}
