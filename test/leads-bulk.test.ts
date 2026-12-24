import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { bulkLeadDeleteDto, bulkLeadStatusDto } from '../src/modules/leads/leads.dto';

describe('CRM Leads Bulk DTO Tests', () => {
  const validId = '11111111-1111-4111-8111-111111111111';
  const secondId = '22222222-2222-4222-8222-222222222222';

  it('validates bulkLeadStatusDto bounds, stage enum, and strict keys', () => {
    const parsed = bulkLeadStatusDto.parse({ leadIds: [validId, secondId], status: 'qualified' });
    assert.equal(parsed.leadIds.length, 2);
    assert.equal(parsed.status, 'qualified');

    assert.throws(() => bulkLeadStatusDto.parse({ leadIds: [], status: 'won' }));
    assert.throws(() => bulkLeadStatusDto.parse({ leadIds: [validId], status: 'invalid-stage' }));
    assert.throws(() => bulkLeadStatusDto.parse({ leadIds: [validId], status: 'won', extra: 1 }));
    assert.throws(() =>
      bulkLeadStatusDto.parse({
        leadIds: Array.from({ length: 101 }, () => validId),
        status: 'won',
      }),
    );
  });

  it('validates bulkLeadDeleteDto UUID array, bounds, and strict keys', () => {
    const parsed = bulkLeadDeleteDto.parse({ leadIds: [validId] });
    assert.deepEqual(parsed.leadIds, [validId]);

    assert.throws(() => bulkLeadDeleteDto.parse({ leadIds: [] }));
    assert.throws(() => bulkLeadDeleteDto.parse({ leadIds: ['not-a-uuid'] }));
    assert.throws(() => bulkLeadDeleteDto.parse({ leadIds: [validId], force: true }));
    assert.throws(() =>
      bulkLeadDeleteDto.parse({
        leadIds: Array.from({ length: 101 }, () => validId),
      }),
    );
  });
});
