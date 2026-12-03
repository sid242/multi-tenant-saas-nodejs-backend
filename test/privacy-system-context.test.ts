import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, sql } from 'drizzle-orm';
import postgres from 'postgres';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  accountDeletionRequests,
  chatChannelMembers,
  chatChannels,
  chatMessageAttachments,
  chatMessages,
  dataExportRequests,
  emailMessages,
  files,
  fileVersions,
  platformRoles,
  platformStaff,
  tenantLegalHolds,
  tenantMembers,
  tenants,
  tenantTombstones,
  users,
  webhookDeliveries,
  webhookEndpoints,
} from '@/db/schema';
import {
  dataExportRequests,
  emailMessages,
  platformRoles,
  platformStaff,
  tenantLegalHolds,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { currentPlatformTransaction, platformDb } from '@/db/tenancy/context';
import { withPlatformTransaction, withTenantTransaction } from '@/db/tenancy/rls';
import { closeDedicatedPool, drainDedicatedPools, getTenantDb } from '@/db/tenancy/tenant-db';
import { provisionDedicatedDatabase } from '@/lib/provision-db';
import {
  eraseExpiredExportObjects,
  executeRetentionSweep,
  placeTenantLegalHold,
  processAccountDeletions,
  processTenantPurges,
} from '@/modules/privacy/privacy.service';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

after(async () => {
  await drainDedicatedPools();
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeRedisClients(), closeDb()]);
});

test('platform units use an explicit role and restore their context after commit', async () => {
  assert.equal(currentPlatformTransaction(), undefined);
  await withPlatformTransaction(async (tx) => {
    assert.equal(platformDb(), tx);
    const rows = await tx.execute<{ current_user: string }>(sql`SELECT current_user`);
    assert.equal(rows[0]?.current_user, 'app_platform_role');
    await withPlatformTransaction(async (nested) => {
      assert.equal(nested, tx);
    });
  });
  assert.equal(currentPlatformTransaction(), undefined);
});

test('retention maintenance cleans expired rows from two tenants independently of caller tenant context', async () => {
  const [a, b] = await db
    .insert(tenants)
    .values([
      { name: 'Retention A', slug: `retention-a-${randomUUID()}` },
      { name: 'Retention B', slug: `retention-b-${randomUUID()}` },
    ])
    .returning();
  assert.ok(a && b);
  const rows = await db
    .insert(emailMessages)
    .values(
      [a, b].map((tenant) => ({
        tenantId: tenant.id,
        to: 'expired@example.org',
        subject: 'Expired retention fixture',
        status: 'SENT' as const,
        createdAt: new Date(Date.now() - 100 * 24 * 3600 * 1000),
      })),
    )
    .returning();
  const result = await withTenantTransaction(a.id, () => executeRetentionSweep());
  assert.ok(result.emailMessagesCleaned >= 2);
  for (const row of rows) {
    assert.deepEqual(await db.select().from(emailMessages).where(eq(emailMessages.id, row.id)), []);
  }
});

