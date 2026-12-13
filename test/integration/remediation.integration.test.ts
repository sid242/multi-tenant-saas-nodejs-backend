import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { asc, eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  appModules,
  auditLogs,
  notifications,
  outboxEvents,
  permissions,
  platformRoles,
  platformStaff,
  rolePermissions,
  roles,
  tenantMembers,
  tenants,
  userGroupMembers,
  userGroupRoles,
  userGroups,
  users,
} from '@/db/schema';
import { withTenantTransaction } from '@/db/tenancy/rls';
import { unbindTenantGroupRole } from '@/modules/access/groups/groups.service';
import { invalidateRbacCache, resolveUserPermissions } from '@/modules/access/rbac/rbac.service';
import { computeAuditRowHash } from '@/modules/audit/audit.crypto';
import { createAuditLog } from '@/modules/audit/audit.repository';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import * as authService from '@/modules/identity/auth/auth.service';
import { closeTenant } from '@/modules/platform/platform-tenants.service';
import {
  cancelTenantClosure,
  placeTenantLegalHold,
  releaseTenantLegalHold,
  requestTenantClosure,
} from '@/modules/privacy/privacy.service';
import { handleTaskOutboxEvent } from '@/modules/tasks/task-outbox.handler';
import { createTaskDto } from '@/modules/tasks/tasks.dto';
import { tenantTasksRepo } from '@/modules/tasks/tenant-tasks.repository';
import { addTenantTaskComment, createTenantTask } from '@/modules/tasks/tenant-tasks.service';
import { closeQueues, emailQueue } from '@/queues';

after(async () => {
  await Promise.allSettled([closeQueues(), closeDb(), closeRedisClients()]);
});

