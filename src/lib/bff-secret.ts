import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';

import { env } from '@/config/env';

/**
 * Checks whether valid bff secret.
 * @param req - Input parameter.
 */
export function hasValidBffSecret(req: Request): boolean {
  const input = req.headers?.['x-bff-secret'];
  if (typeof input !== 'string' || !input) return false;
  const digest = createHash('sha256').update(input).digest();
  return [env.BFF_SHARED_SECRET, env.BFF_SHARED_SECRET_PREVIOUS].some(
    (secret) =>
      Boolean(secret) &&
      timingSafeEqual(
        digest,
        createHash('sha256')
          .update(secret ?? '')
          .digest(),
      ),
  );
}
