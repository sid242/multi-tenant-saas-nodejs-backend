import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq, isNull } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  platformAuditLogs,
  platformPermissions,
  platformRolePermissions,
  platformRoles,
  platformStaff,
  roles,
  supportAccessApprovals,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { invalidateRbacCache } from '@/modules/access/rbac/rbac.service';
import { startSupportSessionDto } from '@/modules/platform/platform.dto';
import { startSupportSession } from '@/modules/platform/support-access/platform-support.service';
import {
  approveSupportAccess,
  listTenantSupportApprovals,
  requestSupportApproval,
} from '@/modules/platform/support-access/support-approvals.service';

after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});
const request = {
  kind: 'STAFF',
  scope: 'FULL_ADMIN',
  mode: 'TENANT_SCOPED',
  reason: 'Investigate fixture support ticket',
  durationMinutes: 30,
  acknowledgement: true,
} as const;

test('ASSIST approval requests and session starts both require write permission', async () => {
  const { requester, approver, tenant } = await fixture();
  const [limitedRole] = await db
    .insert(platformRoles)
    .values({
      key: `ASSIST_${randomUUID()}`,
      name: 'Limited support fixture',
    })
    .returning();
  assert.ok(limitedRole);
  await db
    .update(platformStaff)
    .set({ roleId: limitedRole.id })
    .where(eq(platformStaff.id, requester.id));
  const grant = async (key: string) => {
    const [permission] = await db
      .select()
      .from(platformPermissions)
      .where(eq(platformPermissions.key, key));
    assert.ok(permission);
    await db
      .insert(platformRolePermissions)
      .values({ roleId: limitedRole.id, permissionId: permission.id });
  };
  await grant('tenant_support:start');
  const assistRequest = { ...request, scope: 'ASSIST' } as const;
  await assert.rejects(requestSupportApproval(requester.id, tenant.id, assistRequest), {
    status: 403,
  });
  await assert.rejects(startSupportSession(requester.id, tenant.id, assistRequest), {
    status: 403,
  });
  await grant('tenant_support:write');
  const approval = await requestSupportApproval(requester.id, tenant.id, assistRequest);
  await approveSupportAccess(approval.id, { staffId: approver.id });
  const session = await startSupportSession(requester.id, tenant.id, {
    ...assistRequest,
    approvalId: approval.id,
  });
  assert.equal(session.scope, 'ASSIST');
});

async function fixture() {
  const [role] = await db.select().from(platformRoles).where(eq(platformRoles.key, 'SUPER_ADMIN'));
  assert.ok(role);
  const [requester, approver] = await db
    .insert(platformStaff)
    .values(
      [1, 2].map(() => ({
        email: `approval-${randomUUID()}@example.test`,
        displayName: 'Approval fixture',
        passwordHash: 'fixture-only',
        roleId: role.id,
      })),
    )
    .returning();
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Approval fixture', slug: `approval-${randomUUID()}` })
    .returning();
  assert.ok(requester);
  assert.ok(approver);
  assert.ok(tenant);
  return { requester, approver, tenant };
}

test('self-declared consent is rejected and even super administrators need verified write approval', async () => {
  const { requester, tenant } = await fixture();
  assert.equal(
    startSupportSessionDto.safeParse({ reason: request.reason, tenantConsent: true }).success,
    false,
  );
  assert.equal(
    startSupportSessionDto.safeParse({ reason: request.reason, approvedByStaffId: requester.id })
      .success,
    false,
  );
  await assert.rejects(startSupportSession(requester.id, tenant.id, request), { status: 403 });
  const approval = await requestSupportApproval(requester.id, tenant.id, request);
  await assert.rejects(approveSupportAccess(approval.id, { staffId: requester.id }), {
    status: 403,
  });
  await assert.rejects(
    startSupportSession(requester.id, tenant.id, { ...request, approvalId: approval.id }),
    { status: 403 },
  );
});

