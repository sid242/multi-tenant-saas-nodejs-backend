CREATE UNIQUE INDEX "WhatsAppBusinessAccount_tenant_id_unique" ON "WhatsAppBusinessAccount" USING btree ("tenantId","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "WhatsAppTemplate_tenant_id_unique" ON "WhatsAppTemplate" USING btree ("tenantId","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "WhatsAppContact_tenant_id_unique" ON "WhatsAppContact" USING btree ("tenantId","id");
--> statement-breakpoint
CREATE UNIQUE INDEX "WhatsAppCampaign_tenant_id_unique" ON "WhatsAppCampaign" USING btree ("tenantId","id");
--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD COLUMN "departmentId" uuid;
--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD COLUMN "shiftId" uuid;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD COLUMN "departmentId" uuid;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD COLUMN "shiftId" uuid;
--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_tenant_account_fk" FOREIGN KEY ("tenantId","businessAccountId") REFERENCES "public"."WhatsAppBusinessAccount"("tenantId","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppTemplate" ADD CONSTRAINT "WhatsAppTemplate_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD CONSTRAINT "WhatsAppCampaign_tenant_template_fk" FOREIGN KEY ("tenantId","templateId") REFERENCES "public"."WhatsAppTemplate"("tenantId","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD CONSTRAINT "WhatsAppCampaign_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaign" ADD CONSTRAINT "WhatsAppCampaign_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaignRecipient" ADD CONSTRAINT "WhatsAppCampaignRecipient_tenant_campaign_fk" FOREIGN KEY ("tenantId","campaignId") REFERENCES "public"."WhatsAppCampaign"("tenantId","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "WhatsAppCampaignRecipient" ADD CONSTRAINT "WhatsAppCampaignRecipient_tenant_contact_fk" FOREIGN KEY ("tenantId","contactId") REFERENCES "public"."WhatsAppContact"("tenantId","id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "WhatsAppTemplate_tenant_department_idx" ON "WhatsAppTemplate" USING btree ("tenantId","departmentId");
--> statement-breakpoint
CREATE INDEX "WhatsAppTemplate_tenant_shift_idx" ON "WhatsAppTemplate" USING btree ("tenantId","shiftId");
--> statement-breakpoint
CREATE INDEX "WhatsAppCampaign_tenant_department_idx" ON "WhatsAppCampaign" USING btree ("tenantId","departmentId");
--> statement-breakpoint
CREATE INDEX "WhatsAppCampaign_tenant_shift_idx" ON "WhatsAppCampaign" USING btree ("tenantId","shiftId");
