import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import bcrypt from 'bcryptjs';

import { closePasswordHashPool, passwordHasher, PasswordHashPool } from '@/lib/password-hasher';

after(closePasswordHashPool);

test('worker hashing preserves bcrypt credentials and verifies legacy hashes', async () => {
  const legacy = await bcrypt.hash('LegacyPassword@123', 4);
  assert.ok(await passwordHasher.compare('LegacyPassword@123', legacy));
  assert.equal(await passwordHasher.compare('incorrect', legacy), false);
  const hash = await passwordHasher.hash('NewPassword@123', 4);
  assert.ok(await bcrypt.compare('NewPassword@123', hash));
});

test('password CPU work leaves the caller event loop available', async () => {
  let finished = false;
  const hashing = passwordHasher.hash('ResponsiveFixture@123', 12).then(() => {
    finished = true;
  });
  await setImmediate();
  assert.equal(finished, false);
  await hashing;
});

test('the pool bounds concurrency and rejects excess queued work', async () => {
  const pool = new PasswordHashPool(1, 1);
  try {
    const first = pool.run({ operation: 'hash', value: 'FirstFixture', rounds: 12 });
    const second = pool.run({ operation: 'hash', value: 'SecondFixture', rounds: 4 });
    assert.deepEqual(pool.getStats(), { workers: 1, active: 1, queued: 1, capacity: 1 });
    await assert.rejects(pool.run({ operation: 'hash', value: 'ExcessFixture', rounds: 4 }), {
      status: 503,
    });
    await Promise.all([first, second]);
  } finally {
    await pool.close();
  }
  await assert.rejects(pool.run({ operation: 'hash', value: 'ClosedFixture', rounds: 4 }), {
    status: 503,
  });
  assert.equal(pool.getStats().workers, 0);
});
