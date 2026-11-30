# SSO identity and isolation decisions

## Domain ownership and first sign-in

`TenantSsoDomain` and `UserSsoIdentity` are primary-database identity registries.
They are explicitly excluded from tenant data copies. Their RLS policies permit
the platform/runtime registry roles and deny reads in a tenant-role transaction.

Administrators with `tenants:update` create a domain challenge, publish its exact
value at `_foundation-sso.<domain>`, and verify it. A partial unique index prevents
two workspaces from verifying the same domain, including concurrent verifications.
Personal email domains cannot be claimed. Login discovery and callbacks both
require verified ownership; configuring `allowedDomains` alone grants no access.

An existing global account must already have an active, non-deleted membership.
An unrelated workspace cannot use JIT to attach that account. The user must first
accept an invitation while authenticated. A genuinely new shared-mode user is
created with membership, default role and issuer/subject binding in one transaction.
Dedicated-workspace JIT is denied until a durable cross-database provisioning
workflow exists; pre-provisioned dedicated members can sign in.

Subsequent logins use `(tenantId, issuer, subject)` rather than following email
changes to another global account. OIDC requires `email_verified === true` unless
the administrator explicitly configures the audited `trustUnverifiedEmail` option.
SAML requires signed assertions, the configured IdP issuer and a stable NameID.
Changing issuer/subject mappings requires an explicit recovery process; email
alone cannot replace an existing binding.

## Outbound identity-provider requests

Discovery, token exchange and JWKS retrieval use the shared bounded HTTP transport.
It validates DNS addresses inside the actual connection lookup, keeps TLS hostname
verification, never follows redirects and limits request time and response bytes.
JWKS resolvers have bounded caching. Loopback HTTP is permitted only when explicitly
requested outside production for local provider fixtures.

This uses Node's native HTTP transport to avoid adding another HTTP-client
dependency. The security property is validation of the actual connected address,
rather than a DNS preflight followed by an independent fetch resolution.

References: [jose custom fetch](https://github.com/panva/jose/blob/main/docs/jwks/remote/variables/customFetch.md)
and [OWASP SSRF prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html).

## Workspace changes and global sessions

SCIM display names belong to `TenantMember.displayName`; directory updates do not
rename the global user. Suspension, removal, role changes and offboarding invalidate
workspace permissions and disconnect that workspace's realtime access. They do not
revoke unrelated workspaces' refresh sessions. Membership status is re-read during
tenant admission. The existing membership generation counter is incremented; this
iteration does not introduce a new workspace-version claim into global JWTs.

Public API data queries enter a short, routed tenant-role transaction and finish
before the response is sent. The public directory returns only member ID, user ID,
workspace display name, status and join time. Private contact/employment fields
are excluded. Invalid pagination is rejected rather than passed to PostgreSQL.

## Personal addresses and maintenance

The existing Address table is retained during this release. A personal-address
transaction sets only `app.user_id`; its policy requires a null tenant, USER owner
type and exact owner ID. Tenant-address transactions require a matching tenant and
TENANT/MEMBER owner type. The strict policy generator preserves this distinction.
This implements the single-table alternative in I2 without moving existing rows.

Privacy maintenance uses an explicit platform-role transaction and transaction-local
database context. Retention row cleanup and each deletion/purge unit commit before
success is counted. Purge failures propagate and are logged; they cannot silently
produce a successful tombstone. Membership rows are soft-deleted during account
anonymization so immutable audit references remain valid.

Dedicated database erasure and object-storage erasure are not complete. Purges are
blocked for dedicated tenants and while file metadata still exists, preventing
loss of object references or false completion. Shared retention is tested across
two tenants. Fleet retention, storage deletion, immutable audit PII handling and
restore/backup rehearsals remain release work.

## Rollout requirements

Apply the additive migrations before deploying the new code. Existing active SSO
customers must verify their domains before sign-in with this version; retain and
test an authorized owner recovery path during rollout. Rehearse real SAML/OIDC
providers, DNS propagation, dedicated pre-provisioning and issuer changes in staging.
No applied migration or existing actor/timestamp column was renamed by this work.
