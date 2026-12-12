import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  couponRedemptions,
  coupons,
  payments,
  plans,
  platformRoles,
  platformStaff,
  subscriptionEvents,
  subscriptions,
  tenants,
  users,
} from '@/db/schema';
import {
  activatePaidOrder,
  createTenantOrderCheckout,
} from '@/modules/billing/billing-payments.service';
import { seedDefaultPlans } from '@/modules/billing/billing-plans-entitlements.service';
import {
  assignSubscription,
  expireComplimentarySubscriptions,
} from '@/modules/billing/billing-subscriptions.service';
import {
  releaseCouponReservation,
  reserveCouponPayment,
  saveCoupon,
} from '@/modules/coupons/coupons.service';

after(async () => {
  await closeRedisClients();
  await closeDb();
});
test('coupon reservation concurrency, release, zero checkout and grant expiry', async () => {
  await seedDefaultPlans();
  await db
    .insert(platformRoles)
    .values({ key: 'SUPER_ADMIN', name: 'Super Administrator' })
    .onConflictDoNothing();
  const [role] = await db.select().from(platformRoles).where(eq(platformRoles.key, 'SUPER_ADMIN'));
  assert.ok(role);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: 'coupon-staff-' + randomUUID() + '@example.test',
      displayName: 'Coupon lifecycle fixture',
      passwordHash: 'fixture',
      roleId: role.id,
    })
    .returning();
  assert.ok(staff);
  const [plan] = await db.select().from(plans).where(eq(plans.key, 'PRO'));
  assert.ok(plan);
  const id = randomUUID().slice(0, 8);
  const userRows = await db
    .insert(users)
    .values([
      { email: `coupon-a-${id}@example.test`, firstName: 'A', status: 'ACTIVE' },
      { email: `coupon-b-${id}@example.test`, firstName: 'B', status: 'ACTIVE' },
    ])
    .returning();
  const tenantRows = await db
    .insert(tenants)
    .values([
      { name: 'Coupon A', slug: `coupon-a-${id}` },
      { name: 'Coupon B', slug: `coupon-b-${id}` },
    ])
    .returning();
  const tenantA = tenantRows[0];
  const tenantB = tenantRows[1];
  const userA = userRows[0];
  const userB = userRows[1];
  assert.ok(tenantA && tenantB && userA && userB);
  const couponIds: string[] = [];
  try {
    const coupon = await saveCoupon(
      staff.id,
      {
        code: `TEST-${id.toUpperCase()}`,
        name: 'Last slot',
        type: 'PERCENT',
        percentOff: 25,
        maxRedemptions: 1,
      },
      undefined,
      true,
    );
    assert.ok(coupon);
    couponIds.push(coupon.id);
    const race = await Promise.allSettled([
      reserveCouponPayment(tenantA.id, userA.id, coupon.code, plan, 'MONTHLY', 'test'),
      reserveCouponPayment(tenantB.id, userB.id, coupon.code, plan, 'MONTHLY', 'test'),
    ]);
    assert.equal(race.filter((result) => result.status === 'fulfilled').length, 1);
    const winner = race.find((result) => result.status === 'fulfilled');
    assert.ok(winner && winner.status === 'fulfilled');
    await releaseCouponReservation(winner.value.id);
    await releaseCouponReservation(winner.value.id);
    const [released] = await db.select().from(coupons).where(eq(coupons.id, coupon.id));
    assert.equal(released?.redeemedCount, 0);
    const free = await saveCoupon(
      staff.id,
      {
        code: `FREE-${id.toUpperCase()}`,
        name: 'Full discount',
        type: 'PERCENT',
        percentOff: 100,
        maxRedemptions: 1,
      },
      undefined,
      true,
    );
    assert.ok(free);
    couponIds.push(free.id);
    const checkout = await createTenantOrderCheckout(
      tenantA.id,
      { planKey: 'PRO', billingInterval: 'MONTHLY', couponCode: free.code },
      userA.id,
    );
    assert.equal(checkout.amountMinor, 0);
    const second = await activatePaidOrder({
      paymentId: checkout.paymentRecordId,
      actorUserId: userA.id,
    });
    assert.equal(second.alreadyProcessed, true);
    const [redemption] = await db
      .select()
      .from(couponRedemptions)
      .where(eq(couponRedemptions.paymentId, checkout.paymentRecordId));
    assert.equal(redemption?.status, 'APPLIED');
    await assignSubscription(staff.id, {
      tenantId: tenantB.id,
      planKey: 'PRO',
      grantType: 'COMPLIMENTARY',
      reason: 'Integration grant test',
      endsAt: new Date(Date.now() + 86400000),
      billingInterval: 'MONTHLY',
      seatCount: 1,
    });
    await db
      .update(subscriptions)
      .set({ currentPeriodEnd: new Date(Date.now() - 1000) })
      .where(eq(subscriptions.tenantId, tenantB.id));
    await expireComplimentarySubscriptions();
    await expireComplimentarySubscriptions();
    const [tenant] = await db.select().from(tenants).where(eq(tenants.id, tenantB.id));
    assert.equal(tenant?.plan, 'FREE');
    const events = await db
      .select()
      .from(subscriptionEvents)
      .where(eq(subscriptionEvents.tenantId, tenantB.id));
    assert.equal(events.filter((e) => e.type === 'GRANT_EXPIRED').length, 1);
  } finally {
    await db
      .update(platformStaff)
      .set({ status: 'DEACTIVATED' })
      .where(eq(platformStaff.id, staff.id));
    // Preserve append-only financial audit records and retire only these test fixtures.
    if (couponIds.length)
      await db
        .update(coupons)
        .set({ isActive: false, deletedAt: new Date() })
        .where(inArray(coupons.id, couponIds));
    await db
      .update(tenants)
      .set({ status: 'SUSPENDED' })
      .where(
        inArray(
          tenants.id,
          tenantRows.map((t) => t.id),
        ),
      );
    await db
      .update(users)
      .set({ deletedAt: new Date() })
      .where(
        inArray(
          users.id,
          userRows.map((u) => u.id),
        ),
      );
  }
});
