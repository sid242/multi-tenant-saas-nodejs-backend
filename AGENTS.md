# Node.js Scalable Foundation — AI Agent Instructions

This repository is a production-ready, scalable Node.js & TypeScript backend foundation built with **Express**, **PostgreSQL (Drizzle ORM)**, **Redis**, **BullMQ**, **Socket.IO**, and **AWS S3 / SES**, containerized and architected for independent horizontal scaling on AWS ECS Fargate.

---

## 0. AI Agent execution and context discipline

Applies to **all AI agents** (Codex, Gemini/Antigravity, Claude Code, Copilot, Cursor, etc.). Every task starts here:

- Start with the requested outcome and acceptance criteria. Use a short plan for nontrivial work; keep one feature or phase per session. Do not turn a fix into an audit or redesign.
- Route the task using **Section 7 (Repository Skills)** first: load only the applicable `.agents/skills/<skill>/SKILL.md` body and relevant `.agents/rules/` sections on demand. Do not preload every skill, plan, or standard. Existing engineering/security requirements remain mandatory. Use installed tool versions and package scripts as the source of truth.
- Use one agent by default. Delegate only when explicitly authorized; at most two concurrent subagents, no recursive delegation, disjoint scopes, concise file/line findings, and stop completed or stuck agents.
- Inspect git status/diff before editing; preserve user changes. Search narrowly with rg and read only relevant ranges, neighboring implementations, and applicable rules/skills. Do not dump the repository, lockfiles, generated artifacts, dependencies, migration snapshots, logs or secret files. Inspect large files only when directly relevant; never print secrets.
- Keep tool output bounded: prefer summaries, first relevant errors and last 40–60 lines; aim for at most 2,000–3,000 tokens per tool result. Store long logs outside the repository, preserve exit codes, and inspect additional excerpts only if needed.
- Do not repeat an unchanged failing command. After the initial failure allow at most two evidence-driven retries for the same operation. After three distinct unsuccessful approaches stop and report the blocker. Avoid indefinite polling, watch processes and unbounded commands.
- Test the smallest affected surface first. Run required full gates once at the final meaningful checkpoint, not after every edit. Rerun only failed or affected checks after a fix and complete any remaining required gates. Never silence tests, weaken authorization, or fix unrelated failures to obtain a green result.
- If context grows or work spans phases, produce a short handoff: goal, decisions, changed files, validation, blockers and next step. Recommend a fresh session or compaction. Do not create tracking files unless requested. Stop when acceptance criteria are met.
- No dependency upgrades, broad autofixes, destructive database commands, production operations, unrelated refactors, commits or pushes unless authorized. Use existing local tooling; no unnecessary MCP servers or web lookups.
- Finish with changes, files, actual validation outcomes and remaining blockers. Do not dump code or repeat logs. These are behavioral limits, not hard CLI token or spend caps.

---

## 1. System Architecture & Core Principles

- **Stateless API Replicas**: No in-memory state or sessions. All authentication state (refresh tokens), rate limiting counters, WebSocket adapter sync, and caching live in Redis or Postgres.
- **Separate Worker Processes**: Background jobs, email delivery, media processing, and scheduled cron jobs run in a separate process (`src/worker.ts`) to decouple CPU/IO heavy tasks from the API request loop.
- **Strict Response Envelopes**:
  - Success: `{ success: true, message: string, data: any, meta?: any, requestId: string }`
  - Error: `{ error: { code: string, message: string, details?: any }, requestId: string }`
- **DB Connection Pool Budget**: Postgres pool limits (`DB_POOL_MAX`) must be strictly respected. Total connections across `(API Replicas + Worker Replicas) * DB_POOL_MAX` must remain under Postgres `max_connections`.
- **Idempotent Background Jobs**: Every BullMQ job must be safe to retry. Use deterministic `jobId` deduplication where appropriate.

---

## 2. Directory structure and layering

Use the actual tree rather than historical module/table counts.

- `src/app.ts`, `src/server.ts`, `src/worker.ts`, `src/routes.ts`: API, worker, middleware and router entrypoints.
- `src/config/`, `src/lib/`, `src/types/`, `src/middleware/`: environment, DB/Redis, logging, shared utilities and security.
- `src/modules/<domain>/`: domain modules; follow the nearest existing implementation.
- `src/db/schema/`, `src/db/tenancy/`, `drizzle/`: schemas, tenant registry and migrations.
- `src/docs/`: OpenAPI; `src/queues/`, `src/sockets/`, `src/observability/`: async work, realtime and metrics.
- `test/`: unit and integration tests; `deploy/`: deployment definitions; `docs/`: ADRs, standards, authorization and runbooks.

---

