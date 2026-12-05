import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dns from 'node:dns/promises';
import { after, before, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  tenantMemberRoles,
  tenantMembers,
  tenants,
  tenantSsoDomains,
  users,
  userSsoIdentities,
  type TenantSsoConfig,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { AppError } from '@/lib/errors';
import {
  assertVerifiedSsoDomain,
  claimSsoDomain,
  normalizeSsoDomain,
  verifySsoDomain,
} from '@/modules/identity/sso/sso-domains.service';
import { resolveSsoIdentity } from '@/modules/identity/sso/sso-identities.repository';
import { ssoRepo } from '@/modules/identity/sso/sso.repository';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

let tenantA: string;
let tenantB: string;
let actor: string;
let config: TenantSsoConfig;
before(async () => {
  const [a, b] = await db
    .insert(tenants)
    .values([
      { name: 'SSO A', slug: `sso-a-${randomUUID()}` },
      { name: 'SSO B', slug: `sso-b-${randomUUID()}` },
    ])
    .returning();
  assert.ok(a && b);
  tenantA = a.id;
  tenantB = b.id;
  const [user] = await db
    .insert(users)
    .values({
      email: `sso-actor-${randomUUID()}@example.org`,
      firstName: 'Owner',
      lastName: 'User',
    })
    .returning();
  assert.ok(user);
  actor = user.id;
  config = await ssoRepo.upsertConfig(tenantA, { providerType: 'OIDC', jitProvisioning: true });
});
after(async () => {
  // Fixture databases are disposable. Keep the tenants referenced by immutable audit rows.
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
});

test('SSO domain claims reject personal email domains and malformed names', () => {
  assert.equal(normalizeSsoDomain(' Example.ORG '), 'example.org');
  for (const domain of [
    'gmail.com',
    'outlook.com',
    'yahoo.com',
    '-bad.example.org',
    'https://example.org',
    '*.example.org',
    'example..org',
  ])
    assert.throws(() => normalizeSsoDomain(domain));
});

test('DNS verification proves ownership and enforces global uniqueness even for existing competing claims', async (t) => {
  const domain = `domain-${randomUUID()}.example.org`;
  const a = await claimSsoDomain(tenantA, domain, actor);
  const b = await claimSsoDomain(tenantB, domain, actor);
  await assert.rejects(assertVerifiedSsoDomain(tenantA, domain));
  t.mock.method(dns, 'resolveTxt', async () => [[a.verificationToken]]);
  await verifySsoDomain(tenantA, a.id, actor);
  await assertVerifiedSsoDomain(tenantA, domain);
  await assert.rejects(
    claimSsoDomain(tenantB, domain, actor),
    (error: unknown) => error instanceof AppError && error.status === 409,
  );
  t.mock.method(dns, 'resolveTxt', async () => [[b.verificationToken]]);
  await assert.rejects(
    verifySsoDomain(tenantB, b.id, actor),
    (error: unknown) => error instanceof AppError && error.status === 409,
  );
  await assert.rejects(assertVerifiedSsoDomain(tenantB, domain));
  await assert.rejects(
    verifySsoDomain(tenantB, a.id, actor),
    (error: unknown) => error instanceof AppError && error.status === 404,
  );
});

test('an unrelated tenant cannot attach an existing global user through JIT', async () => {
  const [victim] = await db
    .insert(users)
    .values({
      email: `victim-${randomUUID()}@example.org`,
      firstName: 'Victim',
      lastName: 'User',
      twoFactorEnabledAt: new Date(),
    })
    .returning();
  assert.ok(victim);
  await db.insert(tenantMembers).values({ tenantId: tenantB, userId: victim.id, status: 'ACTIVE' });
  await assert.rejects(
    resolveSsoIdentity({
      tenantId: tenantA,
      issuer: 'https://idp.example.org',
      subject: 'forged',
      email: victim.email,
      name: 'Victim',
      config,
    }),
    /invitation/,
  );
  assert.equal(
    (await db.select().from(userSsoIdentities).where(eq(userSsoIdentities.userId, victim.id)))
      .length,
    0,
  );
});

test('tenant runtime transactions cannot read central SSO ownership or identity registries', async () => {
  const domains = await withTenantTransaction(tenantA, async (tx) =>
    tx.select().from(tenantSsoDomains),
  );
  const identities = await withTenantTransaction(tenantA, async (tx) =>
    tx.select().from(userSsoIdentities),
  );
  assert.deepEqual(domains, []);
  assert.deepEqual(identities, []);
});

test('JIT user, member, role and stable identity commit together; later email changes cannot change identity', async () => {
  const email = `jit-${randomUUID()}@example.org`;
  const input = {
    tenantId: tenantA,
    issuer: 'https://idp.example.org',
    subject: randomUUID(),
    email,
    name: 'New Member',
    config,
  };
  const created = await resolveSsoIdentity(input);
  const [member] = await db
    .select()
    .from(tenantMembers)
    .where(eq(tenantMembers.userId, created.id));
  assert.ok(member);
  assert.ok(
    (await db.select().from(tenantMemberRoles).where(eq(tenantMemberRoles.memberId, member.id)))
      .length > 0,
  );
  const repeat = await resolveSsoIdentity({
    ...input,
    email: `changed-${randomUUID()}@example.org`,
  });
  assert.equal(repeat.id, created.id);
  await db
    .update(tenantMembers)
    .set({ status: 'SUSPENDED' })
    .where(eq(tenantMembers.id, member.id));
  await assert.rejects(resolveSsoIdentity(input), /invitation/);
});

test('a failed JIT role assignment creates neither user nor member', async () => {
  const email = `rollback-${randomUUID()}@example.org`;
  await assert.rejects(
    resolveSsoIdentity({
      tenantId: tenantA,
      issuer: 'https://idp.example.org',
      subject: randomUUID(),
      email,
      name: 'No Role',
      config: { ...config, defaultRoleId: randomUUID() },
    }),
    /default SSO role/,
  );
  assert.equal((await db.select().from(users).where(eq(users.email, email))).length, 0);
});
