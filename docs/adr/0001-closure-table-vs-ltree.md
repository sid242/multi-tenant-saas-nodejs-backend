# ADR 0001: MemberHierarchy Closure Table vs PostgreSQL `ltree`

- **Status**: Accepted
- **Context**: Team-scoped PBAC (`$inTeamOf`) and reporting tree queries must work identically across primary and dedicated tenant PostgreSQL instances without requiring non-standard extension installs or string path rewriting on reparenting.
- **Decision**: Use an explicit `MemberHierarchy(tenantId, ancestorId, descendantId, depth)` closure table with composite `(tenantId, ancestorId)`/`(tenantId, descendantId)` foreign keys to `TenantMember`, plus a recursive CTE `rebuildTenantHierarchy` repair path.
- **Consequences**: Ancestor/descendant queries are single-index lookups (`O(1)` join), cycle detection is an exact `(ancestorId, descendantId)` check, and reparenting splices only the moved subtree.
