import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { closeDb, db } from '@/config/db';
import { PRIMARY_ONLY_TABLES } from '@/db/tenancy/tenant-tables';

const rowSchema = z.object({
  table: z.string(),
  column: z.string(),
  nullable: z.boolean(),
  rls: z.boolean(),
  indexed: z.boolean(),
});

try {
  const result = await db.execute(sql`
    SELECT c.relname AS "table", a.attname AS "column", NOT a.attnotnull AS nullable,
      c.relrowsecurity AS rls,
      EXISTS (SELECT 1 FROM pg_index i WHERE i.indrelid = c.oid AND i.indisvalid AND i.indkey[0] = a.attnum) AS indexed
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND NOT a.attisdropped
      AND a.attname IN ('tenantId', 'tenant_id')
    ORDER BY c.relname, a.attname
  `);
  const rows = z.array(rowSchema).parse(result);
  const primary = new Set(PRIMARY_ONLY_TABLES);
  if (process.argv.includes('--markdown')) {
    console.log('# Tenant column audit\n');
    console.log(
      `Generated ${new Date().toISOString().slice(0, 10)} from a migrated local fixture database.\n`,
    );
    console.log(
      'This is a schema inventory, not proof that all requests or workers enforce RLS.\n',
    );
    console.log(
      'Platform/control-plane tables intentionally have different isolation rules. Nullable shared role/group/policy ownership requires explicit global-scope validation.\n',
    );
    console.log('| Table | Column | Ownership | Nullable | RLS enabled | Leading tenant index |');
    console.log('| --- | --- | --- | --- | --- | --- |');
    for (const row of rows)
      console.log(
        `| ${row.table} | ${row.column} | ${primary.has(row.table) ? 'Control plane' : 'Tenant/shared catalogue'} | ${row.nullable ? 'Yes' : 'No'} | ${row.rls ? 'Yes' : 'No'} | ${row.indexed ? 'Yes' : 'No'} |`,
      );
    console.log(
      '\nMissing RLS or leading indexes on tenant-owned tables remain implementation work. Review the table registry and migration acceptance criteria before changing control-plane tables.',
    );
  } else {
    console.table(rows.filter((row) => row.nullable || !row.rls || !row.indexed));
  }
} finally {
  await closeDb();
}
