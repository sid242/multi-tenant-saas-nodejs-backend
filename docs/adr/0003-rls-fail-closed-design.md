# ADR 0003: Fail-Closed PostgreSQL RLS Design

- **Status**: Accepted
- **Context**: Shared multi-tenant databases must prevent cross-tenant reads/writes even when application code omits a `WHERE tenantId = ...` predicate.
- **Decision**: Every table in `TENANT_TABLES` enables `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` with `tenant_isolation_policy` comparing `"tenantId" = NULLIF(current_setting('app.tenant_id', true), '')::uuid`. Application pools connect as a `NOSUPERUSER NOBYPASSRLS` role (`app_ci_fixture` / `tenant_app_role`).
- **Consequences**: Unscoped queries or empty `app.tenant_id` fail closed with 0 rows / RLS check violation rather than leaking data.
