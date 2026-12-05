INSERT INTO "PlatformPermission" ("key","name","description","resource","action") VALUES
('blog:read','View blog','View blog','blog','read'),
('blog:create','Create blog drafts','Create blog drafts','blog','create'),
('blog:update','Edit blog posts','Edit blog posts','blog','update'),
('blog:publish','Publish blog posts','Publish blog posts','blog','publish'),
('blog:delete','Delete blog posts','Delete blog posts','blog','delete'),
('blog:review','Review blog posts','Review blog posts','blog','review'),
('blog:schedule','Schedule blog posts','Schedule blog posts','blog','schedule'),
('blog:manage_taxonomy','Manage blog taxonomy','Manage blog taxonomy','blog','manage_taxonomy'),
('blog:manage_authors','Manage blog authors','Manage blog authors','blog','manage_authors'),
('blog:manage_media','Manage blog media','Manage blog media','blog','manage_media')
ON CONFLICT ("key") DO UPDATE SET "name"=EXCLUDED."name","description"=EXCLUDED."description","resource"=EXCLUDED."resource","action"=EXCLUDED."action";
--> statement-breakpoint
INSERT INTO "PlatformRolePermission" ("roleId","permissionId") SELECT r.id,p.id FROM "PlatformRole" r CROSS JOIN "PlatformPermission" p WHERE r.key='SUPER_ADMIN' AND p.resource='blog' ON CONFLICT DO NOTHING;
