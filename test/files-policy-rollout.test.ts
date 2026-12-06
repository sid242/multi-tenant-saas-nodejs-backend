import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import express from 'express';
import postgres from 'postgres';
import { z } from 'zod';

import { closeDb, db, type DatabaseTransaction } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  auditLogs,
  fileFolders,
  files,
  policies,
  rolePolicies,
  roles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { runWithTenantDb } from '@/db/tenancy/context';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { invalidateAuthorizationCache } from '@/lib/authorization-cache';
import { errorHandler } from '@/middleware/error';
import { validate } from '@/middleware/validate';
import { buildActorContextForMember } from '@/modules/access/pbac/context/actor-context.service';
import { requirePolicyReadContext } from '@/modules/access/pbac/context/pbac.resource-scope';
import * as controller from '@/modules/files/files.controller';
import { createShareDto, fileIdParamDto, updateFileDto } from '@/modules/files/files.dto';
import { requireFilePolicy } from '@/modules/files/files.policy';
import * as searchRepo from '@/modules/search/search.repository';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const tenantId = randomUUID(),
  otherTenantId = randomUUID();
const userId = randomUUID(),
  otherUserId = randomUUID();
const memberId = randomUUID(),
  otherMemberId = randomUUID(),
  roleId = randomUUID();
const ownFileId = randomUUID(),
  otherFileId = randomUUID(),
  foreignFileId = randomUUID();
const ownFolderId = randomUUID(),
  otherFolderId = randomUUID();
let server: Server;
let base = '';
let transaction: DatabaseTransaction | undefined;
const dedicatedUrl = process.env.POLICY_TEST_DATABASE_URL;
if (dedicatedUrl) {
  const target = new URL(dedicatedUrl);
  assert.ok(['localhost', '127.0.0.1'].includes(target.hostname));
  assert.ok(target.pathname.startsWith('/codex_wave_acceptance_'));
  assert.notEqual(target.pathname, new URL(process.env.DATABASE_URL!).pathname);
}
const dedicatedClient = dedicatedUrl
  ? postgres(dedicatedUrl, { max: 3, connection: { TimeZone: 'UTC' } })
  : undefined;
const contentDb = dedicatedClient ? drizzle({ client: dedicatedClient }) : db;

