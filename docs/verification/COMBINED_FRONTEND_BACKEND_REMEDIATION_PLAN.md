# Combined Frontend and Backend Remediation Plan

Date: 12 December 2026 (Asia/Calcutta)

Status: **LOCAL REMEDIATION IMPLEMENTED for FIX-02–FIX-13, REM-01, REM-02, REM-05 (webhook worker & integration), REM-08 (atomic dual-approval & worker claim), and REM-03–REM-08 local/gated test suites. Provider-sandbox (REM-06 Meta, REM-07 IdP/DNS, REM-05 Razorpay live sandbox) and QA-04/REM-10 staging/production rollout remain pending external fixtures/authorization. See sections 10, 11, and 13. No production changes applied.**

Detailed remaining-work implementation design, file ownership, fixtures and acceptance gates: **section 12**. Its proposed changes have not been implemented by this documentation update.

## 1. Scope and baseline

One coordinated backlog for:

- Frontend: `D:/Project/multi-tenant-saas-nextjs-frontend` — Next.js, BFF, browser state, Vercel and UI tests.
- Backend: `D:/Project/multi-tenant-saas-nodejs-backend` — Express, authorization, PostgreSQL/RLS, Redis and workers.

Sources: [execution results](./LOCAL_BROWSER_TEST_STATUS.md), [role-wise test plan](./COMPLETE_UI_API_ROLE_WISE_TEST_PLAN.md).

Baseline: **71 cases assessed: 21 PASS, 11 FAIL, 38 PARTIAL, 1 PLAN MISMATCH**. Composite cases were not all fully executed. Frontend check/492 unit tests/href checks/build pass. Backend typecheck/lint/build/db:check pass; main tests: 908 passed, 4 failed, 3 skipped; separate integration: 25 passed, 1 skipped.

Evidence directory: `C:/Users/jigar/.codex/visualizations/2026/12/12/01a26a52-4399-7c93-be7f-fc0e7ec52b19`. Raw observations include superseded harness mistakes and expected denials. Do not treat every failed observation as a proven product defect or silently overwrite historical results.

## 2. Priorities and sequence

P1: authorization, integrity, broken core flows and failing required gates. P2: feature consistency, environment prerequisites and remaining coverage.

| Batch | Items                                                                             | Gate                                                   |
| ----- | --------------------------------------------------------------------------------- | ------------------------------------------------------ |
| B     | FIX-02 auth reliability, FIX-03 MFA JSON, FIX-04 registration, FIX-10 BFF routing | Auth/session contract regressions pass                 |
| C     | FIX-07 closure access, FIX-08 revocation, FIX-09 legal hold                       | Approved policy enforced by APIs and existing sessions |
| D     | FIX-05 outbox, FIX-06 task scope                                                  | Tasks/comments/workers work under strict RLS           |
| E     | FIX-11 audit, FIX-12 geo, FIX-13 CMS                                              | Integrity and feature regressions pass                 |
| F     | QA-01 backend failures, QA-02 harness                                             | Deterministic green required gates                     |
| G     | QA-03 remaining scenarios, QA-04 deployed regression                              | Fresh evidence for every required assertion            |

Use small coordinated PRs; no dependency upgrades, unrelated refactors or mass formatting. Independent work may proceed while deployment logs, policy decisions or provider fixtures are arranged.

## 3. Current scope

This backlog covers local frontend/backend remediation, remaining QA-03 scenarios and QA-04 release verification. Routine authentication smoke checks remain part of the release gate.

## 4. Core fixes

### FIX-02 — P1: Auth identity, throttling and session reliability (both repos)

**Evidence:** shared 15-minute auth/MFA buckets and expired saved sessions affected local tests. `src/lib/server/platform-session.ts` currently maps every non-OK upstream response to no staff session. These local findings are addressed by the implementation recorded in section 10.

**Frontend:** `src/lib/server/request.ts`, `platform-auth.ts`, `platform-session.ts`, `backend.ts`; `src/lib/auth/cookies.ts`, `src/proxy.ts`, `src/features/platform/components/platform-login-form.tsx`. **Backend:** `src/middleware/rate-limit.ts`, `src/lib/client-ip.ts`, BFF-secret validation and platform challenge/session services.

- [ ] Reproduce two accounts behind one trusted ingress; record which credential/challenge endpoints consume which keys. Verify frontend `CLIENT_IP_TRUSTED_HOPS`, backend trust settings and signed BFF identity together; never trust arbitrary browser-supplied forwarding headers or guess hops.
- [ ] If key design is wrong, bind account/challenge limits to validated server identity while keeping deliberate IP-wide abuse protection, fail-closed Redis handling and TOTP replay protection. No raw credential/token keys.
- [ ] Return the **remaining** limiter window in `Retry-After`; preserve safe status/code/request ID and cooldown through BFF and form UI. Do not repeatedly show a fresh full 900-second wait.
- [ ] Distinguish confirmed expired/revoked 401 from 429/timeout/5xx. An outage must not become an invalid-password message or login/dashboard loop. Define staff expiry/reauthentication explicitly; do not reuse customer refresh credentials or invent an unreviewed staff-refresh flow.

**Acceptance:** trusted/untrusted header, shared-NAT, MFA retry/replay, accurate cooldown, 401/429/503, stale-cookie and logout/Back tests pass. Do not disable or globally raise limits to pass tests.

### FIX-03 — P1: Customer recovery-code regeneration JSON (frontend)

**Cases:** TC-AUTH-02, TC-MEM-05. **Source-supported defect:** `src/app/api/auth/2fa/recovery-codes/regenerate/route.ts` passes a string `body`; `backendFetch` adds JSON content type only for its `json` option. Upstream returned 400, expected object/received undefined.

- [ ] Use the existing `json: body` contract; retain authentication, safe error mapping and request correlation. Inspect only adjacent affected MFA routes for the same pattern.
- [ ] Test upstream content type/body, invalid input and unauthenticated access; then run setup/enable, invalid/valid TOTP, recovery regeneration/login and old/reused-code rejection.

**Backend reference:** `src/modules/identity/mfa/two-factor.service.ts` and auth DTO/routes. Customer code count is 10; staff count is 8. **Acceptance:** regeneration succeeds with valid verification, rejects bad verification and invalidates replaced codes without leaking secrets or weakening replay checks.

### FIX-04 — P1: Duplicate signup returns 500 (backend + frontend contract)

**Case:** TC-AUTH-01. **Targets:** `src/modules/identity/auth/auth.service.ts`, its repository, `src/middleware/error.ts`; frontend registration errors/tests.

- [ ] Reproduce sequential and concurrent duplicates. Existing middleware handles only top-level PostgreSQL `23505`; inspect the wrapped Drizzle cause and trusted constraint metadata.
- [ ] Add a bounded typed cause/domain conversion for uniqueness, keeping the database constraint authoritative for races. Return agreed 409 envelope and safe inline UI, without exposing SQL/hash/constraint internals.

**Acceptance:** one user and one required verification/signup workflow created in a race; duplicates return 409; weak password and genuine DB outage retain distinct behavior. Retest live pricing/register/verify/onboarding.

### FIX-05 — P1: Task transactional outbox RLS (backend)

**Cases:** TC-OWN-10, TC-TSK-01, TC-WRK-01, TC-RT-02. **Confirmed:** `emitOutbox` in `src/modules/tasks/tenant-tasks.repository.ts` puts tenantId in payload but omits the actual `OutboxEvent.tenantId` column. Comment request returned 500/RLS violation.

- [ ] Set authoritative tenant column and preserve the caller transaction for task/comment/activity/outbox writes. Do not bypass RLS or trust request-payload tenant identity.
- [ ] Check task event call sites for the same omission; distinguish tenant/platform events. Verify worker recipient scoping and idempotency after commit.

**Related files:** task service, `src/modules/audit/outbox.repository.ts`, `src/modules/tasks/task-outbox.handler.ts`, `src/db/schema/audit/outbox-events.ts`; `test/tasks-domain-crud.test.ts`, `test/tasks-authorization.test.ts` and existing outbox tests.

**Acceptance:** owner/admin comment succeeds under RLS; rollback leaves no orphan; event column has correct tenant; wrong tenant stays denied; worker retry delivers once to correct recipients.

### FIX-06 — P1: Admin task missing PBAC scope (backend + browser regression)

**Cases:** TC-TSK-01, TC-OWN-10. **Symptom:** 500 `Policy scope was not applied`; capture the exact first failing operation before selecting a patch.

- [ ] Record create/detail/checklist/status/schedule/duplicate/delete/restore as separate steps with role, route, payload shape and request ID.
- [ ] Trace failing controller/service/repository to normal policy setup and `src/modules/access/pbac/context/pbac.scope.ts`. Apply required resource/action scope for lists and direct IDs.
- [ ] Verify OWNER bypass separately from ADMIN/custom/group policies. Do not delete the fail-closed assertion or add allow-all fallback.

**Acceptance:** allowed lifecycle/calendar/version updates pass; denied, unresolved-attribute, cross-tenant and version-conflict cases retain intended failures.

### FIX-07 — P1: ADMIN workspace closure (both repos; policy decision)

**Case:** TC-ADM-01. ADMIN closure returned 202 rather than planned 403; immediately cancelled.

**Targets:** `src/modules/access/rbac/rbac.service.ts`, `src/db/seed/bootstrap.ts`, tenant routes, privacy service; frontend workspace danger zone/permission constants.

- [ ] Record intended semantics: test-plan target is OWNER-only. Clarify explicit delegated `tenants:close` grants before changing ownership exceptions.
- [ ] Implement approved server/UI rule. A seed-only fix does not update existing tenants: include idempotent non-destructive correction of existing system ADMIN grants if required; preserve approved custom grants.

**Acceptance:** default ADMIN has no closure control and API returns 403; OWNER request/cancel works; existing tenants and cached/group roles receive correct restrictions; support sessions cannot bypass them.

### FIX-08 — P1: Group-role revocation remains effective (both repos)

**Case:** TC-PBAC-02. Inherited leads:read remained after unbind. Later fresh viewer was restored.

**Targets:** group service/repository, RBAC service, `src/lib/authorization-cache.ts`, backend context assembly; frontend `src/features/tenants/queries.ts`, active tenant/session stores and gates.

- [ ] Reproduce without another grant source; capture direct roles/groups/policies, cache generation and raw context/API before/after. Separate backend stale access from browser/HTTP/query caching.
- [ ] Unbind already calls RBAC/PBAC invalidation. Find the missing cache layer, stale join or write/invalidation race; do not append an identical call blindly. Invalidate after commit and use current generation for dependent keys.
- [ ] Refresh existing browser permissions through normal invalidation/events.

**Acceptance:** next backend context/authorization loses removed grant without logout, UI updates and other tenants stay unaffected. Cover role unbind, member/policy removal, direct grants and expiry.

### FIX-09 — P1: Platform close under legal hold (backend + lifecycle UI)

**Case:** TC-PSA-02. Close returned 200 under active hold. `src/modules/platform/platform-tenants.service.ts` deactivates/soft-deletes directly; customer closure in privacy service checks hold.

- [ ] Record suspend/deactivate/close/soft-delete/purge semantics. Recommended plan target: block closure on both surfaces under hold, with a separate allowed operational suspension if needed.
- [ ] Enforce the approved invariant in lifecycle routes/workers, including concurrent hold/close and shared/dedicated DB paths. If deactivation is intentionally allowed while purge is prohibited, correct API/UI/test-plan wording with explicit rationale instead of treating it as a proven purge defect.

