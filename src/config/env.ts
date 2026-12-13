import { z } from 'zod';

const bool = (def = false) =>
  z
    .enum(['true', 'false'])
    .default(def ? 'true' : 'false')
    .transform((v) => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'local', 'test', 'stage', 'production']).default('development'),
  APP_NAME: z.string().default('api'),
  FOUNDATION_MODULES: z.string().default('leads'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  TRUST_PROXY: z.coerce.number().int().min(0).max(16).default(0),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:3000,http://localhost:3001'),
  CORS_ALLOW_LAN: bool(true),

  // Tenancy & Custom Domain Configuration
  APP_BASE_DOMAIN: z.string().default('example.com'),
  APP_PROTOCOL: z.enum(['http', 'https']).default('https'),
  PLATFORM_HOST: z.string().default('example.com'),
  RESERVED_SUBDOMAINS: z.string().default('www,api,app,admin,platform,auth,static,cdn,mail,status'),
  TENANCY_MODES: z.string().default('path,subdomain,customDomain'),
  CUSTOM_DOMAIN_CNAME_TARGET: z.string().default('tenants.example.com'),
  BFF_SHARED_SECRET: z.string().min(16).default('bff-dev-shared-secret-key-min-16-chars'),
  BFF_SHARED_SECRET_PREVIOUS: z.string().min(16).optional(),
  INTERNAL_API_SECRET: z.string().min(16).default('internal-dev-secret-key-min-16-chars'),
  INTERNAL_API_SECRET_PREVIOUS: z.string().min(16).optional(),
  METRICS_BEARER_TOKEN: z.string().min(16).optional(),
  INTERNAL_ALLOWED_IPS: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  SSO_SP_ENTITY_ID_BASE: z.string().optional(),
  // Public host of this API, used for SAML ACS / OIDC callback URLs when it differs from the app host.
  SSO_CALLBACK_HOST: z.string().optional(),

  DATABASE_URL: z.string().min(1),
  DATABASE_MIGRATION_URL: z.string().min(1).optional(),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DB_CONNECT_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(60).default(10),
  DB_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(3600).default(30),
  DB_MAX_LIFETIME_SECONDS: z.coerce.number().int().min(60).max(86400).default(1800),
  DEDICATED_POOL_MAX_TENANTS: z.coerce.number().int().min(1).max(200).default(20),
  DEDICATED_POOL_SIZE: z.coerce.number().int().min(1).max(20).default(5),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  CACHE_REDIS_URL: z
    .string()
    .optional()
    .transform((val) => (val?.trim() ? val : undefined)),
  QUEUE_REDIS_URL: z
    .string()
    .optional()
    .transform((val) => (val?.trim() ? val : undefined)),
  SOCKET_REDIS_URL: z
    .string()
    .optional()
    .transform((val) => (val?.trim() ? val : undefined)),

  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  JWT_PLATFORM_SECRET: z.string().min(32),
  JWT_SUPPORT_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_SECONDS: z.coerce
    .number()
    .int()
    .default(60 * 60 * 24 * 7),

  EXPOSE_DEV_TOKENS: bool(false),
  PASSWORD_HASH_WORKERS: z.coerce.number().int().min(1).max(8).default(2),
  PASSWORD_HASH_MAX_QUEUE: z.coerce.number().int().min(1).max(512).default(64),
  PASSWORD_HASH_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(20000),
  BOOTSTRAP_SUPERADMIN_EMAIL: z.string().email().optional(),
  BOOTSTRAP_SUPERADMIN_PASSWORD: z.string().min(8).optional(),

  AWS_REGION: z.string().default('ap-south-1'),
  S3_BUCKET: z.string().min(1),
  S3_ENDPOINT: z.string().optional(),
  S3_FORCE_PATH_STYLE: bool(false),
  S3_MAX_UPLOAD_MB: z.coerce.number().default(10),
  S3_DELETE_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(10),

  // Email Configuration (System Default)
  EMAIL_PROVIDER: z.enum(['ses', 'smtp']).default('ses'),
  SES_FROM_EMAIL: z.string().optional(),
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().default(587),
  SMTP_SECURE: bool(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM_EMAIL: z.string().optional(),
  SMTP_FROM_NAME: z.string().optional(),
  EMAIL_BOUNCE_WEBHOOK_SECRET: z.string().optional(),
  SES_NOTIFICATION_TOPIC_ARN: z.string().optional(),

  // Encryption key for tenant credential storage
  ENCRYPTION_KEY: z
    .string()
    .transform((val) => (val?.trim() ? val : undefined))
    .pipe(z.string().min(16).optional()),
  ENCRYPTION_KEYS: z.string().optional(),
  ENCRYPTION_ACTIVE_KEY: z.string().default('default'),
  SECRET_STORE_PROVIDER: z.enum(['encrypted-db', 'aws']).default('encrypted-db'),

  RATE_LIMIT_WINDOW_MS: z.coerce.number().default(60_000),
  RATE_LIMIT_MAX: z.coerce.number().default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().default(10),

  WORKER_CONCURRENCY: z.coerce.number().default(10),
  EMAIL_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).optional(),
  CLAMD_HOST: z.string().min(1).optional(),
  CLAMD_PORT: z.coerce.number().int().min(1).max(65535).default(3310),
  ALLOW_UNSCANNED_FILES: bool(false),
  FILE_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).optional(),
  MAINTENANCE_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(10).optional(),
  MAINTENANCE_BATCH_SIZE: z.coerce.number().int().min(1).max(10000).default(500),
  TASK_REMINDER_LEASE_MS: z.coerce.number().int().min(1000).max(3600000).default(60000),
  TASK_REMINDER_RETRY_DELAY_MS: z.coerce.number().int().min(0).max(3600000).default(0),
  CACHE_LOCK_TTL_SECONDS: z.coerce.number().int().min(1).max(60).default(10),
  HTTP_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(30000),
  SOCKET_CONNECTIONS_PER_MINUTE: z.coerce.number().int().min(1).max(1000).default(30),
  SOCKET_EVENTS_PER_SECOND: z.coerce.number().int().min(1).max(1000).default(30),

  ENABLE_BULL_BOARD: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  BULL_BOARD_USER: z.string().default('admin'),
  BULL_BOARD_PASSWORD: z.string().optional(),

  // Razorpay Payment Gateway
  RAZORPAY_MODE: z.enum(['test', 'live']).default('test'),
  RAZORPAY_AUTO_CAPTURE: z
    .enum(['true', 'false'])
    .default('true')
    .transform((v) => v === 'true'),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RAZORPAY_CURRENCY: z.string().default('INR'),

  // Observability & Sentry
  SENTRY_DSN: z.string().optional(),
  SENTRY_SAMPLE_RATE: z.coerce.number().min(0).max(1).default(1.0),

  // Web Push (VAPID)
  VAPID_PUBLIC_KEY: z
    .string()
    .transform((v) => (v?.trim() ? v : undefined))
    .optional(),
  VAPID_PRIVATE_KEY: z
    .string()
    .transform((v) => (v?.trim() ? v : undefined))
    .optional(),
  VAPID_SUBJECT: z
    .string()
    .transform((v) => (v?.trim() ? v : undefined))
    .optional(),

  // Row-Level Security (RLS) Pilot Enforcement
  RLS_ENFORCEMENT_PILOT: z.preprocess(
    (val) => val === 'true' || val === true,
    z.boolean().default(false),
  ),

  // Meta WhatsApp Business Cloud API Configuration
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_CONFIG_ID: z.string().optional(),
  META_GRAPH_API_VERSION: z.string().default('v26.0'),
  META_WEBHOOK_VERIFY_TOKEN: z.string().default('whatsapp-verify-token'),
  WHATSAPP_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  WHATSAPP_WEBHOOK_URL: z.string().optional(),
  WHATSAPP_DEFAULT_TIMEZONE: z.string().default('UTC'),
  WHATSAPP_SEND_RATE_LIMIT_PER_SEC: z.coerce.number().int().min(1).max(500).default(80),
  ENABLE_WHATSAPP_AUTH_OTP: z.preprocess(
    (val) => val === 'true' || val === true,
    z.boolean().default(false),
  ),
  WHATSAPP_OTP_SECRET: z.string().optional(),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

