import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';

import type { Policy } from '@/db/schema/access/policies';
import { permissionPolicyTargets } from '@/modules/access/explain/permission-policy-targets';
import { createPlatformPolicyDto } from '@/modules/access/pbac/admin/policies.dto';
import { bindResourcePolicy } from '@/modules/access/pbac/context/pbac.resource-scope';
import {
  policyEnvironment,
  runWithPolicyEnvironment,
} from '@/modules/access/pbac/context/policy-environment';
import { compilePoliciesToSqlScope } from '@/modules/access/pbac/engine/pbac.compiler';
import { evaluatePolicies } from '@/modules/access/pbac/engine/pbac.evaluator';
import {
  arePolicyConditionsValid,
  isValidAction,
} from '@/modules/access/pbac/registry/pbac.registry';
import { ALL_PERMISSION_KEYS } from '@/modules/access/rbac/access.catalogue';
import { normalizeAddressResource } from '@/modules/addresses/addresses.policy';
import { filePolicyColumns, normalizeFileResource } from '@/modules/files/files.policy';
import {
  ASSIGNMENT_ENTITY_TYPES,
  ASSIGNMENT_TARGETS,
} from '@/modules/organization/assignments/assignment-targets';
import { assignmentBodyDto } from '@/modules/organization/org.dto';

const leaf = (attribute: string, value: string) => ({
  attribute: `resource.${attribute}`,
  operator: '$eq' as const,
  value,
});

test('variant-only fields require a positive selector in the same all branch', () => {
  const visibility = leaf('visibility', 'PRIVATE');
  assert.equal(arePolicyConditionsValid('files', visibility), false);
  assert.equal(
    arePolicyConditionsValid('files', { all: [leaf('targetType', 'File'), visibility] }),
    true,
  );
  assert.equal(
    arePolicyConditionsValid('files', { any: [leaf('targetType', 'File'), visibility] }),
    false,
  );
  assert.equal(
    arePolicyConditionsValid('files', { all: [leaf('targetType', 'FileFolder'), visibility] }),
    false,
  );
  assert.equal(
    arePolicyConditionsValid('org', {
      all: [leaf('targetType', 'Department'), leaf('code', 'ENG')],
    }),
    true,
  );
  assert.equal(arePolicyConditionsValid('org', leaf('code', 'ENG')), false);
});

test('file-only conditions compile safely on folders and retain deny behavior', () => {
  const policy = {
    id: 'p',
    name: 'Private files',
    resource: 'files',
    action: 'read',
    tenantId: 't',
    isActive: true,
    priority: 0,
    effect: 'allow',
    conditions: { all: [leaf('targetType', 'File'), leaf('visibility', 'PRIVATE')] },
  } as Policy;
  const actor = { userId: 'u', roleKeys: [] };
  assert.equal(
    evaluatePolicies([policy], { actor, resource: { targetType: 'FileFolder' } }).allowed,
    false,
  );
  assert.equal(
    evaluatePolicies([policy], { actor, resource: { targetType: 'File', visibility: 'PRIVATE' } })
      .allowed,
    true,
  );
  const scope = compilePoliciesToSqlScope([policy], filePolicyColumns(true), actor);
  const query = new PgDialect().sqlToQuery(scope.sqlClause!);
  assert.ok(query.sql.includes('FileFolder'));
  assert.ok(query.sql.includes('NULL'));
  assert.equal(scope.hasDenyAll, false);
  const invalidDeny = {
    ...policy,
    effect: 'deny' as const,
    conditions: leaf('visibility', 'PRIVATE'),
  };
  assert.equal(
    evaluatePolicies([policy, invalidDeny], {
      actor,
      resource: { targetType: 'File', visibility: 'PUBLIC' },
    }).allowed,
    false,
  );
  assert.equal(
    compilePoliciesToSqlScope([policy, invalidDeny], filePolicyColumns(true), actor).hasDenyAll,
    true,
  );
});

