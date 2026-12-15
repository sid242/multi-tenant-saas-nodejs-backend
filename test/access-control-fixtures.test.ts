import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { z } from 'zod';

import type { Policy } from '@/db/schema/access/policies';
import { createPolicyDto } from '@/modules/access/pbac/admin/policies.dto';
import { evaluatePolicies } from '@/modules/access/pbac/engine/pbac.evaluator';
import type { ActorContext } from '@/modules/access/pbac/engine/pbac.types';

const fixture = z
  .object({
    policies: z.array(z.object({ key: z.string(), attachTo: z.array(z.string()) }).passthrough()),
  })
  .parse(
    JSON.parse(
      readFileSync(new URL('./fixtures/access-test-fixtures.json', import.meta.url), 'utf8'),
    ),
  );
const policies = fixture.policies.map((spec) => {
  const input = createPolicyDto.parse(spec);
  const policy: Policy = {
    ...input,
    id: spec.key,
    tenantId: 'fixture-tenant',
    description: null,
    createdBy: null,
    updatedBy: null,
    createdByMemberId: null,
    updatedByMemberId: null,
    createdByStaffId: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  return { policy, targets: spec.attachTo };
});
const agent: ActorContext = {
  userId: 'agent1',
  memberId: 'agent1',
  roleKeys: ['SALES_AGENT'],
  departmentIds: ['sales_north'],
};
const manager: ActorContext = {
  userId: 'mgr',
  memberId: 'mgr',
  roleKeys: ['SALES_MANAGER'],
  teamMemberIds: ['agent1', 'agent2'],
};
function evaluate(
  actor: ActorContext,
  action: string,
  record: Record<string, unknown>,
  resource = 'leads',
  group?: string,
) {
  const targets = actor.roleKeys.map((key) => `role:${key}`);
  if (group) targets.push(`group:${group}`);
  return evaluatePolicies(
    policies
      .filter(
        ({ policy, targets: bindings }) =>
          policy.resource === resource &&
          (policy.action === '*' || policy.action === action) &&
          bindings.some((target) => targets.includes(target)),
      )
      .map(({ policy }) => policy),
    { actor, resource: record },
  ).allowed;
}

for (const [id, record, allowed] of [
  ['S-20-own', { id: 'L1', createdByMemberId: 'agent1', isConfidential: false }, true],
  [
    'S-20-assigned',
    { id: 'L3', createdByMemberId: 'mgr', assignedMemberIds: ['agent1'], isConfidential: false },
    true,
  ],
  ['S-21', { id: 'L2', createdByMemberId: 'agent2', isConfidential: false }, false],
  ['S-22', { id: 'L4', assignedMemberIds: ['agent1'], isConfidential: true }, false],
] as const)
  test(`${id}: fixture agent lead visibility`, () =>
    assert.equal(evaluate(agent, 'read', record), allowed));

for (const [id, department, allowed] of [
  ['S-23', 'sales_north', true],
  ['S-24', 'support', false],
  ['S-24b', undefined, false],
] as const) {
  test(`${id}: fixture create scope fails closed`, () =>
    assert.equal(
      evaluate(agent, 'create', { departmentScopeId: department, isConfidential: false }),
      allowed,
    ));
}
test('S-25/S-26: assignment grants read, but only the creator may update', () => {
  assert.equal(
    evaluate(agent, 'update', { createdByMemberId: 'agent1', isConfidential: false }),
    true,
  );
  assert.equal(
    evaluate(agent, 'update', {
      createdByMemberId: 'mgr',
      assignedMemberIds: ['agent1'],
      isConfidential: false,
    }),
    false,
  );
});
test('S-29/S-30/S-31: confidential creation and custom roles without policies are denied', () => {
  assert.equal(
    evaluate(agent, 'create', { departmentScopeId: 'sales_north', isConfidential: true }),
    false,
  );
  const actor = { ...agent, roleKeys: ['NO_POLICY_ROLE'] };
  assert.equal(evaluate(actor, 'read', {}), false);
  assert.equal(evaluate(actor, 'create', {}), false);
});
test('S-40/S-41: managers may read and update team records', () => {
  assert.equal(
    evaluate(manager, 'read', { createdByMemberId: 'agent2', isConfidential: false }),
    true,
  );
  assert.equal(
    evaluate(manager, 'read', { createdByMemberId: 'agent2', isConfidential: true }),
    true,
  );
  assert.equal(evaluate(manager, 'update', { createdByMemberId: 'agent2' }), true);
});
test('S-42/S-43/S-44: manager deletion requires new, nonconfidential records', () => {
  assert.equal(evaluate(manager, 'delete', { status: 'won', isConfidential: false }), false);
  assert.equal(evaluate(manager, 'delete', { status: 'new', isConfidential: false }), true);
  assert.equal(evaluate(manager, 'delete', { status: 'new', isConfidential: true }), false);
});
test('S-45/S-47: a group allow cannot overcome the higher priority role deny', () => {
  assert.equal(
    evaluate(
      agent,
      'read',
      { createdByMemberId: 'agent2', isConfidential: false },
      'leads',
      'vip_desk',
    ),
    true,
  );
  assert.equal(
    evaluate(
      agent,
      'read',
      { createdByMemberId: 'agent2', isConfidential: true },
      'leads',
      'vip_desk',
    ),
    false,
  );
});
test('S-50/S-51/S-52: highest tier decides, same-tier deny wins, inactive policies are ignored', () => {
  const deny = policies.find(({ policy }) => policy.id === 'deny_confidential')!.policy;
  const allow: Policy = {
    ...deny,
    id: 'temporary-allow',
    effect: 'allow',
    priority: 200,
    conditions: { always: true },
  };
  const context = { actor: agent, resource: { isConfidential: true } };
  assert.equal(evaluatePolicies([deny, allow], context).allowed, true);
  assert.equal(
    evaluatePolicies([deny, allow, { ...allow, id: 'same-tier-deny', effect: 'deny' }], context)
      .allowed,
    false,
  );
  assert.equal(evaluatePolicies([deny, { ...allow, isActive: false }], context).allowed, false);
});
test('S-70/S-71: task department and private-record policies compose', () => {
  const member = { ...agent, roleKeys: ['MEMBER'], departmentIds: ['sales'] };
  assert.equal(
    evaluate(
      member,
      'read',
      { departmentId: 'sales', visibility: 'WORKSPACE', createdByMemberId: 'mgr' },
      'tasks',
    ),
    true,
  );
  assert.equal(
    evaluate(
      member,
      'read',
      { departmentId: 'support', visibility: 'WORKSPACE', createdByMemberId: 'agent2' },
      'tasks',
    ),
    false,
  );
  assert.equal(
    evaluate(
      member,
      'read',
      { departmentId: 'sales', visibility: 'PERSONAL', createdByMemberId: 'mgr' },
      'tasks',
    ),
    false,
  );
});
