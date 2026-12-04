import { is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';

import * as schema from '@/db/schema';
import { auditActorConventions } from '@/db/schema/actor-conventions';

const tables = [...new Set(Object.values(schema).filter((value) => is(value, PgTable)))];
const violations = auditActorConventions(tables);
if (violations.length) {
  process.stderr.write(`${violations.join('\n')}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`Actor conventions passed for ${tables.length} schema tables.\n`);
}
