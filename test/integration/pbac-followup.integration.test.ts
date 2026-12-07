import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { and, eq } from 'drizzle-orm';
import type { Request, Response } from 'express';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import {
  leads,
  permissions,
  platformRolePolicies,
  platformRoles,
  policies,
  rolePermissions,
  rolePolicies,
  roles,
  tenantMemberRoles,
  tenantMembers,
  tenants,
  users,
} from '@/db/schema';
import { AppError } from '@/lib/errors';
import { requirePlatformPermission } from '@/middleware/platform';
import { backfillTenantDefaultPolicies } from '@/modules/access/pbac/admin/default-policy-backfill';
import { loadPolicyTarget } from '@/modules/access/pbac/context/policy-target';
import { explainMemberAccess } from '@/modules/access/rbac/rbac.service';
import {
  assignEntity,
  unassignEntity,
} from '@/modules/organization/assignments/assignments.service';
import { listPlatformTenantsQueryDto } from '@/modules/platform/platform.dto';
import { findTenantsPaginated } from '@/modules/platform/platform.repository';

const id = randomUUID;
after(async () => {
  await Promise.allSettled([closeDb(), closeRedisClients()]);
});

async function runPermission(
  req: Request,
  permission: string,
  handler: (res: Response) => Promise<void> = async () => {},
) {
  const res = {
    statusCode: 200,
    json() {
      return this;
    },
  } as unknown as Response;
  await new Promise<void>((resolve, reject) => {
    void requirePlatformPermission(permission)(req, res, (error) => {
      if (error) {
        reject(error);
        return;
      }
      handler(res).then(resolve, reject);
    });
  });
}

const forbidden = (error: unknown) => error instanceof AppError && error.status === 403;

test('platform record policies scope pages and counts, load trusted targets, and check proposed lifecycle states', async (t) => {
  const prefix = `pbac-${id()}`;
  const [role] = await db.insert(platformRoles).values({ key: prefix, name: prefix }).returning();
  assert.ok(role);
  const targets = await db
    .insert(tenants)
    .values([
      { name: prefix, slug: `${prefix}-active`, status: 'ACTIVE' },
      { name: prefix, slug: `${prefix}-suspended`, status: 'SUSPENDED' },
    ])
    .returning();
  const active = targets[0];
  const suspended = targets[1];
  assert.ok(active);
  assert.ok(suspended);
  const [policy] = await db
    .insert(policies)
    .values({
      name: prefix,
      tenantId: null,
      resource: 'tenants',
      action: '*',
      effect: 'allow',
      conditions: { attribute: 'resource.status', operator: '$eq', value: 'ACTIVE' },
    })
    .returning();
  assert.ok(policy);
  t.after(async () => {
    await db.delete(platformRolePolicies).where(eq(platformRolePolicies.roleId, role.id));
    await db.delete(policies).where(eq(policies.id, policy.id));
    await db.delete(platformRoles).where(eq(platformRoles.id, role.id));
    for (const tenant of targets) await db.delete(tenants).where(eq(tenants.id, tenant.id));
  });
  await db.insert(platformRolePolicies).values({ roleId: role.id, policyId: policy.id });
  const request = (path: string, method = 'GET', body: unknown = {}) =>
    ({
      path,
      method,
      body,
      params: {},
      headers: {},
      staff: {
        id: id(),
        roleId: role.id,
        roleKey: role.key,
        permissions: ['tenants:read', 'tenants:manage', 'tenants:delete'],
      },
    }) as unknown as Request;
  await t.test('list rows and totals are scoped before pagination', async () => {
    await runPermission(request('/tenants'), 'tenants:read', async (res) => {
      const result = await findTenantsPaginated(
        listPlatformTenantsQueryDto.parse({ search: prefix, limit: 1 }),
      );
      assert.equal(result.total, 1);
      assert.deepEqual(
        result.items.map((tenant) => tenant.id),
        [active.id],
      );
      res.json(result);
    });
  });
  await t.test('a list handler that omits its scope cannot emit a success body', async () => {
    await assert.rejects(
      runPermission(request('/tenants'), 'tenants:read', async (res) => {
        res.json({ items: targets });
      }),
      forbidden,
    );
  });
  await t.test('the database target overrides forged client attributes', async () => {
    await assert.rejects(
      runPermission(
        request(`/tenants/${suspended.id}`, 'GET', { status: 'ACTIVE' }),
        'tenants:read',
      ),
      forbidden,
    );
    await runPermission(request(`/tenants/${active.id}`), 'tenants:read');
  });
  await t.test('current and proposed states must both satisfy policy', async () => {
    await assert.rejects(
      runPermission(
        request(`/tenants/${active.id}`, 'PATCH', { status: 'SUSPENDED' }),
        'tenants:manage',
      ),
      forbidden,
    );
    await assert.rejects(
      runPermission(request(`/tenants/${active.id}/close`, 'POST'), 'tenants:delete'),
      forbidden,
    );
    await runPermission(
      request(`/tenants/${active.id}`, 'PATCH', { name: 'Changed' }),
      'tenants:manage',
    );
  });
  await t.test('unsupported aggregate and create operations fail closed', async () => {
    await assert.rejects(
      runPermission(request('/tenants', 'POST', { status: 'ACTIVE' }), 'tenants:manage'),
      forbidden,
    );
    await assert.rejects(
      runPermission(request('/database-operations'), 'tenants:manage'),
      forbidden,
    );
  });
});