before(async () => {
  await db.insert(tenants).values([
    { id: tenantId, name: 'Scoped files', slug: `files-${tenantId}`, status: 'ACTIVE' },
    { id: otherTenantId, name: 'Other files', slug: `files-${otherTenantId}`, status: 'ACTIVE' },
  ]);
  await db.insert(users).values([
    { id: userId, email: `${userId}@example.test` },
    { id: otherUserId, email: `${otherUserId}@example.test` },
  ]);
  await db.insert(tenantMembers).values([
    {
      id: memberId,
      tenantId,
      userId,
      status: 'ACTIVE',
      departmentId: 'unverified-label',
      regionId: 'unverified-region',
    },
    { id: otherMemberId, tenantId, userId: otherUserId, status: 'ACTIVE' },
  ]);
  await db.insert(roles).values({ id: roleId, tenantId, name: 'File actor', scope: 'TENANT' });
  for (const action of ['read', 'update', 'share']) {
    const [policy] = await db
      .insert(policies)
      .values({
        tenantId,
        name: `Own ${action}`,
        resource: 'files',
        action,
        effect: 'allow',
        conditions: {
          all: [
            { attribute: 'resource.ownerMemberId', operator: '$eq', value: 'actor.memberId' },
            ...(action === 'update'
              ? [{ attribute: 'resource.visibility', operator: '$eq', value: 'PRIVATE' }]
              : []),
          ],
        },
      })
      .returning();
    assert.ok(policy);
    await db.insert(rolePolicies).values({ tenantId, roleId, policyId: policy.id });
  }
  if (dedicatedClient) {
    await contentDb.insert(tenants).values(
      await db
        .select()
        .from(tenants)
        .where(inArray(tenants.id, [tenantId, otherTenantId])),
    );
    await contentDb.insert(users).values(
      await db
        .select()
        .from(users)
        .where(inArray(users.id, [userId, otherUserId])),
    );
    await contentDb.insert(tenantMembers).values(
      await db
        .select()
        .from(tenantMembers)
        .where(inArray(tenantMembers.id, [memberId, otherMemberId])),
    );
  }
  await contentDb.insert(fileFolders).values([
    {
      id: ownFolderId,
      tenantId,
      name: 'Own folder',
      createdBy: userId,
      createdByMemberId: memberId,
    },
    {
      id: otherFolderId,
      tenantId,
      name: 'Other folder',
      createdBy: otherUserId,
      createdByMemberId: otherMemberId,
    },
  ]);
  await contentDb.insert(files).values([
    {
      id: ownFileId,
      tenantId,
      ownerId: userId,
      ownerMemberId: memberId,
      filename: 'own.txt',
      key: `fixture/${ownFileId}`,
      contentType: 'text/plain',
      size: 100,
      status: 'UPLOADED',
      scanStatus: 'CLEAN',
    },
    {
      id: otherFileId,
      tenantId,
      ownerId: otherUserId,
      ownerMemberId: otherMemberId,
      filename: 'secret.txt',
      key: `fixture/${otherFileId}`,
      contentType: 'text/plain',
      size: 900,
      status: 'UPLOADED',
      scanStatus: 'CLEAN',
    },
    {
      id: foreignFileId,
      tenantId: otherTenantId,
      ownerId: otherUserId,
      filename: 'foreign.txt',
      key: `fixture/${foreignFileId}`,
      contentType: 'text/plain',
      status: 'UPLOADED',
      scanStatus: 'CLEAN',
    },
  ]);
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.tenant = {
      id: tenantId,
      name: 'Scoped files',
      slug: 'files',
      plan: 'PRO',
      status: 'ACTIVE',
    };
    req.user = { id: userId };
    req.membership = {
      id: memberId,
      roles: req.headers['x-test-owner'] ? ['OWNER'] : ['MEMBER'],
      roleIds: [roleId],
      status: 'ACTIVE',
    };
    req.permissions = [
      'files:read',
      'files:update',
      ...(req.headers['x-test-share'] ? ['files:share'] : []),
      ...(req.headers['x-test-legacy-write'] ? ['files:write'] : []),
    ];
    runWithTenantDb(
      {
        tenantId,
        db: contentDb,
        databaseMode: dedicatedClient ? 'dedicated' : 'shared',
        tx: transaction,
        enforceRls: true,
      },
      next,
    );
  });
  app.get('/search', requirePolicyReadContext, async (_req, res) => {
    res.json(await searchRepo.searchFiles(tenantId, '', 100));
  });
  app.use(requireFilePolicy);
  app.get('/', controller.listFiles);
  app.get('/stats', controller.getStorageStats);
  app.get('/folders', controller.listFolders);
  app.get('/:id/download-url', validate({ params: fileIdParamDto }), controller.getDownloadUrl);
  app.patch(
    '/:id',
    validate({ params: fileIdParamDto, body: updateFileDto }),
    controller.updateFile,
  );
  app.post(
    '/:id/shares',
    validate({ params: fileIdParamDto, body: createShareDto }),
    controller.createShare,
  );
  app.use(errorHandler);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  try {
    if (server)
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve())),
      );
    if (dedicatedClient) {
      await contentDb.transaction(async (tx) => {
        await tx.execute(sql`SET LOCAL app.allow_audit_purge = 'true'`);
        await tx.delete(auditLogs).where(inArray(auditLogs.tenantId, [tenantId, otherTenantId]));
        await tx.delete(tenants).where(inArray(tenants.id, [tenantId, otherTenantId]));
      });
      await contentDb.delete(users).where(inArray(users.id, [userId, otherUserId]));
    }
    await db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL app.allow_audit_purge = 'true'`);
      await tx.delete(auditLogs).where(inArray(auditLogs.tenantId, [tenantId, otherTenantId]));
      await tx.delete(tenants).where(inArray(tenants.id, [tenantId, otherTenantId]));
    });
    await db.delete(users).where(inArray(users.id, [userId, otherUserId]));
  } finally {
    await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
    await dedicatedClient?.end({ timeout: 5 });
  }
});

test('unverified legacy labels never become structured organization scope grants', async () => {
  const actor = await buildActorContextForMember({
    tenantId,
    userId,
    memberId,
    roleKeys: ['MEMBER'],
  });
  assert.deepEqual(actor.departmentIds, []);
  assert.deepEqual(actor.geoIds, []);
  const [member] = await db.select().from(tenantMembers).where(eq(tenantMembers.id, memberId));
  assert.equal(member?.departmentId, 'unverified-label');
  assert.equal(member?.regionId, 'unverified-region');
});

test('file lists, counts, folders and storage totals agree with OWN scope; private downloads deny others', async () => {
  const response = await fetch(base);
  assert.equal(response.status, 200);
  const body = z
    .object({ data: z.object({ items: z.array(z.object({ id: z.string() })), total: z.number() }) })
    .parse(await response.json());
  assert.deepEqual(
    body.data.items.map((file) => file.id),
    [ownFileId],
  );
  assert.equal(body.data.total, 1);
  const folders = z
    .object({ data: z.array(z.object({ id: z.string() })) })
    .parse(await (await fetch(`${base}/folders`)).json());
  assert.deepEqual(
    folders.data.map((folder) => folder.id),
    [ownFolderId],
  );
  const stats = z
    .object({ data: z.object({ totalBytes: z.number(), totalFiles: z.number() }) })
    .parse(await (await fetch(`${base}/stats`)).json());
  assert.equal(stats.data.totalBytes, 100);
  assert.equal(stats.data.totalFiles, 1);
  assert.equal((await fetch(`${base}/${otherFileId}/download-url`)).status, 403);
  assert.equal((await fetch(`${base}/${foreignFileId}/download-url`)).status, 404);
});

test('sharing requires its own RBAC verb even when file update and a share policy are granted', async () => {
  assert.equal(
    (
      await fetch(`${base}/${ownFileId}/shares`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-legacy-write': '1' },
        body: '{}',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await fetch(`${base}/${ownFileId}/shares`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-test-share': '1' },
        body: '{}',
      })
    ).status,
    201,
  );
});

test('updates evaluate proposed file state before writing', async () => {
  const response = await fetch(`${base}/${ownFileId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ visibility: 'TENANT' }),
  });
  assert.equal(response.status, 403);
  const [file] = await contentDb.select().from(files).where(eq(files.id, ownFileId));
  assert.equal(file?.visibility, 'PRIVATE');
});