test('approval is exact-bound, consumed once under concurrency, and committed with session audit', async () => {
  const { requester, approver, tenant } = await fixture();
  const approval = await requestSupportApproval(requester.id, tenant.id, request);
  await approveSupportAccess(approval.id, { staffId: approver.id });
  await assert.rejects(
    startSupportSession(requester.id, tenant.id, {
      ...request,
      approvalId: approval.id,
      durationMinutes: 60,
    }),
    { status: 403 },
  );
  await assert.rejects(
    startSupportSession(approver.id, tenant.id, { ...request, approvalId: approval.id }),
    { status: 403 },
  );
  await assert.rejects(
    startSupportSession(requester.id, tenant.id, {
      ...request,
      approvalId: approval.id,
      scope: 'FULL',
    }),
    { status: 403 },
  );
  const results = await Promise.allSettled(
    [1, 2].map(() =>
      startSupportSession(requester.id, tenant.id, { ...request, approvalId: approval.id }),
    ),
  );
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const [consumed] = await db
    .select()
    .from(supportAccessApprovals)
    .where(eq(supportAccessApprovals.id, approval.id));
  assert.ok(consumed?.consumedAt);
  const logs = await db
    .select()
    .from(platformAuditLogs)
    .where(
      and(
        eq(platformAuditLogs.tenantId, tenant.id),
        eq(platformAuditLogs.action, 'tenant_support.started'),
      ),
    );
  assert.equal(logs.length, 1);
  assert.equal(
    logs[0]?.metadata && typeof logs[0].metadata === 'object' && 'approvalId' in logs[0].metadata
      ? logs[0].metadata.approvalId
      : undefined,
    approval.id,
  );
});

test('expired approvals cannot be granted or consumed', async () => {
  const { requester, approver, tenant } = await fixture();
  const approval = await requestSupportApproval(requester.id, tenant.id, request);
  await db
    .update(supportAccessApprovals)
    .set({ createdAt: new Date(Date.now() - 3600_000), expiresAt: new Date(Date.now() - 1000) })
    .where(eq(supportAccessApprovals.id, approval.id));
  await assert.rejects(approveSupportAccess(approval.id, { staffId: approver.id }), {
    status: 409,
  });
  await assert.rejects(
    startSupportSession(requester.id, tenant.id, { ...request, approvalId: approval.id }),
    { status: 403 },
  );
});

test('tenant consent requires an active owner of the exact workspace', async () => {
  const { requester, tenant } = await fixture();
  const [user] = await db
    .insert(users)
    .values({ email: `owner-${randomUUID()}@example.test`, status: 'ACTIVE' })
    .returning();
  assert.ok(user);
  const [member] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenant.id, userId: user.id })
    .returning();
  assert.ok(member);
  const approval = await requestSupportApproval(requester.id, tenant.id, {
    ...request,
    kind: 'TENANT_CONSENT',
  });
  await assert.rejects(
    approveSupportAccess(approval.id, { tenantId: tenant.id, userId: user.id }),
    { status: 403 },
  );
  const [owner] = await db
    .select()
    .from(roles)
    .where(and(eq(roles.code, 'OWNER'), eq(roles.isSystem, true), isNull(roles.tenantId)));
  assert.ok(owner);
  await db
    .insert(tenantMemberRoles)
    .values({ tenantId: tenant.id, memberId: member.id, roleId: owner.id });
  await invalidateRbacCache(tenant.id, user.id);
  assert.equal((await listTenantSupportApprovals(tenant.id, user.id)).length, 1);
  await assert.rejects(
    approveSupportAccess(approval.id, { tenantId: randomUUID(), userId: user.id }),
    { status: 404 },
  );
  await approveSupportAccess(approval.id, { tenantId: tenant.id, userId: user.id });
  const session = await startSupportSession(requester.id, tenant.id, {
    ...request,
    approvalId: approval.id,
  });
  assert.equal(session.scope, 'FULL_ADMIN');
});
