import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import bcrypt from 'bcryptjs';
import { desc, eq } from 'drizzle-orm';
import type { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { Secret, TOTP } from 'otpauth';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  outboxEvents,
  platformPermissions,
  platformRolePermissions,
  platformRoles,
  platformStaff,
  userGroupPlatformRoles,
  userGroups,
} from '@/db/schema';
import { encrypt } from '@/lib/crypto';
import { requirePlatformAuth } from '@/middleware/platform';
import { addPlatformGroupMembers } from '@/modules/access/groups/groups.service';
import { consumeTotpCode } from '@/modules/identity/mfa/totp-replay';
import { issueSupportToken } from '@/modules/identity/sessions/tokens';
import {
  enablePlatformTwoFactor,
  setupPlatformTwoFactor,
  verifyPlatformTwoFactorChallenge,
} from '@/modules/platform/identity/platform-2fa.service';
import {
  activateStaff,
  loginStaff,
  updateStaff,
} from '@/modules/platform/identity/platform-staff.service';
import { STAFF_RESET_DELIVERY_EVENT } from '@/modules/platform/identity/staff-password-reset-delivery';
import {
  completeStaffPasswordReset,
  requestStaffPasswordReset,
} from '@/modules/platform/identity/staff-password-reset.service';
import { isStaffSessionActive } from '@/modules/platform/identity/staff-sessions.repository';
import { issueStaffToken } from '@/modules/platform/identity/staff-tokens';
import { assertPlatformRoleGrantable } from '@/modules/platform/platform-grants';
import { closeQueues, emailQueue } from '@/queues';
import { processOutboxEvents } from '@/queues/workers/outbox.worker';

const password = 'LocalFixture@123456';
after(async () => {
  await Promise.allSettled([closeQueues(), closeDb(), closeRedisClients()]);
});

async function staffFixture(permissions: string[] = [], enrolled = false) {
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `SECURITY_${randomUUID()}`, name: 'Security test role' })
    .returning();
  assert.ok(role);
  for (const key of permissions) {
    const [permission] = await db
      .select({ id: platformPermissions.id })
      .from(platformPermissions)
      .where(eq(platformPermissions.key, key));
    assert.ok(permission);
    await db
      .insert(platformRolePermissions)
      .values({ roleId: role.id, permissionId: permission.id });
  }
  const secret = new Secret().base32;
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `staff-${randomUUID()}@example.test`,
      displayName: 'Security fixture',
      passwordHash: await bcrypt.hash(password, 12),
      roleId: role.id,
      ...(enrolled ? { twoFactorEnabledAt: new Date(), twoFactorSecret: encrypt(secret) } : {}),
    })
    .returning();
  assert.ok(staff);
  return { staff, role, secret };
}

async function guard(token: string, path: string) {
  const req = { headers: { authorization: `Bearer ${token}` }, path } as Request;
  let error: unknown;
  await requirePlatformAuth(req, {} as Response, (value) => {
    error = value;
  });
  return { req, error };
}

test('password-only login grants enrollment endpoints and cannot enter the platform', async () => {
  const { staff } = await staffFixture();
  const result = await loginStaff({ email: staff.email, password });
  assert.ok('enrollmentRequired' in result && result.enrollmentRequired);
  assert.ok('token' in result);
  assert.ok((await guard(result.token, '/auth/me')).error);
  const setupAccess = await guard(result.token, '/auth/2fa/setup');
  assert.equal(setupAccess.error, undefined);
  assert.deepEqual(setupAccess.req.staff?.permissions, []);
  const setup = await setupPlatformTwoFactor(staff.id);
  const codes = await enablePlatformTwoFactor(
    staff.id,
    new TOTP({ secret: Secret.fromBase32(setup.secret) }).generate(),
  );
  assert.ok((await guard(result.token, '/auth/2fa/setup')).error);
  const challenge = await loginStaff({ email: staff.email, password });
  assert.ok('challengeToken' in challenge);
  const recoveryCode = codes.recoveryCodes[0];
  assert.ok(recoveryCode);
  const verified = await verifyPlatformTwoFactorChallenge(challenge.challengeToken, recoveryCode);
  assert.equal((await guard(verified.token, '/auth/me')).error, undefined);
  const reused = await loginStaff({ email: staff.email, password });
  assert.ok('challengeToken' in reused);
  await assert.rejects(verifyPlatformTwoFactorChallenge(reused.challengeToken, recoveryCode));
});

test('support credentials never authorize platform endpoints', async () => {
  const { staff } = await staffFixture([], true);
  const { token } = issueSupportToken({
    sess: randomUUID(),
    staffId: staff.id,
    tenantId: randomUUID(),
    mode: 'TENANT_SCOPED',
    scope: 'FULL_ADMIN',
  });
  assert.ok((await guard(token, '/auth/me')).error);
});

test('TOTP time steps are single-use across concurrent challenges', async () => {
  const totp = new TOTP({ secret: new Secret() });
  const subject = randomUUID();
  const code = totp.generate();
  const results = await Promise.all([
    consumeTotpCode(totp, code, 'staff', subject),
    consumeTotpCode(totp, code, 'staff', subject),
  ]);
  assert.equal(results.filter((result) => result !== null).length, 1);
  assert.equal(await consumeTotpCode(totp, code, 'staff', subject), null);
});

