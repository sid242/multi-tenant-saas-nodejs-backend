import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';

import { closeDb, db } from '@/config/db';
import { closeRedisClients, redis } from '@/config/redis';
import { platformRoles, platformStaff, users } from '@/db/schema';
import {
  assertAccessTokenActive,
  consumeRefreshTokenDetails,
  issueImpersonationToken,
  issueTokens,
  revokeAllUserTokens,
  revokeRefreshToken,
  verifyAccessToken,
} from '@/modules/identity/sessions/tokens';
import {
  isStaffSessionActive,
  revokeStaffSessions,
} from '@/modules/platform/identity/staff-sessions.repository';
import { issueStaffToken } from '@/modules/platform/identity/staff-tokens';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

async function userFixture() {
  const [user] = await db
    .insert(users)
    .values({
      email: `session-${randomUUID()}@example.test`,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
    })
    .returning({ id: users.id });
  assert.ok(user);
  return user;
}

test('one session logout revokes its access and refresh tokens while preserving another device', async () => {
  const user = await userFixture();
  const first = await issueTokens(user);
  const second = await issueTokens(user);
  await assertAccessTokenActive(verifyAccessToken(first.accessToken));
  await revokeRefreshToken(first.refreshToken);
  await assert.rejects(assertAccessTokenActive(verifyAccessToken(first.accessToken)), {
    status: 401,
  });
  await assert.rejects(consumeRefreshTokenDetails(first.refreshToken), { status: 401 });
  await assertAccessTokenActive(verifyAccessToken(second.accessToken));
});

test('refresh rotation is atomic, single-use, and preserves the SSO authentication method', async () => {
  const tokens = await issueTokens(await userFixture(), 'SSO');
  const results = await Promise.allSettled([
    consumeRefreshTokenDetails(tokens.refreshToken),
    consumeRefreshTokenDetails(tokens.refreshToken),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const success = results.find((result) => result.status === 'fulfilled');
  assert.equal(success?.status === 'fulfilled' ? success.value.authMethod : undefined, 'SSO');
  await assert.rejects(assertAccessTokenActive(verifyAccessToken(tokens.accessToken)), {
    status: 401,
  });
});

test('durable revoke-all invalidates access across devices and allows a fresh session', async () => {
  const user = await userFixture();
  const first = await issueTokens(user);
  const second = await issueTokens(user);
  await revokeAllUserTokens(user.id);
  for (const token of [first, second]) {
    await assert.rejects(assertAccessTokenActive(verifyAccessToken(token.accessToken)), {
      status: 401,
    });
    await assert.rejects(consumeRefreshTokenDetails(token.refreshToken), { status: 401 });
  }
  await assertAccessTokenActive(verifyAccessToken((await issueTokens(user)).accessToken));
});

test('a consumed refresh cannot issue a session after revoke-all', async () => {
  const user = await userFixture();
  const tokens = await issueTokens(user);
  const consumed = await consumeRefreshTokenDetails(tokens.refreshToken);
  await revokeAllUserTokens(user.id);
  await assert.rejects(issueTokens(user, consumed.authMethod, consumed.tokenVersion), {
    status: 401,
  });
});

test('suspended accounts and ended impersonation sessions cannot reuse signed tokens', async () => {
  const user = await userFixture();
  const token = await issueTokens(user);
  await db.update(users).set({ status: 'SUSPENDED' }).where(eq(users.id, user.id));
  await assert.rejects(assertAccessTokenActive(verifyAccessToken(token.accessToken)), {
    status: 401,
  });
  await db.update(users).set({ status: 'ACTIVE' }).where(eq(users.id, user.id));
  await assert.rejects(assertAccessTokenActive(verifyAccessToken(token.accessToken)), {
    status: 401,
  });
  const sessionId = randomUUID();
  await redis.set(
    `auth:impersonation:${sessionId}`,
    JSON.stringify({ targetUserId: user.id, impersonatorId: 'staff' }),
    'EX',
    60,
  );
  const impersonation = await issueImpersonationToken(
    user,
    { id: 'staff', type: 'STAFF' },
    1,
    sessionId,
  );
  await assert.rejects(assertAccessTokenActive(verifyAccessToken(impersonation.accessToken)), {
    status: 401,
  });
  await assertAccessTokenActive(verifyAccessToken(impersonation.accessToken), {
    legacyImpersonationCleanup: true,
  });
  await redis.del(`auth:impersonation:${sessionId}`);
  await assert.rejects(assertAccessTokenActive(verifyAccessToken(impersonation.accessToken)), {
    status: 401,
  });
});

test('staff sessions are individually revocable and revoke-all preserves future sign-ins', async () => {
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `TEST_${randomUUID()}`, name: 'Session test role' })
    .returning();
  assert.ok(role);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@staff.example`,
      displayName: 'Session staff',
      passwordHash: 'test-unused-hash',
      roleId: role.id,
    })
    .returning();
  assert.ok(staff);
  const first = jwt.decode(await issueStaffToken(staff, role.key));
  const second = jwt.decode(await issueStaffToken(staff, role.key));
  assert.ok(first && typeof first === 'object' && first.jti);
  assert.ok(second && typeof second === 'object' && second.jti);
  assert.equal(await isStaffSessionActive(staff.id, first.jti), true);
  await revokeStaffSessions(staff.id, first.jti);
  assert.equal(await isStaffSessionActive(staff.id, first.jti), false);
  assert.equal(await isStaffSessionActive(staff.id, second.jti), true);
  await revokeStaffSessions(staff.id);
  assert.equal(await isStaffSessionActive(staff.id, second.jti), false);
});
