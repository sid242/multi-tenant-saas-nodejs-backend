# Node.js Scalable Foundation — AI Agent Instructions

This repository is a production-ready, scalable Node.js & TypeScript backend foundation built with **Express**, **PostgreSQL (Drizzle ORM)**, **Redis**, **BullMQ**, **Socket.IO**, and **AWS S3 / SES**, containerized and architected for independent horizontal scaling on AWS ECS Fargate.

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

## 2. Directory Structure & Layering

```
node-scalable-foundation/
├── .agents/                      # Antigravity AI Customizations (Rules & Skills)
├── deploy/                       # AWS ECS Fargate task definitions (api, worker)
├── drizzle/                      # Generated SQL migration files (Drizzle Kit)
├── nginx/                        # Local load balancer & reverse proxy config
├── src/
│   ├── app.ts                    # Express app initialization, middleware stack
│   ├── server.ts                 # API HTTP & WebSocket server entrypoint
│   ├── worker.ts                 # Background worker process entrypoint
│   ├── routes.ts                 # Central /api/v1 router aggregation
│   ├── types/                    # Express global type augmentations (Request)
│   │   └── express.d.ts
│   ├── config/                   # Environment (Zod), DB, Redis, Pino Logger
│   │   ├── env.ts                # Strict environment variable validation
│   │   ├── db.ts                 # Drizzle Postgres client & pool
│   │   ├── redis.ts              # ioredis client factory & lifecycle management
│   │   └── logger.ts             # Structured JSON Pino logger with redactions
│   ├── db/                       # Database schema & migration runner
│   │   ├── migrate.ts            # Drizzle migration executor
│   │   ├── tenancy/              # Tenant tables registry (39 tables) & RLS context
│   │   └── schema/               # Domain-specific Drizzle schema definitions (15 domain folders)
│   │       ├── access/           # Roles, permissions, user groups & bindings
│   │       ├── analytics/        # Usage events, daily metrics, report definitions
│   │       ├── audit/            # Tenant and operator audit logs & retention policies
│   │       ├── billing/          # Plans, subscriptions, invoices, payments, refunds
│   │       ├── content/          # Files, file folders, versions, and shares
│   │       ├── crm/              # Leads, pipeline stages, status tracking
│   │       ├── developers/       # API keys, webhooks, delivery logs, outbox events
│   │       ├── identity/         # Users, sessions, verification tokens
│   │       ├── location/         # Addresses and geographical entities
│   │       ├── notifications/    # Email templates, versions, message logs, suppressions
│   │       ├── onboarding/       # Onboarding progress and checklists
│   │       ├── platform/         # Platform staff, roles, and support sessions
│   │       ├── privacy/          # Consent records, data export jobs and artifacts
│   │       ├── system/           # Announcements, changelog, feature flags, maintenance
│   │       ├── tenancy/          # Tenants, branding, members, invitations, settings
│   │       ├── enums.ts          # Shared PostgreSQL enums
│   │       └── index.ts          # Unified schema exports (extensionless)
│   ├── docs/                     # OpenAPI 3.0 specs & Swagger UI (/docs)
│   │   ├── index.ts              # Swagger UI router & /openapi.json endpoint
│   │   ├── openapi.ts            # Root OpenAPI document generator & aggregator
│   │   ├── helpers.ts            # Security schemes & response envelope helpers
│   │   └── routes/               # Modular OpenAPI route specifications
│   │       ├── health.docs.ts
│   │       ├── auth.docs.ts
│   │       ├── users.docs.ts
│   │       └── files.docs.ts
│   ├── lib/                      # Core utility libraries
│   │   ├── async-handler.ts      # Express async route wrapper
│   │   ├── cache.ts              # Redis cache-aside with mutex/stampede lock
│   │   ├── errors.ts             # AppError subclass hierarchy
│   │   ├── mailer.ts             # AWS SES v2 client wrapper
│   │   ├── responses.ts          # AppResponse standard JSON formatter
│   │   ├── s3.ts                 # AWS S3 presigned POST & GET generator
│   │   └── utils.ts              # Generic helper utilities
│   ├── middleware/               # Express middleware
│   │   ├── auth.ts               # JWT authentication & RBAC guards
│   │   ├── platform.ts           # Platform staff authentication & canonical RBAC guards
│   │   ├── tenant.ts             # Tenant resolution, RLS pilot enforcement & membership guards
│   │   ├── error.ts              # Centralized error handler & 404 handler
│   │   ├── http-logger.ts        # Pino HTTP logger with request ID propagation
│   │   ├── rate-limit.ts         # Redis-backed rate limiters (fail-closed for auth)
│   │   └── validate.ts           # Zod request validation middleware
│   ├── modules/                  # Domain-driven feature modules (31 active modules)
│   │   ├── addresses/            # Address management
│   │   ├── analytics/            # Usage metrics and reporting
│   │   ├── announcements/        # System announcements & dismissals
│   │   ├── audit/                # Tenant audit logging & policies
│   │   ├── auth/                 # Authentication, JWT, refresh tokens
│   │   ├── billing/              # Invoices, subscriptions, payments
│   │   ├── developers/           # API keys, webhooks, outbox events
│   │   ├── email-templates/      # Email templates, preview, bounce webhook
│   │   ├── feature-flags/        # Dynamic feature flags & rules
│   │   ├── files/                # S3 uploads, downloads, ClamAV scanning
│   │   ├── geo/                  # Geolocation and boundaries
│   │   ├── groups/               # User groups and team assignments
│   │   ├── health/               # /health/live, /health/ready probes
│   │   ├── internal/             # Internal platform utilities
│   │   ├── invitations/          # Tenant member invitations
│   │   ├── leads/                # CRM leads management
│   │   ├── maintenance/          # Maintenance schedules & status
│   │   ├── notifications/        # User notifications & alerts
│   │   ├── onboarding/           # Tenant onboarding flow
│   │   ├── optional-modules/     # Tenant optional module toggles
│   │   ├── pbac/                 # Policy-based access control engine
│   │   ├── platform/             # Platform staff, operations & backoffice
│   │   ├── policies/             # Tenant security & compliance policies
│   │   ├── privacy/              # GDPR data exports & consent records
│   │   ├── rbac/                 # Roles and permissions registry
│   │   ├── scim/                 # SCIM 2.0 provisioning & tokens
│   │   ├── search/               # Cross-entity search queries
│   │   ├── sso/                  # SAML / OIDC enterprise single sign-on
│   │   ├── support/              # Support tickets & support sessions
│   │   ├── tenants/              # Workspaces, branding, membership
│   │   └── users/                # User profile & administration
│   ├── observability/            # Prometheus metrics (/metrics)
│   ├── queues/                   # BullMQ queue definitions & workers
│   │   ├── index.ts              # Queue definitions (email, file, maintenance)
│   │   ├── bull-board.ts         # Admin dashboard router
│   │   └── workers/              # Job processors & cron schedulers
│   └── sockets/                  # Real-time WebSockets (Socket.IO + Redis adapter)
│       ├── index.ts              # Socket.IO server, JWT handshake, room handlers
│       └── emitter.ts            # Redis emitter for worker -> client notifications
└── test/                         # Unit & integration tests (tsx --test)
```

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

