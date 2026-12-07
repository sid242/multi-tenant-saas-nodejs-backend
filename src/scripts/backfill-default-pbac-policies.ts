import { isNull } from 'drizzle-orm';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { closeRedisClients } from '@/config/redis';
import { tenants } from '@/db/schema';
import { backfillTenantDefaultPolicies } from '@/modules/access/pbac/admin/default-policy-backfill';

async function main() {
  const args = process.argv.slice(2);
  const apply = args.includes('--apply');
  const tenantArgument = args.find((arg) => arg.startsWith('--tenant='))?.slice('--tenant='.length);
  if (args.some((arg) => arg !== '--apply' && arg !== '--all' && !arg.startsWith('--tenant=')))
    throw new Error('Use --tenant=<uuid> or --all, with optional --apply');
  if (Boolean(tenantArgument) === args.includes('--all'))
    throw new Error('Select exactly one of --tenant=<uuid> or --all');
  const targets = tenantArgument
    ? [{ id: z.string().uuid().parse(tenantArgument) }]
    : await db.select({ id: tenants.id }).from(tenants).where(isNull(tenants.deletedAt));
  for (const tenant of targets)
    process.stdout.write(
      `${JSON.stringify(await backfillTenantDefaultPolicies(tenant.id, apply))}\n`,
    );
}

main()
  .catch(() => {
    process.stderr.write(
      'Default policy backfill failed; no credentials or database details are included.\n',
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.allSettled([closeDb(), closeRedisClients()]);
  });
