import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import { users } from '@/db/schema';
import { passwordHasher } from '@/lib/password-hasher';

const target = new URL(env.DATABASE_URL);
const database = decodeURIComponent(target.pathname.slice(1));
if (
  env.NODE_ENV === 'production' ||
  !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
  !/(?:test|e2e|remediation)/i.test(database) ||
  process.env.FOUNDATION_FIXTURE_DATABASE !== database
) {
  throw new Error('A verified disposable loopback database is required for onboarding fixtures');
}
try {
  const action = process.argv[2];
  if (action === 'create') {
    const id = randomUUID();
    const password = `Fixture@${randomUUID()}`;
    const email = `onboarding-${id}@example.test`;
    await db.insert(users).values({
      id,
      email,
      firstName: 'Browser',
      lastName: 'Fixture',
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      passwordHash: await passwordHasher.hash(password, 12),
    });
    process.stdout.write(JSON.stringify({ id, email, password }));
  } else if (action === 'delete') {
    const id = process.argv[3] ?? '';
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error('A fixture user ID is required');
    await db
      .delete(users)
      .where(and(eq(users.id, id), eq(users.email, `onboarding-${id}@example.test`)));
  } else {
    throw new Error('Expected create or delete');
  }
} finally {
  await closeDb();
}
