import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';
import jwt from 'jsonwebtoken';

import { closeDb, db } from '../src/config/db';
import { env } from '../src/config/env';
import { closeRedisClients } from '../src/config/redis';
import { platformStaff, tenantMembers, tenants, users } from '../src/db/schema/index';
import { AppError } from '../src/lib/errors';
import { requirePlatformAuth, requirePlatformPermission } from '../src/middleware/platform';
import { resolveTenantContext } from '../src/modules/access/guards/tenant';
import { rbacRepo } from '../src/modules/access/rbac/rbac.repository';
import * as billingService from '../src/modules/billing/billing.service';
import * as authRepo from '../src/modules/identity/auth/auth.repository';
import {
  createMagicLinkToken,
  verifyAndConsumeTargetedInviteToken,
} from '../src/modules/identity/sessions/tokens';
import * as platformService from '../src/modules/platform/platform.service';
import { tenantsRepo } from '../src/modules/tenants/tenants.repository';
import * as tenantsService from '../src/modules/tenants/tenants.service';

after(async () => {
  await Promise.allSettled([closeRedisClients(), closeDb()]);
});

test('Release Checklist 1 & 2: Cross-Tenant Isolation & Header Tampering Prevention', async () => {
  // Scenario: Real tenant A and real tenant B exist. User is a member of A only.
  // User attempts to query tenant B using x-tenant-id header. Must throw 403 Forbidden.
  const uniqueEmail = `iso-user-${Date.now()}@example.com`;
  const [user] = await db
    .insert(users)
    .values({
      email: uniqueEmail,
      firstName: 'Isolation Test',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforisolationtesting00000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(user, 'Created test user required');

  const tenantA = await tenantsRepo.createTenant({
    name: 'Isolation Tenant A',
    slug: `iso-a-${Date.now()}`,
    plan: 'PRO',
  });
  const tenantB = await tenantsRepo.createTenant({
    name: 'Isolation Tenant B',
    slug: `iso-b-${Date.now()}`,
    plan: 'PRO',
  });

  const memberA = await tenantsRepo.addTenantMember({
    tenantId: tenantA.id,
    userId: user.id,
    status: 'ACTIVE',
  });

  try {
    const req: any = {
      user: { id: user.id, status: 'ACTIVE' },
      headers: { 'x-tenant-id': tenantB.id, 'x-bff-secret': env.BFF_SHARED_SECRET },
      params: {},
      query: {},
    };
    const res: any = {};
    let caughtError: any = null;

    await resolveTenantContext(req, res, (err?: any) => {
      caughtError = err;
    });

    assert.ok(caughtError instanceof AppError);
    assert.equal(caughtError.status, 403);
    assert.ok(caughtError.message.includes('not a member of this tenant'));

    // Verify tenant list isolation: User must ONLY see their own active memberships
    const userTenants = await tenantsService.getUserTenants(user.id);
    const tenantIds = userTenants.map((t) => t.id);
    assert.ok(tenantIds.includes(tenantA.id), 'User must see their own tenant A');
    assert.ok(
      !tenantIds.includes(tenantB.id),
      'User must never see other tenant B in their tenant list',
    );
  } finally {
    await db.delete(tenantMembers).where(eq(tenantMembers.id, memberA.id));
    await db.delete(tenants).where(inArray(tenants.id, [tenantA.id, tenantB.id]));
    await db.delete(users).where(eq(users.id, user.id));
  }
});

test('Release Checklist 3: Platform Privilege Separation (Tenant Admin cannot access Platform API)', async () => {
  const req: any = {
    user: { id: randomUUID(), status: 'ACTIVE' },
    headers: {},
    cookies: {},
  };
  const res: any = {};
  let caughtError: any = null;

  await requirePlatformAuth(req, res, (err?: any) => {
    caughtError = err;
  });

  assert.ok(caughtError instanceof AppError);
  assert.equal(caughtError.status, 401);
  assert.ok(caughtError.message.includes('Platform staff authentication required'));

  // Test that a customer user access token signed with JWT_ACCESS_SECRET is rejected by platform auth
  const customerUserJwt = jwt.sign(
    { sub: randomUUID(), email: 'user@tenant.com', typ: 'USER' },
    env.JWT_ACCESS_SECRET,
    { expiresIn: '15m' },
  );
  const jwtReq: any = {
    headers: { authorization: `Bearer ${customerUserJwt}` },
    cookies: {},
  };
  let jwtErr: any = null;
  await requirePlatformAuth(jwtReq, res, (err?: any) => {
    jwtErr = err;
  });
  assert.ok(jwtErr instanceof AppError);
  assert.equal(jwtErr.status, 401);
  assert.ok(
    jwtErr.message === 'Invalid or expired platform staff token' ||
      jwtErr.message === 'Invalid platform staff token type',
  );

  let permError: any = null;
  const permGuard = requirePlatformPermission('tenants::manage');
  permGuard(req, res, (err?: any) => {
    permError = err;
  });
  assert.ok(permError instanceof AppError);
  assert.equal(permError.status, 401);
});

test('Release Checklist 4: Duplicate Tenant Slugs are Rejected', async () => {
  const [staff] = await db.select().from(platformStaff).limit(1);
  const [existing] = await db.select().from(tenants).limit(1);

  if (existing && staff) {
    await assert.rejects(
      async () => {
        await platformService.provisionTenant(staff.id, {
          name: 'Conflicting Workspace',
          slug: existing.slug,
          ownerEmail: `new-${Date.now()}@example.com`,
          plan: 'PRO',
          databaseMode: 'shared',
          timezone: 'UTC',
        });
      },
      (err: any) => {
        assert.equal(err.status, 409);
        assert.ok(err.message.includes('already exists') || err.message.includes('already taken'));
        return true;
      },
    );
  }
});

test('Release Checklist 5: Duplicate Active Memberships are Prevented', async () => {
  const uniqueEmail = `dup-member-${Date.now()}@example.com`;
  const [testUser] = await db
    .insert(users)
    .values({
      email: uniqueEmail,
      firstName: 'Duplicate Test',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforduplicatetesting00000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(testUser, 'Created test user required');

  const testTenant = await tenantsRepo.createTenant({
    name: 'Duplicate Test Tenant',
    slug: `dup-test-${Date.now()}`,
    plan: 'PRO',
  });

  try {
    await tenantsRepo.addTenantMember({
      tenantId: testTenant.id,
      userId: testUser.id,
      status: 'ACTIVE',
    });

    await assert.rejects(
      async () => {
        await tenantsService.addMemberToTenant(testTenant.id, testUser.id, testUser.email);
      },
      (err: any) => {
        assert.equal(err.status, 409);
        assert.ok(err.message.includes('already a member of this tenant'));
        return true;
      },
    );
  } finally {
    await db.delete(tenantMembers).where(eq(tenantMembers.userId, testUser.id));
    await db.delete(tenants).where(eq(tenants.id, testTenant.id));
    await db.delete(users).where(eq(users.id, testUser.id));
  }
});

test('Release Checklist 6 & 7: Expired or Single-Use Invitation Tokens Cannot be Reused', async () => {
  const uniqueEmail = `magic-token-${Date.now()}@example.com`;
  const [testUser] = await db
    .insert(users)
    .values({
      email: uniqueEmail,
      firstName: 'Magic Token Test',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashformagictokentesting0000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(testUser, 'Created test user required');

  const dummyTenantId = randomUUID();

  try {
    const token = await createMagicLinkToken(testUser.id, 60, dummyTenantId);
    const consumed = await verifyAndConsumeTargetedInviteToken(token);
    assert.equal(consumed.userId, testUser.id);
    assert.equal(consumed.target, dummyTenantId);

    // Immediate second consumption MUST FAIL
    await assert.rejects(
      async () => {
        await verifyAndConsumeTargetedInviteToken(token);
      },
      (err: any) => {
        assert.equal(err.status, 400);
        assert.ok(
          err.message.includes('already been used') ||
            err.message.includes('invalid or has expired'),
        );
        return true;
      },
    );
  } finally {
    await db.delete(users).where(eq(users.id, testUser.id));
  }
});

test('Release Checklist 8: Removing Membership Preserves Global User and Other Memberships', async () => {
  const uniqueEmail = `global-user-${Date.now()}@example.com`;
  const [createdUser] = await db
    .insert(users)
    .values({
      email: uniqueEmail,
      firstName: 'Global Independent',
      lastName: 'User',
      passwordHash: '$2a$12$dummyhashforpreservationtesting00000000000000000000000',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(createdUser);

  const tenantA = await tenantsRepo.createTenant({
    name: 'Preserve Tenant A',
    slug: `preserve-a-${Date.now()}`,
    plan: 'PRO',
  });
  const tenantB = await tenantsRepo.createTenant({
    name: 'Preserve Tenant B',
    slug: `preserve-b-${Date.now()}`,
    plan: 'PRO',
  });

  const memberA = await tenantsRepo.addTenantMember({
    tenantId: tenantA.id,
    userId: createdUser.id,
    status: 'ACTIVE',
  });
  const memberB = await tenantsRepo.addTenantMember({
    tenantId: tenantB.id,
    userId: createdUser.id,
    status: 'ACTIVE',
  });

  // Remove membership from Tenant A
  await tenantsRepo.removeTenantMember(tenantA.id, memberA.id);

  const lookupA = await tenantsRepo.findTenantMember(tenantA.id, createdUser.id);
  assert.equal(lookupA, null);

  const lookupB = await tenantsRepo.findTenantMember(tenantB.id, createdUser.id);
  assert.ok(lookupB !== null);
  assert.equal(lookupB.id, memberB.id);
  assert.equal(lookupB.status, 'ACTIVE');

  const globalUserLookup = await authRepo.findById(createdUser.id);
  assert.ok(globalUserLookup !== null);
  assert.equal(globalUserLookup.email, uniqueEmail);

  // Cleanup
  await db.delete(tenantMembers).where(eq(tenantMembers.userId, createdUser.id));
  await db.delete(tenants).where(inArray(tenants.id, [tenantA.id, tenantB.id]));
  await db.delete(users).where(eq(users.id, createdUser.id));
});

test('Release Checklist 9: Last-Owner Invariant Blocks Demotion or Removal', async () => {
  const tenantId = randomUUID();
  const operatorUserId = randomUUID();
  const targetMemberUserId = randomUUID();
  const memberId = randomUUID();

  const origFindMember = tenantsRepo.findTenantMemberById;
  const origFindOperator = tenantsRepo.findTenantMember;
  const origGetRoles = rbacRepo.getMemberRoles;
  const origCountOwners = rbacRepo.countTenantOwners;

  try {
    (tenantsRepo as any).findTenantMemberById = async (id: string) => ({
      id,
      tenantId,
      userId: targetMemberUserId,
      status: 'ACTIVE',
    });

    (tenantsRepo as any).findTenantMember = async (tId: string, uId: string) => ({
      id: randomUUID(),
      tenantId: tId,
      userId: uId,
      status: 'ACTIVE',
    });

    (rbacRepo as any).getMemberRoles = async () => [
      {
        id: randomUUID(),
        tenantId: null,
        name: 'OWNER',
        code: 'OWNER',
        scope: 'TENANT',
        isSystem: true,
      },
    ];

    (rbacRepo as any).countTenantOwners = async () => 1;

    await assert.rejects(
      async () => {
        await tenantsService.updateMemberRole(tenantId, operatorUserId, memberId, 'MEMBER');
      },
      (err: any) => {
        assert.equal(err.status, 400);
        assert.ok(err.message.includes('Cannot demote the last remaining Owner'));
        return true;
      },
    );

    await assert.rejects(
      async () => {
        await tenantsService.removeMemberFromTenant(tenantId, operatorUserId, memberId);
      },
      (err: any) => {
        assert.equal(err.status, 400);
        assert.ok(err.message.includes('Cannot remove the last remaining Owner'));
        return true;
      },
    );
  } finally {
    (tenantsRepo as any).findTenantMemberById = origFindMember;
    (tenantsRepo as any).findTenantMember = origFindOperator;
    (rbacRepo as any).getMemberRoles = origGetRoles;
    (rbacRepo as any).countTenantOwners = origCountOwners;
  }
});

test('Release Checklist 10: Suspended Tenants Lose Access', async () => {
  const [user] = await db.select().from(users).limit(1);
  assert.ok(user, 'Seeded user required');

  const tenant = await tenantsRepo.createTenant({
    name: 'Suspended Real Corp',
    slug: `susp-${Date.now()}`,
    plan: 'PRO',
  });

  // Transition tenant to SUSPENDED in DB
  await db.update(tenants).set({ status: 'SUSPENDED' }).where(eq(tenants.id, tenant.id));

  try {
    const req: any = {
      user: { id: user.id, status: 'ACTIVE' },
      headers: { 'x-tenant-id': tenant.id, 'x-bff-secret': env.BFF_SHARED_SECRET },
      params: {},
      query: {},
    };
    const res: any = {};
    let caughtError: any = null;

    await resolveTenantContext(req, res, (err?: any) => {
      caughtError = err;
    });

    assert.ok(caughtError instanceof AppError);
    assert.equal(caughtError.status, 403);
    assert.ok(caughtError.message.includes('Tenant is currently suspended'));
  } finally {
    await db.delete(tenants).where(eq(tenants.id, tenant.id));
  }
});

test('Release Checklist 11: SaaS Plan Seat Limits Block Over-Quota Member Invites', async () => {
  // Create a real free-tier tenant (5 seats max)
  const tenant = await tenantsRepo.createTenant({
    name: 'Quota Test Workspace',
    slug: `quota-${Date.now()}`,
    plan: 'FREE',
  });

  const memberIds: string[] = [];
  try {
    // Add 5 members to reach limit
    for (let i = 0; i < 5; i++) {
      const uniqueEmail = `quota-user-${i}-${Date.now()}@example.com`;
      const [u] = await db
        .insert(users)
        .values({
          email: uniqueEmail,
          firstName: 'Quota',
          lastName: `User ${i}`,
          passwordHash: '$2a$12$dummyhashforquota000000000000000000000000000000000',
        })
        .returning();
      assert.ok(u);

      const member = await tenantsRepo.addTenantMember({
        tenantId: tenant.id,
        userId: u.id,
        status: 'ACTIVE',
      });
      memberIds.push(member.id);
    }

    // Now calling enforceLimit must reject with 403 Forbidden
    await assert.rejects(
      async () => {
        await billingService.enforceLimit(tenant.id, 'maxMembers');
      },
      (err: any) => {
        assert.equal(err.status, 403);
        assert.equal(err.code, 'PLAN_LIMIT_REACHED');
        return true;
      },
    );
  } finally {
    if (memberIds.length > 0) {
      await db.delete(tenantMembers).where(inArray(tenantMembers.id, memberIds));
    }
    await db.delete(tenants).where(eq(tenants.id, tenant.id));
  }
});

test('Release Checklist 12: Private Asset Isolation (S3 Key Namespacing)', async () => {
  const [tenant] = await db.select().from(tenants).limit(1);
  assert.ok(tenant, 'Seeded tenant required');

  const uploadResult = await tenantsService.generateBrandingUploadUrl(tenant.id, {
    filename: 'logo.png',
    contentType: 'image/png',
    type: 'logo',
  });

  assert.ok(uploadResult.key.startsWith(`tenants/${tenant.id}/branding/logo-`));
  assert.ok(uploadResult.key.endsWith('.png'));
});
