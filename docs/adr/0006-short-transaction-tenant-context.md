# ADR 0006: Short-Transaction Tenant Context (`withTenantTransaction`)

- **Status**: Accepted
- **Context**: Holding a PostgreSQL transaction open for the entire HTTP request lifecycle exhausts connection pools under slow downstream I/O or idle handlers.
- **Decision**: `requireTenant` resolves tenant metadata without opening a long-lived DB transaction. Database operations execute inside short `withTenantTransaction(tenantId, ...)` scopes that set `LOCAL ROLE tenant_app_role` and `app.tenant_id` only for the duration of the query/unit of work.
- **Consequences**: High pool concurrency with strict kernel-level RLS isolation on every query.
