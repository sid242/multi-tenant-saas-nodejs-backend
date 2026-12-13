import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { sql, type SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { Request, Response } from 'express';

import { closeDb, db, type DbExecutor } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import type { NewAuditLog } from '@/db/schema';
import { requireResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';
import { pbacService } from '@/modules/access/pbac/pbac.service';
import { computeAuditRowHash } from '@/modules/audit/audit.crypto';
import { createAuditLog } from '@/modules/audit/audit.repository';
import { assertGeoReady } from '@/modules/geo/geo.service';
import { tenantTasksRepo } from '@/modules/tasks/tenant-tasks.repository';
import { requireTenantClose } from '@/modules/tenants/tenants.policy';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('optional missing geo data has a deterministic unavailable contract', async (t) => {
  t.mock.method(db, 'execute', async () => [{ ready: false }]);
  await assert.rejects(assertGeoReady(), (error: unknown) => {
    const unavailable = error as { status?: number; code?: string };
    return unavailable.status === 503 && unavailable.code === 'GEO_UNAVAILABLE';
  });
});

test('task outbox writes authoritative tenant identity in the caller transaction', async () => {
  let inserted: Record<string, unknown> | undefined;
  const executor = {
    insert: () => ({
      values: (value: Record<string, unknown>) => {
        inserted = value;
        return { returning: async () => [value] };
      },
    }),
  } as unknown as DbExecutor;
  await tenantTasksRepo.emitOutbox(
    {
      tenantId: 'tenant-a',
      taskId: 'task-a',
      eventType: 'task.comment_added',
      payload: { tenantId: 'forged', taskId: 'forged' },
    },
    executor,
  );
  assert.equal(inserted?.tenantId, 'tenant-a');
  assert.deepEqual(inserted?.payload, { tenantId: 'tenant-a', taskId: 'task-a', scope: 'TENANT' });
});

test('canonical audit append hashes the exact timestamp persisted to the database', async () => {
  let inserted: NewAuditLog | undefined;
  const executor = {
    transaction: async (callback: (tx: DbExecutor) => Promise<unknown>) => callback(executor),
    execute: async () => [],
    select: () => ({
      from: () => ({ where: () => ({ orderBy: () => ({ limit: async () => [] }) }) }),
    }),
    insert: () => ({
      values: (value: NewAuditLog) => {
        inserted = value;
        return { returning: async () => [value] };
      },
    }),
  } as unknown as DbExecutor;
  await createAuditLog({ tenantId: 'tenant-a', action: 'TEST.APPEND' }, executor);
  assert.ok(inserted?.createdAt instanceof Date);
  const data = inserted!;
  assert.equal(
    data.rowHash,
    computeAuditRowHash(data.prevHash, { ...data, createdAt: data.createdAt! }),
  );
  assert.notEqual(
    data.rowHash,
    computeAuditRowHash(data.prevHash, { ...data, action: 'TAMPERED', createdAt: data.createdAt! }),
  );
});

for (const [roles, support] of [
  [['ADMIN'], false],
  [['CUSTOM'], false],
  [['OWNER'], true],
] as const) {
  test(`closure denies ${roles.join(',')} with support=${support} despite delegated permission`, async () => {
    const req = {
      membership: { roles: [...roles] },
      permissions: ['*', 'tenants:close'],
      isSupportSession: support,
    } as unknown as Request;
    let error: unknown;
    requireTenantClose(req, {} as Response, (err) => {
      error = err;
    });
    assert.equal((error as { status: number }).status, 403);
  });
}

test('task list applies PBAC predicates to both rows and counts before successful serialization', async (t) => {
  const scopes: SQL[] = [];
  t.mock.method(pbacService, 'compileQueryScope', async () => ({
    hasDenyAll: false,
    hasUnconditionalAllow: false,
    sqlClause: sql`"Task"."status" = 'TODO'`,
  }));
  const chain = {
    from: () => chain,
    where: (where: SQL) => {
      scopes.push(where);
      return chain;
    },
    orderBy: () => chain,
    limit: () => chain,
    offset: async () => [],
    then: (resolve: (value: unknown[]) => unknown) => Promise.resolve([{ count: 0 }]).then(resolve),
  };
  const executor = { select: () => chain } as unknown as DbExecutor;
  const req = {
    tenant: { id: 'tenant-a' },
    user: { id: 'user-a' },
    membership: { id: 'member-a', roles: ['ADMIN'], roleIds: ['role-a'] },
  } as unknown as Request;
  const response = { statusCode: 200, json: (value: unknown) => value } as unknown as Response;
  await new Promise<void>((resolve, reject) => {
    void requireResourcePolicy({ resource: 'tasks', action: 'read' })(req, response, (error) => {
      if (error) return reject(error);
      void tenantTasksRepo
        .list(
          { tenantId: 'tenant-a', memberId: 'member-a', permissions: ['tasks:read'] },
          { page: 1, limit: 20, sortBy: 'createdAt', sortOrder: 'desc' },
          executor,
        )
        .then(() => {
          assert.equal(req.policyScopeApplied, true);
          response.json({});
          resolve();
        }, reject);
    });
  });
  assert.equal(scopes.length, 2);
  for (const scope of scopes) assert.ok(new PgDialect().sqlToQuery(scope).sql.includes("'TODO'"));
});
