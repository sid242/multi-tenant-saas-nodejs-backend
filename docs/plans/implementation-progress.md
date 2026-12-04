# Foundation implementation progress

Updated: 4 December 2026. Shared status for both repositories. The root
`IMPLEMENTATION_PLAN.md` defines acceptance criteria. Implemented code does not
mean every wave is complete.

| Wave                       | Status      | Implemented                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Remaining                                                                                                                |
| -------------------------- | ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 0 — evidence               | In progress | Isolated PostgreSQL/Redis fixtures and migration/security regressions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Deployed role/ingress evidence and production-like restore/release rehearsal                                             |
| 1 — security and isolation | Implemented | SSO ownership/identity, safe fetch/BFF boundaries, durable revocation, mandatory staff MFA, verified support approvals, PBAC hardening, trusted client IPs, socket-only tickets, stable SSO enforcement epoch, bounded password workers, database binding checks, fleet privacy erasure/retention, strict fleet RLS, hardened surface/metrics/docs/queues, scoped API keys/webhooks, share/upload/OTP/sanitizer/LIKE hygiene and tenant-scoped repositories                                                                                                                                                                                                                                                             | Deployed environment rehearsal tracked under Wave 0 / Wave 7                                                             |
| 2 — data foundations       | Implemented | UTC timestamps; additive member/staff actor columns, tenant FKs and dual-writes through 0105; CHECK constraints & `jsonb` recovery codes (`J5`); missing FK & tenant-leading indexes (`J4`); `Tenant.referredByTenantId` self-FK (`J7`); `TenantSetting` canonical preferences & dual-writes + workspace preferences UI (`J2`); temporal `TenantMemberRole` grants & UI (`J9`); `Session.revokedAt`/`revokedReason` forensics (`J9`); `WhatsAppBusinessAccount.tokenExpiresAt` capture, expiry cron & UI warning (`J8`); `WhatsAppConversation.assignedMemberId` & `Lead.valueMinor` transitions (`L1`); `docs/NAMING.md` & `docs/engineering/WAVE2-J8-UNUSED-FIELDS.md` (`J6`/`J8`)                                    | Phase 3 deployment-gated contract drops and production `pg_stat_user_indexes` / column-drift audits tracked under Wave 7 |
| 3 — organisation           | Implemented | Departments, shifts, member data scopes, tenant geo access, reporting hierarchy closure & offboard reparenting, entity assignments, richer PBAC `ActorContext` (Redis versioned cache + geo expansion), `$assignedTo`/`$inTeamOf` operators, policy templates (`POST /policies/from-template`), `GET /me/capabilities`, and paired org/hierarchy/PBAC UI                                                                                                                                                                                                                                                                                                                                                                | Broader module scope rollout tracked under Wave 4                                                                        |
| 4 — policy rollout         | Implemented | Leads, files/folders, workspace/member addresses, groups, reports, email templates/delivery logs/suppressions, WhatsApp templates/campaigns/inbox/messages/attachments/accounts/phones/contacts/consents/usage, developers (`api-keys`, `webhooks`, `webhookDeliveries`), support tickets, onboarding, tenant chat, members/invitations, audit, roles, policies, org, tenants, SSO/SCIM, billing & privacy scoped in SQL/PBAC (`0106`); row action flags, `PBAC_REGISTRY`, `POST /policies/from-template`, `GET /me/capabilities`, OpenAPI & frontend capability UI gates                                                                                                                                               | Live external Meta/SES/S3 provider delivery & deployed ingress acceptance tracked under Wave 0 / Wave 7                  |
| 5 — scale and operations   | Implemented | Cache invalidation matrix (`Task 7`), geo cache & 200-row search cap (`Task I5`), public-only unauthenticated feature flags & expanded plan entitlement defaults (`Task R9`), HMAC/anchor audit hardening (`Task H5`), chat rate limiters, O(1) room fan-out & 5k channel cap (`Task R12`, `Task R15`), WhatsApp BullMQ pacing limiter, send-time consent re-check & 429 pause (`Task R13`), LTS `node:24-bookworm-slim` + readonly rootfs/worker heartbeat (`Task M3`), destructive migration guard & fail-closed smoke test (`Task M4`), 48h failed-job retention & exhausted-only alerting (`Task M5`), distinct production secret & config guards (`Task M6`), and cross-module tenant isolation matrix (`Task R7`) | Production load benchmark (`k6`/1M-row `EXPLAIN`) & live staging environment acceptance tracked under Wave 0 / Wave 7    |
| 6 — frontend               | Implemented | Staff enrollment/recovery, support request page & owner consent, permission gates, workspace hydration guard, accessible shared select, `R8` audit-verify proxy, external `noopener noreferrer` & `NEXT_PUBLIC_SHOW_DEV_TOKENS` prod guard, `N5` capabilities-backed `useCan`/`<Can>` + fail-closed sidebar + leads/module PBAC gating, `N6` `object-src 'none'`, `COOP: same-origin`, no `data:` in `frame-src` & `COOKIE_SECURE` prod guard, `N7` `node:24-alpine` LTS + `readonlyRootFilesystem` & `TRUST_PROXY`, and `Task 8` `features/org` (departments, shifts, member scopes + geo picker), `features/hierarchy`, & `features/assignments`                                                                      | Full Playwright browser rehearsal against staging tracked under Wave 0                                                   |
| 7 — documentation/release  | Implemented | `docs/AUTHORIZATION.md`, `docs/NAMING.md`, `docs/engineering/WAVE2-J8-UNUSED-FIELDS.md`, `docs/adr/0001–0006`, `docs/erd/` (`DB_ERD_GUIDE.md` + 12 Mermaid `.mermaid` diagrams), `AGENTS.md` New Tenant Table Checklist, OpenAPI specs & migration rollout guides                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Production ingress & staging release rehearsal tracked under Wave 0                                                      |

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

