CREATE TABLE "BlogMedia" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"filename" text NOT NULL,
	"contentType" text NOT NULL,
	"size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"alt" text DEFAULT '' NOT NULL,
	"confirmedAt" timestamp (3) with time zone,
	"createdByStaffId" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "BlogMedia_key_unique" UNIQUE("key")
);
--> statement-breakpoint
ALTER TABLE "BlogMedia" ADD CONSTRAINT "BlogMedia_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;