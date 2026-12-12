---
name: tenant-isolation-review
description: Review or implement backend tenant isolation, RBAC/PBAC, RLS, support access, scoped database queries, or cross-tenant security regressions.
---

# Tenant isolation review

Read docs/AUTHORIZATION.md and applicable sections of .agents/rules/security-and-auth.md, .agents/rules/database-drizzle.md and docs/adr/0006-short-transaction-tenant-context.md. For migrations use db-migration as well. Verify current implementation rather than relying on examples.

- Trace the exact route mount, authentication, tenant resolution, effective membership, RBAC and PBAC, controller, service and repository. Separate platform staff and customer paths; never trust client-provided tenant IDs or role claims without server verification.
- Use the existing short withTenantTransaction / tenantDb path; verify transaction-local role and tenant setting, strict fail-closed RLS and no unintended privileged fallback. Do not hold transactions over network calls. Check same-tenant foreign keys, actor IDs, tenant-leading indexes and tenant registry/migration coverage when schema changes.
- For PBAC lists verify applied query scope; unmapped or missing values deny. For single-record reads/writes evaluate the target and proposed merged resource as applicable. Preserve deny precedence, narrowly scoped OWNER behavior, verified support approvals and audit trail.
- Check tenant-scoped Redis keys, cache invalidation on role/policy/scope changes, worker tenant context and socket room membership only where impacted. Do not expose sensitive data in projections or logs.
- Add or run focused positive and negative tests: authorized same-tenant access; other tenant's identifier; missing/revoked membership or permission; denied policy; platform vs customer actor; missing tenant context; mutation and list leakage as relevant. Use disposable local/test data; never run production or destructive migration/seed commands without authorization.
- Finish with explicit enforcement points, regression evidence and any untested dependencies. Escalate unresolved isolation risks rather than loosening checks.
