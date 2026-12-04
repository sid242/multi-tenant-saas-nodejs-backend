# Authorization Architecture

## 1. Enforcement Layers

Every tenant-scoped request passes through four sequential layers:

1. **Tenant Resolution (`requireTenant`)**: Resolves the active workspace (`x-tenant-id` header or slug), verifies active membership (`TenantMember.status === 'ACTIVE'`), and attaches `req.tenant` and `req.membership`.
2. **Kernel Row-Level Security (`withTenantTransaction`)**: Executes Drizzle queries inside a transaction with `SET LOCAL ROLE tenant_app_role` and `set_config('app.tenant_id', tenantId, true)`. All `TENANT_TABLES` enforce strict `tenant_isolation_policy` (`FORCE ROW SECURITY`).
3. **Role-Based Access Control (`requirePermission` / `requireAnyPermission`)**: Checks effective RBAC permission keys resolved from `TenantMemberRole` (respecting `validFrom`/`validTo` temporal windows) and `UserGroupRole`.
4. **Policy-Based Access Control (`requirePolicy` + `applyPolicyScope`)**:
   - **List queries**: `requirePolicy` populates `req.actorContext` (`buildActorContext`) and marks `requireAppliedPolicyScope`. The repository compiles active `allow`/`deny` policies into a Drizzle SQL `WHERE` clause (`pbacService.compileQueryScope`). Empty or unmapped clauses fail closed (`1 = 0`).
   - **Single-record operations**: `requirePolicy` evaluates the policy tree in memory (`evaluatePolicies`) against the target record (and on updates, against the proposed merged record).

## 2. Bypass & Precedence Rules

- **`OWNER` role**: Canonical system `OWNER` bypasses fine-grained PBAC policy scoping inside its own tenant, while still respecting RLS and tenant isolation.
- **Platform Support Sessions**: Verified via `SupportAccessApproval` and `PlatformSupportSession`. Confidential records (`isConfidential === true`) require `FULL_ADMIN` support scope. Every access is written to `PlatformAuditLog`.
- **Deny Precedence**: Matching `deny` policies always override `allow` policies. Missing/unresolved `actor.*` or `resource.*` values fail closed (`false`).

## 3. `ActorContext` & Caching

`buildActorContext(req)` (cached in Redis for 5 minutes under `pbac:actor_ctx:<tenantId>:<ver>:<memberId>`) provides:

- `userId`, `tenantId`, `memberId`, `roleKeys`, `groupIds`, `groupSlugs`
- `primaryDepartmentId`, `departmentIds` (primary + `MemberDataScope(DEPARTMENT)`)
- `shiftId`, `shiftIds` (primary + `MemberDataScope(SHIFT)`)
- `geoIds` (`MemberDataScope(GEO)` expanded via `geo.geo_entities` and intersected with `TenantGeoAccess`)
- `teamMemberIds` (`MemberHierarchy` subtree capped at `5,000`; `null` triggers the `$inTeamOf` SQL subquery)

Cache version `pbac:actor_ver:<tenantId>` is bumped on role, policy, group, hierarchy (`setManager`, `rebuildTenantHierarchy`, offboarding), and scope mutations.

## 4. Operator Reference

| Operator                     | Semantics                                                                   |
| ---------------------------- | --------------------------------------------------------------------------- |
| `$eq`, `$ne`                 | Equality / inequality                                                       |
| `$in`, `$nin`                | Membership / exclusion against array                                        |
| `$gt`, `$gte`, `$lt`, `$lte` | Ordered comparisons (numbers, ISO dates, strings)                           |
| `$contains`, `$startsWith`   | Substring / prefix match (`ESCAPE`d `LIKE`/`ILIKE`)                         |
| `$isNull`, `$isNotNull`      | Explicit null checks (`null` never matches `=`)                             |
| `$assignedTo`                | Active `EntityAssignment` row (`unassignedAt IS NULL`) for `actor.memberId` |
| `$inTeamOf`                  | Equals `actor.memberId` or any descendant in `MemberHierarchy`              |

## 5. Policy Templates (`POST /policies/from-template`)

Templates expand into standard `Policy` rows so evaluation remains single-path:

- `OWN`: `resource.createdByMemberId $eq actor.memberId`
- `ASSIGNED`: `resource.assignedMemberId $eq actor.memberId` OR `resource.id $assignedTo <entityType>`
- `OWN_OR_ASSIGNED`: `OWN` OR `ASSIGNED`
- `TEAM`: `resource.assignedMemberId $inTeamOf actor.memberId`
- `DEPARTMENT`: `resource.departmentId $in actor.departmentIds`
- `SHIFT`: `resource.shiftId $in actor.shiftIds`
- `GEO`: `resource.regionId $in actor.geoIds`
- `DEPARTMENT_AND_SHIFT`: `DEPARTMENT` AND `SHIFT`
- `ALL`: `resource.tenantId $eq actor.tenantId`

## 6. Adding a Protected Resource

1. Define the table following the New Tenant Table Checklist (`AGENTS.md`), including `createdByMemberId`, `updatedByMemberId`, and optional org/geo columns (`departmentId`, `shiftId`, `stateGeoId`, `districtGeoId`).
2. Register the resource, actions, and attributes in `src/modules/pbac/pbac.registry.ts`.
3. Add `requirePolicy({ resource, action })` on list routes and `requirePolicy({ resource, action, getTargetResource })` on single-record routes.
4. Apply `pbacService.compileQueryScope` + `applyPolicyScope` to list queries and add parity tests in `test/`.
