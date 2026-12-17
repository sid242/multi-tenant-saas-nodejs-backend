import { randomUUID } from 'node:crypto';

import { AppError } from '@/lib/errors';

import { createBlogPostSchema } from './blog.dto';
import * as posts from './blog.repository';

export {
  createDraft,
  updatePost,
  changeStatus,
  listPosts,
  getAdminPost,
  resolvePublicPost,
  schedulePost,
  editorialAction,
  slugHistory,
  sitemapPosts,
  assertPublicMedia,
  resolveArchive,
  resolvePublicAuthor,
  publicCategories,
} from './blog.repository';
export {
  listAuthors,
  saveAuthor,
  authorSchema,
  uploadMediaSchema,
  requestMediaUpload,
  confirmMedia,
  listMedia,
  mediaLocation,
} from './blog-assets.repository';
export {
  deleteTaxonomy,
  listTaxonomy,
  saveTaxonomy,
  taxonomySchema,
} from './blog-taxonomy.repository';
export async function duplicatePost(
  id: string,
  version: number,
  actor: { id: string; requestId?: string },
) {
  const source = await posts.getAdminPost(id);
  if (source.version !== version)
    throw AppError.conflict('Post has changed; reload before duplicating');
  return posts.createDraft(
    createBlogPostSchema.parse({
      title: `${source.title.slice(0, 185)} (copy)`,
      slug: `${source.slug.slice(0, 120)}-copy-${randomUUID().slice(0, 8)}`,
      excerpt: source.excerpt ?? undefined,
      body: source.body,
      authorId: source.authorId,
      coverUrl: source.coverUrl,
      coverAlt: source.coverAlt ?? undefined,
      categoryIds: source.categoryIds,
      tagIds: source.tagIds,
      seoTitle: source.seoTitle ?? undefined,
      metaDescription: source.metaDescription ?? undefined,
      ogTitle: source.ogTitle ?? undefined,
      ogDescription: source.ogDescription ?? undefined,
      robotsIndex: source.robotsIndex,
      robotsFollow: source.robotsFollow,
    }),
    actor,
  );
}
