ALTER TABLE "FileFolder" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "FileFolder" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "File" ADD COLUMN "departmentId" uuid;--> statement-breakpoint
ALTER TABLE "File" ADD COLUMN "shiftId" uuid;--> statement-breakpoint
ALTER TABLE "FileFolder" ADD CONSTRAINT "FileFolder_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "FileFolder" ADD CONSTRAINT "FileFolder_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "File" ADD CONSTRAINT "File_tenant_department_fk" FOREIGN KEY ("tenantId","departmentId") REFERENCES "public"."Department"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "File" ADD CONSTRAINT "File_tenant_shift_fk" FOREIGN KEY ("tenantId","shiftId") REFERENCES "public"."Shift"("tenantId","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "FileFolder_tenantId_departmentId_idx" ON "FileFolder" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "FileFolder_tenantId_shiftId_idx" ON "FileFolder" USING btree ("tenantId","shiftId");--> statement-breakpoint
CREATE INDEX "File_tenantId_departmentId_idx" ON "File" USING btree ("tenantId","departmentId");--> statement-breakpoint
CREATE INDEX "File_tenantId_shiftId_idx" ON "File" USING btree ("tenantId","shiftId");