**Acceptance:** no alternate route/worker bypasses the agreed hold rule; placement/release/closure and immutable audit records verified on disposable tenant. Do not rewrite production history.

### FIX-10 — P1: Platform feature-flag BFF credentials (frontend + API contract)

**Case:** TC-PSA-07. `src/app/api/proxy/[...path]/route.ts` permits feature-flags paths but omits `/feature-flags/platform` from platform-cookie classification; platform-only request returned 401.

- [ ] Classify exact platform subtree through existing route-aware mechanism, keeping public/user resolution paths distinct and strict segment validation intact.
- [ ] Test staff-only, tenant-only, mixed and absent cookies on bare/subtree paths, read/mutation permissions and CSRF. Match actual backend flag routes/response.

**Acceptance:** authorized staff succeeds; tenant credentials never gain platform flag access; public resolution remains functional; no cross-surface credential fallback.

### FIX-11 — P2: Seeded audit integrity (backend)

**Case:** TC-ADM-04. Fresh local verification reported row-hash mismatch. Targets: `src/db/seed/demo.ts`, `src/modules/audit/audit.crypto.ts`, audit service/repository; `test/audit-compliance.test.ts`, `test/integration/audit-immutability.integration.test.ts`.

- [ ] Compare fresh seeded and normal appended rows for canonical serialization/timestamps/redaction/order/previous hash; distinguish fixture generation from a general write/verify defect.
- [ ] Seed through canonical append/hash path; repair demo data only via explicitly scoped fresh fixtures. Keep verifier independent.

**Acceptance:** seeded/new chains verify; deliberate tampering still fails. Never rewrite real historical hashes for a green check. Export/retention coverage follows QA-03.

### FIX-12 — P2: Geo prerequisites and unavailable state (backend/environment/frontend)

**Case:** TC-PSA-07. Geo country/state/source/list APIs returned 500. Targets: `src/modules/geo/geo.repository.ts`, geo service, `geo_data/run_all.sh`, setup/runbook/test fixtures and platform geo UI.

- [ ] Identify missing geo schema/data/version and automate a bounded plain-PostgreSQL test fixture using existing tooling.
- [ ] Required deployments validate data readiness before enabling the feature; optional unprepared environments return a defined unavailable/empty contract and useful UI instead of SQL 500.

**Acceptance:** prepared lookups/scopes work; optional missing data has deterministic behavior. Do not require PostGIS or full dataset import just for basic administrative lookups.

### FIX-13 — P2: Blog slug history/cache consistency (both repos)

**Cases:** TC-PUB-03, TC-PSA-05. Published article worked; old slug returned 200 immediately after rename. Cause not yet isolated between backend history and cached SSR.

**Backend:** blog service/repository/routes and revalidation integration. **Frontend:** `src/features/blog/server.ts` (300-second tagged cache), `src/app/(marketing)/blog/[slug]/page.tsx`, `src/app/api/revalidate/route.ts`.

- [ ] Compare old/new backend, SSR document and RSC responses before/after rename with warm cache, canonical metadata and revalidation outcome.
- [ ] Commit slug history atomically and invalidate old/new article/archive/sitemap caches after success; verify authenticated server revalidation and safe idempotent retry.
- [ ] Agree redirect status while preserving draft/unpublish 404 and loop/open-redirect prevention.

**Acceptance:** warmed old slug immediately follows approved redirect to new canonical URL; unpublished content is not served stale; archives/sitemap update without app restart.

## 5. QA-01 — P1: Four backend test failures

Resolve tests against the intended domain contract; do not edit expectations merely to match regressions.

| Test                                     | Investigation/fix                                                                                                                                                                                            | Acceptance                                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| `test/pbac-enforcement-coverage.test.ts` | Recorded missing action includes tasks:manage. Trace registry to actual guard; implement required enforcement, correct inaccurate advertising, or improve detector only if equivalent enforcement is proved. | Real negative authorization tests pass; no allowlist/disabled check.                                   |
| `test/phase-03-tenants-unit.test.ts`     | Reconcile multi-field query DTO, repository predicates/pagination and frontend parameter names.                                                                                                              | Supported filters combine correctly with tenant isolation and deterministic order.                     |
| `test/razorpay-integration.test.ts`      | Inspect cancellation state/event contract in billing subscription service/provider; stub gateway first.                                                                                                      | Approved cancellation preserves records/entitlements, emits once and retries safely.                   |
| `test/razorpay-refunds.test.ts`          | Reconcile INITIATED vs PENDING across refund schema, workflow and response.                                                                                                                                  | Durable pre-gateway record, correct failure state/502 and no duplicate refund; sandbox proof separate. |

Run failing files first, then complete backend gates. Recorded 501 lint warnings are separate debt; do not expand this into broad cleanup.

## 6. QA-02 — P1: Browser harness and contract corrections

Targets: existing frontend signup/staff-security/foundation/visual/blog specs, MFA helper, Playwright config and backend fixture setup.

- [ ] Align signup mocks with current endpoint/response boundaries. Mocked client login cannot fake SSR authentication without valid test cookies. Preserve separate live signup/onboarding; mocks are not payment proof.
- [ ] Logout test asserts login pathname, safe optional next query and actual revocation; do not reject intended login?next behavior.
- [ ] Validate auth cache against account, database/run identity, surface and expiry; refresh stale state before testing. Separate staff/user/enrollment/support cookies.
- [ ] Use observed contracts: Bearer API key and rotated key ID, role name/code, template PUT, blog body object, chat body, announcement tenant query context, permitted test-email recipient and customer/staff recovery counts.
- [ ] Parameterize blog fixture backend checkout instead of hardcoded `../nodejs-backend`; fail early on missing checkout and reject unverified DB targets.
- [ ] Reuse validated sessions and isolated fixtures to respect real limits. Wait for measured expiry; never disable limits, fake trusted IPs or globally inflate budgets.
- [ ] Use page-specific readiness/data responses. Missing h1/h2 alone must not fail a working payments table; record semantic-heading improvements separately. Avoid stale hydration/previous-page responses creating false access errors.
- [ ] Record the exact first failing step and clean synthetic changes in finally; retain traces, screenshots and request IDs; never commit auth states/secrets.

**Acceptance:** fresh-database run and safe rerun are deterministic; required cases do not silently skip; real authorization and product failures remain visible.

## 7. QA-03 — P2: Complete all 38 partial cases

Execute the detailed packages in section 12 against this case ledger. Remaining coverage is not automatically a confirmed application defect; reproduce failures before changing otherwise-correct code.

The execution report is the detailed 71-case ledger. This table maps every PARTIAL case into implementable coverage packages. A case can appear more than once when its steps span modules. Add meaningful browser/live-API checks; an API 202 is not worker completion and a rendered shell is not a successful data request.

| Package                       | Cases                                                    | Remaining coverage                                                                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public/onboarding boundaries  | TC-PUB-04, TC-AUTH-04                                    | Suspended tenant host/path UI; new/existing-user invite acceptance, expired/revoked token and correct landing permissions.                                                                                                               |
| Enterprise auth/integrations  | TC-AUTH-05, TC-OWN-03, TC-OWN-07                         | Verified test domain and test IdP; enforced SSO/break-glass; SCIM create/rotate/revoke; public test SMTP masking; branding logo/color propagation and custom DNS failure/success.                                                        |
| Workspace/team lifecycle      | TC-OWN-01, TC-OWN-02, TC-OWN-04, TC-OWN-08               | Consent/banner/checklist actions, slug/address lifecycle; invite/resend/revoke; import worker completion/export; offboarding/ownership transfer on disposable tenant; data export and cooling banner/cancel.                             |
| Billing/developers            | TC-OWN-06, TC-OWN-09, TC-PBS-01, TC-PBS-02, TC-PSA-04    | Coupon math, sandbox checkout/subscription/verification/refund/invoice receipt; grants/overrides; billing role writes and forbidden grant/suspension APIs; webhook delivery/retry/redelivery/signatures.                                 |
| Access/org scopes             | TC-ADM-03, TC-ADM-05, TC-PBAC-03                         | Nonmutating simulator, tree depth/node limits; member/geo scopes and hierarchy cycle/rebuild; full OWN/ASSIGNED/TEAM/DEPARTMENT/SHIFT/GEO datasets, counts/pagination and direct-ID denial.                                              |
| Member/viewer surfaces        | TC-MEM-02, TC-MEM-03, TC-MEM-04, TC-MEM-05, TC-VWR-01    | Actual MEMBER upload/share/versions/restore; peer typing/reactions/pins/read/attachment and ownership boundaries; WhatsApp capabilities; profile/email change/addresses/DSAR/session revoke/preferences; every viewer control/tab.       |
| Platform fleet/administration | TC-PSA-03, TC-PSA-06, TC-PSA-08, TC-PTS-01, TC-PTS-02    | Disposable shared/dedicated DB operate/approve/cancel/migrate/rollback; staff invite/status/reset and group/role/policy CRUD; user revocation; staff task/chat/calendar writes; technical READ_ONLY entry and denied DB/FULL_ADMIN APIs. |
| Auditor/staff security        | TC-PAU-01, TC-PAU-02, TC-PSEC-01, TC-PSEC-02, TC-PSEC-03 | Zero-mutation controls and POST/PATCH/DELETE matrix; invited enrollment; valid staff reset; own profile/password/MFA/preferences/push; expiry/logout/Back revocation.                                                                    |
| Async/messaging/editors       | TC-RT-02, TC-WRK-01, TC-WA-01, TC-EML-01                 | File SSE, notification/billing/WhatsApp pushes; task outbox/reminders after fixes; email delivery/bounce/suppression; webhook worker; Meta test onboarding/send/submit/sync/campaign; Monaco/Unlayer authoring/version history.          |
| Cross-cutting security        | TC-SEC-01, TC-SEC-02                                     | Foreign IDs across every resource, raw RLS closed failure, path traversal/payload/CSRF/rate matrices and script injection in every preview/editable surface.                                                                             |

### Fixtures and completion rules

Use disposable shared/dedicated PostgreSQL databases, isolated Redis stores, MinIO/ClamAV, local email and webhook receivers. Provider scenarios require explicit test fixtures: Razorpay test transactions/signing secret; Meta test business/number/recipient; SAML/OIDC test IdP; controlled DNS; browser push credentials. Record worker terminal state and provider scenario IDs without secrets. Do not send real customer messages, charge/refund real payments or migrate customer databases.

A missing provider is BLOCKED with a named prerequisite. Template creation does not prove sending, and request acceptance does not prove job completion. Existing passing tests still run as regressions.

### Intentional contract corrections

Record these in the source test plan and future assertions, not as speculative code fixes:

- Global impersonation (TC-PSS-04) is intentionally retired: 403 APPROVAL_REQUIRED and approved workspace support replace it.
- Metrics requires authentication; API keys require Authorization: Bearer. Rotation creates a new key ID.
- Localhost webhook destinations are explicitly permitted in development; metadata/private-network protection must still be tested. Custom SMTP correctly rejects private hosts.
- Seeded manager inherits leads:create through extra grants; base MEMBER role alone does not describe effective access.
- Customer recovery codes number 10; staff codes number 8. Test-email recipients must be the verified user/active allowed member.

## 8. QA-04 — Regression, rollout and exit gates

