import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { Queue, QueueEvents, Worker } from 'bullmq';
import { eq } from 'drizzle-orm';
import jwt from 'jsonwebtoken';

import { closeDb, db } from '../../../src/config/db';
import { env } from '../../../src/config/env';
import { closeRedisClients, createRedis } from '../../../src/config/redis';
import {
  blogCategories,
  blogCategorySlugs,
  blogPosts,
  blogPostSlugs,
  platformAuditLogs,
  platformRoles,
  platformStaff,
  staffSessions,
} from '../../../src/db/schema';
import { saveTaxonomy } from '../../../src/modules/blog/blog-taxonomy.repository';
import { createBlogPostSchema } from '../../../src/modules/blog/blog.dto';
import * as repo from '../../../src/modules/blog/blog.repository';

test(
  'blog lifecycle keeps private content private and preserves historical slugs',
  { skip: process.env.RUN_BLOG_LOCAL_TESTS !== '1' },
  async () => {
    const roleId = randomUUID(),
      staffId = randomUUID();
    const suffix = randomUUID();
    let postId: string | undefined;
    let categoryId: string | undefined;
    try {
      await db
        .insert(platformRoles)
        .values({ id: roleId, key: `BLOG_TEST_${suffix}`, name: 'Blog test' });
      await db.insert(platformStaff).values({
        id: staffId,
        email: `blog-${suffix}@example.invalid`,
        passwordHash: 'test-not-a-password',
        displayName: 'Blog test',
        twoFactorEnabledAt: new Date(),
        roleId,
      });
      if (process.env.BLOG_API_URL) {
        const sessionId = randomUUID();
        await db
          .insert(staffSessions)
          .values({ id: sessionId, staffId, expiresAt: new Date(Date.now() + 60000) });
        const token = jwt.sign({ typ: 'STAFF' }, env.JWT_PLATFORM_SECRET, {
          subject: staffId,
          jwtid: sessionId,
          audience: 'platform-api',
          expiresIn: 60,
        });
        const denied = await fetch(`${process.env.BLOG_API_URL}/platform/blog/posts`, {
          headers: { authorization: `Bearer ${token}` },
        });
        assert.equal(denied.status, 403, 'valid staff without blog permissions must be denied');
        const anonymous = await fetch(`${process.env.BLOG_API_URL}/platform/blog/posts`);
        assert.equal(anonymous.status, 401);
        const tenantToken = jwt.sign(
          { typ: 'ACCESS', permissions: ['*'], tenantId: staffId },
          env.JWT_ACCESS_SECRET,
          { subject: staffId, audience: 'tenant-api', expiresIn: 60 },
        );
        assert.equal(
          (
            await fetch(`${process.env.BLOG_API_URL}/platform/blog/posts`, {
              headers: { authorization: `Bearer ${tenantToken}` },
            })
          ).status,
          401,
          'tenant credentials must never authorize platform blog access',
        );
      }
      const actor = { id: staffId };
      const slug = `blog-test-${suffix}`;
      const category = await saveTaxonomy(
        'categories',
        { name: `Local ${suffix}`, slug: `local-${suffix}`, description: '', isActive: true },
        staffId,
      );
      categoryId = category.id;

      const draft = await repo.createDraft(
        createBlogPostSchema.parse({
          title: 'Local lifecycle test',
          categoryIds: categoryId ? [categoryId] : [],
          slug,
          body: { paragraphs: ['Safe test content'] },
        }),
        actor,
      );
      postId = draft.id;
      assert.deepEqual((await repo.getAdminPost(draft.id)).categoryIds, [categoryId]);
      await saveTaxonomy(
        'categories',
        {
          name: `Local ${suffix}`,
          slug: `local-${suffix}-renamed`,
          description: '',
          isActive: false,
        },
        staffId,
        categoryId,
      );

      await assert.rejects(repo.resolvePublicPost(slug), { status: 404 });
      await repo.changeStatus(draft.id, 1, 'published', actor);
      assert.equal((await repo.resolvePublicPost(slug)).kind, 'post');
      const published = await repo.getAdminPost(draft.id);
      assert.ok(published.publishedAt);
      const publicationDate = published.publishedAt.toISOString().slice(0, 10);
      assert.equal(
        (
          await repo.listPosts(1, 20, slug, false, {
            publishedFrom: publicationDate,
            publishedTo: publicationDate,
          })
        ).length,
        1,
      );
      assert.equal(
        (await repo.listPosts(1, 20, slug, false, { publishedTo: '2000-01-01' })).length,
        0,
      );
      await assert.rejects(
        repo.updatePost(draft.id, { version: 2, title: 'Unauthorized live edit' }, actor),
        { status: 409 },
      );
      await repo.changeStatus(draft.id, 2, 'draft', actor);
      await assert.rejects(repo.resolvePublicPost(slug), { status: 404 });
      await repo.updatePost(
        draft.id,
        { version: 3, slug: `${slug}-second`, categoryIds: categoryId ? [categoryId] : [] },
        actor,
      );
      await assert.rejects(repo.updatePost(draft.id, { version: 3, title: 'Stale' }, actor), {
        status: 409,
      });
      await repo.updatePost(draft.id, { version: 4, slug: `${slug}-third` }, actor);
      await repo.changeStatus(draft.id, 5, 'published', actor);
      assert.deepEqual(await repo.resolvePublicPost(slug), {
        kind: 'redirect',
        slug: `${slug}-third`,
      });
      assert.deepEqual(await repo.resolvePublicPost(`${slug}-second`), {
        kind: 'redirect',
        slug: `${slug}-third`,
      });
      await assert.rejects(
        repo.createDraft(
          createBlogPostSchema.parse({
            title: 'Collision',
            slug,
            body: { paragraphs: ['Content'] },
          }),
          actor,
        ),
        { status: 409 },
      );
      await repo.changeStatus(draft.id, 6, 'archived', actor);
      await assert.rejects(repo.resolvePublicPost(slug), { status: 404 });
      await repo.schedulePost(draft.id, 7, new Date(Date.now() + 3600000), actor);
      await assert.rejects(repo.resolvePublicPost(`${slug}-third`), { status: 404 });
      assert.equal(await repo.publishDuePosts(), 0);
      await db
        .update(blogPosts)
        .set({ scheduledAt: new Date(Date.now() - 1000) })
        .where(eq(blogPosts.id, draft.id));
      if (process.env.BLOG_QUEUE_TESTS === '1') {
        const name = `blog-publish-test-${suffix}`;
        const producer = createRedis(`blog-test-producer-${suffix}`, {
          forBull: true,
          url: env.QUEUE_REDIS_URL,
        });
        const eventClient = createRedis(`blog-test-events-${suffix}`, {
          forBull: true,
          url: env.QUEUE_REDIS_URL,
        });
        const workerClient = createRedis(`blog-test-worker-${suffix}`, {
          forBull: true,
          url: env.QUEUE_REDIS_URL,
        });
        const queue = new Queue(name, { connection: producer });
        const events = new QueueEvents(name, { connection: eventClient });
        const worker = new Worker(name, () => repo.publishDuePosts(), { connection: workerClient });
        try {
          await events.waitUntilReady();
          const job = await queue.add('publish-scheduled-blog', {});
          assert.equal(await job.waitUntilFinished(events, 15000), 1);
        } finally {
          await worker.close();
          await events.close();
          await queue.obliterate({ force: true });
          await queue.close();
          producer.disconnect();
          eventClient.disconnect();
          workerClient.disconnect();
          await closeRedisClients();
        }
      } else assert.equal(await repo.publishDuePosts(), 1);
      assert.equal(await repo.publishDuePosts(), 0);
      if (process.env.BLOG_FRONTEND_URL) {
        const current = await fetch(`${process.env.BLOG_FRONTEND_URL}/blog/${slug}-third`);
        assert.equal(current.status, 200);
        assert.match(await current.text(), /Safe test content/);
        const old = await fetch(`${process.env.BLOG_FRONTEND_URL}/blog/${slug}`, {
          redirect: 'manual',
        });
        assert.equal(old.status, 308);
        assert.equal(old.headers.get('location'), `/blog/${slug}-third`);
      }
      const latest = await repo.getAdminPost(draft.id);
      await repo.changeStatus(draft.id, latest.version, 'draft', actor);
      await repo.editorialAction(draft.id, latest.version + 1, 'submit-review', actor);
      await repo.editorialAction(draft.id, latest.version + 2, 'approve', actor);
      await repo.schedulePost(draft.id, latest.version + 3, new Date(Date.now() + 3600000), actor);
      await repo.editorialAction(draft.id, latest.version + 4, 'delete', actor);
      const concurrentSlug = `concurrent-${suffix}`;
      const competing = await Promise.allSettled([
        repo.createDraft(
          createBlogPostSchema.parse({
            title: 'Concurrent one',
            slug: concurrentSlug,
            body: { paragraphs: ['Concurrent content'] },
          }),
          actor,
        ),
        repo.createDraft(
          createBlogPostSchema.parse({
            title: 'Concurrent two',
            slug: concurrentSlug,
            body: { paragraphs: ['Concurrent content'] },
          }),
          actor,
        ),
      ]);
      assert.equal(competing.filter((row) => row.status === 'fulfilled').length, 1);
      assert.equal(competing.filter((row) => row.status === 'rejected').length, 1);
      const created = competing.find((row) => row.status === 'fulfilled');
      if (created?.status === 'fulfilled') {
        await repo.updatePost(created.value.id, { version: 1, robotsIndex: false }, actor);
        await repo.changeStatus(created.value.id, 2, 'published', actor);
        assert.equal(
          (await repo.sitemapPosts()).some((row) => row.slug === concurrentSlug),
          false,
        );
      }
      await assert.rejects(repo.getAdminPost(draft.id), { status: 404 });
      await assert.rejects(repo.resolvePublicPost(`${slug}-third`), { status: 404 });
    } finally {
      const owned = await db
        .select({ id: blogPosts.id })
        .from(blogPosts)
        .where(eq(blogPosts.createdByStaffId, staffId));
      for (const post of owned) {
        await db.delete(blogPostSlugs).where(eq(blogPostSlugs.postId, post.id));
        await db.delete(blogPosts).where(eq(blogPosts.id, post.id));
        await db.delete(platformAuditLogs).where(eq(platformAuditLogs.targetId, post.id));
      }
      if (postId) await db.delete(platformAuditLogs).where(eq(platformAuditLogs.targetId, postId));
      await db.delete(platformAuditLogs).where(eq(platformAuditLogs.actorStaffId, staffId));
      if (categoryId) {
        await db.delete(blogCategorySlugs).where(eq(blogCategorySlugs.categoryId, categoryId));
        await db.delete(blogCategories).where(eq(blogCategories.id, categoryId));
      }
      await db.delete(platformStaff).where(eq(platformStaff.id, staffId));
      await db.delete(platformRoles).where(eq(platformRoles.id, roleId));
      await closeDb();
    }
  },
);
