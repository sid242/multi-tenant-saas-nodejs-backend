ALTER TABLE "WhatsAppContact" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ADD COLUMN "updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ADD CONSTRAINT "WhatsAppContact_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ADD CONSTRAINT "WhatsAppContact_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppContact" ADD CONSTRAINT "WhatsAppContact_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ADD CONSTRAINT "WhatsAppConsent_tenant_contact_fk" FOREIGN KEY ("tenantId","contactId") REFERENCES "public"."WhatsAppContact"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ADD CONSTRAINT "WhatsAppConsent_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppContactConsent" ADD CONSTRAINT "WhatsAppConsent_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE set null ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "WhatsAppContact_tenant_creator_idx" ON "WhatsAppContact" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "WhatsAppContact_tenant_department_idx" ON "WhatsAppContact" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "WhatsAppContact_tenant_shift_idx" ON "WhatsAppContact" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "WhatsAppConsent_tenant_creator_idx" ON "WhatsAppContactConsent" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "WhatsAppConsent_tenant_updater_idx" ON "WhatsAppContactConsent" USING btree ("tenantId","updatedByMemberId");
