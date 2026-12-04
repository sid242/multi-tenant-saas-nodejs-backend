ALTER TABLE "User" ALTER COLUMN "twoFactorRecoveryCodes" SET DATA TYPE jsonb USING "twoFactorRecoveryCodes"::jsonb;--> statement-breakpoint
ALTER TABLE "PlatformStaff" ALTER COLUMN "twoFactorRecoveryCodes" SET DATA TYPE jsonb USING "twoFactorRecoveryCodes"::jsonb;--> statement-breakpoint
ALTER TABLE "Session" ADD COLUMN "revokedAt" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "Session" ADD COLUMN "revokedReason" text;--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "TenantSlugHistory" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "Permission" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "RolePermission" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "TenantMemberRole" ADD COLUMN "validFrom" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "TenantMemberRole" ADD COLUMN "validTo" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "TenantMemberRole" ADD COLUMN "grantedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "TenantMemberRole" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "InvoiceSequence" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "BillingWebhook" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "TenantUsageRecord" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "PlatformPermission" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "PlatformSupportSession" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "PlatformUserGroup" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "EmailMessage" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "AnnouncementDismissal" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ConsentRecord" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "DataExportRequest" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "AccountDeletionRequest" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "TenantLegalHold" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "TenantTombstone" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "UsageDaily" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "UsageEvent" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ReportRun" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "ChatChannelMember" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "PlatformChatChannelMember" ADD COLUMN "createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_referredByTenantId_Tenant_id_fk" FOREIGN KEY ("referredByTenantId") REFERENCES "public"."Tenant"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantMemberRole" ADD CONSTRAINT "TenantMemberRole_tenant_grantor_fk" FOREIGN KEY ("tenantId","grantedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("grantedByMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "tenant_scim_tokens_tenant_status_idx" ON "tenant_scim_tokens" USING btree ("tenant_id","status");--> statement-breakpoint
CREATE INDEX "TenantMemberRole_tenant_validTo_idx" ON "TenantMemberRole" USING btree ("tenantId","validTo");--> statement-breakpoint
CREATE INDEX "TenantModule_moduleId_idx" ON "TenantModule" USING btree ("moduleId");--> statement-breakpoint
CREATE INDEX "Invoice_planId_idx" ON "Invoice" USING btree ("planId");--> statement-breakpoint
CREATE INDEX "PlatformUserGroupMember_groupId_idx" ON "PlatformUserGroupMember" USING btree ("groupId");--> statement-breakpoint
CREATE INDEX "PlatformUserGroupRole_groupId_idx" ON "PlatformUserGroupRole" USING btree ("groupId");--> statement-breakpoint
CREATE INDEX "EmailMessage_templateId_idx" ON "EmailMessage" USING btree ("templateId");--> statement-breakpoint
CREATE INDEX "AuditRetentionRun_tenantId_startedAt_idx" ON "AuditRetentionRun" USING btree ("tenantId","startedAt");--> statement-breakpoint
CREATE INDEX "NotificationPref_tenantId_userId_idx" ON "NotificationPreference" USING btree ("tenantId","userId");--> statement-breakpoint
CREATE INDEX "Notification_recipientMemberId_idx" ON "Notification" USING btree ("recipientMemberId");--> statement-breakpoint
CREATE INDEX "ConsentRecord_tenantId_userId_idx" ON "ConsentRecord" USING btree ("tenantId","userId");--> statement-breakpoint
CREATE INDEX "FeedbackItem_userId_idx" ON "FeedbackItem" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "OnboardingProgress_userId_idx" ON "OnboardingProgress" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "WhatsAppMessage_templateId_idx" ON "WhatsAppMessage" USING btree ("templateId");--> statement-breakpoint
CREATE INDEX "WhatsAppCampaign_templateId_idx" ON "WhatsAppCampaign" USING btree ("templateId");--> statement-breakpoint
CREATE INDEX "WhatsAppCampaignRecipient_messageId_idx" ON "WhatsAppCampaignRecipient" USING btree ("messageId");--> statement-breakpoint
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_provisioningStatus_check" CHECK ("Tenant"."provisioningStatus" IN ('PENDING', 'PROVISIONING', 'ACTIVE', 'FAILED', 'SUSPENDED', 'DEACTIVATED'));--> statement-breakpoint
ALTER TABLE "TenantMember" ADD CONSTRAINT "TenantMember_employmentType_check" CHECK ("TenantMember"."employmentType" IS NULL OR "TenantMember"."employmentType" IN ('FULL_TIME', 'PART_TIME', 'CONTRACTOR', 'INTERN')) NOT VALID;--> statement-breakpoint
ALTER TABLE "Permission" ADD CONSTRAINT "Permission_scope_check" CHECK ("Permission"."scope" IN ('TENANT', 'PLATFORM'));--> statement-breakpoint
ALTER TABLE "Permission" ADD CONSTRAINT "Permission_riskLevel_check" CHECK ("Permission"."riskLevel" IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL'));--> statement-breakpoint
ALTER TABLE "AppRole" ADD CONSTRAINT "AppRole_scope_check" CHECK ("AppRole"."scope" IN ('TENANT', 'PLATFORM'));--> statement-breakpoint
ALTER TABLE "Plan" ADD CONSTRAINT "Plan_billingInterval_check" CHECK ("Plan"."billingInterval" IN ('MONTHLY', 'ANNUAL', 'YEARLY', 'LIFETIME'));--> statement-breakpoint
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_billingInterval_check" CHECK ("Subscription"."billingInterval" IN ('MONTHLY', 'ANNUAL', 'YEARLY', 'LIFETIME'));--> statement-breakpoint
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_provider_check" CHECK ("Subscription"."provider" IN ('razorpay', 'stripe', 'manual'));--> statement-breakpoint
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_status_check" CHECK ("Invoice"."status" IN ('DRAFT', 'OPEN', 'PAID', 'VOID', 'UNCOLLECTABLE'));--> statement-breakpoint
ALTER TABLE "BillingWebhook" ADD CONSTRAINT "BillingWebhook_provider_check" CHECK ("BillingWebhook"."provider" IN ('razorpay', 'stripe', 'manual'));--> statement-breakpoint
ALTER TABLE "BillingWebhook" ADD CONSTRAINT "BillingWebhook_status_check" CHECK ("BillingWebhook"."status" IN ('RECEIVED', 'PENDING', 'PROCESSING', 'PROCESSED', 'FAILED', 'IGNORED'));--> statement-breakpoint
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_provider_check" CHECK ("Payment"."provider" IN ('razorpay', 'stripe', 'manual'));--> statement-breakpoint
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_status_check" CHECK ("Payment"."status" IN ('CREATED', 'PENDING', 'AUTHORIZED', 'CAPTURED', 'PAID', 'FAILED', 'REFUNDED', 'PARTIALLY_REFUNDED'));--> statement-breakpoint
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_provider_check" CHECK ("Refund"."provider" IN ('razorpay', 'stripe', 'manual'));--> statement-breakpoint
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_status_check" CHECK ("Refund"."status" IN ('INITIATED', 'PROCESSING', 'PROCESSED', 'FAILED'));--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_status_check" CHECK ("SubscriptionChange"."status" IN ('PENDING', 'COMPLETED', 'FAILED', 'CANCELLED'));--> statement-breakpoint
ALTER TABLE "SupportAccessApproval" ADD CONSTRAINT "SupportAccessApproval_kind_check" CHECK ("SupportAccessApproval"."kind" IN ('STAFF', 'TENANT_CONSENT'));--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ADD CONSTRAINT "TenantDbOperation_kind_check" CHECK ("TenantDbOperation"."kind" IN ('PROVISION', 'MIGRATE_SCHEMA', 'SWITCH_TO_DEDICATED', 'ROLLBACK_TO_SHARED', 'BACKUP', 'RESTORE', 'VERIFY', 'HEALTH_CHECK'));--> statement-breakpoint
ALTER TABLE "TenantDbOperation" ADD CONSTRAINT "TenantDbOperation_status_check" CHECK ("TenantDbOperation"."status" IN ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED'));--> statement-breakpoint
ALTER TABLE "AuditRetentionRun" ADD CONSTRAINT "AuditRetentionRun_status_check" CHECK ("AuditRetentionRun"."status" IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED'));--> statement-breakpoint
ALTER TABLE "WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_status_check" CHECK ("WebhookDelivery"."status" IN ('PENDING', 'SUCCESS', 'FAILED'));--> statement-breakpoint
ALTER TABLE "WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_status_check" CHECK ("WebhookEndpoint"."status" IN ('ACTIVE', 'DISABLED', 'FAILING'));--> statement-breakpoint
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_status_check" CHECK ("ReportRun"."status" IN ('PENDING', 'RUNNING', 'COMPLETED', 'FAILED'));--> statement-breakpoint
ALTER TABLE "OnboardingProgress" ADD CONSTRAINT "OnboardingProgress_status_check" CHECK ("OnboardingProgress"."status" IN ('PENDING', 'COMPLETED', 'SKIPPED'));--> statement-breakpoint
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_status_check" CHECK ("SupportTicket"."status" IN ('OPEN', 'PENDING', 'RESOLVED', 'CLOSED'));