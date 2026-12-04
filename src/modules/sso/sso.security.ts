import { z } from 'zod';

import { AppError } from '@/lib/errors';
import { assertSafeWebhookUrl } from '@/lib/ssrf';

const oidcIdentitySchema = z.object({
  iss: z.string().min(1),
  sub: z.string().min(1).max(1024),
  email: z
    .string()
    .email()
    .transform((value) => value.trim().toLowerCase()),
  email_verified: z.unknown().optional(),
  name: z.string().optional(),
  preferred_username: z.string().optional(),
});
/**
 * Extracts oidc identity.
 * @param claims - Input parameter.
 * @param trustUnverifiedEmail - Input parameter.
 */
export function extractOidcIdentity(claims: unknown, trustUnverifiedEmail = false) {
  const parsed = oidcIdentitySchema.safeParse(claims);
  if (!parsed.success)
    throw AppError.unauthorized('OIDC identity requires a valid issuer, subject and email');
  if (parsed.data.email_verified !== true && !trustUnverifiedEmail)
    throw AppError.unauthorized('Email is not verified by OIDC provider');
  return parsed.data;
}

/**
 * Validates returnTo path to prevent open redirects.
 * Only allows relative paths starting with a single '/' (e.g., '/w/acme/dashboard').
 * Rejects protocol-relative ('//evil.com') and absolute URLs ('https://evil.com').
 */
export function validateReturnTo(returnTo?: string | null): string {
  if (!returnTo || typeof returnTo !== 'string') {
    return '/';
  }

  const trimmed = returnTo.trim();

  // Must begin with single '/' and NOT with '//' or '/\'
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return '/';
  }

  // Prevent backslash trickery or CR/LF header injection
  if (/[\r\n\t\0\\]/.test(trimmed)) {
    return '/';
  }

  // Attempt URL parse relative to a dummy base to verify no scheme override
  try {
    const parsed = new URL(trimmed, 'https://dummy.local');
    if (parsed.origin !== 'https://dummy.local') {
      return '/';
    }
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return '/';
  }
}

// Retain the public helper boundary for existing consumers while sharing one guard.
export { safeFetch } from '@/lib/ssrf';
/**
 * Asserts safe url.
 * @param url - Input parameter.
 * @param options - Input parameter.
 */
export async function assertSafeUrl(
  url: string,
  options?: { allowHttpInDev?: boolean },
): Promise<URL> {
  return assertSafeWebhookUrl(url, { allowLocalhostInDev: options?.allowHttpInDev });
}

/**
 * Handles oidc discovery url.
 * @param input - Input parameter.
 */
export function oidcDiscoveryUrl(input: string): string {
  const base = input.replace(/\/$/, '');
  return base.endsWith('/.well-known/openid-configuration')
    ? base
    : `${base}/.well-known/openid-configuration`;
}
/**
 * Handles oidc issuer.
 * @param input - Input parameter.
 */
export function oidcIssuer(input: string): string {
  return input.replace(/\/?\.well-known\/openid-configuration\/?$/, '').replace(/\/$/, '');
}

const oidcDiscoverySchema = z.object({
  issuer: z.string().url(),
  authorization_endpoint: z.string().url(),
  token_endpoint: z.string().url(),
  jwks_uri: z.string().url(),
});
/**
 * Parses oidc discovery.
 * @param input - Input parameter.
 * @param expectedIssuer - Input parameter.
 */
export function parseOidcDiscovery(input: unknown, expectedIssuer: string) {
  const result = oidcDiscoverySchema.safeParse(input);
  if (!result.success || result.data.issuer !== expectedIssuer)
    throw AppError.unauthorized('OIDC discovery issuer or endpoints are invalid');
  return result.data;
}
