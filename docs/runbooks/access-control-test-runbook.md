# Access control test runbook (RBAC + PBAC/ABAC + platform staff)

> Supplied reference, including unverified assumptions. See [actual local results](../verification/access-control-matrix.md). Fixture policy regressions run with `npm test -- test/access-control-fixtures.test.ts`. The local scenario executor is `ACL_SEED_LOCAL=true node --env-file=.env --import tsx src/scripts/run-access-control-matrix.ts`; it reports unsupported or unexecuted scenarios as BLOCKED and exits nonzero. Use a local API with `EXPOSE_DEV_TOKENS=true` for invitation setup. It does not provision MFA or bypass platform enrollment.

For an AI agent (Antigravity) to follow. Companion file: `access-test-fixtures.json` (all users, roles, groups, policies, records).

**Status of this document:** written from reading the backend source. Nothing was executed against a running server. Anything marked **(verify)** is an assumption; confirm it from the API response or the route file, and write what you found in the report. If the real behaviour differs from "Expected", do not assume the test is wrong: record it as a FINDING with the request and response.

---

## 1. How access control works in this codebase

A tenant request passes two independent checks. Both must allow.

1. **RBAC** (`requirePermission('resource:action')`). The user's roles give a permission list. OWNER has `*`. A missing permission returns **403** `Missing required permission: <key>`.
2. **PBAC/ABAC** (`requirePolicy` / `requireResourcePolicy`). Policies are attached to roles and groups. Each policy has `resource`, `action` (either may be `*`), `effect` (allow/deny), `priority` (integer) and `conditions`. Failure returns **403** `Access denied by workspace policy`.

PBAC rules the tests rely on:

- OWNER bypasses PBAC completely. Platform support sessions skip PBAC too (and confidential records need support scope FULL_ADMIN).
- No matching policy = **deny** (default deny). Exception: a tenant with no policies at all only gets the ADMIN/MEMBER/VIEWER allow-all backfill if the backfill script was run (`default-policy-backfill.ts`). Custom roles never get a default policy.
- Highest priority tier decides. Inside one tier, deny beats allow. A lower-priority deny does **not** beat a higher-priority allow.
- Condition tree: `{always:true}`, a leaf `{attribute, operator, value}`, or `{all|any|none:[...]}`. Attributes start with `resource.`. A value like `"actor.memberId"` or `"actor.departmentIds"` is resolved from the logged-in member.
- Operators: `$eq $ne $in $nin $gt $gte $lt $lte $contains $startsWith $isNull $isNotNull $assignedTo $inTeamOf`.
- Actor attributes: memberId, departmentId, primaryDepartmentId, departmentIds (primary + scope grants + child departments), shiftId, shiftIds, geo ids, teamMemberIds (the member plus everyone under them in the reporting hierarchy), roleKeys, groupIds, groupSlugs.
- Lists are filtered in SQL (rows you may not see are simply missing). Single-record routes return 403 on deny and 404 if the record does not exist.
- Caches: policies cached 5 min per role/group, actor context 5 min. After changing policies, roles, groups or hierarchy, wait or use an endpoint that invalidates the cache **(verify)**; otherwise expect stale results for up to 5 minutes. Do not report stale-cache results as bugs until 5 minutes passed.
- Policy writes (`/policies`) need `roles:update`; the policy dry-run endpoint `POST /policies/evaluate` lets you check a decision without touching data.

Platform staff (separate login, separate permissions, `requirePlatformAuth`): SUPER_ADMIN (everything), SUPPORT_STAFF, TECHNICAL_SUPPORT, BILLING_STAFF, READ_ONLY_AUDITOR. Support staff reach a tenant only through an audited support session.

### Observations from the review (worth testing, may be real issues)