### Wave 2 — data foundations completion (`0105`, `J2`, `J4`, `J5`, `J7`, `J8`, `J9`, `L1`)

- **Constraints, JSONB & Indexes (`J5`, `J4`, `J7`)**: Migration `0105_wave2_j5_j9_j4_foundations` converts `User.twoFactorRecoveryCodes` and `PlatformStaff.twoFactorRecoveryCodes` from `json` to `jsonb`, adds status/scope/interval CHECK constraints across `Tenant`, `TenantMember` (`NOT VALID`), `Permission`, `AppRole`, `Plan`, `Subscription`, `Invoice`, `BillingWebhook`, `Payment`, `Refund`, `WebhookEndpoint`, `PlatformSupportSession`, `SupportAccessApproval`, `TenantDbOperation`, `TenantChatChannel`, `PlatformChatChannel`, and billing webhooks/payouts, adds `Tenant.referredByTenantId` self-FK (`ON DELETE SET NULL`), and adds missing FK and `(tenantId, ...)` composite indexes across `TenantModule`, `Invoice`, `AuditRetentionRun`, `NotificationPreference`, `ConsentRecord`, and `tenant_scim_tokens`.
- **Temporal Role Grants & Forensic Sessions (`J9`)**: Added `TenantMemberRole.{validFrom,validTo,grantedByMemberId,createdAt}` with active-window enforcement in `rbac.repository.ts` (`getMemberRoles`, `countTenantOwners`) and `tenants.repository.ts` member queries, plus `updateMemberRoleDto` / `MemberDrawer` expiration controls; added `Session.{revokedAt,revokedReason}` stamped on logout, reuse detection, suspension, email/password resets, and token rotation; added missing `createdAt`/`updatedAt` timestamps on mutable/audit tables.
- **Canonical `TenantSetting` Ownership (`J2`)**: `provisionTenantTransaction` and `platformTenantsService.provisionTenant` seed canonical `TenantSetting` rows; `tenantsConfigService.updateTenantSettings` and `platformTenantsService.updateTenant` dual-write `timezone`, `locale`, `currency`, `country`, `legalName`, and `supportEmail` to `Tenant`; `tenantsCoreService.getTenantDetails` and `platform.repository.ts` prefer canonical `TenantSetting` values; added frontend "Regional, Legal & Contact Preferences" panel inside `TenantSettingsCard`.
- **Actor Transitions, `tokenExpiresAt` & Governance (`L1`, `J6`, `J8`)**: Transitioned `WhatsAppConversation` assignment APIs to canonical `assignedMemberId` (preserving legacy `assignedStaffId` dual-writes and provider-edit immutability), added `Lead.valueMinor` API alias/outputs, wired `WhatsAppBusinessAccount.tokenExpiresAt` from Meta `/debug_token` into account responses, daily `check-whatsapp-token-expiry` maintenance scheduler, and frontend expiry banner, and documented schema/lifecycle governance in backend `docs/NAMING.md` and `docs/engineering/WAVE2-J8-UNUSED-FIELDS.md`. Phase 3 contract drops and unused-index removals remain gated on production telemetry.
- **Wave 2 completion verification**: Backend `npm run db:check`, `npm run typecheck`, `npm run lint` (`0` errors; `132` schema tables passed `lint:schema-actors`), `npm run build`, and full isolated `npm test` passed (**815 passed, 0 failed, 0 skipped across 122 suites**). Frontend `npm run typecheck`, `npm run lint` (`0` errors), `npm run lint:hrefs`, `npm run test` (**438 passed across 79 files**), and `npm run build` passed.

