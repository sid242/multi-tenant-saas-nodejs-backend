import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assignmentBodyDto, entityParamsDto } from '@/modules/organization/org.dto';

test('HTTP assignment contract accepts lead targets and rejects unregistered billing targets', () => {
  const entityId = '11111111-1111-4111-8111-111111111111';
  const assigneeMemberId = '22222222-2222-4222-8222-222222222222';
  assert.equal(entityParamsDto.safeParse({ entityType: 'Lead', entityId }).success, true);
  assert.equal(entityParamsDto.safeParse({ entityType: 'Invoice', entityId }).success, false);
  assert.equal(
    assignmentBodyDto.safeParse({ entityType: 'Lead', entityId, assigneeMemberId }).success,
    true,
  );
  assert.equal(
    assignmentBodyDto.safeParse({ entityType: 'Invoice', entityId, assigneeMemberId }).success,
    false,
  );
});
