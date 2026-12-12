# Grant, coupon and SSO verification

Verified locally on 12 December 2026. This status accompanies the implementation on `main` in both repositories. No production rollout was performed.

## Delivered

- SSO session stamping, owner break-glass API/UI, enforcement prerequisites, provider-error notices, and separate callback/browser hosts from the supplied patches. Callback settings respect `SSO_CALLBACK_HOST`.
- Transactional staff grants with `billing:grant_plan`, explicit trial/complimentary/permanent types, end dates, reasons, seat validation, provider cancellation choice, audit events and synchronized tenant plans. The large grant form now has a dedicated page.
- Daily complimentary expiry and deduplicated owner/staff reminders. Legacy unmarked grants remain unchanged; nightly jobs report legacy grants and tenant/subscription inconsistencies.
- First-payment coupons: staff CRUD, permissions, usage/history, preview, locked reservations, release jobs, server pricing, invoice discount snapshots, zero-payment activation, signup carry and English/Hindi UI.
- Additive backend migrations `0122` and `0123` applied to the local database. OpenAPI regenerated.

## Passing verification

| Check                                    | Result                                              |
| ---------------------------------------- | --------------------------------------------------- |
| Frontend `npm run check`                 | Passed; 99 files, 492 tests; existing lint warnings |
| Frontend `npm run lint:hrefs`            | Passed                                              |
| Frontend production build                | Passed                                              |
| Backend type check, build and `db:check` | Passed                                              |
| Focused billing/BFF/SSO regression run   | 49 passed                                           |
| Backend integration suite                | 25 passed, one skipped                              |
| Final billing/BFF lifecycle recheck      | Six passed                                          |

The opt-in `test/billing-bff.integration.test.ts` uses isolated fixtures and the running frontend/API. It verifies staff/customer cookie isolation, unauthorized rejection, coupon creation, tenant preview, zero-value checkout, rejection of grants by billing staff without grant permission, successful staff grant, and complimentary filtering. Run with `RUN_LOCAL_BFF_TEST=true`, local services running, and the backend `.env` loaded.

Reservation tests race two tenants for the last slot, verify idempotent release, verify zero-value activation is applied once, and verify repeated grant expiry produces a single event. Test fixtures are retired without deleting append-only audit history.

## Remaining verification limits

The final full backend run reports 907 passed and four failures (914 tests including skipped/cancelled entries). Failures are in unchanged PBAC enforcement coverage, tenant multi-field filtering, policy/RLS preparation and the existing refund `INITIATED` versus `PENDING` expectation. The affected billing/SSO suites pass. Full backend verification is therefore not green.

Browser control could not be used reliably: the browser host is unavailable, and the native fallback returned a Chrome accessibility tree with a screenshot of another window. Local HTTP/BFF verification is complete for the cases above; interactive visual, keyboard and responsive checks remain unverified.

No real identity-provider SAML/OIDC sign-in or paid Razorpay transaction was performed. The supplied SSO testing guide still applies to those provider checks. Recurring coupon offers and referral/partner phases are outside the specification's version-one scope.

Before deployment, apply the additive migrations across the relevant databases, configure the public SSO callback host, and review legacy manual grants. Local tests do not authorize production migrations or convert legacy grants automatically.