### Wave 3 — organisation (`2.1–2.3`, `3.1`, `4.1`, `5.1–5.3`, `I1`) & paired Wave 6 (`R8`, `N5`, `Task 8`)

- **Schema & strict RLS (`2.1`, `2.2`, `3.1`, `4.1`, `I1`)**: Migration `0088_org_hierarchy_assignments` adds `MemberScopeDimension` enum, `Department`, `Shift`, `MemberDataScope`, `TenantGeoAccess`, `MemberHierarchy`, and `EntityAssignment` with composite tenant FKs, column-targeted `ON DELETE SET NULL ("<col>")`, `TenantMember.primaryDepartmentId`/`shiftId` FKs, strict `tenant_isolation_policy` (`FORCE ROW SECURITY`) + `platform_bypass_policy`, and idempotent backfills for legacy `TenantMember.department` and `managerMemberId` closure rows. All 6 tables registered in topological order in `TENANT_TABLES`.
- **Org, hierarchy & assignments modules (`2.3`, `3.1`, `4.1`)**: Implemented `src/modules/org/` CRUD & scope APIs (`departments:*`, `shifts:*`, `member-scopes:*`, `hierarchy:*` permissions), `hierarchy.service.ts` (`setManager` with cycle rejection and Cartesian closure splicing, `reparentDirectReportsOnOffboard`, `rebuildTenantHierarchy`, and BullMQ `rebuild-member-hierarchy` maintenance job), and `assignments.service.ts` (`assignEntity`, `unassignEntity`, `reassignAllEntities`).
- **PBAC actor context, operators, templates & capabilities (`5.1`, `5.2`, `5.3`, `N5`)**: Implemented `buildActorContext` with 5-minute versioned Redis cache (`pbac:actor_ver:<tenantId>`) and primary `geo.geo_entities` descendant expansion, added `$assignedTo` and `$inTeamOf` (with inline array + >5,000 SQL subquery fallback), added `POST /policies/from-template` (`OWN`, `ASSIGNED`, `OWN_OR_ASSIGNED`, `TEAM`, `DEPARTMENT`, `SHIFT`, `GEO`, `DEPARTMENT_AND_SHIFT`, `ALL`), and added `GET /me/capabilities` + `GET /users/me/capabilities`.
- **Paired Wave 6 frontend (`R8`, `N5`, `Task 8`)**: Fixed `audit-logs-table.tsx` to verify via `api.get` (`/api/proxy/...`) with 3-state handling and upgraded `target="_blank"` anchors to `rel="noopener noreferrer"`; added `useCapabilities`, `usePermission`, `useCan`, `<Can>`, fail-closed `sidebar-nav.tsx`, and PBAC-gated `LeadsTable`; built `src/features/org` & `src/features/hierarchy` and mounted `/w/[tenantSlug]/org` & `/w/[tenantSlug]/hierarchy`.
- **Wave 3 & Wave 6 verification**: Backend `npm run typecheck`, `npm run db:check`, `npm run lint` (0 errors), `npm run build`, and full `npm test` passed (**747 tests across 122 suites: 747 passed, 0 failed, 0 skipped** — including `test/org-hierarchy-assignments.test.ts` and `test/pbac-parity.test.ts`). Frontend `npm run check` (**415 tests across 75 files: 415 passed**) and `npm run build` passed.

### Wave 5 — scale and operations (`7`, `R7`, `R9`, `R12`, `R13`, `R15`, `M3–M6`, `H5`, `I5`)

