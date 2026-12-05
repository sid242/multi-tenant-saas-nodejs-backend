import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Policy } from '@/db/schema/access/policies';
import { evaluatePlatformPolicies } from '@/modules/access/pbac/platform-policy.service';

test('platform policy decisions enforce bound allows and denies and fail closed for unsupported conditions', () => {
  const allow = {
    id: 'allow',
    isActive: true,
    tenantId: null,
    resource: '*',
    action: '*',
    effect: 'allow',
    conditions: { always: true },
    priority: 0,
    name: 'allow',
  } as Policy;
  const deny = { ...allow, id: 'deny', effect: 'deny' as const, name: 'deny' };
  assert.equal(evaluatePlatformPolicies([], 'staff'), true);
  assert.equal(evaluatePlatformPolicies([allow], 'staff'), true);
  assert.equal(evaluatePlatformPolicies([allow, deny], 'staff'), false);
  assert.equal(
    evaluatePlatformPolicies(
      [{ ...allow, conditions: { attribute: 'resource.id', operator: '$eq', value: 'x' } }],
      'staff',
    ),
    false,
  );
});
