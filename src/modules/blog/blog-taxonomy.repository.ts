import { and, eq, ilike } from 'drizzle-orm';
import { z } from 'zod';

import { db } from '@/config/db';
import {
  blogCategories,
  blogCategorySlugs,
  blogPostCategories,
  blogPosts,
  blogPostTags,
  blogTags,
  blogTagSlugs,
  platformAuditLogs,
} from '@/db/schema';
import { AppError } from '@/lib/errors';
import { revalidateFrontendTags } from '@/lib/revalidate-frontend';

import { blogSlugSchema, escapeLike } from './blog.dto';

export const taxonomySchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    slug: blogSlugSchema,
    description: z.string().trim().max(1000).default(''),
    isActive: z.boolean().default(true),
    seoTitle: z.string().max(200).optional(),
    metaDescription: z.string().max(320).optional(),
    displayOrder: z.number().int().min(0).max(100000).optional(),
  })
  .strict();
export type TaxonomyInput = z.output<typeof taxonomySchema>;
export type TaxonomyKind = 'categories' | 'tags';
export async function listTaxonomy(kind: TaxonomyKind, page = 1, limit = 50, search = '') {
  if (kind === 'categories')
    return db
      .select({
        id: blogCategories.id,
        name: blogCategories.name,
        description: blogCategories.description,
        seoTitle: blogCategories.seoTitle,
        metaDescription: blogCategories.metaDescription,
        displayOrder: blogCategories.displayOrder,
        isActive: blogCategories.isActive,
        slug: blogCategorySlugs.slug,
      })
      .from(blogCategories)
      .innerJoin(
        blogCategorySlugs,
        and(
          eq(blogCategorySlugs.categoryId, blogCategories.id),
          eq(blogCategorySlugs.isCurrent, true),
        ),
      )
      .where(search ? ilike(blogCategories.name, `%${escapeLike(search)}%`) : undefined)
      .orderBy(blogCategories.name, blogCategories.id)
      .limit(limit)
      .offset((page - 1) * limit);
  return db
    .select({
      id: blogTags.id,
      name: blogTags.name,
      description: blogTags.description,
      isActive: blogTags.isActive,
      slug: blogTagSlugs.slug,
    })
    .from(blogTags)
    .innerJoin(
      blogTagSlugs,
      and(eq(blogTagSlugs.tagId, blogTags.id), eq(blogTagSlugs.isCurrent, true)),
    )
    .where(search ? ilike(blogTags.name, `%${escapeLike(search)}%`) : undefined)
    .orderBy(blogTags.name, blogTags.id)
    .limit(limit)
    .offset((page - 1) * limit);
}
export async function saveTaxonomy(
  kind: TaxonomyKind,
  input: TaxonomyInput,
  actorId: string,
  id?: string,
) {
  try {
    const result = await db.transaction(async (tx) => {
      let resourceId = id;
      if (kind === 'categories') {
        if (id) {
          const [old] = await tx
            .select()
            .from(blogCategories)
            .where(eq(blogCategories.id, id))
            .for('update');
          if (!old) throw AppError.notFound();
          await tx
            .update(blogCategories)
            .set({
              name: input.name,
              description: input.description,
              isActive: input.isActive,
              seoTitle: input.seoTitle,
              metaDescription: input.metaDescription,
              displayOrder: input.displayOrder,
            })
            .where(eq(blogCategories.id, id));
        } else {
          const [row] = await tx
            .insert(blogCategories)
            .values({
              name: input.name,
              description: input.description,
              isActive: input.isActive,
              seoTitle: input.seoTitle,
              metaDescription: input.metaDescription,
              displayOrder: input.displayOrder,
            })
            .returning();
          resourceId = row?.id;
        }
        if (!resourceId) throw AppError.internal();
        const [reserved] = await tx
          .select()
          .from(blogCategorySlugs)
          .where(eq(blogCategorySlugs.slug, input.slug));
        if (reserved && reserved.categoryId !== resourceId)
          throw AppError.conflict('Slug is reserved');
        await tx
          .update(blogCategorySlugs)
          .set({ isCurrent: false })
          .where(eq(blogCategorySlugs.categoryId, resourceId));
        if (reserved)
          await tx
            .update(blogCategorySlugs)
            .set({ isCurrent: true })
            .where(eq(blogCategorySlugs.slug, input.slug));
        else
          await tx.insert(blogCategorySlugs).values({ categoryId: resourceId, slug: input.slug });
      } else {
        if (id) {
          const [old] = await tx.select().from(blogTags).where(eq(blogTags.id, id)).for('update');
          if (!old) throw AppError.notFound();
          await tx
            .update(blogTags)
            .set({
              name: input.name,
              normalizedName: input.name.toLocaleLowerCase('en').replace(/\s+/g, ' '),
              description: input.description,
              isActive: input.isActive,
            })
            .where(eq(blogTags.id, id));
        } else {
          const [row] = await tx
            .insert(blogTags)
            .values({
              name: input.name,
              normalizedName: input.name.toLocaleLowerCase('en').replace(/\s+/g, ' '),
              description: input.description,
              isActive: input.isActive,
            })
            .returning();
          resourceId = row?.id;
        }
        if (!resourceId) throw AppError.internal();
        const [reserved] = await tx
          .select()
          .from(blogTagSlugs)
          .where(eq(blogTagSlugs.slug, input.slug));
        if (reserved && reserved.tagId !== resourceId) throw AppError.conflict('Slug is reserved');
        await tx
          .update(blogTagSlugs)
          .set({ isCurrent: false })
          .where(eq(blogTagSlugs.tagId, resourceId));
        if (reserved)
          await tx
            .update(blogTagSlugs)
            .set({ isCurrent: true })
            .where(eq(blogTagSlugs.slug, input.slug));
        else await tx.insert(blogTagSlugs).values({ tagId: resourceId, slug: input.slug });
      }
      await tx.insert(platformAuditLogs).values({
        actorStaffId: actorId,
        action: `blog.${kind}.${id ? 'updated' : 'created'}`,
        targetType: `blog_${kind}`,
        targetId: resourceId,
      });
      return { id: resourceId, ...input };
    });
    await revalidateFrontendTags(['blog']);
    return result;
  } catch (error) {
    const cause = error instanceof Error && error.cause ? error.cause : error;
    if (typeof cause === 'object' && cause !== null && 'code' in cause && cause.code === '23505')
      throw AppError.conflict('Name or slug is already reserved');
    throw error;
  }
}

