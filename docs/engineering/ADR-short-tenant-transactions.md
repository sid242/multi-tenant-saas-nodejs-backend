# Short tenant database work units

Status: implemented; fleet RLS rollout remains a separate acceptance gate.

## Decision

HTTP middleware establishes tenant identity and the database pool without opening
a transaction. When RLS is enabled for that context, `tenantDb()` and `req.db` expose
a lazy Drizzle executor. Awaiting a statement creates a transaction, switches to
`tenant_app_role`, sets the transaction-local tenant identity, executes the statement
and commits before resolving. SQL construction does not borrow a connection.

Multi-statement mutations use `withTenantTransaction` or the scoped executor's
`transaction` method. Repository calls inside that callback reuse the active executor.
Thrown errors roll back the unit. Transaction configuration is forwarded. An explicit
attempt to switch tenants inside an active context is rejected.

## Consequences

- HTTP streaming, response serialization and external waits do not reserve a pool slot.
- Separate awaited statements commit independently. Services that require atomicity
  must group those statements in one explicit transaction.
- Prepared execution, raw statements, subqueries and SQL aliases retain scoped behavior.
- Unbounded iterators and direct access to the underlying pool/session are rejected
  on the scoped handle. Use an explicit transaction for bounded streaming work.
- A failed query rejects before the handler sends success; response events no longer
  decide whether changes commit.
- The existing pilot configuration is preserved during this prerequisite change.
  Strict fleet policies and production defaults must follow the full execution-path audit.

## Evidence

`test/scoped-database.test.ts` covers reads without predicates, prepared/raw queries,
subqueries, aliases, read-only transactions, rollback, commit visibility, tenant-switch
rejection and twenty concurrent request waits with the ten-slot pool. The middleware
regression in `test/tenant-isolation.test.ts` verifies no open request transaction,
unfiltered cross-tenant denial and `req.db` scope retention.
