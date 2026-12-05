import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PBAC_REGISTRY } from '@/modules/access/pbac/registry/pbac.registry';

test('table-backed policy resources expose their actual column types', () => {
  const leads = PBAC_REGISTRY.resources.find((resource) => resource.resource === 'leads');
  const addresses = PBAC_REGISTRY.resources.find((resource) => resource.resource === 'addresses');
  assert.equal(
    leads?.attributes.find((attribute) => attribute.path === 'resource.isConfidential')?.type,
    'boolean',
  );
  assert.equal(
    leads?.attributes.find((attribute) => attribute.path === 'resource.stateGeoId')?.type,
    'number',
  );
  assert.equal(
    leads?.attributes.find((attribute) => attribute.path === 'resource.createdAt')?.type,
    'date',
  );
  assert.equal(
    addresses?.attributes.find((attribute) => attribute.path === 'resource.stateGeoId')?.type,
    'number',
  );
});
