import crypto from 'node:crypto';

import { env } from '@/config/env';
import { redis } from '@/config/redis';
import type { NewFeatureFlag, NewFeatureFlagRule } from '@/db/schema';
import { cache } from '@/lib/cache';
import { AppError } from '@/lib/errors';
import { logSecurityEvent } from '@/modules/audit/audit.service';

import type {
  CreateFeatureFlagDto,
  CreateFeatureFlagRuleDto,
  EvaluationContextDto,
  UpdateFeatureFlagDto,
  UpdateFeatureFlagRuleDto,
} from './feature-flags.dto';
import * as repo from './feature-flags.repository';

const CACHE_TTL_SECONDS = 30;
const CACHE_PREFIX = 'ff:eval:';

function getStickyPercentage(key: string, seed: string): number {
  const hash = crypto.createHash('md5').update(`${key}:${seed}`).digest();
  return hash.readUInt32BE(0) % 100;
}

export interface EvaluateOptions {
  publicOnly?: boolean;
}

/**
 * Evaluates the target value.
 * @param flagKey - Input parameter.
 * @param context - Input parameter.
 * @param options - Input parameter.
 */
export async function evaluate(
  flagKey: string,
  context: EvaluationContextDto = {},
  options: EvaluateOptions = {},
): Promise<unknown> {
  const scopeTag = options.publicOnly ? 'public' : 'auth';
  const cacheKey = `${CACHE_PREFIX}${scopeTag}:${flagKey}:${context.tenantId ?? '_'}:${context.userId ?? '_'}:${context.plan ?? '_'}`;

  try {
    const cached = await redis.get(cacheKey);
    if (cached !== null) {
      return JSON.parse(cached);
    }
  } catch {
    // Redis fail-open to primary DB evaluation
  }

  const flag = await repo.findFeatureFlagByKey(flagKey);
  if (!flag) {
    return false;
  }

  // Unauthenticated callers may only evaluate flags explicitly tagged 'public'
  if (options.publicOnly && !flag.tags?.includes('public')) {
    return false;
  }

  // Emergency Kill Switch
  if (flag.killSwitch) {
    return flag.defaultValue;
  }

  // For anonymous public evaluation, return defaultValue without exposing targeting/rollout rules
  if (options.publicOnly) {
    return flag.defaultValue;
  }

  // Load priority-ordered rules
  const rules = await repo.listRulesByFlagKey(flagKey);

  let resolvedValue = flag.defaultValue;

  for (const rule of rules) {
    const target = rule.target;
    const criteria = rule.matchCriteria;
    let matched = false;

    switch (target) {
      case 'TENANT':
        if (context.tenantId && Array.isArray(criteria) && criteria.includes(context.tenantId)) {
          resolvedValue = rule.value;
          matched = true;
        }
        break;
      case 'PLAN':
        if (
          context.plan &&
          Array.isArray(criteria) &&
          (criteria.includes(context.plan.toLowerCase()) ||
            criteria.includes(context.plan.toUpperCase()))
        ) {
          resolvedValue = rule.value;
          matched = true;
        }
        break;
      case 'USER':
        if (context.userId && Array.isArray(criteria) && criteria.includes(context.userId)) {
          resolvedValue = rule.value;
          matched = true;
        }
        break;
      case 'ENV':
        if (Array.isArray(criteria) && criteria.includes(env.NODE_ENV)) {
          resolvedValue = rule.value;
          matched = true;
        }
        break;
      case 'PERCENT': {
        const percentage =
          typeof criteria === 'number'
            ? criteria
            : typeof criteria === 'object' && criteria !== null && 'percentage' in criteria
              ? Number((criteria as { percentage?: unknown }).percentage ?? 0)
              : 0;
        const seed = context.tenantId || context.userId || '';
        if (seed && getStickyPercentage(flagKey, seed) < percentage) {
          resolvedValue = rule.value;
          matched = true;
        }
        break;
      }
    }

    if (matched) break;
  }

  try {
    await redis.set(cacheKey, JSON.stringify(resolvedValue), 'EX', CACHE_TTL_SECONDS);
  } catch {
    // Non-blocking cache error
  }

  // Touch last evaluated asynchronously without awaiting
  repo.touchFeatureFlag(flag.id).catch(() => {});

  return resolvedValue;
}

/**
 * Evaluates all.
 * @param context - Input parameter.
 * @param options - Input parameter.
 */
