# Staff and customer session security

## Customer sessions

PostgreSQL `Session` is authoritative for refresh rotation and individual
revocation. Issuance always creates a session, including magic-link and invitation
sign-ins; subsequent metadata writes update that same record. Refresh consumption
is an atomic conditional database update, so concurrent redemption has one winner.
The refresh authentication method survives rotation.

New access tokens contain a session token ID and the user's durable token
version. HTTP authentication and realtime access checks verify the account's
status/version and the referenced session. Logout or device revocation invalidates
that session's access token as well as its refresh token. Revoke-all increments
the durable version and revokes session rows without scanning Redis.

Impersonated access also requires its active server-side impersonation record.
Ending impersonation invalidates the signed token. Legacy user access tokens
without a session ID remain version-checked until their existing short expiry.

## Platform staff

Staff without MFA receive an `ENROLL_2FA` token with audience
`platform-enrollment`, valid for five minutes. It can call only setup, enable and
logout routes. It cannot authorize platform data or realtime connections. Normal
staff sessions require MFA and are backed by `StaffSession`, with a one-hour JWT.
Support tokens cannot authorize platform routes.

The BFF stores enrollment tokens in a separate HttpOnly cookie restricted to
`/api/platform/auth/enroll`. Tokens never appear in browser JSON. After enrollment,
the operator saves recovery codes and signs in again. TOTP time steps are
single-use across challenges and sensitive operations; recovery-code consumption
uses an atomic database comparison. Staff authentication has a fail-closed rate
limit and exponential account lockout after repeated failures.

Staff logout revokes the current session before the BFF reports success. Credential,
status and MFA changes revoke sessions. Database triggers also enforce revocation
for older replicas that update security fields during a rollout.

## Staff recovery

An authorized operator must provide a reason and fresh authenticator code. Self
reset through administration is rejected, and the operator must be allowed to
grant the target's effective privileges. The target receives a 15-minute,
single-use reset link. Administrators never receive or choose its new password.

Only the token hash is stored. The email link carries the token in a URL fragment;
the frontend removes it before submission, keeping it out of HTTP request URLs
and referrers. Requesting recovery blocks password login and revokes sessions
until recovery completes. Redemption, password update and session revocation are
atomic. An inactive staff account cannot redeem a reset link. Audits identify the
requester, target and reason without recording credentials.

## Migrations and rollout

| Migration | Additive change                                                  |
| --------- | ---------------------------------------------------------------- |
| 0073      | Nullable customer token version                                  |
| 0074      | Nullable session token ID and durable staff session table        |
| 0075      | Staff recovery table and nullable recovery-required timestamp    |
| 0076      | Revoke tenant-role access to new primary staff security tables   |
| 0077      | Credential/status change triggers for durable session revocation |
| 0078–0079 | Verified support approvals and control-plane privileges          |
| 0080–0081 | Persistent SSO enforcement epoch and transition trigger          |

Apply migrations and deploy the backend socket-ticket contract before its dependent
frontend. Secure staff recovery controls also check `/platform/auth/me` for their
capability contract. Existing staff JWTs without durable session
IDs require a fresh sign-in; unenrolled operators must enroll MFA. Keep identity
provider and email delivery available during rollout. Do not drop legacy columns
or edit applied migrations to roll back application code.

New staff-IP/device notifications, role IP allowlists and the wider isolation/data/
organisation plan remain separately tracked.

## Socket credentials

The browser receives a signed, single-use ticket with audience `socket`, type
`SOCKET` and a 60-second lifetime. It contains no API credential. The API credential
is encrypted in Redis for those 60 seconds. The handshake consumes the ticket
atomically, checks the exact workspace/surface and revalidates the underlying
session. HTTP authentication rejects the socket audience. Reconnects obtain a new
ticket; the live access monitor continues checking the original durable session.

## Support approvals

Write access, including ASSIST, requires a stored approval from another authorized
operator or an active workspace owner. There is no super-admin bypass. Approval
records expire after 15 minutes and bind requester, workspace, scope, mode, target
and maximum duration. The requester cannot submit an approver ID or consent flag.
Consumption, support-session insertion and the start audit commit together.
Workspace owner consent is available in security settings and rejects a linked
staff identity approving its own request. Request notifications remain separate work.
