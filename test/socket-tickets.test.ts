import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import jwt from 'jsonwebtoken';
import type { Socket } from 'socket.io';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients, redis } from '@/config/redis';
import { tenantMembers, tenants, users } from '@/db/schema';
import { consumeSocketTicket, issueSocketTicket } from '@/modules/auth/socket-tickets';
import { issueTokens, revokeAllUserTokens, verifyAccessToken } from '@/modules/auth/tokens';
import { authenticateSocket } from '@/sockets/auth';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

async function fixture() {
  const [user] = await db
    .insert(users)
    .values({ email: `socket-${randomUUID()}@example.test`, status: 'ACTIVE' })
    .returning();
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Socket fixture', slug: `socket-${randomUUID()}` })
    .returning();
  assert.ok(user);
  assert.ok(tenant);
  await db.insert(tenantMembers).values({ tenantId: tenant.id, userId: user.id });
  return { user, tenant, tokens: await issueTokens(user) };
}

function handshake(token: string, workspaceSlug: string): Promise<Error | undefined> {
  const socket = {
    handshake: { auth: { token, scope: 'tenant', workspaceSlug }, headers: {} },
    data: {},
  } as unknown as Socket;
  return new Promise((resolve) => authenticateSocket(socket, resolve));
}

test('socket tickets are short-lived, encrypted at rest, audience restricted and single-use', async () => {
  const { tenant, tokens } = await fixture();
  const ticket = await issueSocketTicket(tokens.accessToken, {
    scope: 'tenant',
    workspaceSlug: tenant.slug,
  });
  const payload = jwt.verify(ticket, env.JWT_ACCESS_SECRET, { audience: 'socket' });
  assert.ok(typeof payload !== 'string' && payload.jti && payload.exp && payload.iat);
  assert.equal(payload.exp - payload.iat, 60);
  assert.throws(() => verifyAccessToken(ticket));
  assert.ok(!(await redis.get(`auth:socket-ticket:${payload.jti}`))?.includes(tokens.accessToken));
  await assert.rejects(consumeSocketTicket(ticket, 'platform'));
  await assert.rejects(consumeSocketTicket(ticket, 'tenant', 'another-workspace'));
  assert.equal(await consumeSocketTicket(ticket, 'tenant', tenant.slug), tokens.accessToken);
  await assert.rejects(consumeSocketTicket(ticket, 'tenant', tenant.slug));
});

test('handshakes reject API tokens and revalidate the underlying session after ticket issuance', async () => {
  const { user, tenant, tokens } = await fixture();
  assert.ok(await handshake(tokens.accessToken, tenant.slug));
  const valid = await issueSocketTicket(tokens.accessToken, {
    scope: 'tenant',
    workspaceSlug: tenant.slug,
  });
  assert.equal(await handshake(valid, tenant.slug), undefined);
  const revoked = await issueSocketTicket(tokens.accessToken, {
    scope: 'tenant',
    workspaceSlug: tenant.slug,
  });
  await revokeAllUserTokens(user.id);
  assert.ok(await handshake(revoked, tenant.slug));
  await assert.rejects(
    issueSocketTicket(tokens.accessToken, { scope: 'tenant', workspaceSlug: tenant.slug }),
  );
});