test('default policy backfill is explicit, atomic, idempotent and preserves configured workspaces', async (t) => {
  const [tenant] = await db
    .insert(tenants)
    .values({ name: 'Backfill test', slug: `backfill-${id()}` })
    .returning();
  assert.ok(tenant);
  t.after(async () => {
    await db.delete(tenants).where(eq(tenants.id, tenant.id));
  });
  assert.equal((await backfillTenantDefaultPolicies(tenant.id)).status, 'eligible');
  assert.equal(
    (await db.select().from(policies).where(eq(policies.tenantId, tenant.id))).length,
    0,
  );
  assert.equal((await backfillTenantDefaultPolicies(tenant.id, true)).created, 3);
  assert.equal((await backfillTenantDefaultPolicies(tenant.id, true)).status, 'skipped_configured');
  assert.equal(
    (await db.select().from(rolePolicies).where(eq(rolePolicies.tenantId, tenant.id))).length,
    3,
  );
  await db.delete(policies).where(eq(policies.tenantId, tenant.id));
  await db.insert(policies).values({
    tenantId: tenant.id,
    name: 'Intentionally disabled',
    resource: '*',
    action: '*',
    effect: 'deny',
    conditions: { always: true },
    isActive: false,
  });
  assert.equal((await backfillTenantDefaultPolicies(tenant.id, true)).status, 'skipped_configured');
});

test('record access explanations evaluate stored records and reject records from another workspace', async (t) => {
  const [tenant, otherTenant] = await db
    .insert(tenants)
    .values([
      { name: 'Explain test', slug: `explain-${id()}` },
      { name: 'Foreign', slug: `foreign-${id()}` },
    ])
    .returning();
  assert.ok(tenant);
  assert.ok(otherTenant);
  const [user] = await db
    .insert(users)
    .values({
      firstName: 'Explain',
      lastName: 'Tester',
      email: `explain-${id()}@example.test`,
      status: 'ACTIVE',
    })
    .returning();
  assert.ok(user);
  t.after(async () => {
    await db.delete(tenants).where(eq(tenants.id, tenant.id));
    await db.delete(tenants).where(eq(tenants.id, otherTenant.id));
    await db.delete(users).where(eq(users.id, user.id));
  });
  const [member] = await db
    .insert(tenantMembers)
    .values({ tenantId: tenant.id, userId: user.id, status: 'ACTIVE' })
    .returning();
  const [role] = await db
    .insert(roles)
    .values({ tenantId: tenant.id, name: 'Scoped reader', code: `READER_${id()}`, scope: 'TENANT' })
    .returning();
  const [permission] = await db.select().from(permissions).where(eq(permissions.key, 'leads:read'));
  assert.ok(member);
  assert.ok(role);
  assert.ok(permission);
  await db.insert(rolePermissions).values({ roleId: role.id, permissionId: permission.id });
  await db
    .insert(tenantMemberRoles)
    .values({ tenantId: tenant.id, memberId: member.id, roleId: role.id });
  const [policy] = await db
    .insert(policies)
    .values({
      tenantId: tenant.id,
      name: 'Own leads',
      resource: 'leads',
      action: 'read',
      conditions: {
        any: [
          { attribute: 'resource.createdByMemberId', operator: '$eq', value: 'actor.memberId' },
          { attribute: 'resource.id', operator: '$assignedTo', value: 'Lead' },
        ],
      },
    })
    .returning();
  assert.ok(policy);
  await db
    .insert(rolePolicies)
    .values({ tenantId: tenant.id, roleId: role.id, policyId: policy.id });
  const [own, unowned, foreign] = await db
    .insert(leads)
    .values([
      { tenantId: tenant.id, name: 'Own', email: 'own@example.test', createdByMemberId: member.id },
      {
        tenantId: tenant.id,
        name: 'Unowned',
        email: 'unowned@example.test',
        assignedMemberId: member.id,
      },
      { tenantId: otherTenant.id, name: 'Foreign', email: 'foreign@example.test' },
    ])
    .returning();
  assert.ok(own);
  assert.ok(unowned);
  assert.ok(foreign);
  const conditional = await explainMemberAccess(tenant.id, member.id, 'leads:read');
  assert.equal(conditional.requiresRecord, true);
  assert.equal(conditional.allowed, false);
  assert.equal(
    (await explainMemberAccess(tenant.id, member.id, 'leads:read', { recordId: own.id })).allowed,
    true,
  );
  assert.equal(
    (await explainMemberAccess(tenant.id, member.id, 'leads:read', { recordId: unowned.id }))
      .allowed,
    false,
  );
  await assignEntity(tenant.id, 'Lead', unowned.id, member.id, member.id);
  assert.equal(
    (await explainMemberAccess(tenant.id, member.id, 'leads:read', { recordId: unowned.id }))
      .allowed,
    true,
  );
  await unassignEntity(tenant.id, 'Lead', unowned.id, member.id);
  assert.equal(
    (await explainMemberAccess(tenant.id, member.id, 'leads:read', { recordId: unowned.id }))
      .allowed,
    false,
  );
  await assert.rejects(
    loadPolicyTarget(tenant.id, 'leads', foreign.id),
    (error: unknown) => error instanceof AppError && error.status === 404,
  );
  await assert.rejects(
    explainMemberAccess(tenant.id, member.id, 'leads:read', {
      policyResource: 'files',
      policyAction: 'read',
    }),
    (error: unknown) => error instanceof AppError && error.status === 400,
  );
  const [stored] = await db
    .select({ name: leads.name })
    .from(leads)
    .where(and(eq(leads.tenantId, tenant.id), eq(leads.id, own.id)));
  assert.equal(stored?.name, 'Own');
});
