# Authorization contracts

Tenant membership, RBAC, PBAC and platform staff authorization are separate checks.
The backend enforces them; browser permission hints never grant API access.

## Conditions and query scopes

- Conditions identify registered resource attributes and registered operators.
  Resource/action changes are validated with the final saved condition tree,
  including partial updates. Prototype-related path segments are rejected.
- An unresolved `actor.*` or `env.*` reference matches nothing, including with
  `$ne` and `$nin`. Missing departments therefore cannot grant access to
  unassigned records. Use `$isNull` or `$isNotNull` with `value: null` for deliberate
  null checks. A legacy empty allow object grants no access; `{ "always": true }`
  is the explicit unconditional form.
- Tenant policies evaluate by descending priority. Deny wins within a tier.
  A matching platform-scoped deny is enforced regardless of tenant priority.
  This rule applies to both record evaluation and SQL query filters.
- Invalid stored deny policies block access rather than disappearing from query
  filters. Invalid allows never widen access. SQL predicates coalesce unknown
  null comparisons to false so negation has the same meaning as record evaluation.
- Role and direct group policies both contribute coarse UI capabilities. Actual
  operations still evaluate the complete policy set and the target record.

The real PostgreSQL parity suite is `test/pbac-parity.test.ts`. It covers null and
missing values, nested rules, literal wildcard characters, malformed denies,
priority tiers and enforced platform denies.

## Cache generations

RBAC permission, tenant-module and PBAC policy keys include both a global and a
tenant generation from Redis. Invalidation replaces a generation with a random
nonce in constant time; it never scans the keyspace. Independent Redis commands
work across cluster hash slots. Old cached data expires normally.

Generation reads and writes fail closed if Redis is unavailable. A missing
generation receives a new nonce, preventing eviction from resurrecting a previous
cached grant. Tenant mutations invalidate their tenant; global catalogue and
platform-policy changes invalidate the global generation.

## Platform grantability

Staff creation, invitations, role reassignment, role permission changes, and
platform group role/policy attachment must not grant permissions the actor does
not hold. Group membership edits and removal of group restrictions receive the
same checks. Only a super administrator can assign a super-administrator role.
The existing mutation audit trail remains mandatory.

## Remaining foundation work

Tenant owner identity comes from the global system role code and scope, never an
editable role display name. Custom roles using a reserved code receive a distinct
custom identity when authorizing; they cannot satisfy owner checks or owner counts.

The organisation actor sets, hierarchy/assignment operators, wider module PBAC
rollout, permission-verb migration and universal record-level UI capabilities are
separate work in the implementation plan. These contracts do not claim those
modules or the wider strict-RLS rollout are complete.