if (parsed.data.NODE_ENV === 'production') {
  if (!process.env.APP_BASE_DOMAIN) {
    console.error('Invalid environment variables: APP_BASE_DOMAIN is required in production.');
    process.exit(1);
  }

  const hasEncryptionKey = parsed.data.ENCRYPTION_KEY || parsed.data.ENCRYPTION_KEYS;
  if (!hasEncryptionKey) {
    console.error(
      'Invalid environment variables: ENCRYPTION_KEY (>=32 chars) or ENCRYPTION_KEYS is required in production.',
    );
    process.exit(1);
  }

  if (parsed.data.ENCRYPTION_KEY && parsed.data.ENCRYPTION_KEY.length < 32) {
    console.error(
      'Invalid environment variables: ENCRYPTION_KEY must be at least 32 characters long in production.',
    );
    process.exit(1);
  }

  if (
    parsed.data.ENCRYPTION_KEY &&
    (parsed.data.ENCRYPTION_KEY === parsed.data.JWT_ACCESS_SECRET ||
      parsed.data.ENCRYPTION_KEY === parsed.data.JWT_REFRESH_SECRET)
  ) {
    console.error(
      'Invalid environment variables: ENCRYPTION_KEY must be distinct from JWT secrets.',
    );
    process.exit(1);
  }

  if (
    !process.env.BFF_SHARED_SECRET ||
    parsed.data.BFF_SHARED_SECRET === 'bff-dev-shared-secret-key-min-16-chars'
  ) {
    console.error(
      'Invalid environment variables: Dedicated non-default BFF_SHARED_SECRET is required in production.',
    );
    process.exit(1);
  }

  if (
    !process.env.INTERNAL_API_SECRET ||
    parsed.data.INTERNAL_API_SECRET === 'internal-dev-secret-key-min-16-chars' ||
    parsed.data.INTERNAL_API_SECRET.length < 32
  ) {
    console.error(
      'Invalid environment variables: Dedicated non-default INTERNAL_API_SECRET (min 32 chars) is required in production.',
    );
    process.exit(1);
  }

  const distinctSecrets = new Map<string, string>([
    ['JWT_ACCESS_SECRET', parsed.data.JWT_ACCESS_SECRET],
    ['JWT_REFRESH_SECRET', parsed.data.JWT_REFRESH_SECRET],
    ['JWT_PLATFORM_SECRET', parsed.data.JWT_PLATFORM_SECRET],
    ['JWT_SUPPORT_SECRET', parsed.data.JWT_SUPPORT_SECRET],
    ['BFF_SHARED_SECRET', parsed.data.BFF_SHARED_SECRET],
    ['INTERNAL_API_SECRET', parsed.data.INTERNAL_API_SECRET],
  ]);
  if (parsed.data.ENCRYPTION_KEY) {
    distinctSecrets.set('ENCRYPTION_KEY', parsed.data.ENCRYPTION_KEY);
  }
  const seenValues = new Map<string, string>();
  for (const [name, value] of distinctSecrets) {
    const existingName = seenValues.get(value);
    if (existingName) {
      console.error(
        `Invalid environment variables: ${name} must be distinct from ${existingName} in production.`,
      );
      process.exit(1);
    }
    seenValues.set(value, name);
  }

  if (parsed.data.RAZORPAY_KEY_ID && !parsed.data.RAZORPAY_WEBHOOK_SECRET) {
    console.error(
      'Invalid environment variables: RAZORPAY_WEBHOOK_SECRET is required when Razorpay billing is enabled in production.',
    );
    process.exit(1);
  }

  if (parsed.data.RAZORPAY_MODE === 'live') {
    const keyId = parsed.data.RAZORPAY_KEY_ID?.trim() ?? '';
    const keySecret = parsed.data.RAZORPAY_KEY_SECRET?.trim() ?? '';
    const webhookSecret = parsed.data.RAZORPAY_WEBHOOK_SECRET?.trim() ?? '';
    const isPlaceholder = (val: string) =>
      !val || val.includes('changeme') || val.includes('placeholder') || val.includes('xxxx');
    if (
      !keyId.startsWith('rzp_live_') ||
      isPlaceholder(keySecret) ||
      isPlaceholder(webhookSecret)
    ) {
      console.error(
        'Invalid environment variables: RAZORPAY_MODE=live in production requires rzp_live_ RAZORPAY_KEY_ID and non-placeholder RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET.',
      );
      process.exit(1);
    }
  }

  if (parsed.data.SENTRY_DSN && parsed.data.SENTRY_SAMPLE_RATE >= 1) {
    console.error(
      'Invalid environment variables: SENTRY_SAMPLE_RATE must be below 1.0 in production.',
    );
    process.exit(1);
  }

  if (parsed.data.ALLOW_UNSCANNED_FILES) {
    console.error(
      'Invalid environment variables: ALLOW_UNSCANNED_FILES is strictly forbidden in production.',
    );
    process.exit(1);
  }
  if (!parsed.data.EMAIL_BOUNCE_WEBHOOK_SECRET && !parsed.data.SES_NOTIFICATION_TOPIC_ARN) {
    console.error(
      'Invalid environment variables: EMAIL_BOUNCE_WEBHOOK_SECRET or SES_NOTIFICATION_TOPIC_ARN is required in production.',
    );
    process.exit(1);
  }
}

export const env = {
  ...parsed.data,
  CACHE_REDIS_URL: parsed.data.CACHE_REDIS_URL ?? parsed.data.REDIS_URL,
  QUEUE_REDIS_URL: parsed.data.QUEUE_REDIS_URL ?? parsed.data.REDIS_URL,
  SOCKET_REDIS_URL: parsed.data.SOCKET_REDIS_URL ?? parsed.data.REDIS_URL,
  EMAIL_WORKER_CONCURRENCY: parsed.data.EMAIL_WORKER_CONCURRENCY ?? parsed.data.WORKER_CONCURRENCY,
  FILE_WORKER_CONCURRENCY: parsed.data.FILE_WORKER_CONCURRENCY ?? 5,
  MAINTENANCE_WORKER_CONCURRENCY: parsed.data.MAINTENANCE_WORKER_CONCURRENCY ?? 1,
};

export type Env = typeof env;
export const isProd = env.NODE_ENV === 'production';