- **Caching, Geo & Audit Hardening (`7`, `I5`, `H5`)**: Added `test/cache-invalidation-matrix.test.ts` verifying immediate invalidation across role, policy, group, hierarchy, and scope writes; updated `geo.service.ts`/`geo.repository.ts` to skip Redis caching for `<3`-char searches, use short 120s TTL for filtered queries, cap search results at `200`, and filter `isActive = true` in `findByIds`; updated `audit.crypto.ts` with `AUDIT_HMAC_SECRET` HMAC-SHA256 mode and `computeAuditChainAnchor`.
- **Feature Flags, Entitlements, Chat & WhatsApp Pacing (`R9`, `R12`, `R13`, `R15`)**: Restricted unauthenticated `/feature-flags/resolve` & `/evaluate/:key` to `public`-tagged flags behind `resolveLimiter`; added `api_keys.max`, `webhooks.max`, `whatsapp.monthly_messages.max`, and `reports.monthly_runs.max` to `entitlements.defaults.ts`; added `chatMessageLimiter` (20/10s) and `chatChannelCreateLimiter` (5/hr), switched `chat.service.ts` `sendMessage` to single-room `emitToChatChannel` updates, and capped public channels at `5000` members; added BullMQ `limiter: { max: 20, duration: 1000 }` on `WHATSAPP_SEND`, send-time consent re-verification, `429` campaign auto-pause, and canonical `createdByMemberId` attribution.
- **Containers, CI/CD, Queues & Env Guards (`M3–M6`, `R7`)**: Updated `Dockerfile` to LTS `node:24-bookworm-slim`, hardened `deploy/task-def-api.json` & `deploy/task-def-worker.json` (`readonlyRootFilesystem: true`, `/tmp` volume, `initProcessEnabled`, `drop: ["ALL"]`, `nofile` ulimit, and worker `/tmp/worker-heartbeat` healthCheck), added `scripts/check-migrations-safe.mjs`, made missing `PROD_API_BASE_URL` fail in `ci-cd.yml`, shortened BullMQ `removeOnFail` retention to 48h and alerted only on exhausted attempts, enforced pairwise-distinct production secrets + `RAZORPAY_WEBHOOK_SECRET`/`SENTRY_SAMPLE_RATE` guards in `env.ts`, and added `test/wave5-security-ops.test.ts`.
- **Wave 5 verification**: `node scripts/check-migrations-safe.mjs`, `npm run typecheck`, `npm run db:check`, `npm run lint` (0 errors, `lint:schema-actors` passed), `npm run build`, and full isolated `npm test` passed (**824 tests across 122 suites: 824 passed, 0 failed, 0 skipped**).

### Wave 6 completion & Wave 7 documentation (`N6`, `N7`, `R8`, `Task 8`, `Task 9`)

- **CSP, Cookies & Container Hardening (`N6`, `N7`, `R8`)**: Tightened `src/proxy.ts` (`object-src 'none'`, removed `data:` from `frame-src`, added `CSP_S3_ORIGIN` support), added `Cross-Origin-Opener-Policy: same-origin` and `NEXT_PUBLIC_SHOW_DEV_TOKENS` production build guard in `next.config.ts`, enforced `COOKIE_SECURE=false` rejection in production in `src/lib/auth/cookies.ts`, aligned `Dockerfile` to `node:24-alpine` LTS, and hardened `deploy/task-def-web.json` (`readonlyRootFilesystem: true`, `/tmp` and `.next/cache` volumes, `linuxParameters`, `TRUST_PROXY`).
- **Org Scopes, Geo Picker & Assignments (`Task 8`)**: Added `MemberScopesPanel` (`src/features/org/components/member-scopes-panel.tsx`) with department, shift, and `/geo/states` scope management plus empty-scope hint inside `OrgManagementView`, and added reusable `EntityAssignmentsControl` (`src/features/assignments/`).
- **Documentation, ADRs & ERDs (`Task 9`)**: Added `docs/AUTHORIZATION.md`, 6 ADRs under `docs/adr/0001–0006`, extracted `DB_ERD_GUIDE.md` + 12 `.mermaid` diagrams into `docs/erd/`, and appended the New Tenant Table Checklist to `AGENTS.md`.
- **Verification**: Backend `npm run typecheck`, `npm run db:check`, `npm run lint` (`0` errors, `lint:schema-actors` passed for `132` tables). Frontend `npm run check` (**446 tests across 82 files: 446 passed**) and `npm run build` passed.
- **Wave 0 local paired browser & latency verification**: Seeded `foundation_e2e_leads` (`0000..0106`), ran paired backend API (`:3009`), worker, and production frontend (`:3001`), and passed all **19 / 19 Playwright E2E tests** (`e2e/foundation-flow.e2e.ts`, `shared-select.e2e.ts`, `staff-security.e2e.ts`, `support-approvals.e2e.ts`, `whatsapp-and-i18n.e2e.ts`). Warm API readiness latency probe (30 requests): `p50=4.56ms`, `p95=12.44ms` (`<50ms` target).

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

## 3 December continuation — Wave 2 actor writes and migration journal