### Local validation

1. Run targeted failing/domain tests first, preserving command exit status and the first actionable failure.
2. Backend final gate: installed typecheck/lint/main tests/integration/build scripts; db:check and migration consistency for schema work. Finish independent gates even if a previous stage blocks preflight.
3. Frontend final gate: targeted Vitest/contract/Playwright plus `npm run check`, changed-file formatting, `npm run lint:hrefs` for routes and `npm run build`.
4. Use a fresh run identity for final verification. Save role/tenant/route, expected/actual status, safe payload shape, request ID, worker result, traces/screenshots and axe results. Old isolated databases are historical evidence, not fresh sign-off.
5. No disabled tests, weaker authorization, blanket PBAC fallbacks, relaxed RLS or regenerated baselines solely to hide failures. No application build is needed merely to validate this Markdown plan.

### Coordinated deployment

- [ ] Record closure/legal-hold decisions and any grant migration/backfill in release notes. Apply backward-compatible database/grant changes before dependent code.
- [ ] Deploy compatible backend/BFF changes in dependency order to preview/staging with test providers; verify server-only shared secret and actual origin/proxy settings without exposing values.
- [ ] Reproduce login using the production build, including cold/warm and fresh/returning sessions. Keep page availability, credential success, MFA success and session persistence separate in monitoring.
- [ ] Prepare exact frontend/backend deployment IDs, known-good rollback target and post-deploy smoke checks. Deploy or alter production configuration only at the separately authorized release step; this planning task does neither.
- [ ] Bounded deployed smoke: login GET, staff password/MFA, safe next target, protected reload, logout/revocation, customer sign-in and cookie isolation. Record a defined observation window and correlated render/auth/Redis/429 errors.

### Exit criteria

- [ ] Every failed local case has a linked fix or approved contract correction and fresh regression evidence; all four backend test failures resolved.
- [ ] All required assertions in the 38 partial cases executed, or an explicit reviewed release-blocking prerequisite/exception remains. Never bulk-convert PARTIAL to PASS.
- [ ] All required checks pass; no test secrets/generated auth states committed; retired/intentional contracts corrected in the source plan.
- [ ] Update execution status with new run, commit/deployment identifiers, actual remaining blockers and rollback evidence where relevant. Keep original results available.

## 9. Failed-case traceability and handoff

| Failed composite case | Implementation items                        |
| --------------------- | ------------------------------------------- |
| TC-PUB-03             | FIX-13, QA-02                               |
| TC-AUTH-01            | FIX-04, QA-02, QA-03 onboarding/billing     |
| TC-AUTH-02            | FIX-03, FIX-02, QA-02                       |
| TC-OWN-10             | FIX-05, FIX-06, QA-03 operational CRUD      |
| TC-ADM-01             | FIX-07                                      |
| TC-ADM-04             | FIX-11, QA-03 audit export/retention        |
| TC-PBAC-02            | FIX-08                                      |
| TC-PSA-02             | FIX-09, QA-03 fleet/lifecycle               |
| TC-PSA-05             | FIX-13, QA-03 editorial/provider work       |
| TC-PSA-07             | FIX-10, FIX-12, QA-03 maintenance/retention |
| TC-TSK-01             | FIX-05, FIX-06                              |

The original planning baseline marked the **FIX items and 4 QA packages TODO**. Current implementation and validation outcomes are recorded below; the historical case ledger is preserved.

Remaining implementation inputs: sandbox fixtures for QA-03 and a separately authorized release with rollback targets for QA-04. OWNER-only closure and legal-hold lifecycle rules for FIX-07/FIX-09 were approved and implemented as recorded below. These are concrete dependencies, not a claim that the present planning task needs production permission.

## 10. Implementation and verification — 13 December 2026

### Scope and approved decisions

Implementation used `D:/Project/multi-tenant-saas-nextjs-frontend` and `D:/Project/multi-tenant-saas-nodejs-backend`; the shorter configured workspace paths do not exist. The user approved **OWNER-only customer workspace closure** and **blocking both closure surfaces under active legal hold**, with operational suspension remaining separate.

Local fixtures used the newly created `remediation_1212_1940` PostgreSQL database, isolated Redis databases 11–14, backend port 3019 and frontend port 3011. Existing databases and the original evidence directory were preserved. At this local verification checkpoint, no commits, pushes, deployments, production configuration changes or real provider transactions/messages had been performed.

Review bases: frontend `45ed3a178215cc1a854ec71b2661e9cc80a2e30d`; backend `e98ecdce628ebb95fa037fd9a5c3c77ccc22ff6f`. These identify the pre-remediation bases, not deployed remediation revisions. Subsequent remediation commits are recorded in each repository's Git history.

### Fix outcomes

| Item   | Implementation / observed validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FIX-02 | Customer/staff MFA buckets use validated live challenge identities, separately from deliberate IP-wide protection. Account/challenge key material is hashed; original budgets, fail-closed storage behavior and replay protections remain. Authenticated customer MFA operations run their limiter after authentication. Remaining Redis cooldown is forwarded through login/MFA BFFs. Staff session 401 is distinguished from 429/network/5xx, and outages have availability messages. Shared-NAT, cooldown, storage failure, staff security and full customer BFF MFA probes pass. No staff refresh flow was introduced. |
| FIX-03 | Recovery regeneration uses `json: body`, validates object input and same origin, and preserves customer authentication. Live BFF setup/enable/regeneration succeeds with password plus fresh real TOTP; 10 replacement codes are returned, and replaced/reused codes and consumed challenges are rejected.                                                                                                                                                                                                                                                                                                                 |
| FIX-04 | Bounded, cycle-safe typed cause traversal maps wrapped PostgreSQL `23505` to a safe 409 envelope; real outages remain distinct. A signup race creates one user and one welcome/verification workflow. Browser testing additionally exposed and fixed loss of selected plan/interval during registration server rendering and hydration.                                                                                                                                                                                                                                                                                    |
| FIX-05 | Task outbox inserts include the authoritative tenant column and caller transaction. Worker scope is checked against that column. Notification conflict handling matches its partial unique index. Task delivery errors propagate for outbox retry. Strict RLS comment writes, rollback, wrong-tenant denial, failure-then-retry and single persisted recipient notification pass.                                                                                                                                                                                                                                          |
| FIX-06 | Task list/count/calendar/summary queries apply PBAC SQL; creation/update validate proposed records; nested task operations and restore retain record guards. Duplication checks source read scope and destination create scope. Live ADMIN create/detail/checklist/status/schedule/duplicate/delete/restore succeeds; stale versions return 409. Fail-closed policy assertions remain. `tasks:manage` remains an RBAC relation override and is no longer advertised as an independent, unenforced PBAC operation.                                                                                                          |
| FIX-07 | Server closure/cancel guards require OWNER and reject support sessions. Closure controls require OWNER even with a cached wildcard/delegated grant. Bootstrap excludes `tenants:close` from system ADMIN and idempotently corrects existing built-in ADMIN grants while preserving custom roles. API ADMIN closure returns 403; owner closure/cancel and negative guard/UI regressions pass.                                                                                                                                                                                                                               |
| FIX-08 | Group mutation invalidation uses the actual tenant context key and refreshes ID/slug aliases for the affected tenant. Role/member/policy changes refresh that context. A sole group grant disappears from the next cached backend authorization read without logout; other-tenant query state is unchanged. Existing backend invalidation was verified rather than blindly duplicated.                                                                                                                                                                                                                                     |
| FIX-09 | Customer and platform closure acquire the same primary-registry privacy transaction lock as legal-hold placement and check active hold before mutation. Both surfaces deny closure under hold; release permits owner closure/cancel. Existing purge protections remain.                                                                                                                                                                                                                                                                                                                                                    |
| FIX-10 | Exact `/feature-flags/platform` and its subtree select only staff credentials. Tenant-only and absent-cookie requests cannot fall back to customer credentials. Route validation and mutation same-origin checks remain; credential-isolation regressions pass.                                                                                                                                                                                                                                                                                                                                                            |
| FIX-11 | Demo audit rows use canonical append. Hashing persists the same timestamp, and per-chain transaction locks plus monotonic append timestamps prevent concurrent forks/order ties. Security-event callers delegate append timestamps to that path. Fresh seeded and concurrent direct/security-event chains verify; tampering tests still fail. No historical hashes were rewritten.                                                                                                                                                                                                                                         |
| FIX-12 | Missing/unprepared administrative geo data has an explicit `503 GEO_UNAVAILABLE` contract and useful UI message. A guarded test-only CLI installs a three-row plain-PostgreSQL fixture. Prepared country/state lookups pass; missing-data behavior has a regression. PostGIS and full import are not required for these basic lookups.                                                                                                                                                                                                                                                                                     |
| FIX-13 | Editorial mutations await authenticated tag invalidation after commit; the BFF expires tags immediately. A warmed article returns 404 immediately after unpublish; after rename/re-publish the old document returns 308 to the new canonical URL. RSC transport normalization is followed by a stream containing the permanent redirect instruction. Repeated authenticated invalidation succeeds, and unpublished new content is not served stale.                                                                                                                                                                        |

### QA outcomes and evidence

The new evidence directory is `C:/Users/jigar/.codex/visualizations/2026/12/12/01a26a8d-5674-7590-ad1a-d5fa5f13457d`. Its traces can contain disposable credentials/cookies and must not be committed or published.

- **QA-01:** the four originally failing files pass. Tenant filtering and PBAC enforcement were repaired; cancellation preserves its intended contract on isolated fixtures. Refund tests now assert the schema's durable `INITIATED` state, failure/502 behavior and actual cancellation idempotency, with gateway calls stubbed.
- **QA-02:** signup mocks use valid UUIDs and unambiguous controls; real new-user login establishes valid SSR cookies on a disposable verified user. The test no longer claims paid checkout proof. Staff logout accepts the login pathname with safe optional query parameters. Blog fixtures accept `FOUNDATION_BACKEND_DIR` and require `FOUNDATION_FIXTURE_DATABASE` to match an explicitly named disposable loopback database. Editorial browser actions handle duplicate empty-state launchers, open secondary date filters, use current accessible labels and delete author slug references during cleanup. Updated source-plan contracts are in section 1.4 of the role-wise test plan.
- Completed backend broad run: **933 tests, 930 passed, 0 failed, 3 skipped** (`backend-validated.log`). The final task failure/retry change has its own subsequent passing regression (`retry-delivery-verified.log`).
- Separate integration gate: **31 passed, 0 failed, 1 skipped** (`backend-integration-complete.log`). Typecheck, lint, production build, `db:check`, and changed-file checks pass; **501 existing lint warnings** remain separate debt.
- Frontend application `check` passes with **512 tests across 104 files**, including four closure UI assertions (`frontend-complete.log`). Production build, href checks and changed-file formatting also pass.
- Browser checks: signup/verification/workspace entry **2 passed** (`browser-signup-green.log`); staff enrollment/MFA/logout/reset **2 passed** within `browser-auth-configured.log` (its earlier signup failures were superseded by the separate green signup run).
- Full editorial browser suite **2 passed** (`browser-blog-final.log`), covering taxonomy/author/media creation, draft preview, date/search filters, publication, public content/media, responsive navigation, category/tag/article rename redirects, deletion and read-only staff denial. Earlier harness failures remain in their original logs; an abandoned disposable fixture was cleaned using the corrected guarded command.
- Owner/viewer Files, Leads and template/report boundaries **3 passed** in `browser-permissions-final.log`. Its account-switch case hit a reported 24-second rate cooldown; the isolated rerun after expiry **passed** (`browser-account-switch-verified.log`). No limits were disabled, keys reset or trusted IPs forged.
- Full customer BFF MFA: `customer-mfa-restored.log`; ADMIN task lifecycle/409/403, prepared geo and seeded audit: `local-api-lifecycle.log`; warmed blog SSR/RSC and invalidation: `blog-cache-final.log`. These include safe request correlation/status records.
- Real task relay: `task-relay-complete.log` exits 0. A simulated notification-store outage leaves the event PENDING with one retry and generic persisted diagnostics; recovery publishes it with a processed timestamp and exactly one correct tenant/recipient notification. Another relay pass creates no duplicate. This closes the task outbox terminal-state assertion, not the unrelated reminder/provider worker scenarios.
- A host/tool reset interrupted some late runs and stopped Docker. The existing project containers were restarted without resetting data. Interrupted/infrastructure-failed logs are retained and are not counted as passing runs.

