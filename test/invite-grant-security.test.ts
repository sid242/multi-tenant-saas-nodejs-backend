import assert from 'node:assert/strict';
import { test } from 'node:test';

import { groupsRepo } from '@/modules/access/groups/groups.repository';
import { addMemberToTenant } from '@/modules/access/members/tenants-members.service';
import { rbacRepo } from '@/modules/access/rbac/rbac.repository';

const tenantId = '11111111-1111-4111-8111-111111111111';
const groupId = '22222222-2222-4222-8222-222222222222';
const actorId = '33333333-3333-4333-8333-333333333333';

test('invitation rejects a group that would grant the Owner role before creating a user', async (t) => {
  const baseRole = {
    id: '44444444-4444-4444-8444-444444444444',
    code: 'MEMBER',
    name: 'Member',
    tenantId: null,
    isSystem: true,
    scope: 'TENANT',
    isActive: true,
  } as Awaited<ReturnType<typeof rbacRepo.findRolesByTenant>>[number];
  t.mock.method(rbacRepo, 'findRolesByTenant', async () => [baseRole]);
  t.mock.method(
    groupsRepo,
    'findGroupById',
    async () =>
      ({ status: 'ACTIVE' }) as NonNullable<Awaited<ReturnType<typeof groupsRepo.findGroupById>>>,
  );
  t.mock.method(groupsRepo, 'listGroupRoles', async () => [
    { ...baseRole, code: 'OWNER', name: 'Owner', permissions: ['*'] },
  ]);
  t.mock.method(
    rbacRepo,
    'getEffectivePermissions',
    async () =>
      ({ roles: ['ADMIN'], permissions: ['members:invite'] }) as Awaited<
        ReturnType<typeof rbacRepo.getEffectivePermissions>
      >,
  );

  await assert.rejects(
    addMemberToTenant(tenantId, actorId, {
      email: 'invitee@example.test',
      role: 'MEMBER',
      groupIds: [groupId],
      expiresInHours: 48,
    }),
    { status: 403 },
  );
});