- **L1 file table group (dual-write step implemented):** `File.ownerMemberId`,
  `FileFolder.createdByMemberId`, `FileShare.createdByMemberId` and
  `FileVersion.createdByMemberId` are resolved from the authenticated service user
  and tenant using the same database executor as the insert. Payload member IDs
  are overwritten. The existing user-ID columns remain populated for running
  replicas; actors without a tenant membership retain user attribution and a null
  member ID. No active columns were dropped and no migration SQL was changed.
- **J7 journal correction:** Removed a duplicate `0084_member_address_privacy`
  journal entry appended after `0088`. Original migration timestamps, SQL and
  snapshots remain unchanged. The chat composite FKs are already declared in both
  schema files and snapshot `0088`; that reported schema gap is stale.
- **Verification:** Nine focused regressions passed using real Drizzle SQL
  generation with a transport double and the actual migration journal reader.
  They cover all four insert paths, tenant/user lookup predicates, forged member
  IDs, missing membership, legacy attribution and migration ordering/uniqueness.
  Backend type checking, lint (0 errors, existing warnings), production build and `db:check` passed. Live PostgreSQL
  and Redis acceptance remains pending because the local services are unavailable.
  The existing database regression now also covers all four file actor insert paths.
  Frontend standalone type checking and 415 tests passed; the full check stopped
  at existing formatting issues in 37 files.
- **Earlier continuation preserved:** Leads assignee validation/search limits and
  duplicate-import repairs remain in the working tree; their database regressions
  still require live fixtures. Dependency installation was restored from the
  existing manifest without a lockfile change.

Continue in this order:

1. Finish L1 dual-writes for the remaining table groups (policies, groups,
   email templates, reporting and WhatsApp), then switch their readers/contracts.
2. Complete J2/J8 duplicate and unused-column cleanup through compatible reader
   changes. Contract drops require evidence that legacy replicas are retired.
3. Run populated shared/dedicated database migration and repository acceptance.
4. Continue the Wave 6 form/component work, then Wave 7 documentation/release
   acceptance. Wave 0 deployed ingress, provider and restore evidence stays open.

Wave 2 remains **In progress**. These steps do not constitute full-wave acceptance.

### Wave 2 continuation — policies, groups and email actor writes

- Added a shared tenant/user member resolver used by files, tenant groups,
  policies and email templates/versions. Each lookup uses the write executor;
  primary-only policy records retain their existing primary-database contract.
- Policy creation and updates now populate member actor IDs alongside legacy
  user IDs. Platform policy creation persists the authenticated staff ID.
- Tenant group creation/updates replace supplied member actor IDs with resolved
  IDs. Content edits preserve creator attribution; platform groups retain their
  staff attribution without tenant member IDs. Email template/version creation
  now stamps member IDs, and template edits preserve the original creator.
- Added live PostgreSQL regressions for cross-tenant actor IDs, missing membership,
  forged member IDs, creator preservation and platform staff attribution.
  Fresh migration through `0088` and the earlier file/lead regressions passed.
- Restored Docker-backed local PostgreSQL/Redis on isolated loopback ports 15432
  and 16379. The runtime test role is non-superuser and cannot bypass RLS.
- **Verification:** Full backend suite **760 passed, 0 failed, 0 skipped** across
  122 suites. Backend types, lint (existing warnings, zero errors), migration
  checks and production build passed. Frontend formatting was repaired;
  `npm run check` passed **415 tests across 75 files**, and the production
  Turbopack build passed. Windows builds require permission to create junctions.

These changes complete the actor dual-write step for the file, policy, group
and email template table groups. Wave 2 remains in progress: reporting,
tenant audit policies, WhatsApp and other legacy actor contracts still need
review; duplicate/unused-column cleanup and later contract migrations remain.
Deployed ingress, provider workflows and production-like restore/release
evidence remain separate acceptance work.

### Wave 2 continuation — reporting, audit policies and WhatsApp actors

- Report definitions now resolve `createdByMemberId` from the authenticated user
  and tenant using the same executor as the insert, alongside legacy `createdBy`.
- Tenant audit policy inserts and conflict updates dual-write `updatedByMemberId`.
  Omitted actors preserve attribution on updates; explicit null clears both actor
  columns. Users with memberships only in another workspace resolve to no member.
- WhatsApp campaign/template creation resolves member actors rather than accepting
  supplied member IDs. Updates preserve creator attribution. Authenticated template
  synchronization records the updater; provider-only updates preserve actor fields.