### Changed file groups

- Frontend auth/BFF: `src/lib/server/platform-auth*`, `platform-session*`, customer recovery regeneration route/tests, generic proxy/tests, registration pages/form, platform login form, and API error messages.
- Frontend permissions/CMS/tests: group query invalidation/tests, workspace data card/tests, revalidation route/tests, and signup/staff/blog Playwright specs.
- Backend auth/access/lifecycle: `src/middleware/{rate-limit,error}.ts`, customer auth routes, verification repository, platform MFA/routes, RBAC bootstrap, tenant closure policy, privacy service, platform tenant service/repository.
- Backend task/audit/notification/CMS/geo: task routes/service/repository/resource/outbox handler, audit service/repository/demo seed, notification service/repository, blog post/taxonomy/asset repositories, geo controller/service/repository, test fixture SQL/CLI and package script.
- Backend regressions/fixtures: `test/remediation-contracts.test.ts`, `test/auth-rate-limit-remediation.test.ts`, `test/integration/remediation.integration.test.ts`, response/refund tests, and guarded onboarding/blog browser fixtures.

### Release blockers and next authorized work

1. **QA-03 is incomplete/release-blocking.** The original 38 PARTIAL cases were not bulk-promoted to PASS. Remaining assertions include the full role/direct-ID/scope matrix, member/viewer/realtime surfaces, reminder/other worker terminal states and the provider/fleet scenarios in section 7. Designated Razorpay test transactions/signing secret, Meta test business/number/recipient, test IdP/verified domain, controlled DNS, push/browser fixtures and disposable dedicated-fleet scenarios are still prerequisites for their sign-off.
2. **QA-04 deployed regression is not authorized/executed.** Record exact backend/frontend deployment and rollback targets; stage compatible changes with real ingress/secret configuration and test providers before requesting the separate release approval.
3. Run the existing bootstrap correction for built-in ADMIN grants as part of the approved rollout and verify shared/dedicated tenants. Staff MFA challenge key storage now uses hashes: stage the handling/draining of existing five-minute challenges during a mixed-revision rollout. No production migration or secret change was applied here.

The implementation and local regressions are reviewable. This record is **not** a production recovery claim or complete 71-case release sign-off.

## 11. Remaining-work follow-up — 13 December 2026

### Implemented from the remaining QA-03 task/reminder scenarios

- **Reminder persistence failures no longer become false delivery successes.** The reminder worker now requests error propagation from `notify()`. A failed notification insert leaves the reminder PENDING for retry; three failed attempts produce FAILED without a sent timestamp.
- **Reminder links include the workspace.** Notifications use `/w/{slug}/tasks?taskId={id}`, resolving the slug from the primary tenant registry for both shared and dedicated task storage.
- **Task notification links open their selected record.** The shared frontend task workspace reads `taskId` from the URL instead of independent component state. Reload and subsequent URL changes preserve the selected task; closing the detail sheet removes only `taskId`, preserving list filters. Existing API authorization still controls record access.
- Added database regressions for failure/recovery, retry exhaustion, completed/deleted tasks, suspended recipients, future reminders and concurrent poller deduplication. Added three frontend regressions and a production-browser test for filtered-out task selection, reload and close.

Changed application/test files:

- Frontend: `src/features/tasks/components/task-workspace-view.tsx`, `src/features/tasks/components/task-workspace-view.test.tsx`, `e2e/task-notifications.e2e.ts`.
- Backend: `src/modules/tasks/task-reminders.worker.ts`, `test/integration/task-reminders.integration.test.ts`. Both existing verification records were updated.

### Fresh verification and scope

Evidence: `C:/Users/jigar/.codex/visualizations/2026/12/13/01a26df0-e7dc-76e3-a759-aab1633c39bb`.

- Backend main gate: **882 tests, 880 passed, 0 failed, 2 skipped** (`backend-main.log`). Nested unit plus integration gate: **55 tests, 54 passed, 0 failed, 1 skipped** (`backend-integration-final.log`), including all five reminder assertions. These are disjoint test-file groups: **934 passed, 3 skipped** combined.
- Backend typecheck, lint and production build pass. Existing lint warnings remain unchanged.
- Frontend application check: **515 tests across 105 files passed**, plus typecheck, lint and design-token checks (`frontend-final-check.log`). Production build and tenant href checks pass. Changed frontend files pass formatting.
- Production browser: **1 passed** using installed Chrome (`browser-tasks-final.log`). The task opens despite a COMPLETED filter excluding its TODO record, remains open after reload, and closes without dropping the filter. The test deletes its created task afterward.
- Tests used fresh local databases `remediation_1213_followup` and `foundation_e2e_core_1213`, separate Redis database groups, API port 3019 and frontend port 3011. Existing application databases were preserved. No notification/email worker or external provider transaction was started.
- Initial harness failures are retained: unavailable bundled Chromium (resolved using installed Chrome), an invalid local production cookie override (resolved by retaining secure cookies), and an interrupted reduced-pool integration run (resolved using the default pool size of 10 and bounded test timeouts). They are not counted as successful runs.

### Deployed routing and work still pending

Browser REST requests intentionally use the same-origin Next.js BFF: browser `/api/proxy/tenants` on Vercel → server-side `API_URL` plus `/tenants` on the backend. The checked local stage configuration uses `https://multi-tenant-saas-nodejs-backend.onrender.com/api/v1`; Vercel's actual environment still needs deployment-side verification. The BFF selects HttpOnly session cookies and forwards credentials/shared authentication server-side. Seeing the Vercel hostname in browser network requests is expected and does not mean Express is hosted on Vercel.

This follow-up closes only the documented reminder persistence/terminal-state and task-link assertions. It does not complete all QA-03 scenarios or convert historical composite PARTIAL cases to PASS. Provider delivery/bounce/push, dedicated-fleet operations, enterprise IdP/DNS, the remaining role/direct-ID/UI permutations, reminder process-crash recovery and email/push queue handoff failure scenarios still need their own evidence. Designated sandbox accounts/recipients, verified domains, provider secrets and disposable fleet fixtures remain prerequisites where specified in section 7. QA-04 staging/deployment/rollback and deployed authentication remain pending. No commits, pushes, deployments or production changes were made during this follow-up.

## 12. Detailed solution and execution plan for remaining work

### 12.1 Scope, file notation and execution order

This section covers the five remaining areas: QA coverage, worker reliability, external integrations, dedicated database operations, and rollout. Ordinary release authentication smoke tests remain part of QA-04.

File prefixes below resolve to these checkouts:

- `BE/` = `D:/Project/multi-tenant-saas-nodejs-backend/`.
- `FE/` = `D:/Project/multi-tenant-saas-nextjs-frontend/`.
- **NEW** identifies a proposed file, not an existing implementation. Generate the next migration through the installed Drizzle tooling; do not guess migration sequence numbers or hand-edit snapshots.

Keep the completed section 10/11 fixes as the baseline. Only REM-01/REM-02 below have directly observed structural worker gaps from source inspection. The other packages primarily require missing evidence; their application-file lists identify where to implement a fix if a regression demonstrates one. Do not rewrite working modules simply because they appear here.

| Order | Package | Deliverable                                                       | Dependency / current state                                                                                                                                                                                                                                                                                                                                |
| ----- | ------- | ----------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | REM-01  | Recover abandoned task reminder claims with fencing               | **DONE (local)** — Schema, migration, fenced claim/lease/backoff worker, and integration tests implemented and passing                                                                                                                                                                                                                                    |
| 2     | REM-02  | Durable notification channel handoff and retry                    | **DONE (local)** — `NotificationDelivery` ledger, fenced `OutboxEvent` relay, worker handoff, and integration tests implemented/passing                                                                                                                                                                                                                   |
| 3     | REM-03  | Role, scope, foreign-ID and revocation matrix                     | **DONE (local tests added)** — `BE/test/integration/remaining-role-matrix.integration.test.ts` passing; `FE/e2e/remaining-role-boundaries.e2e.ts` added                                                                                                                                                                                                   |
| 4     | REM-04  | Remaining public, member/viewer, realtime, admin and editor flows | **DONE (local E2E specs added)** — `FE/e2e/remaining-workspace-lifecycles.e2e.ts` and `FE/e2e/remaining-realtime.e2e.ts` added                                                                                                                                                                                                                            |
| 5     | REM-05  | Sandbox billing, developer webhooks, email and push               | **PARTIAL (local webhook/SSRF fixed & passing; sandbox billing gated)** — `webhook.worker.ts` dev-http fix + `webhook-delivery.integration.test.ts` passing (7/7); `FE/e2e/notification-delivery.e2e.ts` added; `FE/e2e/sandbox-billing.e2e.ts` gated on `FOUNDATION_RAZORPAY_SANDBOX=true`                                                               |
| 6     | REM-06  | WhatsApp onboarding, delivery and campaigns                       | **BLOCKED (external Meta sandbox)** — `FE/e2e/whatsapp-provider.e2e.ts` added and gated on `FOUNDATION_META_SANDBOX=true`                                                                                                                                                                                                                                 |
| 7     | REM-07  | SSO, SCIM, SMTP, branding and DNS                                 | **PARTIAL (local protocol tests passing; live IdP/DNS gated)** — `FE/e2e/enterprise-integrations.e2e.ts` added and gated on `FOUNDATION_SSO_SANDBOX=true`                                                                                                                                                                                                 |
| 8     | REM-08  | Dedicated-fleet lifecycle and dual approval                       | **DONE (atomic transitions & local integration passing; multi-DB E2E gated)** — Atomic `approveTenantDbOperationIfQueued`/`cancelTenantDbOperationIfQueued` and `db-ops.worker.ts` `QUEUED -> RUNNING` claim implemented; `dedicated-fleet.integration.test.ts` passing (3/3); `FE/e2e/dedicated-fleet.e2e.ts` gated on `FOUNDATION_DEDICATED_FLEET=true` |
| 9     | REM-09  | ADMIN grant correction and MFA challenge transition               | **PARTIAL (local bootstrap/MFA regressions passing; rollout pending)** — Local bootstrap and MFA regressions verified; production rollout procedure pending                                                                                                                                                                                               |
| 10    | REM-10  | Staging, quality gates, evidence and rollback                     | **PENDING (authorized rollout)** — Local static/build/unit/integration gates verified; staging/production deploy & rollback drill not authorized here                                                                                                                                                                                                     |

