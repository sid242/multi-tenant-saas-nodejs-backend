import { createHash } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import rateLimit, { ipKeyGenerator, type AugmentedRequest } from 'express-rate-limit';
import { RedisStore, type RedisReply } from 'rate-limit-redis';

import { env } from '@/config/env';
import { logger } from '@/config/logger';
import { redis } from '@/config/redis';
import { REDIS_PREFIXES } from '@/constants/index';
import { getClientIp } from '@/lib/client-ip';
import { logSecurityEvent } from '@/modules/audit/audit.service';
import { resolveTwoFactorChallengeIdentity } from '@/modules/identity/verification/verification.repository';

export interface RateLimiterOptions {
  name: string;
  windowMs?: number;
  limit: number;
  byUser?: boolean;
  byStaff?: boolean;
  byTenant?: boolean;
  compositeAuth?: boolean;
  failClosed?: boolean;
  identityKey?: (req: Request) => Promise<string | undefined>;
}

/**
 * Redis-backed so limits are shared across ALL API replicas.
 * passOnStoreError:
 *   - failClosed: true (auth, SSO, handoff) -> passOnStoreError is false (fails closed if Redis is down).
 *   - failClosed: false (general APIs) -> passOnStoreError is true (fails open rather than taking read API down).
 */
const getClientIpKey = (req: Request): string => ipKeyGenerator(getClientIp(req) ?? '0.0.0.0');

const sendRedisCommand = (...args: string[]): Promise<RedisReply> =>
  redis.call(...(args as [string, ...string[]])) as Promise<RedisReply>;

export const make = ({
  name,
  windowMs = env.RATE_LIMIT_WINDOW_MS,
  limit,
  byUser = false,
  byStaff = false,
  byTenant = false,
  compositeAuth = false,
  failClosed = false,
  identityKey,
}: RateLimiterOptions): RequestHandler =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    passOnStoreError: !failClosed,
    keyGenerator: async (req: Request) => {
      if (identityKey) {
        const identity = await identityKey(req);
        if (identity)
          return `${getClientIpKey(req)}:${createHash('sha256').update(identity).digest('hex')}`;
      }
      if (byStaff && req.staff?.id) return `staff:${req.staff.id}`;
      // 1. Composite Auth: IP + normalized email to prevent office NAT lockout and targeted account attacks
      if (compositeAuth) {
        const emailCandidate = [req.body?.email, req.query?.email, req.body?.identifier].find(
          (v): v is string => typeof v === 'string',
        );
        const email = (emailCandidate ?? '').trim().toLowerCase();
        const ip = getClientIpKey(req);
        return email ? `${ip}:${createHash('sha256').update(email).digest('hex')}` : ip;
      }

      // 2. Tenant-scoped: isolates rate limits between workspace tenants
      if (byTenant && req.tenant?.id) {
        if (req.user?.id) {
          return `t:${req.tenant.id}:u:${req.user.id}`;
        }
        return `t:${req.tenant.id}:${getClientIpKey(req)}`;
      }

      // 3. User-scoped: throttles by authenticated user (preserves impersonation attribution)
      if (byUser) {
        if (req.impersonator?.userId) {
          return `imp:${req.impersonator.userId}`;
        }
        if (req.user?.id) {
          return `u:${req.user.id}`;
        }
      }

      // Default: IP-based
      return getClientIpKey(req);
    },
    store: new RedisStore({
      sendCommand: sendRedisCommand,
      prefix: `rl:${name}:`,
    }),
    handler: (req: Request, res: Response) => {
      const resetTime = (req as AugmentedRequest).rateLimit?.resetTime?.getTime();
      const retryAfter = Math.max(
        1,
        Math.ceil(((resetTime ?? Date.now() + windowMs) - Date.now()) / 1000),
      );
      res.setHeader('Retry-After', retryAfter);

      logger.warn(
        {
          limiter: name,
          ip: getClientIp(req),
          path: req.originalUrl || req.path,
          method: req.method,
          tenantId: req.tenant?.id,
          userId: req.user?.id,
        },
        'Rate limit exceeded',
      );

      void logSecurityEvent({
        tenantId: req.tenant?.id ?? null,
        userId: req.user?.id ?? null,
        action: 'SECURITY.RATE_LIMIT_EXCEEDED',
        entityType: 'RateLimiter',
        metadata: {
          limiter: name,
          ip: getClientIp(req),
          path: req.originalUrl || req.path,
          method: req.method,
        },
      }).catch(() => {});

      res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests, please slow down and try again later.',
        },
        requestId: req.id,
      });
    },
  });

