import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  addresses,
  fileFolders,
  files,
  fileShares,
  fileVersions,
  leads,
  notifications,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { addressRepo } from '@/modules/addresses/addresses.repository';
import * as filesRepo from '@/modules/files/files.repository';
import { listLeadsQueryDto } from '@/modules/leads/leads.dto';
import { leadsRepo } from '@/modules/leads/leads.repository';
import { leadsService } from '@/modules/leads/leads.service';
import * as notificationRepo from '@/modules/notifications/notifications.repository';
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

test('J1: session timezone is UTC and zero naive timestamp columns remain in public schema', async () => {
  const tzRows = await db.execute(sql`SHOW TIME ZONE`);
  const tz = (tzRows[0] as Record<string, unknown> | undefined)?.TimeZone;
  assert.equal(tz, 'UTC');

  const naiveRows = await db.execute(sql`
    SELECT count(*)::int AS cnt
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND data_type = 'timestamp without time zone'
  `);
  const naiveCount = Number((naiveRows[0] as Record<string, unknown> | undefined)?.cnt ?? -1);
  assert.equal(naiveCount, 0);
});

test('L1/J5/I4: Lead member actor FKs, Address userId/memberId cascade & LocalityKind, and Tenant CHECKs enforce invariants', async () => {
  const tenantA = randomUUID();
  const tenantB = randomUUID();
  const userA = randomUUID();
  const userB = randomUUID();
  createdTenantIds.push(tenantA, tenantB);
  createdUserIds.push(userA, userB);

  await assert.rejects(
    () =>
      db.insert(tenants).values({
        id: randomUUID(),
        name: 'Invalid Mode',
        slug: `bad-mode-${randomUUID().slice(0, 8)}`,
        databaseMode: 'invalid_mode',
      }),
    (err: { cause?: { message?: string }; message?: string }) =>
      /Tenant_databaseMode_check/i.test(String(err?.cause?.message ?? err?.message)),
  );

  await db.insert(tenants).values([
    {
      id: tenantA,
      name: `Wave2 A ${tenantA.slice(0, 6)}`,
      slug: `w2-a-${tenantA.slice(0, 8)}`,
      status: 'ACTIVE',
      databaseMode: 'shared',
    },
    {
      id: tenantB,
      name: `Wave2 B ${tenantB.slice(0, 6)}`,
      slug: `w2-b-${tenantB.slice(0, 8)}`,
      status: 'ACTIVE',
      databaseMode: 'shared',
    },
  ]);

  await db.insert(users).values([
    {
      id: userA,
      email: `w2-a-${userA}@example.com`,
      firstName: 'W2',
      lastName: 'A',
      status: 'ACTIVE',
    },
    {
      id: userB,
      email: `w2-b-${userB}@example.com`,
      firstName: 'W2',
      lastName: 'B',
      status: 'ACTIVE',
    },
  ]);

  let memberAId = '';
  let memberBId = '';

  await withTenantTransaction(tenantA, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId: tenantA, userId: userA, status: 'ACTIVE' })
      .returning();
    memberAId = m!.id;
  });

  await withTenantTransaction(tenantB, async (tx) => {
    const [m] = await tx
      .insert(tenantMembers)
      .values({ tenantId: tenantB, userId: userB, status: 'ACTIVE' })
      .returning();
    memberBId = m!.id;
  });

  await withTenantTransaction(tenantA, async (tx) => {
    const scopedDb = tx as unknown as typeof db;
    const input = {
      name: 'Assignment test',
      email: 'assignment@example.test',
      status: 'new' as const,
      value: 0,
      isConfidential: false,
    };
    const assigned = await leadsService.createLead(
      tenantA,
      { ...input, assignedMemberId: memberAId },
      userA,
      scopedDb,
    );
    assert.equal(assigned.assignedMemberId, memberAId);
    await assert.rejects(
      () =>
        leadsService.createLead(
          tenantA,
          { ...input, assignedMemberId: memberBId },
          userA,
          scopedDb,
        ),
      { status: 400, message: 'Invalid assigned member' },
    );
    await assert.rejects(
      () =>
        leadsService.updateLead(
          tenantA,
          assigned.id,
          { assignedMemberId: memberBId },
          userA,
          undefined,
          undefined,
          true,
          scopedDb,
        ),
      { status: 400, message: 'Invalid assigned member' },
    );
    await tx
      .update(tenantMembers)
      .set({ status: 'SUSPENDED' })
      .where(eq(tenantMembers.id, memberAId));
    await assert.rejects(
      () =>
        leadsService.createLead(
          tenantA,
          { ...input, assignedMemberId: memberAId },
          userA,
          scopedDb,
        ),
      { status: 400, message: 'Invalid assigned member' },
    );
    await tx.update(tenantMembers).set({ status: 'ACTIVE' }).where(eq(tenantMembers.id, memberAId));
    const unassigned = await leadsService.updateLead(
      tenantA,
      assigned.id,
      { assignedMemberId: null },
      userA,
      undefined,
      undefined,
      true,
      scopedDb,
    );
    assert.equal(unassigned.assignedMemberId, null);
    assert.equal(listLeadsQueryDto.safeParse({ search: 'x'.repeat(100) }).success, true);
    assert.equal(listLeadsQueryDto.safeParse({ search: 'x'.repeat(101) }).success, false);
    // Dual-write createdByMemberId / updatedByMemberId on Lead
    const createdLead = await leadsRepo.createLead(
      tenantA,
      {
        name: 'Wave2 Lead',
        email: 'lead@w2.local',
        status: 'new',
        value: 100,
        isConfidential: false,
      },
      userA,
      tx as unknown as typeof db,
    );
    assert.equal(createdLead.createdBy, userA);
    assert.equal(createdLead.createdByMemberId, memberAId);
    assert.equal(createdLead.updatedByMemberId, memberAId);

    const folder = await filesRepo.createFolder(
      { tenantId: tenantA, name: 'Actor test', createdBy: userA, createdByMemberId: memberBId },
      tx,
    );
    assert.equal(folder.createdByMemberId, memberAId);
    assert.equal(folder.createdBy, userA);
    const file = await filesRepo.createFile(
      {
        tenantId: tenantA,
        ownerId: userA,
        ownerMemberId: memberBId,
        key: `actor-test/${randomUUID()}`,
        filename: 'actor.txt',
        contentType: 'text/plain',
      },
      tx,
    );
    assert.equal(file.ownerMemberId, memberAId);
    assert.equal(file.ownerId, userA);
    const share = await filesRepo.createShare(
      {
        tenantId: tenantA,
        fileId: file.id,
        tokenHash: randomUUID(),
        createdBy: userA,
        createdByMemberId: memberBId,
      },
      tx,
    );
    assert.equal(share.createdByMemberId, memberAId);
    assert.equal(share.createdBy, userA);
    const version = await filesRepo.createVersion(
      {
        tenantId: tenantA,
        fileId: file.id,
        key: file.key,
        versionNumber: 1,
        createdBy: userA,
        createdByMemberId: memberBId,
      },
      tx,
    );
    assert.equal(version.createdByMemberId, memberAId);
    assert.equal(version.createdBy, userA);

    // Address dual-writes memberId & enforces LocalityKind enum
    const addr = await addressRepo.createAddress(
      {
        ownerType: 'MEMBER',
        ownerId: memberAId,
        tenantId: tenantA,
        type: 'OTHER',
        line1: '123 Wave2 Ave',
        countryCode: 'IN',
        localityKind: 'CITY',
      },
      tx,
    );
    assert.equal(addr.memberId, memberAId);
    assert.equal(addr.localityKind, 'CITY');

    // Deleting TenantMember cascades to Address
    await tx.delete(tenantMembers).where(eq(tenantMembers.id, memberAId));
    const remaining = await tx.select().from(addresses).where(eq(addresses.id, addr.id));
    assert.equal(remaining.length, 0);
  });

  // Cross-tenant member ID must fail composite FK (separate tx so failure doesn't abort sibling assertions)
  await assert.rejects(
    () =>
      withTenantTransaction(tenantA, (tx) =>
        tx.insert(leads).values({
          tenantId: tenantA,
          name: 'Cross Tenant Actor',
          email: 'x@w2.local',
          status: 'new',
          createdByMemberId: memberBId,
        }),
      ),
    (err: { cause?: { message?: string }; message?: string }) =>
      /Lead_tenantId_createdByMemberId_fk/i.test(String(err?.cause?.message ?? err?.message)),
  );

  await assert.rejects(
    () =>
      withTenantTransaction(tenantA, (tx) =>
        tx.execute(
          sql`INSERT INTO "Address" ("ownerType", "ownerId", "tenantId", "type", "line1", "localityKind") VALUES ('MEMBER', ${memberAId}::uuid, ${tenantA}::uuid, 'OTHER', 'Bad', 'PLANET')`,
        ),
      ),
    (err: { cause?: { message?: string }; message?: string }) =>
      /LocalityKind/i.test(String(err?.cause?.message ?? err?.message)),
  );
});