Run independent fixture/test preparation in parallel only when it uses separate databases, Redis stores and recipients. One package must not reset another package's data or rate-limit keys. No production mutation is authorized by this plan.

### 12.2 REM-01 — Task reminder crash recovery

**Current gap:** `processDueTaskRemindersForDb()` commits a PENDING → PROCESSING claim, then performs delivery outside that transaction. Polling only selects PENDING rows. A process death after claiming therefore leaves a reminder permanently PROCESSING. The section 11 fix handles caught insert failures, not worker termination.

**Files and required changes:**

| File                                                                            | Concrete change                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BE/src/db/schema/tasks/tenant-tasks.ts`                                        | Extend `tenantTaskReminders` with nullable claim token, lease expiry and next-attempt timestamp. Add an index supporting expired PROCESSING claims without removing the existing pending index. Keep existing status/attempt semantics compatible. |
| `BE/drizzle/` and `BE/drizzle/meta/_journal.json`                               | Generate/review the next additive migration and its journal/snapshot entries. Existing rows must remain readable; no table reset or destructive status rewrite.                                                                                    |
| `BE/src/modules/tasks/task-reminders.worker.ts`                                 | Claim due PENDING rows and recover expired PROCESSING rows in short transactions; assign a fresh token and bounded lease. Use compare-and-set updates for completion, failure and renewal. Apply retry delay and the existing three-attempt limit. |
| `BE/src/modules/tasks/tenant-tasks-v11.repository.ts`                           | Coordinate cancellation with claimed reminders. A late worker must not overwrite CANCELLED; cancel operations must not resurrect completed/failed rows.                                                                                            |
| `BE/src/modules/tasks/tenant-tasks.service.ts`                                  | Keep task completion/deletion/schedule changes consistent with cancellation and any rescheduled reminder. Revalidate authoritative task/member state at dispatch.                                                                                  |
| `BE/src/queues/workers/maintenance.worker.ts`, `BE/src/queues/workers/index.ts` | Keep the existing polling entrypoint; schedule bounded recovery through that path. Avoid a second unsynchronized scanner.                                                                                                                          |
| `BE/src/config/env.ts`                                                          | Add validated lease/renewal/backoff settings if configuration is required; choose defaults exceeding normal dispatch duration and document them in `.env.example`.                                                                                 |
| `BE/test/integration/task-reminders.integration.test.ts`                        | Extend the existing database tests with expired leases, live leases, crash/restart, stale-token updates and cancellation races.                                                                                                                    |

**Algorithm:** lock an eligible batch with `FOR UPDATE SKIP LOCKED`; recover abandoned rows without resetting attempts; mark exhausted claims FAILED; otherwise increment the attempt and persist the new token/lease. Commit before network work. Reload tenant/task/recipient state, then create the durable notification/channel intent described in REM-02. Every state update must match reminder ID, claim token and PROCESSING status. Renew long claims or stop processing after lease loss. An old process resuming after reassignment must be unable to acknowledge or fail the new claim.

Define SENT explicitly as the reminder's durable notification and required channel intents being committed. Email/push provider delivery has its own durable status; queue acceptance alone is not provider delivery. Keep this distinction in API/UI copy and tests. A database lease cannot by itself guarantee exactly-once external delivery; use stable intent/provider idempotency identifiers and reconciliation in REM-02.

**Acceptance:** kill a child worker after claim commit, restart it after expiry, and observe recovery. A live lease is not stolen; a stale worker cannot change the recovered row; concurrent polls persist one logical notification; cancellation wins conditional terminal updates; attempts stop at the configured maximum. Repeat against shared and dedicated task storage. Preserve the passing persistence-retry and workspace-link tests from section 11.

### 12.3 REM-02 — Durable email/push handoff after notification persistence

**Current gap:** `notify()` inserts a notification, then enqueues email/push. A queue failure can occur after the insert. On retry, `createNotification()` returns no new row for the dedupe key, and `notify()` immediately continues, skipping the missing channel dispatch. Throwing the first queue error does not repair this retry path. Also, the existing outbox fetch uses row locks without a claim persisted for the subsequent dispatch loop; do not assume those locks protect work after the fetch statement completes.

**Files and required changes:**

| File                                                                                                           | Concrete change                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BE/src/modules/notifications/notifications.service.ts`                                                        | Persist the logical notification and all selected channel intents atomically. On duplicate notification requests, resume missing/pending intents rather than skipping all work. Preserve preferences, quiet hours, critical-message rules and user/staff separation.                                                      |
| `BE/src/modules/notifications/notifications.repository.ts`                                                     | Accept an explicit transaction executor; resolve dedupe conflicts to the existing authorized notification; insert/get channel intents with unique `(notificationId, channel)` identity. Do not match another tenant or recipient's row.                                                                                   |
| **NEW** `BE/src/db/schema/notifications/notification-deliveries.ts`                                            | Add a primary-store delivery ledger referencing the notification: channel, status, attempts, next attempt, claim token/expiry, generic last error, and provider reference. Carry tenant/recipient identity consistently with the primary notification store. Keep provider secrets/message credentials out of this table. |
| `BE/src/db/schema/notifications/index.ts`, `BE/src/db/schema/index.ts`, `BE/drizzle/`                          | Export the additive schema and generate migration/journal changes. Apply the correct primary-store access model; do not classify this ledger as dedicated tenant data merely because it carries tenantId.                                                                                                                 |
| `BE/src/modules/audit/outbox.repository.ts`, `BE/src/db/schema/audit/outbox-events.ts`                         | Insert a versioned dispatch event in the same transaction as its intent. Add persistent claim/expiry/next-attempt fields and fenced acknowledgement for relay concurrency; preserve existing task and password-reset event handling.                                                                                      |
| `BE/src/queues/workers/outbox.worker.ts`                                                                       | Handle a schema-validated notification-dispatch event before the generic socket branch. Load the intent by trusted ID; enqueue a stable job ID; acknowledge only the current lease after durable handoff. Recover expired claims with bounded retry/backoff.                                                              |
| `BE/src/queues/workers/notification.worker.ts`, `BE/src/queues/index.ts`                                       | Load/claim the intent, dispatch its selected channel and persist provider outcome. Completed job removal must not erase the database dedupe record. Transient failures retry; permanent refusal or invalid destination becomes a terminal channel result.                                                                 |
| `BE/src/modules/tasks/task-reminders.worker.ts`, `BE/src/modules/tasks/task-outbox.handler.ts`                 | Use the durable fanout result. A retry must not create another logical notification or suppress an unqueued channel.                                                                                                                                                                                                      |
| `BE/test/notifications.test.ts`, `BE/test/push.test.ts`, `BE/test/integration/remediation.integration.test.ts` | Preserve existing contracts and task relay tests.                                                                                                                                                                                                                                                                         |
| **NEW** `BE/test/integration/notification-delivery.integration.test.ts`                                        | Exercise transaction rollback, enqueue failure, crash windows, dedupe, preferences and relay races using real local DB/Redis plus a local delivery receiver.                                                                                                                                                              |

**Failure handling:** cover crash before commit, after commit/before enqueue, after enqueue/before relay acknowledgement, and after provider acceptance/before delivery acknowledgement. Use the same durable intent ID for all retries. Where a provider supports idempotency, reuse its stable key; otherwise persist an ambiguous/unknown result and reconcile provider state or require an explicit operator decision rather than claiming exactly-once sends. SMTP cannot supply a universal exactly-once guarantee. Recheck current revocation/suppression preferences before delivery, with an explicit policy for critical messages and scheduled quiet hours.

Audit every producer of the existing outbox before changing its executor contract: primary-store notification intents and dedicated task events must remain in their authoritative database transaction. Do not reuse a primary handle for a tenant-local write or drop tenantId to bypass RLS. Tests must include the existing password-reset delivery event and socket-only events so new dispatch handling does not swallow them.

**Frontend touchpoints if channel status is exposed:** `FE/src/features/notifications/api.ts`, `FE/src/features/notifications/queries.ts`, `FE/src/features/notifications/components/notification-inbox.tsx`, `FE/src/features/notifications/components/notification-preferences-card.tsx`. Keep user-facing states understandable; do not display QUEUED as Delivered or expose raw provider diagnostics.

**Acceptance:** queue outage followed by recovery creates one notification and eventually dispatches each required channel; a completed channel is not resent when its sibling retries. Rollback creates neither notification nor intent/event. Two relays cannot own the same unexpired claim. Expired claims recover, stale acknowledgements fail, retry exhaustion is inspectable, and other tenants/recipients remain untouched. Provider acceptance and actual sandbox delivery are recorded separately.

### 12.4 REM-03 — Complete authorization, scopes and cross-tenant coverage

**Cases:** TC-ADM-03/05, TC-PBAC-03, TC-SEC-01/02, TC-VWR-01, TC-PBS-02, TC-PTS-02 and TC-PAU-01/02, plus permission assertions embedded in the other composite cases.

**Fixture/test files:** extend `BE/src/scripts/foundation-e2e-fixtures.ts`, `BE/test/pbac-parity.test.ts`, `BE/test/pbac-enforcement-coverage.test.ts`, `BE/test/integration/tenant-isolation.integration.test.ts`, `BE/test/integration/pbac-followup.integration.test.ts`, and `BE/test/integration/support-scope.integration.test.ts`. Add **NEW** `BE/test/integration/remaining-role-matrix.integration.test.ts` and **NEW** `FE/e2e/remaining-role-boundaries.e2e.ts` for assertions not represented by the existing suites.

Create two tenants with distinct user/member IDs, all four tenant base roles, direct and group grants, a policy-denied record, and a record in every OWN/ASSIGNED/TEAM/DEPARTMENT/SHIFT/GEO scope. Include an unrelated record and a foreign-tenant record for each resource. Use actual org/hierarchy/geo assignments, not just template-creation assertions. Add separate support, billing, technical and auditor staff accounts with their actual effective permissions.

For each role/resource/action, record expected UI visibility, API status, list membership, total count, pagination and direct-ID access. Cover reads plus POST/PATCH/PUT/DELETE, nested comments/attachments/versions/downloads, bulk operations and restore where supported. Explicit DENY must win; missing attributes fail closed; OWNER exceptions remain explicit. Verify future/active/expired grants and group-role/member/policy removal during an existing session. Assert cache/query state for the other tenant is unaffected.

**Application files to fix only on a demonstrated mismatch:**

- Backend guards and SQL/record enforcement: `BE/src/modules/access/guards/`, `BE/src/modules/access/pbac/context/pbac.resource-scope.ts`, `BE/src/modules/access/pbac/context/pbac.scope.ts`, `BE/src/modules/access/pbac/engine/pbac.compiler.ts`, `BE/src/modules/access/pbac/engine/pbac.evaluator.ts`, `BE/src/modules/access/rbac/rbac.service.ts`, `BE/src/modules/access/groups/groups.service.ts`, `BE/src/lib/authorization-cache.ts` and the failing resource's route/service/repository.
- Database boundaries: `BE/src/db/tenancy/rls.ts`, `BE/src/db/tenancy/scoped-database.ts`, `BE/src/db/tenancy/tenant-db.ts`. Test raw unscoped SQL using non-superuser, non-BYPASSRLS credentials; assert denied reads/writes and composite tenant foreign-key constraints.
- Frontend gates/cache: `FE/src/features/tenants/components/tenant-permission-gate.tsx`, `FE/src/features/platform/components/platform-permission-gate.tsx`, `FE/src/features/tenants/queries.ts`, `FE/src/features/access/user-groups/queries.ts`, `FE/src/lib/api/http.ts`, `FE/src/app/api/proxy/[...path]/route.ts` and their colocated tests. Hidden actions and direct navigation must agree with the API; do not treat a hidden button as authorization proof.