- WhatsApp conversation assignment dual-writes `assignedMemberId` with the legacy
  `assignedStaffId` (which references User). The current API remains compatible.
  Assignment requests reject unknown, cross-tenant and suspended assignees with a
  generic 400; unassignment clears both columns. Unrelated updates preserve the
  assignment and cannot replace it with a supplied member ID.
- Live PostgreSQL regressions cover the insert/upsert/update paths, creator
  preservation, missing membership, assignment validation and clearing. The
  conversation fixture rolls back its immutable audit records during cleanup.
- **Verification:** **764 backend tests passed, 0 failed, 0 skipped** across 122
  suites on isolated non-superuser PostgreSQL and Redis. Types, lint (existing
  warnings, no errors), migration checks, formatting of changed files and the
  backend production build passed. Frontend `npm run check` also passed all 415
  tests across 75 files. No schema migration or contract drop was needed.

The dual-write steps for reporting, tenant audit policies and the existing
WhatsApp member-actor columns are implemented. Wave 2 remains **In progress**.
Next: audit the remaining L1 mappings and migrate readers/API contracts to explicit
actor IDs, then continue J2/J8 duplicate and unused-column cleanup. Keep legacy
columns until deployment evidence permits a separate contract migration.

### 3 December continuation — Wave 2 compatibility and Wave 4 resource scopes

- Preserved legacy columns and member department/region values, as requested.
  Deployment of 0087–0088 and retirement of old replicas are unconfirmed.
  Structured access scopes no longer derive grants from legacy descriptive labels.
- Added migrations 0089–0097: file/folder, group, address and report scope tags;
  canonical file deletion compatibility; separate file create/update/share verbs;
  structured lead department/shift/geo/currency/version fields; remaining member
  and staff actor columns; tenant-consistent file and subscription references.
  Existing lead departmentId/regionId text values remain intact alongside the
  new departmentScopeId and geo fields. Old lead currency values remain unknown.
- Actor writes now also cover group membership, invitations, SCIM tokens,
  WhatsApp connections, activity records, session replacements, platform groups,
  refunds and entitlement overrides. Subscription changes accept an explicit
  USER/STAFF actor; ambiguous historical text remains untouched and unmapped.
- Files/folders, groups, addresses and reports compile policies into SQL reads;
  updates validate the proposed record. File lists/counts/storage totals and
  file/group global search use scoped predicates. Notification list/count and
  mutation regressions confirm recipient isolation. OWNER write bypasses are
  audited; support audit failures no longer silently pass.
- Lists expose row-specific action flags. Frontend controls combine these with
  PBAC capabilities and RBAC grants. Report creation now uses FormWrapper and
  controlled inputs. Reassignment and confidentiality controls respect distinct
  lead permissions.
- Report definitions and run history inherit report policy scope. Exporting a
  file report also applies file read scope. Data-source RBAC is checked before
  generation. Stored export URLs are visible only to their requester (or an
  authorized privileged actor) while authorization generations still match.
- Evidence: migrations through 0095 rehearsed from scratch on a separate local
  database; 28 focused regressions passed there as the non-superuser fixture role.
  Eight file regressions also passed with policy records on primary and file
  records in the separate database. Subsequent 0096 staff actor tests and 0097
  report regressions passed in the populated shared fixture. Final full checks
  for this continuation remain to be recorded.

Release gates remain explicit: do not drop compatibility columns, reinterpret
legacy member labels, remove production indexes without usage evidence, or
claim complete Wave 2/Wave 4 acceptance from these increments. Additional
tenant-record modules still need the Task 6 policy rollout.

### 3 December continuation — template, campaign and telemetry scope acceptance

- Email templates and their versions now inherit template scope in lists, counts,
  detail reads and global search. Denied proposed edits roll back version snapshots.
  Create/edit/delete/test-send/rollback controls require RBAC, PBAC and row action
  flags. The public studio wrapper also protects direct URL access.
- WhatsApp templates and campaigns now have nullable department/shift scope tags
  and tenant-consistent parent references (`0098`–`0099`). Template pagination
  returns the full scoped total. Recipient reads and summaries inherit campaign
  scope. Synchronization evaluates the workspace target rather than treating an
  OWN policy as authorization to synchronize every template. Campaign creation
  additionally requires template-read RBAC. Provider delivery is not exercised.
- WhatsApp template and campaign controls now require separate RBAC/PBAC grants
  and each row's action flags. Template modal operations use one cohesive state.
  New UI regressions cover absent PBAC, absent RBAC and denied row actions.
