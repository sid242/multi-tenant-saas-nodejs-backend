import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from 'drizzle-orm';
import type { z } from 'zod';

import { db, type DatabaseTransaction } from '@/config/db';
import {
  blogAuthors,
  blogCategories,
  blogCategorySlugs,
  blogMedia,
  blogPostCategories,
  blogPosts,
  blogPostSlugs,
  blogPostTags,
  blogTags,
  blogTagSlugs,
  platformAuditLogs,
} from '@/db/schema';
import { AppError } from '@/lib/errors';

import { blogBodySchema, createBlogPostSchema, updateBlogPostSchema } from './blog.dto';

type CreateInput = z.output<typeof createBlogPostSchema>;
type UpdateInput = z.output<typeof updateBlogPostSchema>;
type Actor = { id: string; requestId?: string };
const publicCondition = () =>
  and(
    eq(blogPosts.status, 'published'),
    isNull(blogPosts.deletedAt),
    lte(blogPosts.publishedAt, new Date()),
  );

async function withSlugConflict<T>(operation: () => Promise<T>): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    // Postgres reports uniqueness conflicts consistently, including concurrent reservations.
    const cause = error instanceof Error && error.cause ? error.cause : error;
    if (typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '23505')
      throw AppError.conflict('Slug is already reserved');
    throw error;
  }
}

export async function createDraft(input: CreateInput, actor: Actor) {
  return withSlugConflict(() =>
    db.transaction(async (tx) => {
      const [post] = await tx
        .insert(blogPosts)
        .values({
          authorId: input.authorId,
          coverUrl: input.coverUrl,
          coverAlt: input.coverAlt,
          featured: input.featured,
          robotsIndex: input.robotsIndex,
          robotsFollow: input.robotsFollow,
          ogTitle: input.ogTitle,
          ogDescription: input.ogDescription,
          title: input.title,
          excerpt: input.excerpt,
          body: input.body,
          seoTitle: input.seoTitle,
          metaDescription: input.metaDescription,
          createdByStaffId: actor.id,
          updatedByStaffId: actor.id,
        })
        .returning();
      if (!post) throw AppError.internal('Could not create post');
      await validateAssets(tx, input);
      await assignTaxonomy(tx, post.id, input.categoryIds, input.tagIds);
      await tx
        .insert(blogPostSlugs)
        .values({ slug: input.slug, postId: post.id, createdByStaffId: actor.id });
      await tx.insert(platformAuditLogs).values({
        actorStaffId: actor.id,
        action: 'blog.post.created',
        targetType: 'blog_post',
        targetId: post.id,
        requestId: actor.requestId,
      });
      return { ...post, slug: input.slug };
    }),
  );
}

export async function updatePost(id: string, input: UpdateInput, actor: Actor) {
  return withSlugConflict(() =>
    db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(blogPosts)
        .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
        .for('update');
      if (!existing) throw AppError.notFound('Post not found');
      if (existing.status === 'published' || existing.status === 'scheduled')
        throw AppError.conflict('Unpublish or cancel scheduling before editing');
      if (existing.version !== input.version)
        throw AppError.conflict('Post has changed; reload before saving');
      const [current] = await tx
        .select()
        .from(blogPostSlugs)
        .where(and(eq(blogPostSlugs.postId, id), eq(blogPostSlugs.isCurrent, true)));
      if (!current) throw AppError.internal('Post has no canonical slug');
      if (input.slug && input.slug !== current.slug) {
        const [reserved] = await tx
          .select()
          .from(blogPostSlugs)
          .where(eq(blogPostSlugs.slug, input.slug));
        if (reserved && reserved.postId !== id) throw AppError.conflict('Slug is already reserved');
        // Draft slugs which were never public do not need permanent reservation.
        if (existing.publishedAt)
          await tx
            .update(blogPostSlugs)
            .set({ isCurrent: false })
            .where(eq(blogPostSlugs.slug, current.slug));
        else await tx.delete(blogPostSlugs).where(eq(blogPostSlugs.slug, current.slug));
        if (reserved)
          await tx
            .update(blogPostSlugs)
            .set({ isCurrent: true })
            .where(eq(blogPostSlugs.slug, input.slug));
        else
          await tx
            .insert(blogPostSlugs)
            .values({ slug: input.slug, postId: id, createdByStaffId: actor.id });
      }
      await validateAssets(tx, input, existing.authorId);
      await assignTaxonomy(tx, id, input.categoryIds, input.tagIds);
      const [updated] = await tx
        .update(blogPosts)
        .set({
          authorId: input.authorId,
          coverUrl: input.coverUrl,
          coverAlt: input.coverAlt,
          featured: input.featured,
          robotsIndex: input.robotsIndex,
          robotsFollow: input.robotsFollow,
          ogTitle: input.ogTitle,
          ogDescription: input.ogDescription,
          title: input.title,
          excerpt: input.excerpt,
          body: input.body,
          seoTitle: input.seoTitle,
          metaDescription: input.metaDescription,
          status: existing.status === 'in_review' ? 'draft' : existing.status,
          version: existing.version + 1,
          updatedByStaffId: actor.id,
        })
        .where(eq(blogPosts.id, id))
        .returning();
      await tx.insert(platformAuditLogs).values({
        actorStaffId: actor.id,
        action:
          input.slug && input.slug !== current.slug
            ? 'blog.post.slug_changed'
            : 'blog.post.updated',
        targetType: 'blog_post',
        targetId: id,
        requestId: actor.requestId,
        metadata: { fields: Object.keys(input).filter((key) => key !== 'body') },
      });
      return { ...updated, slug: input.slug ?? current.slug };
    }),
  );
}

