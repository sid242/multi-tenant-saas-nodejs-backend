# Implementation progress

Updated: 30 November 2026. This tracks implementation against the new frontend
`IMPLEMENTATION_PLAN.md`, `DB_ERD_GUIDE.md`, and ten ERD diagrams. Findings in that
plan require verification against code; they are not evidence that a fix is complete.

| Wave | Scope                                                           | Status                        | Exit criteria still outstanding                                                                                                     |
| ---- | --------------------------------------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 0    | Verify findings and deployment assumptions                      | In progress                   | Confirm runtime DB roles, RLS/pool behaviour, replicas, deployment topology and migration rehearsal data                            |
| 1    | Security and tenant isolation                                   | In progress                   | SSO domain ownership and verified identity; SSRF transport; RLS/isolation review; other authentication, PBAC and input-safety tasks |
| 2    | Data foundations and naming                                     | Not started in this iteration | Reviewed expand/contract migrations, timestamp backfill, actor naming and compatible API transition                                 |
| 3    | Organisation capabilities                                       | Not started in this iteration | Departments, shifts, scopes, hierarchy, assignments and PBAC actor context, with tenancy tests                                      |
| 4–7  | Remaining rollout, performance, frontend and documentation work | Not started in this iteration | Follow the source plan's dependencies and acceptance criteria after the preceding waves                                             |

## First security implementation

| Item                              | Implemented                                                                                                                                                                                                                                                                                                                                                    | Remaining                                                                                                                                                                    |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1: email feedback authentication | RSA-SHA1/SHA256 SNS verification, exact configured topic, canonical signed fields, timestamp window, HTTPS AWS certificate URL restricted to topic region, DNS address validation at connection time, bounded certificate download/cache, atomic one-hour Redis replay claim, per-IP limiter, manual subscription confirmation, production configuration guard | Live SES/SNS delivery rehearsal; general shared safe-fetch work remains under D3                                                                                             |
| R1: feedback attribution          | Match both stored provider message ID and recipient; ignore missing/ambiguous IDs; parse untrusted events with Zod; never choose the newest email by recipient                                                                                                                                                                                                 | Dedicated-database callback routing requires a trusted central delivery registry; current public callback searches the shared database and safely ignores unmatched messages |
| N1: companion frontend            | Reject unsafe decoded segments before credentials/delegation; normalization check, resource allowlist, capped streaming body reader, UUID request IDs, auth-only cookie management                                                                                                                                                                             | Rehearse raw-path handling through the deployed ingress                                                                                                                      |
| Regression from main              | Translate generic AppError messages against the English default while preserving specific actionable messages; align tests with that contract                                                                                                                                                                                                                  | Business-specific error messages need explicit translation keys if translated text is required                                                                               |

Generic SMTP/custom callbacks must now include `providerMessageId`, exactly matching
the ID stored when the email was sent. SNS SES notifications use `mail.messageId`.
Payload `tenantId` never grants routing authority. Existing records without a
provider ID are ignored rather than attributed by recipient alone.

Configure `EMAIL_BOUNCE_WEBHOOK_SECRET` for trusted custom providers, or
`SES_NOTIFICATION_TOPIC_ARN` for signed SNS delivery. The shared secret is a
credential, never a public frontend variable. Signed SNS messages must arrive
within 15 minutes (with one minute of future clock tolerance); review SNS retry
policy and dead-letter handling during deployment. Subscription confirmation is
manual. Failed processing releases the replay claim so SNS can retry.

## Verification

- Full `npm test`: 674 passed, zero failed or skipped, using disposable PostgreSQL
  and Redis with CI-style limited roles and synthetic credentials.
- Separate `npm run test:integration`: 15 passed.
- Type checking, ESLint, Drizzle migration checks and production build: passed.
  ESLint reports no errors; existing warnings remain.
- Full `npm run format:check` and `git diff --check`: passed. Prettier normalized
  Windows checkout line endings; unrelated files have no content diff.
- Companion frontend: full check passed (365 tests); production build passed.

Security tests cover forged/tampered signatures, both signature algorithms,
certificate URL restrictions, time/topic restrictions, concurrent replay claims
and cross-tenant recipient reuse. No live AWS delivery or browser journey is
claimed. No schema migration or business-domain module is introduced by this slice.

## SSO and isolation continuation

| Plan item                   | Current status              | Implementation / remaining acceptance                                                                                                                                                         |
| --------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1                          | Implemented locally         | DNS TXT challenges, exclusive verified ownership, verified-domain discovery/callback checks, existing-account membership requirement; live DNS/IdP rollout remains                            |
| D2                          | Implemented locally         | Stable tenant/issuer/subject registry, signed SAML issuer/NameID, strict OIDC verified-email default and audited exception; dedicated JIT requires pre-provisioning                           |
| D3                          | Implemented locally         | Shared connection-time DNS validation, precise special-address filtering, bounded transport, no redirects, protected and cached JWKS; tested rebinding rejection                              |
| D4                          | Implemented locally         | SCIM workspace display names and scoped revocation; global names/other memberships/refresh sessions preserved; global JWTs do not gain a membership-version claim in this iteration           |
| D6                          | Shared JIT implemented      | User/member/role/identity transaction rolls back on failure; distributed dedicated JIT remains explicitly blocked                                                                             |
| I2                          | Implemented locally         | Strict personal-address owner policy and short user transactions; existing table retained through the plan's supported alternative                                                            |
| F3                          | Implemented locally         | Routed short RLS transactions for public data reads; safe directory projection and validated pagination                                                                                       |
| H4                          | Partially implemented       | Explicit maintenance role/context, cross-tenant shared retention, commit-before-count and fail-closed purge; dedicated/fleet erasure, storage cleanup, audit PII and restore rehearsal remain |
| 1.5 / 1.1 / 1.2             | Remaining                   | Remove long HTTP transactions, finish strict policy coverage and production enforcement after all prerequisites                                                                               |
| J1 / L1                     | Remaining for existing data | Shared timestamptz helpers added for new tables; legacy timestamp/actor conversions and rehearsals have not started                                                                           |
| Wave 3 organisation modules | Not started                 | Departments, shifts, member scopes, hierarchy and assignments await the preceding foundation work                                                                                             |

### Additive migrations

| Migration | Change                                                                           |
| --------- | -------------------------------------------------------------------------------- |
| 0068      | SSO domain/identity registries and nullable verified-email trust setting         |
| 0069      | Primary registry RLS; tenant runtime cannot read central ownership/identity rows |
| 0070      | Nullable workspace display name for SCIM; global names preserved                 |
| 0071      | Strict user/tenant address ownership policies                                    |
| 0072      | Explicit table privileges for the maintenance role                               |

See [SSO and isolation decisions](../engineering/SSO_IDENTITY_AND_ISOLATION.md) for
identity linking, dedicated-mode limitations, public API response changes and rollout
requirements. No existing actor or timestamp column was dropped or renamed.

## Next implementation order

1. Finish H4 fleet/storage erasure and strict-RLS admission/query-unit prerequisites.
2. Complete the remaining Wave 1 authentication, support/staff, PBAC and isolation tasks.
3. Rehearse the Wave 2 timestamp/actor expand-contract migrations on representative data.
4. Build departments, shifts, scopes, hierarchy and assignments in Wave 3 dependency order.