## 3. Key Development Conventions

### 3.1 Module Blueprint (4-Layer Pattern + DTOs)

Every new business domain should be placed in `src/modules/<domain>/`:

1. **`<domain>.dto.ts`**: Defines Zod request schemas (body, query, params) and data contracts.
2. **`<domain>.routes.ts`**: Defines routes, applies auth guards (`requireAuth`, `requireRole`), attaches rate limiters, validates inputs via `validate({ body, query, params })`, and routes to the controller.
3. **`<domain>.controller.ts`**: HTTP layer wrapped in `asyncHandler`. Extracts validated params/body/query, invokes the service layer, and formats output with `AppResponse.ok(data)` or `AppResponse.created(data)`.
4. **`<domain>.service.ts`**: Contains business logic, orchestrating workflows, hashing, caching via `cache.wrap()`, BullMQ background queue dispatch, and error throwing via `AppError.*`.
5. **`<domain>.repository.ts`**: Pure database data-access layer containing Drizzle ORM queries (`db.select()`, `db.insert()`, `db.update()`, `db.delete()`).
6. **Database Schema**: Tables added to `src/db/schema/<domain>.ts` and re-exported in `src/db/schema/index.ts`.
7. **Registration**: Mount router in `src/routes.ts` under `/api/v1/<domain>`.

### 3.2 Error Handling

- Never throw generic `Error` for client-facing issues. Use `AppError`:
  - `AppError.badRequest('Invalid parameter', details)` (400)
  - `AppError.unauthorized('Invalid or missing token')` (401)
  - `AppError.forbidden('Insufficient permissions')` (403)
  - `AppError.notFound('Resource not found')` (404)
  - `AppError.conflict('Resource already exists')` (409)
- All unhandled exceptions are caught by `src/middleware/error.ts`, logged with Pino, and returned as `{ error: { code, message, details }, requestId }`.

### 3.3 Database & Migrations (Drizzle ORM)

- Schemas defined with `pgTable` in `src/db/schema/`.
- Always export public projection shapes to prevent leaking sensitive fields (e.g. `passwordHash`).
- Migration commands:
  - `npm run db:generate`: Generate SQL migration files in `drizzle/` after schema changes.
  - `npm run db:check`: Check for schema consistency/conflicts.
  - `npm run db:migrate`: Apply pending migrations to PostgreSQL primary cluster.
  - `npm run db:migrate:all`: Apply pending migrations to primary cluster and all dedicated tenant databases.
- **Backward-Compatible Migrations Pattern (Expand → Deploy → Contract)**:
  - All database schema migrations must remain strictly non-breaking and backward-compatible with running API replicas.
  - **Phase 1 (Expand)**: Add nullable columns, new tables, or new views. Run `npm run db:migrate:all` before rolling out new application tasks.
  - **Phase 2 (Deploy)**: Roll out new backend API code that reads from/writes to the new schema structures.
  - **Phase 3 (Contract)**: In a subsequent release (never the same release!), drop or rename legacy columns once all replicas and workers are upgraded.
  - Never drop or rename an active column in the same migration where code changes are deployed.
- **New Tenant Table Checklist**:
  - Whenever a new tenant-scoped table is created:
    1. Include `"tenantId"` foreign key column referencing `Tenant(id)`.
    2. Add `// scope: tenant` comment above the table definition.
    3. Add table to `TENANT_TABLES` in `src/db/tenancy/tenant-tables.ts` in topological dependency order.
    4. Generate and apply strict PostgreSQL Row-Level Security (RLS) DDL using `generateTenantRlsDdl(tableName)`.
    5. Ensure all repository queries route via `tenantDb()`.

### 3.4 Caching Strategy

- Use `cache.wrap(key, ttlSeconds, fetchFn)` from `src/lib/cache.ts`.
- It includes a distributed mutex lock to prevent cache stampedes under high concurrency.
- Invalidate cache on mutations using `cache.del(key)` or `cache.delByPrefix(prefix)`.

### 3.5 Background Queues & WebSockets

- Background queues are defined in `src/queues/index.ts`.
- Worker processors are registered in `src/queues/workers/index.ts`.
- Workers running in `src/worker.ts` can notify connected WebSocket clients in real-time using `emitToUser(userId, event, payload)` or `emitToRoom(room, event, payload)` from `src/sockets/emitter.ts`.

### 3.6 Defensive Coding & Safe Optional Chaining (`?.`)

