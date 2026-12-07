import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { after, test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import type { Worker } from 'node:worker_threads';
import bcrypt from 'bcryptjs';

import { closePasswordHashPool, passwordHasher, PasswordHashPool } from '@/lib/password-hasher';

after(closePasswordHashPool);

test('timeout recovery waits for the old worker to exit before starting a replacement', async () => {
  let releaseTermination: (() => void) | undefined;
  const terminationGate = new Promise<void>((resolve) => {
    releaseTermination = resolve;
  });
  let spawnedWorkers = 0;
  const pool = new PasswordHashPool(1, 2, 25, () => {
    spawnedWorkers++;
    const first = spawnedWorkers === 1;
    const events = new EventEmitter();
    return {
      on: events.on.bind(events),
      ref: () => {},
      unref: () => {},
      postMessage: (message: { id: number }) => {
        if (!first)
          queueMicrotask(() => events.emit('message', { id: message.id, result: 'recovered' }));
      },
      terminate: async () => {
        if (first) await terminationGate;
        events.emit('exit', 0);
        return 0;
      },
    } as unknown as Worker;
  });
  try {
    const timeout = assert.rejects(
      pool.run({ operation: 'hash', value: 'TimedOutFixture', rounds: 4 }),
      { status: 503 },
    );
    const recovery = pool.run({ operation: 'hash', value: 'RecoveredFixture', rounds: 4 });
    await timeout;
    assert.deepEqual(pool.getStats(), { workers: 1, active: 0, queued: 1, capacity: 1 });
    assert.equal(spawnedWorkers, 1);
    releaseTermination?.();
    const hash = await recovery;
    assert.equal(hash, 'recovered');
    assert.equal(spawnedWorkers, 2);
  } finally {
    releaseTermination?.();
    await pool.close();
  }
  assert.equal(pool.getStats().workers, 0);
});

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
