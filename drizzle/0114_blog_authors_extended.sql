ALTER TABLE "BlogAuthor"
  ADD COLUMN IF NOT EXISTS "avatarMediaId" uuid REFERENCES "BlogMedia"("id") ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS "jobTitle" text,
  ADD COLUMN IF NOT EXISTS "links" jsonb;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "BlogAuthorSlug" (
  "slug" text PRIMARY KEY,
  "authorId" uuid NOT NULL REFERENCES "BlogAuthor"("id") ON DELETE RESTRICT,
  "isCurrent" boolean NOT NULL DEFAULT true,
  "createdAt" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "BlogAuthorSlug_current_idx"
  ON "BlogAuthorSlug" ("authorId")
  WHERE "isCurrent";
--> statement-breakpoint
INSERT INTO "BlogAuthorSlug" ("slug", "authorId", "isCurrent")
SELECT "slug", "id", true
FROM "BlogAuthor"
ON CONFLICT ("slug") DO NOTHING;
