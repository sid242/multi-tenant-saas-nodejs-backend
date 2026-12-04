ALTER TABLE "WhatsAppBusinessAccount" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD CONSTRAINT "WhatsAppBusinessAccount_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD CONSTRAINT "WhatsAppBusinessAccount_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD CONSTRAINT "WhatsAppBusinessAccount_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppBusinessAccount" ADD CONSTRAINT "WhatsAppBusinessAccount_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "WhatsAppPhoneNumber" ADD CONSTRAINT "WhatsAppPhoneNumber_tenant_account_fk" FOREIGN KEY ("tenantId","businessAccountId") REFERENCES "public"."WhatsAppBusinessAccount"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "WhatsAppBusinessAccount_tenant_creator_idx" ON "WhatsAppBusinessAccount" USING btree ("tenantId","createdByMemberId");--> statement-breakpoint
CREATE INDEX "WhatsAppBusinessAccount_tenant_department_idx" ON "WhatsAppBusinessAccount" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "WhatsAppBusinessAccount_tenant_shift_idx" ON "WhatsAppBusinessAccount" USING btree ("tenantId","shiftId");