- Always use optional chaining (`?.`) when accessing properties from any object or performing operations on arrays and collections (e.g., `user?.profile?.name`, `items?.map(...)`, `list?.filter(...)`, `records?.length ?? 0`).
- Guard against `null` / `undefined` across all data accesses, parameters, and query results to avoid uncaught `TypeError` runtime exceptions (`Cannot read properties of undefined/null`).
- Pair with nullish coalescing (`??`) to supply safe fallback defaults where appropriate (e.g., `payload?.tags ?? []`, `result?.total ?? 0`).

### 3.7 Dynamic RBAC, Permissions & Context Invariants

- **Dual-Surface Isolation**:
  - Internal Platform operations require `requirePlatformAuth` and `requirePlatformPermission(...)` (checking canonical `resource::action` permissions).
  - Customer tenant operations require `requireAuth`, `requireTenant`, and `requirePermission(...)` (checking domain permissions).
- **Client Permission Introspection**:
  - Endpoints `GET /api/v1/tenants/:tenantId/context` and `GET /api/v1/platform/auth/me` return caller membership, assigned role, and an active `permissions: string[]` array.
  - Frontends rely on these arrays to hide unauthorized navigation links and action buttons completely. Backend routes must always re-verify permissions independently on every HTTP request.

### 3.8 TypeScript & Extensionless Imports

- The project uses TypeScript with `"moduleResolution": "bundler"`.
- Never append `.js` or `.ts` to relative imports or `@/*` path aliases (e.g., use `import { db } from '@/config/db';`, `export * from './invoices';`).
- Always verify type correctness with `npm run typecheck` (`tsc --noEmit`).

### 3.9 Geo & Spatial Invariants

- For geographical addresses and location pins, standard PostgreSQL `numeric` / `double precision` `latitude` and `longitude` coordinates are used (`src/db/schema/location/addresses.ts`).
- The administrative hierarchy (`geo.geo_entities`) operates entirely in plain PostgreSQL without requiring external PostGIS binaries.
- PostGIS is optional and strictly reserved for spatial polygon boundaries (`geo_data/run_all.sh` with `INCLUDE_POLYGONS=true`). Plain PostgreSQL is the standard default.

---

## 4. Useful Commands

| Command                  | Description                                                                |
| :----------------------- | :------------------------------------------------------------------------- |
| `npm run dev`            | Run API server with file watch (`tsx watch --env-file=.env`)               |
| `npm run dev:worker`     | Run Background Worker with file watch (`tsx watch --env-file=.env`)        |
| `npm run typecheck`      | Run TypeScript compiler type checking (`tsc --noEmit`)                     |
| `npm test`               | Run test suites with tsx test runner (`tsx --test`)                        |
| `npm run lint`           | Check linting with ESLint                                                  |
| `npm run lint:fix`       | Fix lint issues automatically                                              |
| `npm run format`         | Format files with Prettier                                                 |
| `npm run db:generate`    | Generate Drizzle migrations from schema changes                            |
| `npm run db:migrate`     | Execute pending Drizzle migrations                                         |
| `npm run db:migrate:all` | Execute pending Drizzle migrations across primary and dedicated tenant DBs |
| `docker compose up -d`   | Start local Postgres, Redis, and MinIO containers                          |

---

## 5. Definition of Done (DoD) & Quality Checklist