test('saved trees have a global fifty-node budget, not fifty per branch', () => {
  const group = { all: Array.from({ length: 25 }, () => leaf('status', 'NEW')) };
  assert.equal(arePolicyConditionsValid('leads', { all: [group, group] }), false);
});

test('platform conditional policies accept supported fields and reject unsupported surfaces', () => {
  const policy = {
    name: 'Active tenants',
    resource: 'tenants',
    action: 'read',
    conditions: leaf('status', 'ACTIVE'),
  };
  assert.equal(createPlatformPolicyDto.safeParse(policy).success, true);
  assert.equal(
    createPlatformPolicyDto.safeParse({ ...policy, conditions: leaf('passwordHash', 'secret') })
      .success,
    false,
  );
  assert.equal(createPlatformPolicyDto.safeParse({ ...policy, resource: '*' }).success, false);
  assert.equal(
    createPlatformPolicyDto.safeParse({ ...policy, resource: 'billing' }).success,
    false,
  );
  assert.equal(
    createPlatformPolicyDto.safeParse({
      ...policy,
      resource: 'billing',
      conditions: { always: true },
    }).success,
    true,
  );
});

test('permission explanations resolve route aliases and preserve ambiguous operations', () => {
  assert.deepEqual(permissionPolicyTargets('roles:assign'), [
    { resource: 'members', action: 'update' },
  ]);
  assert.deepEqual(permissionPolicyTargets('departments:update'), [
    { resource: 'org', action: 'update' },
  ]);
  assert.deepEqual(permissionPolicyTargets('api_keys:read'), [
    { resource: 'api-keys', action: 'read' },
  ]);
  assert.deepEqual(permissionPolicyTargets('reports:run'), [
    { resource: 'reports', action: 'export' },
  ]);
  assert.deepEqual(permissionPolicyTargets('whatsapp:conversation:reply'), [
    { resource: 'whatsapp-conversations', action: 'reply' },
  ]);
  assert.ok(permissionPolicyTargets('roles:read').length > 1);
});

test('every assignment target has a validated contract, RBAC permissions and an enforced policy action', () => {
  for (const entityType of ASSIGNMENT_ENTITY_TYPES) {
    const target = ASSIGNMENT_TARGETS[entityType];
    assert.ok(ALL_PERMISSION_KEYS.includes(target.readPermission), target.readPermission);
    assert.ok(ALL_PERMISSION_KEYS.includes(target.managePermission), target.managePermission);
    assert.equal(isValidAction(target.resource, target.manageAction), true);
    assert.equal(
      arePolicyConditionsValid(target.resource, {
        attribute: 'resource.id',
        operator: '$assignedTo',
        value: target.resource === 'leads' ? 'Lead' : target.resource,
      }),
      true,
    );
    assert.equal(
      assignmentBodyDto.safeParse({
        entityType,
        entityId: '11111111-1111-4111-8111-111111111111',
        assigneeMemberId: '22222222-2222-4222-8222-222222222222',
      }).success,
      true,
    );
  }
  assert.equal(
    arePolicyConditionsValid('files', {
      attribute: 'resource.id',
      operator: '$assignedTo',
      value: 'Lead',
    }),
    false,
  );
});

test('policy projections preserve null folder scopes and numeric geography', () => {
  const file = normalizeFileResource({ folderId: null, ownerMemberId: null });
  assert.equal(file.folderId, null);
  assert.equal(file.createdByMemberId, null);
  const folder = normalizeFileResource({ parentId: null, createdByMemberId: null });
  assert.equal(folder.targetType, 'FileFolder');
  assert.equal(folder.folderId, null);
  assert.equal(normalizeAddressResource({ stateGeoId: 42 }).stateGeoId, 42);
});

test('bound resource callbacks retain the trusted request environment', () => {
  const time = new Date('2026-12-07T00:00:00.000Z');
  const bound = runWithPolicyEnvironment({ currentTime: time, ip: '192.0.2.10' }, () =>
    bindResourcePolicy(() => policyEnvironment()),
  );
  assert.deepEqual(bound(), { currentTime: time, ip: '192.0.2.10' });
  assert.equal(policyEnvironment().ip, undefined);
});