export async function deleteTaxonomy(kind: TaxonomyKind, id: string, actorId: string) {
  await db.transaction(async (tx) => {
    if (kind === 'categories') {
      const [existing] = await tx
        .select({ id: blogCategories.id, name: blogCategories.name })
        .from(blogCategories)
        .where(eq(blogCategories.id, id))
        .for('update');
      if (!existing) throw AppError.notFound('Category not found');

      const [primaryRef] = await tx
        .select({ id: blogPosts.id })
        .from(blogPosts)
        .where(eq(blogPosts.primaryCategoryId, id))
        .limit(1);
      const [joinRef] = await tx
        .select({ postId: blogPostCategories.postId })
        .from(blogPostCategories)
        .where(eq(blogPostCategories.categoryId, id))
        .limit(1);
      if (primaryRef || joinRef) {
        throw AppError.conflict('Cannot delete category while blog posts are assigned to it');
      }

      await tx.delete(blogCategorySlugs).where(eq(blogCategorySlugs.categoryId, id));
      await tx.delete(blogCategories).where(eq(blogCategories.id, id));
    } else {
      const [existing] = await tx
        .select({ id: blogTags.id, name: blogTags.name })
        .from(blogTags)
        .where(eq(blogTags.id, id))
        .for('update');
      if (!existing) throw AppError.notFound('Tag not found');

      const [joinRef] = await tx
        .select({ postId: blogPostTags.postId })
        .from(blogPostTags)
        .where(eq(blogPostTags.tagId, id))
        .limit(1);
      if (joinRef) {
        throw AppError.conflict('Cannot delete tag while blog posts are assigned to it');
      }

      await tx.delete(blogTagSlugs).where(eq(blogTagSlugs.tagId, id));
      await tx.delete(blogTags).where(eq(blogTags.id, id));
    }

    await tx.insert(platformAuditLogs).values({
      actorStaffId: actorId,
      action: `blog.${kind}.deleted`,
      targetType: `blog_${kind}`,
      targetId: id,
    });
  });

  await revalidateFrontendTags(['blog']);
  return { deleted: true, id };
}
