ALTER TABLE "Session" ADD COLUMN "replacedBySessionId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroupMember" ADD COLUMN "addedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD COLUMN "invitedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "ActivityFeed" ADD COLUMN "actorMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD COLUMN "connectedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Session" ADD CONSTRAINT "Session_replacedBySessionId_Session_id_fk" FOREIGN KEY ("replacedBySessionId") REFERENCES "public"."Session"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "UserGroupMember" ADD CONSTRAINT "UserGroupMember_tenant_actor_fk" FOREIGN KEY ("tenantId","addedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("addedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "TenantInvitation" ADD CONSTRAINT "TenantInvitation_tenant_actor_fk" FOREIGN KEY ("tenantId","invitedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("invitedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_scim_tokens" ADD CONSTRAINT "tenant_scim_tokens_tenant_actor_fk" FOREIGN KEY ("tenant_id","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ActivityFeed" ADD CONSTRAINT "ActivityFeed_tenant_actor_fk" FOREIGN KEY ("tenantId","actorMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("actorMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD CONSTRAINT "WhatsAppBusinessAccount_tenant_actor_fk" FOREIGN KEY ("tenantId","connectedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("connectedByMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "UserGroupMember_tenant_addedByMemberId_idx" ON "UserGroupMember" USING btree ("tenantId","addedByMemberId");--> statement-breakpoint
CREATE INDEX "TenantInvitation_tenant_actor_idx" ON "TenantInvitation" USING btree ("tenantId","invitedByMemberId");--> statement-breakpoint
CREATE INDEX "tenant_scim_tokens_tenant_actor_idx" ON "tenant_scim_tokens" USING btree ("tenant_id","createdByMemberId");--> statement-breakpoint
CREATE INDEX "ActivityFeed_tenant_actor_idx" ON "ActivityFeed" USING btree ("tenantId","actorMemberId");--> statement-breakpoint
CREATE INDEX "WhatsAppBusinessAccount_tenant_actor_idx" ON "WhatsAppBusinessAccount" USING btree ("tenantId","connectedByMemberId");
--> statement-breakpoint
UPDATE "UserGroupMember" r SET "addedByMemberId" = m."id" FROM "TenantMember" m WHERE r."tenantId" = m."tenantId" AND r."addedBy" = m."userId" AND r."addedByMemberId" IS NULL;

--> statement-breakpoint
UPDATE "TenantInvitation" r SET "invitedByMemberId" = m."id" FROM "TenantMember" m WHERE r."tenantId" = m."tenantId" AND r."invitedByUserId" = m."userId" AND r."invitedByMemberId" IS NULL;

--> statement-breakpoint
UPDATE "tenant_scim_tokens" r SET "createdByMemberId" = m."id" FROM "TenantMember" m WHERE r."tenant_id" = m."tenantId" AND r."created_by_user_id" = m."userId" AND r."createdByMemberId" IS NULL;

--> statement-breakpoint
UPDATE "ActivityFeed" r SET "actorMemberId" = m."id" FROM "TenantMember" m WHERE r."tenantId" = m."tenantId" AND r."actorId" = m."userId" AND r."actorMemberId" IS NULL;

--> statement-breakpoint
UPDATE "WhatsAppBusinessAccount" r SET "connectedByMemberId" = m."id" FROM "TenantMember" m WHERE r."tenantId" = m."tenantId" AND r."connectedBy" = m."userId" AND r."connectedByMemberId" IS NULL;

--> statement-breakpoint
UPDATE "Session" s SET "replacedBySessionId" = r."id" FROM "Session" r WHERE s."replacedBy" = r."id" AND s."userId" = r."userId";
