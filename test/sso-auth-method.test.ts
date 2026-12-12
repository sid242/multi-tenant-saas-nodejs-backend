import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isSsoAuthMethod } from '@/modules/identity/sso/sso.auth-method';

test('only SSO sessions satisfy workspace SSO enforcement', () => {
  assert.equal(isSsoAuthMethod('SSO'), true);
  for (const method of ['PASSWORD', 'MAGIC_LINK', 'SCIM', '', undefined, null]) {
    assert.equal(isSsoAuthMethod(method), false, String(method));
  }
});
