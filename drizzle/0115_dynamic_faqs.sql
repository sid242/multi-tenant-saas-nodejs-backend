CREATE TABLE IF NOT EXISTS "FaqGroup" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "key" text NOT NULL UNIQUE,
  "displayOrder" integer NOT NULL DEFAULT 0,
  "isActive" boolean NOT NULL DEFAULT true
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "Faq" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "groupId" uuid REFERENCES "FaqGroup"("id") ON DELETE RESTRICT,
  "status" text NOT NULL DEFAULT 'draft' CHECK ("status" in ('draft', 'published', 'archived')),
  "displayOrder" integer NOT NULL DEFAULT 0,
  "version" integer NOT NULL DEFAULT 1,
  "publishedAt" timestamptz,
  "createdByStaffId" uuid REFERENCES "PlatformStaff"("id") ON DELETE SET NULL,
  "updatedByStaffId" uuid REFERENCES "PlatformStaff"("id") ON DELETE SET NULL,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "FaqPlacement" (
  "faqId" uuid NOT NULL REFERENCES "Faq"("id") ON DELETE CASCADE,
  "surface" text NOT NULL CHECK ("surface" in ('home', 'pricing', 'signup', 'help')),
  PRIMARY KEY ("faqId", "surface")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "FaqTranslation" (
  "faqId" uuid NOT NULL REFERENCES "Faq"("id") ON DELETE CASCADE,
  "locale" text NOT NULL CHECK ("locale" in ('en', 'hi')),
  "question" text NOT NULL,
  "answer" text NOT NULL,
  PRIMARY KEY ("faqId", "locale")
);
--> statement-breakpoint

INSERT INTO "PlatformPermission" ("key","name","description","resource","action") VALUES
('faq:read','View FAQs','View platform FAQ entries','faq','read'),
('faq:create','Create FAQs','Create new FAQ drafts','faq','create'),
('faq:update','Edit FAQs','Edit and reorder FAQ entries','faq','update'),
('faq:publish','Publish FAQs','Publish, unpublish or archive FAQ entries','faq','publish')
ON CONFLICT ("key") DO UPDATE SET "name"=EXCLUDED."name","description"=EXCLUDED."description","resource"=EXCLUDED."resource","action"=EXCLUDED."action";
--> statement-breakpoint
INSERT INTO "PlatformRolePermission" ("roleId","permissionId")
SELECT r.id, p.id FROM "PlatformRole" r CROSS JOIN "PlatformPermission" p
WHERE r.key = 'SUPER_ADMIN' AND p.resource = 'faq'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "FaqGroup" ("key", "displayOrder", "isActive")
VALUES ('general', 0, true)
ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
WITH grp AS (
  SELECT "id" FROM "FaqGroup" WHERE "key" = 'general' LIMIT 1
),
seed(ord, q, a) AS (
  VALUES
    (0, 'What does the platform do?', 'It provides tools to manage workspaces, members, access and enabled operational modules.'),
    (1, 'Who is it for?', 'It supports platform operators, workspace administrators and their teams, with access determined by permissions.'),
    (2, 'How is access managed?', 'Administrators assign roles and permissions to control access to available features.'),
    (3, 'Can a workspace use its own branding?', 'Branding and domain settings can be configured where those capabilities are enabled.'),
    (4, 'How do I join a workspace?', 'Create an account or sign in, then follow your organization’s invitation or workspace selection process.'),
    (5, 'Does creating an account create a workspace?', 'Account registration and workspace provisioning are separate. Platform operators manage workspace setup.')
),
inserted AS (
  INSERT INTO "Faq" ("groupId", "status", "displayOrder", "publishedAt")
  SELECT grp.id, 'published', seed.ord, now()
  FROM seed CROSS JOIN grp
  WHERE NOT EXISTS (SELECT 1 FROM "Faq")
  RETURNING "id", "displayOrder"
)
INSERT INTO "FaqPlacement" ("faqId", "surface")
SELECT inserted.id, 'home' FROM inserted;
--> statement-breakpoint
WITH seed(ord, q, a) AS (
  VALUES
    (0, 'What does the platform do?', 'It provides tools to manage workspaces, members, access and enabled operational modules.'),
    (1, 'Who is it for?', 'It supports platform operators, workspace administrators and their teams, with access determined by permissions.'),
    (2, 'How is access managed?', 'Administrators assign roles and permissions to control access to available features.'),
    (3, 'Can a workspace use its own branding?', 'Branding and domain settings can be configured where those capabilities are enabled.'),
    (4, 'How do I join a workspace?', 'Create an account or sign in, then follow your organization’s invitation or workspace selection process.'),
    (5, 'Does creating an account create a workspace?', 'Account registration and workspace provisioning are separate. Platform operators manage workspace setup.')
)
INSERT INTO "FaqTranslation" ("faqId", "locale", "question", "answer")
SELECT f.id, 'en', seed.q, seed.a
FROM "Faq" f
JOIN seed ON seed.ord = f."displayOrder"
ON CONFLICT ("faqId", "locale") DO NOTHING;
