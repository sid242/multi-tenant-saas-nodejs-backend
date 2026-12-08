CREATE TABLE "StaffNotification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipientStaffId" uuid NOT NULL,
	"type" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"link" text,
	"readAt" timestamp (3) with time zone,
	"archivedAt" timestamp (3) with time zone,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "StaffNotification" ADD CONSTRAINT "StaffNotification_recipientStaffId_PlatformStaff_id_fk" FOREIGN KEY ("recipientStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "StaffNotification_recipient_created_idx" ON "StaffNotification" USING btree ("recipientStaffId","createdAt","id");--> statement-breakpoint
CREATE INDEX "StaffNotification_recipient_read_idx" ON "StaffNotification" USING btree ("recipientStaffId","readAt","archivedAt");
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "StaffNotification" TO app_runtime, app_platform_role;