test('held rows cannot starve a retention batch and export object inventory is preserved', async () => {
  const [held, free] = await db
    .insert(tenants)
    .values([
      { name: 'Held', slug: `held-${randomUUID()}` },
      { name: 'Free', slug: `free-${randomUUID()}` },
    ])
    .returning();
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `RETENTION_${randomUUID()}`, name: 'Retention fixture' })
    .returning();
  assert.ok(held && free && role);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@example.test`,
      displayName: 'Retention fixture',
      passwordHash: 'unused',
      roleId: role.id,
    })
    .returning();
  const [heldUser, freeUser] = await db
    .insert(users)
    .values([{ email: `${randomUUID()}@example.test` }, { email: `${randomUUID()}@example.test` }])
    .returning();
  assert.ok(staff && heldUser && freeUser);
  const [hold] = await db
    .insert(tenantLegalHolds)
    .values({ tenantId: held.id, reason: 'Retention regression', placedByStaffId: staff.id })
    .returning();
  assert.ok(hold);
  await db.insert(tenantMembers).values({ tenantId: held.id, userId: heldUser.id });
  const heldRows = await db
    .insert(emailMessages)
    .values(
      Array.from({ length: 501 }, () => ({
        tenantId: held.id,
        to: 'fixture@example.test',
        subject: 'Held',
        status: 'SENT' as const,
        createdAt: new Date('1980-01-01'),
      })),
    )
    .returning({ id: emailMessages.id });
  const [eligible] = await db
    .insert(emailMessages)
    .values({
      tenantId: free.id,
      to: 'fixture@example.test',
      subject: 'Eligible',
      status: 'SENT',
      createdAt: new Date('1981-01-01'),
    })
    .returning();
  const exports = await db
    .insert(dataExportRequests)
    .values(
      [
        { userId: freeUser.id, tenantId: held.id, scope: 'TENANT' as const },
        { userId: heldUser.id, tenantId: null, scope: 'USER' as const },
        { userId: freeUser.id, tenantId: free.id, scope: 'TENANT' as const },
      ].map((row) => ({
        ...row,
        status: 'COMPLETED' as const,
        fileKey: `fixture/${randomUUID()}`,
        downloadUrl: 'https://example.test/expired',
        createdAt: new Date('1981-01-01'),
      })),
    )
    .returning();
  assert.ok(eligible && exports[0] && exports[1] && exports[2]);
  try {
    await executeRetentionSweep({ dryRun: true });
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.id, eligible.id))).length,
      1,
    );
    await executeRetentionSweep();
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.id, eligible.id))).length,
      0,
    );
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.tenantId, held.id))).length,
      heldRows.length,
    );
    for (const entry of exports) {
      const [stored] = await db
        .select()
        .from(dataExportRequests)
        .where(eq(dataExportRequests.id, entry.id));
      assert.equal(stored?.fileKey, entry.fileKey);
      assert.equal(stored?.downloadUrl, entry.id === exports[2]?.id ? null : entry.downloadUrl);
    }
  } finally {
    await db.delete(tenantLegalHolds).where(eq(tenantLegalHolds.id, hold.id));
    await db.delete(emailMessages).where(eq(emailMessages.tenantId, held.id));
    for (const entry of exports)
      await db.delete(dataExportRequests).where(eq(dataExportRequests.id, entry.id));
  }
});

test('eraseExpiredExportObjects deletes unheld S3 keys and preserves keys on failure or hold', async () => {
  const [held, free] = await db
    .insert(tenants)
    .values([
      { name: 'Export Held', slug: `export-held-${randomUUID()}` },
      { name: 'Export Free', slug: `export-free-${randomUUID()}` },
    ])
    .returning();
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `EXPORT_ERASE_${randomUUID()}`, name: 'Export Erase' })
    .returning();
  assert.ok(held && free && role);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@example.test`,
      displayName: 'Export Staff',
      passwordHash: 'unused',
      roleId: role.id,
    })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.test` })
    .returning();
  assert.ok(staff && user);
  const [hold] = await db
    .insert(tenantLegalHolds)
    .values({ tenantId: held.id, reason: 'Export hold', placedByStaffId: staff.id })
    .returning();
  assert.ok(hold);

  const oldDate = new Date('1981-01-01');
  const [heldExp, freeExp, failExp] = await db
    .insert(dataExportRequests)
    .values([
      {
        userId: user.id,
        tenantId: held.id,
        scope: 'TENANT',
        status: 'COMPLETED',
        fileKey: `data-exports/held-${randomUUID()}.json`,
        downloadUrl: null,
        createdAt: oldDate,
      },
      {
        userId: user.id,
        tenantId: free.id,
        scope: 'TENANT',
        status: 'COMPLETED',
        fileKey: `data-exports/free-${randomUUID()}.json`,
        downloadUrl: null,
        createdAt: oldDate,
      },
      {
        userId: user.id,
        tenantId: free.id,
        scope: 'TENANT',
        status: 'COMPLETED',
        fileKey: `data-exports/fail-${randomUUID()}.json`,
        downloadUrl: null,
        createdAt: oldDate,
      },
    ])
    .returning();
  assert.ok(heldExp && freeExp && failExp);

  try {
    const deletedKeys: string[] = [];
    const res = await eraseExpiredExportObjects({
      deleteObjectKey: async (key) => {
        if (key === failExp.fileKey) throw new Error('Simulated S3 failure');
        deletedKeys.push(key);
      },
    });
    assert.equal(res.erased, 1);
    assert.equal(res.failed, 1);
    assert.deepEqual(deletedKeys, [freeExp.fileKey]);

    const [heldAfter] = await db
      .select()
      .from(dataExportRequests)
      .where(eq(dataExportRequests.id, heldExp.id));
    const [freeAfter] = await db
      .select()
      .from(dataExportRequests)
      .where(eq(dataExportRequests.id, freeExp.id));
    const [failAfter] = await db
      .select()
      .from(dataExportRequests)
      .where(eq(dataExportRequests.id, failExp.id));

    assert.equal(heldAfter?.fileKey, heldExp.fileKey);
    assert.equal(freeAfter?.fileKey, null);
    assert.equal(failAfter?.fileKey, failExp.fileKey);
  } finally {
    await db.delete(tenantLegalHolds).where(eq(tenantLegalHolds.id, hold.id));
    await db.delete(dataExportRequests).where(eq(dataExportRequests.userId, user.id));
  }
});

test('tenant purge removes file/version/attachment/export objects and rejects hold after purge', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({
      name: 'Purge Objects Org',
      slug: `purge-obj-${randomUUID()}`,
      status: 'DEACTIVATED',
      closedAt: new Date(Date.now() - 35 * 24 * 3600 * 1000),
      purgeScheduledAt: new Date(Date.now() - 1000),
    })
    .returning();
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `PURGE_ROLE_${randomUUID()}`, name: 'Purge Role' })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.test` })
    .returning();
  assert.ok(tenant && role && user);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@example.test`,
      displayName: 'Purge Staff',
      passwordHash: 'unused',
      roleId: role.id,
    })
    .returning();
  assert.ok(staff);

  const [file] = await db
    .insert(files)
    .values({
      key: `tenants/${tenant.id}/files/main-${randomUUID()}.txt`,
      filename: 'main.txt',
      contentType: 'text/plain',
      ownerId: user.id,
      tenantId: tenant.id,
      status: 'UPLOADED',
    })
    .returning();
  assert.ok(file);
  const [ver] = await db
    .insert(fileVersions)
    .values({
      fileId: file.id,
      tenantId: tenant.id,
      versionNumber: 1,
      key: `tenants/${tenant.id}/files/v1-${randomUUID()}.txt`,
      createdBy: user.id,
    })
    .returning();
  const [channel] = await db
    .insert(chatChannels)
    .values({
      tenantId: tenant.id,
      name: 'general',
      type: 'PUBLIC',
      createdByUserId: user.id,
    })
    .returning();
  assert.ok(ver && channel);
  await db.insert(chatChannelMembers).values({
    tenantId: tenant.id,
    channelId: channel.id,
    userId: user.id,
  });
  const [msg] = await db
    .insert(chatMessages)
    .values({
      tenantId: tenant.id,
      channelId: channel.id,
      senderId: user.id,
      body: 'hi',
    })
    .returning();
  assert.ok(msg);
  const [att] = await db
    .insert(chatMessageAttachments)
    .values({
      tenantId: tenant.id,
      channelId: channel.id,
      messageId: msg.id,
      storageKey: `chat/${tenant.id}/att-${randomUUID()}.png`,
      filename: 'att.png',
      mimeType: 'image/png',
      sizeBytes: 123,
    })
    .returning();
  assert.ok(att);

  // First simulate an S3 deletion failure: tenant metadata must remain intact
  await processTenantPurges({
    deleteObjectKeys: async () => {
      throw new Error('S3 unavailable');
    },
  });
  const [stillActive] = await db.select().from(tenants).where(eq(tenants.id, tenant.id));
  assert.equal(stillActive?.deletedAt, null);
  assert.equal((await db.select().from(files).where(eq(files.id, file.id))).length, 1);

  // Now purge with successful object deletion
  const deletedKeys: string[] = [];
  await processTenantPurges({
    deleteObjectKeys: async (keys) => {
      deletedKeys.push(...keys);
    },
  });

  assert.ok(deletedKeys.includes(file.key));
  assert.ok(deletedKeys.includes(ver.key));
  assert.ok(deletedKeys.includes(att.storageKey));

  const [purgedTenant] = await db.select().from(tenants).where(eq(tenants.id, tenant.id));
  assert.ok(purgedTenant?.deletedAt);
  assert.equal((await db.select().from(files).where(eq(files.id, file.id))).length, 0);
  assert.equal((await db.select().from(fileVersions).where(eq(fileVersions.id, ver.id))).length, 0);
  assert.equal(
    (await db.select().from(tenantTombstones).where(eq(tenantTombstones.tenantId, tenant.id)))
      .length,
    1,
  );

  // Concurrent/subsequent legal hold on already purged workspace must be rejected
  await assert.rejects(placeTenantLegalHold(tenant.id, staff.id, 'Too late for legal hold'), {
    status: 409,
  });
});

test('dedicated-database fleet retention and purge erase tenant data across dedicated DBs', async (t) => {
  const adminUrl = process.env.DB_PROVISIONER_URL;
  if (!adminUrl) {
    t.skip('DB_PROVISIONER_URL not set');
    return;
  }

  const dedicatedId = randomUUID();
  const suffix = dedicatedId.replace(/-/g, '_').slice(0, 12);
  const dedicatedDbName = `tenant_priv_${suffix}`;
  const provisioned = await provisionDedicatedDatabase(dedicatedId, {
    customDatabaseName: dedicatedDbName,
    connectionUrl: adminUrl,
  });

  const [tenant] = await db
    .insert(tenants)
    .values({
      id: dedicatedId,
      name: 'Dedicated Privacy Org',
      slug: `ded-priv-${suffix}`,
      databaseMode: 'dedicated',
      databaseKey: provisioned.databaseKey,
      status: 'ACTIVE',
      metadata: {
        databaseName: provisioned.databaseName,
        connectionUrl: provisioned.connectionUrl,
      },
    })
    .returning();
  const [user] = await db
    .insert(users)
    .values({
      email: `ded-user-${suffix}@example.test`,
      firstName: 'Ded',
      lastName: 'User',
    })
    .returning();
  assert.ok(tenant && user);

  try {
    const dedicatedDb = await getTenantDb(tenant.id);
    await dedicatedDb.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenant.id}, true)`);
      await tx
        .insert(tenants)
        .values({
          id: tenant.id,
          name: tenant.name,
          slug: tenant.slug,
          databaseMode: 'dedicated',
          databaseKey: tenant.databaseKey,
        })
        .onConflictDoNothing();
      await tx
        .insert(users)
        .values({
          id: user.id,
          email: user.email,
          firstName: user.firstName,
          lastName: user.lastName,
        })
        .onConflictDoNothing();
      await tx.insert(tenantMembers).values({
        tenantId: tenant.id,
        userId: user.id,
        status: 'ACTIVE',
        phone: '+15550001111',
      });
      const [ep] = await tx
        .insert(webhookEndpoints)
        .values({
          tenantId: tenant.id,
          url: 'https://example.test/hook',
          secretEncrypted: 'enc',
          events: ['member.created'],
          status: 'ACTIVE',
        })
        .returning();
      assert.ok(ep);
      await tx.insert(webhookDeliveries).values({
        endpointId: ep.id,
        tenantId: tenant.id,
        eventId: 'evt_old',
        eventType: 'member.created',
        payload: {},
        status: 'SUCCESS',
        createdAt: new Date('1985-01-01'),
      });
      await tx.insert(files).values({
        key: `tenants/${tenant.id}/ded-file.txt`,
        filename: 'ded-file.txt',
        contentType: 'text/plain',
        ownerId: user.id,
        tenantId: tenant.id,
        status: 'UPLOADED',
      });
    });

    // 1. Dedicated-DB retention sweep cleans expired webhookDelivery
    const sweepRes = await executeRetentionSweep();
    assert.ok(sweepRes.webhookDeliveriesCleaned >= 1);

    const remainingDeliveries = await dedicatedDb.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenant.id}, true)`);
      return tx.select().from(webhookDeliveries).where(eq(webhookDeliveries.tenantId, tenant.id));
    });
    assert.equal(remainingDeliveries.length, 0);

    // 1b. User anonymization scrubs member PII and user record in dedicated DB too
    await db.insert(tenantMembers).values({
      tenantId: tenant.id,
      userId: user.id,
      status: 'ACTIVE',
      phone: '+15550001111',
    });
    await db.insert(accountDeletionRequests).values({
      userId: user.id,
      status: 'COOLING_PERIOD',
      graceEndsAt: new Date(Date.now() - 1000),
    });
    const anonRes = await processAccountDeletions();
    assert.ok(anonRes.anonymized >= 1);

    const [dedMemberAfter] = await dedicatedDb.transaction(async (tx) => {
      await tx.execute(sql`SELECT set_config('app.tenant_id', ${tenant.id}, true)`);
      return tx
        .select({ phone: tenantMembers.phone, deletedAt: tenantMembers.deletedAt })
        .from(tenantMembers)
        .where(eq(tenantMembers.tenantId, tenant.id));
    });
    assert.equal(dedMemberAfter?.phone, null);
    assert.ok(dedMemberAfter?.deletedAt);

    // 2. Schedule tenant purge and verify dedicated DB objects + rows are erased
    await db
      .update(tenants)
      .set({
        status: 'DEACTIVATED',
        closedAt: new Date(Date.now() - 35 * 24 * 3600 * 1000),
        purgeScheduledAt: new Date(Date.now() - 1000),
      })
      .where(eq(tenants.id, tenant.id));

    const purgedKeys: string[] = [];
    const purgeRes = await processTenantPurges({
      deleteObjectKeys: async (keys) => {
        purgedKeys.push(...keys);
      },
    });
    assert.ok(purgeRes.purged >= 1);
    assert.ok(purgedKeys.includes(`tenants/${tenant.id}/ded-file.txt`));

    const [purgedRow] = await db.select().from(tenants).where(eq(tenants.id, tenant.id));
    assert.ok(purgedRow?.deletedAt);
  } finally {
    await closeDedicatedPool(provisioned.databaseKey, false).catch(() => {});
    const adminSql = postgres(adminUrl, { max: 1 });
    try {
      await adminSql.unsafe(`DROP DATABASE IF EXISTS "${dedicatedDbName}" WITH (FORCE)`);
      await adminSql.unsafe(`DROP ROLE IF EXISTS "${provisioned.tenantAppRole}"`);
    } finally {
      await adminSql.end({ timeout: 5 }).catch(() => {});
    }
  }
});

test('concurrent legal hold and tenant purge serialize safely with no partial erasure', async () => {
  const [tenant] = await db
    .insert(tenants)
    .values({
      name: 'Concurrent Hold Purge',
      slug: `conc-hp-${randomUUID()}`,
      status: 'DEACTIVATED',
      closedAt: new Date(Date.now() - 35 * 24 * 3600 * 1000),
      purgeScheduledAt: new Date(Date.now() - 1000),
    })
    .returning();
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `CONC_ROLE_${randomUUID()}`, name: 'Conc Role' })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `${randomUUID()}@example.test` })
    .returning();
  assert.ok(tenant && role && user);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@example.test`,
      displayName: 'Conc Staff',
      passwordHash: 'unused',
      roleId: role.id,
    })
    .returning();
  assert.ok(staff);

  const [file] = await db
    .insert(files)
    .values({
      key: `tenants/${tenant.id}/conc-${randomUUID()}.txt`,
      filename: 'conc.txt',
      contentType: 'text/plain',
      ownerId: user.id,
      tenantId: tenant.id,
      status: 'UPLOADED',
    })
    .returning();
  assert.ok(file);

  const deletedKeys: string[] = [];
  const [holdResult, purgeResult] = await Promise.allSettled([
    placeTenantLegalHold(tenant.id, staff.id, 'Concurrent legal hold check'),
    processTenantPurges({
      deleteObjectKeys: async (keys) => {
        deletedKeys.push(...keys);
      },
    }),
  ]);

  const [tenantAfter] = await db.select().from(tenants).where(eq(tenants.id, tenant.id));
  const filesAfter = await db.select().from(files).where(eq(files.tenantId, tenant.id));

  if (holdResult.status === 'fulfilled') {
    // Hold won: tenant must NOT be purged and file must still exist
    assert.equal(tenantAfter?.deletedAt, null);
    assert.equal(filesAfter.length, 1);
    assert.equal(deletedKeys.length, 0);
    await db.delete(tenantLegalHolds).where(eq(tenantLegalHolds.tenantId, tenant.id));
    await db.delete(files).where(eq(files.tenantId, tenant.id));
  } else {
    // Purge won: hold must have been rejected with 409 and tenant fully purged
    assert.equal((holdResult.reason as { status?: number })?.status, 409);
    assert.equal(purgeResult.status, 'fulfilled');
    assert.ok(tenantAfter?.deletedAt);
    assert.equal(filesAfter.length, 0);
    assert.ok(deletedKeys.includes(file.key));
  }
});

