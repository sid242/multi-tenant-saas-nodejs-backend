import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { primaryTenantPolicyDb, runWithTenantDb } from '@/db/tenancy/context';

after(async () => {
  await closeDb();
});

test('primary policy queries bind the requested tenant and restricted role', async () => {
  const tenantId = '11111111-1111-4111-8111-111111111111';
  const rows = await primaryTenantPolicyDb(tenantId).execute<{ tenant_id: string; role: string }>(
    sql`SELECT current_setting('app.tenant_id', true) AS tenant_id, current_user AS role`,
  );
  assert.equal(rows[0]?.tenant_id, tenantId);
  assert.equal(rows[0]?.role, 'tenant_app_role');
  assert.throws(
    () =>
      runWithTenantDb({ tenantId, db }, () =>
        primaryTenantPolicyDb('22222222-2222-4222-8222-222222222222'),
      ),
    { status: 403 },
  );
});
