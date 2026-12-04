import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { z } from 'zod';

test('J7: migration journal is ordered, unique and backed by SQL files', () => {
  const folder = join(process.cwd(), 'drizzle');
  const journal = z
    .object({
      entries: z.array(
        z.object({ idx: z.number().int(), when: z.number().int(), tag: z.string() }),
      ),
    })
    .parse(JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')));
  const tags = new Set<string>();
  let previousTimestamp = -1;
  for (const [index, entry] of journal.entries.entries()) {
    assert.equal(entry.idx, index, `journal index for ${entry.tag}`);
    assert.ok(!tags.has(entry.tag), `duplicate migration ${entry.tag}`);
    assert.ok(entry.when > previousTimestamp, `non-increasing timestamp for ${entry.tag}`);
    assert.ok(existsSync(join(folder, `${entry.tag}.sql`)), `missing SQL for ${entry.tag}`);
    tags.add(entry.tag);
    previousTimestamp = entry.when;
  }
  // Exercise the same journal reader used by the actual Drizzle migrator.
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  assert.equal(migrations.length, tags.size);
  assert.equal(migrations.at(-1)?.folderMillis, previousTimestamp);
});