export const globalLimiter = make({ name: 'global', limit: env.RATE_LIMIT_MAX });

export const emailBounceWebhookLimiter = make({
  name: 'email-bounce-webhook',
  limit: 300,
  windowMs: 60_000,
  failClosed: true,
});

// Generous limiter for inbound Meta WhatsApp Webhook events to prevent 429 drops on event bursts
export const whatsAppWebhookLimiter = make({
  name: 'whatsapp-webhook',
  limit: 10_000,
  windowMs: 60_000,
});

// Brute-force & credential-stuffing protection for credential endpoints using composite IP + Email
export const authLimiter = make({
  name: 'auth',
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: 15 * 60_000,
  compositeAuth: true,
  failClosed: true,
});

// IP-only login limiter to mitigate password spraying across many distinct email addresses
export const loginIpLimiter = make({
  name: 'auth-login-ip',
  limit: Math.max(env.AUTH_RATE_LIMIT_MAX * 5, 50),
  windowMs: 15 * 60_000,
  failClosed: true,
});

export const customerMfaLimiter = make({
  name: 'customer-mfa',
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: 15 * 60_000,
  failClosed: true,
  identityKey: (req) => resolveTwoFactorChallengeIdentity(req.body?.challengeToken),
});

export const authSecurityLimiter = make({
  name: 'auth-security',
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: 15 * 60_000,
  byUser: true,
  failClosed: true,
});

// Higher-budget limiter for session lifecycle endpoints (refresh, logout, active sessions)
export const sessionLimiter = make({
  name: 'auth-session',
  limit: 60,
  windowMs: 15 * 60_000,
  byUser: true,
  failClosed: true,
});

// Realtime reconnects must not consume the credential/handoff budget. Ticket
// issuance still verifies the live API session before issuing a credential.
export const socketTicketLimiter = make({
  name: 'socket-ticket',
  limit: 120,
  windowMs: 60_000,
  byStaff: true,
  failClosed: true,
});

export const platformAuthLimiter = make({
  name: 'platform-auth',
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: 15 * 60_000,
  compositeAuth: true,
  failClosed: true,
});
export const platformSecurityLimiter = make({
  name: 'platform-security',
  limit: 10,
  windowMs: 60_000,
  byStaff: true,
  failClosed: true,
});

// Only a server-issued, live challenge may select an account bucket. Invalid tokens remain IP-limited.
export const platformMfaLimiter = make({
  name: 'platform-mfa',
  limit: env.AUTH_RATE_LIMIT_MAX,
  windowMs: 15 * 60_000,
  failClosed: true,
  identityKey: async (req) => {
    const token: unknown = req.body?.challengeToken;
    if (typeof token !== 'string' || token.length > 256) return undefined;
    const key = `${REDIS_PREFIXES.PLATFORM_TWO_FACTOR_CHALLENGE}${createHash('sha256').update(token).digest('hex')}`;
    const raw = await redis.get(key);
    if (!raw) return undefined;
    const challenge: unknown = JSON.parse(raw);
    if (
      !challenge ||
      typeof challenge !== 'object' ||
      !('staffId' in challenge) ||
      typeof challenge.staffId !== 'string'
    )
      return undefined;
    return `staff:${challenge.staffId}`;
  },
});

// Per-user limit for expensive endpoints (must run after requireAuth).
export const uploadLimiter = make({ name: 'upload', limit: 30, byUser: true });