test('H2/J9: structured lead scope preserves legacy labels and rejects stale updates', async () => {
  const tenantId = randomUUID(),
    userId = randomUUID();
  createdTenantIds.push(tenantId);
  createdUserIds.push(userId);
  await db.insert(tenants).values({
    id: tenantId,
    name: 'Lead versions',
    slug: `lead-version-${tenantId}`,
    currency: 'INR',
  });
  await db.insert(users).values({ id: userId, email: `${userId}@example.test` });
  await db.insert(tenantMembers).values({ tenantId, userId, status: 'ACTIVE' });
  const lead = await leadsService.createLead(
    tenantId,
    {
      name: 'Versioned',
      email: 'lead@example.test',
      status: 'new',
      value: 1234,
      isConfidential: false,
      departmentId: 'legacy-department',
      regionId: 'legacy-region',
    },
    userId,
  );
  assert.equal(lead.currency, 'INR');
  assert.equal(lead.version, 1);
  assert.equal(lead.departmentId, 'legacy-department');
  assert.equal(lead.regionId, 'legacy-region');
  assert.equal(lead.departmentScopeId, null);
  const updated = await leadsService.updateLead(
    tenantId,
    lead.id,
    { name: 'Updated', expectedVersion: 1 },
    userId,
    undefined,
    undefined,
    true,
  );
  assert.equal(updated.version, 2);
  await assert.rejects(
    () =>
      leadsService.updateLead(
        tenantId,
        lead.id,
        { name: 'Stale', expectedVersion: 1 },
        userId,
        undefined,
        undefined,
        true,
      ),
    (error: { status?: number }) => error.status === 409,
  );
  assert.equal((await leadsRepo.findLeadById(tenantId, lead.id))?.name, 'Updated');
  await assert.rejects(
    () => leadsService.updateLead(tenantId, lead.id, { name: 'Missing actor' }, userId),
    (error: { status?: number }) => error.status === 403,
  );
});

