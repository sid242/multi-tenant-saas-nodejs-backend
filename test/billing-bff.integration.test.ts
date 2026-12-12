import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq, isNull } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  coupons,
  platformRoles,
  platformStaff,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { issueTokens } from '@/modules/identity/sessions/tokens';
import { issueStaffToken } from '@/modules/platform/identity/staff-tokens';

after(async () => {
  await closeRedisClients();
  await closeDb();
});
test(
  'local BFF enforces platform/customer separation and completes free coupon checkout',
  { skip: process.env.RUN_LOCAL_BFF_TEST !== 'true' },
  async () => {
    const [role] = await db
      .select()
      .from(platformRoles)
      .where(eq(platformRoles.key, 'SUPER_ADMIN'));
    assert.ok(role);
    const stamp = randomUUID().slice(0, 8);
    const [staff] = await db
      .insert(platformStaff)
      .values({
        email: `bff-${stamp}@example.test`,
        passwordHash: 'test-only',
        displayName: 'Local BFF test',
        roleId: role.id,
        twoFactorEnabledAt: new Date(),
      })
      .returning();
    assert.ok(staff);
    const [user] = await db
      .insert(users)
      .values({
        email: `bff-user-${stamp}@example.test`,
        firstName: 'BFF',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
      })
      .returning();
    assert.ok(user);
    const [tenant] = await db
      .insert(tenants)
      .values({ name: 'Local BFF billing test', slug: `bff-${stamp}` })
      .returning();
    assert.ok(tenant);
    const [owner] = await db
      .select()
      .from(roles)
      .where(and(eq(roles.code, 'OWNER'), isNull(roles.tenantId)));
    assert.ok(owner);
    const [member] = await db
      .insert(tenantMembers)
      .values({ tenantId: tenant.id, userId: user.id, status: 'ACTIVE' })
      .returning();
    assert.ok(member);
    await db
      .insert(tenantMemberRoles)
      .values({ tenantId: tenant.id, memberId: member.id, roleId: owner.id });
    const staffToken = await issueStaffToken(staff, 'SUPER_ADMIN');
    const userToken = await issueTokens(user);
    const [billingRole] = await db
      .select()
      .from(platformRoles)
      .where(eq(platformRoles.key, 'BILLING_STAFF'));
    assert.ok(billingRole);
    const [billingStaff] = await db
      .insert(platformStaff)
      .values({
        email: `bff-billing-${stamp}@example.test`,
        passwordHash: 'test-only',
        displayName: 'Local billing test',
        roleId: billingRole.id,
        twoFactorEnabledAt: new Date(),
      })
      .returning();
    assert.ok(billingStaff);
    const billingToken = await issueStaffToken(billingStaff, 'BILLING_STAFF');
    const root = 'http://localhost:3001';
    const request = async (path: string, method = 'GET', body?: unknown, cookie = '') => {
      const response = await fetch(`${root}/api/proxy${path}`, {
        method,
        headers: {
          origin: root,
          referer: `${root}/w/${tenant.slug}/settings/billing`,
          cookie,
          'content-type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'manual',
      });
      const payload = await response.json();
      return { status: response.status, payload };
    };
    const staffCookie = `platform_staff_token=${staffToken}`;
    const userCookie = `access_token=${userToken.accessToken}`;
    try {
      assert.equal((await request('/platform/coupons')).status, 401);
      assert.equal((await request('/platform/coupons', 'GET', undefined, userCookie)).status, 401);
      const created = await request(
        '/platform/coupons',
        'POST',
        {
          code: `BFF-${stamp.toUpperCase()}`,
          name: 'BFF free checkout',
          type: 'PERCENT',
          percentOff: 100,
          maxRedemptions: 1,
        },
        staffCookie,
      );
      assert.equal(created.status, 201, JSON.stringify(created.payload));
      const code = created.payload.data.code as string;
      const preview = await request(
        '/billing/coupons/validate',
        'POST',
        { code, planKey: 'PRO', billingInterval: 'MONTHLY' },
        userCookie,
      );
      assert.equal(preview.status, 200, JSON.stringify(preview.payload));
      assert.equal(preview.payload.data.finalAmountMinor, 0);
      const checkout = await request(
        '/billing/checkout/order',
        'POST',
        { couponCode: code, planKey: 'PRO', billingInterval: 'MONTHLY' },
        userCookie,
      );
      assert.equal(checkout.status, 201, JSON.stringify(checkout.payload));
      assert.equal(checkout.payload.data.amountMinor, 0);
      const rejected = await request(
        '/plans/platform/subscriptions/assign',
        'POST',
        {
          tenantId: tenant.id,
          planKey: 'PRO',
          grantType: 'PERMANENT',
          reason: 'Must not allow grant',
        },
        `platform_staff_token=${billingToken}`,
      );
      assert.equal(rejected.status, 403);
      const grant = await request(
        '/plans/platform/subscriptions/assign',
        'POST',
        {
          tenantId: tenant.id,
          planKey: 'PRO',
          grantType: 'COMPLIMENTARY',
          reason: 'Local BFF grant test',
          endsAt: new Date(Date.now() + 86400000).toISOString(),
          seatCount: 1,
        },
        staffCookie,
      );
      assert.equal(grant.status, 200, JSON.stringify(grant.payload));
      const list = await request(
        '/plans/platform/subscriptions?complimentary=true',
        'GET',
        undefined,
        staffCookie,
      );
      assert.equal(list.status, 200);
    } finally {
      await db
        .update(coupons)
        .set({ isActive: false, deletedAt: new Date() })
        .where(eq(coupons.code, `BFF-${stamp.toUpperCase()}`));
      await db.update(tenants).set({ status: 'SUSPENDED' }).where(eq(tenants.id, tenant.id));
      await db.update(users).set({ deletedAt: new Date() }).where(eq(users.id, user.id));
      await db
        .update(platformStaff)
        .set({ status: 'DEACTIVATED' })
        .where(eq(platformStaff.id, billingStaff.id));
      await db
        .update(platformStaff)
        .set({ status: 'DEACTIVATED' })
        .where(eq(platformStaff.id, staff.id));
    }
  },
);
