import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { registerDto } from '../src/modules/identity/auth/auth.dto';
import { createTenantDto } from '../src/modules/tenants/tenants.dto';

describe('Signup & Onboarding Hardening Unit Tests', () => {
  describe('registerDto plan hint validation', () => {
    it('accepts optional planKey and billingInterval and normalizes planKey', () => {
      const parsed = registerDto.parse({
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
        password: 'Password@123',
        planKey: 'pro',
        billingInterval: 'yearly',
      });

      assert.equal(parsed.planKey, 'PRO');
      assert.equal(parsed.billingInterval, 'yearly');
    });

    it('accepts registration without planKey or billingInterval', () => {
      const parsed = registerDto.parse({
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@example.com',
        password: 'Password@123',
      });

      assert.equal(parsed.planKey, undefined);
      assert.equal(parsed.billingInterval, undefined);
    });

    it('rejects invalid billingInterval values', () => {
      assert.throws(() =>
        registerDto.parse({
          firstName: 'Ada',
          lastName: 'Lovelace',
          email: 'ada@example.com',
          password: 'Password@123',
          planKey: 'PRO',
          billingInterval: 'weekly',
        }),
      );
    });
  });

  describe('createTenantDto strict validation', () => {
    it('accepts name and slug only', () => {
      const parsed = createTenantDto.parse({
        name: 'Acme Realty',
        slug: 'acme-realty',
      });

      assert.equal(parsed.name, 'Acme Realty');
      assert.equal(parsed.slug, 'acme-realty');
    });

    it('rejects client-supplied plan overrides on workspace creation', () => {
      assert.throws(() =>
        createTenantDto.parse({
          name: 'Acme Realty',
          slug: 'acme-realty',
          plan: 'PRO',
        }),
      );
    });
  });
});
