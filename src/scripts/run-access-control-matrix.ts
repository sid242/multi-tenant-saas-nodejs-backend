import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { closeRedisClients } from '@/config/redis';
import { platformRoles, platformStaff } from '@/db/schema';
import { acceptTenantInvitation } from '@/modules/identity/invitations/invitations.service';
import { createEmailVerificationToken } from '@/modules/identity/sessions/tokens';
import { closeQueues } from '@/queues';
import { closeSocketEmitter } from '@/sockets/emitter';

// This runner only creates isolated, uniquely named local fixtures. It never resets existing data.
const base = new URL(process.env.ACL_API_URL ?? 'http://127.0.0.1:3009/api/v1/');
const local = (url: string) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname);
if (
  env.NODE_ENV === 'production' ||
  !local(base.href) ||
  !local(env.DATABASE_URL) ||
  !local(env.REDIS_URL)
) {
  throw new Error(
    'Access fixtures require a non-production API, PostgreSQL and Redis on loopback.',
  );
}
if (process.env.ACL_SEED_LOCAL !== 'true')
  throw new Error('Set ACL_SEED_LOCAL=true to authorize local fixture creation.');
const recordSchema = z.record(z.string(), z.unknown());
const object = (value: unknown): Record<string, unknown> => recordSchema.parse(value);
const text = (value: unknown) => z.string().parse(value);
const records = (value: unknown) => z.array(recordSchema).parse(value);
const strings = (value: unknown) => z.array(z.string()).parse(value);
const fixtures = object(
  JSON.parse(await readFile(resolve('test/fixtures/access-test-fixtures.json'), 'utf8')),
);
const password = text(fixtures.password);
const run = Date.now().toString(36);
const actors: Record<
  string,
  { email: string; token?: string; workspace?: string; memberId?: string }