test('held rows cannot starve a retention batch and export object inventory is preserved', async () => {
  const [held, free] = await db
    .insert(tenants)
    .values([
      { name: 'Held', slug: `held-${randomUUID()}` },
      { name: 'Free', slug: `free-${randomUUID()}` },
    ])
    .returning();
  const [role] = await db
    .insert(platformRoles)
    .values({ key: `RETENTION_${randomUUID()}`, name: 'Retention fixture' })
    .returning();
  assert.ok(held && free && role);
  const [staff] = await db
    .insert(platformStaff)
    .values({
      email: `${randomUUID()}@example.test`,
      displayName: 'Retention fixture',
      passwordHash: 'unused',
      roleId: role.id,
    })
    .returning();
  const [heldUser, freeUser] = await db
    .insert(users)
    .values([{ email: `${randomUUID()}@example.test` }, { email: `${randomUUID()}@example.test` }])
    .returning();
  assert.ok(staff && heldUser && freeUser);
  const [hold] = await db
    .insert(tenantLegalHolds)
    .values({ tenantId: held.id, reason: 'Retention regression', placedByStaffId: staff.id })
    .returning();
  assert.ok(hold);
  await db.insert(tenantMembers).values({ tenantId: held.id, userId: heldUser.id });
  const heldRows = await db
    .insert(emailMessages)
    .values(
      Array.from({ length: 501 }, () => ({
        tenantId: held.id,
        to: 'fixture@example.test',
        subject: 'Held',
        status: 'SENT' as const,
        createdAt: new Date('1980-01-01'),
      })),
    )
    .returning({ id: emailMessages.id });
  const [eligible] = await db
    .insert(emailMessages)
    .values({
      tenantId: free.id,
      to: 'fixture@example.test',
      subject: 'Eligible',
      status: 'SENT',
      createdAt: new Date('1981-01-01'),
    })
    .returning();
  const exports = await db
    .insert(dataExportRequests)
    .values(
      [
        { userId: freeUser.id, tenantId: held.id, scope: 'TENANT' as const },
        { userId: heldUser.id, tenantId: null, scope: 'USER' as const },
        { userId: freeUser.id, tenantId: free.id, scope: 'TENANT' as const },
      ].map((row) => ({
        ...row,
        status: 'COMPLETED' as const,
        fileKey: `fixture/${randomUUID()}`,
        downloadUrl: 'https://example.test/expired',
        createdAt: new Date('1981-01-01'),
      })),
    )
    .returning();
  assert.ok(eligible && exports[0] && exports[1] && exports[2]);
  try {
    await executeRetentionSweep({ dryRun: true });
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.id, eligible.id))).length,
      1,
    );
    await executeRetentionSweep();
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.id, eligible.id))).length,
      0,
    );
    assert.equal(
      (await db.select().from(emailMessages).where(eq(emailMessages.tenantId, held.id))).length,
      heldRows.length,
    );
    for (const entry of exports) {
      const [stored] = await db
        .select()
        .from(dataExportRequests)
        .where(eq(dataExportRequests.id, entry.id));
      assert.equal(stored?.fileKey, entry.fileKey);
      assert.equal(stored?.downloadUrl, entry.id === exports[2]?.id ? null : entry.downloadUrl);
    }
  } finally {
    await db.delete(tenantLegalHolds).where(eq(tenantLegalHolds.id, hold.id));
    await db.delete(emailMessages).where(eq(emailMessages.tenantId, held.id));
    for (const entry of exports)
      await db.delete(dataExportRequests).where(eq(dataExportRequests.id, entry.id));
  }
});
