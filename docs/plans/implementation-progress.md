# Foundation implementation progress

Updated: 1 December 2026. Shared status for both repositories. The root
`IMPLEMENTATION_PLAN.md` defines acceptance criteria. Implemented code does not
mean every wave is complete.

| Wave                       | Status       | Implemented                                                                                                                                                                                                                                                         | Remaining                                                                                                      |
| -------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 0 — evidence               | In progress  | Isolated PostgreSQL/Redis fixtures and migration/security regressions                                                                                                                                                                                               | Deployed role/ingress evidence and production-like restore/release rehearsal                                   |
| 1 — security and isolation | In progress  | SSO ownership/identity, safe fetch/BFF boundaries, durable revocation, mandatory staff MFA, verified support approvals, PBAC hardening, trusted client IPs, socket-only tickets, stable SSO enforcement epoch, bounded password workers and database binding checks | Short transaction units, universal RLS, privacy fleet erasure/retention and remaining input/credential hygiene |
| 2 — data foundations       | Not complete | Additive security tables with explicit ownership                                                                                                                                                                                                                    | Legacy timestamp/actor/API transitions, member privacy and polymorphic ownership                               |
| 3 — organisation           | Not started  | Existing member metadata and groups only                                                                                                                                                                                                                            | Departments/shifts, member scopes, hierarchy, assignments, richer actor context and policy operators           |
| 4 — policy rollout         | Not complete | Hardened evaluator/compiler and reference module                                                                                                                                                                                                                    | Systematic list scoping, file visibility/sharing permissions and remaining module coverage                     |
| 5 — scale and operations   | Not complete | Existing operational scaffolding and additional security tests                                                                                                                                                                                                      | Queue/runtime/release hardening, quotas/pacing, isolation/coverage matrix and performance evidence             |
| 6 — frontend               | In progress  | Staff enrollment/recovery, support request page and owner consent, permission gates, workspace hydration guard and accessible shared select                                                                                                                         | Organisation UI, wider permission-aware actions and remaining form/component cleanup                           |
| 7 — documentation/release  | In progress  | Authorization/session contracts, migrations and OpenAPI for new security endpoints                                                                                                                                                                                  | Remaining ADRs, task acceptance evidence and release rehearsals                                                |

## Security continuation

| Plan item                | Implementation                                                                                                                                                                  | Status                                                                  |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| B1–B4                    | Durable user token versions, per-device session identity, atomic refresh consumption, DB-authoritative refresh revocation and live socket checks                                | Implemented                                                             |
| E2                       | Password-only staff login grants five-minute enrollment access; full access requires MFA; lockout and security endpoint limits                                                  | Core implemented; new-device alerts and staff IP policies remain        |
| E3–E4                    | Support tokens cannot authorize platform staff routes; one-hour durable staff sessions revoke on logout and security changes                                                    | Implemented                                                             |
| E5                       | TOTP counter consumption across challenges/actions and compare-and-swap recovery code consumption                                                                               | Implemented                                                             |
| R2                       | Permission-aware, MFA-stepped staff recovery with a hashed single-use emailed token, mandatory reset state and no plaintext password response                                   | Implemented                                                             |
| R3                       | Fresh grantability checks for staff, roles and platform group memberships/bindings                                                                                              | Implemented                                                             |
| E1 / H1                  | Stored staff or workspace-owner approvals, no self-declared consent or super-admin approval bypass, exact boundary binding, atomic consumption/session/start audit              | Core implemented; notifications and broader audit lifecycle work remain |
| IP-1 / F1 / M2 / N2 / D5 | Normalized IP/CIDR handling; API/SCIM ignore raw forwarding headers; BFF trusts only a configured edge chain                                                                    | Implemented; deployed topology acceptance remains                       |
| N4                       | Single-use 60-second socket tickets, encrypted server-side API credential, socket-only audience and underlying-session revalidation                                             | Implemented                                                             |
| C1–C4                    | Explicit null operators, missing values deny, platform-deny precedence, strict stored-tree validation, evaluator/SQL regressions and generation cache invalidation without SCAN | Implemented                                                             |
| C5                       | Immutable system role identity for owner authorization; renaming a custom role cannot grant OWNER access                                                                        | Implemented                                                             |
| C6                       | Own-property resolution and restricted date coercion                                                                                                                            | Partial; broader operators/actor expansion remain                       |
| 1.6                      | Database-maintained SSO enforcement epoch survives unrelated edits and legacy replica updates                                                                                   | Implemented                                                             |
| N1                       | Normalized BFF paths, resource allowlist, streamed body caps and cookie isolation                                                                                               | Implemented                                                             |
| B5                       | Bounded worker-thread hashing across authentication, recovery and file sharing; existing bcrypt credentials remain compatible; queue overflow fails with 503                    | Implemented                                                             |
| 1.3                      | Legacy member-role ownership backfill, required tenant ID, database binding checks for roles/policies/groups/members and immutable parent ownership; schema audit script/report | Implemented; broader RLS rollout remains separate                       |

