CREATE TABLE "StaffSession" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staffId" uuid NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"expiresAt" timestamp (3) with time zone NOT NULL,
	"revokedAt" timestamp (3) with time zone
);
--> statement-breakpoint
ALTER TABLE "Session" ADD COLUMN "tokenId" uuid;--> statement-breakpoint
ALTER TABLE "StaffSession" ADD CONSTRAINT "StaffSession_staffId_PlatformStaff_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "StaffSession_staffId_expiresAt_idx" ON "StaffSession" USING btree ("staffId","expiresAt");--> statement-breakpoint
ALTER TABLE "Session" ADD CONSTRAINT "Session_tokenId_unique" UNIQUE("tokenId");