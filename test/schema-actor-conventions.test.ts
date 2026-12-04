import assert from 'node:assert/strict';
import { test } from 'node:test';
import { foreignKey, pgTable, uuid } from 'drizzle-orm/pg-core';

import { auditActorConventions } from '@/db/schema/actor-conventions';
import { users } from '@/db/schema/identity/users';
import { tenantMembers } from '@/db/schema/tenancy/tenant-members';

test('schema audit rejects ambiguous new actor names and misleading MemberId references', () => {
  const invalid = pgTable('NewBusinessRecord', {
    createdBy: uuid('createdBy'),
    creatorMemberId: uuid('creatorMemberId').references(() => users.id),
  });
  assert.equal(auditActorConventions([invalid]).length, 2);
});

test('schema audit accepts tenant-consistent member references and explicit legacy exceptions', () => {
  const valid = pgTable(
    'NewBusinessRecord',
    {
      tenantId: uuid('tenantId'),
      createdByMemberId: uuid('createdByMemberId'),
    },
    (table) => [
      foreignKey({
        columns: [table.tenantId, table.createdByMemberId],
        foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      }),
    ],
  );
  const legacy = pgTable('File', { ownerId: uuid('ownerId') });
  assert.deepEqual(auditActorConventions([valid, legacy]), []);
});
