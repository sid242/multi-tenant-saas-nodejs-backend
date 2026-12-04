ALTER TABLE "Address" ADD COLUMN "createdByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Address" ADD COLUMN "updatedByMemberId" uuid;--> statement-breakpoint
ALTER TABLE "Address" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "Address" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "Address" ADD CONSTRAINT "Address_tenant_creator_fk" FOREIGN KEY ("tenantId","createdByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("createdByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Address" ADD CONSTRAINT "Address_tenant_updater_fk" FOREIGN KEY ("tenantId","updatedByMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("updatedByMemberId") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Address" ADD CONSTRAINT "Address_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Address" ADD CONSTRAINT "Address_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "Address_tenantId_departmentId_idx" ON "Address" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "Address_tenantId_shiftId_idx" ON "Address" USING btree ("tenantId","shiftId");