test('Wave 4: notification list, unread count and mutations stay recipient-scoped', async () => {
  const tenantId = randomUUID(),
    otherTenantId = randomUUID(),
    userId = randomUUID(),
    otherUserId = randomUUID();
  createdTenantIds.push(tenantId, otherTenantId);
  createdUserIds.push(userId, otherUserId);
  await db.insert(tenants).values(
    [tenantId, otherTenantId].map((id) => ({
      id,
      name: 'Notification scope',
      slug: `notification-${id}`,
    })),
  );
  await db
    .insert(users)
    .values([userId, otherUserId].map((id) => ({ id, email: `${id}@example.test` })));
  const ids = Array.from({ length: 4 }, () => randomUUID());
  await db.insert(notifications).values(
    [
      { id: ids[0]!, tenantId, recipientUserId: userId },
      { id: ids[1]!, tenantId: otherTenantId, recipientUserId: userId },
      { id: ids[2]!, tenantId: null, recipientUserId: userId },
      { id: ids[3]!, tenantId, recipientUserId: otherUserId },
    ].map((row) => ({ ...row, type: 'test.scope', title: 'Scoped', body: 'Private notification' })),
  );
  const page = await notificationRepo.findMany(userId, { limit: 100 }, tenantId);
  assert.deepEqual(new Set(page.items.map((item) => item.id)), new Set([ids[0], ids[2]]));
  assert.equal(page.totalUnread, 2);
  const foreignId = ids[3]!;
  assert.equal(await notificationRepo.findById(foreignId, userId), undefined);
  assert.equal(await notificationRepo.markAsRead(foreignId, userId), undefined);
  assert.equal(await notificationRepo.archive(foreignId, userId), undefined);
  assert.equal(await notificationRepo.deleteNotification(foreignId, userId), false);
  assert.equal(await notificationRepo.markAllAsRead(userId, { tenantId }), 2);
  assert.equal(await notificationRepo.countUnread(userId, tenantId), 0);
  assert.equal(await notificationRepo.countUnread(userId, otherTenantId), 1);
  assert.equal(await notificationRepo.countUnread(otherUserId, tenantId), 1);
});

