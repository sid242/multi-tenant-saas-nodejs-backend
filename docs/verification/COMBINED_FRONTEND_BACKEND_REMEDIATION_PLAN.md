# Combined Frontend and Backend Remediation Plan

Date: 12 December 2026 (Asia/Calcutta)

Status: **LOCAL REMEDIATION IMPLEMENTED for FIX-02–FIX-13. FIX-01 and the remaining QA-03/QA-04 release assertions are blocked/incomplete. See the 13 December implementation record in section 10. No production changes applied.**

## 1. Scope and baseline

One coordinated backlog for:

- Frontend: `D:/Project/multi-tenant-saas-nextjs-frontend` — Next.js, BFF, browser state, Vercel and UI tests.
- Backend: `D:/Project/multi-tenant-saas-nodejs-backend` — Express, authorization, PostgreSQL/RLS, Redis and workers.

Sources: [execution results](./LOCAL_BROWSER_TEST_STATUS.md), [role-wise test plan](./COMPLETE_UI_API_ROLE_WISE_TEST_PLAN.md), and [deployed platform login](https://multi-tenant-saas-nextjs-frontend.vercel.app/platform/login).

Baseline: **71 cases assessed: 21 PASS, 11 FAIL, 38 PARTIAL, 1 PLAN MISMATCH**. Composite cases were not all fully executed. Frontend check/492 unit tests/href checks/build pass. Backend typecheck/lint/build/db:check pass; main tests: 908 passed, 4 failed, 3 skipped; separate integration: 25 passed, 1 skipped.

Evidence directory: `C:/Users/jigar/.codex/visualizations/2026/12/12/01a26a52-4399-7c93-be7f-fc0e7ec52b19`. Raw observations include superseded harness mistakes and expected denials. Do not treat every failed observation as a proven product defect or silently overwrite historical results.

## 2. Priorities and sequence

P0: deployed access outage. P1: authorization, integrity, broken core flows and failing required gates. P2: feature consistency, environment prerequisites and remaining coverage.

| Batch | Items                                                                             | Gate                                                         |
| ----- | --------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| A     | FIX-01 deployed login                                                             | Proven root cause and recovered page plus authenticated flow |
| B     | FIX-02 auth reliability, FIX-03 MFA JSON, FIX-04 registration, FIX-10 BFF routing | Auth/session contract regressions pass                       |
| C     | FIX-07 closure access, FIX-08 revocation, FIX-09 legal hold                       | Approved policy enforced by APIs and existing sessions       |
| D     | FIX-05 outbox, FIX-06 task scope                                                  | Tasks/comments/workers work under strict RLS                 |
| E     | FIX-11 audit, FIX-12 geo, FIX-13 CMS                                              | Integrity and feature regressions pass                       |
| F     | QA-01 backend failures, QA-02 harness                                             | Deterministic green required gates                           |
| G     | QA-03 remaining scenarios, QA-04 deployed regression                              | Fresh evidence for every required assertion                  |

Use small coordinated PRs; no dependency upgrades, unrelated refactors or mass formatting. Independent work may proceed while deployment logs, policy decisions or provider fixtures are arranged.

## 3. FIX-01 — P0: Vercel platform login failure

**Status:** reproduced page-serving failure; root cause unconfirmed. The user reports intermittent login failure. Three anonymous read-only GETs to `/platform/login` returned **500** around **19:20–19:21 IST, 12 December 2026**. One `/api/ready` request returned **200**, body `{"status":"ok"}`, during the same investigation. Login markup existed in the 500 response. No deployed credentials were submitted: credential/MFA failure is not yet reproduced, and these samples do not establish intermittent frequency.

| Sample    | HTTP       | Vercel request ID                              |
| --------- | ---------- | ---------------------------------------------- |
| Login 1   | 500 / MISS | `bom1::iad1::kxvm6-1797083424237-468281cf0c94` |
| Readiness | 200        | `bom1::iad1::7zvnb-1797083426516-1aa7926be714` |
| Login 2   | 500 / MISS | `bom1::iad1::wjtmz-1797083464312-84e8f63f4877` |
| Login 3   | 500 / MISS | `bom1::iad1::8djrq-1797083464879-0064519097a4` |

### Diagnosis and implementation

- [ ] Correlate request IDs/timestamps with Vercel render/proxy/runtime logs, deployment ID and deployed commit. Capture a sanitized stack/error digest and failing stage; compare a known-good deployment.
- [ ] Reproduce the deployed commit with a production build/server and equivalent configuration. Separate document GET, RSC navigation, credential POST, MFA POST, cookie storage and first protected request. A readiness 200 does not prove authentication or rendering works.
- [ ] Inspect frontend `src/app/platform/login/page.tsx`, `src/app/layout.tsx`, `src/proxy.ts`, providers and platform feature imports. Check build/assets/environment only as the runtime evidence warrants.
- [ ] Verify `API_URL` including `/api/v1`, `SOCKET_URL`, `PLATFORM_HOST`, base domain/protocol and matching server-only `BFF_SHARED_SECRET`. Verify the trusted ingress chain before setting proxy/IP options. Never put secret values in docs/client variables.
- [ ] Trace `/api/platform/auth/login` and `/api/platform/auth/2fa/verify` through `src/lib/server/platform-auth.ts` to backend `/api/v1/platform/auth/*`. Correlate request IDs with Redis, staff state, limiter and session results. Backend targets include `src/modules/platform/identity/platform-staff.service.ts`, staff session/token code, `src/middleware/rate-limit.ts`, `src/lib/client-ip.ts`.
- [ ] Fix the smallest demonstrated cause; do not assume local rate limits explain a deployed page 500. If rollback is preferred, prepare the exact known-good target and validation for the separately authorized release step.

### Acceptance

Ten bounded fresh/warm document loads return 200 with usable form and no render/hydration errors. A designated deployed test staff account completes password + MFA, safe `next` navigation, protected reload and logout. Wrong/expired credentials, suspension, MFA replay, 429 and upstream outage are distinguishable; no redirect loop or token leak. Cookie security and tenant/platform isolation remain intact. Monitor actual login-page health as well as readiness, with request-ID correlation. Do not close this incident on document 200 alone.

## 4. Core fixes

### FIX-02 — P1: Auth identity, throttling and session reliability (both repos)

**Evidence:** shared 15-minute auth/MFA buckets and expired saved sessions affected local tests. `src/lib/server/platform-session.ts` currently maps every non-OK upstream response to no staff session. These are investigation leads, not proven causes of FIX-01.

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

- [ ] FIX-01 has a demonstrated cause and deployed recovery evidence; page 200 alone is not sign-in proof.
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

The original planning baseline marked all **13 FIX items and 4 QA packages TODO**. Current implementation and validation outcomes are recorded below; the historical case ledger is preserved.

Required implementation inputs: Vercel/backend logs and deployed commit for FIX-01; approved OWNER/delegation and legal-hold lifecycle rules for FIX-07/FIX-09; sandbox fixtures for QA-03; separately authorized release and rollback target for QA-04. These are concrete dependencies, not a claim that the present planning task needs production permission.

## 10. Implementation and verification — 13 December 2026

### Scope and approved decisions

Implementation used `D:/Project/multi-tenant-saas-nextjs-frontend` and `D:/Project/multi-tenant-saas-nodejs-backend`; the shorter configured workspace paths do not exist. The user approved **OWNER-only customer workspace closure** and **blocking both closure surfaces under active legal hold**, with operational suspension remaining separate.

Local fixtures used the newly created `remediation_1212_1940` PostgreSQL database, isolated Redis databases 11–14, backend port 3019 and frontend port 3011. Existing databases and the original evidence directory were preserved. At this local verification checkpoint, no commits, pushes, deployments, production configuration changes or real provider transactions/messages had been performed.

Review bases: frontend `45ed3a178215cc1a854ec71b2661e9cc80a2e30d`; backend `e98ecdce628ebb95fa037fd9a5c3c77ccc22ff6f`. These identify the pre-remediation bases, not deployed remediation revisions. Subsequent remediation commits are recorded in each repository's Git history.

### Fix outcomes

| Item   | Implementation / observed validation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FIX-01 | **BLOCKED.** A new anonymous deployed document request still returned HTTP 500 at **07:17:21 IST, 13 December 2026** (`bom1::iad1::cs62n-1797126439272-cc4d686a3294`). The response was a Next error document. Runtime logs, deployment ID/commit and a designated deployed test account remain required. Ten local production document loads returned 200 with the form; this does not close the deployed incident. Vercel integration was discovered and suggested, but access is not connected.                                                                                                                         |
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

1. **FIX-01 remains a P0 release blocker:** obtain Vercel render/runtime logs for the recorded request and actual deployed commit/configuration; prove the cause and deployed staff password/MFA/session recovery. A local non-default matching BFF secret was required for production-mode testing; this is not proof of the deployed cause.
2. **QA-03 is incomplete/release-blocking.** The original 38 PARTIAL cases were not bulk-promoted to PASS. Remaining assertions include the full role/direct-ID/scope matrix, member/viewer/realtime surfaces, reminder/other worker terminal states and the provider/fleet scenarios in section 7. Designated Razorpay test transactions/signing secret, Meta test business/number/recipient, test IdP/verified domain, controlled DNS, push/browser fixtures and disposable dedicated-fleet scenarios are still prerequisites for their sign-off.
3. **QA-04 deployed regression is not authorized/executed.** Record exact backend/frontend deployment and rollback targets; stage compatible changes with real ingress/secret configuration and test providers before requesting the separate release approval.
4. Run the existing bootstrap correction for built-in ADMIN grants as part of the approved rollout and verify shared/dedicated tenants. Staff MFA challenge key storage now uses hashes: stage the handling/draining of existing five-minute challenges during a mixed-revision rollout. No production migration or secret change was applied here.

The implementation and local regressions are reviewable. This record is **not** a production recovery claim or complete 71-case release sign-off.