## Paired frontend behavior

- Staff without an authenticator can only enroll using a separate restricted httpOnly cookie.
- Staff recovery clears the URL-fragment token, validates strong matching passwords and
  asks administrators for a reason and fresh MFA code.
- Support requests use a dedicated page. Quick entry defaults to read-only. Write scope
  and impersonation choices are hidden without permission.
- Workspace owners review consent in security settings; authorized operators review
  staff requests. Requesters cannot approve themselves.
- Browser JavaScript receives socket tickets, including reconnects. Expired customer
  credentials are refreshed server-side before ticket issuance.
- Workspace switching waits for hydration. Shared selects expose labelled combobox/
  listbox semantics and keyboard navigation with disabled-option handling.

Password hashing is configured with `PASSWORD_HASH_WORKERS`, `PASSWORD_HASH_MAX_QUEUE` and `PASSWORD_HASH_TIMEOUT_MS`. Busy/failed workers do not block the API event loop or silently bypass credential checks.

## Additive migrations and rollout

| Migration | Purpose                                                                           |
| --------- | --------------------------------------------------------------------------------- |
| 0068–0072 | Earlier SSO identity/domain and isolation continuation                            |
| 0073–0075 | User token versions, durable device/staff sessions and staff reset records        |
| 0076–0077 | Control-plane privileges and credential/status revocation triggers                |
| 0078–0079 | Approval records, bounds/approver constraints, privileges and approval permission |
| 0080–0081 | SSO enforcement timestamp, legacy backfill and transition-preserving trigger      |

Migrations 0082–0083 add tenant-binding validation and required member-role ownership. Missing ownership is inferred from existing parents; inconsistent populated ownership aborts migration instead of being silently rewritten. The backend schema inventory is in `docs/engineering/tenant-column-audit.md`.

Apply migrations before the backend release. Deploy the socket-ticket backend before
its dependent frontend; missing ticket endpoints fail closed. Legacy staff tokens need
a fresh login and MFA enrollment. Approval authority is granted to the system super-admin
role; other operators require explicit delegation. Super-admins cannot bypass approval.

`CLIENT_IP_TRUSTED_HOPS=0` disables BFF IP forwarding. Set the exact trusted suffix only
behind an ingress that appends the actual peer and cannot be bypassed. ALB examples
use one hop; additional proxies need topology review. Direct backend access defaults
to `TRUST_PROXY=0`; its restricted ALB example uses one. The nginx example overwrites
X-Forwarded-For and assumes nginx is the public edge.

## Verification

| Check                                                                | Latest result                                                                                                                                                                         |
| -------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend tests on isolated non-superuser PostgreSQL runtime and Redis | 708 passed, none skipped                                                                                                                                                              |
| Frontend formatting, strict types, lint and unit tests               | 381 tests across 68 files; no lint errors, existing warnings remain                                                                                                                   |
| Core paired browser journeys                                         | 12 passed; the new approval/socket journey passed separately after shared-select repair                                                                                               |
| Leads-enabled complete browser matrix                                | 14 passed, covering all browser test files                                                                                                                                            |
| Builds/schema checks                                                 | Frontend production build, backend build, Drizzle checks and OpenAPI generation passed; final staff and tenant browser smoke checks also passed against the backend production bundle |

Browser coverage includes staff/tenant login, MFA enrollment, recovery validation,
owner/viewer permissions, workspace switching/back, member import, live suspension,
support exit/expiry, separate owner consent and socket/HTTP separation. Fixtures are
synthetic and loopback-only. Live IdPs, external email, ingress and disaster recovery
remain environment acceptance checks.

## Next sequence

1. Finish security/isolation prerequisites without claiming blanket RLS is enabled.
2. Complete compatible legacy data/API migrations on populated fixtures.
3. Implement organisation modules and their permission-aware frontend pages.
4. Complete policy rollout, scale/operations, UI and release documentation acceptance.