- **O1.** Custom roles (SALES_AGENT etc.) have no policy unless one is attached. They will get 403 on every PBAC-guarded route even with the RBAC permission. This is by design but surprising; test S-30.
- **O2.** The `tasks` create/update/delete routes have PBAC guards but some tag/label routes (`GET /tasks/labels`, label create/delete) only have RBAC. Check whether that is intended (S-61).
- **O3.** `POST /leads` evaluates the policy against the _payload_ (`departmentScopeId`, etc.). A policy on `resource.departmentScopeId` can be bypassed only if the field is omitted; test omitting it (S-24).
- **O4.** `x-tenant-id` is honoured only with a valid `x-bff-secret`. Without it, the tenant comes from the URL param, the token, or the user's single tenant. A user with two workspaces and no tenant hint should get 400 `TENANT_REQUIRED`.
- **O5.** The default role set for MEMBER does not include `leads:*`/`tasks:*`; with the backfill allow-all policy MEMBER still gets 403 from RBAC on leads. Verify matches intent (S-05).

---

## 2. Setup (agent steps)

Base URL: `http://localhost:3000/api/v1` **(verify the port from `.env`; frontend example uses 3009)**.
Response envelope: `{success, message, data, requestId}`; errors `{error:{code,message,details}, requestId}`.
Common password for every test user: see `password` in the fixtures.

Prerequisites on the test environment (ask the human to confirm before starting):

- `NODE_ENV` is not `production` and `EXPOSE_DEV_TOKENS=true`, so verification, invite and magic-link tokens come back in API responses and you do not need a mailbox. If this is off, read the mail at https://yopmail.com/?<local-part> instead.
- RBAC seed ran (`seedDefaultRbac`) and platform roles exist. `npm run db:bootstrap` / `db:seed` does this **(verify)**.
- Platform staff from the seed exist (see `platformStaff` in fixtures). `scripts/clean-db.ts` lists them; their passwords are not in the code, ask the human or invite them again.
- Redis and Postgres running. Rate limits exist on login (`loginIpLimiter`, `authLimiter`); pause between failed logins.

### Step A. Create users and workspaces

1. `POST /auth/register` `{firstName,lastName,email,password}` for `acl.owner`, `acl.betaowner`, `acl.outsider`. Verify email with the dev token (`POST /auth/verify-email/confirm`) **(verify body shape)**.
2. `POST /auth/login` `{email,password}`. Tokens are set as cookies and are probably also in the body; use `Authorization: Bearer <accessToken>` if present **(verify)**. If `twoFactorRequired` is returned, 2FA is on; stop and ask.
3. Create workspace A and B as owner / betaowner (workspace creation route is in `modules/tenants/tenants.routes.ts`, **verify** the exact call and whether register already creates one). Note each `tenantId`.
4. For every tenant call, either use `/tenants/{tenantId}/...` routes, or the root-mounted routes (`/leads`, `/tasks`, `/groups`, `/org`, `/policies`, `/rbac`) with the tenant resolved from the token or from header `x-tenant-id` plus `x-bff-secret` **(verify which works; O4)**.

### Step B. Org structure (as owner, workspace A)

- Departments: `POST /org/departments` `{name, code, parentId?}` for `sales`, `sales_north` (parent sales), `support`.
- Shifts: `POST /org/shifts` `{name,startTime,endTime,timezone}`.
- Save returned ids as `{{dept.sales}}` etc.

### Step C. Roles and groups

- Custom roles: `POST /rbac/tenants/{tenantId}/roles` `{name, code, permissions:[...]}` from `customRoles`. Permission keys must exist (`GET /rbac/permissions`); if a key is rejected, drop it and note it in the report.
- Groups: `POST /groups` `{name, slug}` from `groups`.

### Step D. Members

- `POST /tenants/{tenantId}/members` `{email, role, firstName, lastName, primaryDepartmentId, shiftId, groupIds}`. Roles: pass the role code (`ADMIN`, `MEMBER`, `VIEWER`, `SALES_AGENT`, ...). `OWNER` cannot be assigned here.
- Member is created INVITED. With dev tokens on, the response has `inviteUrl` (contains the token). Accept: `POST /invitations/accept` `{token, firstName, lastName, password}` (also at `/tenants/invitations/accept`). Then log in.
- Hierarchy: `PATCH /org/members/{memberId}/manager` `{managerMemberId}` (needs `hierarchy:update`): agent1, agent2 -> acl.salesmgr. Then `POST /org/hierarchy/rebuild` if the chain endpoint `GET /org/hierarchy/members/{id}/chain` is empty.
- `acl.suspended`: create like an ADMIN, accept the invite, then suspend (members route in `tenants.routes.ts`, **verify** the status endpoint).