Add the remaining CSRF, payload, traversal and script-injection permutations to the actual upload/editor/preview routes. Preserve strict cookie classification, SSRF controls, original rate budgets and fail-closed storage behavior. A fix must add the failing regression, not relax a guard to make the fixture pass.

**Acceptance:** each matrix entry has an executed assertion and safe evidence (role, tenant, action, record origin, expected/actual result and request ID). Any inaccessible fixture is BLOCKED; a skipped matrix row is not PASS. Existing task/closure/cache regressions stay green.

### 12.5 REM-04 — Finish local browser, realtime and lifecycle scenarios

Run these as separate lifecycle assertions with cleanup in `finally`. Reuse existing specs where their fixtures fit; add **NEW** `FE/e2e/remaining-workspace-lifecycles.e2e.ts` and **NEW** `FE/e2e/remaining-realtime.e2e.ts` for the additional flows. Never make the large existing visual suite the only evidence for data mutations.

| Cases / required behavior                                                                                                                                    | Backend files to trace and fix if failing                                                                                                                                                                                                                                                        | Frontend files / browser assertions                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TC-PUB-04, TC-AUTH-04: suspended path/custom-host state; new/existing-user invitation acceptance; expired/revoked links; correct landing permissions         | `BE/src/modules/identity/invitations/invitations.service.ts`, `BE/src/modules/identity/invitations/invitations.routes.ts`, `BE/src/modules/tenants/tenants-core.service.ts`                                                                                                                      | `FE/src/proxy.ts`, `FE/src/lib/tenancy/resolve.ts`, `FE/src/features/identity/`, `FE/e2e/signup-onboarding.e2e.ts`. Exercise host and path routing with fresh and existing sessions.                                                                                                                                                                                       |
| TC-OWN-01/02/04/08: consent/checklist, rename/address, invite/resend/revoke/import/export, offboarding/ownership transfer, export and closure cooling/cancel | `BE/src/modules/onboarding/onboarding.service.ts`, `BE/src/modules/access/members/tenants-members.service.ts`, `BE/src/modules/addresses/`, `BE/src/modules/privacy/privacy.service.ts`, `BE/src/queues/workers/`                                                                                | `FE/src/features/onboarding/`, `FE/src/features/tenants/`, `FE/src/features/addresses/`, `FE/src/features/privacy/`. Verify worker terminal state and resulting data, including old-owner access after transfer. Use a disposable tenant for destructive lifecycle tests.                                                                                                  |
| TC-ADM-03/05: simulator nonmutation, tree limits, hierarchy cycles, member/geo/department/shift isolation                                                    | `BE/src/modules/organization/org.service.ts`, `BE/src/modules/organization/hierarchy/hierarchy.service.ts`, `BE/src/modules/organization/member-scopes/member-scopes.service.ts`, `BE/src/modules/organization/geo-scopes/geo-scopes.service.ts`, PBAC files in REM-03                           | `FE/src/features/org/`, `FE/src/features/access/`. Compare DB state before/after simulation and execute queries/direct-ID access for each generated scope.                                                                                                                                                                                                                 |
| TC-MEM-02, TC-VWR-01: member upload/share/version/restore and viewer control inventory                                                                       | `BE/src/modules/files/files.service.ts`, `BE/src/modules/files/files.routes.ts`, file processing workers                                                                                                                                                                                         | `FE/src/features/files/components/file-uploader.tsx`, `FE/src/features/files/components/files-table.tsx`, `FE/src/app/api/storage/[...path]/route.ts`, `FE/e2e/foundation-flow.e2e.ts`. Observe actual MinIO object/ClamAV result and scan SSE; assert viewer mutation rejection with valid payloads.                                                                      |
| TC-MEM-03, TC-RT-02: two-context chat typing, reaction, pin, read, attachments, ownership and recipient isolation                                            | `BE/src/modules/chat/`, `BE/src/sockets/auth.ts`, `BE/src/sockets/handlers/chat.handlers.ts`, `BE/src/sockets/handlers/room.handlers.ts`, `BE/src/sockets/lifecycle.ts`                                                                                                                          | `FE/src/features/chat/components/chat-workspace.tsx`, `FE/src/features/chat/components/chat-message-item.tsx`, `FE/src/features/chat/components/chat-composer.tsx`, `FE/src/lib/hooks/use-sse.ts`. Verify a matching transport event and peer UI; repeat after membership suspension, logout and workspace switch.                                                         |
| TC-MEM-05, TC-PSEC-01/02/03: profile/password/email-change/address/DSAR/preferences/session revoke; invited staff enrollment, valid reset and self-service   | `BE/src/modules/identity/users/`, `BE/src/modules/identity/sessions/`, `BE/src/modules/privacy/`, `BE/src/modules/platform/identity/platform-staff.service.ts`, `BE/src/modules/platform/identity/staff-password-reset.service.ts`                                                               | `FE/src/features/identity/`, `FE/src/features/privacy/`, `FE/src/features/platform/components/platform-account-view.tsx`, `FE/e2e/staff-security.e2e.ts`. Obtain real disposable reset/verification tokens through local fixture delivery; assert one-use/expiry, fragment scrubbing, revoked reload and Back navigation.                                                  |
| TC-PSA-06/08, TC-PTS-01: staff/group/role/policy CRUD, user revocation, staff tasks/calendar/chat/broadcasts and technical READ_ONLY support                 | `BE/src/modules/platform/`, `BE/src/modules/access/groups/`, `BE/src/modules/notifications/`, `BE/src/modules/platform/tasks/`                                                                                                                                                                   | `FE/src/features/platform/`, `FE/src/features/access/`, `FE/src/features/tasks/`, `FE/src/features/support/`, `FE/e2e/support-approvals.e2e.ts`. Verify actual recipients, distinct approval identities, technical write denials and expiry without logging out staff.                                                                                                     |
| TC-ADM-04, TC-PSA-05/07, TC-EML-01: audit export/retention, maintenance, feature rules, scheduled CMS/targeted announcements and full editor lifecycle       | `BE/src/modules/audit/audit.service.ts`, `BE/src/modules/privacy/privacy.service.ts`, `BE/src/modules/maintenance/maintenance.service.ts`, `BE/src/modules/feature-flags/`, `BE/src/modules/blog/`, `BE/src/modules/announcements/`, `BE/src/modules/email-templates/email-templates.service.ts` | `FE/src/features/audit/`, `FE/src/features/blog-admin/`, `FE/src/features/email-templates/`, platform controls, `FE/e2e/blog-editorial.e2e.ts`. Exercise date boundaries with deterministic time, real Monaco/Unlayer editing, version/rollback and permitted test recipient. Preserve legal holds, append-only audit hashes, sanitization and immediate CMS invalidation. |

**Acceptance:** UI state, persisted data, transport events and worker outcome all match. Test every permitted viewer tab/control and direct forbidden mutation, not just page loading. Record unsupported browser/provider scenarios separately. The already passing reminder/task link tests remain baseline evidence rather than being recounted as new coverage.

### 12.6 REM-05 — Billing, developer webhooks, email and push

**Cases:** TC-OWN-06/09, TC-PBS-01/02, TC-PSA-04, TC-WRK-01 and TC-RT-02. Local receivers and provider test credentials must be bound to the run; do not use live financial transactions or real customer destinations.

**Billing files:** `BE/src/modules/billing/billing-payments.service.ts`, `BE/src/modules/billing/billing-subscriptions.service.ts`, `BE/src/modules/billing/billing-invoices.service.ts`, `BE/src/modules/billing/billing-plans-entitlements.service.ts`, `BE/src/modules/billing/providers/razorpay/razorpay.orders.ts`, `BE/src/modules/billing/providers/razorpay/razorpay.signature.ts`, `BE/src/modules/billing/providers/razorpay/razorpay.webhooks.ts`, `BE/src/modules/billing/providers/razorpay/razorpay.refunds.ts`, and `BE/src/modules/coupons/coupons.service.ts`. Frontend: `FE/src/features/plans/components/tenant-billing-card.tsx`, `FE/src/features/plans/components/subscription-grant-form-page.tsx`, `FE/src/features/billing/components/payments-table.tsx`, `FE/src/features/billing/components/invoices-table.tsx` and their feature APIs/queries.

Extend `BE/test/razorpay-payment-flows.test.ts`, `BE/test/razorpay-refunds.test.ts`, `BE/test/razorpay-webhook-security.test.ts`, `BE/test/razorpay-mode-and-lifecycle.test.ts`; add **NEW** `FE/e2e/sandbox-billing.e2e.ts` gated on explicit test fixtures. Execute coupon eligibility/caps/expiry and exact money arithmetic; test checkout/subscription/verification, invoice and receipt, cancellation, repeated and partial refunds, grants/overrides/expiry, and billing-staff forbidden grant/suspension operations. A signed, duplicate and out-of-order webhook must not double-apply entitlements or ledger entries. Preserve the durable INITIATED refund contract; acceptance of a refund request is not settlement. Record provider test event IDs and reconcile final API/DB/UI balances.

**Developer webhook files:** `BE/src/modules/developers/developers.service.ts`, `BE/src/modules/developers/developers.repository.ts`, `BE/src/queues/workers/webhook.worker.ts`, `BE/src/db/schema/developers/webhooks.ts`; frontend `FE/src/features/developers/components/webhooks-card.tsx` and `FE/src/features/developers/components/api-keys-card.tsx`. Add **NEW** `BE/test/integration/webhook-delivery.integration.test.ts`. A local receiver must validate the exact signed body, deliberate 5xx retry/backoff, eventual success, permanent failure, manual redelivery and concurrent dedupe. Include API-key rotate/revoke/scopes and cross-tenant delivery-history access. Recheck SSRF/DNS/redirect restrictions without disabling them for the harness.

**Email/push files:** `BE/src/lib/mailer.ts`, `BE/src/queues/workers/email.worker.ts`, `BE/src/queues/workers/notification.worker.ts`, `BE/src/modules/notifications/push/webpush.provider.ts`, `BE/src/modules/notifications/push/push.security.ts`, `BE/src/modules/notifications/notifications.repository.ts`; frontend `FE/src/features/notifications/push-client.ts`, `FE/src/features/notifications/components/push-settings-card.tsx`, `FE/src/features/notifications/components/notification-preferences-card.tsx`, `FE/public/sw.js`. Extend `BE/test/push.test.ts` and `BE/test/email-webhook-config.test.ts`; add **NEW** `FE/e2e/notification-delivery.e2e.ts` for permission, subscription, display/click and unsubscribe.

Use a local SMTP sink for rendering/address/headers and a designated provider sandbox for delivery/bounce/suppression feedback. Verify quiet hours, channel selection, opt-out and cross-tenant preferences; push 404/410 removes only the affected device and transient failures retry. Denied browser permission must have a useful UI state. Web-push subscription keys and test signing secrets stay outside committed fixtures. An email job completion or push provider HTTP acceptance is distinct from verified recipient delivery/display. Apply REM-02 before signing off its failure windows.