export async function changeStatus(
  id: string,
  version: number,
  status: 'published' | 'draft' | 'archived',
  actor: Actor,
) {
  return db.transaction(async (tx) => {
    const [post] = await tx
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
      .for('update');
    if (!post) throw AppError.notFound('Post not found');
    if (post.version !== version) throw AppError.conflict('Post has changed; reload before saving');
    if (status === 'published' && post.status === 'in_review')
      throw AppError.conflict('Resolve the editorial review before publishing');
    if (status === 'published' && !blogBodySchema.safeParse(post.body).success)
      throw AppError.badRequest('Post content is invalid');
    const [updated] = await tx
      .update(blogPosts)
      .set({
        status,
        publishedAt: status === 'published' ? (post.publishedAt ?? new Date()) : post.publishedAt,
        scheduledAt: null,
        archivedAt: status === 'archived' ? new Date() : null,
        version: post.version + 1,
        updatedByStaffId: actor.id,
      })
      .where(eq(blogPosts.id, id))
      .returning();
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: `blog.post.${status === 'published' ? 'published' : status === 'draft' ? 'unpublished' : 'archived'}`,
      targetType: 'blog_post',
      targetId: id,
      requestId: actor.requestId,
    });
    return updated;
  });
}

export async function listPosts(
  page: number,
  limit: number,
  search?: string,
  publicOnly = false,
  filters: {
    category?: string;
    tag?: string;
    status?: string;
    author?: string;
    publishedFrom?: string;
    publishedTo?: string;
    sortBy?: string;
    sortOrder?: string;
    excludeId?: string;
  } = {},
) {
  const condition = and(
    isNull(blogPosts.deletedAt),
    filters.excludeId ? ne(blogPosts.id, filters.excludeId) : undefined,
    !publicOnly && filters.status ? eq(blogPosts.status, filters.status) : undefined,
    !publicOnly && filters.author ? eq(blogPosts.authorId, filters.author) : undefined,
    !publicOnly && filters.publishedFrom
      ? gte(blogPosts.publishedAt, new Date(`${filters.publishedFrom}T00:00:00.000Z`))
      : undefined,
    !publicOnly && filters.publishedTo
      ? lt(
          blogPosts.publishedAt,
          new Date(new Date(`${filters.publishedTo}T00:00:00.000Z`).getTime() + 86400000),
        )
      : undefined,
    filters.category
      ? sql`exists (select 1 from ${blogPostCategories} pc join ${blogCategorySlugs} cs on cs."categoryId"=pc."categoryId" where pc."postId"=${blogPosts.id} and cs.slug=${filters.category})`
      : undefined,
    filters.tag
      ? sql`exists (select 1 from ${blogPostTags} pt join ${blogTagSlugs} ts on ts."tagId"=pt."tagId" where pt."postId"=${blogPosts.id} and ts.slug=${filters.tag})`
      : undefined,
    publicOnly ? publicCondition() : undefined,
    search
      ? or(
          ilike(blogPosts.title, `%${search}%`),
          ilike(blogPostSlugs.slug, `%${search}%`),
          sql`exists (select 1 from ${blogAuthors} a where a.id=${blogPosts.authorId} and a."displayName" ilike ${`%${search}%`})`,
        )
      : undefined,
    eq(blogPostSlugs.isCurrent, true),
  );
  const rows = await db
    .select({
      id: blogPosts.id,
      coverUrl: blogPosts.coverUrl,
      coverAlt: blogPosts.coverAlt,
      authorId: blogPosts.authorId,
      body: blogPosts.body,
      featured: blogPosts.featured,
      title: blogPosts.title,
      slug: blogPostSlugs.slug,
      excerpt: blogPosts.excerpt,
      status: blogPosts.status,
      publishedAt: blogPosts.publishedAt,
      updatedAt: blogPosts.updatedAt,
      version: blogPosts.version,
    })
    .from(blogPosts)
    .innerJoin(blogPostSlugs, eq(blogPostSlugs.postId, blogPosts.id))
    .where(condition)
    .orderBy(
      (!publicOnly && filters.sortOrder === 'asc' ? asc : desc)(
        publicOnly
          ? blogPosts.publishedAt
          : filters.sortBy === 'title'
            ? blogPosts.title
            : filters.sortBy === 'created'
              ? blogPosts.createdAt
              : filters.sortBy === 'published'
                ? blogPosts.publishedAt
                : blogPosts.updatedAt,
      ),
      desc(blogPosts.id),
    )
    .limit(limit)
    .offset((page - 1) * limit);
  return Promise.all(
    rows.map(async (row) => {
      const { body, authorId, ...summary } = row;
      const metadata = await publicMetadata(row.id, authorId, body);
      if (publicOnly)
        return {
          slug: summary.slug,
          title: summary.title,
          excerpt: summary.excerpt,
          publishedAt: summary.publishedAt,
          coverUrl: summary.coverUrl,
          coverAlt: summary.coverAlt,
          featured: summary.featured,
          ...metadata,
        };
      return { ...summary, ...metadata };
    }),
  );
}

