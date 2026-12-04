ALTER TABLE "Lead" ADD COLUMN "departmentScopeId" uuid;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "stateGeoId" bigint;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "districtGeoId" bigint;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "localityGeoId" bigint;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "currency" text;--> statement-breakpoint
ALTER TABLE "Lead" ADD COLUMN "version" integer DEFAULT 1;--> statement-breakpoint
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenant_department_fk" FOREIGN KEY ("tenantId","departmentScopeId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Lead" ADD CONSTRAINT "Lead_tenant_assignee_fk" FOREIGN KEY ("tenantId","assignedMemberId") REFERENCES "public"."TenantMember"("tenantId","id") ON DELETE SET NULL ("assignedMemberId") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "Lead_tenantId_departmentScopeId_idx" ON "Lead" USING btree ("tenantId","departmentScopeId");--> statement-breakpoint
CREATE INDEX "Lead_tenantId_shiftId_idx" ON "Lead" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "Lead_tenantId_stateGeoId_idx" ON "Lead" USING btree ("tenantId","stateGeoId");--> statement-breakpoint
CREATE INDEX "Lead_tenantId_districtGeoId_idx" ON "Lead" USING btree ("tenantId","districtGeoId");--> statement-breakpoint
CREATE INDEX "Lead_tenantId_localityGeoId_idx" ON "Lead" USING btree ("tenantId","localityGeoId");
