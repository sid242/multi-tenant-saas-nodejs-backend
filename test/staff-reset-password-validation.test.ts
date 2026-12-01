import assert from 'node:assert/strict';
import { test } from 'node:test';

import { completeStaffPasswordResetDto } from '@/modules/platform/platform.dto';

test('staff recovery validates the bcrypt UTF-8 byte boundary for ASCII and multibyte passwords', () => {
  const token = 'a'.repeat(64);
  for (const password of [`Aa1!${'x'.repeat(68)}`, `Aa1!${'é'.repeat(34)}`]) {
    assert.equal(completeStaffPasswordResetDto.safeParse({ token, password }).success, true);
  }
  for (const password of [
    `Aa1!${'x'.repeat(69)}`,
    `Aa1!${'é'.repeat(35)}`,
    `Aa1!${'😀'.repeat(18)}`,
  ]) {
    assert.equal(completeStaffPasswordResetDto.safeParse({ token, password }).success, false);
  }
});
