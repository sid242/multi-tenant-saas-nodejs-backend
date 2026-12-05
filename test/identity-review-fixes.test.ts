import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { eq } from 'drizzle-orm';
import { Secret, TOTP } from 'otpauth';

import { db } from '../src/config/db';
import { tenants, users } from '../src/db/schema/index';
import { encrypt } from '../src/lib/crypto';
import { isPrivateOrReservedHostResolved } from '../src/lib/mailer';
import { blockInSupportSession } from '../src/middleware/support';
import * as authRepo from '../src/modules/identity/auth/auth.repository';
import * as authService from '../src/modules/identity/auth/auth.service';
import * as twoFactorService from '../src/modules/identity/mfa/two-factor.service';
import * as sessionsRepo from '../src/modules/identity/sessions/sessions.repository';
import {
  createMagicLinkToken,
  issueTokens,
  revokeRefreshToken,
  verifyAndConsumeMagicLinkToken,
} from '../src/modules/identity/sessions/tokens';
import {
  createHashedVerificationToken,
  hashToken,
} from '../src/modules/identity/verification/verification.repository';
import { buildPlatformUrl } from '../src/modules/tenants/tenant-url.service';
import * as tenantsRepo from '../src/modules/tenants/tenants.repository';

async function createTestUser(
  overrides: {
    email?: string;
    twoFactorSecret?: string | null;
    twoFactorEnabledAt?: Date | null;
  } = {},
) {
  const email = overrides.email ?? `sec-${randomUUID()}@example.com`;
  const [created] = await db
    .insert(users)
    .values({
      email,
      passwordHash: '$2a$12$R9h/cIPz0gi.URNNX3kh2OPST9/PgBkqquzi.Ss7KIUgO2t0jWMUW',
      firstName: 'Security',
      lastName: 'Tester',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      twoFactorSecret: overrides.twoFactorSecret ?? null,
      twoFactorEnabledAt: overrides.twoFactorEnabledAt ?? null,
    })
    .returning();
  return created!;
}

async function cleanupUser(userId: string) {
  await db
    .delete(users)
    .where(eq(users.id, userId))
    .catch(() => undefined);
}

test('C1: verifyAndConsumeMagicLinkToken rejects workspace-targeted invite tokens', async () => {
  const user = await createTestUser();
  try {
    const { rawToken } = await createHashedVerificationToken({
      userId: user.id,
      type: 'MAGIC_LINK',
      target: randomUUID(), // tenant-targeted invite token
      ttlSeconds: 900,
    });

    await assert.rejects(
      () => verifyAndConsumeMagicLinkToken(rawToken),
      /Verification token cannot be used for this flow/,
    );
  } finally {
    await cleanupUser(user.id);
  }
});

test('H1: verifyMagicLink returns a 2FA challenge instead of tokens when 2FA is enabled', async () => {
  const secret = new Secret({ size: 20 });
  const user = await createTestUser({
    twoFactorSecret: encrypt(secret.base32),
    twoFactorEnabledAt: new Date(),
  });

  try {
    const magicToken = await createMagicLinkToken(user.id);
    const result = await authService.verifyMagicLink(magicToken);
    assert.equal('twoFactorRequired' in result && result.twoFactorRequired, true);
    assert.equal('accessToken' in result, false);
  } finally {
    await cleanupUser(user.id);
  }
});

test('H2: blockInSupportSession denies handoff and session routes during support sessions', () => {
  const middleware = blockInSupportSession('Session Handoff');
  let capturedError: unknown = null;
  middleware(
    { isSupportSession: true } as Parameters<typeof middleware>[0],
    {} as Parameters<typeof middleware>[1],
    (err?: unknown) => {
      capturedError = err ?? null;
    },
  );
  assert.ok(capturedError instanceof Error);
  assert.match(capturedError.message, /support session/i);
});

test('H3: createHandoff preserves caller authMethod instead of defaulting to SSO', async () => {
  const user = await createTestUser();
  const tenant = await tenantsRepo.createTenant({
    name: 'Handoff Test Co',
    slug: `handoff-${randomUUID().slice(0, 8)}`,
  });
  await tenantsRepo.addTenantMember({
    tenantId: tenant.id,
    userId: user.id,
    status: 'ACTIVE',
  });
  const platformHost = new URL(buildPlatformUrl('/')).host;

  try {
    const handoff = await authService.createHandoff(
      user.id,
      { tenantId: tenant.id, targetHost: platformHost },
      'PASSWORD',
    );
    const redeemed = await authService.redeemHandoff({
      code: handoff.code,
      host: platformHost,
    });
    assert.ok(redeemed.accessToken);
    const payload = JSON.parse(
      Buffer.from(redeemed.accessToken.split('.')[1]!, 'base64url').toString('utf8'),
    ) as { authMethod?: string };
    assert.equal(payload.authMethod, 'PASSWORD');
  } finally {
    await db
      .delete(tenants)
      .where(eq(tenants.id, tenant.id))
      .catch(() => undefined);
    await cleanupUser(user.id);
  }
});

test('H5 & B8: 2FA challenge survives a typo and succeeds on valid retry', async () => {
  const secret = new Secret({ size: 20 });
  const user = await createTestUser({
    twoFactorSecret: encrypt(secret.base32),
    twoFactorEnabledAt: new Date(),
  });

  try {
    const challenge = await twoFactorService.createTwoFactorChallenge(user.id);
    await assert.rejects(
      () => twoFactorService.verifyTwoFactorChallenge(challenge.challengeToken, '000000'),
      /Invalid verification code/,
    );

    const totp = new TOTP({
      issuer: 'NodeScalableFoundation',
      label: user.email,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
      secret,
    });
    const validCode = totp.generate();
    const verified = await twoFactorService.verifyTwoFactorChallenge(
      challenge.challengeToken,
      validCode,
    );
    assert.equal(verified.user.id, user.id);
  } finally {
    await cleanupUser(user.id);
  }
});

test('H6: refreshing an explicitly logged-out token rejects without revoking other active sessions', async () => {
  const user = await createTestUser();
  try {
    const publicUser = await authRepo.findPublicUserById(user.id);
    assert.ok(publicUser);
    const sessionA = await issueTokens(publicUser);
    const sessionB = await issueTokens(publicUser);
    assert.ok(sessionA.refreshToken);
    assert.ok(sessionB.refreshToken);

    await revokeRefreshToken(sessionA.refreshToken);

    await assert.rejects(
      () => authService.refresh(sessionA.refreshToken!),
      /Session has been revoked/,
    );

    const activeAfter = await sessionsRepo.findUserActiveSessions(user.id);
    assert.equal(activeAfter.length, 1);
    assert.equal(activeAfter[0]?.refreshTokenHash, hashToken(sessionB.refreshToken));
  } finally {
    await cleanupUser(user.id);
  }
});

test('SMTP SSRF guard blocks private/loopback/metadata hosts', async () => {
  assert.equal(await isPrivateOrReservedHostResolved('localhost'), true);
  assert.equal(await isPrivateOrReservedHostResolved('169.254.169.254'), true);
  assert.equal(await isPrivateOrReservedHostResolved('127.0.0.1'), true);
});
