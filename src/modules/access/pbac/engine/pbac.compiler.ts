import {
  and,
  eq,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  ne,
  not,
  notInArray,
  or,
  SQL,
  sql,
} from 'drizzle-orm';
import { PgColumn } from 'drizzle-orm/pg-core';

import { logger } from '@/config/logger';
import { Policy } from '@/db/schema/access/policies';
import { policyEnvironment } from '@/modules/access/pbac/context/policy-environment';
import { resolvePath } from '@/modules/access/pbac/engine/pbac.evaluator';
import {
  ActorContext,
  AttributeCondition,
  CompiledScope,
  ConditionRule,
  PolicyConditionTree,
} from '@/modules/access/pbac/engine/pbac.types';
import { arePolicyConditionsValid } from '@/modules/access/pbac/registry/pbac.registry';

export type PolicyColumns = Record<string, PgColumn | SQL>;

/**
 * Maps a resource attribute string (e.g. 'resource.assignedMemberId')
 * to a table column mapping record.
 */
function getColumnForAttribute(
  attributePath: string,
  columns: Record<string, PgColumn | SQL>,
): PgColumn | SQL | undefined {
  if (!attributePath) return undefined;
  // Strip 'resource.' prefix if present
  const field = attributePath.startsWith('resource.')
    ? attributePath.replace('resource.', '')
    : attributePath;

  return Object.hasOwn(columns, field) ? columns?.[field] : undefined;
}

function escapeLikePattern(str: string): string {
  return str.replace(/[%_\\]/g, '\\$&');
}

/**
 * Compiles a single AttributeCondition into a Drizzle SQL condition.
 * Fails closed (1 = 0) if the attribute cannot be mapped to a column
 * or if the operator is unrecognized/unsupported.
 */
function compileAttributeCondition(
  cond: AttributeCondition,
  columns: Record<string, PgColumn | SQL>,
  actorContext: ActorContext,
): SQL {
  const sourceColumn = getColumnForAttribute(cond?.attribute, columns);
  if (!sourceColumn) {
    logger.warn(
      { attribute: cond?.attribute },
      'PBAC: Attribute does not map to table column; failing closed to prevent access widening',
    );
    throw new Error('Unmapped policy attribute');
  }
  const col = sql`${sourceColumn}`;

  // Resolve dynamic values like 'actor.memberId'
  let targetVal = cond?.value;
  if (typeof targetVal === 'string' && /^(actor|env)\./.test(targetVal)) {
    targetVal = resolvePath(targetVal, { actor: actorContext, env: policyEnvironment() }) as never;
    if (cond?.operator !== '$inTeamOf' && (targetVal === null || targetVal === undefined)) {
      return sql`1 = 0`;
    }
  }

  if (cond?.operator === '$isNull') return isNull(col);
  if (cond?.operator === '$isNotNull') return isNotNull(col);
  if (cond?.operator === '$assignedTo') {
    if (!actorContext.memberId || !actorContext.tenantId) return sql`1 = 0`;
    const idCol = columns.id ?? col;
    const entityType = typeof targetVal === 'string' && targetVal.length > 0 ? targetVal : 'Lead';
    return sql`EXISTS (
      SELECT 1 FROM "EntityAssignment" ea
      WHERE ea."tenantId" = ${actorContext.tenantId}::uuid
        AND ea."entityType" = ${entityType}
        AND ea."entityId" = ${idCol}
        AND ea."assigneeMemberId" = ${actorContext.memberId}::uuid
        AND ea."unassignedAt" IS NULL
    )`;
  }
  if (cond?.operator === '$inTeamOf') {
    if (Array.isArray(actorContext.teamMemberIds)) {
      if (actorContext.teamMemberIds.length === 0) return sql`1 = 0`;
      return inArray(col, actorContext.teamMemberIds as never[]);
    }
    if (!actorContext.memberId || !actorContext.tenantId) return sql`1 = 0`;
    return sql`(${col} = ${actorContext.memberId}::uuid OR ${col} IN (
      SELECT mh."descendantId"
      FROM "MemberHierarchy" mh
      WHERE mh."tenantId" = ${actorContext.tenantId}::uuid
        AND mh."ancestorId" = ${actorContext.memberId}::uuid
    ))`;
  }
  if (targetVal === null || targetVal === undefined) return sql`1 = 0`;
  const encoded = (value: unknown) =>
    sourceColumn instanceof PgColumn
      ? sql.param(
          sourceColumn.dataType === 'date' && typeof value === 'string' ? new Date(value) : value,
          sourceColumn,
        )
      : value;

  switch (cond?.operator) {
    case '$eq':
      return eq(col, encoded(targetVal));

    case '$ne':
      return ne(col, encoded(targetVal));

    case '$in':
      if (Array.isArray(targetVal) && targetVal.length > 0) {
        return inArray(col, targetVal.map(encoded));
      }
      // Empty array in $in means match nothing (false)
      return sql`1 = 0`;

    case '$nin':
      if (Array.isArray(targetVal) && targetVal.length > 0) {
        return notInArray(col, targetVal.map(encoded));
      }
      return Array.isArray(targetVal) ? isNotNull(col) : sql`1 = 0`;

    case '$gt':
      return gt(col, encoded(targetVal));

    case '$gte':
      return gte(col, encoded(targetVal));

    case '$lt':
      return lt(col, encoded(targetVal));

    case '$lte':
      return lte(col, encoded(targetVal));

    case '$contains': {
      if (typeof targetVal === 'string') {
        const escaped = escapeLikePattern(targetVal);
        return ilike(col, `%${escaped}%`);
      }
      return sql`1 = 0`;
    }

    case '$startsWith': {
      if (typeof targetVal === 'string') {
        const escaped = escapeLikePattern(targetVal);
        return like(col, `${escaped}%`);
      }
      return sql`1 = 0`;
    }

    default:
      logger.warn(
        { operator: cond?.operator },
        'PBAC: Unknown condition operator; failing closed to prevent access widening',
      );
      throw new Error('Unsupported policy operator');
  }
}