export async function evaluateAll(
  context: EvaluationContextDto = {},
  options: EvaluateOptions = {},
): Promise<Record<string, unknown>> {
  const flags = await repo.listFeatureFlags();
  const eligibleFlags = options.publicOnly
    ? flags.filter((flag) => flag.tags?.includes('public'))
    : flags;
  const results: Record<string, unknown> = {};

  await Promise.all(
    eligibleFlags.map(async (flag) => {
      results[flag.key] = await evaluate(flag.key, context, options);
    }),
  );

  return results;
}

// ─── Platform CRUD Services ──────────────────────────────────────────────────

/** Lists flags. */
export async function listFlags() {
  return repo.listFeatureFlags();
}

/**
 * Retrieves flag details.
 * @param id - Input parameter.
 */
export async function getFlagDetails(id: string) {
  const flag = await repo.findFeatureFlagById(id);
  if (!flag) throw AppError.notFound('Feature flag not found');
  const rules = await repo.listRulesByFlagId(id);
  return { ...flag, rules };
}

/**
 * Creates flag.
 * @param dto - Input parameter.
 * @param staffId - Input parameter.
 */
export async function createFlag(dto: CreateFeatureFlagDto, staffId?: string) {
  const existing = await repo.findFeatureFlagByKey(dto.key);
  if (existing) {
    throw AppError.conflict(`Feature flag key '${dto.key}' already exists`);
  }

  const flag = await repo.createFeatureFlag({
    key: dto.key,
    name: dto.name,
    description: dto.description ?? null,
    type: dto.type,
    defaultValue: dto.defaultValue,
    ownerStaffId: staffId ?? null,
    tags: dto.tags ?? null,
    killSwitch: false,
  });

  await invalidateFlagCache(dto.key);
  return flag;
}

/**
 * Updates flag.
 * @param id - Input parameter.
 * @param dto - Input parameter.
 * @param staffId - Input parameter.
 */
export async function updateFlag(id: string, dto: UpdateFeatureFlagDto, staffId?: string) {
  const existing = await repo.findFeatureFlagById(id);
  if (!existing) throw AppError.notFound('Feature flag not found');

  const updated = await repo.updateFeatureFlag(id, {
    name: dto.name,
    description: dto.description,
    defaultValue: dto.defaultValue,
    killSwitch: dto.killSwitch,
    tags: dto.tags,
  });

  await invalidateFlagCache(existing.key);
  return updated;
}

/**
 * Deletes flag.
 * @param id - Input parameter.
 * @param staffId - Input parameter.
 */
export async function deleteFlag(id: string, staffId?: string) {
  const existing = await repo.findFeatureFlagById(id);
  if (!existing) throw AppError.notFound('Feature flag not found');

  await repo.deleteFeatureFlag(id);
  await invalidateFlagCache(existing.key);
  return { success: true };
}

/**
 * Creates rule.
 * @param flagId - Input parameter.
 * @param dto - Input parameter.
 */
export async function createRule(flagId: string, dto: CreateFeatureFlagRuleDto) {
  const flag = await repo.findFeatureFlagById(flagId);
  if (!flag) throw AppError.notFound('Feature flag not found');

  const rule = await repo.createRule({
    flagId,
    flagKey: flag.key,
    priority: dto.priority,
    target: dto.target,
    matchCriteria: dto.matchCriteria ?? null,
    value: dto.value,
  });

  await invalidateFlagCache(flag.key);
  return rule;
}

/**
 * Updates rule.
 * @param ruleId - Input parameter.
 * @param dto - Input parameter.
 */
export async function updateRule(ruleId: string, dto: UpdateFeatureFlagRuleDto) {
  const updated = await repo.updateRule(ruleId, {
    priority: dto.priority,
    target: dto.target,
    matchCriteria: dto.matchCriteria,
    value: dto.value,
  });
  if (!updated) throw AppError.notFound('Rule not found');

  await invalidateFlagCache(updated.flagKey);
  return updated;
}

/**
 * Deletes rule.
 * @param ruleId - Input parameter.
 */
export async function deleteRule(ruleId: string) {
  const deleted = await repo.deleteRule(ruleId);
  if (!deleted) throw AppError.notFound('Rule not found');
  await cache.delByPrefix(CACHE_PREFIX);
  return { success: true };
}

async function invalidateFlagCache(flagKey?: string) {
  try {
    if (flagKey) {
      const keys = await redis.keys(`${CACHE_PREFIX}${flagKey}:*`);
      if (keys.length > 0) {
        await redis.del(...keys);
      }
    } else {
      await cache.delByPrefix(CACHE_PREFIX);
    }
  } catch {
    // Non-blocking cache flush error
  }
}