test('remediation live database regressions', async (t) => {
  const run = randomUUID();
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Remediation fixture', slug: `remediation-${run}`, status: 'ACTIVE' })
    .returning();
  const [user] = await db
    .insert(users)
    .values({ email: `${run}@remediation.example`, firstName: 'Test', lastName: 'Owner' })
    .returning();
  assert.ok(tenant && user);
  const [member] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenant.id, userId: user.id })
    .returning();
  assert.ok(member);
  const actor = { tenantId: tenant.id, userId: user.id, memberId: member.id, permissions: ['*'] };

  await t.test(
    'task and comment outbox commits under strict RLS, and rollback leaves no event',
    async (subtest) => {
      const [recipient] = await db
        .insert(users)
        .values({
          email: `recipient-${run}@example.test`,
          firstName: 'Recipient',
          status: 'ACTIVE',
        })
        .returning();
      assert.ok(recipient);
      const [recipientMember] = await db
        .insert(tenantMembers)
        .values({ tenantId: tenant.id, userId: recipient.id })
        .returning();
      assert.ok(recipientMember);
      const task = await withTenantTransaction(tenant.id, () =>
        createTenantTask(createTaskDto.parse({ title: 'Strict RLS task' }), actor),
      );
      await withTenantTransaction(tenant.id, (tx) =>
        tenantTasksRepo.upsertAssignee(
          {
            tenantId: tenant.id,
            taskId: task.id,
            memberId: recipientMember.id,
            role: 'PRIMARY',
            assignedByMemberId: member.id,
          },
          tx,
        ),
      );
      const comment = await withTenantTransaction(tenant.id, () =>
        addTenantTaskComment(task.id, { body: 'Strict RLS comment' }, actor),
      );
      assert.ok(comment);
      const events = await db
        .select()
        .from(outboxEvents)
        .where(eq(outboxEvents.tenantId, tenant.id));
      assert.equal(events.filter((event) => event.eventType === 'task.commented').length, 1);
      const commentEvent = events.find((event) => event.eventType === 'task.commented');
      assert.ok(commentEvent);
      const originalTx = db.transaction.bind(db);
      const failure = subtest.mock.method(db, 'transaction', ((
        cb: Parameters<typeof db.transaction>[0],
        config?: Parameters<typeof db.transaction>[1],
      ) =>
        originalTx(async (tx) => {
          const origTxInsert = tx.insert.bind(tx);
          (tx as unknown as { insert: typeof tx.insert }).insert = ((
            table: Parameters<typeof tx.insert>[0],
          ) => {
            if (table === notifications) {
              throw new Error('Fixture notification persistence unavailable');
            }
            return origTxInsert(table);
          }) as typeof tx.insert;
          return cb(tx);
        }, config)) as typeof db.transaction);
      await assert.rejects(
        handleTaskOutboxEvent(commentEvent),
        /Fixture notification persistence unavailable/,
      );
      failure.mock.restore();
      await handleTaskOutboxEvent(commentEvent);
      await handleTaskOutboxEvent(commentEvent);
      const delivered = await db
        .select()
        .from(notifications)
        .where(eq(notifications.dedupeKey, `${commentEvent.id}:${recipientMember.id}`));
      assert.equal(delivered.length, 1);
      assert.equal(delivered[0]?.recipientUserId, recipient.id);
      assert.equal(delivered[0]?.tenantId, tenant.id);
      await assert.rejects(
        handleTaskOutboxEvent({
          ...commentEvent,
          payload: { ...(commentEvent.payload as Record<string, unknown>), tenantId: randomUUID() },
        }),
      );
      for (const event of events)
        assert.equal((event.payload as { tenantId: string }).tenantId, tenant.id);
      const rollbackType = `REMediation.ROLLBACK.${run}`;
      await assert.rejects(
        withTenantTransaction(tenant.id, async (tx) => {
          await tenantTasksRepo.emitOutbox(
            { tenantId: tenant.id, taskId: task.id, eventType: rollbackType, payload: {} },
            tx,
          );
          throw new Error('intentional rollback');
        }),
        /intentional rollback/,
      );
      assert.equal(
        (await db.select().from(outboxEvents).where(eq(outboxEvents.eventType, rollbackType)))
          .length,
        0,
      );
      await assert.rejects(
        withTenantTransaction(tenant.id, async (tx) => {
          await tenantTasksRepo.emitOutbox(
            { tenantId: randomUUID(), taskId: task.id, eventType: 'WRONG_TENANT', payload: {} },
            tx,
          );
        }),
      );
    },
  );

  await t.test('concurrent canonical audit appends keep one verifiable chain', async () => {
    await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        createAuditLog({ tenantId: tenant.id, action: `REMEDIATION.${index}` }, db),
      ),
    );
    await Promise.all(
      Array.from({ length: 5 }, (_, index) =>
        withTenantTransaction(tenant.id, () =>
          logSecurityEvent({
            tenantId: tenant.id,
            userId: user.id,
            action: `REMEDIATION.SECURITY.${index}`,
          }),
        ),
      ),
    );
    const rows = await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.tenantId, tenant.id))
      .orderBy(asc(auditLogs.createdAt), asc(auditLogs.id));
    assert.equal(rows.filter((row) => row.action.startsWith('REMEDIATION.SECURITY.')).length, 5);
    let previous: string | null = null;
    for (const row of rows) {
      assert.equal(row.prevHash, previous);
      assert.equal(row.rowHash, computeAuditRowHash(previous, row));
      previous = row.rowHash;
    }
  });

  await t.test('group-role revocation removes cached backend permission immediately', async () => {
    const [module] = await db
      .insert(appModules)
      .values({ key: `remediation-${run}`, name: 'Remediation fixture' })
      .returning();
    assert.ok(module);
    const [permission] = await db
      .insert(permissions)
      .values({
        moduleId: module.id,
        key: `remediation:${run}:read`,
        name: 'Fixture read',
        resource: 'remediation',
        action: 'read',
      })
      .returning();
    const [role] = await db
      .insert(roles)
      .values({ tenantId: tenant.id, name: `Fixture ${run}`, scope: 'TENANT', isActive: true })
      .returning();
    const [group] = await db
      .insert(userGroups)
      .values({
        tenantId: tenant.id,
        scope: 'TENANT',
        name: 'Fixture group',
        slug: `fixture-${run}`,
        status: 'ACTIVE',
      })
      .returning();
    assert.ok(permission && role && group);
    await db.insert(rolePermissions).values({ roleId: role.id, permissionId: permission.id });
    await db
      .insert(userGroupMembers)
      .values({ tenantId: tenant.id, groupId: group.id, userId: user.id });
    await db.insert(userGroupRoles).values({ groupId: group.id, roleId: role.id });
    await invalidateRbacCache(tenant.id);
    assert.ok(
      (
        await withTenantTransaction(tenant.id, () => resolveUserPermissions(tenant.id, user.id))
      ).permissions.includes(permission.key),
    );
    await withTenantTransaction(tenant.id, () =>
      unbindTenantGroupRole(tenant.id, group.id, user.id, role.id),
    );
    assert.ok(
      !(
        await withTenantTransaction(tenant.id, () => resolveUserPermissions(tenant.id, user.id))
      ).permissions.includes(permission.key),
    );
  });

  await t.test(
    'both closure surfaces respect legal hold; release permits owner closure and cancel',
    async () => {
      const [staffRole] = await db
        .insert(platformRoles)
        .values({ key: `REMEDIATION_${run}`, name: 'Remediation staff' })
        .returning();
      assert.ok(staffRole);
      const [staff] = await db
        .insert(platformStaff)
        .values({
          email: `staff-${run}@remediation.example`,
          displayName: 'Fixture staff',
          passwordHash: 'fixture-unused',
          roleId: staffRole.id,
          status: 'ACTIVE',
        })
        .returning();
      assert.ok(staff);
      await placeTenantLegalHold(tenant.id, staff.id, 'Remediation legal hold');
      const forbidden = (error: unknown) => (error as { status?: number }).status === 403;
      await assert.rejects(closeTenant(staff.id, tenant.id, 'Must be held'), forbidden);
      await assert.rejects(requestTenantClosure(tenant.id, user.id, tenant.slug), forbidden);
      await releaseTenantLegalHold(tenant.id, staff.id, 'Fixture hold released');
      const closed = await requestTenantClosure(tenant.id, user.id, tenant.slug);
      assert.equal(closed.status, 'DEACTIVATED');
      await cancelTenantClosure(tenant.id, user.id);
    },
  );

  await t.test('concurrent signup creates one user and one verification workflow', async () => {
    const email = `registration-${run}@remediation.example`;
    const input = {
      email,
      password: 'RemediationTest@123456',
      firstName: 'Race',
      lastName: 'Test',
    };
    const results = await Promise.allSettled([
      authService.register(input),
      authService.register(input),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.equal(results.filter((result) => result.status === 'rejected').length, 1);
    assert.equal((await db.select().from(users).where(eq(users.email, email))).length, 1);
    const jobs = (await emailQueue.getJobs(['waiting', 'delayed', 'active'])).filter(
      (job) => job.data.to === email,
    );
    assert.equal(jobs.filter((job) => job.name === 'welcome').length, 1);
    assert.equal(jobs.filter((job) => job.name === 'verify-email').length, 1);
    await Promise.all(jobs.map((job) => job.remove()));
  });
});
