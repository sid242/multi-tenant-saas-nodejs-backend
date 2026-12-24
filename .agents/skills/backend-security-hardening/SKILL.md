---
name: backend-security-hardening
description: >-
  Defensive Express, Drizzle ORM, and multi-tenant authorization security checklist covering
  DTO validation, fail-closed RBAC/PBAC, cache invalidation, and SSRF/injection prevention.
license: MIT
---

# Backend Security Coding & Hardening

Adapted from `backend-security-coder` (`rmyndharis/antigravity-skills`, MIT) via `sickn33/agentic-awesome-skills` for Express + Drizzle + PostgreSQL + Redis.

---

## 1. Input Validation & Boundary Hygiene

- Validate all `params`, `query`, and `body` inputs with strict Zod DTOs (`validate({ body, query, params })`) before reaching controllers or services.
- Never allow empty permission arrays (`z.array(z.string()).min(1)`) when updating roles or policies; validate enum/UUID/regex constraints explicitly.
- Sanitize rich HTML server-side (`sanitize-html` allowlists) and escape `LIKE` wildcards (`escapeLike`).

## 2. Fail-Closed Auth, RBAC & Cache Consistency

- Enforce explicit surface separation (`requirePlatformAuth` + `requirePlatformPermission` vs `requireAuth` + `requireTenant` + `requirePermission`).
- Enforce grantability checks so actors cannot assign roles or permissions they do not possess.
- **Always invalidate authorization caches** (`invalidateAuthorizationCache`) after role create/update/delete, policy edits, or membership changes.

## 3. Data Isolation & Safe Output

- Route all tenant-scoped queries through `tenantDb()` / RLS-enforced transactions; never trust client-supplied `tenantId` over the resolved request tenant.
- Always project explicit public columns (`publicPlatformStaff`, omit `passwordHash`, `twoFactorSecret`, `twoFactorRecoveryCodes`, token hashes).
- Surface structured `AppError` responses (`400`/`401`/`403`/`404`/`409`) without leaking stack traces or internal SQL details.