> = {};
const tenants: Record<string, string> = {};
const roles: Record<string, string> = {};
const departments: Record<string, string> = {};
const groups: Record<string, string> = {};
const shifts: Record<string, string> = {};
const policies: Record<string, string> = {};
const leads: Record<string, string> = {};
const tasks: Record<string, string> = {};
const notes: string[] = [
  'Fixture emails and workspace slugs have a unique run suffix; no existing accounts or passwords are overwritten.',
  'Registration does not expose email-verification tokens. The local token helper issues one for each newly registered user; verification and authorization are exercised over HTTP.',
  'Roles are mounted at /rbac/tenants/:tenantId/roles, not /tenants/:tenantId/roles.',
  'Custom-role invitations use roleId; the role field only accepts built-in workspace role codes.',
  'Fixture invitation acceptance uses the local invitation service: the HTTP accept endpoint shares a 10-per-15-minute anonymous bucket. Production rate limits are preserved; authorization scenarios use real HTTP.',
];
type Result = {
  id: string;
  actor: string;
  request: string;
  expected: string;
  status?: number;
  detail: string;
  result: 'PASS' | 'FAIL' | 'BLOCKED';
};
const results: Result[] = [];
const runbook = await readFile(resolve('docs/runbooks/access-control-test-runbook.md'), 'utf8');
const scenarios = [
  ...runbook.matchAll(/^\| ((?:S|P)-[0-9]+[a-z]?) \| (.*?) \| (.*?) \| (.*?) \|/gm),
];
const idOf = (data: unknown, nested?: string) => {
  const item = object(data);
  return text(nested ? object(item[nested]).id : item.id);
};
const errorDetail = (body: Record<string, unknown>) => {
  const error = recordSchema.safeParse(body.error);
  return error.success
    ? `${String(error.data.code)}: ${String(error.data.message)}`
    : String(body.message ?? '');
};
async function call(
  actor: string,
  method: string,
  path: string,
  body?: unknown,
  workspace?: string,
  headers: Record<string, string> = {},
) {
  const identity = actors[actor];
  const tenantId = tenants[workspace ?? identity?.workspace ?? ''];
  const response = await fetch(new URL(path.replace(/^\//, ''), base), {
    method,
    headers: {
      'content-type': 'application/json',
      ...(identity?.token ? { authorization: `Bearer ${identity.token}` } : {}),
      ...(tenantId ? { 'x-tenant-id': tenantId, 'x-bff-secret': env.BFF_SHARED_SECRET } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const payload = object(await response.json());
  return { status: response.status, body: payload, data: payload.data };
}
async function seed(
  actor: string,
  method: string,
  path: string,
  body?: unknown,
  workspace?: string,
) {
  const response = await call(actor, method, path, body, workspace);
  if (response.status < 200 || response.status >= 300)
    throw new Error(
      `Setup ${method} ${path}: HTTP ${response.status} ${errorDetail(response.body)}`,
    );
  return response.data;
}
async function login(actor: string, platform = false) {
  const identity = actors[actor];
  if (!identity) throw new Error(`Missing fixture actor ${actor}`);
  const data = object(
    await seed('', 'POST', platform ? '/platform/auth/login' : '/auth/login', {
      email: identity.email,
      password,
    }),
  );
  if (data.twoFactorRequired || data.enrollmentRequired)
    throw new Error(`Fixture ${actor} requires manual two-factor authentication`);
  identity.token = text(platform ? data.token : data.accessToken);
}
async function check(
  id: string,
  actor: string,
  method: string,
  path: string,
  expected: number[],
  body?: unknown,
  expectedNames?: string[],
  workspace?: string,
  headers?: Record<string, string>,
) {
  const response = await call(actor, method, path, body, workspace, headers);
  let matches = expected.includes(response.status);
  if (id === 'S-83' && response.status === 201)
    matches &&= object(response.data).tenantId === tenants.A;
  let detail = errorDetail(response.body);
  if (expectedNames && response.status === 200) {
    const data = object(response.data);
    const names = records(data.items ?? data.leads ?? data.tasks ?? [])
      .map((item) => text(item.name ?? item.title))
      .sort();
    matches &&= JSON.stringify(names) === JSON.stringify([...expectedNames].sort());
    detail += `; records=${JSON.stringify(names)}`;
  }
  results.push({
    id,
    actor,
    request: `${method} ${path}`,
    expected: expectedNames
      ? `${expected.join('/')} ${JSON.stringify(expectedNames)}`
      : expected.join('/'),
    status: response.status,
    detail,
    result: matches ? 'PASS' : 'FAIL',
  });
  console.log(`${id}: ${results[results.length - 1]?.result} (${response.status})`);
  return response;
}
async function setup() {
  const users = records(fixtures.users);
  for (const spec of users.filter((user) =>
    ['owner', 'betaowner', 'outsider'].includes(text(user.key)),
  )) {
    const key = text(spec.key);
    const email = text(spec.email).replace('@', `+${run}@`);
    actors[key] = {
      email,
      workspace: typeof spec.workspace === 'string' ? spec.workspace : undefined,
    };
    const registration = object(
      await seed('', 'POST', '/auth/register', {
        email,
        password,
        firstName: 'ACL',
        lastName: key,
      }),
    );
    const token = await createEmailVerificationToken(idOf(registration.user));
    await seed('', 'POST', '/auth/verify-email/confirm', { token });
    await login(key);
  }
  for (const spec of records(fixtures.workspaces)) {
    const key = text(spec.key);
    const actor = key === 'A' ? 'owner' : 'betaowner';
    const data = object(
      await seed(actor, 'POST', '/tenants', {
        name: `${text(spec.name)} ${run}`,
        slug: `${text(spec.slug)}-${run}`,
      }),
    );
    tenants[key] = typeof data.id === 'string' ? data.id : idOf(data.tenant);
    const context = object(await seed(actor, 'GET', `/tenants/${tenants[key]}/context`));
    const member = object(context.membership ?? context.member ?? context);
    if (typeof member.id === 'string') actors[actor]!.memberId = member.id;
  }
  const org = object(fixtures.org);
  for (const spec of records(org.departments)) {
    const data = await seed('owner', 'POST', '/org/departments', {
      name: spec.name,
      code: spec.code,
      parentId: spec.parent ? departments[text(spec.parent)] : undefined,
    });
    departments[text(spec.key)] = idOf(data);
  }
  for (const spec of records(org.shifts)) {
    const { key, ...input } = spec;
    shifts[text(key)] = idOf(await seed('owner', 'POST', '/org/shifts', input));
  }
  for (const spec of records(fixtures.customRoles)) {
    roles[text(spec.key)] = idOf(
      await seed('owner', 'POST', `/rbac/tenants/${tenants.A}/roles`, {
        name: spec.name,
        code: spec.key,
        permissions: spec.permissions,
      }),
    );
  }
  for (const spec of records(fixtures.groups))
    groups[text(spec.key)] = idOf(
      await seed('owner', 'POST', '/groups', { name: spec.name, slug: spec.slug }),
    );
  for (const spec of users.filter(
    (user) => !['owner', 'betaowner', 'outsider'].includes(text(user.key)),
  )) {
    const key = text(spec.key);
    const email = text(spec.email).replace('@', `+${run}@`);
    actors[key] = { email, workspace: text(spec.workspace) };
    const invitation = object(
      await seed('owner', 'POST', `/tenants/${tenants.A}/members`, {
        email,
        role: roles[text(spec.role)] ? undefined : spec.role,
        roleId: roles[text(spec.role)],
        firstName: 'ACL',
        lastName: key,
        primaryDepartmentId: spec.primaryDepartment
          ? departments[text(spec.primaryDepartment)]
          : undefined,
        shiftId: spec.shift ? shifts[text(spec.shift)] : undefined,
        groupIds: spec.groups ? strings(spec.groups).map((group) => groups[group]) : undefined,
      }),
    );
    const inviteUrl = text(invitation.inviteUrl);
    const token = new URL(inviteUrl, base).searchParams.get('token');
    if (!token)
      throw new Error(
        `Invitation token unavailable for ${key}; enable EXPOSE_DEV_TOKENS on the local API`,
      );
    await acceptTenantInvitation({ token, firstName: 'ACL', lastName: key, password });
    await login(key);
    const context = object(await seed(key, 'GET', `/tenants/${tenants.A}/context`));
    const membership = object(context.membership ?? context.member ?? context);
    actors[key]!.memberId = text(membership.id ?? membership.memberId);
  }
  for (const spec of users.filter((user) => user.manager))
    await seed('owner', 'PATCH', `/org/members/${actors[text(spec.key)]?.memberId}/manager`, {
      managerMemberId: actors[text(spec.manager)]?.memberId,
    });
  await seed('owner', 'POST', '/org/hierarchy/rebuild', {});
  for (const spec of records(fixtures.policies)) {
    const { key, attachTo, ...input } = spec;
    const policyId = idOf(await seed('owner', 'POST', '/policies', input));
    policies[text(key)] = policyId;
    for (const target of strings(attachTo)) {
      const [kind, targetKey] = target.split(':');
      if (kind === 'role') {
        let roleId = roles[targetKey ?? ''];
        if (!roleId) {
          const data = object(
            await seed('owner', 'GET', `/rbac/tenants/${tenants.A}/roles?limit=100`),
          );
          const role = records(data.items ?? data.roles).find((row) => row.code === targetKey);
          roleId = idOf(role);
          roles[targetKey ?? ''] = roleId;
        }
        await seed('owner', 'POST', `/policies/${policyId}/roles/${roleId}`, {});
      } else
        await seed('owner', 'POST', `/groups/${groups[targetKey ?? '']}/policies`, { policyId });
    }
  }
  const seedRecords = object(fixtures.seedRecords);
  for (const spec of records(seedRecords.leads)) {
    const key = text(spec.key);
    const department = text(spec.departmentScopeId).replace('{{dept.', '').replace('}}', '');
    leads[key] = idOf(
      await seed(text(spec.createdBy), 'POST', '/leads', {
        name: key,
        email: `${key}@example.test`,
        departmentScopeId: departments[department],
        status: spec.status,
        isConfidential: spec.isConfidential,
        assignedMemberId: spec.assignedMember
          ? actors[text(spec.assignedMember)]?.memberId
          : undefined,
      }),
    );
  }
  for (const spec of records(seedRecords.tasks)) {
    const department = text(spec.departmentId).replace('{{dept.', '').replace('}}', '');
    tasks[text(spec.key)] = idOf(
      await seed('owner', 'POST', '/tasks', {
        title: spec.key,
        departmentId: departments[department],
        visibility: spec.visibility,
      }),
    );
  }
  notes.push(
    'Task seeds are created by OWNER because the fixture creators have no tasks:create policy; read/private expectations for MEMBER are unchanged.',
  );
  await seed(
    'owner',
    'PATCH',
    `/tenants/${tenants.A}/members/${actors.suspended?.memberId}/status`,
    { status: 'SUSPENDED' },
  );
  const hash = await bcrypt.hash(password, 12);
  for (const spec of records(fixtures.platformStaff)) {
    const roleKey = text(spec.role);
    const [role] = await db.select().from(platformRoles).where(eq(platformRoles.key, roleKey));
    if (!role) throw new Error(`Missing seeded platform role ${roleKey}`);
    const email = text(spec.email).replace('@', `+${run}@`);
    await db.insert(platformStaff).values({
      email,
      displayName: `ACL ${roleKey}`,
      passwordHash: hash,
      roleId: role.id,
      status: 'ACTIVE',
    });
    actors[roleKey] = { email };
    await login(roleKey, true);
  }
}
async function matrix() {
  const rolePath = `/rbac/tenants/${tenants.A}/roles`;
  for (const [id, actor, status] of [
    ['S-01', 'owner', 200],
    ['S-02', 'admin', 200],
    ['S-03', 'viewer', 403],
  ] as const)
    await check(id, actor, 'GET', rolePath, [status]);
  await check('S-04', 'viewer', 'GET', `/tenants/${tenants.A}/members`, [200, 403]);
  await check('S-05', 'member', 'GET', '/leads', [403]);
  await check('S-06', 'viewer', 'POST', rolePath, [403], {
    name: 'No access',
    permissions: ['leads:read'],
  });
  await check('S-07', 'admin', 'POST', `/tenants/${tenants.A}/close`, [403], {});
  await check('S-09', 'admin', 'POST', `/tenants/${tenants.A}/members`, [400, 403], {
    email: `acl-owner-${run}@example.test`,
    role: 'OWNER',
  });
  await check('S-10', 'member', 'POST', `/tenants/${tenants.A}/members`, [403], {
    email: `acl-admin-${run}@example.test`,
    role: 'ADMIN',
  });
  await check('S-11', 'roleadmin', 'POST', rolePath, [403], {
    name: 'Escalation',
    permissions: ['tenants:delete'],
  });
  await check(
    'S-12',
    'roleadmin',
    'PATCH',
    `/tenants/${tenants.A}/members/${actors.agent1?.memberId}/role`,
    [403],
    { role: 'ADMIN' },
  );
  await check('S-13', '', 'GET', '/leads', [401]);
  await check('S-14', 'outsider', 'GET', `/tenants/${tenants.A}/members`, [403, 404]);
  await check('S-15', 'suspended', 'GET', `/tenants/${tenants.A}/members`, [403]);
  await check('S-30', 'nopolicy', 'GET', '/leads', [403]);
  const leadBody = {
    name: 'ACL check',
    email: 'acl-check@example.test',
    departmentScopeId: departments.sales_north,
  };
  await check('S-31', 'nopolicy', 'POST', '/leads', [403], leadBody);
  const allLeads = Object.keys(leads);
  await check('S-32', 'owner', 'GET', '/leads?limit=100', [200], undefined, allLeads);
  await check('S-33', 'admin', 'GET', '/leads', [200, 403]);
  await check('S-20', 'agent1', 'GET', '/leads', [200], undefined, [
    'L1_by_agent1',
    'L3_assigned_agent1',
  ]);
  await check('S-21', 'agent1', 'GET', `/leads/${leads.L2_by_agent2}`, [403]);
  await check('S-22', 'agent1', 'GET', `/leads/${leads.L4_confidential}`, [403]);
  await check('S-24', 'agent1', 'POST', '/leads', [403], {
    ...leadBody,
    departmentScopeId: departments.support,
  });
  await check('S-24b', 'agent1', 'POST', '/leads', [403], {
    name: 'Missing scope',
    email: 'missing-scope@example.test',
  });
  await check('S-25', 'agent1', 'PATCH', `/leads/${leads.L1_by_agent1}`, [200], {
    notes: 'ACL updated',
  });
  await check('S-26', 'agent1', 'PATCH', `/leads/${leads.L3_assigned_agent1}`, [403], {
    notes: 'ACL denied',
  });
  await check('S-27', 'agent1', 'DELETE', `/leads/${leads.L1_by_agent1}`, [403]);
  await check('S-28', 'agent2', 'GET', '/leads', [200], undefined, ['L2_by_agent2']);
  await check('S-29', 'agent1', 'POST', '/leads', [403], { ...leadBody, isConfidential: true });
  await check('S-40', 'mgr', 'GET', '/leads', [200], undefined, allLeads);
  await check('S-41', 'mgr', 'PATCH', `/leads/${leads.L2_by_agent2}`, [200], {
    notes: 'Team updated',
  });
  await check('S-42', 'mgr', 'DELETE', `/leads/${leads.L5_by_mgr_unassigned}`, [403]);
  await check('S-44', 'mgr', 'DELETE', `/leads/${leads.L4_confidential}`, [403]);
  await check(
    'S-45',
    'agent3',
    'GET',
    '/leads',
    [200],
    undefined,
    allLeads.filter((name) => name !== 'L4_confidential'),
  );
  await check('S-46', 'agent3', 'PATCH', `/leads/${leads.L1_by_agent1}`, [403], {
    notes: 'Denied',
  });
  await check('S-47', 'agent3', 'GET', `/leads/${leads.L4_confidential}`, [403]);
  await check('S-61', 'agent1', 'GET', '/tasks/labels', [200]);
  await check('S-70', 'member', 'GET', '/tasks', [403]);
  await check('S-71', 'member', 'GET', `/tasks/${tasks.T3_private_by_mgr}`, [403]);
  await check('S-72', 'agent1', 'POST', '/tasks', [403], { title: 'Denied task' });
  await check('S-73', 'mgr', 'POST', `/tasks/${tasks.T1_sales_public}/assign`, [403], {
    memberId: actors.agent1?.memberId,
  });
  await check('S-74', 'owner', 'GET', '/tasks', [200]);
  await check('S-80', 'betaowner', 'GET', `/tenants/${tenants.A}/members`, [403, 404]);
  await check('S-81', 'owner', 'GET', `/tenants/${tenants.B}/members`, [403, 404]);
  const otherLead = idOf(
    await seed('betaowner', 'POST', '/leads', { name: 'B only', email: 'b-only@example.test' }),
  );
  await check('S-82', 'owner', 'GET', `/leads/${otherLead}`, [404]);
  await check('S-83', 'owner', 'POST', '/leads', [201, 400], leadBody, undefined, undefined, {
    'x-tenant-id': tenants.B!,
    'x-bff-secret': '',
  });
  await check('S-85', 'admin', 'GET', `/rbac/tenants/${tenants.B}/roles`, [403, 404]);
  await check('S-90', 'agent1', 'POST', '/policies', [403], {
    name: 'Denied policy',
    resource: 'leads',
    action: 'read',
    conditions: { always: true },
  });
  await check('S-92', 'roleadmin', 'POST', '/policies', [400], {
    name: 'Unknown resource',
    resource: 'nonexistent',
    action: 'read',
    conditions: { always: true },
  });
  await check('S-93', 'roleadmin', 'POST', '/policies', [400], {
    name: 'Invalid attribute',
    resource: 'leads',
    action: 'read',
    conditions: { attribute: 'actor.foo', operator: '$eq', value: true },
  });
  await check('S-97', 'viewer', 'GET', '/policies', [403]);
  const platformCases: [string, string, string, string, number[]][] = [
    ['P-01', 'SUPER_ADMIN', 'GET', '/platform/staff', [200]],
    ['P-02', 'SUPPORT_STAFF', 'GET', '/platform/staff', [403]],
    ['P-03', 'BILLING_STAFF', 'GET', '/plans/platform', [200]],
    ['P-04', 'BILLING_STAFF', 'POST', `/platform/tenants/${tenants.A}/support-sessions`, [403]],
    ['P-05', 'READ_ONLY_AUDITOR', 'GET', '/platform/audit-logs', [200]],
    ['P-06', 'READ_ONLY_AUDITOR', 'POST', '/platform/coupons', [403]],
    ['P-07', 'TECHNICAL_SUPPORT', 'GET', '/platform/system/database-pools', [200]],
    ['P-12', 'SUPPORT_STAFF', 'GET', '/leads', [401, 403]],
    ['P-13', 'owner', 'GET', '/platform/staff', [401, 403]],
  ];
  for (const [id, actor, method, path, status] of platformCases)
    await check(id, actor, method, path, status, method === 'POST' ? {} : undefined);
  for (const resource of ['conversations', 'campaigns', 'contacts']) {
    await check(
      `WA-${resource}-anonymous`,
      '',
      'GET',
      `/platform/whatsapp/tenants/${resource}`,
      [401],
    );
    await check(
      `WA-${resource}-tenant`,
      'owner',
      'GET',
      `/platform/whatsapp/tenants/${resource}`,
      [401, 403],
    );
    await check(
      `WA-${resource}-staff`,
      'SUPER_ADMIN',
      'GET',
      `/platform/whatsapp/tenants/${resource}?limit=1&tenantId=${tenants.A}`,
      [200],
    );
  }
  await check('S-23', 'agent1', 'POST', '/leads', [201], leadBody);
  await check('S-43', 'mgr', 'DELETE', `/leads/${leads.L1_by_agent1}`, [200]);
}
try {
  await setup();
  await matrix();
} catch (error) {
  notes.push(`BLOCKER: ${error instanceof Error ? error.message : String(error)}`);
  console.error(notes[notes.length - 1]);
} finally {
  for (const match of scenarios) {
    const id = match[1]!;
    if (!results.some((result) => result.id === id))
      results.push({
        id,
        actor: match[2]!,
        request: match[3]!,
        expected: match[4]!,
        detail:
          notes.find((note) => note.startsWith('BLOCKER:')) ??
          'Scenario needs dedicated mutation/support-session setup; not executed by this runner.',
        result: 'BLOCKED',
      });
  }
  const escape = (value: string) => value.replaceAll('|', '\\|').replaceAll('\n', ' ');
  const report = [
    `# Local access-control verification`,
    ``,
    `Run: ${run}; API: ${base.origin}; ${new Date().toISOString()}`,
    ``,
    ...notes.map((note) => `- ${note}`),
    ``,
    '| ID | Actor | Request | Expected | Actual status | Actual detail | Result |',
    '|---|---|---|---|---|---|---|',
    ...results.map(
      (row) =>
        `| ${[row.id, row.actor, row.request, row.expected, String(row.status ?? 'not executed'), row.detail, row.result].map(escape).join(' | ')} |`,
    ),
    '',
    `PASS: ${results.filter((row) => row.result === 'PASS').length}; FAIL: ${results.filter((row) => row.result === 'FAIL').length}; BLOCKED: ${results.filter((row) => row.result === 'BLOCKED').length}.`,
    '',
  ];
  await writeFile(resolve('docs/verification/access-control-matrix.md'), report.join('\n'));
  await Promise.allSettled([closeQueues(), closeSocketEmitter(), closeDb(), closeRedisClients()]);
  if (results.some((row) => row.result !== 'PASS')) process.exitCode = 1;
}