/**
 * Recursively compiles a condition tree into Drizzle SQL clauses.
 */
export function compileConditionTreeToSql(
  tree: PolicyConditionTree,
  columns: Record<string, PgColumn | SQL>,
  actorContext: ActorContext,
): SQL | undefined {
  try {
    return compileTree(tree, columns, actorContext);
  } catch {
    return sql`1 = 0`;
  }
}

function compileTree(
  tree: PolicyConditionTree,
  columns: Record<string, PgColumn | SQL>,
  actorContext: ActorContext,
): SQL {
  if (!tree || typeof tree !== 'object') throw new Error('Invalid policy tree');
  if ('always' in tree && tree.always === true) return sql`1 = 1`;

  // Single attribute condition
  if ('attribute' in tree && 'operator' in tree) {
    return sql`COALESCE(${compileAttributeCondition(tree as AttributeCondition, columns, actorContext)}, false)`;
  }

  const rule = tree as ConditionRule;
  const clauses: SQL[] = [];
  if (Object.keys(rule).some((key) => !['all', 'any', 'none'].includes(key)))
    throw new Error('Invalid policy clause');
  for (const group of [rule?.all, rule?.any, rule?.none]) {
    if (group !== undefined && (!Array.isArray(group) || group.length === 0))
      throw new Error('Empty policy clause');
  }

  // 'all' clauses (AND)
  if (Array.isArray(rule?.all) && rule.all.length > 0) {
    const subClauses: SQL[] = [];
    for (const child of rule.all) {
      const compiled = compileTree(child, columns, actorContext);
      if (compiled) subClauses.push(compiled);
    }
    if (subClauses.length > 0) {
      clauses.push(and(...subClauses)!);
    }
  }

  // 'any' clauses (OR)
  if (Array.isArray(rule?.any) && rule.any.length > 0) {
    const subClauses: SQL[] = [];
    for (const child of rule.any) {
      const compiled = compileTree(child, columns, actorContext);
      if (compiled) subClauses.push(compiled);
    }
    if (subClauses.length > 0) {
      clauses.push(or(...subClauses)!);
    }
  }

  // 'none' clauses (NOT)
  if (Array.isArray(rule?.none) && rule.none.length > 0) {
    for (const child of rule.none) {
      const compiled = compileTree(child, columns, actorContext);
      if (compiled) clauses.push(not(compiled));
    }
  }

  if (clauses.length === 0) throw new Error('Empty policy tree');
  return and(...clauses)!;
}