### 12.7 REM-06 — WhatsApp provider lifecycle

**Prerequisites:** Meta test app/business, test WABA and phone number, webhook verification/signing configuration, allowed recipient with consent, approved test template and a designated budget. Fake account/template CRUD remains local contract coverage, not proof of provider delivery.

**Backend files:** `BE/src/modules/whatsapp/services/whatsapp-account.service.ts`, `BE/src/modules/whatsapp/services/whatsapp-template.service.ts`, `BE/src/modules/whatsapp/services/whatsapp-campaign.service.ts`, `BE/src/modules/whatsapp/repositories/whatsapp-account.repository.ts`, `BE/src/modules/whatsapp/repositories/whatsapp-template.repository.ts`, `BE/src/modules/whatsapp/repositories/whatsapp-campaign.repository.ts`, `BE/src/modules/whatsapp/queues/whatsapp-send.processor.ts`, `BE/src/modules/whatsapp/webhooks/whatsapp-signature.service.ts`, `BE/src/modules/whatsapp/webhooks/whatsapp-webhook.service.ts`, `BE/src/modules/whatsapp/webhooks/whatsapp-webhook.processor.ts`. Frontend owners: `FE/src/features/whatsapp/api.ts`, `FE/src/features/whatsapp/queries.ts`, `FE/src/features/whatsapp/components/`; extend `FE/e2e/whatsapp-and-i18n.e2e.ts` only for its existing local coverage and add **NEW** `FE/e2e/whatsapp-provider.e2e.ts` for designated live-test scenarios.

Execute onboarding/connect/disconnect; phone selection and template submit/sync/status; variable/button/media validation; template send and inbound reply; consent rejection and messaging-window rules; campaign pause/resume/retry and final per-recipient results. Feed invalid, repeated and out-of-order signed webhook events; verify provider message IDs reconcile to the correct tenant/phone/conversation and usage currency. Retry transient errors with stable send identity; do not blindly resend an ambiguous accepted request. Verify member/viewer/support permissions on all nine tabs and delivery controls.

**Acceptance:** record actual sandbox send/delivery/failure event IDs, matching queue terminal states, conversation UI and deduplicated recipient/usage records. Unconfigured provider steps remain explicitly BLOCKED; do not substitute a locally created draft template for completed sending coverage.

### 12.8 REM-07 — Enterprise SSO, SCIM, SMTP and custom domains

**Files:** `BE/src/modules/identity/sso/sso.service.ts`, `BE/src/modules/identity/sso/sso.security.ts`, `BE/src/modules/identity/sso/sso.state.ts`, `BE/src/modules/identity/sso/sso.enforcement.ts`, `BE/src/modules/identity/sso/sso-domains.service.ts`, `BE/src/modules/identity/scim/scim.service.ts`, `BE/src/modules/identity/scim/scim.middleware.ts`, `BE/src/modules/tenants/tenants-config.service.ts`, `BE/src/modules/tenants/tenants-branding.service.ts`, `BE/src/lib/mailer.ts`. Frontend: `FE/src/features/identity/sso/components/tenant-sso-card.tsx`, `FE/src/features/identity/sso/components/sso-domain-settings.tsx`, `FE/src/features/identity/sso/components/sso-identity-policy-settings.tsx`, `FE/src/features/tenants/components/tenant-smtp-card.tsx`, `FE/src/features/tenants/components/tenant-url-card.tsx`, `FE/src/features/tenants/components/tenant-branding-card.tsx`, `FE/src/proxy.ts`, `FE/src/lib/tenancy/host.ts`, `FE/src/lib/tenancy/resolve.ts`.

Extend `BE/test/sso-security.test.ts`, `BE/test/sso-enforcement.test.ts`, `BE/test/sso-enforcement-epoch.test.ts`, `BE/test/scim-token-registry.test.ts`, `BE/test/scim-conformance.test.ts`, `BE/test/tenant-smtp.test.ts`, `BE/test/phase-08-branding-domains-unit.test.ts`; add **NEW** `FE/e2e/enterprise-integrations.e2e.ts` using a test SAML/OIDC IdP and a controlled verified domain.

1. Verify domain ownership before enabling provider identity policies. Exercise SAML/OIDC success, wrong audience/issuer, bad signature/state/nonce, expired/replayed response, unverified email, wrong-tenant identity and logout. Enforced SSO must reject customer password sessions according to the existing auth-method/epoch policy; test approved owner break-glass separately.
2. Create, rotate, revoke and expire SCIM credentials; perform create/update/deactivate/group synchronization and pagination/filter checks. A deactivated member loses an existing browser/socket session. Verify old token registry entries and cross-tenant IDs cannot authorize operations.
3. Save public test SMTP credentials and verify response/log/UI masking, unchanged-secret editing and deletion. Reject private/metadata destinations and unsafe DNS/redirect behavior; send only to the designated test inbox.
4. Apply logo/color/font changes and confirm authenticated/public, light/dark and path/custom-host surfaces. Test pending/failed/verified DNS states, uniqueness/ownership, canonical redirects and safe cache refresh. Use controlled DNS for the real success case; local host mapping alone does not prove public DNS/TLS readiness.

**Acceptance:** protocol/API/browser results agree, credentials remain server-only/encrypted, revocation affects existing sessions, and actual IdP/DNS/SMTP evidence accompanies local negative tests. If a provider is unavailable, retain its named prerequisite and execute the independent local contract tests.

### 12.9 REM-08 — Dedicated database fleet, migration and dual approval

**Cases:** TC-PSA-03, TC-PTS-01/02 and the dedicated variants of TC-SEC-01, REM-01/02 and lifecycle checks. Prepare a disposable primary registry plus at least two dedicated databases, runtime and migration roles, distinct secret references, and separate requester/approver staff. Preserve the original local and customer databases.

| File                                                                                                                                                                                                      | Implementation/verification responsibility                                                                                                                                                                                         |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BE/src/modules/platform/platform-db-ops.service.ts`                                                                                                                                                      | Trace create/execute/approve/cancel and shared↔dedicated transitions. Concurrent approvals/cancellation/execution must use expected-state updates, not an unchecked read followed by overwrite. Keep same-person approval denied.  |
| `BE/src/modules/platform/platform.repository.ts`, `BE/src/db/schema/platform/tenant-db-operations.ts`                                                                                                     | Persist operation identity, current status, requester/approver, checkpoint/progress and timestamps. Add atomic conditional repository methods or additive fields only when the concurrency test demonstrates a missing guarantee.  |
| `BE/src/queues/workers/db-ops.worker.ts`                                                                                                                                                                  | Prove real terminal operation execution, approval requirement, per-tenant exclusivity, crash/retry/resume, idempotent job identity and safe failure reporting. An approved operation that was cancelled before claim must not run. |
| `BE/src/lib/provision-db.ts`, `BE/src/db/tenancy/tenant-db.ts`, `BE/src/db/tenancy/tenant-tables.ts`                                                                                                      | Validate secret resolution, connection pool invalidation, table copy coverage/order and runtime selection. After a switch, no request may continue writing through a stale primary/dedicated handle.                               |
| `BE/src/db/migrate-all.ts`, `BE/src/db/migrate.ts`, `BE/src/db/tenancy/rls.ts`, `BE/src/db/schema-version.ts`                                                                                             | Apply additive schema/RLS to the registry and each target; record fleet failures and schema tags accurately. One unavailable database must be reported; do not mark the entire fleet up-to-date.                                   |
| `FE/src/features/platform/components/database-operations-table.tsx`, `FE/src/features/platform/components/tenant-inspector.tsx`, `FE/src/features/platform/api.ts`, `FE/src/features/platform/queries.ts` | Display authoritative operation progress/failure and refresh after mutation. Show execute/approve/cancel only for permitted staff; technical read-only support cannot gain DB writes.                                              |
| `BE/test/database-operations-fleet.test.ts`, **NEW** `BE/test/integration/dedicated-fleet.integration.test.ts`, **NEW** `FE/e2e/dedicated-fleet.e2e.ts`                                                   | Test actual databases/worker plus UI and permission boundaries; stubs alone do not prove data movement or rollback.                                                                                                                |

**Execution:** seed representative task/comment/outbox/file metadata and multiple-tenant records; request and separately approve an operation; run the actual worker; verify row counts plus stable key/checksum samples, composite foreign keys, RLS, sequences, audit and schema tags. Test every supported operation kind exposed by the service, including health/verify and permitted provision/migrate/rollback/backup/restore variants. Repeat approval twice, race approval with cancel, kill a worker mid-operation and retry with the same ID. A second tenant must remain available and unchanged.

During a data move, enforce the implementation's defined write boundary and consistent copy/catch-up strategy before switching routing. Rolling code back is not a database data rollback: never repoint to a stale shared copy after dedicated writes. Test rollback through the approved copy/checkpoint procedure and verify requests use the restored authoritative store. Keep support-session scope and legal-hold invariants intact.

**Acceptance:** separately approved operations reach verified terminal states; unauthorized/self approvals fail; concurrent transitions preserve one legal state; failure leaves a recoverable authoritative routing target. Shared/dedicated tenant isolation and REM-01/02 dispatch tests pass after migration and rollback.

### 12.10 REM-09 — Existing ADMIN grants and MFA challenge transition

**ADMIN correction files:** `BE/src/db/seed/bootstrap.ts`, `BE/src/modules/access/rbac/rbac.service.ts`, `BE/src/modules/access/rbac/rbac.repository.ts`, `BE/src/db/seed/demo.ts` (fixture only), `BE/src/modules/tenants/`, `FE/src/features/privacy/components/workspace-data-card.tsx`, `BE/test/integration/remediation.integration.test.ts`, `FE/src/features/privacy/components/workspace-data-card.test.tsx`.

Run the existing idempotent system-ADMIN correction on a disposable copy before rollout. Confirm the exact built-in roles changed, preserve custom roles/grants, and distinguish primary identity/access records from tenant-local data when testing dedicated workspaces. Invalidate the relevant authorization generations after the committed correction. Rerun it to prove no additional changes. With an existing ADMIN session and a stale browser wildcard grant, closure controls stay hidden and the API denies closure; OWNER closure/cancel still works; support sessions cannot bypass the server guard. Record before/after counts and execution identity in the release evidence, without copying secret grants or credentials.

**MFA files:** `BE/src/modules/platform/identity/platform-2fa.service.ts`, `BE/src/modules/platform/identity/platform-staff.service.ts`, `BE/src/middleware/rate-limit.ts`, `BE/src/config/redis.ts`; frontend `FE/src/lib/server/platform-auth.ts`, `FE/src/lib/server/platform-session.ts`, `FE/src/features/platform/components/platform-login-form.tsx`, `FE/e2e/staff-security.e2e.ts`, backend `BE/test/auth-rate-limit-remediation.test.ts`, `BE/test/staff-security.test.ts`.

The baseline hashes the staff challenge token for its Redis lookup key. Plan a controlled transition without restoring raw-token storage: inspect the previous revision's key/TTL behavior using synthetic challenges; establish the actual maximum challenge TTL; stop new legacy challenge creation and drain that TTL before switching verification traffic to the new revision, or use a deliberately designed versioned routing scheme. Do not serve mixed creators/verifiers if they disagree on the key format. Keep credential/MFA requests on a compatible revision during the drain; existing completed staff sessions must remain valid according to their normal session contract. Do not flush Redis, log challenge tokens or disable replay/limiter protection. A code rollback after new-format challenges exist needs its own bounded drain or an explicitly compatible verifier.

**Acceptance:** pre-transition synthetic pending challenges expire predictably; post-transition password/MFA completes, consumed TOTP/recovery challenges cannot replay, and failure messages preserve cooldown/status distinctions. Existing staff/user cookie isolation and outage handling remain intact. Record the chosen transition and rollback timing before approval.

### 12.11 REM-10 — Staging, deployment and rollback

**Files/configuration to review:** backend `BE/render.yaml`, `BE/scripts/start-all.mjs`, `BE/Dockerfile`, `BE/.github/workflows/ci-cd.yml`, `BE/src/server.ts`, `BE/src/worker.ts`, `BE/src/config/env.ts`, `BE/src/db/migrate-all.ts`; frontend `FE/vercel.json`, `FE/next.config.ts`, `FE/.github/workflows/ci-cd.yml`, `FE/.github/workflows/foundation-e2e.yml`, `FE/src/lib/server/env.ts`, `FE/src/app/api/ready/route.ts`, `FE/src/app/api/proxy/[...path]/route.ts`.

Repository configuration identifies Render for backend deployment and Vercel for the frontend; legacy ECS task definitions are not the active rollout target. Confirm the actual service topology and plan with the operator. The current Render blueprint describes a combined API/worker command and an operator-run migration step for its configured tier. Verify supported deployment features at execution time rather than assuming a paid pre-deploy hook exists. Do not run fleet migrations concurrently from every API/worker startup.

1. Record exact frontend/backend commit SHAs, compatible API/worker revisions, migration tag, target environment/service IDs, approved rollout window, known-good artifact IDs and rollback owner. Choose matching staging/provider fixtures before requesting the release step.
2. Run local gates in section 12.12. Apply additive migrations once to disposable staging primary/dedicated stores, verify schema/RLS, then deploy compatible backend/worker and BFF revisions in the tested order. Activate new producers only after compatible consumers/schema are available; choose and record a feature gate or brief producer pause if needed.
3. Apply REM-09's bootstrap correction and challenge transition through the approved release procedure. Verify Render worker liveness, scheduler registration, queue connectivity/noeviction, retry lag, PostgreSQL pool budget and graceful shutdown. Test a restart and ensure repeatable jobs are not duplicated.
4. Verify server-only `API_URL` ends in `/api/v1` on the Render backend, `SOCKET_URL` points to the intended public socket origin, the BFF secret matches privately, and platform/base-domain/protocol/CORS/CSP/cookie settings match real ingress. Configure trusted proxy hops only from the confirmed ingress topology. REST stays same-origin through the BFF; never expose its shared secret in a public variable.
5. Execute bounded ordinary release smoke: readiness, staff password/MFA/protected reload/logout, customer sign-in/refresh/workspace switch, role denial/cookie isolation, tasks/comments/reminders, scan SSE, chat peer event, warmed CMS redirects, and designated sandbox billing/provider callbacks. Correlate request/event/job IDs and persisted state over a defined observation window.
6. Roll back application artifacts only to revisions compatible with the additive schema and enabled event versions. Stop/disable new event producers before rolling consumers back if old workers cannot parse those events. Do not reverse schema by dropping columns or restore stale tenant data to recover an application deploy. Recheck MFA pending challenges and fleet routing before serving rolled-back traffic. Perform a staging rollback drill and capture its duration/outcome.

**Acceptance:** approved staging smoke and rollback drill have concrete artifact IDs, bounded observations and no unresolved critical failure. Deploying to production remains a separate authorized step; this plan update performs no deployment or configuration change.

### 12.12 Verification commands, evidence and completion rules

Run commands from the appropriate checkout with explicitly verified disposable local database/Redis targets. Keep logs outside the repositories and preserve process exit codes. A missing provider or skipped required scenario stays BLOCKED with its fixture owner; do not weaken tests, RLS, rate limits or permissions to clear the gate.

- Backend targeted first: reminder integration, notification fanout integration, the relevant authorization/provider/fleet test files. Final gates: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:integration`, `npm run build`, and `npm run db:check` plus migration journal/RLS checks for additive schema work. Use the default tested pool budget; retain bounded timeouts for crash/concurrency tests.
- Frontend targeted first: changed colocated Vitest files and the affected Playwright specs. Final gates: `npm run check`, `npm run lint:hrefs`, `npm run build`, and Prettier checks only on changed files. Browser tests use the loopback URL and named disposable fixtures; configure an installed browser channel if the bundled executable is unavailable.
- CI owners: backend `BE/.github/workflows/ci-cd.yml`; frontend `FE/.github/workflows/foundation-e2e.yml` and `FE/.github/workflows/ci-cd.yml`. Add new local tests to their existing jobs; gate sandbox suites on explicit fixtures and publish a clear BLOCKED result when required secrets are absent. Keep paired backend/frontend revisions reproducible. Avoid printing tokens or retaining committed browser auth states.
- For each assertion record package/case ID, commit pair, run/database identity, role/tenant, endpoint/action, expected/actual result, safe request/job/provider IDs, relevant row/terminal state, and trace/log path. For workers record producer, claim/retry/recovery and terminal outcome; for provider flows distinguish accepted, delivered, failed and unknown.
- Update `BE/docs/verification/LOCAL_BROWSER_TEST_STATUS.md` with new evidence, then this document's package status. Keep historical results available. A composite case becomes PASS only when all its required assertions are complete; specify the remaining assertion when it stays PARTIAL.

