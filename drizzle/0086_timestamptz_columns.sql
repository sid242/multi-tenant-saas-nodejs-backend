DROP TRIGGER IF EXISTS "User_security_session_revocation" ON "User";--> statement-breakpoint
DROP TRIGGER IF EXISTS "PlatformStaff_security_session_revocation" ON "PlatformStaff";--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "emailVerifiedAt" SET DATA TYPE timestamp (3) with time zone USING "emailVerifiedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "phoneVerifiedAt" SET DATA TYPE timestamp (3) with time zone USING "phoneVerifiedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "passwordChangedAt" SET DATA TYPE timestamp (3) with time zone USING "passwordChangedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "lockedUntil" SET DATA TYPE timestamp (3) with time zone USING "lockedUntil" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "lastLoginAt" SET DATA TYPE timestamp (3) with time zone USING "lastLoginAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "twoFactorEnabledAt" SET DATA TYPE timestamp (3) with time zone USING "twoFactorEnabledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "lastPasswordResetAt" SET DATA TYPE timestamp (3) with time zone USING "lastPasswordResetAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "termsAcceptedAt" SET DATA TYPE timestamp (3) with time zone USING "termsAcceptedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "lastSeenAt" SET DATA TYPE timestamp (3) with time zone USING "lastSeenAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "deletedAt" SET DATA TYPE timestamp (3) with time zone USING "deletedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "User" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Session" ALTER COLUMN "rotatedAt" SET DATA TYPE timestamp (3) with time zone USING "rotatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Session" ALTER COLUMN "lastActiveAt" SET DATA TYPE timestamp (3) with time zone USING "lastActiveAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Session" ALTER COLUMN "lastActiveAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Session" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Session" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Session" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "VerificationToken" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "VerificationToken" ALTER COLUMN "usedAt" SET DATA TYPE timestamp (3) with time zone USING "usedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "VerificationToken" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "VerificationToken" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UserGroupMember" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserGroupMember" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UserGroup" ALTER COLUMN "archivedAt" SET DATA TYPE timestamp (3) with time zone USING "archivedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserGroup" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserGroup" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UserGroup" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserGroup" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UserLoginEvent" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserLoginEvent" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppOtpChallenge" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppOtpChallenge" ALTER COLUMN "consumedAt" SET DATA TYPE timestamp (3) with time zone USING "consumedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppOtpChallenge" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppOtpChallenge" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "trialEndsAt" SET DATA TYPE timestamp (3) with time zone USING "trialEndsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "closedAt" SET DATA TYPE timestamp (3) with time zone USING "closedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "purgeScheduledAt" SET DATA TYPE timestamp (3) with time zone USING "purgeScheduledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Tenant" ALTER COLUMN "deletedAt" SET DATA TYPE timestamp (3) with time zone USING "deletedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "statusChangedAt" SET DATA TYPE timestamp (3) with time zone USING "statusChangedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "startDate" SET DATA TYPE timestamp (3) with time zone USING "startDate" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "endDate" SET DATA TYPE timestamp (3) with time zone USING "endDate" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "offboardedAt" SET DATA TYPE timestamp (3) with time zone USING "offboardedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "invitedAt" SET DATA TYPE timestamp (3) with time zone USING "invitedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "joinedAt" SET DATA TYPE timestamp (3) with time zone USING "joinedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "joinedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "lastLoginAt" SET DATA TYPE timestamp (3) with time zone USING "lastLoginAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "deletedAt" SET DATA TYPE timestamp (3) with time zone USING "deletedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantMember" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantEmailConfig" ALTER COLUMN "lastTestedAt" SET DATA TYPE timestamp (3) with time zone USING "lastTestedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantEmailConfig" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantEmailConfig" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantEmailConfig" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantEmailConfig" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantBranding" ALTER COLUMN "customDomainVerifiedAt" SET DATA TYPE timestamp (3) with time zone USING "customDomainVerifiedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantBranding" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantBranding" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantBranding" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantBranding" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantInvitation" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantInvitation" ALTER COLUMN "acceptedAt" SET DATA TYPE timestamp (3) with time zone USING "acceptedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantInvitation" ALTER COLUMN "revokedAt" SET DATA TYPE timestamp (3) with time zone USING "revokedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantInvitation" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantInvitation" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ALTER COLUMN "last_used_at" SET DATA TYPE timestamp (3) with time zone USING "last_used_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ALTER COLUMN "expires_at" SET DATA TYPE timestamp (3) with time zone USING "expires_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ALTER COLUMN "updated_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ALTER COLUMN "enforced_at" SET DATA TYPE timestamp (3) with time zone USING "enforced_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ALTER COLUMN "last_connection_test_at" SET DATA TYPE timestamp (3) with time zone USING "last_connection_test_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_sso_configs" ALTER COLUMN "updated_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "tenant_secrets" ALTER COLUMN "created_at" SET DATA TYPE timestamp (3) with time zone USING "created_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_secrets" ALTER COLUMN "created_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "tenant_secrets" ALTER COLUMN "updated_at" SET DATA TYPE timestamp (3) with time zone USING "updated_at" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "tenant_secrets" ALTER COLUMN "updated_at" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantSetting" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantSetting" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantSetting" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantSetting" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantSecurityPolicy" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantSecurityPolicy" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantSecurityPolicy" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantSecurityPolicy" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantSlugHistory" ALTER COLUMN "changedAt" SET DATA TYPE timestamp (3) with time zone USING "changedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantSlugHistory" ALTER COLUMN "changedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantSlugHistory" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AppModule" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AppModule" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AppModule" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AppModule" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Permission" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Permission" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AppRole" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AppRole" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AppRole" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AppRole" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantModule" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantModule" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UserGroupRole" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserGroupRole" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "GroupPolicy" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "GroupPolicy" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformRolePolicy" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformRolePolicy" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Policy" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Policy" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Policy" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Policy" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "RolePolicy" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "RolePolicy" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UserGroupPlatformRole" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UserGroupPlatformRole" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Lead" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Lead" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Lead" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Lead" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlanModule" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlanModule" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Plan" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Plan" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Plan" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Plan" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SubscriptionEvent" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SubscriptionEvent" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "trialEndsAt" SET DATA TYPE timestamp (3) with time zone USING "trialEndsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "currentPeriodStart" SET DATA TYPE timestamp (3) with time zone USING "currentPeriodStart" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "currentPeriodStart" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "currentPeriodEnd" SET DATA TYPE timestamp (3) with time zone USING "currentPeriodEnd" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "pausedAt" SET DATA TYPE timestamp (3) with time zone USING "pausedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "canceledAt" SET DATA TYPE timestamp (3) with time zone USING "canceledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Subscription" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "nextAttemptAt" SET DATA TYPE timestamp (3) with time zone USING "nextAttemptAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "billingPeriodStart" SET DATA TYPE timestamp (3) with time zone USING "billingPeriodStart" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "billingPeriodEnd" SET DATA TYPE timestamp (3) with time zone USING "billingPeriodEnd" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "dueDate" SET DATA TYPE timestamp (3) with time zone USING "dueDate" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "paidAt" SET DATA TYPE timestamp (3) with time zone USING "paidAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Invoice" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "InvoiceSequence" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "InvoiceSequence" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "BillingWebhook" ALTER COLUMN "processedAt" SET DATA TYPE timestamp (3) with time zone USING "processedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "BillingWebhook" ALTER COLUMN "processedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "BillingWebhook" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "BillingWebhook" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EntitlementDefinition" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EntitlementDefinition" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EntitlementDefinition" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EntitlementDefinition" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlanEntitlement" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlanEntitlement" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlanEntitlement" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlanEntitlement" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantUsageRecord" ALTER COLUMN "lastRecordedAt" SET DATA TYPE timestamp (3) with time zone USING "lastRecordedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantUsageRecord" ALTER COLUMN "lastRecordedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Payment" ALTER COLUMN "paidAt" SET DATA TYPE timestamp (3) with time zone USING "paidAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Payment" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Payment" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Payment" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Payment" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Refund" ALTER COLUMN "processedAt" SET DATA TYPE timestamp (3) with time zone USING "processedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Refund" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Refund" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Refund" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Refund" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ALTER COLUMN "effectiveAt" SET DATA TYPE timestamp (3) with time zone USING "effectiveAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformPermission" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformPermission" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformRolePermission" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformRolePermission" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformRole" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformRole" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformRole" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformRole" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "invitedAt" SET DATA TYPE timestamp (3) with time zone USING "invitedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "inviteExpiresAt" SET DATA TYPE timestamp (3) with time zone USING "inviteExpiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "twoFactorEnabledAt" SET DATA TYPE timestamp (3) with time zone USING "twoFactorEnabledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "lastLoginAt" SET DATA TYPE timestamp (3) with time zone USING "lastLoginAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformAuditLog" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformAuditLog" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ALTER COLUMN "startedAt" SET DATA TYPE timestamp (3) with time zone USING "startedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ALTER COLUMN "startedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ALTER COLUMN "endedAt" SET DATA TYPE timestamp (3) with time zone USING "endedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ALTER COLUMN "approvedAt" SET DATA TYPE timestamp (3) with time zone USING "approvedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ALTER COLUMN "consumedAt" SET DATA TYPE timestamp (3) with time zone USING "consumedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformUserGroupMember" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformUserGroupMember" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformUserGroupRole" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformUserGroupRole" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformUserGroup" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformUserGroup" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ALTER COLUMN "startedAt" SET DATA TYPE timestamp (3) with time zone USING "startedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ALTER COLUMN "finishedAt" SET DATA TYPE timestamp (3) with time zone USING "finishedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppAccountRegistry" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppAccountRegistry" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppAccountRegistry" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformWhatsAppAccountRegistry" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FileFolder" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FileFolder" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FileFolder" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FileFolder" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FileShare" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FileShare" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FileShare" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FileVersion" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FileVersion" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "scannedAt" SET DATA TYPE timestamp (3) with time zone USING "scannedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "deletedAt" SET DATA TYPE timestamp (3) with time zone USING "deletedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "lastAccessedAt" SET DATA TYPE timestamp (3) with time zone USING "lastAccessedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "File" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EmailMessage" ALTER COLUMN "sentAt" SET DATA TYPE timestamp (3) with time zone USING "sentAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailMessage" ALTER COLUMN "deliveredAt" SET DATA TYPE timestamp (3) with time zone USING "deliveredAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailMessage" ALTER COLUMN "openedAt" SET DATA TYPE timestamp (3) with time zone USING "openedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailMessage" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailMessage" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EmailSuppression" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailSuppression" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EmailTemplateVersion" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailTemplateVersion" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EmailTemplate" ALTER COLUMN "lastPublishedAt" SET DATA TYPE timestamp (3) with time zone USING "lastPublishedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailTemplate" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailTemplate" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "EmailTemplate" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "EmailTemplate" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AuditLog" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AuditLog" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "OutboxEvent" ALTER COLUMN "processedAt" SET DATA TYPE timestamp (3) with time zone USING "processedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "OutboxEvent" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "OutboxEvent" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "OutboxEvent" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "OutboxEvent" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ALTER COLUMN "lastArchivedAt" SET DATA TYPE timestamp (3) with time zone USING "lastArchivedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ALTER COLUMN "cutoffDate" SET DATA TYPE timestamp (3) with time zone USING "cutoffDate" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ALTER COLUMN "startedAt" SET DATA TYPE timestamp (3) with time zone USING "startedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ALTER COLUMN "startedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ALTER COLUMN "completedAt" SET DATA TYPE timestamp (3) with time zone USING "completedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Address" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Address" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Address" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Address" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Address" ALTER COLUMN "deletedAt" SET DATA TYPE timestamp (3) with time zone USING "deletedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "NotificationPreference" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "NotificationPreference" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "NotificationPreference" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "NotificationPreference" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Notification" ALTER COLUMN "readAt" SET DATA TYPE timestamp (3) with time zone USING "readAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Notification" ALTER COLUMN "archivedAt" SET DATA TYPE timestamp (3) with time zone USING "archivedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Notification" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Notification" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Notification" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PushSubscription" ALTER COLUMN "disabledAt" SET DATA TYPE timestamp (3) with time zone USING "disabledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PushSubscription" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PushSubscription" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PushSubscription" ALTER COLUMN "lastUsedAt" SET DATA TYPE timestamp (3) with time zone USING "lastUsedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "lastUsedAt" SET DATA TYPE timestamp (3) with time zone USING "lastUsedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "revokedAt" SET DATA TYPE timestamp (3) with time zone USING "revokedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ApiKey" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ALTER COLUMN "nextAttemptAt" SET DATA TYPE timestamp (3) with time zone USING "nextAttemptAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FeatureFlagRule" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FeatureFlagRule" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FeatureFlagRule" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FeatureFlagRule" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FeatureFlag" ALTER COLUMN "lastEvaluatedAt" SET DATA TYPE timestamp (3) with time zone USING "lastEvaluatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FeatureFlag" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FeatureFlag" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FeatureFlag" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FeatureFlag" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AnnouncementDismissal" ALTER COLUMN "dismissedAt" SET DATA TYPE timestamp (3) with time zone USING "dismissedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AnnouncementDismissal" ALTER COLUMN "dismissedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "startsAt" SET DATA TYPE timestamp (3) with time zone USING "startsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "startsAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "endsAt" SET DATA TYPE timestamp (3) with time zone USING "endsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "Announcement" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ChangelogEntry" ALTER COLUMN "publishedAt" SET DATA TYPE timestamp (3) with time zone USING "publishedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ChangelogEntry" ALTER COLUMN "publishedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ChangelogEntry" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ChangelogEntry" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ChangelogEntry" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ChangelogEntry" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "MaintenanceConfig" ALTER COLUMN "startsAt" SET DATA TYPE timestamp (3) with time zone USING "startsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "MaintenanceConfig" ALTER COLUMN "endsAt" SET DATA TYPE timestamp (3) with time zone USING "endsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "MaintenanceConfig" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "MaintenanceConfig" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "MaintenanceConfig" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "MaintenanceConfig" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ConsentRecord" ALTER COLUMN "acceptedAt" SET DATA TYPE timestamp (3) with time zone USING "acceptedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ConsentRecord" ALTER COLUMN "acceptedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "LegalDocument" ALTER COLUMN "effectiveAt" SET DATA TYPE timestamp (3) with time zone USING "effectiveAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "LegalDocument" ALTER COLUMN "effectiveAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "LegalDocument" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "LegalDocument" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "DataExportRequest" ALTER COLUMN "expiresAt" SET DATA TYPE timestamp (3) with time zone USING "expiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "DataExportRequest" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "DataExportRequest" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "DataExportRequest" ALTER COLUMN "completedAt" SET DATA TYPE timestamp (3) with time zone USING "completedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ALTER COLUMN "graceEndsAt" SET DATA TYPE timestamp (3) with time zone USING "graceEndsAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ALTER COLUMN "requestedAt" SET DATA TYPE timestamp (3) with time zone USING "requestedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ALTER COLUMN "requestedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ALTER COLUMN "completedAt" SET DATA TYPE timestamp (3) with time zone USING "completedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ALTER COLUMN "canceledAt" SET DATA TYPE timestamp (3) with time zone USING "canceledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantLegalHold" ALTER COLUMN "placedAt" SET DATA TYPE timestamp (3) with time zone USING "placedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantLegalHold" ALTER COLUMN "placedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantLegalHold" ALTER COLUMN "releasedAt" SET DATA TYPE timestamp (3) with time zone USING "releasedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantTombstone" ALTER COLUMN "closedAt" SET DATA TYPE timestamp (3) with time zone USING "closedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "TenantTombstone" ALTER COLUMN "closedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "TenantTombstone" ALTER COLUMN "purgedAt" SET DATA TYPE timestamp (3) with time zone USING "purgedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UsageDaily" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UsageDaily" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "UsageEvent" ALTER COLUMN "occurredAt" SET DATA TYPE timestamp (3) with time zone USING "occurredAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "UsageEvent" ALTER COLUMN "occurredAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ActivityFeed" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ActivityFeed" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ReportDefinition" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ReportDefinition" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ReportDefinition" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ReportDefinition" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "ReportRun" ALTER COLUMN "startedAt" SET DATA TYPE timestamp (3) with time zone USING "startedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ReportRun" ALTER COLUMN "finishedAt" SET DATA TYPE timestamp (3) with time zone USING "finishedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ReportRun" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "ReportRun" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "PlatformMetricsDaily" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "PlatformMetricsDaily" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "FeedbackItem" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "FeedbackItem" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ALTER COLUMN "completedAt" SET DATA TYPE timestamp (3) with time zone USING "completedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SupportTicketMessage" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportTicketMessage" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SupportTicket" ALTER COLUMN "resolvedAt" SET DATA TYPE timestamp (3) with time zone USING "resolvedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportTicket" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportTicket" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "SupportTicket" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "SupportTicket" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "tokenExpiresAt" SET DATA TYPE timestamp (3) with time zone USING "tokenExpiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "connectedAt" SET DATA TYPE timestamp (3) with time zone USING "connectedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "disconnectedAt" SET DATA TYPE timestamp (3) with time zone USING "disconnectedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppPhoneNumber" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppPhoneNumber" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppPhoneNumber" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppPhoneNumber" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "submittedAt" SET DATA TYPE timestamp (3) with time zone USING "submittedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "approvedAt" SET DATA TYPE timestamp (3) with time zone USING "approvedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "lastSyncedAt" SET DATA TYPE timestamp (3) with time zone USING "lastSyncedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ALTER COLUMN "consentedAt" SET DATA TYPE timestamp (3) with time zone USING "consentedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ALTER COLUMN "consentedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ALTER COLUMN "revokedAt" SET DATA TYPE timestamp (3) with time zone USING "revokedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "lastInboundMessageAt" SET DATA TYPE timestamp (3) with time zone USING "lastInboundMessageAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "customerServiceWindowExpiresAt" SET DATA TYPE timestamp (3) with time zone USING "customerServiceWindowExpiresAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "lastMessageAt" SET DATA TYPE timestamp (3) with time zone USING "lastMessageAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "scheduledAt" SET DATA TYPE timestamp (3) with time zone USING "scheduledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "acceptedAt" SET DATA TYPE timestamp (3) with time zone USING "acceptedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "sentAt" SET DATA TYPE timestamp (3) with time zone USING "sentAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "deliveredAt" SET DATA TYPE timestamp (3) with time zone USING "deliveredAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "readAt" SET DATA TYPE timestamp (3) with time zone USING "readAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "failedAt" SET DATA TYPE timestamp (3) with time zone USING "failedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessage" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppMessageAttachment" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppMessageAttachment" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppScheduledMessage" ALTER COLUMN "scheduledAt" SET DATA TYPE timestamp (3) with time zone USING "scheduledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppScheduledMessage" ALTER COLUMN "cancelledAt" SET DATA TYPE timestamp (3) with time zone USING "cancelledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppScheduledMessage" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppScheduledMessage" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppScheduledMessage" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppScheduledMessage" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ALTER COLUMN "scheduledAt" SET DATA TYPE timestamp (3) with time zone USING "scheduledAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppCampaignRecipient" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppCampaignRecipient" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppCampaignRecipient" ALTER COLUMN "updatedAt" SET DATA TYPE timestamp (3) with time zone USING "updatedAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppCampaignRecipient" ALTER COLUMN "updatedAt" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppUsageRecord" ALTER COLUMN "messageTimestamp" SET DATA TYPE timestamp (3) with time zone USING "messageTimestamp" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppUsageRecord" ALTER COLUMN "messageTimestamp" SET DEFAULT now();--> statement-breakpoint
ALTER TABLE "WhatsAppUsageRecord" ALTER COLUMN "createdAt" SET DATA TYPE timestamp (3) with time zone USING "createdAt" AT TIME ZONE 'UTC';--> statement-breakpoint
ALTER TABLE "WhatsAppUsageRecord" ALTER COLUMN "createdAt" SET DEFAULT now();--> statement-breakpoint
CREATE TRIGGER "User_security_session_revocation" BEFORE UPDATE OF "passwordHash", "status", "deletedAt" ON "User" FOR EACH ROW EXECUTE FUNCTION "revokeUserSessionsOnSecurityChange"();--> statement-breakpoint
CREATE TRIGGER "PlatformStaff_security_session_revocation" AFTER UPDATE OF "passwordHash", "status", "twoFactorSecret", "twoFactorEnabledAt", "passwordResetRequiredAt" ON "PlatformStaff" FOR EACH ROW EXECUTE FUNCTION "revokeStaffSessionsOnSecurityChange"();