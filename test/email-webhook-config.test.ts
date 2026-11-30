import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { test } from 'node:test';
import { promisify } from 'node:util';

const run = promisify(execFile);

test('production requires configured email feedback authentication', async () => {
  const productionEnv = {
    ...process.env,
    NODE_ENV: 'production',
    APP_BASE_DOMAIN: 'example.com',
    ALLOW_UNSCANNED_FILES: 'false',
    ENCRYPTION_KEY: 'production-encryption-key-at-least-32-characters',
    BFF_SHARED_SECRET: 'production-bff-key-at-least-32-characters',
    INTERNAL_API_SECRET: 'production-internal-key-at-least-32-characters',
    EMAIL_BOUNCE_WEBHOOK_SECRET: '',
    SES_NOTIFICATION_TOPIC_ARN: '',
  };
  await assert.rejects(
    run(process.execPath, ['--import', 'tsx', '-e', "import('./src/config/env')"], {
      env: productionEnv,
    }),
    (error: unknown) =>
      error instanceof Error &&
      error.message.includes('EMAIL_BOUNCE_WEBHOOK_SECRET or SES_NOTIFICATION_TOPIC_ARN'),
  );
  await run(process.execPath, ['--import', 'tsx', '-e', "import('./src/config/env')"], {
    env: { ...productionEnv, EMAIL_BOUNCE_WEBHOOK_SECRET: 'production-webhook-secret' },
  });
  await run(process.execPath, ['--import', 'tsx', '-e', "import('./src/config/env')"], {
    env: {
      ...productionEnv,
      SES_NOTIFICATION_TOPIC_ARN: 'arn:aws:sns:us-east-1:123456789012:bounces',
    },
  });
});