Before submitting or rolling out any application-code modification, run targeted tests first and then run the applicable final gates once at the meaningful checkpoint (cross-repository work uses each repository's own gates). Instruction-only changes require only Markdown, frontmatter, referenced paths, and scoped diff review.

1. **Automated Testing at the Right Layer**:
   - Pure logic, transformations, and DTO contracts covered by unit tests (`test/*.test.ts` or `test/unit/*`).
   - Tenant isolation, routing, and database triggers covered by integration tests (`test/integration/*`).
   - Run `npm test` and `npm run test:integration` cleanly.
2. **Expand-Contract Non-Breaking Schema Invariant**:
   - New database migrations must only add nullable columns, new tables, or new views.
   - Never drop or rename active database columns in the same release as code deployment.
   - Run `npm run db:check` and verify `_journal.json` consistency.
3. **New Tenant Table Requirements**:
   - Include `"tenantId"` foreign key column referencing `Tenant(id)`.
   - Add `// scope: tenant` comment header above the table definition.
   - Register table in `TENANT_TABLES` (`src/db/tenancy/tenant-tables.ts`) in topological dependency order.
   - Apply PostgreSQL Row-Level Security (RLS) DDL with `generateTenantRlsDdl(tableName)`.
   - All repository queries MUST route via `tenantDb()`.
4. **New API Route Requirements**:
   - Explicit rate limiter attached (e.g. `ssoLimiter`, `internalLimiter`, `authLimiter`, `resolveLimiter`).
   - Authentication and RBAC guards (`requireAuth`, `requireTenant`, `requirePermission(...)`).
   - Sensitive mutations record an event in the compliance audit trail via `auditService.logSecurityEvent(...)`.
   - Documented in OpenAPI specification (`src/docs/routes/...`).
5. **New Secret & Sensitive Field Requirements**:
   - Master envelope encryption (`v1:{keyId}:{iv}:{tag}:{data}`) using HKDF domain-specific context.
   - Added to redaction list in Pino structured logger (`src/config/logger.ts`) and Sentry scrubber.
6. **Static Analysis & Build Verification**:
   - Backend: `npm run typecheck`, `npm run build`, `npm run db:check` (for schema work), and relevant unit/integration tests pass with 0 errors.
   - Frontend: run the frontend repository's own required verification gates (`npm run check`, `npm run lint:hrefs`, `npm run build`, etc. as applicable).

---

## 6. Code Quality & Engineering Standards Compliance

All backend development must adhere to the engineering standards codified in:

- `.agents/rules/code-quality-and-engineering-standards.md`
- `docs/standards/BACKEND_STANDARDS.md`
- `docs/standards/ENGINEERING_STANDARDS.md`
- `docs/standards/DEPENDENCY_AND_TOOLING_POLICY.md`
- `docs/standards/REFACTOR_ROADMAP.md`

Key rules:

- **Zero `any`**: Never introduce `any` or `as any`. Use `unknown` and narrow with Zod.
- **No silent error swallowing**: No empty catch blocks.
- **Control flow clarity**: Use guard clauses, typed lookup maps (`Record`), and exhaustive `switch` over nested conditionals.
- **Defensive null handling**: Use `??` to preserve legitimate `0` and empty strings.

---

## 7. Repository Skills

Load the relevant skill body only when the task matches:

| Skill                        | Use for                                                       |
| ---------------------------- | ------------------------------------------------------------- |
| `create-module`              | New domain module                                             |
| `db-migration`               | Database/schema migrations                                    |
| `create-queue-worker`        | BullMQ worker changes                                         |
| `socket-events`              | Socket.IO event changes                                       |
| `docker-and-deployment`      | Deployment or container changes                               |
| `testing-workflow`           | Tests and final verification                                  |
| `backend-security-hardening` | Express/Drizzle validation, RBAC & cache hardening            |
| `token-efficient-workflow`   | Lean search, sliced module reads & targeted checks            |
| `bounded-debugging`          | Focused failure investigation                                 |
| `tenant-isolation-review`    | RLS, authorization and tenant security                        |
| `api-contract-review`        | Endpoint contracts and client compatibility                   |
| `billing-lifecycle-review`   | Refund settlement, invoice rendering and billing entitlements |
| `delivery-retry-review`      | Partial delivery, retries and worker recovery                 |

### Task-to-Skill Routing (Where Every Task Starts)

| Task type                         | Primary skill             | Additional skill only when relevant              |
| --------------------------------- | ------------------------- | ------------------------------------------------ |
| Backend feature module            | `create-module`           | `api-contract-review`, `tenant-isolation-review` |
| Permission / data-leak regression | `tenant-isolation-review` | `bounded-debugging`, `testing-workflow`          |
| Database / schema change          | `db-migration`            | `tenant-isolation-review`                        |
| Background worker / queue change  | `create-queue-worker`     | `testing-workflow`                               |
| Realtime / Socket.IO change       | `socket-events`           | `tenant-isolation-review`                        |
| API contract change               | `api-contract-review`     | `testing-workflow`                               |
| Any failing test or build         | `bounded-debugging`       | `testing-workflow`                               |

## New Tenant Table Checklist

Every new tenant-scoped table MUST satisfy:

1. `tenantId: uuid('tenantId').notNull().references(() => tenants.id, { onDelete: 'cascade' })`.
2. Composite `(tenantId, id)` unique index when referenced by child tables, and composite `(tenantId, <fk>)` foreign keys with column-targeted `ON DELETE SET NULL ("<col>")` for nullable tenant FKs.
3. Registered in topological order in `src/db/tenancy/tenant-tables.ts` (`TENANT_TABLES`).
4. Strict RLS enabled in its SQL migration (`ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `tenant_isolation_policy`, `platform_bypass_policy`, and `GRANT SELECT, INSERT, UPDATE, DELETE TO tenant_app_role, app_runtime, app_platform_role`).
5. Leading-`tenantId` composite indexes aligned to list queries (e.g. `(tenantId, status, createdAt)`).
6. Canonical actor columns (`createdByMemberId`, `updatedByMemberId` referencing `TenantMember(tenantId, id)`) and `timestamptz(3)` via `src/db/schema/_columns.ts`.
7. Audit logging for security/lifecycle mutations and tenant-isolation regression coverage in `test/`.