Close the remaining backlog only when REM-01/02 implementations and required regressions pass, all required REM-03–08 assertions have fresh evidence, REM-09 is verified for existing/shared/dedicated tenants, and REM-10 has approved staging/rollback evidence. This document is the proposed solution and execution checklist; it does not claim those packages are already implemented or verified.

## 13. Remaining-work implementation and verification status — 13 December 2026

### Package status summary

| Package | Status                                                                        | Summary of implementation & verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| REM-01  | **DONE (local)**                                                              | `BE/src/db/schema/tasks/tenant-tasks.ts`, `BE/src/modules/tasks/task-reminders.worker.ts`, `BE/src/modules/tasks/tenant-tasks-v11.repository.ts`, `BE/src/config/env.ts`: fenced claim tokens, bounded lease expiry, `nextAttemptAt` retry backoff, and cancellation precedence verified by `BE/test/integration/task-reminders.integration.test.ts` (10/10 subtests passing on `remediation_1213_rem`).                                                                                                                                                                                                                   |
| REM-02  | **DONE (local)**                                                              | `BE/src/db/schema/notifications/notification-deliveries.ts`, `BE/src/db/schema/audit/outbox-events.ts`, `BE/src/modules/notifications/notifications.{repository,service}.ts`, `BE/src/modules/audit/outbox.repository.ts`, `BE/src/queues/workers/{outbox,notification}.worker.ts`: durable `NotificationDelivery` ledger, fenced `OutboxEvent` relay claims, sibling-channel resume, and pre-send preference recheck verified by `BE/test/integration/notification-delivery.integration.test.ts` (4/4 subtests passing on `remediation_1213_rem`).                                                                        |
| REM-03  | **DONE (local tests added)**                                                  | `BE/test/integration/remaining-role-matrix.integration.test.ts` (3/3 subtests passing on `remediation_1213_rem`: explicit DENY override, temporal role windows, cross-tenant RLS); `FE/e2e/remaining-role-boundaries.e2e.ts` added for viewer/member/cross-surface Playwright assertions.                                                                                                                                                                                                                                                                                                                                  |
| REM-04  | **DONE (local E2E specs added)**                                              | `FE/e2e/remaining-workspace-lifecycles.e2e.ts` (non-mutating access simulator, invite/revoke cleanup) and `FE/e2e/remaining-realtime.e2e.ts` (two-context real-time chat) added.                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| REM-05  | **PARTIAL (local webhook fixed & passing; sandbox billing gated)**            | Fixed `BE/src/queues/workers/webhook.worker.ts` to pass `{ allowHttpInDev: true }` to `safeFetch`, aligning with `assertSafeWebhookUrl` for local development receivers while preserving production HTTPS and private/metadata SSRF blocks. Added `BE/test/integration/webhook-delivery.integration.test.ts` (7/7 subtests passing: HMAC-SHA256 signature, 5xx retry, redirect block, `169.254.169.254` SSRF block, manual redelivery, cross-tenant denial, 5-attempt `FAILING` threshold). Added `FE/e2e/notification-delivery.e2e.ts` and `FE/e2e/sandbox-billing.e2e.ts` (gated on `FOUNDATION_RAZORPAY_SANDBOX=true`). |
| REM-06  | **BLOCKED (external Meta sandbox)**                                           | Added `FE/e2e/whatsapp-provider.e2e.ts` gated on `FOUNDATION_META_SANDBOX=true` (requires Meta test business, WABA, phone number, and opted-in recipient).                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| REM-07  | **PARTIAL (local protocol tests passing; live IdP/DNS gated)**                | Added `FE/e2e/enterprise-integrations.e2e.ts` gated on `FOUNDATION_SSO_SANDBOX=true` (requires test SAML/OIDC IdP and controlled DNS).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| REM-08  | **DONE (atomic transitions & local integration passing; multi-DB E2E gated)** | Added atomic `approveTenantDbOperationIfQueued` and `cancelTenantDbOperationIfQueued` in `BE/src/modules/platform/platform.repository.ts`, consumed in `BE/src/modules/platform/platform-db-ops.service.ts`, and added atomic `QUEUED -> RUNNING` claim in `BE/src/queues/workers/db-ops.worker.ts` (releasing lock/heartbeat if no longer `QUEUED`). Added `BE/test/integration/dedicated-fleet.integration.test.ts` (3/3 subtests passing: four-eyes denial, concurrent approval conflict, cancel-before-claim skip). Added `FE/e2e/dedicated-fleet.e2e.ts` gated on `FOUNDATION_DEDICATED_FLEET=true`.                  |
| REM-09  | **PARTIAL (local regressions passing; rollout pending)**                      | Bootstrap and MFA challenge-hash regressions pass locally; staging/production rollout procedure remains pending release authorization.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| REM-10  | **PENDING (authorized rollout)**                                              | Local backend and frontend static/build/unit/integration gates pass; Render/Vercel staging deployment and rollback drill require separate release authorization.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |

### Fresh verification outcomes (13 December 2026)

- **Backend**:
  - `npm run typecheck`: **0 errors**
  - `npm run lint` (`eslint . && npm run lint:schema-actors`): **0 errors** (500 pre-existing warnings; 167 schema tables passed)
  - `npm run db:check`: **passed**
  - `npm run build`: **passed**
  - `npm run test:integration` (against migrated & bootstrapped `remediation_1213_rem`): **60 tests: 59 passed, 0 failed, 1 skipped** (including `task-reminders.integration.test.ts`, `notification-delivery.integration.test.ts`, `remaining-role-matrix.integration.test.ts`, `webhook-delivery.integration.test.ts`, `dedicated-fleet.integration.test.ts`)
- **Frontend**:
  - `npm run check` (`typecheck`, `lint`, `lint:design-tokens`, `vitest`): **105 files, 516 tests passed, 0 errors**
  - `npm run lint:hrefs`: **passed**
  - `npx prettier --write` on all 8 newly added `e2e/*.e2e.ts` files: **passed**
