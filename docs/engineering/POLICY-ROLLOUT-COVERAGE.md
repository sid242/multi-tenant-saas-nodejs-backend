# Wave 4 policy rollout coverage

Updated: 4 December 2026. This inventory distinguishes implemented scopes from
remaining rollout work. It does not mark Wave 4 complete.

| Resource                   | Implemented HTTP/database behavior                                                                                                                                                 | Acceptance evidence                                                             |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Leads                      | Canonical member actors, structured organization/geo scopes, separate reassignment/confidentiality, proposed-record checks, optimistic version checks                              | Existing lead suites and data-foundations regressions                           |
| Files/folders              | SQL lists/counts/search/storage, target/proposed checks, separate create/update/share, row flags, scoped SSE                                                                       | Eight file rollout regressions on shared and separately routed file databases   |
| Groups                     | SQL lists/counts/search, nested routes, proposed organization changes, independent role/policy/member action flags                                                                 | Group/address rollout fixture                                                   |
| Member/workspace addresses | Dedicated member-address RBAC, SQL list/detail/default handling, proposed scope, personal-address ownership                                                                        | Group/address fixture and member-address privacy suite                          |
| Notifications              | Existing intrinsic recipient ownership on list/count/mutations                                                                                                                     | Data-foundations recipient-isolation regression; no broader tenant PBAC claim   |
| Reports                    | Scoped definitions/run history, source RBAC, file-source policy, generation-bound requester downloads, no internal storage/auth fields in history                                  | Report rollout fixture and controlled-form owner/viewer browser checks          |
| Email templates/versions   | SQL lists/counts/search, inherited version scope, proposed edits with transactional snapshot rollback, send/rollback gates                                                         | Email rollout fixture and direct-create viewer browser denial                   |
| WhatsApp templates         | SQL list/count/detail, proposed edits, organization tags, submit/sync separation, action flags                                                                                     | WhatsApp rollout fixture and four template UI regressions; Meta not invoked     |
| WhatsApp campaigns         | SQL lists/detail/mutations, inherited recipient reads/summaries, tenant-consistent template/contact parents, source-template RBAC                                                  | WhatsApp rollout fixture and four campaign UI regressions; sending not invoked  |
| Activity                   | Immutable actor and organization snapshots; scoped feed and overview recent events                                                                                                 | Actor dual-write and activity/overview SQL regressions                          |
| Usage rollups              | SQL scope by meter/unit; distinct usage:create RBAC and create policy                                                                                                              | Usage/overview regression, including denial of writes with read-only permission |
| Analytics overview         | Tenant-level overview authorization, independently scoped file/activity sources, no HTTP reuse of tenant-wide cached results                                                       | Two-actor overview regression with a deliberately broader cached payload        |
| WhatsApp inbox/messages    | Conversation SQL scope protects inbox/history/standalone endpoints, independent reply/assignment checks, proposed organization scope, immutable creator, invalidation-only sockets | Conversation/message regressions and inbox permission UI tests                  |
| WhatsApp usage             | Same predicates for records and currency/category summaries; unprivileged records require a visible provider message and parent conversation                                       | Usage/list/aggregate regressions                                                |
| WhatsApp accounts/phones   | Scoped account/phone reads, separate create/update, exact linked credentials, atomic actor/account-bound onboarding state, transactional phone changes, independent read responses | Account/nonce/actor regressions; owner/viewer Chrome journeys                   |
| WhatsApp contacts/consents | Creator/department/shift SQL scope, bounded literal search, trusted creation, parent-scoped consent action, atomic upserts, creator preservation and write-only acknowledgement    | Contact creation/scope/deny/no-scope/opt-out/cross-tenant consent regressions   |

Tests through migration `0104` cover real PostgreSQL with a non-superuser runtime
and local Redis: 810 backend tests passed without failures/skips. Frontend checks
passed 435 tests across 78 files. Fourteen foundation browser journeys passed
against the production frontend, including owner/viewer WhatsApp phone settings.
Migrations through `0103` were rehearsed from scratch; `0104` also applied to
populated disposable fixtures. Dedicated database evidence currently covers
eight file tests, not every row of this inventory. Real Meta delivery was not invoked.

## Remaining rollout

- WhatsApp attachment workflows and their parent visibility/integrity acceptance.
- Email delivery logs and suppressions: currently separate from template scope.
- Remaining tenant record APIs, including developers, support/onboarding, chat,
  member/invitation administration and security/configuration resources. Existing
  RBAC, RLS and intrinsic participant checks are not blanket PBAC acceptance.
- Complete per-module allow-own/deny-other/team, department AND shift, geo where
  applicable, deny precedence, no-scope, cross-tenant and list/count/export
  agreement tests on both shared and dedicated routing.
- Deployed ingress, real provider/storage workflows and release acceptance.

## Compatibility boundaries

Legacy actor columns remain dual-written. Legacy TenantMember department/region
labels remain unchanged and do not grant structured access. Historical unknown
activity organization tags are not inferred from current membership. Primary
support approvals intentionally retain remote member references because their
target members may reside in a dedicated database.

UsageDaily is a tenant/meter aggregate and cannot truthfully support individual
actor ownership. Policies for it use tenantId, meter and unit. No scope column is
invented from an aggregate total.
