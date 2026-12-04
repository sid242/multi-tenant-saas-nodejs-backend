# ADR 0005: SSO Domain Ownership & Verified Support Approvals

- **Status**: Accepted
- **Context**: Self-service SSO domain claiming or unrestricted staff impersonation introduces cross-tenant account takeover risk.
- **Decision**: SSO domains require DNS TXT ownership verification before activation (`TenantSsoDomain`). Staff support access requires an explicit `SupportAccessApproval` (owner consent or delegated approval with no self-approval) bound to a short-lived `PlatformSupportSession`, with confidential records gated on `FULL_ADMIN`.
- **Consequences**: Prevents unauthorized domain hijacking and ensures every support access is consented, scoped, and audited.