// Public file share links (anti-enumeration + password brute-force defense)
export const shareAccessLimiter = make({
  name: 'share-access',
  limit: 20,
  windowMs: 60_000,
  failClosed: true,
});

// Tenant-level rate limiter for heavy workspace operations
export const tenantLimiter = make({ name: 'tenant', limit: 120, byTenant: true });

// Geo lookups and hierarchy resolution
export const geoLimiter = make({ name: 'geo', limit: 180, byUser: true });

// Address mutations
export const addressLimiter = make({ name: 'addresses', limit: 60, byUser: true });

// SSO discovery, initiate, lookup, and ACS callbacks
export const ssoLimiter = make({
  name: 'sso',
  limit: 20,
  windowMs: 60_000,
  compositeAuth: true,
  failClosed: true,
});

// Single-use authentication handoff token redemption
export const handoffRedeemLimiter = make({
  name: 'handoff',
  limit: 10,
  windowMs: 60_000,
  failClosed: true,
});

// Public tenant resolution (slug / custom domain checks)
export const resolveLimiter = make({
  name: 'resolve',
  limit: 60,
  windowMs: 60_000,
});

// Notifications queries and mutations
export const notificationLimiter = make({
  name: 'notification',
  limit: 120,
  byUser: true,
});

// Fast debounced search queries
export const searchLimiter = make({
  name: 'search',
  limit: 180,
  byUser: true,
});

// Chat message burst limiter (20 messages / 10 seconds per user)
export const chatMessageLimiter = make({
  name: 'chat-message',
  limit: 20,
  windowMs: 10_000,
  byUser: true,
});

// Chat channel creation limiter (5 channels / hour per user)
export const chatChannelCreateLimiter = make({
  name: 'chat-channel-create',
  limit: 5,
  windowMs: 60 * 60_000,
  byUser: true,
});

// Caddy / internal reverse-proxy TLS verification ask queries
export const internalLimiter = make({
  name: 'internal',
  limit: 60,
  windowMs: 60_000,
});

// Public membership tiers & pricing catalog queries
export const billingPublicLimiter = make({
  name: 'billing-public',
  limit: 30,
  windowMs: 60_000,
});

// Workspace creation limiter (10 workspaces / hour per user)
export const tenantCreateLimiter = make({
  name: 'tenant-create',
  limit: 10,
  windowMs: 60 * 60_000,
  byUser: true,
});

// Ingress webhook rate limiter for billing providers (Razorpay)
export const billingWebhookLimiter = make({
  name: 'billing-webhook',
  limit: 120,
  windowMs: 60_000,
});

// SCIM 2.0 directory sync rate limiter (RFC 7644 compliant 429 response)
export const scimLimiter = rateLimit({
  windowMs: 60_000,
  limit: 100,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  passOnStoreError: true,
  store: new RedisStore({
    sendCommand: sendRedisCommand,
    prefix: 'rl:scim:',
  }),
  keyGenerator: (req: Request) => {
    return req.tenantId ? `t:${req.tenantId}` : `ip:${getClientIpKey(req)}`;
  },
  handler: (_req: Request, res: Response) => {
    res.setHeader('Content-Type', 'application/scim+json; charset=utf-8');
    res.status(429).json({
      schemas: ['urn:ietf:params:scim:api:messages:2.0:Error'],
      status: '429',
      detail:
        'Too many requests. SCIM rate limit exceeded (100 req/min). Please retry after cooldown.',
    });
  },
});

export const couponPreviewLimiter = make({
  name: 'coupon-user',
  limit: 10,
  windowMs: 60000,
  byUser: true,
  failClosed: true,
});
export const couponTenantLimiter = make({
  name: 'coupon-tenant',
  limit: 10,
  windowMs: 60000,
  byTenant: true,
  failClosed: true,
});
export const couponIpLimiter = make({
  name: 'coupon-ip',
  limit: 30,
  windowMs: 60000,
  failClosed: true,
});
