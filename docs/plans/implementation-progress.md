# Foundation implementation progress

Updated: 3 December 2026. Shared status for both repositories. The root
`IMPLEMENTATION_PLAN.md` defines acceptance criteria. Implemented code does not
mean every wave is complete.

| Wave                       | Status       | Implemented                                                                                                                                                                                                                                                                                                                                                                                                                                                 | Remaining                                                                                                 |
| -------------------------- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 0 — evidence               | In progress  | Isolated PostgreSQL/Redis fixtures and migration/security regressions                                                                                                                                                                                                                                                                                                                                                                                       | Deployed role/ingress evidence and production-like restore/release rehearsal                              |
| 1 — security and isolation | Implemented  | SSO ownership/identity, safe fetch/BFF boundaries, durable revocation, mandatory staff MFA, verified support approvals, PBAC hardening, trusted client IPs, socket-only tickets, stable SSO enforcement epoch, bounded password workers, database binding checks, fleet privacy erasure/retention, strict fleet RLS, hardened surface/metrics/docs/queues, scoped API keys/webhooks, share/upload/OTP/sanitizer/LIKE hygiene and tenant-scoped repositories | Deployed environment rehearsal tracked under Wave 0 / Wave 7                                              |
| 2 — data foundations       | In progress  | Additive security tables with explicit ownership, all `timestamptz(3)` columns with UTC session & ESLint guard (`0086`), additive member-actor composite FKs/backfills/dual-writes (`0087`), `Address` `userId`/`memberId` cascade FKs & `LocalityKind` enum, explicit FK `onDelete` actions & `Tenant` CHECKs                                                                                                                                              | Remaining duplicate/unused-column cleanup, legacy column contract drops and chat composite FK schema sync |
| 3 — organisation           | Implemented  | Departments, shifts, member data scopes, tenant geo access, reporting hierarchy closure & offboard reparenting, entity assignments, richer PBAC `ActorContext` (Redis versioned cache + geo expansion), `$assignedTo`/`$inTeamOf` operators, policy templates (`POST /policies/from-template`), `GET /me/capabilities`, and paired org/hierarchy/PBAC UI                                                                                                    | Broader module scope rollout tracked under Wave 4                                                         |
| 4 — policy rollout         | Not complete | Hardened evaluator/compiler and reference module                                                                                                                                                                                                                                                                                                                                                                                                            | Systematic list scoping, file visibility/sharing permissions and remaining module coverage                |
| 5 — scale and operations   | Not complete | Existing operational scaffolding and additional security tests                                                                                                                                                                                                                                                                                                                                                                                              | Queue/runtime/release hardening, quotas/pacing, isolation/coverage matrix and performance evidence        |
| 6 — frontend               | In progress  | Staff enrollment/recovery, support request page and owner consent, permission gates, workspace hydration guard, accessible shared select, `R8` audit-verify proxy & external link `noopener noreferrer`, `N5` capabilities-backed `useCan`/`<Can>` + fail-closed sidebar + leads PBAC gating, and `features/org` & `features/hierarchy` pages (`Task 8`)                                                                                                    | Remaining form/component cleanup and wider policy/admin screens                                           |
| 7 — documentation/release  | In progress  | Authorization/session contracts, migrations and OpenAPI for new security endpoints                                                                                                                                                                                                                                                                                                                                                                          | Remaining ADRs, task acceptance evidence and release rehearsals                                           |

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
| Backend tests on isolated non-superuser PostgreSQL runtime and Redis | 709 passed, none skipped (previous published baseline)                                                                                                                                |
| Frontend formatting, strict types, lint and unit tests               | 382 tests across 68 files (previous published baseline); no lint errors, existing warnings remain                                                                                     |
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

## 2 December continuation — implementation in progress

The consolidated root plan contains **105 task headings** across eight waves. This is
the total scope, not a count of outstanding tasks. A reliable completion percentage
requires task-by-task acceptance evidence; none of the eight waves is yet fully accepted.
Older four-phase plans describe the earlier baseline, not completion of the expanded plan.