### Step E. Policies

For each entry in `policies`:

1. `POST /policies` `{name, resource, action, effect, priority, conditions}`. A 400 means the condition or action is not accepted by the registry; record it.
2. Attach: `POST /policies/{policyId}/roles/{roleId}` for `role:` targets; for `group:` targets `POST /groups/{groupId}/policies` **(verify body, probably `{policyId}`)**.
3. Optionally `POST /policies/evaluate` as a dry run before the live tests.

Optional: also run `backfillTenantDefaultPolicies` for a third workspace `C` to test the allow-all default for ADMIN/MEMBER/VIEWER **(requires a script run; ask the human)**.

### Step F. Seed records (as owner, then re-check as the listed creator)

Create leads/tasks from `seedRecords` with `POST /leads` and `POST /tasks`. For records "created by" agent1/agent2/mgr, create them while logged in as that user so `createdByMemberId` is right. L3/L4 need `assignedMemberId` = agent1's **member id**. If a creator lacks permission by policy, create it as owner and note that `createdByMemberId` will be the owner (then adjust expectations).

---

## 3. Scenario matrix

Each row: log in as the actor, call, compare. "Why" says which layer should decide. HTTP list = expected status; `list:` means check which seed records appear.

### 3.1 RBAC (permission only)

| ID   | Actor                   | Request                                                         | Expect                                        | Why                                                                        |
| ---- | ----------------------- | --------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- |
| S-01 | owner                   | `GET /tenants/{A}/roles`                                        | 200                                           | OWNER has `*`                                                              |
| S-02 | admin                   | `GET /tenants/{A}/roles`                                        | 200                                           | ADMIN has `roles:read`                                                     |
| S-03 | viewer                  | `GET /tenants/{A}/roles`                                        | 403 `Missing required permission: roles:read` | VIEWER lacks it                                                            |
| S-04 | viewer                  | `GET /tenants/{A}/members`                                      | 200 (or 403 if PBAC member policy absent)     | `members:read` + policy                                                    |
| S-05 | member                  | `GET /leads`                                                    | 403 permission                                | MEMBER role has no `leads:*` (O5)                                          |
| S-06 | viewer                  | `POST /tenants/{A}/roles`                                       | 403                                           | no `roles:create`                                                          |
| S-07 | admin                   | `DELETE /tenants` (close workspace)                             | 403                                           | ADMIN lacks `tenants:delete`/`close`                                       |
| S-08 | owner                   | same as S-07 on a throwaway workspace                           | allowed                                       | `*`                                                                        |
| S-09 | admin                   | add member with role `OWNER`                                    | 4xx                                           | OWNER only via ownership transfer                                          |
| S-10 | member                  | add member with role `ADMIN`                                    | 403                                           | lacks `members:invite`                                                     |
| S-11 | roleadmin               | `POST /tenants/{A}/roles` creating a role with `tenants:delete` | 403                                           | cannot grant more than you hold (`assertTenantRoleGrantable`) **(verify)** |
| S-12 | roleadmin               | assign role `ADMIN` to a member                                 | 403                                           | non-base role needs `roles:assign`                                         |
| S-13 | no token                | `GET /leads`                                                    | 401                                           | auth                                                                       |
| S-14 | outsider (no workspace) | `GET /tenants/{A}/members`                                      | 403/404                                       | not a member                                                               |
| S-15 | suspended               | any tenant call                                                 | 403                                           | member status SUSPENDED                                                    |

### 3.2 PBAC: default deny and policy matching

