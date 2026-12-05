import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  addresses,
  files,
  roles,
  tenantInvitations,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import * as rbacRepo from '@/modules/access/rbac/rbac.repository';
import { addressRepo } from '@/modules/addresses/addresses.repository';
import * as filesRepo from '@/modules/files/files.repository';
import * as invitationsRepo from '@/modules/identity/invitations/invitations.repository';
import * as tenantsRepo from '@/modules/tenants/tenants.repository';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

const createdTenantIds: string[] = [];
const createdUserIds: string[] = [];

after(async () => {
  for (const tenantId of createdTenantIds) {
    await db
      .delete(tenants)
      .where(eq(tenants.id, tenantId))
      .catch(() => {});
  }
  for (const userId of createdUserIds) {
    await db
      .delete(users)
      .where(eq(users.id, userId))
      .catch(() => {});
  }
  await closeQueues();
  await closeSocketEmitter();
  await closeRedisClients();
  await closeDb();
});

test('R6: tenant-scoped repository mutations and reads block cross-tenant IDs', async () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  createdTenantIds.push(tenantA, tenantB);
  createdUserIds.push(userA, userB);

  await db.insert(tenants).values([
    {
      id: tenantA,
      name: `Repo A ${tenantA.slice(0, 6)}`,
      slug: `repo-a-${tenantA.slice(0, 8)}`,
      status: 'ACTIVE',
      databaseMode: 'shared',
    },
    {
      id: tenantB,
      name: `Repo B ${tenantB.slice(0, 6)}`,
      slug: `repo-b-${tenantB.slice(0, 8)}`,
      status: 'ACTIVE',
      databaseMode: 'shared',
    },
  ]);

  await db.insert(users).values([
    {
      id: userA,
      email: `repo-a-${userA}@example.com`,
      firstName: 'Repo',
      lastName: 'A',
      status: 'ACTIVE',
    },
    {
      id: userB,
      email: `repo-b-${userB}@example.com`,
      firstName: 'Repo',
      lastName: 'B',
      status: 'ACTIVE',
    },
  ]);

  let memberBId = '';
  let roleBId = '';
  let addressBId = '';

  await withTenantTransaction(tenantB, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId: tenantB, userId: userB, status: 'ACTIVE' })
      .returning();
    memberBId = m!.id;

    const [r] = await tx
      .insert(roles)
      .values({ tenantId: tenantB, name: 'CustomRoleB', isSystem: false })
      .returning();
    roleBId = r!.id;

    await tx.insert(files).values({
      tenantId: tenantB,
      ownerId: userB,
      filename: 'secret-b.pdf',
      key: `tenants/${tenantB}/files/secret-b.pdf`,
      contentType: 'application/pdf',
      size: 100,
      status: 'UPLOADED',
      scanStatus: 'CLEAN',
      isDeleted: false,
    });

    const [addr] = await tx
      .insert(addresses)
      .values({
        tenantId: tenantB,
        ownerType: 'TENANT',
        ownerId: tenantB,
        type: 'OTHER',
        line1: '100 Secret St',
        countryCode: 'IN',
        postalCode: '400001',
      })
      .returning();
    addressBId = addr!.id;
  });

  await withTenantTransaction(tenantA, async () => {
    const updatedMeta = await tenantsRepo.updateTenantMemberMetadata(tenantA, memberBId, {
      jobTitle: 'Hacked',
    });
    assert.equal(updatedMeta, null);

    const updatedStatus = await tenantsRepo.updateTenantMemberStatus(
      tenantA,
      memberBId,
      'SUSPENDED',
    );
    assert.equal(updatedStatus, null);

    const deletedRole = await rbacRepo.deleteRole(roleBId, tenantA);
    assert.equal(deletedRole, false);

    const tenantAFiles = await filesRepo.findAll(tenantA);
    assert.equal(tenantAFiles.length, 0);

    const updatedAddr = await addressRepo.updateAddress(
      addressBId,
      { ownerType: 'TENANT', ownerId: tenantA, tenantId: tenantA },
      { line1: 'Tampered' },
    );
    assert.equal(updatedAddr, null);

    const deletedAddr = await addressRepo.softDeleteAddress(addressBId, {
      ownerType: 'TENANT',
      ownerId: tenantA,
      tenantId: tenantA,
    });
    assert.equal(deletedAddr, null);
  });
});

test('D7: executeAcceptanceTransaction atomically consumes PENDING invitation once under concurrency', async () => {
  const tenantId = randomUUID();
  const inviterId = randomUUID();
  const inviteeId = randomUUID();
  createdTenantIds.push(tenantId);
  createdUserIds.push(inviterId, inviteeId);

  await db.insert(tenants).values({
    id: tenantId,
    name: `Invite Atomic ${tenantId.slice(0, 6)}`,
    slug: `inv-at-${tenantId.slice(0, 8)}`,
    status: 'ACTIVE',
    databaseMode: 'shared',
  });
  await db.insert(users).values([
    {
      id: inviterId,
      email: `inviter-${inviterId}@example.com`,
      firstName: 'Inviter',
      lastName: 'User',
      status: 'ACTIVE',
    },
    {
      id: inviteeId,
      email: `invitee-${inviteeId}@example.com`,
      firstName: 'Invitee',
      lastName: 'User',
      status: 'ACTIVE',
    },
  ]);

  let roleId = '';
  let invitationId = '';

  await withTenantTransaction(tenantId, async (tx) => {
    const [r] = await tx
      .insert(roles)
      .values({ tenantId, name: 'MemberRole', isSystem: false })
      .returning();
    roleId = r!.id;

    const [inv] = await tx
      .insert(tenantInvitations)
      .values({
        tenantId,
        email: `invitee-${inviteeId}@example.com`,
        roleId,
        invitedByUserId: inviterId,
        tokenHash: createHash('sha256').update(randomUUID()).digest('hex'),
        status: 'PENDING',
        expiresAt: new Date(Date.now() + 3600_000),
      })
      .returning();
    invitationId = inv!.id;
  });

  const [first, second] = await Promise.allSettled([
    withTenantTransaction(tenantId, (tx) =>
      invitationsRepo.executeAcceptanceTransaction(
        { tenantId, userId: inviteeId, roleId, invitationId },
        tx,
      ),
    ),
    withTenantTransaction(tenantId, (tx) =>
      invitationsRepo.executeAcceptanceTransaction(
        { tenantId, userId: inviteeId, roleId, invitationId },
        tx,
      ),
    ),
  ]);

  const fulfilled = [first, second].filter((r) => r.status === 'fulfilled');
  const rejected = [first, second].filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
  assert.match(String(rejected[0]!.reason), /already been accepted or revoked/i);
});