export async function getAdminPost(id: string) {
  const [post] = await db
    .select()
    .from(blogPosts)
    .innerJoin(blogPostSlugs, eq(blogPostSlugs.postId, blogPosts.id))
    .where(
      and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt), eq(blogPostSlugs.isCurrent, true)),
    );
  if (!post) throw AppError.notFound('Post not found');
  const categories = await db
    .select({ id: blogPostCategories.categoryId })
    .from(blogPostCategories)
    .where(eq(blogPostCategories.postId, id));
  const tags = await db
    .select({ id: blogPostTags.tagId })
    .from(blogPostTags)
    .where(eq(blogPostTags.postId, id));
  return {
    ...post.BlogPost,
    slug: post.BlogPostSlug.slug,
    categoryIds: categories.map((row) => row.id),
    tagIds: tags.map((row) => row.id),
  };
}

export async function resolvePublicPost(slug: string) {
  const [match] = await db
    .select({ id: blogPosts.id, isCurrent: blogPostSlugs.isCurrent })
    .from(blogPostSlugs)
    .innerJoin(blogPosts, eq(blogPosts.id, blogPostSlugs.postId))
    .where(and(eq(blogPostSlugs.slug, slug), publicCondition()));
  if (!match) throw AppError.notFound('Post not found');
  const [post] = await db
    .select({
      id: blogPosts.id,
      authorId: blogPosts.authorId,
      coverUrl: blogPosts.coverUrl,
      coverAlt: blogPosts.coverAlt,
      ogTitle: blogPosts.ogTitle,
      ogDescription: blogPosts.ogDescription,
      updatedAt: blogPosts.updatedAt,
      slug: blogPostSlugs.slug,
      title: blogPosts.title,
      excerpt: blogPosts.excerpt,
      body: blogPosts.body,
      publishedAt: blogPosts.publishedAt,
      seoTitle: blogPosts.seoTitle,
      metaDescription: blogPosts.metaDescription,
      robotsIndex: blogPosts.robotsIndex,
      robotsFollow: blogPosts.robotsFollow,
    })
    .from(blogPosts)
    .innerJoin(blogPostSlugs, eq(blogPostSlugs.postId, blogPosts.id))
    .where(and(eq(blogPosts.id, match.id), eq(blogPostSlugs.isCurrent, true), publicCondition()));
  if (!post || !blogBodySchema.safeParse(post.body).success)
    throw AppError.notFound('Post not found');
  if (!match.isCurrent) return { kind: 'redirect' as const, slug: post.slug };
  const { id, authorId, ...safe } = post;
  const metadata = await publicMetadata(id, authorId, post.body);
  const related = await listPosts(1, 3, undefined, true, {
    category: metadata.categories[0]?.slug,
    excludeId: id,
  });
  return { kind: 'post' as const, post: { ...safe, ...metadata, related } };
}

