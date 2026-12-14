import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { importMemberRowSchema, validateMemberImportDto } from '@/modules/tenants/tenants.dto';

describe('Member Import/Export DTO & Validation', () => {
  it('converts blank managerEmail and optional strings to undefined instead of failing', () => {
    const parsed = importMemberRowSchema.parse({
      email: 'alice@yopmail.com',
      role: 'MEMBER',
      firstName: '  ',
      managerEmail: '',
    });

    assert.equal(parsed.email, 'alice@yopmail.com');
    assert.equal(parsed.firstName, undefined);
    assert.equal(parsed.managerEmail, undefined);
  });

  it('accepts rows with invalid email or overlong fields at DTO level so service can report per-row errors', () => {
    const parsed = validateMemberImportDto.safeParse({
      rows: [
        { email: 'not-an-email', role: 'MEMBER' },
        { email: 'valid@yopmail.com', firstName: 'A'.repeat(60) },
      ],
    });

    assert.equal(parsed.success, true);
  });

  it('rejects more than 500 rows', () => {
    const rows = Array.from({ length: 501 }, (_, i) => ({
      email: `user${i}@yopmail.com`,
      role: 'MEMBER',
    }));

    const parsed = validateMemberImportDto.safeParse({ rows });
    assert.equal(parsed.success, false);
  });
});
