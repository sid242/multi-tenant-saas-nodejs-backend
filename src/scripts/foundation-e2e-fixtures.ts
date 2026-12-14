import { and, eq, sql } from 'drizzle-orm';

import { env } from '@/config/env';

function validateFixtureEnvironment() {
  const loopback = ['localhost', '127.0.0.1', '[::1]'];
  const runtime = new URL(env.DATABASE_URL);
  const migration = new URL(env.DATABASE_MIGRATION_URL ?? env.DATABASE_URL);
  const fixtureName = /^\/foundation_e2e_(leads|core)(_[1-9][0-9]*)?$/;

  if (
    env.NODE_ENV !== 'test' ||
    !loopback.includes(runtime.hostname) ||
    !fixtureName.test(runtime.pathname) ||
    runtime.host !== migration.host ||
    runtime.pathname !== migration.pathname
  ) {
    throw new Error('Use a loopback foundation_e2e_leads or foundation_e2e_core test database');
  }

  for (const address of [
    env.REDIS_URL,
    env.CACHE_REDIS_URL,
    env.QUEUE_REDIS_URL,
    env.SOCKET_REDIS_URL,
  ]) {
    if (!loopback.includes(new URL(address).hostname)) {
      throw new Error('Use loopback Redis endpoints for the browser fixtures');
    }
  }
}

validateFixtureEnvironment();

const { closeDb, db } = await import('@/config/db');
const { cacheRedis, closeRedisClients, redis } = await import('@/config/redis');
const { runFleetMigrations } = await import('@/db/migrate-all');
const { seedDemo } = await import('@/db/seed/demo');
const { closeQueues } = await import('@/queues');
const {
  users,
  tenants,
  tenantMembers,
  platformStaff,
  whatsAppBusinessAccounts,
  whatsAppPhoneNumbers,
  policies,
  rolePolicies,
} = await import('@/db/schema/index');
const { encrypt } = await import('@/lib/crypto');
const { rbacRepo } = await import('@/modules/access/rbac/rbac.repository');

try {
  const existingTables = await db.execute(sql`
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' LIMIT 1
  `);
  if (existingTables.length > 0) {
    throw new Error(
      'The browser fixture database already has tables. Create a fresh test database.',
    );
  }
  await Promise.all([redis.ping(), cacheRedis.ping()]);
  await runFleetMigrations();
  await seedDemo({ reset: false });
  // Synthetic authenticator seed is valid only in these guarded loopback fixtures.
  await db
    .update(platformStaff)
    .set({ twoFactorEnabledAt: new Date(), twoFactorSecret: encrypt('JBSWY3DPEHPK3PXP') })
    .where(eq(platformStaff.email, 'sid.superadmin@yopmail.com'));
  const [owner] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.email, 'owner@acme.com'));
  if (!owner) throw new Error('Missing workspace-switch user fixture');
  const [acme] = await db.select().from(tenants).where(eq(tenants.slug, 'acme-realty'));
  if (!acme) throw new Error('Missing WhatsApp workspace fixture');
  const [ownerMember] = await db
    .select()
    .from(tenantMembers)
    .where(and(eq(tenantMembers.tenantId, acme.id), eq(tenantMembers.userId, owner.id)));
  if (!ownerMember) throw new Error('Missing WhatsApp owner fixture');
  const [account] = await db
    .insert(whatsAppBusinessAccounts)
    .values({
      tenantId: acme.id,
      wabaId: 'foundation-fixture-waba',
      displayName: 'Foundation fixture account',
      connectionStatus: 'CONNECTED',
      encryptedAccessToken: encrypt('fixture-token-never-sent', { context: 'whatsapp-token' }),
      createdByMemberId: ownerMember.id,
      connectedBy: owner.id,
      connectedByMemberId: ownerMember.id,
    })
    .returning();
  if (!account) throw new Error('Could not create WhatsApp account fixture');
  await db.insert(whatsAppPhoneNumbers).values([
    {
      tenantId: acme.id,
      businessAccountId: account.id,
      phoneNumberId: 'foundation-phone-one',
      displayPhoneNumber: '+15550001111',
      isDefault: true,
    },
    {
      tenantId: acme.id,
      businessAccountId: account.id,
      phoneNumberId: 'foundation-phone-two',
      displayPhoneNumber: '+15550002222',
      isDefault: false,
    },
  ]);
  const acmeRoles = await rbacRepo.findRolesByTenant(acme.id);
  const memberRole = acmeRoles.find((role) => role.name.toUpperCase() === 'MEMBER');
  if (!memberRole) throw new Error('Missing chat recipient role fixture');
  const [chatRead] = await db
    .insert(policies)
    .values({
      tenantId: acme.id,
      name: 'Fixture team chat read access',
      resource: 'chat',
      action: 'read',
      effect: 'allow',
      conditions: { always: true },
    })
    .returning();
  if (!chatRead) throw new Error('Could not create chat read policy fixture');
  await db
    .insert(rolePolicies)
    .values({ tenantId: acme.id, roleId: memberRole.id, policyId: chatRead.id });
  const viewerRole = acmeRoles.find((role) => role.name.toUpperCase() === 'VIEWER');
  if (!viewerRole) throw new Error('Missing WhatsApp viewer role fixture');
  const [readPolicy] = await db
    .insert(policies)
    .values({
      tenantId: acme.id,
      name: 'Fixture account read access',
      resource: 'whatsapp-accounts',
      action: 'read',
      effect: 'allow',
      conditions: { attribute: 'resource.id', operator: '$eq', value: account.id },
    })
    .returning();
  if (!readPolicy) throw new Error('Could not create WhatsApp read policy fixture');
  await db
    .insert(rolePolicies)
    .values({ tenantId: acme.id, roleId: viewerRole.id, policyId: readPolicy.id });
  for (const slug of ['nexus-global', 'starlight-ventures']) {
    const [workspace] = await db
      .select({ id: tenants.id })
      .from(tenants)
      .where(eq(tenants.slug, slug));
    if (!workspace) throw new Error('Missing workspace-switch fixtures');
    const viewerRole = (await rbacRepo.findRolesByTenant(workspace.id)).find(
      (role) => role.name.toUpperCase() === 'VIEWER',
    );
    if (!viewerRole) throw new Error('Missing workspace viewer role');
    const [membership] = await db
      .insert(tenantMembers)
      .values({
        userId: owner.id,
        tenantId: workspace.id,
        status: 'ACTIVE',
      })
      .returning({ id: tenantMembers.id });
    if (!membership) throw new Error('Could not create the browser fixture membership');
    await rbacRepo.assignRoleToMember(membership.id, viewerRole.id);
    if (slug === 'starlight-ventures') {
      await db.update(tenants).set({ urlStyle: 'subdomain' }).where(eq(tenants.id, workspace.id));
    }
  }
} finally {
  await Promise.allSettled([closeQueues(), closeRedisClients(), closeDb()]);
}
