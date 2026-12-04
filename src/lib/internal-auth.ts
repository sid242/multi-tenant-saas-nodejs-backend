import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

import { env } from '@/config/env';

function digest(value: string): Buffer {
  return createHash('sha256').update(value).digest();
}

/**
 * Handles safe secret equal.
 * @param candidate - Input parameter.
 * @param expected - Input parameter.
 */
export function safeSecretEqual(candidate: string, expected?: string): boolean {
  if (!expected) return false;
  return timingSafeEqual(digest(candidate), digest(expected));
}

/**
 * Extracts a presented internal or bearer token from standard headers.
 */
export function extractInternalToken(req: Request): string {
  const headerToken = req.headers['x-internal-secret'];
  if (typeof headerToken === 'string' && headerToken.length > 0) {
    return headerToken.trim();
  }
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice('Bearer '.length).trim();
  }
  return '';
}

/**
 * Validates internal API secrets, accepting an optional previous secret during rotation windows.
 */
export function isValidInternalSecret(candidate: string): boolean {
  if (!candidate) return false;
  if (safeSecretEqual(candidate, env.INTERNAL_API_SECRET)) {
    return true;
  }
  if (
    env.INTERNAL_API_SECRET_PREVIOUS &&
    safeSecretEqual(candidate, env.INTERNAL_API_SECRET_PREVIOUS)
  ) {
    return true;
  }
  return false;
}
