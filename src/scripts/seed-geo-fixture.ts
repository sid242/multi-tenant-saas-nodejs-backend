import { readFile } from 'node:fs/promises';
import { sql } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';

const target = new URL(env.DATABASE_URL);
if (
  env.NODE_ENV !== 'test' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
  !/(?:test|e2e|remediation)/i.test(target.pathname)
) {
  throw new Error(
    'Geo fixtures require NODE_ENV=test and an explicitly named disposable loopback test database',
  );
}
try {
  const fixture = await readFile(
    new URL('../../geo_data/fixtures/basic-admin.sql', import.meta.url),
    'utf8',
  );
  await db.transaction(async (tx) => {
    await tx.execute(sql.raw(fixture));
  });
} finally {
  await closeDb();
}
