ALTER TABLE "BlogPost"
  ADD COLUMN IF NOT EXISTS "readingMinutes" integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS "BlogPostMedia" (
  "postId" uuid NOT NULL REFERENCES "BlogPost"("id") ON DELETE CASCADE,
  "mediaId" uuid NOT NULL REFERENCES "BlogMedia"("id") ON DELETE CASCADE,
  PRIMARY KEY ("postId", "mediaId")
);

CREATE INDEX IF NOT EXISTS "BlogPostMedia_media_idx" ON "BlogPostMedia" ("mediaId");

-- Backfill media references from existing coverUrl and HTML body
INSERT INTO "BlogPostMedia" ("postId", "mediaId")
SELECT p."id", m."id"
FROM "BlogPost" p
CROSS JOIN LATERAL (
  SELECT DISTINCT (regexp_matches(
    COALESCE(p."coverUrl", '') || ' ' || COALESCE(p."body"->>'html', ''),
    '/api/blog/media/([0-9a-f-]{36})',
    'g'
  ))[1]::uuid AS "mediaId"
) refs
JOIN "BlogMedia" m ON m."id" = refs."mediaId"
ON CONFLICT DO NOTHING;
