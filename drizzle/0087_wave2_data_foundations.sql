CREATE TYPE "public"."LocalityKind" AS ENUM('CITY', 'VILLAGE');--> statement-breakpoint
ALTER TABLE "TenantInvitation" DROP CONSTRAINT "TenantInvitation_roleId_AppRole_id_fk";
--> statement-breakpoint
ALTER TABLE "TenantLegalHold" DROP CONSTRAINT "TenantLegalHold_placedByStaffId_PlatformStaff_id_fk";
--> statement-breakpoint
ALTER TABLE "TenantLegalHold" DROP CONSTRAINT "TenantLegalHold_releasedByStaffId_PlatformStaff_id_fk";
--> statement-breakpoint
ALTER TABLE "Address" ALTER COLUMN "localityKind" SET DATA TYPE "public"."LocalityKind" USING CASE WHEN "localityKind" IN ('CITY', 'VILLAGE') THEN "localityKind"::"public"."LocalityKind" ELSE NULL END;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Policy" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Policy" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Policy" ADD COLUMN "createdByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "FileFolder" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "FileShare" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "FileVersion" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "File" ADD COLUMN "ownerMemberId" uuid;--> statement-breakpoint
ALTER TABLE "EmailTemplateVersion" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Address" ADD COLUMN "userId" uuid;--> statement-breakpoint
ALTER TABLE "Address" ADD COLUMN "memberId" uuid;--> statement-breakpoint
ALTER TABLE "ReportDefinition" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD COLUMN "assignedMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "TenantMember_tenantId_id_unique" ON "TenantMember" USING btree ("tenantId","id");--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD CONSTRAINT "TenantInvitation_roleId_AppRole_id_fk" FOREIGN KEY ("roleId") REFERENCES "public"."AppRole"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Policy" ADD CONSTRAINT "Policy_tenantId_updatedByMemberId_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenantId_updatedByMemberId_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "FileFolder" ADD CONSTRAINT "FileFolder_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "FileShare" ADD CONSTRAINT "FileShare_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "FileVersion" ADD CONSTRAINT "FileVersion_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "File" ADD CONSTRAINT "File_tenantId_ownerMemberId_fk" FOREIGN KEY ("tenantId","ownerMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("ownerMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailTemplateVersion" ADD CONSTRAINT "EmailTemplateVersion_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD CONSTRAINT "EmailTemplate_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantAuditPolicy" ADD CONSTRAINT "TenantAuditPolicy_tenantId_updatedByMemberId_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Address" ADD CONSTRAINT "Address_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Address" ADD CONSTRAINT "Address_tenantId_memberId_fk" FOREIGN KEY ("tenantId","memberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantLegalHold" ADD CONSTRAINT "TenantLegalHold_placedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("placedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantLegalHold" ADD CONSTRAINT "TenantLegalHold_releasedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("releasedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ReportDefinition" ADD CONSTRAINT "ReportDefinition_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_tenantId_updatedByMemberId_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppConversation" ADD CONSTRAINT "WhatsAppConversation_tenantId_assignedMemberId_fk" FOREIGN KEY ("tenantId","assignedMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("assignedMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD CONSTRAINT "WhatsAppCampaign_tenantId_createdByMemberId_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "Address_tenantId_memberId_idx" ON "Address" USING btree ("tenantId","memberId");--> statement-breakpoint
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_databaseMode_check" CHECK ("Tenant"."databaseMode" IN ('shared', 'dedicated'));--> statement-breakpoint
ALTER TABLE "Tenant" ADD CONSTRAINT "Tenant_urlStyle_check" CHECK ("Tenant"."urlStyle" IN ('path', 'subdomain', 'customDomain'));--> statement-breakpoint
UPDATE "Address" a SET "userId" = a."ownerId" FROM "User" u WHERE a."ownerType" = 'USER' AND a."userId" IS NULL AND u."id" = a."ownerId";--> statement-breakpoint
UPDATE "Address" a SET "memberId" = a."ownerId" FROM "TenantMember" tm WHERE a."ownerType" = 'MEMBER' AND a."memberId" IS NULL AND tm."tenantId" = a."tenantId" AND tm."id" = a."ownerId";--> statement-breakpoint
UPDATE "Lead" l SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE l."createdBy" IS NOT NULL AND l."createdByMemberId" IS NULL AND tm."tenantId" = l."tenantId" AND tm."userId" = l."createdBy";--> statement-breakpoint
UPDATE "Lead" l SET "updatedByMemberId" = tm."id" FROM "TenantMember" tm WHERE l."updatedBy" IS NOT NULL AND l."updatedByMemberId" IS NULL AND tm."tenantId" = l."tenantId" AND tm."userId" = l."updatedBy";--> statement-breakpoint
UPDATE "File" f SET "ownerMemberId" = tm."id" FROM "TenantMember" tm WHERE f."ownerMemberId" IS NULL AND tm."tenantId" = f."tenantId" AND tm."userId" = f."ownerId";--> statement-breakpoint
UPDATE "FileFolder" ff SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE ff."createdByMemberId" IS NULL AND tm."tenantId" = ff."tenantId" AND tm."userId" = ff."createdBy";--> statement-breakpoint
UPDATE "FileShare" fs SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE fs."createdByMemberId" IS NULL AND tm."tenantId" = fs."tenantId" AND tm."userId" = fs."createdBy";--> statement-breakpoint
UPDATE "FileVersion" fv SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE fv."createdByMemberId" IS NULL AND tm."tenantId" = fv."tenantId" AND tm."userId" = fv."createdBy";--> statement-breakpoint
UPDATE "EmailTemplate" et SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE et."createdById" IS NOT NULL AND et."createdByMemberId" IS NULL AND tm."tenantId" = et."tenantId" AND tm."userId" = et."createdById";--> statement-breakpoint
UPDATE "EmailTemplateVersion" etv SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE etv."createdById" IS NOT NULL AND etv."createdByMemberId" IS NULL AND tm."tenantId" = etv."tenantId" AND tm."userId" = etv."createdById";--> statement-breakpoint
UPDATE "UserGroup" ug SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE ug."scope" = 'TENANT' AND ug."createdBy" IS NOT NULL AND ug."createdByMemberId" IS NULL AND tm."tenantId" = ug."tenantId" AND tm."userId" = ug."createdBy";--> statement-breakpoint
UPDATE "UserGroup" ug SET "updatedByMemberId" = tm."id" FROM "TenantMember" tm WHERE ug."scope" = 'TENANT' AND ug."updatedBy" IS NOT NULL AND ug."updatedByMemberId" IS NULL AND tm."tenantId" = ug."tenantId" AND tm."userId" = ug."updatedBy";--> statement-breakpoint
UPDATE "Policy" p SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE p."tenantId" IS NOT NULL AND p."createdBy" IS NOT NULL AND p."createdByMemberId" IS NULL AND tm."tenantId" = p."tenantId" AND tm."userId" = p."createdBy";--> statement-breakpoint
UPDATE "Policy" p SET "updatedByMemberId" = tm."id" FROM "TenantMember" tm WHERE p."tenantId" IS NOT NULL AND p."updatedBy" IS NOT NULL AND p."updatedByMemberId" IS NULL AND tm."tenantId" = p."tenantId" AND tm."userId" = p."updatedBy";--> statement-breakpoint
UPDATE "ReportDefinition" rd SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE rd."createdBy" IS NOT NULL AND rd."createdByMemberId" IS NULL AND tm."tenantId" = rd."tenantId" AND tm."userId" = rd."createdBy";--> statement-breakpoint
UPDATE "TenantAuditPolicy" tap SET "updatedByMemberId" = tm."id" FROM "TenantMember" tm WHERE tap."updatedBy" IS NOT NULL AND tap."updatedByMemberId" IS NULL AND tm."tenantId" = tap."tenantId" AND tm."userId" = tap."updatedBy";--> statement-breakpoint
UPDATE "WhatsAppCampaign" wc SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE wc."createdBy" IS NOT NULL AND wc."createdByMemberId" IS NULL AND tm."tenantId" = wc."tenantId" AND tm."userId" = wc."createdBy";--> statement-breakpoint
UPDATE "WhatsAppTemplate" wt SET "createdByMemberId" = tm."id" FROM "TenantMember" tm WHERE wt."createdBy" IS NOT NULL AND wt."createdByMemberId" IS NULL AND tm."tenantId" = wt."tenantId" AND tm."userId" = wt."createdBy";--> statement-breakpoint
UPDATE "WhatsAppTemplate" wt SET "updatedByMemberId" = tm."id" FROM "TenantMember" tm WHERE wt."updatedBy" IS NOT NULL AND wt."updatedByMemberId" IS NULL AND tm."tenantId" = wt."tenantId" AND tm."userId" = wt."updatedBy";