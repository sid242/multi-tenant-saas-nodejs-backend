
CREATE UNIQUE INDEX "EmailTemplate_tenant_id_unique" ON "EmailTemplate" USING btree ("tenantId","id");--> statement-breakpointALTER TABLE "EmailTemplate" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "EmailTemplateVersion" ADD CONSTRAINT "EmailTemplateVersion_tenant_template_fk" FOREIGN KEY ("tenantId","templateId") REFERENCES "public"."EmailTemplate"("tenantId","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD CONSTRAINT "EmailTemplate_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD CONSTRAINT "EmailTemplate_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "EmailTemplate" ADD CONSTRAINT "EmailTemplate_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "EmailTemplate_tenant_department_idx" ON "EmailTemplate" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "EmailTemplate_tenant_shift_idx" ON "EmailTemplate" USING btree ("tenantId","shiftId");