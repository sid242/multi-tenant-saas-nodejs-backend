import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getTableColumns } from 'drizzle-orm';

import { invoices } from '@/db/schema/billing/invoices';
import { payments } from '@/db/schema/billing/payments';
import { subscriptions } from '@/db/schema/billing/subscriptions';
import { fileFolders, files } from '@/db/schema/content/files';
import { departments, shifts } from '@/db/schema/org/structures';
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
  const files = PBAC_REGISTRY.resources.find((resource) => resource.resource === 'files');
  const billing = PBAC_REGISTRY.resources.find((resource) => resource.resource === 'billing');
  const audit = PBAC_REGISTRY.resources.find((resource) => resource.resource === 'audit');
  const org = PBAC_REGISTRY.resources.find((resource) => resource.resource === 'org');
  assert.equal(
    files?.attributes.find((attribute) => attribute.path === 'resource.createdAt')?.type,
    'date',
  );
  assert.equal(
    billing?.attributes.find((attribute) => attribute.path === 'resource.currency')?.type,
    'string',
  );
  assert.equal(
    audit?.attributes.find((attribute) => attribute.path === 'resource.actorUserId')?.type,
    'string',
  );
  assert.equal(
    org?.attributes.find((attribute) => attribute.path === 'resource.code')?.type,
    'string',
  );
});

test('multi-table policy fields have a backing column or declared projection alias', () => {
  const definitions = new Map(PBAC_REGISTRY.resources.map((entry) => [entry.resource, entry]));
  const storedFileColumns = getTableColumns(files);
  const fileColumns = { ...storedFileColumns, createdByMemberId: storedFileColumns.ownerMemberId };
  const folderColumns = getTableColumns(fileFolders);
  const fileAliases = {
    ...folderColumns,
    ownerMemberId: folderColumns.createdByMemberId,
    folderId: folderColumns.parentId,
  };
  for (const attribute of definitions.get('files')?.attributes ?? []) {
    const key = attribute.path.replace('resource.', '');
    if (key === 'targetType') {
      assert.deepEqual(attribute.values, ['File', 'FileFolder']);
      continue;
    }
    assert.ok(key in fileColumns, `File lacks ${key}`);
    if (key !== 'visibility') assert.ok(key in fileAliases, `FileFolder lacks ${key}`);
  }
  for (const table of [invoices, payments, subscriptions]) {
    const columns = getTableColumns(table);
    for (const attribute of definitions.get('billing')?.attributes ?? []) {
      assert.ok(attribute.path.replace('resource.', '') in columns);
    }
  }
  for (const table of [departments, shifts]) {
    const columns = getTableColumns(table);
    for (const attribute of definitions.get('org')?.attributes ?? []) {
      if (attribute.path === 'resource.targetType') {
        assert.deepEqual(attribute.values, ['Department', 'Shift', 'Workspace']);
        continue;
      }
      if (table === shifts && attribute.path === 'resource.code') {
        assert.deepEqual(attribute.targetTypes, ['Department']);
        continue;
      }
      assert.ok(attribute.path.replace('resource.', '') in columns);
    }
  }
});
