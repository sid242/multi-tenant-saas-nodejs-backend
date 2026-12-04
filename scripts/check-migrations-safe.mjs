import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DRIZZLE_DIR = join(process.cwd(), 'drizzle');
const DESTRUCTIVE_PATTERNS = [
  /\bDROP\s+COLUMN\b/i,
  /\bDROP\s+TABLE\b/i,
  /\bALTER\s+COLUMN\b[^;]*\bTYPE\b/i,
  /\bSET\s+NOT\s+NULL\b/i,
];
const APPROVAL_MARKER = /--\s*destructive-approved:\s*\S+/i;
const MIN_CHECKED_MIGRATION = 107;

const files = readdirSync(DRIZZLE_DIR)
  .filter((name) => /^\d{4}_.*\.sql$/.test(name))
  .sort();

const violations = [];
for (const file of files) {
  const num = Number.parseInt(file.slice(0, 4), 10);
  if (num < MIN_CHECKED_MIGRATION) continue;
  const content = readFileSync(join(DRIZZLE_DIR, file), 'utf8');
  if (APPROVAL_MARKER.test(content)) continue;
  for (const pattern of DESTRUCTIVE_PATTERNS) {
    if (pattern.test(content)) {
      violations.push({ file, pattern: pattern.source });
    }
  }
}

if (violations.length > 0) {
  console.error('Destructive SQL statements require `-- destructive-approved: <ticket>` marker:');
  for (const v of violations) {
    console.error(` - ${v.file}: matched ${v.pattern}`);
  }
  process.exit(1);
}

console.log(`Migration safety check passed (${files.length} SQL files scanned).`);