| Item                           | Current result                                                                                                                                                                                                                                       | Remaining acceptance                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1.5: short tenant transactions | HTTP middleware holds context only. Awaited Drizzle queries use short RLS transactions; explicit transactions retain atomic writes and configuration. `req.db` retains the scoped executor.                                                          | Full-suite and final paired-browser validation for this revision.          |
| 1.4: policy scope application  | Shared `applyPolicyScope` helper and a pre-response guard protect list handlers. Leads consumes the helper; non-owner updates reject absent actor context.                                                                                           | Broader module rollout remains Wave 4.                                     |
| Isolation regression coverage  | Real PostgreSQL tests cover unfiltered tenant reads, cross-tenant writes, rollback, commit visibility, prepared/raw queries, subqueries, read-only mode and pool reuse. HTTP guard tests block missing or mismatched scoping before sending records. | Full shared/dedicated matrix and universal RLS acceptance remain separate. |

Applications have not been started for final browser acceptance during this continuation.
That verification follows implementation, as requested. Production ingress, provider and
restore acceptance require the corresponding staging environment; local fixtures do not
prove those deployment properties.

### SCIM routing continuation

SCIM credentials now use one primary registry for creation, lookup, listing, rotation, revocation and usage updates, independently of the active tenant database context. Provisioning checks workspace availability and uses short RLS transactions on its configured database. Unknown workspaces and unconfigured dedicated databases fail closed. A bounded, idempotent legacy backfill preserves central revocations, imports legacy revocations and rejects identity/hash conflicts. The rollout guide requires a token-management freeze and drained old replicas during transfer. Registry and backfill regression tests pass; real dedicated-provider browser acceptance and production transfer remain open. See backend `docs/engineering/SCIM-TOKEN-REGISTRY-ROLLOUT.md`.

### Latest continuation verification

- Backend full isolated suite: **721 passed, 0 failed, 0 skipped**. Type checking and lint passed.
- Frontend latest quality check: **409 tests across 73 files**, with formatting, types and lint passed before the documentation-only SCIM status update.
- Registry regressions verify dedicated-context management, rotation invalidation, revocation, cross-tenant denial, idempotent transfer, missing-row copying and conflict rejection.
- Unknown-workspace worker jobs reject routing rather than reaching shared files.
- No final local application/browser acceptance has been run for this continuation; the remaining waves are still open.

### Member address privacy — I3

- Added separate `member-addresses:read` and `member-addresses:update` permissions.
  `members:read` / `members:update` alone no longer expose or mutate private addresses.
- Migration `0084_member_address_privacy` registers the permissions and grants them
  only to canonical global system OWNER/ADMIN roles. Custom roles need explicit grants.
- Every member-address API route checks the dedicated permission. Personal `/me`
  and workspace address permissions retain their separate contracts.
- The team drawer only offers address navigation to authorized readers. Member
  addresses now have a dedicated page, with mutation controls gated independently.
- The real HTTP regression verifies directory-only denial, authorized reading and
  read-only mutation denial. Frontend check passed 409 tests. The full backend suite passed 722 tests, and both production builds passed for the member-address page. Workspace address controls also now respect separate write/delete permissions; the final frontend checks cover that follow-up.

Deploy migration 0084 and the backend before enabling the dependent frontend route.
Allow existing authorization caches to expire or invalidate them during deployment;
custom-role grants are an explicit administrator decision. Final browser acceptance
and the remaining foundation waves remain open.

### Wave 1 — retention batching and object inventory

- Legal-held workspaces are excluded in SQL before each 500-row limit for webhook
  delivery, notification and email retention. Batches are ordered deterministically.
- Expired export links are cleared once; retained object keys remain available for
  the pending object-erasure workflow. The sweep no longer discards the storage
  inventory before deleting the actual object.
