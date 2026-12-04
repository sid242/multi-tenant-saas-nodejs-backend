ALTER TABLE "UserGroupMember" ADD COLUMN "addedByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD COLUMN "createdByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD COLUMN "updatedByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ADD COLUMN "createdByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "Refund" ADD COLUMN "requestedByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ADD COLUMN "requestedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ADD COLUMN "requestedByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroupMember" ADD CONSTRAINT "UserGroupMember_addedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("addedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_updatedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("updatedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantEntitlementOverride" ADD CONSTRAINT "TenantEntitlementOverride_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_requestedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("requestedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_requestedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("requestedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "SubscriptionChange" ADD CONSTRAINT "SubscriptionChange_tenant_requester_fk" FOREIGN KEY ("tenantId","requestedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("requestedByMemberId") ON UPDATE no action;
--> statement-breakpoint
UPDATE "UserGroup" r SET "createdByStaffId" = s."id" FROM "PlatformStaff" s WHERE r."scope" = 'PLATFORM' AND r."createdBy"::text = s."id"::text AND r."createdByStaffId" IS NULL;

--> statement-breakpoint
UPDATE "UserGroup" r SET "updatedByStaffId" = s."id" FROM "PlatformStaff" s WHERE r."scope" = 'PLATFORM' AND r."updatedBy"::text = s."id"::text AND r."updatedByStaffId" IS NULL;

--> statement-breakpoint
UPDATE "UserGroupMember" r SET "addedByStaffId" = s."id" FROM "PlatformStaff" s WHERE r."tenantId" IS NULL AND r."addedBy"::text = s."id"::text AND r."addedByStaffId" IS NULL;

--> statement-breakpoint
UPDATE "TenantEntitlementOverride" r SET "createdByStaffId" = s."id" FROM "PlatformStaff" s WHERE true AND r."createdBy"::text = s."id"::text AND r."createdByStaffId" IS NULL;

--> statement-breakpoint
UPDATE "Refund" r SET "requestedByStaffId" = s."id" FROM "PlatformStaff" s WHERE true AND r."requestedBy"::text = s."id"::text AND r."requestedByStaffId" IS NULL;

-- SubscriptionChange.requestedBy is polymorphic with no historical discriminator.
-- Preserve ambiguous attribution until a verified source mapping is available.