export async function schedulePost(id: string, version: number, scheduledAt: Date, actor: Actor) {
  if (!Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now())
    throw AppError.badRequest('Schedule must be in the future');
  return db.transaction(async (tx) => {
    const [post] = await tx
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
      .for('update');
    if (!post) throw AppError.notFound('Post not found');
    if (post.version !== version)
      throw AppError.conflict('Post has changed; reload before scheduling');
    if (post.status === 'in_review')
      throw AppError.conflict('Resolve the editorial review before scheduling');
    if (post.status === 'published') throw AppError.conflict('Unpublish before scheduling');
    blogBodySchema.parse(post.body);
    const [updated] = await tx
      .update(blogPosts)
      .set({ status: 'scheduled', scheduledAt, version: version + 1, updatedByStaffId: actor.id })
      .where(eq(blogPosts.id, id))
      .returning();
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: 'blog.post.scheduled',
      targetType: 'blog_post',
      targetId: id,
      requestId: actor.requestId,
      metadata: { scheduledAt: scheduledAt.toISOString() },
    });
    return updated;
  });
}

export async function publishDuePosts() {
  return db.transaction(async (tx) => {
    const now = new Date();
    const due = await tx
      .select()
      .from(blogPosts)
      .where(
        and(
          eq(blogPosts.status, 'scheduled'),
          isNull(blogPosts.deletedAt),
          lte(blogPosts.scheduledAt, now),
        ),
      )
      .limit(100)
      .for('update', { skipLocked: true });
    for (const post of due) {
      blogBodySchema.parse(post.body);
      await tx
        .update(blogPosts)
        .set({
          status: 'published',
          publishedAt: now,
          scheduledAt: null,
          version: post.version + 1,
        })
        .where(eq(blogPosts.id, post.id));
      await tx.insert(platformAuditLogs).values({
        action: 'blog.post.published',
        targetType: 'blog_post',
        targetId: post.id,
        metadata: { source: 'scheduler' },
      });
    }
    return due.length;
  });
}

export async function editorialAction(
  id: string,
  version: number,
  action: 'delete' | 'submit-review' | 'approve' | 'request-changes',
  actor: Actor,
) {
  return db.transaction(async (tx) => {
    const [post] = await tx
      .select()
      .from(blogPosts)
      .where(and(eq(blogPosts.id, id), isNull(blogPosts.deletedAt)))
      .for('update');
    if (!post) throw AppError.notFound('Post not found');
    if (post.version !== version)
      throw AppError.conflict('Post has changed; reload before continuing');
    if (
      action !== 'delete' &&
      (action === 'submit-review' ? post.status !== 'draft' : post.status !== 'in_review')
    )
      throw AppError.conflict('Invalid editorial transition');
    const [updated] = await tx
      .update(blogPosts)
      .set({
        status:
          action === 'submit-review' ? 'in_review' : action === 'delete' ? post.status : 'draft',
        deletedAt: action === 'delete' ? new Date() : null,
        scheduledAt: action === 'delete' ? post.scheduledAt : null,
        version: version + 1,
        updatedByStaffId: actor.id,
      })
      .where(eq(blogPosts.id, id))
      .returning();
    await tx.insert(platformAuditLogs).values({
      actorStaffId: actor.id,
      action: `blog.post.${action}`,
      targetType: 'blog_post',
      targetId: id,
      requestId: actor.requestId,
    });
    return updated;
  });
}
export async function slugHistory(id: string) {
  await getAdminPost(id);
  return db
    .select({
      slug: blogPostSlugs.slug,
      isCurrent: blogPostSlugs.isCurrent,
      createdAt: blogPostSlugs.createdAt,
    })
    .from(blogPostSlugs)
    .where(eq(blogPostSlugs.postId, id))
    .orderBy(desc(blogPostSlugs.createdAt));
}
export async function sitemapPosts() {
  return db
    .select({ slug: blogPostSlugs.slug, updatedAt: blogPosts.updatedAt })
    .from(blogPosts)
    .innerJoin(blogPostSlugs, eq(blogPostSlugs.postId, blogPosts.id))
    .where(
      and(publicCondition(), eq(blogPosts.robotsIndex, true), eq(blogPostSlugs.isCurrent, true)),
    )
    .limit(45000);
}

