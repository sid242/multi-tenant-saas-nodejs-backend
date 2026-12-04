ALTER TABLE "UserGroup" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "UserGroup" ADD CONSTRAINT "UserGroup_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "UserGroup_tenantId_departmentId_idx" ON "UserGroup" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "UserGroup_tenantId_shiftId_idx" ON "UserGroup" USING btree ("tenantId","shiftId");