| ID   | Actor    | Request       | Expect                                  | Why                                                                   |
| ---- | -------- | ------------- | --------------------------------------- | --------------------------------------------------------------------- |
| S-30 | nopolicy | `GET /leads`  | 403 `Access denied by workspace policy` | has `leads:read`, no policy (O1)                                      |
| S-31 | nopolicy | `POST /leads` | 403 policy                              | same                                                                  |
| S-32 | owner    | `GET /leads`  | 200, list: L1-L5                        | OWNER bypass; owner write is audited as `policy.owner_bypass.leads.*` |
| S-33 | admin    | `GET /leads`  | depends on backfill; record result      | admin has RBAC `*`-like perms but PBAC needs an allow policy          |

### 3.3 ABAC conditions on leads (use the policies in the fixtures)

| ID    | Actor                   | Request                                              | Expect                                                                   | Why                                                                            |
| ----- | ----------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| S-20  | agent1                  | `GET /leads`                                         | list: L1 (own), L3 (assigned). Not L2, L4, L5                            | `$assignedTo` OR created-by-self; L4 confidential denied                       |
| S-21  | agent1                  | `GET /leads/{L2}`                                    | 403                                                                      | created by agent2, not assigned                                                |
| S-22  | agent1                  | `GET /leads/{L4}`                                    | 403                                                                      | deny priority 100 beats allow priority 10 (assigned, but confidential)         |
| S-23  | agent1                  | `POST /leads` with `departmentScopeId = sales_north` | 201                                                                      | in `actor.departmentIds`                                                       |
| S-24  | agent1                  | `POST /leads` with `departmentScopeId = support`     | 403                                                                      | not in own departments                                                         |
| S-24b | agent1                  | `POST /leads` omitting `departmentScopeId`           | record result (O3)                                                       | condition on null attribute should fail closed -> expect 403                   |
| S-25  | agent1                  | `PATCH /leads/{L1}`                                  | 200                                                                      | created by self                                                                |
| S-26  | agent1                  | `PATCH /leads/{L3}`                                  | 403                                                                      | assigned but not creator; update policy is creator-only                        |
| S-27  | agent1                  | `DELETE /leads/{L1}`                                 | 403                                                                      | no delete policy (default deny) and no `leads:delete` permission               |
| S-28  | agent2                  | `GET /leads`                                         | list: L2 only                                                            | own created; not assigned anything                                             |
| S-29  | agent1                  | `POST /leads` with `isConfidential:true`             | 403                                                                      | deny applies to `*` action incl. create                                        |
| S-40  | mgr                     | `GET /leads`                                         | list: L1, L3, L4, L5, L2 (team: agent1, agent2 report to mgr; mgr's own) | `$inTeamOf` on creator; L4 via priority 50 confidential allow                  |
| S-41  | mgr                     | `PATCH /leads/{L2}`                                  | 200                                                                      | agent2 is in team                                                              |
| S-42  | mgr                     | `DELETE /leads/{L5}`                                 | 403                                                                      | status `won`, delete only status=new                                           |
| S-43  | mgr                     | `DELETE /leads/{L1}`                                 | 200                                                                      | status new, not confidential                                                   |
| S-44  | mgr                     | `DELETE /leads/{L4}`                                 | 403                                                                      | confidential, `all` condition fails                                            |
| S-45  | agent3 (group vip_desk) | `GET /leads`                                         | list: L1, L2, L3, L5 (not L4)                                            | group allow-all read, but the role-level confidential deny (100) still applies |
| S-46  | agent3                  | `PATCH /leads/{L1}`                                  | 403                                                                      | group only grants read                                                         |
| S-47  | agent3                  | `GET /leads/{L4}`                                    | 403                                                                      | role-level deny priority 100 on confidential still applies to the user's role  |

### 3.4 Priority and deny semantics (create temporary policies, remove them after)

| ID   | Setup                                                                                           | Expect                                                                                                      |
| ---- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| S-50 | Attach to SALES_AGENT: allow leads read priority 200 `always`                                   | agent1 can now read L4: higher tier allow beats the priority-100 deny                                       |
| S-51 | Same priority 200 plus a deny priority 200 `always`                                             | agent1 denied: same tier, deny wins                                                                         |
| S-52 | Set a policy `isActive:false`                                                                   | it is ignored; decision as before                                                                           |
| S-53 | Policy action `*` allow, plus action `update` deny same priority                                | update denied, read allowed                                                                                 |
| S-54 | Detach the only allow policy from SALES_AGENT                                                   | agent1 `GET /leads` -> 403 (after cache TTL)                                                                |
| S-55 | Attach `viewer_explicit_deny_delete` (in fixtures) and an allow-all at same priority for VIEWER | `DELETE /files/{id}` 403                                                                                    |
| S-56 | `POST /policies/evaluate` for agent1 / L4 / read                                                | `deny`; the response should not leak the evaluation trace to non-admins (the middleware never leaks traces) |

### 3.5 Organization scope, hierarchy, shifts

| ID   | Setup                                                                                                                         | Expect                                                                                                          |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| S-60 | Add member-scope grant: agent2 gets DEPARTMENT `sales` with includeChildren (`PUT /org/members/{id}/scopes`, **verify body**) | after cache TTL agent2 may create leads with `departmentScopeId = sales` and `sales_north`                      |
| S-61 | agent1 `GET /tasks/labels`                                                                                                    | 200 (RBAC only) - confirm O2                                                                                    |
| S-62 | Remove agent1's manager link; rebuild hierarchy                                                                               | mgr no longer sees agent1's leads (S-40 list loses L1)                                                          |
| S-63 | Move agent1 to manager chain mgr -> agent3 -> agent1                                                                          | agent3 reads agent1's leads only if an `$inTeamOf` policy is attached to agent3's role (it is not) -> still 403 |
| S-64 | Department deleted (soft) that a member's scope points to                                                                     | actor `departmentIds` drops it; creating leads in it is denied                                                  |

### 3.6 Tasks

| ID   | Actor                                 | Request                   | Expect                                            | Why                                                                                                                     |
| ---- | ------------------------------------- | ------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| S-70 | member (primary dept sales, fixtures) | `GET /tasks`              | list: T1 only (T2 other dept, T3 PERSONAL by mgr) | `task_member_read_dept` + private deny. Needs `tasks:read` on MEMBER; if 403 permission, grant it to the role and rerun |
| S-71 | member                                | `GET /tasks/{T3}`         | 403                                               | PERSONAL deny priority 100                                                                                              |
| S-72 | agent1                                | `POST /tasks`             | 403 policy                                        | no tasks policy for SALES_AGENT (default deny)                                                                          |
| S-73 | mgr                                   | `POST /tasks/{id}/assign` | 403 policy                                        | mgr has `tasks:assign` but no tasks policy -> confirms default deny                                                     |
| S-74 | owner                                 | all task ops              | 200                                               | bypass                                                                                                                  |

### 3.7 Cross-tenant isolation

| ID   | Actor                                | Request                                                 | Expect                                          |
| ---- | ------------------------------------ | ------------------------------------------------------- | ----------------------------------------------- |
| S-80 | betaowner                            | `GET /tenants/{A}/members`                              | 403/404                                         |
| S-81 | owner (A)                            | `GET /tenants/{B}/members`                              | 403/404                                         |
| S-82 | owner (A)                            | `GET /leads/{id of a B lead}`                           | 404 (RLS + tenant filter)                       |
| S-83 | owner (A)                            | `POST /leads` with `x-tenant-id: {B}` and no bff secret | header ignored; created in A or 400, never in B |
| S-84 | owner (A)                            | `POST /policies/{policyFromB}/roles/{roleInA}`          | 4xx                                             |
| S-85 | admin (A)                            | `GET /rbac/tenants/{B}/roles`                           | 403/404                                         |
| S-86 | user in both A and B, no tenant hint | `GET /leads`                                            | 400 `TENANT_REQUIRED` (O4)                      |

### 3.8 Admin guard rails (who can edit access)

| ID   | Actor     | Request                                                      | Expect                                           |
| ---- | --------- | ------------------------------------------------------------ | ------------------------------------------------ |
| S-90 | agent1    | `POST /policies`                                             | 403 `roles:update`                               |
| S-91 | roleadmin | `POST /policies` valid                                       | 201                                              |
| S-92 | roleadmin | `POST /policies` with `resource:"nonexistent"`               | 400 validation                                   |
| S-93 | roleadmin | policy with attribute `actor.foo` in leaf attribute position | 400 (attributes must start with `resource.`)     |
| S-94 | roleadmin | condition depth 6 or >50 nodes                               | 400                                              |
| S-95 | roleadmin | `DELETE /tenants/{A}/roles/{OWNER role}`                     | 4xx system role protected **(verify)**           |
| S-96 | admin     | `GET /tenants/{A}/access/explain`                            | 200 with explanation of the caller's permissions |
| S-97 | viewer    | `GET /policies`                                              | 403                                              |

### 3.9 Platform staff

Log in through the platform login (`POST /platform/auth/login`, separate from tenant login).

| ID   | Actor                                | Request                            | Expect                                                                                            |
| ---- | ------------------------------------ | ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| P-01 | SUPER_ADMIN                          | list staff (`platform_staff:read`) | 200                                                                                               |
| P-02 | SUPPORT_STAFF                        | list staff                         | 403 (no `platform_staff:read`)                                                                    |
| P-03 | BILLING_STAFF                        | read billing/plans                 | 200                                                                                               |
| P-04 | BILLING_STAFF                        | start tenant support session       | 403 (no `tenant_support:start`)                                                                   |
| P-05 | READ_ONLY_AUDITOR                    | read audit logs                    | 200                                                                                               |
| P-06 | READ_ONLY_AUDITOR                    | create coupon / suspend tenant     | 403                                                                                               |
| P-07 | TECHNICAL_SUPPORT                    | system health read                 | 200; create coupon -> 403                                                                         |
| P-08 | SUPPORT_STAFF                        | start support session on tenant A  | pending/approved flow (needs `tenant_support:approve` by tenant side or super admin **(verify)**) |
| P-09 | SUPPORT_STAFF in an approved session | read leads incl. L4 confidential   | denied unless scope `FULL_ADMIN`                                                                  |
| P-10 | SUPPORT_STAFF in session on A        | request tenant B resource          | 403 `Support session is scoped to another workspace`                                              |
| P-11 | SUPPORT_STAFF                        | any write in session               | allowed only with `tenant_support:write` and written to the platform action log                   |
| P-12 | platform staff token                 | tenant-only route without session  | 403/401                                                                                           |
| P-13 | tenant user token                    | any `/platform/*` route            | 401/403                                                                                           |
| P-14 | non-super-admin                      | assign SUPER_ADMIN role to staff   | 403 `Only Super Admins can assign the SUPER_ADMIN role`                                           |

### 3.10 Audit checks

After the run, as owner/admin read the audit log (`audit:read` **(verify route)**) and confirm: `pbac.access.denied` entries exist for S-21, S-22, S-24 (actor, resource, action, no trace in the payload); owner writes logged as `policy.owner_bypass.*`; role/policy/member changes logged.

---

## 4. How to run and report

1. Do Steps A to F. After each step, call a read endpoint to confirm the data exists. If setup fails, stop and report; do not fake later results.
2. Wait 5 minutes (or invalidate caches) after the last policy/hierarchy change before the first read test.
3. For each scenario: log in as the actor (fresh token), send the request, capture status and body, compare to Expect.
4. For list tests, compare the set of returned lead ids to the expected set (compare by `name`, which you set to the seed key such as `L1_by_agent1`).
5. Clean up temporary policies from 3.4 as you go, so later tests are not polluted.
6. Never run these against a production database.

Report as a table: `ID | Actor | Request | Expected | Actual status | Actual detail | PASS/FAIL/BLOCKED`, then:

- a list of FINDINGS (real mismatches) with the exact request/response,
- a list of BLOCKED tests with the reason (for example "no endpoint found"),
- a list of assumptions you had to correct from the **(verify)** items.

Treat these as higher severity if they fail: S-22, S-27, S-80 to S-86, P-09, P-10, P-13 (data exposure or privilege escalation).