Before submitting or rolling out any backend or frontend modification:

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
   - Backend: `npm run typecheck` and `npm run build` pass with 0 errors.
   - Frontend: `npm run typecheck`, `npm run lint:hrefs`, and `npm test` pass with 0 errors.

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

## New Tenant Table Checklist

Every new tenant-scoped table MUST satisfy:

1. `tenantId: uuid('tenantId').notNull().references(() => tenants.id, { onDelete: 'cascade' })`.
2. Composite `(tenantId, id)` unique index when referenced by child tables, and composite `(tenantId, <fk>)` foreign keys with column-targeted `ON DELETE SET NULL ("<col>")` for nullable tenant FKs.
3. Registered in topological order in `src/db/tenancy/tenant-tables.ts` (`TENANT_TABLES`).
4. Strict RLS enabled in its SQL migration (`ENABLE ROW LEVEL SECURITY`, `FORCE ROW LEVEL SECURITY`, `tenant_isolation_policy`, `platform_bypass_policy`, and `GRANT SELECT, INSERT, UPDATE, DELETE TO tenant_app_role, app_runtime, app_platform_role`).
5. Leading-`tenantId` composite indexes aligned to list queries (e.g. `(tenantId, status, createdAt)`).
6. Canonical actor columns (`createdByMemberId`, `updatedByMemberId` referencing `TenantMember(tenantId, id)`) and `timestamptz(3)` via `src/db/schema/_columns.ts`.
7. Audit logging for security/lifecycle mutations and tenant-isolation regression coverage in `test/`.
