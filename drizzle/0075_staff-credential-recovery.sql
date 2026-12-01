CREATE TABLE "StaffPasswordReset" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staffId" uuid NOT NULL,
	"requestedByStaffId" uuid,
	"tokenHash" text NOT NULL,
	"reason" text NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp (3) with time zone NOT NULL,
	"consumedAt" timestamp (3) with time zone,
	CONSTRAINT "StaffPasswordReset_tokenHash_unique" UNIQUE("tokenHash")
);
--> statement-breakpoint
ALTER TABLE "PlatformStaff" ADD COLUMN "passwordResetRequiredAt" timestamp (3) with time zone;--> statement-breakpoint
ALTER TABLE "StaffPasswordReset" ADD CONSTRAINT "StaffPasswordReset_staffId_PlatformStaff_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "StaffPasswordReset" ADD CONSTRAINT "StaffPasswordReset_requestedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("requestedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "StaffPasswordReset_staffId_expiresAt_idx" ON "StaffPasswordReset" USING btree ("staffId","expiresAt");