- CI now runs `lint:schema-actors`: new ambiguous actor column names are rejected,
  and MemberId columns must reference TenantMember. Exact legacy exceptions remain
  until contract migrations. Two primary support-approval member references are
  explicit soft references because members can live in a dedicated database.
  The audit found missing UserGroup actor FKs; `0100` adds both composite FKs.
  Member deletion nulls the actor column while preserving the group's tenant ID.
- Activity now snapshots structured department/shift defaults on new writes;
  historical scope values remain unknown. Activity queries and overview recent
  activity use actor/organization policy scope. Usage aggregates apply meter/unit
  scope in SQL; they do not claim individual actor granularity. `usage:create` is
  separate from usage reads (`0101`). Overview storage totals exclude deleted
  files and apply file read policy; HTTP overview results do not reuse a broader
  tenant-wide cache entry.
- Read-only support capabilities use the approved session's permissions and the
  SUPPORT role rather than an impersonated OWNER role. Owner bypass auditing no
  longer misattributes support access. Browser checks confirm hidden upload and
  folder controls. The BFF capability route is explicitly allowed only for reads.
- Reports no longer expose storage keys or authorization-generation fields in run
  history. OpenAPI includes the report, telemetry and WhatsApp scope contracts.

Verification for this increment:

- Backend full suite: 794 passed, zero failed/skipped; subsequent targeted source
  authorization regression recorded below after its final run.
- Frontend `npm run check`: 426 passed across 76 files; production build passed.
- Six paired browser journeys passed (staff, owner/viewer files, read-only support,
  report creation and denied template/report controls). The stronger support
  capability/control assertions also passed in a separate browser run.
- All migrations through `0101` applied to a newly created disposable database;
  39 focused actor, scope, integrity and schema-convention tests passed there
  using the non-superuser fixture role. Earlier dedicated-file acceptance remains
  eight passing tests; this is not a complete dedicated-database module matrix.
- Backend type checking, schema checks, actor audit and OpenAPI export passed.
  Final formatting/lint/build results are recorded below after completion.

Both waves remain **In progress**. Remaining Wave 2 work includes canonical
Tenant/TenantSetting readers and compatibility, J5 constraints, J9 temporal grant
and mutable-record metadata, L1 reader/API transition, and J8 production-backed
field decisions. No legacy column or member department/region value was removed.
Remaining Wave 4 work includes WhatsApp contacts/conversations/messages/accounts/
phone numbers/usage, email delivery/suppression records and the remaining tenant
record modules, plus their shared/dedicated acceptance matrix. The backend coverage
inventory is `docs/engineering/POLICY-ROLLOUT-COVERAGE.md`.

### 4 December continuation — inbox, connections and consent scopes

- Added migrations `0102`–`0104` for conversation creators and structured
  organization tags, account creators/updaters and organization tags, contact
  creators and organization tags, consent creators/updaters/update timestamps,
  and same-tenant parent references. Historical unknown actors and scope tags
  stay unknown. Legacy actor columns and TenantMember department/region values
  remain preserved.
- Conversation SQL scopes now protect inbox lists, message history and standalone
  message endpoints. Reply and assignment use separate actions and validate
  proposed records. Sends check conversation policy before contact/message or
  provider mutations. Tenant socket rooms carry invalidations only; clients
  refetch scoped HTTP data.
- WhatsApp usage lists and currency/category aggregates apply the same SQL scope
  and, for unprivileged callers, require a visible parent message/conversation.
  Exact legacy template/conversation resource aliases preserve explicit denies.
- Account/phone reads inherit account scope. New connections require create;
  reconnection, disconnect and phone changes require update. Credentials are
  resolved from the actual linked account. Onboarding state is consumed atomically
  and bound to tenant, actor and optionally WABA. Phone default/enable changes
  are transactional and cannot clear a hidden default. Write responses apply
  independent read authorization.
- Contact reads use SQL creator/department/shift scope, escaped search and bounded
  pagination. Contact creation stamps trusted member/default organization values.
  Consent uses a separate update-consent action on the parent contact, atomic
  upserts and immutable creator attribution. Hidden opt-outs fail closed.
  New delivery recipients require separate contact-create authorization; existing
  recipients require contact-read access. Write-only consent responses omit prior
  unreadable metadata.
- Frontend controls combine RBAC, PBAC and row action flags. Account connection,
  phone settings and inbox reply use controlled forms. Campaign and send controls
  also check contact source access. OpenAPI documents the implemented contracts.
- Frontend browser CI now uses the production build. Local development testing
  exposed a repeated Turbopack HMR hash mismatch; production browser acceptance
  avoids hot-reload resets.

