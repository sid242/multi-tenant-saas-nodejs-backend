ALTER TABLE "ReportDefinition" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "ReportDefinition" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "ReportRun" ADD COLUMN "requestedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "ReportRun" ADD COLUMN "authorizationVersion" text;--> statement-breakpoint
ALTER TABLE "ReportDefinition" ADD CONSTRAINT "ReportDefinition_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ReportDefinition" ADD CONSTRAINT "ReportDefinition_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ReportRun" ADD CONSTRAINT "ReportRun_tenant_requester_fk" FOREIGN KEY ("tenantId","requestedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("requestedByMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ReportDefinition_tenant_department_idx" ON "ReportDefinition" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "ReportDefinition_tenant_shift_idx" ON "ReportDefinition" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "ReportRun_tenant_requester_idx" ON "ReportRun" USING btree ("tenantId","requestedByMemberId");