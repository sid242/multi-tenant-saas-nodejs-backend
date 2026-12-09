import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { after, test } from 'node:test';

import { closeDb } from '../src/config/db';
import { env } from '../src/config/env';
import { closeRedisClients } from '../src/config/redis';
import {
  getPublicBillingConfig,
  getRazorpayMode,
  validateRazorpayModeConfig,
} from '../src/modules/billing/providers/razorpay/razorpay.client';
import {
  verifyOrderPaymentSignature,
  verifySubscriptionPaymentSignature,
} from '../src/modules/billing/providers/razorpay/razorpay.signature';

after(async () => {
  await Promise.allSettled([closeRedisClients(), closeDb()]);
});

function withEnvOverrides(
  overrides: Partial<
    Record<
      'RAZORPAY_MODE' | 'RAZORPAY_KEY_ID' | 'RAZORPAY_KEY_SECRET' | 'RAZORPAY_WEBHOOK_SECRET',
      string | undefined
    >
  >,
  fn: () => void,
) {
  const mutableEnv = env as Record<string, unknown>;
  const previous: Record<string, unknown> = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = mutableEnv[key];
    mutableEnv[key] = overrides[key as keyof typeof overrides];
  }
  try {
    fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      mutableEnv[key] = previous[key];
    }
  }
}

test('validateRazorpayModeConfig enforces rzp_test_ prefix in test mode', () => {
  withEnvOverrides(
    {
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_live_123456',
      RAZORPAY_KEY_SECRET: 'secret_123',
    },
    () => {
      assert.equal(getRazorpayMode(), 'test');
      assert.throws(() => validateRazorpayModeConfig(), /rzp_test_/);
    },
  );

  withEnvOverrides(
    {
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: 'rzp_test_123456',
      RAZORPAY_KEY_SECRET: 'secret_123',
    },
    () => {
      const cfg = validateRazorpayModeConfig();
      assert.equal(cfg.mode, 'test');
      assert.equal(cfg.keyId, 'rzp_test_123456');
    },
  );
});

test('validateRazorpayModeConfig enforces rzp_live_ prefix and non-placeholder webhook secret in live mode', () => {
  withEnvOverrides(
    {
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_test_123456',
      RAZORPAY_KEY_SECRET: 'secret_123',
      RAZORPAY_WEBHOOK_SECRET: 'whsec_123',
    },
    () => {
      assert.equal(getRazorpayMode(), 'live');
      assert.throws(() => validateRazorpayModeConfig(), /rzp_live_/);
    },
  );

  withEnvOverrides(
    {
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_123456',
      RAZORPAY_KEY_SECRET: 'live_secret_123',
      RAZORPAY_WEBHOOK_SECRET: '<paste-webhook-secret>',
    },
    () => {
      assert.throws(() => validateRazorpayModeConfig(), /RAZORPAY_WEBHOOK_SECRET/);
    },
  );

  withEnvOverrides(
    {
      RAZORPAY_MODE: 'live',
      RAZORPAY_KEY_ID: 'rzp_live_123456',
      RAZORPAY_KEY_SECRET: 'live_secret_123',
      RAZORPAY_WEBHOOK_SECRET: 'live_whsec_123',
    },
    () => {
      const cfg = validateRazorpayModeConfig();
      assert.equal(cfg.mode, 'live');
      const publicCfg = getPublicBillingConfig();
      assert.deepEqual(publicCfg, {
        provider: 'razorpay',
        mode: 'live',
        configured: true,
        currency: env.RAZORPAY_CURRENCY || 'INR',
      });
    },
  );
});

test('getPublicBillingConfig never exposes secrets and reports configured=false when missing', () => {
  withEnvOverrides(
    {
      RAZORPAY_MODE: 'test',
      RAZORPAY_KEY_ID: undefined,
      RAZORPAY_KEY_SECRET: undefined,
    },
    () => {
      const publicCfg = getPublicBillingConfig();
      assert.equal(publicCfg.provider, 'razorpay');
      assert.equal(publicCfg.mode, 'test');
      assert.equal(publicCfg.configured, false);
      assert.equal('keySecret' in publicCfg, false);
      assert.equal('webhookSecret' in publicCfg, false);
    },
  );
});

test('verifyOrderPaymentSignature and verifySubscriptionPaymentSignature validate HMAC SHA256', () => {
  withEnvOverrides(
    {
      RAZORPAY_KEY_SECRET: 'test_key_secret_abc',
    },
    () => {
      const orderId = 'order_123';
      const paymentId = 'pay_456';
      const orderSig = crypto
        .createHmac('sha256', 'test_key_secret_abc')
        .update(`${orderId}|${paymentId}`)
        .digest('hex');

      assert.equal(verifyOrderPaymentSignature({ orderId, paymentId, signature: orderSig }), true);
      assert.equal(
        verifyOrderPaymentSignature({ orderId, paymentId, signature: 'invalid_sig' }),
        false,
      );

      const subscriptionId = 'sub_789';
      const subSig = crypto
        .createHmac('sha256', 'test_key_secret_abc')
        .update(`${paymentId}|${subscriptionId}`)
        .digest('hex');

      assert.equal(
        verifySubscriptionPaymentSignature({ subscriptionId, paymentId, signature: subSig }),
        true,
      );
    },
  );
});
