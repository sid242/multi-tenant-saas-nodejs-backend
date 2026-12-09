CREATE TABLE "SignupIntent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"userId" uuid NOT NULL,
	"planKey" text NOT NULL,
	"interval" text DEFAULT 'monthly' NOT NULL,
	"expiresAt" timestamp (3) with time zone NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BlogAuthorSlug" (
	"slug" text PRIMARY KEY NOT NULL,
	"authorId" uuid NOT NULL,
	"isCurrent" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BlogPostMedia" (
	"postId" uuid NOT NULL,
	"mediaId" uuid NOT NULL,
	CONSTRAINT "BlogPostMedia_postId_mediaId_pk" PRIMARY KEY("postId","mediaId")
);
--> statement-breakpoint
CREATE TABLE "FaqGroup" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"displayOrder" integer DEFAULT 0 NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	CONSTRAINT "FaqGroup_key_unique" UNIQUE("key")
);
--> statement-breakpoint
CREATE TABLE "FaqPlacement" (
	"faqId" uuid NOT NULL,
	"surface" text NOT NULL,
	CONSTRAINT "FaqPlacement_faqId_surface_pk" PRIMARY KEY("faqId","surface")
);
--> statement-breakpoint
CREATE TABLE "FaqTranslation" (
	"faqId" uuid NOT NULL,
	"locale" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	CONSTRAINT "FaqTranslation_faqId_locale_pk" PRIMARY KEY("faqId","locale")
);
--> statement-breakpoint
CREATE TABLE "Faq" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"groupId" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"displayOrder" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"publishedAt" timestamp (3) with time zone,
	"createdByStaffId" uuid,
	"updatedByStaffId" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "BlogAuthor" ADD COLUMN "avatarMediaId" uuid;--> statement-breakpoint
ALTER TABLE "BlogAuthor" ADD COLUMN "jobTitle" text;--> statement-breakpoint
ALTER TABLE "BlogAuthor" ADD COLUMN "links" jsonb;--> statement-breakpoint
ALTER TABLE "BlogPost" ADD COLUMN "readingMinutes" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "SignupIntent" ADD CONSTRAINT "SignupIntent_userId_User_id_fk" FOREIGN KEY ("userId") REFERENCES "public"."User"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogAuthorSlug" ADD CONSTRAINT "BlogAuthorSlug_authorId_BlogAuthor_id_fk" FOREIGN KEY ("authorId") REFERENCES "public"."BlogAuthor"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostMedia" ADD CONSTRAINT "BlogPostMedia_postId_BlogPost_id_fk" FOREIGN KEY ("postId") REFERENCES "public"."BlogPost"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostMedia" ADD CONSTRAINT "BlogPostMedia_mediaId_BlogMedia_id_fk" FOREIGN KEY ("mediaId") REFERENCES "public"."BlogMedia"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "FaqPlacement" ADD CONSTRAINT "FaqPlacement_faqId_Faq_id_fk" FOREIGN KEY ("faqId") REFERENCES "public"."Faq"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "FaqTranslation" ADD CONSTRAINT "FaqTranslation_faqId_Faq_id_fk" FOREIGN KEY ("faqId") REFERENCES "public"."Faq"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Faq" ADD CONSTRAINT "Faq_groupId_FaqGroup_id_fk" FOREIGN KEY ("groupId") REFERENCES "public"."FaqGroup"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Faq" ADD CONSTRAINT "Faq_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "Faq" ADD CONSTRAINT "Faq_updatedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("updatedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "SignupIntent_userId_unique" ON "SignupIntent" USING btree ("userId");--> statement-breakpoint
CREATE INDEX "SignupIntent_expiresAt_idx" ON "SignupIntent" USING btree ("expiresAt");--> statement-breakpoint
CREATE UNIQUE INDEX "BlogAuthorSlug_current_idx" ON "BlogAuthorSlug" USING btree ("authorId") WHERE "BlogAuthorSlug"."isCurrent";--> statement-breakpoint
CREATE INDEX "BlogPostMedia_media_idx" ON "BlogPostMedia" USING btree ("mediaId");--> statement-breakpoint
ALTER TABLE "BlogAuthor" ADD CONSTRAINT "BlogAuthor_avatarMediaId_BlogMedia_id_fk" FOREIGN KEY ("avatarMediaId") REFERENCES "public"."BlogMedia"("id") ON DELETE set null ON UPDATE no action;