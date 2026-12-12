ALTER TABLE "Subscription" ADD COLUMN "isComplimentary" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "Subscription" ADD COLUMN "grantReason" text;--> statement-breakpoint
ALTER TABLE "Subscription" ADD COLUMN "grantedByStaffId" uuid;--> statement-breakpoint
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_grantedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("grantedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
INSERT INTO "PlatformPermission" ("key","name","description","resource","action") VALUES
('billing:grant_plan','Grant subscription plans','Grant trial, complimentary and permanent plans','billing','grant_plan')
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "PlatformRolePermission" ("roleId","permissionId") SELECT r.id,p.id FROM "PlatformRole" r CROSS JOIN "PlatformPermission" p WHERE r.key='SUPER_ADMIN' AND p.key='billing:grant_plan' ON CONFLICT DO NOTHING;
