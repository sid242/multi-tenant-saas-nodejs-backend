---
name: testing-workflow
description: >-
  Use this skill when writing, executing, and debugging tests in this project.
  Covers the tsx test runner (`tsx --test`), assertion libraries, mocking, and API testing.
---

# Testing Workflow Runbook

This project uses **tsx** with Node's native test runner (`tsx --test`) and strict assertions (`node:assert/strict`).

---

## 1. Running Tests

Start with the smallest affected test file before running broader suites:

- Run a targeted test file (forwards args to Node's test runner via `src/scripts/run-tests.ts`):
  ```bash
  npm test -- test/<actual-file>.test.ts
  ```
- Run a specific test file directly with `tsx`:
  ```bash
  npx tsx --test test/utils.test.ts
  ```
- Run tests matching a name pattern:
  ```bash
  npx tsx --test --test-name-pattern="safeFilename"
  ```
- Run all tests:
  ```bash
  npm test
  ```
- Watch mode (for manual interactive development only, not automated agent tasks):
  ```bash
  npx tsx --test --watch
  ```

---

## 2. Writing Unit Tests

Create test files inside the `test/` directory using the `*.test.ts` naming convention:

```typescript
import assert from 'node:assert/strict';
import test from 'node:test';

import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

test('AppResponse returns expected 200 payload structure', () => {
  const res = AppResponse.ok({ count: 5 }, 'Success');
  const json = res.toJSON('req-123');

  assert.equal(res.status, 200);
  assert.equal(json.success, true);
  assert.equal(json.message, 'Success');
  assert.deepEqual(json.data, { count: 5 });
  assert.equal(json.requestId, 'req-123');
});

test('AppError creates 404 not found error', () => {
  const err = AppError.notFound('Resource missing');
  assert.equal(err.status, 404);
  assert.equal(err.code, 'NOT_FOUND');
  assert.equal(err.message, 'Resource missing');
});
```

---

## 3. Mocking & Async Testing

Node's `node:test` module includes built-in mocking utilities:

```typescript
import assert from 'node:assert/strict';
import test from 'node:test';

test('mocking an asynchronous service dependency', async (t) => {
  const mockFetcher = t.mock.fn(async (id: string) => ({ id, name: 'Test' }));

  const result = await mockFetcher('123');
  assert.equal(result.name, 'Test');
  assert.equal(mockFetcher.mock.callCount(), 1);
});
```

---

## 4. Bounded execution and final verification

- Start with the relevant test file using the existing local runner and test environment. Example: `npm test -- test/<actual-file>.test.ts` (substitute a real path). Inspect package.json and src/scripts/run-tests.ts before invoking integration tests; CI setup can migrate and seed databases.
- Never point tests at production or shared databases; use disposable local/test services. Do not reset, clean, migrate or seed data without checking target and authorization. Do not start watch processes in automated tasks.
- Use bounded-debugging for failed tests. Save long logs outside the repo, preserve the exit code and inspect the first actionable failure and last 40–60 lines.
- At the final application-code checkpoint run the AGENTS.md required checks, including relevant integration tests, typecheck and build, plus db:check for schema work. Use npm run preflight when appropriate; do not assume it replaces any required independent integration check. Do not repeat the full suite after every small edit. For instruction/skill-only changes review Markdown, paths and frontmatter instead.
- Report actual results and blocked/skipped checks; never hide failures by changing test expectations or weakening tenant isolation.

---

## 5. Multi-Tenant, DTO & RBAC Regression Checklist

- Test both **positive** and **negative** DTO boundary cases (empty arrays, invalid UUIDs, out-of-range limits, `.strict()` rejections).
- For RBAC/PBAC/platform-role changes, verify privilege escalation guards, grantability checks, and cache invalidation behavior.
- For tenant-scoped queries, add cross-tenant isolation assertions confirming tenant A cannot read or mutate tenant B records.