async function assignTaxonomy(
  tx: DatabaseTransaction,
  id: string,
  categoryIds?: string[],
  tagIds?: string[],
) {
  if (categoryIds) {
    const ids = [...new Set(categoryIds)];
    if (ids.length) {
      const rows = await tx
        .select()
        .from(blogCategories)
        .where(and(inArray(blogCategories.id, ids), eq(blogCategories.isActive, true)));
      const old = await tx
        .select({ id: blogPostCategories.categoryId })
        .from(blogPostCategories)
        .where(eq(blogPostCategories.postId, id));
      if (
        ids.some(
          (value) => !rows.some((row) => row.id === value) && !old.some((row) => row.id === value),
        )
      )
        throw AppError.badRequest('Select active categories');
    }
    await tx.delete(blogPostCategories).where(eq(blogPostCategories.postId, id));
    if (ids.length)
      await tx
        .insert(blogPostCategories)
        .values(ids.map((categoryId) => ({ postId: id, categoryId })));
  }
  if (tagIds) {
    const ids = [...new Set(tagIds)];
    if (ids.length) {
      const rows = await tx
        .select()
        .from(blogTags)
        .where(and(inArray(blogTags.id, ids), eq(blogTags.isActive, true)));
      const old = await tx
        .select({ id: blogPostTags.tagId })
        .from(blogPostTags)
        .where(eq(blogPostTags.postId, id));
      if (
        ids.some(
          (value) => !rows.some((row) => row.id === value) && !old.some((row) => row.id === value),
        )
      )
        throw AppError.badRequest('Select active tags');
    }
    await tx.delete(blogPostTags).where(eq(blogPostTags.postId, id));
    if (ids.length)
      await tx.insert(blogPostTags).values(ids.map((tagId) => ({ postId: id, tagId })));
  }
}

