import assert from 'node:assert/strict';
import { test } from 'node:test';

import { evaluatePolicyDto } from '@/modules/access/pbac/admin/policies.dto';
import { policiesService } from '@/modules/access/pbac/admin/policies.service';

test('dry run respects deny effects and preserves actor department scopes', async () => {
  const input = evaluatePolicyDto.parse({
    resource: 'leads',
    action: 'read',
    effect: 'deny',
    conditions: {
      attribute: 'resource.departmentScopeId',
      operator: '$in',
      value: 'actor.departmentIds',
    },
    record: { departmentScopeId: 'sales' },
    actor: { departmentIds: ['sales'] },
  });
  const result = await policiesService.dryRunEvaluation('tenant-1', input);
  assert.equal(result.allowed, false);
  assert.equal(result.effect, 'deny');
  assert.equal(result.traces[0]?.matched, true);
});