test('OWNER mutation bypass is audited in the same tenant execution context', async () => {
  const rollback = new Error('Rollback audit fixture');
  try {
    await assert.rejects(
      () =>
        withTenantTransaction(
          tenantId,
          async (tx) => {
            transaction = tx;
            const response = await fetch(`${base}/${ownFileId}`, {
              method: 'PATCH',
              headers: { 'content-type': 'application/json', 'x-test-owner': '1' },
              body: JSON.stringify({ filename: 'renamed.txt' }),
            });
            assert.equal(response.status, 200);
            const events = await tx
              .select()
              .from(auditLogs)
              .where(
                and(
                  eq(auditLogs.tenantId, tenantId),
                  eq(auditLogs.action, 'policy.owner_bypass.files.update'),
                ),
              );
            assert.equal(events.length, 1);
            throw rollback;
          },
          contentDb,
        ),
      (error: unknown) => error === rollback,
    );
  } finally {
    transaction = undefined;
  }
});

test('deletedAt is canonical and legacy boolean writes remain compatible', async () => {
  await contentDb.update(files).set({ isDeleted: true }).where(eq(files.id, ownFileId));
  const [deleted] = await contentDb.select().from(files).where(eq(files.id, ownFileId));
  assert.ok(deleted?.deletedAt);
  await contentDb.update(files).set({ deletedAt: null }).where(eq(files.id, ownFileId));
  const [restored] = await contentDb.select().from(files).where(eq(files.id, ownFileId));
  assert.equal(restored?.isDeleted, false);
});

test('global search applies the same row policy and excludes deleted files', async () => {
  const result = z
    .array(z.object({ metadata: z.object({ fileId: z.string() }) }))
    .parse(await (await fetch(`${base}/search`)).json());
  assert.deepEqual(
    result.map((item) => item.metadata.fileId),
    [ownFileId],
  );
  await contentDb.update(files).set({ deletedAt: new Date() }).where(eq(files.id, ownFileId));
  try {
    assert.deepEqual(await (await fetch(`${base}/search`)).json(), []);
  } finally {
    await contentDb.update(files).set({ deletedAt: null }).where(eq(files.id, ownFileId));
  }
});

test('deny policies override scoped file reads and remove counts and totals', async () => {
  const [deny] = await db
    .insert(policies)
    .values({
      tenantId,
      name: 'Deny files',
      resource: 'files',
      action: 'read',
      effect: 'deny',
      conditions: { always: true },
    })
    .returning();
  assert.ok(deny);
  await db.insert(rolePolicies).values({ tenantId, roleId, policyId: deny.id });
  await invalidateAuthorizationCache(tenantId);
  const body = z
    .object({ data: z.object({ items: z.array(z.unknown()), total: z.number() }) })
    .parse(await (await fetch(base)).json());
  assert.equal(body.data.items.length, 0);
  assert.equal(body.data.total, 0);
  assert.deepEqual(await (await fetch(`${base}/search`)).json(), []);
});