test('staff cannot grant a role containing privileges they do not hold', async () => {
  const actor = await staffFixture(['platform_staff:create'], true);
  const stronger = await staffFixture(['platform_staff:update'], true);
  await assert.rejects(assertPlatformRoleGrantable(actor.staff.id, stronger.role.id), {
    status: 403,
  });
});

test('staff cannot reactivate an account with stronger privileges', async () => {
  const actor = await staffFixture(['platform_staff:update', 'platform_staff:disable'], true);
  const target = await staffFixture(['platform_roles:manage'], true);
  await db
    .update(platformStaff)
    .set({ status: 'SUSPENDED' })
    .where(eq(platformStaff.id, target.staff.id));
  await assert.rejects(activateStaff(actor.staff.id, target.staff.id), { status: 403 });
  await assert.rejects(updateStaff(actor.staff.id, target.staff.id, { status: 'ACTIVE' }), {
    status: 403,
  });
});

test('joining a stronger platform group cannot bypass role grantability', async () => {
  const actor = await staffFixture(['platform_groups:manage_members'], true);
  const stronger = await staffFixture(['platform_staff:update'], true);
  const [group] = await db
    .insert(userGroups)
    .values({
      name: 'Restricted operators',
      slug: `restricted-${randomUUID()}`,
      scope: 'PLATFORM',
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(group);
  await db.insert(userGroupPlatformRoles).values({ groupId: group.id, roleId: stronger.role.id });
  await assert.rejects(
    addPlatformGroupMembers(group.id, actor.staff.id, { staffIds: [actor.staff.id] }),
    { status: 403 },
  );
});

test('staff reset retries email queue failure durably, revokes sessions, and consumes the link once', async (t) => {
  const actor = await staffFixture(['platform_staff:update'], true);
  const target = await staffFixture([], true);
  const rawSession = jwt.decode(await issueStaffToken(target.staff, target.role.key));
  assert.ok(rawSession && typeof rawSession === 'object' && rawSession.jti);
  const deliveries: { token: string; resetUrl: string; to: string }[] = [];
  let queueUnavailable = true;
  t.mock.method(emailQueue, 'add', async (_name: string, data: unknown) => {
    if (queueUnavailable) throw new Error('Fixture queue unavailable');
    deliveries.push(
      z.object({ token: z.string(), resetUrl: z.string(), to: z.string() }).parse(data),
    );
    return {} as Awaited<ReturnType<typeof emailQueue.add>>;
  });
  const code = new TOTP({ secret: Secret.fromBase32(actor.secret) }).generate();
  const result = await requestStaffPasswordReset(actor.staff.id, target.staff.id, {
    reason: 'Verified staff account recovery',
    code,
  });
  assert.deepEqual(Object.keys(result), ['message']);
  assert.equal(await isStaffSessionActive(target.staff.id, rawSession.jti), false);
  assert.equal(deliveries.length, 0);
  const [delivery] = await db
    .select()
    .from(outboxEvents)
    .where(eq(outboxEvents.eventType, STAFF_RESET_DELIVERY_EVENT))
    .orderBy(desc(outboxEvents.createdAt))
    .limit(1);
  assert.ok(delivery);
  t.after(async () => {
    await db.delete(outboxEvents).where(eq(outboxEvents.id, delivery.id));
  });
  assert.equal(delivery.status, 'PENDING');
  assert.ok(!JSON.stringify(delivery.payload).includes(target.staff.email));
  // Put this fixture first even when other tests have produced a backlog of realtime events.
  await db
    .update(outboxEvents)
    .set({ createdAt: new Date('2000-01-01') })
    .where(eq(outboxEvents.id, delivery.id));
  await processOutboxEvents();
  const [failedDelivery] = await db
    .select()
    .from(outboxEvents)
    .where(eq(outboxEvents.id, delivery.id));
  assert.equal(failedDelivery?.status, 'PENDING');
  assert.equal(failedDelivery?.retryCount, 1);
  assert.equal(deliveries.length, 0);
  queueUnavailable = false;
  await processOutboxEvents();
  const [publishedDelivery] = await db
    .select()
    .from(outboxEvents)
    .where(eq(outboxEvents.id, delivery.id));
  assert.equal(publishedDelivery?.status, 'PUBLISHED');
  const delivered = deliveries[0];
  assert.ok(delivered);
  assert.equal(delivered.to, target.staff.email);
  assert.equal(new URL(delivered.resetUrl).search, '');
  assert.equal(
    new URLSearchParams(new URL(delivered.resetUrl).hash.slice(1)).get('token'),
    delivered.token,
  );
  await assert.rejects(loginStaff({ email: target.staff.email, password }), { status: 401 });
  const input = { token: delivered.token, password: 'ChangedFixture@123456' };
  const completed = await Promise.allSettled([
    completeStaffPasswordReset(input),
    completeStaffPasswordReset(input),
  ]);
  assert.equal(completed.filter((item) => item.status === 'fulfilled').length, 1);
  assert.equal(completed.filter((item) => item.status === 'rejected').length, 1);
  const login = await loginStaff({ email: target.staff.email, password: input.password });
  assert.ok('challengeToken' in login);
});