test('J7: file parent, folder, share, version and delete actors cannot cross tenant boundaries', async () => {
  const tenantId = randomUUID(),
    foreignTenantId = randomUUID(),
    userId = randomUUID(),
    memberId = randomUUID();
  createdTenantIds.push(tenantId, foreignTenantId);
  createdUserIds.push(userId);
  await db
    .insert(tenants)
    .values(
      [tenantId, foreignTenantId].map((id) => ({ id, name: 'Integrity', slug: `integrity-${id}` })),
    );
  await db.insert(users).values({ id: userId, email: `${userId}@example.test` });
  await db
    .insert(tenantMembers)
    .values({ id: memberId, tenantId: foreignTenantId, userId, status: 'ACTIVE' });
  const [foreignFolder] = await db
    .insert(fileFolders)
    .values({ tenantId: foreignTenantId, name: 'Foreign', createdBy: userId })
    .returning();
  assert.ok(foreignFolder);
  const [foreignFile] = await db
    .insert(files)
    .values({
      tenantId: foreignTenantId,
      filename: 'Foreign',
      contentType: 'text/plain',
      key: randomUUID(),
      ownerId: userId,
    })
    .returning();
  assert.ok(foreignFile);
  await assert.rejects(
    () =>
      db
        .insert(fileFolders)
        .values({ tenantId, name: 'Invalid', parentId: foreignFolder.id, createdBy: userId }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'FileFolder_tenant_parent_fk',
  );
  await assert.rejects(
    () =>
      db.insert(files).values({
        tenantId,
        filename: 'Invalid',
        contentType: 'text/plain',
        key: randomUUID(),
        ownerId: userId,
        folderId: foreignFolder.id,
      }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'File_tenant_folder_fk',
  );
  await assert.rejects(
    () =>
      db
        .insert(fileShares)
        .values({ tenantId, fileId: foreignFile.id, tokenHash: randomUUID(), createdBy: userId }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'FileShare_tenant_file_fk',
  );
  await assert.rejects(
    () =>
      db.insert(fileVersions).values({
        tenantId,
        fileId: foreignFile.id,
        key: randomUUID(),
        versionNumber: 1,
        createdBy: userId,
      }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'FileVersion_tenant_file_fk',
  );
  await assert.rejects(
    () =>
      db.insert(files).values({
        tenantId,
        filename: 'Invalid actor',
        contentType: 'text/plain',
        key: randomUUID(),
        ownerId: userId,
        deletedByMemberId: memberId,
      }),
    (error: { cause?: { constraint_name?: string } }) =>
      error.cause?.constraint_name === 'File_tenant_deletedByMember_fk',
  );
  const [file] = await db
    .insert(files)
    .values({
      tenantId: foreignTenantId,
      filename: 'Deleted actor',
      contentType: 'text/plain',
      key: randomUUID(),
      ownerId: userId,
      deletedByMemberId: memberId,
      folderId: foreignFolder.id,
    })
    .returning();
  assert.ok(file);
  await db.delete(tenantMembers).where(eq(tenantMembers.id, memberId));
  let [retained] = await db.select().from(files).where(eq(files.id, file.id));
  assert.equal(retained?.tenantId, foreignTenantId);
  assert.equal(retained?.deletedByMemberId, null);
  await db.delete(fileFolders).where(eq(fileFolders.id, foreignFolder.id));
  [retained] = await db.select().from(files).where(eq(files.id, file.id));
  assert.equal(retained?.tenantId, foreignTenantId);
  assert.equal(retained?.folderId, null);
});
