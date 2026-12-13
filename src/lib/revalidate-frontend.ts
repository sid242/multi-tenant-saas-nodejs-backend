import { env } from '@/config/env';
import { logger } from '@/config/logger';

/**
 * Triggers Next.js cache tag revalidation when public content changes.
 * Bounded and best-effort: editorial mutations await invalidation after commit while preserving saved data if the frontend is unavailable.
 */
export async function revalidateFrontendTags(tags: string[]): Promise<void> {
  const frontendUrl = env.FRONTEND_URL?.trim();
  if (!frontendUrl || tags.length === 0) return;

  const target = `${frontendUrl.replace(/\/+$/, '')}/api/revalidate`;
  try {
    const response = await fetch(target, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-bff-secret': env.BFF_SHARED_SECRET,
      },
      body: JSON.stringify({ tags }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) {
      logger.warn({ status: response.status, tags }, 'Frontend revalidation returned non-OK');
    }
  } catch (error) {
    logger.warn({ err: error, tags }, 'Frontend revalidation request failed');
  }
}
