import { closeDb, db } from '@/config/db';
import { policies } from '@/db/schema/access/policies';
import { isValidPlatformPolicyTarget } from '@/modules/access/pbac/admin/policies.dto';
import {
  arePolicyConditionsValid,
  isValidAction,
} from '@/modules/access/pbac/registry/pbac.registry';

async function main(): Promise<void> {
  const rows = await db
    .select({
      id: policies.id,
      tenantId: policies.tenantId,
      resource: policies.resource,
      action: policies.action,
      effect: policies.effect,
      isActive: policies.isActive,
      conditions: policies.conditions,
    })
    .from(policies);
  const invalid = rows
    .filter((policy) =>
      policy.tenantId === null
        ? !isValidPlatformPolicyTarget(policy.resource, policy.action) ||
          !policy.conditions ||
          typeof policy.conditions !== 'object' ||
          !('always' in policy.conditions) ||
          policy.conditions.always !== true
        : !isValidAction(policy.resource, policy.action) ||
          !arePolicyConditionsValid(policy.resource, policy.conditions),
    )
    .map(({ conditions: _conditions, ...policy }) => policy);
  process.stdout.write(`${JSON.stringify({ checked: rows.length, invalid }, null, 2)}\n`);
  if (invalid.some((policy) => policy.isActive)) process.exitCode = 1;
}

main()
  .catch((error: unknown) => {
    const cause = error instanceof Error ? error.cause : undefined;
    const code =
      typeof cause === 'object' && cause !== null && 'code' in cause
        ? String(cause.code)
        : 'unknown';
    process.stderr.write(`Policy audit failed (database error: ${code}).\n`);
    process.exitCode = 1;
  })
  .finally(() => closeDb());
