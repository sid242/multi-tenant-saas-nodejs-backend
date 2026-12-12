---
name: api-contract-review
description: Review changed Express API contracts, DTOs, response envelopes, OpenAPI, or frontend compatibility for a specific endpoint.
---

# API contract review — backend

Use only when a request/response or integration boundary changes. Establish method, complete path, auth surface, tenant resolution, request params/body/query, success/error envelope, status codes and pagination. Read one comparable endpoint and its tests.

- Trace src/routes.ts and the actual module router, Zod DTO, controller, service and repository; confirm middleware order, rate limits, permission/policy gates, AppResponse/AppError and OpenAPI registration under src/docs/. Preserve requestId and public projections.
- Check the sibling multi-tenant-saas-nextjs-frontend repository only if available and relevant; inspect its BFF proxy, typed API/schema and consuming query. Do not guess consumer compatibility when unavailable.
- Prefer backward-compatible additive changes; identify any required coordinated rollout. Do not edit the sibling checkout unless authorized.
- Run targeted contract tests for success, invalid input, unauthenticated/forbidden and tenant mismatch where relevant; verify paging/empty states for lists and mutation behavior for writes. Use local test services and avoid live providers.
- Summarize the contract delta, files checked, compatibility, actual test results and unresolved dependencies. Stop when the scoped contract is verified.