- Workspace legal holds and user membership in a held workspace exclude export
  link expiry. Dry-run makes no changes.
- A PostgreSQL regression covers 501 held rows preceding an eligible record,
  dry-run behavior, user/workspace holds and preservation of file keys.

Wave 1 remains open: remaining credential, input, upload, repository-scoping and
surface-hardening acceptance criteria still require implementation and full-suite
verification. This update records completion of the fleet privacy erasure/retention and
strict fleet RLS increments, not completion of the entire wave.

Retention correction verification: **723 backend tests passed, none skipped**; backend types, lint (existing warnings, no errors) and production build passed. Frontend changes in this increment are documentation only.

### Wave 1 — fleet privacy erasure and strict fleet RLS (H4, 1.1, 1.2)

- **Fleet privacy erasure & retention (`H4`)**: Dedicated-database memberships and tenants are discovered and scrubbed on account erasure and tenant purge; `File.key`, `FileVersion.key`, `ChatMessageAttachment.storageKey`, and `DataExportRequest.fileKey` S3 objects are removed strictly before clearing metadata; `pg_advisory_xact_lock` serializes account erasure, tenant purges, legal hold placement, and expired export object erasure; dedicated DB retention sweeps (`webhookDeliveries` > 30d, `emailMessages` > 90d) and scheduled export object erasure skip held workspaces.
- **Strict fleet RLS & production defaults (`1.1`, `1.2`)**: Migration `0085_strict_fleet_rls` enforces strict `tenant_isolation_policy` (`FORCE ROW SECURITY`) + `platform_bypass_policy` across all 57 `TENANT_TABLES` (including `RolePermission` / `UserGroupRole` parent joins and `tenant_id` tables), drops fail-open policies on `PRIMARY_ONLY_TABLES`, grants missing `app_platform_role` table privileges, and `isRlsPilotEnabled` defaults RLS on in production while ignoring pilot headers (retaining audited `metadata.enforceRls === false` kill switch).
- **Targeted verification**: `npm run db:check`, `npm run typecheck`, fresh `0000..0085` migration on `app_test` (`app_ci_fixture` non-superuser role), and `test/privacy-system-context.test.ts` + `test/tenant-isolation.test.ts` passed (**19/19 passed, 0 failed**).

### Wave 1 — surface, credential, upload and scoping completion

