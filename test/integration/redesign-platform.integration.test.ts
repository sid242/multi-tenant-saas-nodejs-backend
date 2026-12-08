import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { eq, inArray } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { platformRoles, platformStaff, staffNotifications, tenants } from '@/db/schema';
import { listNotificationsQueryDto } from '@/modules/notifications/notifications.dto';
import {
  listStaffNotifications,
  markAllStaffNotificationsRead,
  updateStaffNotification,
} from '@/modules/notifications/staff-notifications.repository';
import { readPlatformSummary } from '@/modules/platform/platform-summary.repository';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

test('staff inbox cursor and read/archive mutations stay isolated to the recipient', async () => {
  const roleId = randomUUID();
  const staffIds = [randomUUID(), randomUUID()];
  await db
    .insert(platformRoles)
    .values({ id: roleId, key: `redesign-${roleId}`, name: 'Redesign test', isActive: false });
  try {
    await db.insert(platformStaff).values(
      staffIds.map((id) => ({
        id,
        roleId,
        email: `${id}@example.test`,
        passwordHash: 'disabled-fixture',
        displayName: 'Redesign fixture',
        status: 'SUSPENDED' as const,
      })),
    );
    const first = staffIds[0];
    const second = staffIds[1];
    assert.ok(first && second);
    const ids = [randomUUID(), randomUUID(), randomUUID()];
    await db.insert(staffNotifications).values(
      ids.map((id, index) => ({
        id,
        recipientStaffId: index === 2 ? second : first,
        type: 'test',
        title: 'Fixture',
        body: 'Test notification',
        createdAt: new Date('2026-12-08T00:00:00Z'),
      })),
    );
    const page = await listStaffNotifications(first, listNotificationsQueryDto.parse({ limit: 1 }));
    assert.equal(page.items.length, 1);
    assert.equal(page.totalUnread, 2);
    assert.ok(page.nextCursor);
    const next = await listStaffNotifications(
      first,
      listNotificationsQueryDto.parse({ limit: 1, cursor: page.nextCursor }),
    );
    assert.equal(next.items.length, 1);
    assert.notEqual(next.items[0]?.id, page.items[0]?.id);
    const otherId = ids[2];
    assert.ok(otherId);
    await assert.rejects(updateStaffNotification(first, otherId, 'archive'), /not found/i);
    await markAllStaffNotificationsRead(first);
    assert.equal(
      (await listStaffNotifications(first, listNotificationsQueryDto.parse({ status: 'unread' })))
        .items.length,
      0,
    );
    assert.equal(
      (await listStaffNotifications(second, listNotificationsQueryDto.parse({ status: 'unread' })))
        .items.length,
      1,
    );
    const ownId = ids[0];
    assert.ok(ownId);
    await updateStaffNotification(first, ownId, 'archive');
    assert.equal(
      (await listStaffNotifications(first, listNotificationsQueryDto.parse({ status: 'archived' })))
        .items[0]?.id,
      ownId,
    );
    await assert.rejects(
      listStaffNotifications(first, listNotificationsQueryDto.parse({ cursor: 'invalid-cursor' })),
      /Invalid notification cursor/,
    );
  } finally {
    await db.delete(platformStaff).where(inArray(platformStaff.id, staffIds));
    await db.delete(platformRoles).where(eq(platformRoles.id, roleId));
  }
});

test('platform summary applies its workspace scope before counts and omits unavailable sections', async () => {
  const visibleIds = [randomUUID(), randomUUID()];
  const hiddenId = randomUUID();
  const ids = [...visibleIds, hiddenId];
  try {
    await db.insert(tenants).values(
      ids.map((id, index) => ({
        id,
        name: 'Redesign summary fixture',
        slug: `redesign-${id}`,
        status: index === 1 ? ('SUSPENDED' as const) : ('ACTIVE' as const),
      })),
    );
    const summary = await readPlatformSummary(
      { tenants: inArray(tenants.id, visibleIds) },
      { staff: false, plans: false, support: false, audit: false, database: false },
    );
    assert.equal(summary.workspaces.total, 2);
    assert.deepEqual(summary.workspaces.byStatus, { ACTIVE: 1, SUSPENDED: 1 });
    assert.equal(summary.staff, null);
    assert.equal(summary.plans, null);
    assert.equal(summary.activeSupportSessions, null);
    assert.equal(summary.recentAuditEvents, null);
    assert.equal(summary.recentDatabaseOperations, null);
  } finally {
    await db.delete(tenants).where(inArray(tenants.id, ids));
  }
});
