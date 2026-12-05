CREATE TABLE "BlogAuthor" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"staffId" uuid,
	"displayName" text NOT NULL,
	"slug" text NOT NULL,
	"bio" text,
	"avatarUrl" text,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "BlogAuthor_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "BlogCategory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"displayOrder" integer DEFAULT 0 NOT NULL,
	"isActive" boolean DEFAULT true NOT NULL,
	"seoTitle" text,
	"metaDescription" text,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BlogCategorySlug" (
	"slug" text PRIMARY KEY NOT NULL,
	"categoryId" uuid NOT NULL,
	"isCurrent" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BlogPostCategory" (
	"postId" uuid NOT NULL,
	"categoryId" uuid NOT NULL,
	CONSTRAINT "BlogPostCategory_postId_categoryId_pk" PRIMARY KEY("postId","categoryId")
);
--> statement-breakpoint
CREATE TABLE "BlogPostSlug" (
	"slug" text PRIMARY KEY NOT NULL,
	"postId" uuid NOT NULL,
	"isCurrent" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"createdByStaffId" uuid
);
--> statement-breakpoint
CREATE TABLE "BlogPostTag" (
	"postId" uuid NOT NULL,
	"tagId" uuid NOT NULL,
	CONSTRAINT "BlogPostTag_postId_tagId_pk" PRIMARY KEY("postId","tagId")
);
--> statement-breakpoint
CREATE TABLE "BlogPost" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"excerpt" text,
	"body" jsonb NOT NULL,
	"coverUrl" text,
	"coverAlt" text,
	"authorId" uuid,
	"primaryCategoryId" uuid,
	"status" text DEFAULT 'draft' NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"publishedAt" timestamp (3) with time zone,
	"scheduledAt" timestamp (3) with time zone,
	"archivedAt" timestamp (3) with time zone,
	"deletedAt" timestamp (3) with time zone,
	"seoTitle" text,
	"metaDescription" text,
	"ogTitle" text,
	"ogDescription" text,
	"robotsIndex" boolean DEFAULT true NOT NULL,
	"robotsFollow" boolean DEFAULT true NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"createdByStaffId" uuid,
	"updatedByStaffId" uuid,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "BlogPost_status_check" CHECK ("BlogPost"."status" in ('draft', 'in_review', 'scheduled', 'published', 'archived')),
	CONSTRAINT "BlogPost_published_at_check" CHECK ("BlogPost"."status" <> 'published' or "BlogPost"."publishedAt" is not null),
	CONSTRAINT "BlogPost_scheduled_at_check" CHECK ("BlogPost"."status" <> 'scheduled' or "BlogPost"."scheduledAt" is not null)
);
--> statement-breakpoint
CREATE TABLE "BlogTagSlug" (
	"slug" text PRIMARY KEY NOT NULL,
	"tagId" uuid NOT NULL,
	"isCurrent" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "BlogTag" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"normalizedName" text NOT NULL,
	"description" text,
	"isActive" boolean DEFAULT true NOT NULL,
	"createdAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	"updatedAt" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "BlogTag_normalizedName_unique" UNIQUE("normalizedName")
);
--> statement-breakpoint
ALTER TABLE "BlogAuthor" ADD CONSTRAINT "BlogAuthor_staffId_PlatformStaff_id_fk" FOREIGN KEY ("staffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogCategorySlug" ADD CONSTRAINT "BlogCategorySlug_categoryId_BlogCategory_id_fk" FOREIGN KEY ("categoryId") REFERENCES "public"."BlogCategory"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostCategory" ADD CONSTRAINT "BlogPostCategory_postId_BlogPost_id_fk" FOREIGN KEY ("postId") REFERENCES "public"."BlogPost"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostCategory" ADD CONSTRAINT "BlogPostCategory_categoryId_BlogCategory_id_fk" FOREIGN KEY ("categoryId") REFERENCES "public"."BlogCategory"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostSlug" ADD CONSTRAINT "BlogPostSlug_postId_BlogPost_id_fk" FOREIGN KEY ("postId") REFERENCES "public"."BlogPost"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostSlug" ADD CONSTRAINT "BlogPostSlug_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostTag" ADD CONSTRAINT "BlogPostTag_postId_BlogPost_id_fk" FOREIGN KEY ("postId") REFERENCES "public"."BlogPost"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPostTag" ADD CONSTRAINT "BlogPostTag_tagId_BlogTag_id_fk" FOREIGN KEY ("tagId") REFERENCES "public"."BlogTag"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPost" ADD CONSTRAINT "BlogPost_authorId_BlogAuthor_id_fk" FOREIGN KEY ("authorId") REFERENCES "public"."BlogAuthor"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPost" ADD CONSTRAINT "BlogPost_primaryCategoryId_BlogCategory_id_fk" FOREIGN KEY ("primaryCategoryId") REFERENCES "public"."BlogCategory"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPost" ADD CONSTRAINT "BlogPost_createdByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("createdByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogPost" ADD CONSTRAINT "BlogPost_updatedByStaffId_PlatformStaff_id_fk" FOREIGN KEY ("updatedByStaffId") REFERENCES "public"."PlatformStaff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "BlogTagSlug" ADD CONSTRAINT "BlogTagSlug_tagId_BlogTag_id_fk" FOREIGN KEY ("tagId") REFERENCES "public"."BlogTag"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "BlogCategorySlug_current_idx" ON "BlogCategorySlug" USING btree ("categoryId") WHERE "BlogCategorySlug"."isCurrent";--> statement-breakpoint
CREATE INDEX "BlogPostCategory_category_idx" ON "BlogPostCategory" USING btree ("categoryId");--> statement-breakpoint
CREATE UNIQUE INDEX "BlogPostSlug_current_idx" ON "BlogPostSlug" USING btree ("postId") WHERE "BlogPostSlug"."isCurrent";--> statement-breakpoint
CREATE INDEX "BlogPostSlug_post_idx" ON "BlogPostSlug" USING btree ("postId");--> statement-breakpoint
CREATE INDEX "BlogPostTag_tag_idx" ON "BlogPostTag" USING btree ("tagId");--> statement-breakpoint
CREATE INDEX "BlogPost_public_idx" ON "BlogPost" USING btree ("status","publishedAt");--> statement-breakpoint
CREATE INDEX "BlogPost_updated_idx" ON "BlogPost" USING btree ("updatedAt");--> statement-breakpoint
CREATE INDEX "BlogPost_author_idx" ON "BlogPost" USING btree ("authorId");--> statement-breakpoint
CREATE INDEX "BlogPost_category_idx" ON "BlogPost" USING btree ("primaryCategoryId");--> statement-breakpoint
CREATE UNIQUE INDEX "BlogTagSlug_current_idx" ON "BlogTagSlug" USING btree ("tagId") WHERE "BlogTagSlug"."isCurrent";