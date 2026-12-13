import { randomUUID } from 'node:crypto';
import { and, eq, ilike, inArray } from 'drizzle-orm';
import jwt from 'jsonwebtoken';

import { closeDb, db } from '@/config/db';
import { env } from '@/config/env';
import {
  blogAuthors,
  blogAuthorSlugs,
  blogCategories,
  blogCategorySlugs,
  blogMedia,
  blogPosts,
  blogPostSlugs,
  blogTags,
  blogTagSlugs,
  platformAuditLogs,
  platformPermissions,
  platformRolePermissions,
  platformRoles,
  platformStaff,
  staffSessions,
} from '@/db/schema';
import { deleteObject } from '@/lib/s3';

const url = new URL(env.DATABASE_URL);
if (env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  throw new Error('Loopback development database required');
if (
  process.env.FOUNDATION_FIXTURE_DATABASE !== decodeURIComponent(url.pathname.slice(1)) ||
  !/(?:test|e2e|remediation)/i.test(url.pathname)
)
  throw new Error('Set FOUNDATION_FIXTURE_DATABASE to the verified disposable test database name');
const action = process.argv[2];
try {
  if (action === 'create') {
    const id = randomUUID(),
      roleId = randomUUID(),
      sessionId = randomUUID();
    await db.transaction(async (tx) => {
      await tx
        .insert(platformRoles)
        .values({ id: roleId, key: `BLOG_BROWSER_${id}`, name: 'Disposable browser editor' });
      const keys = (
        process.argv[3] === 'readonly'
          ? ['read']
          : [
              'read',
              'create',
              'update',
              'publish',
              'schedule',
              'review',
              'delete',
              'manage_taxonomy',
              'manage_authors',
              'manage_media',
            ]
      ).map((action) => `blog:${action}`);
      for (const key of keys) {
        await tx
          .insert(platformPermissions)
          .values({ key, name: key, resource: 'blog', action: key.split(':')[1] ?? '' })
          .onConflictDoNothing();
      }
      const permissions = await tx
        .select()
        .from(platformPermissions)
        .where(inArray(platformPermissions.key, keys));
      await tx
        .insert(platformRolePermissions)
        .values(permissions.map((p) => ({ roleId, permissionId: p.id })));
      await tx.insert(platformStaff).values({
        id,
        roleId,
        email: `blog-browser-${id}@example.invalid`,
        passwordHash: 'not-a-login-password',
        displayName: 'Browser test editor',
        twoFactorEnabledAt: new Date(),
      });
      await tx
        .insert(staffSessions)
        .values({ id: sessionId, staffId: id, expiresAt: new Date(Date.now() + 3600000) });
    });
    const token = jwt.sign({ typ: 'STAFF' }, env.JWT_PLATFORM_SECRET, {
      subject: id,
      jwtid: sessionId,
      audience: 'platform-api',
      expiresIn: 3600,
    });
    process.stdout.write(JSON.stringify({ id, roleId, token }));
  } else if (action === 'list') {
    process.stdout.write(
      JSON.stringify(
        await db
          .select({ id: platformStaff.id, roleId: platformStaff.roleId })
          .from(platformStaff)
          .where(ilike(platformStaff.email, 'blog-browser-%@example.invalid')),
      ),
    );
  } else if (action === 'cleanup') {
    const id = process.argv[3];
    let roleId = process.argv[4];
    if (!id) throw new Error('Missing fixture identity');
    if (!roleId) {
      const [record] = await db.select().from(platformStaff).where(eq(platformStaff.id, id));
      roleId = record?.roleId;
    }
    if (!roleId) throw new Error('Fixture not found');
    const [staff] = await db
      .select()
      .from(platformStaff)
      .where(and(eq(platformStaff.id, id), eq(platformStaff.roleId, roleId)));
    if (!staff?.email.startsWith('blog-browser-') || !staff.email.endsWith('@example.invalid'))
      throw new Error('Not a browser fixture');
    await db.transaction(async (tx) => {
      const posts = await tx
        .select({ id: blogPosts.id })
        .from(blogPosts)
        .where(eq(blogPosts.createdByStaffId, id));
      for (const post of posts) {
        await tx.delete(blogPostSlugs).where(eq(blogPostSlugs.postId, post.id));
        await tx.delete(blogPosts).where(eq(blogPosts.id, post.id));
        await tx.delete(platformAuditLogs).where(eq(platformAuditLogs.targetId, post.id));
      }
      const logs = await tx
        .select()
        .from(platformAuditLogs)
        .where(eq(platformAuditLogs.actorStaffId, id));
      for (const log of logs) {
        if (!log.targetId) continue;
        if (log.targetType === 'blog_categories') {
          await tx.delete(blogCategorySlugs).where(eq(blogCategorySlugs.categoryId, log.targetId));
          await tx.delete(blogCategories).where(eq(blogCategories.id, log.targetId));
        }
        if (log.targetType === 'blog_tags') {
          await tx.delete(blogTagSlugs).where(eq(blogTagSlugs.tagId, log.targetId));
          await tx.delete(blogTags).where(eq(blogTags.id, log.targetId));
        }
        if (log.targetType === 'blog_author') {
          await tx.delete(blogAuthorSlugs).where(eq(blogAuthorSlugs.authorId, log.targetId));
          await tx.delete(blogAuthors).where(eq(blogAuthors.id, log.targetId));
        }
      }
      const images = await tx.select().from(blogMedia).where(eq(blogMedia.createdByStaffId, id));
      for (const image of images) {
        await deleteObject(image.key);
        await deleteObject(`blog/pending/${image.id}`);
      }
      await tx.delete(blogMedia).where(eq(blogMedia.createdByStaffId, id));
      await tx.delete(platformAuditLogs).where(eq(platformAuditLogs.actorStaffId, id));
      await tx.delete(platformStaff).where(eq(platformStaff.id, id));
      await tx.delete(platformRoles).where(eq(platformRoles.id, roleId));
    });
  } else throw new Error('Expected create or cleanup');
} finally {
  await closeDb();
}