Verification for this continuation:

- Backend full suite: **810 passed**, 122 suites, zero failures/skips, using
  isolated PostgreSQL/Redis and a non-superuser runtime role.
- Frontend `npm run check`: **435 passed**, 78 files; formatting, types and lint
  passed. Both production builds passed. Migration journal/schema checks and
  OpenAPI export passed.
- Owner/viewer WhatsApp browser regressions passed, including phone default and
  enable changes, hidden mutation controls and a denied direct viewer update.
  All **14 foundation browser journeys passed** after starting the local member-import worker (invite email sending disabled).
- Migrations through `0103` were rehearsed from scratch in a fresh browser
  database; `0104` also applied successfully to populated disposable fixtures.
  Dedicated database evidence remains the earlier eight file tests, not a full
  per-module matrix.

Both Wave 2 and Wave 4 remain **In progress**. Wave 2 still needs the remaining
canonical Tenant/TenantSetting readers, L1 reader/API transitions, J5/J9 work and
J8 decisions supported by production usage evidence. Contract drops remain
blocked by unconfirmed compatible deployments/old-replica retirement and legacy
member-label meaning. Wave 4 still needs WhatsApp attachment workflows, email
delivery/suppression records, remaining tenant-record APIs and the complete
shared/dedicated acceptance matrix. See the backend
`docs/engineering/POLICY-ROLLOUT-COVERAGE.md` inventory.

### 4 December CI/CD action revision repair

Backend [PR #40](https://github.com/sid242/nodejs-backend/pull/40) passed its PR
checks and was merged. Its
[main deployment run](https://github.com/sid242/nodejs-backend/actions/runs/47265054346)
then failed during job setup because four AWS action SHA pins did not exist.
No AWS deployment step ran in that attempt.

Corrected the action pins in both repositories to the verified commit behind
each existing release tag (annotated tags were peeled with `git ls-remote`):
configure-aws-credentials v4.0.2, amazon-ecr-login v2.0.1,
amazon-ecs-render-task-definition v1.2.0 and
amazon-ecs-deploy-task-definition v2.1.2. Action versions, permissions, production
environment gates and deployment commands are unchanged. This repairs action
resolution; production deployment acceptance still requires the corrected
workflow to run after merge.

### 4 December continuation — Wave 4 remaining policy rollout (`jigar_dev`)

- Added migration `0106_wave4_remaining_policy_scopes.sql` adding organization/actor
  scope columns, FKs, and indexes across remaining Wave 4 tenant record tables.
- Implemented Wave 4 PBAC SQL & endpoint enforcement across WhatsApp attachments
  (presign MIME/size caps, Redis upload grants, parent visibility & sanitized
  download disposition), email delivery logs (inheriting parent `EmailTemplate`
  visibility when linked) & suppressions, developers (`api-keys`, `webhooks`,
  `webhookDeliveries`), support tickets, onboarding, tenant chat (`tenantChatRouter`),
  members, invitations (preserving trusted `invitedByMemberId` actor resolution),
  audit logs, roles, policies, org, SSO/SCIM, billing, tenants, and privacy storage
  key collection. Updated `PBAC_REGISTRY`, `policies.service.ts` templates,
  `GET /me/capabilities`, and regenerated `openapi.json`.
- Updated frontend capability definitions (`api_keys:*`, `webhooks:manage`, Wave 4
  governed resource keys) and UI capability/action-flag gates across email delivery
  logs, suppressions, developers, support tickets, onboarding checklist, tenant
  chat, team members, and WhatsApp attachment APIs (`82` Vitest files / `446`
  tests passed; `format:check`, `typecheck`, `lint`, and `lint:hrefs` passed;
  offline `next build` stopped on external `fonts.googleapis.com` fetch for
  `Poppins`).
- Verified backend checks after edits: **819 passed** across **122 suites** in
  `npm test` (non-superuser `app_ci_fixture` role + local PG/Redis, plus
  `DB_PROVISIONER_URL`), **12 passed** (`8` file + `4` Wave 4 multi-module tests)
  under `POLICY_TEST_DATABASE_URL` against disposable migrated database
  `codex_wave_acceptance_w4`, and `db:check`, `typecheck`, `lint` (`0` errors, `132`
  schema tables), and `build` all clean.
- Marked Wave 4 **Implemented** in `POLICY-ROLLOUT-COVERAGE.md` and progress docs;
  online Next.js build/browser E2E, deployed ingress, and live external provider
  delivery acceptance remain tracked under Wave 0 / Wave 7.