- **App surface, metrics, docs, queues & CORS (`K1`, `K2`, `K3`, `G4`)**: `helmet()` runs before `/health`, `/metrics`, `/internal`, `/docs`, and `/admin/queues`; `express.json` `rawBody` buffering is restricted to webhook prefixes; `/metrics` enforces internal/metrics bearer secrets (including `INTERNAL_API_SECRET_PREVIOUS` rotation) or platform staff `system_health:read`; `/docs` is disabled in production; `/admin/queues` uses `requirePlatformAuth` + `maintenance:manage` instead of shared Basic Auth; `dynamicCorsOrigin` rejects invalid protocols and plain HTTP in production outside static allowlists.
- **API keys, webhooks & rate limiting (`F2`, `F4`, `F5`)**: `API_KEY_SCOPES` allowlist + caller grantability checks prevent wildcard/unheld scope escalation; `createApiKey`/`rotateApiKey` resolve both `User.id` and `TenantMember.id` cleanly; `requireApiKey` uses Lua atomic `incrementFixedWindow`, 30s Redis caches invalidated on revocation/rotation/tenant updates, and throttled `updateApiKeyUsage`; `createWebhookEndpointDto` enforces HTTPS in production; `webhook.worker.ts` uses `safeFetch(..., { redirect: 'manual' })` and fails 3xx redirects without following them.
- **Public file shares, chat attachments, HTML sanitizer, LIKE escaping & WhatsApp OTP (`R4`, `R11`, `R14`, `G2`, `G3`)**: `accessShare` adds route rate limiting (`shareAccessLimiter`), 5-attempt Redis lockouts, uniform non-enumeration errors, atomic `consumeShareDownloadSlot` before URL issuance, and `FILE_SHARE.ACCESSED` audit events; chat attachments validate `CHAT_ALLOWED_MIME_TYPES`/25 MB caps, bind `sendMessage` to short-lived Redis presign grants, verify channel attachment existence on download, and force `attachment` disposition for non-images; `sanitizeHtmlContent` uses `sanitize-html` allowlists at save and test-send; `escapeLike` prevents `%`/`_`/`\` wildcard injection across `search` and `leads`; `whatsapp-otp.service.ts` enforces per-IP and daily limits via `incrementFixedWindow`.
- **Repository scoping, tenant context cache & atomic invitations (`R6`, `1.7`, `D7`)**: Cross-tenant `updateTenantMemberMetadata`, `updateTenantMemberStatus`, `removeRoleFromMember`, `deleteRole`, `filesRepo.findAll`, `updateApiKeyUsage`, and `addressRepo.updateAddress`/`softDeleteAddress` enforce tenant/owner scope; `resolveTenantContext` caches tenant lookups with 30s TTL invalidated on tenant updates; `executeAcceptanceTransaction` atomically consumes `PENDING` invitations before creating memberships.
- **Wave 1 full verification**: Backend `npm run typecheck`, `npm run db:check`, `npm run lint` (0 errors), `npm run build`, and full `npm test` on isolated non-superuser `app_test` PostgreSQL + Redis passed (**743 tests across 122 suites: 743 passed, 0 failed, 0 skipped**). Frontend `npm run check` verifies formatting, strict types, ESLint, and **409 unit tests across 73 files**.

### Wave 2 — data foundations (`J1`, `L1`, `J5`, `J7`, `I4` expand phase)

- **UTC timestamps & ESLint guard (`J1`)**: Primary (`src/config/db.ts`) and dedicated (`src/db/tenancy/tenant-db.ts`) Postgres connections enforce `TimeZone = 'UTC'`; all schema files use `_columns.ts` (`timestamptz(3)`), `eslint.config.js` bans raw `timestamp()` imports in `src/db/schema/**/*.ts`, and migration `0086_timestamptz_columns` converts all legacy `timestamp without time zone` columns using `AT TIME ZONE 'UTC'` (dropping/recreating dependent session revocation triggers cleanly).
- **Additive member-actor FKs & address/enum integrity (`L1`, `I4`, `J5`, `J7`)**: Migration `0087_wave2_data_foundations` adds `TenantMember(tenantId, id)` unique index, additive `*MemberId`/`createdByStaffId` columns with column-targeted `ON DELETE SET NULL ("<col>")` composite FKs and backfills across `Lead`, `Policy`, `FileFolder`, `File`, `FileShare`, `FileVersion`, `EmailTemplate`, `EmailTemplateVersion`, `UserGroup`, `ReportDefinition`, `TenantAuditPolicy`, `WhatsAppConversation`, `WhatsAppCampaign`, and `WhatsAppTemplate`; dual-writes `leads.repository.ts` and `addresses.repository.ts`; adds `Address.userId`/`Address.memberId` cascade FKs and `LocalityKind` enum (`CITY`, `VILLAGE`); adds explicit `onDelete` actions (`TenantInvitation.roleId`, `TenantLegalHold`) and `Tenant` `databaseMode`/`urlStyle` CHECK constraints.
- **Wave 2 verification**: Backend `npm run typecheck`, `npm run db:check`, `npm run lint` (0 errors), `npm run build`, and full `npm test` passed (**745 tests across 122 suites: 745 passed, 0 failed, 0 skipped**).

### Wave 3 — organisation (`2.1–2.3`, `3.1`, `4.1`, `5.1–5.3`, `I1`) & paired Wave 6 (`R8`, `N5`, `Task 8`)

- **Schema & strict RLS (`2.1`, `2.2`, `3.1`, `4.1`, `I1`)**: Migration `0088_org_hierarchy_assignments` adds `MemberScopeDimension` enum, `Department`, `Shift`, `MemberDataScope`, `TenantGeoAccess`, `MemberHierarchy`, and `EntityAssignment` with composite tenant FKs, column-targeted `ON DELETE SET NULL ("<col>")`, `TenantMember.primaryDepartmentId`/`shiftId` FKs, strict `tenant_isolation_policy` (`FORCE ROW SECURITY`) + `platform_bypass_policy`, and idempotent backfills for legacy `TenantMember.department` and `managerMemberId` closure rows. All 6 tables registered in topological order in `TENANT_TABLES`.
- **Org, hierarchy & assignments modules (`2.3`, `3.1`, `4.1`)**: Implemented `src/modules/org/` CRUD & scope APIs (`departments:*`, `shifts:*`, `member-scopes:*`, `hierarchy:*` permissions), `hierarchy.service.ts` (`setManager` with cycle rejection and Cartesian closure splicing, `reparentDirectReportsOnOffboard`, `rebuildTenantHierarchy`, and BullMQ `rebuild-member-hierarchy` maintenance job), and `assignments.service.ts` (`assignEntity`, `unassignEntity`, `reassignAllEntities`).
- **PBAC actor context, operators, templates & capabilities (`5.1`, `5.2`, `5.3`, `N5`)**: Implemented `buildActorContext` with 5-minute versioned Redis cache (`pbac:actor_ver:<tenantId>`) and primary `geo.geo_entities` descendant expansion, added `$assignedTo` and `$inTeamOf` (with inline array + >5,000 SQL subquery fallback), added `POST /policies/from-template` (`OWN`, `ASSIGNED`, `OWN_OR_ASSIGNED`, `TEAM`, `DEPARTMENT`, `SHIFT`, `GEO`, `DEPARTMENT_AND_SHIFT`, `ALL`), and added `GET /me/capabilities` + `GET /users/me/capabilities`.
- **Paired Wave 6 frontend (`R8`, `N5`, `Task 8`)**: Fixed `audit-logs-table.tsx` to verify via `api.get` (`/api/proxy/...`) with 3-state handling and upgraded `target="_blank"` anchors to `rel="noopener noreferrer"`; added `useCapabilities`, `usePermission`, `useCan`, `<Can>`, fail-closed `sidebar-nav.tsx`, and PBAC-gated `LeadsTable`; built `src/features/org` & `src/features/hierarchy` and mounted `/w/[tenantSlug]/org` & `/w/[tenantSlug]/hierarchy`.
- **Wave 3 & Wave 6 verification**: Backend `npm run typecheck`, `npm run db:check`, `npm run lint` (0 errors), `npm run build`, and full `npm test` passed (**747 tests across 122 suites: 747 passed, 0 failed, 0 skipped** — including `test/org-hierarchy-assignments.test.ts` and `test/pbac-parity.test.ts`). Frontend `npm run check` (**415 tests across 75 files: 415 passed**) and `npm run build` passed.

## 2 December continuation — implementation in progress

The consolidated root plan contains **105 task headings** across eight waves. This is
the total scope, not a count of outstanding tasks. A reliable completion percentage
requires task-by-task acceptance evidence; none of the eight waves is yet fully accepted.
Older four-phase plans describe the earlier baseline, not completion of the expanded plan.

| Item                           | Current result                                                                                                                                                                                                                                       | Remaining acceptance                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1.5: short tenant transactions | HTTP middleware holds context only. Awaited Drizzle queries use short RLS transactions; explicit transactions retain atomic writes and configuration. `req.db` retains the scoped executor.                                                          | Full-suite and final paired-browser validation for this revision.          |
| 1.4: policy scope application  | Shared `applyPolicyScope` helper and a pre-response guard protect list handlers. Leads consumes the helper; non-owner updates reject absent actor context.                                                                                           | Broader module rollout remains Wave 4.                                     |
| Isolation regression coverage  | Real PostgreSQL tests cover unfiltered tenant reads, cross-tenant writes, rollback, commit visibility, prepared/raw queries, subqueries, read-only mode and pool reuse. HTTP guard tests block missing or mismatched scoping before sending records. | Full shared/dedicated matrix and universal RLS acceptance remain separate. |

Applications have not been started for final browser acceptance during this continuation.
That verification follows implementation, as requested. Production ingress, provider and
restore acceptance require the corresponding staging environment; local fixtures do not
prove those deployment properties.

### SCIM routing continuation

SCIM credentials now use one primary registry for creation, lookup, listing, rotation, revocation and usage updates, independently of the active tenant database context. Provisioning checks workspace availability and uses short RLS transactions on its configured database. Unknown workspaces and unconfigured dedicated databases fail closed. A bounded, idempotent legacy backfill preserves central revocations, imports legacy revocations and rejects identity/hash conflicts. The rollout guide requires a token-management freeze and drained old replicas during transfer. Registry and backfill regression tests pass; real dedicated-provider browser acceptance and production transfer remain open. See backend `docs/engineering/SCIM-TOKEN-REGISTRY-ROLLOUT.md`.

### Latest continuation verification

- Backend full isolated suite: **721 passed, 0 failed, 0 skipped**. Type checking and lint passed.
- Frontend latest quality check: **409 tests across 73 files**, with formatting, types and lint passed before the documentation-only SCIM status update.
- Registry regressions verify dedicated-context management, rotation invalidation, revocation, cross-tenant denial, idempotent transfer, missing-row copying and conflict rejection.
- Unknown-workspace worker jobs reject routing rather than reaching shared files.
- No final local application/browser acceptance has been run for this continuation; the remaining waves are still open.

### Member address privacy — I3

- Added separate `member-addresses:read` and `member-addresses:update` permissions.
  `members:read` / `members:update` alone no longer expose or mutate private addresses.
- Migration `0084_member_address_privacy` registers the permissions and grants them
  only to canonical global system OWNER/ADMIN roles. Custom roles need explicit grants.
- Every member-address API route checks the dedicated permission. Personal `/me`
  and workspace address permissions retain their separate contracts.
- The team drawer only offers address navigation to authorized readers. Member
  addresses now have a dedicated page, with mutation controls gated independently.
- The real HTTP regression verifies directory-only denial, authorized reading and
  read-only mutation denial. Frontend check passed 409 tests. The full backend suite passed 722 tests, and both production builds passed for the member-address page. Workspace address controls also now respect separate write/delete permissions; the final frontend checks cover that follow-up.

Deploy migration 0084 and the backend before enabling the dependent frontend route.
Allow existing authorization caches to expire or invalidate them during deployment;
custom-role grants are an explicit administrator decision. Final browser acceptance
and the remaining foundation waves remain open.

### Wave 1 — retention batching and object inventory

- Legal-held workspaces are excluded in SQL before each 500-row limit for webhook
  delivery, notification and email retention. Batches are ordered deterministically.
- Expired export links are cleared once; retained object keys remain available for
  the pending object-erasure workflow. The sweep no longer discards the storage
  inventory before deleting the actual object.
- Workspace legal holds and user membership in a held workspace exclude export
  link expiry. Dry-run makes no changes.
- A PostgreSQL regression covers 501 held rows preceding an eligible record,
  dry-run behavior, user/workspace holds and preservation of file keys.

Wave 1 remains open: dedicated-database fleet erasure/retention, object/version
removal, concurrent hold/erasure coordination, strict fleet RLS and the remaining
credential/input acceptance criteria still require implementation. This update
records a completed retention correction, not completion of the entire wave.

Retention correction verification: **723 backend tests passed, none skipped**; backend types, lint (existing warnings, no errors) and production build passed. Frontend changes in this increment are documentation only.
