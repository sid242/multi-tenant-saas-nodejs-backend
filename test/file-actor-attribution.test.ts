import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { drizzle } from 'drizzle-orm/pg-proxy';

import { closeDb, type DbExecutor } from '@/config/db';
import * as filesRepo from '@/modules/files/files.repository';

after(closeDb);

const tenantId = '00000000-0000-4000-8000-000000000001';
const userId = '00000000-0000-4000-8000-000000000002';
const memberId = '00000000-0000-4000-8000-000000000003';
const forgedMemberId = '00000000-0000-4000-8000-000000000004';
const fileId = '00000000-0000-4000-8000-000000000005';

const operations: {
  table: string;
  actorColumn: string;
  legacyColumn: string;
  create: (executor: DbExecutor) => Promise<unknown>;
}[] = [
  {
    table: 'File',
    actorColumn: 'ownerMemberId',
    legacyColumn: 'ownerId',
    create: (executor) =>
      filesRepo.createFile(
        {
          tenantId,
          ownerId: userId,
          ownerMemberId: forgedMemberId,
          key: 'test/file',
          filename: 'test.txt',
          contentType: 'text/plain',
        },
        executor,
      ),
  },
  {
    table: 'FileFolder',
    actorColumn: 'createdByMemberId',
    legacyColumn: 'createdBy',
    create: (executor) =>
      filesRepo.createFolder(
        {
          tenantId,
          createdBy: userId,
          createdByMemberId: forgedMemberId,
          name: 'Test',
        },
        executor,
      ),
  },
  {
    table: 'FileShare',
    actorColumn: 'createdByMemberId',
    legacyColumn: 'createdBy',
    create: (executor) =>
      filesRepo.createShare(
        {
          tenantId,
          createdBy: userId,
          createdByMemberId: forgedMemberId,
          fileId,
          tokenHash: 'synthetic-hash',
        },
        executor,
      ),
  },
  {
    table: 'FileVersion',
    actorColumn: 'createdByMemberId',
    legacyColumn: 'createdBy',
    create: (executor) =>
      filesRepo.createVersion(
        {
          tenantId,
          createdBy: userId,
          createdByMemberId: forgedMemberId,
          fileId,
          key: 'test/version',
          versionNumber: 1,
        },
        executor,
      ),
  },
];

for (const operation of operations) {
  for (const hasMembership of [true, false]) {
    test(`L1: ${operation.table} stamps tenant-bound actor (membership=${hasMembership})`, async () => {
      const queries: { sql: string; params: unknown[] }[] = [];
      // Execute real Drizzle query generation through a transport double, without a live DB.
      const executor = drizzle(async (sql, params: unknown[]) => {
        queries.push({ sql, params });
        return { rows: sql.startsWith('select') && hasMembership ? [[memberId]] : [] };
      }) as unknown as DbExecutor;

      await operation.create(executor);
      assert.equal(queries.length, 2);
      const lookup = queries[0];
      assert.ok(lookup);
      assert.match(lookup.sql, /from "TenantMember"/);
      assert.match(lookup.sql, /"tenantId" = \$1/);
      assert.match(lookup.sql, /"userId" = \$2/);
      assert.deepEqual(lookup.params, [tenantId, userId, 1]);

      const insert = queries[1];
      assert.ok(insert);
      assert.ok(insert.sql.startsWith(`insert into "${operation.table}"`));
      assert.ok(!insert.params.includes(forgedMemberId));
      const match = insert.sql.match(/\(([^)]+)\) values \(([^)]+)\)/);
      assert.ok(match);
      const columns = match[1]?.split(',').map((column) => column.trim().replaceAll('"', '')) ?? [];
      const values = match[2]?.split(',').map((value) => value.trim()) ?? [];
      const insertedValue = (column: string): unknown => {
        const index = columns.indexOf(column);
        assert.ok(index >= 0);
        const placeholder = values[index];
        assert.ok(placeholder);
        assert.ok(placeholder.startsWith('$'));
        return insert.params[Number(placeholder.slice(1)) - 1];
      };
      assert.equal(insertedValue(operation.actorColumn), hasMembership ? memberId : null);
      assert.equal(insertedValue(operation.legacyColumn), userId);
      assert.equal(insertedValue('tenantId'), tenantId);
    });
  }
}