async function validateAssets(
  tx: DatabaseTransaction,
  input: UpdateInput | CreateInput,
  previousAuthor?: string | null,
) {
  if (input.authorId && input.authorId !== previousAuthor) {
    const [author] = await tx
      .select()
      .from(blogAuthors)
      .where(and(eq(blogAuthors.id, input.authorId), eq(blogAuthors.isActive, true)));
    if (!author) throw AppError.badRequest('Select an active author');
  }
  const sources = [
    ...(input.coverUrl ? [input.coverUrl] : []),
    ...(input.body?.html?.match(/\/api\/blog\/media\/[0-9a-f-]{36}/g) ?? []),
  ];
  for (const source of new Set(sources)) {
    const id = source.split('/').pop();
    if (!id) throw AppError.badRequest('Invalid media');
    const [media] = await tx
      .select()
      .from(blogMedia)
      .where(and(eq(blogMedia.id, id), isNotNull(blogMedia.confirmedAt)));
    if (!media) throw AppError.badRequest('Use a verified image');
  }
}
async function publicMetadata(id: string, authorId: string | null, body: unknown) {
  const [author] = authorId
    ? await db
        .select({
          displayName: blogAuthors.displayName,
          bio: blogAuthors.bio,
          slug: blogAuthors.slug,
        })
        .from(blogAuthors)
        .where(eq(blogAuthors.id, authorId))
    : [];
  const categories = await db
    .select({ name: blogCategories.name, slug: blogCategorySlugs.slug })
    .from(blogPostCategories)
    .innerJoin(blogCategories, eq(blogCategories.id, blogPostCategories.categoryId))
    .innerJoin(
      blogCategorySlugs,
      and(
        eq(blogCategorySlugs.categoryId, blogCategories.id),
        eq(blogCategorySlugs.isCurrent, true),
      ),
    )
    .where(eq(blogPostCategories.postId, id));
  const tags = await db
    .select({ name: blogTags.name, slug: blogTagSlugs.slug })
    .from(blogPostTags)
    .innerJoin(blogTags, eq(blogTags.id, blogPostTags.tagId))
    .innerJoin(
      blogTagSlugs,
      and(eq(blogTagSlugs.tagId, blogTags.id), eq(blogTagSlugs.isCurrent, true)),
    )
    .where(eq(blogPostTags.postId, id));
  const parsed = blogBodySchema.safeParse(body);
  const words = parsed.success ? parsed.data.paragraphs.join(' ').split(/\s+/).length : 0;
  return {
    author: author ?? null,
    categories,
    tags,
    readingMinutes: Math.max(1, Math.ceil(words / 200)),
  };
}
export async function assertPublicMedia(id: string) {
  const path = `/api/blog/media/${id}`;
  const [post] = await db
    .select({ id: blogPosts.id })
    .from(blogPosts)
    .where(
      and(
        publicCondition(),
        or(eq(blogPosts.coverUrl, path), sql`${blogPosts.body}::text like ${'%' + path + '%'}`),
      ),
    )
    .limit(1);
  if (!post) throw AppError.notFound();
}
export async function resolveArchive(kind: 'categories' | 'tags', slug: string) {
  if (kind === 'categories') {
    const [row] = await db
      .select({
        id: blogCategories.id,
        name: blogCategories.name,
        description: blogCategories.description,
        seoTitle: blogCategories.seoTitle,
        metaDescription: blogCategories.metaDescription,
        current: blogCategorySlugs.isCurrent,
      })
      .from(blogCategorySlugs)
      .innerJoin(blogCategories, eq(blogCategories.id, blogCategorySlugs.categoryId))
      .where(and(eq(blogCategorySlugs.slug, slug), eq(blogCategories.isActive, true)));
    if (!row) throw AppError.notFound();
    const [canonical] = await db
      .select()
      .from(blogCategorySlugs)
      .where(and(eq(blogCategorySlugs.categoryId, row.id), eq(blogCategorySlugs.isCurrent, true)));
    if (!canonical) throw AppError.notFound();
    return {
      name: row.name,
      description: row.description,
      seoTitle: row.seoTitle,
      metaDescription: row.metaDescription,
      slug: canonical.slug,
      redirect: !row.current,
    };
  }
  const [row] = await db
    .select({
      id: blogTags.id,
      name: blogTags.name,
      description: blogTags.description,
      current: blogTagSlugs.isCurrent,
    })
    .from(blogTagSlugs)
    .innerJoin(blogTags, eq(blogTags.id, blogTagSlugs.tagId))
    .where(and(eq(blogTagSlugs.slug, slug), eq(blogTags.isActive, true)));
  if (!row) throw AppError.notFound();
  const [canonical] = await db
    .select()
    .from(blogTagSlugs)
    .where(and(eq(blogTagSlugs.tagId, row.id), eq(blogTagSlugs.isCurrent, true)));
  if (!canonical) throw AppError.notFound();
  return {
    name: row.name,
    description: row.description,
    slug: canonical.slug,
    redirect: !row.current,
  };
}
export async function publicCategories() {
  return db
    .select({ name: blogCategories.name, slug: blogCategorySlugs.slug })
    .from(blogCategories)
    .innerJoin(
      blogCategorySlugs,
      and(
        eq(blogCategorySlugs.categoryId, blogCategories.id),
        eq(blogCategorySlugs.isCurrent, true),
      ),
    )
    .where(
      and(
        eq(blogCategories.isActive, true),
        sql`exists(select 1 from ${blogPostCategories} pc join ${blogPosts} p on p.id=pc."postId" where pc."categoryId"=${blogCategories.id} and p.status='published' and p."deletedAt" is null and p."publishedAt"<=now())`,
      ),
    )
    .orderBy(asc(blogCategories.displayOrder), blogCategories.name);
}
