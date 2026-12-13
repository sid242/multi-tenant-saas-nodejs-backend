import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import express from 'express';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients, redis } from '@/config/redis';
import { REDIS_PREFIXES } from '@/constants/index';
import { users } from '@/db/schema';
import { customerMfaLimiter, make, platformMfaLimiter } from '@/middleware/rate-limit';
import {
  createHashedVerificationToken,
  resolveTwoFactorChallengeIdentity,
} from '@/modules/identity/verification/verification.repository';
import { createPlatformTwoFactorChallenge } from '@/modules/platform/identity/platform-2fa.service';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('customer MFA buckets use validated live challenge identities behind a shared IP', async () => {
  const challenges: string[] = [];
  for (let index = 0; index < 2; index++) {
    const [user] = await db
      .insert(users)
      .values({ email: `nat-${randomUUID()}@example.test`, status: 'ACTIVE' })
      .returning();
    assert.ok(user);
    const challenge = await createHashedVerificationToken({
      userId: user.id,
      type: 'TWO_FACTOR_CHALLENGE',
      ttlSeconds: 300,
    });
    challenges.push(challenge.rawToken);
    assert.equal(await resolveTwoFactorChallengeIdentity(challenge.rawToken), `user:${user.id}`);
  }
  assert.equal(await resolveTwoFactorChallengeIdentity('unissued-challenge'), undefined);
  const app = express();
  app.use(express.json());
  app.post('/mfa', customerMfaLimiter, (_req, res) => {
    res.json({ ok: true });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mfa`;
  const send = (challengeToken: string) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeToken }),
    });
  try {
    for (let attempt = 0; attempt < env.AUTH_RATE_LIMIT_MAX; attempt++)
      assert.equal((await send(challenges[0]!)).status, 200);
    assert.equal((await send(challenges[0]!)).status, 429);
    assert.equal((await send(challenges[1]!)).status, 200);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test('shared-NAT account buckets stay separate and report the remaining Redis TTL', async () => {
  const app = express();
  app.use(express.json());
  const name = `remediation-${randomUUID()}`;
  app.post(
    '/login',
    make({ name, limit: 1, windowMs: 15 * 60_000, compositeAuth: true, failClosed: true }),
    (_req, res) => {
      res.json({ ok: true });
    },
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/login`;
  const send = (email: string) =>
    fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email }),
    });
  try {
    assert.equal((await send('account-a@example.test')).status, 200);
    assert.equal((await send('account-b@example.test')).status, 200);
    const digest = createHash('sha256').update('account-a@example.test').digest('hex');
    const key = `rl:${name}:127.0.0.1:${digest}`;
    assert.equal(await redis.pexpire(key, 2000), 1);
    const limited = await send(' ACCOUNT-A@EXAMPLE.TEST ');
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) <= 2);
    assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});

test('live server-issued MFA challenges select separate account buckets behind one IP', async () => {
  const first = await createPlatformTwoFactorChallenge(randomUUID());
  const second = await createPlatformTwoFactorChallenge(randomUUID());
  const app = express();
  app.use(express.json());
  app.post('/mfa', platformMfaLimiter, (_req, res) => {
    res.json({ ok: true });
  });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/mfa`;
  try {
    for (let attempt = 0; attempt < env.AUTH_RATE_LIMIT_MAX; attempt++) {
      const challengeToken = first.challengeToken;
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ challengeToken }),
      });
      assert.equal(response.status, 200);
    }
    const limited = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeToken: first.challengeToken }),
    });
    assert.equal(limited.status, 429);
    const independent = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ challengeToken: second.challengeToken }),
    });
    assert.equal(independent.status, 200);
    // Challenges are indexed by a digest; raw credentials are never Redis key material.
    const prefix = REDIS_PREFIXES.PLATFORM_TWO_FACTOR_CHALLENGE;
    assert.equal(await redis.exists(`${prefix}${first.challengeToken}`), 0);
    assert.equal(
      await redis.exists(
        `${prefix}${createHash('sha256').update(first.challengeToken).digest('hex')}`,
      ),
      1,
    );
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
});
