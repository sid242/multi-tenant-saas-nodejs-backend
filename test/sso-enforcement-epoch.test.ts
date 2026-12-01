import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { tenants, tenantSsoConfigs } from '@/db/schema';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('SSO grace starts only on an enforcement transition and cannot reopen through unrelated edits', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'SSO epoch fixture', slug: `sso-epoch-${randomUUID()}` })
    .returning();
  assert.ok(tenant);
  const [initial] = await db
    .insert(tenantSsoConfigs)
    .values({ tenantId: tenant.id, enforceSso: true })
    .returning();
  assert.ok(initial?.enforcedAt);
  const firstEpoch = initial.enforcedAt.getTime();
  const [edited] = await db
    .update(tenantSsoConfigs)
    .set({
      allowedDomains: ['example.test'],
      updatedAt: new Date(Date.now() + 3600_000),
      enforcedAt: new Date(Date.now() + 3600_000),
    })
    .where(eq(tenantSsoConfigs.id, initial.id))
    .returning();
  assert.equal(edited?.enforcedAt?.getTime(), firstEpoch);
  const [disabled] = await db
    .update(tenantSsoConfigs)
    .set({ enforceSso: false })
    .where(eq(tenantSsoConfigs.id, initial.id))
    .returning();
  assert.equal(disabled?.enforcedAt, null);
  const [enabled] = await db
    .update(tenantSsoConfigs)
    .set({ enforceSso: true, enforcedAt: new Date(0) })
    .where(eq(tenantSsoConfigs.id, initial.id))
    .returning();
  assert.ok(enabled?.enforcedAt && enabled.enforcedAt.getTime() >= firstEpoch);
  assert.notEqual(enabled?.enforcedAt?.getTime(), 0);
});
