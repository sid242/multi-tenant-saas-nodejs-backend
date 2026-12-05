import assert from 'node:assert/strict';
import { test } from 'node:test';

import { arePolicyConditionsValid } from '@/modules/access/pbac/registry/pbac.registry';

test('policy conditions reject incompatible operators, values and dynamic references', () => {
  const condition = (attribute: string, operator: string, value: unknown) => ({
    attribute: `resource.${attribute}`,
    operator,
    value,
  });
  assert.equal(
    arePolicyConditionsValid('leads', condition('isConfidential', '$startsWith', 't')),
    false,
  );
  assert.equal(arePolicyConditionsValid('leads', condition('stateGeoId', '$eq', 'banana')), false);
  assert.equal(
    arePolicyConditionsValid('leads', condition('departmentScopeId', '$in', 'one')),
    false,
  );
  assert.equal(
    arePolicyConditionsValid('leads', condition('departmentScopeId', '$eq', 'actor.departmentIds')),
    false,
  );
  assert.equal(
    arePolicyConditionsValid('leads', condition('departmentScopeId', '$in', 'actor.departmentIds')),
    true,
  );
  assert.equal(
    arePolicyConditionsValid('leads', condition('stateGeoId', '$in', 'actor.geoStateIds')),
    true,
  );
  assert.equal(
    arePolicyConditionsValid('leads', condition('stateGeoId', '$in', 'actor.departmentIds')),
    false,
  );
});