/**
 * Compiles a set of active policies into a combined WHERE clause for list queries.
 * Handles DENY vs ALLOW precedence:
 * - If any active unconditional DENY policy exists, yields deny-all (1 = 0).
 * - Deny policies with conditions add `AND NOT (condition)`.
 * - Allow policies with conditions are joined with `OR`.
 * - If at least one active ALLOW policy has empty conditions, it's unconditional allow.
 */
export function compilePoliciesToSqlScope(
  policies: Policy[],
  columns: Record<string, PgColumn | SQL>,
  actorContext: ActorContext,
  validateConditions = arePolicyConditionsValid,
): CompiledScope {
  const activePolicies = (policies ?? []).filter((p) => p?.isActive);

  if (activePolicies.length === 0) {
    // Default Deny when no policies apply
    return {
      sqlClause: sql`1 = 0`,
      hasDenyAll: true,
      hasUnconditionalAllow: false,
    };
  }

  const allowClauses: SQL[] = [];
  const denyClauses: SQL[] = [];
  const matchedHigherTiers: SQL[] = [];
  let hasUnconditionalAllow = false;

  const priorities = [...new Set(activePolicies.map((policy) => policy.priority ?? 0))].sort(
    (a, b) => b - a,
  );
  for (const priority of priorities) {
    const tierAllows: SQL[] = [];
    const tierDenies: SQL[] = [];
    for (const policy of activePolicies.filter((item) => (item.priority ?? 0) === priority)) {
      if (policy.effect === 'allow' && !validateConditions(policy.resource, policy.conditions))
        continue;
      if (policy.effect === 'deny' && !validateConditions(policy.resource, policy.conditions)) {
        logger.error({ policyId: policy.id }, 'Invalid deny policy blocks access');
        return { sqlClause: sql`1 = 0`, hasDenyAll: true, hasUnconditionalAllow: false };
      }
      const isConditionsEmpty =
        !policy.conditions ||
        (typeof policy.conditions === 'object' && Object.keys(policy.conditions).length === 0);

      if (policy.effect === 'deny') {
        if (isConditionsEmpty) {
          // Unconditional DENY trumps everything
          return {
            sqlClause: sql`1 = 0`,
            hasDenyAll: true,
            hasUnconditionalAllow: false,
          };
        }
        let compiled: SQL;
        try {
          compiled = compileTree(policy.conditions as PolicyConditionTree, columns, actorContext);
        } catch (err) {
          logger.error({ err, policyId: policy.id }, 'Invalid deny policy blocks access');
          return { sqlClause: sql`1 = 0`, hasDenyAll: true, hasUnconditionalAllow: false };
        }
        tierDenies.push(compiled);
        // Platform compliance denies cannot be overridden by tenant priorities.
        if (policy.tenantId === null) denyClauses.push(not(compiled));
      } else if (policy.effect === 'allow') {
        if (isConditionsEmpty) {
          // Legacy empty allow conditions are invalid, never unconditional.
          continue;
        } else {
          const compiled = compileConditionTreeToSql(
            policy.conditions as PolicyConditionTree,
            columns,
            actorContext,
          );
          if (compiled) {
            tierAllows.push(compiled);
            if ('always' in (policy.conditions as object)) hasUnconditionalAllow = true;
          }
        }
      }
    }
    const tierMatch = or(...tierAllows, ...tierDenies);
    if (tierAllows.length > 0) {
      allowClauses.push(
        and(
          or(...tierAllows),
          ...tierDenies.map((clause) => not(clause)),
          ...matchedHigherTiers.map((clause) => not(clause)),
        )!,
      );
    }
    if (tierMatch) matchedHigherTiers.push(tierMatch);
  }

  let finalScope: SQL | undefined;

  // Only allowed matching allow conditions
  if (allowClauses.length === 0) {
    // No allows matched -> deny all
    return {
      sqlClause: sql`1 = 0`,
      hasDenyAll: true,
      hasUnconditionalAllow: false,
    };
  }

  const mergedAllows = allowClauses.length === 1 ? allowClauses[0] : or(...allowClauses);
  if (denyClauses.length > 0) {
    finalScope = and(mergedAllows, ...denyClauses);
  } else {
    finalScope = mergedAllows;
  }

  return {
    sqlClause: finalScope,
    hasDenyAll: false,
    hasUnconditionalAllow,
  };
}
