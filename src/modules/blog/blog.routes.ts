import { Router } from 'express';
import { z } from 'zod';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import * as controller from './blog.controller';
import { requestActor as actor } from './blog.controller';
import {
  blogIdSchema,
  blogListQuerySchema,
  blogPostIdSchema,
  blogSlugParamsSchema,
  createBlogPostSchema,
  scheduleBlogPostSchema,
  updateBlogPostSchema,
} from './blog.dto';
import * as service from './blog.service';

const versionSchema = z.object({ version: z.number().int().positive() }).strict();
export const blogAdminRouter: Router = Router();
blogAdminRouter.use(requirePlatformAuth);
blogAdminRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  next();
});
blogAdminRouter.get(
  '/posts',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_READ),
  validate({ query: blogListQuerySchema }),
  controller.listPosts,
);
blogAdminRouter.post(
  '/posts',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_CREATE),
  validate({ body: createBlogPostSchema }),
  controller.createPost,
);
blogAdminRouter.get(
  '/posts/:postId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_READ),
  validate({ params: blogPostIdSchema }),
  controller.getPost,
);
blogAdminRouter.patch(
  '/posts/:postId',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_UPDATE),
  validate({ params: blogPostIdSchema, body: updateBlogPostSchema }),
  controller.updatePost,
);
for (const [action, status] of [
  ['publish', 'published'],
  ['unpublish', 'draft'],
  ['archive', 'archived'],
] as const) {
  blogAdminRouter.post(
    `/posts/:postId/${action}`,
    requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_PUBLISH),
    validate({ params: blogPostIdSchema, body: versionSchema }),
    asyncHandler(async (req, res) =>
      AppResponse.ok(
        await service.changeStatus(
          blogPostIdSchema.parse(req.valid?.params).postId,
          versionSchema.parse(req.valid?.body).version,
          status,
          actor(req),
        ),
      ).send(res),
    ),
  );
}
blogAdminRouter.post(
  '/posts/:postId/schedule',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_SCHEDULE),
  validate({ params: blogPostIdSchema, body: scheduleBlogPostSchema }),
  asyncHandler(async (req, res) => {
    const input = scheduleBlogPostSchema.parse(req.valid?.body);
    return AppResponse.ok(
      await service.schedulePost(
        blogPostIdSchema.parse(req.valid?.params).postId,
        input.version,
        new Date(input.scheduledAt),
        actor(req),
      ),
    ).send(res);
  }),
);
for (const action of ['delete', 'submit-review', 'approve', 'request-changes'] as const) {
  blogAdminRouter.post(
    `/posts/:postId/${action}`,
    requirePlatformPermission(
      action === 'delete'
        ? PLATFORM_PERMISSIONS.BLOG_DELETE
        : action === 'submit-review'
          ? PLATFORM_PERMISSIONS.BLOG_UPDATE
          : PLATFORM_PERMISSIONS.BLOG_REVIEW,
    ),
    validate({ params: blogPostIdSchema, body: versionSchema }),
    asyncHandler(async (req, res) =>
      AppResponse.ok(
        await service.editorialAction(
          blogPostIdSchema.parse(req.valid?.params).postId,
          versionSchema.parse(req.valid?.body).version,
          action,
          actor(req),
        ),
      ).send(res),
    ),
  );
}
blogAdminRouter.get(
  '/posts/:postId/slug-history',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_READ),
  validate({ params: blogPostIdSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await service.slugHistory(blogPostIdSchema.parse(req.valid?.params).postId),
    ).send(res),
  ),
);
blogAdminRouter.get(
  '/posts/:postId/preview',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_READ),
  validate({ params: blogPostIdSchema }),
  asyncHandler(async (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    return AppResponse.ok(
      await service.getAdminPost(blogPostIdSchema.parse(req.valid?.params).postId),
    ).send(res);
  }),
);
for (const kind of ['categories', 'tags'] as const) {
  blogAdminRouter.get(
    `/${kind}`,
    requirePlatformPermission([
      PLATFORM_PERMISSIONS.BLOG_READ,
      PLATFORM_PERMISSIONS.BLOG_TAXONOMY,
      PLATFORM_PERMISSIONS.BLOG_CREATE,
      PLATFORM_PERMISSIONS.BLOG_UPDATE,
    ]),
    validate({ query: blogListQuerySchema }),
    asyncHandler(async (req, res) => {
      const q = blogListQuerySchema.parse(req.valid?.query);
      return AppResponse.ok(await service.listTaxonomy(kind, q.page, q.limit, q.search)).send(res);
    }),
  );
  blogAdminRouter.post(
    `/${kind}`,
    requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_TAXONOMY),
    validate({ body: service.taxonomySchema }),
    asyncHandler(async (req, res) =>
      AppResponse.created(
        await service.saveTaxonomy(
          kind,
          service.taxonomySchema.parse(req.valid?.body),
          actor(req).id,
        ),
      ).send(res),
    ),
  );
  blogAdminRouter.patch(
    `/${kind}/:id`,
    requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_TAXONOMY),
    validate({ body: service.taxonomySchema, params: blogIdSchema }),
    asyncHandler(async (req, res) =>
      AppResponse.ok(
        await service.saveTaxonomy(
          kind,
          service.taxonomySchema.parse(req.valid?.body),
          actor(req).id,
          blogIdSchema.parse(req.valid?.params).id,
        ),
      ).send(res),
    ),
  );
  blogAdminRouter.delete(
    `/${kind}/:id`,
    requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_TAXONOMY),
    validate({ params: blogIdSchema }),
    asyncHandler(async (req, res) =>
      AppResponse.ok(
        await service.deleteTaxonomy(kind, blogIdSchema.parse(req.valid?.params).id, actor(req).id),
      ).send(res),
    ),
  );
}
blogAdminRouter.get(
  '/authors',
  requirePlatformPermission([
    PLATFORM_PERMISSIONS.BLOG_READ,
    PLATFORM_PERMISSIONS.BLOG_AUTHORS,
    PLATFORM_PERMISSIONS.BLOG_CREATE,
    PLATFORM_PERMISSIONS.BLOG_UPDATE,
  ]),
  validate({ query: blogListQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = blogListQuerySchema.parse(req.valid?.query);
    return AppResponse.ok(await service.listAuthors(q.page, q.limit, q.search)).send(res);
  }),
);
blogAdminRouter.post(
  '/authors',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_AUTHORS),
  validate({ body: service.authorSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.created(
      await service.saveAuthor(service.authorSchema.parse(req.valid?.body), actor(req).id),
    ).send(res),
  ),
);
blogAdminRouter.patch(
  '/authors/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_AUTHORS),
  validate({ body: service.authorSchema, params: blogIdSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await service.saveAuthor(
        service.authorSchema.parse(req.valid?.body),
        actor(req).id,
        blogIdSchema.parse(req.valid?.params).id,
      ),
    ).send(res),
  ),
);
blogAdminRouter.get(
  '/media',
  requirePlatformPermission([
    PLATFORM_PERMISSIONS.BLOG_READ,
    PLATFORM_PERMISSIONS.BLOG_MEDIA,
    PLATFORM_PERMISSIONS.BLOG_CREATE,
    PLATFORM_PERMISSIONS.BLOG_UPDATE,
  ]),
  validate({ query: blogListQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = blogListQuerySchema.parse(req.valid?.query);
    return AppResponse.ok(await service.listMedia(q.page, q.limit, q.search)).send(res);
  }),
);
blogAdminRouter.post(
  '/media/upload',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_MEDIA),
  validate({ body: service.uploadMediaSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.created(
      await service.requestMediaUpload(
        service.uploadMediaSchema.parse(req.valid?.body),
        actor(req).id,
      ),
    ).send(res),
  ),
);
blogAdminRouter.post(
  '/media/:id/confirm',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_MEDIA),
  validate({ params: blogIdSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await service.confirmMedia(blogIdSchema.parse(req.valid?.params).id, actor(req).id),
    ).send(res),
  ),
);
blogAdminRouter.get(
  '/media/:id/preview',
  requirePlatformPermission([
    PLATFORM_PERMISSIONS.BLOG_READ,
    PLATFORM_PERMISSIONS.BLOG_MEDIA,
    PLATFORM_PERMISSIONS.BLOG_CREATE,
    PLATFORM_PERMISSIONS.BLOG_UPDATE,
  ]),
  validate({ params: blogIdSchema }),
  asyncHandler(async (req, res) =>
    res.redirect(302, await service.mediaLocation(blogIdSchema.parse(req.valid?.params).id)),
  ),
);
blogAdminRouter.post(
  '/posts/:postId/duplicate',
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_CREATE),
  requirePlatformPermission(PLATFORM_PERMISSIONS.BLOG_READ),
  validate({ params: blogPostIdSchema, body: versionSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.created(
      await service.duplicatePost(
        blogPostIdSchema.parse(req.valid?.params).postId,
        versionSchema.parse(req.valid?.body).version,
        actor(req),
      ),
    ).send(res),
  ),
);
export const blogPublicRouter: Router = Router();
blogPublicRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  next();
});
blogPublicRouter.get(
  '/media/:id',
  validate({ params: blogIdSchema }),
  asyncHandler(async (req, res) => {
    const id = blogIdSchema.parse(req.valid?.params).id;
    await service.assertPublicMedia(id);
    res.set('Cache-Control', 'no-store');
    return res.redirect(302, await service.mediaLocation(id));
  }),
);

for (const kind of ['categories', 'tags'] as const) {
  blogPublicRouter.get(
    `/${kind}/:slug/posts`,
    validate({ params: blogSlugParamsSchema, query: blogListQuerySchema }),
    asyncHandler(async (req, res) => {
      const term = await service.resolveArchive(
        kind,
        blogSlugParamsSchema.parse(req.valid?.params).slug,
      );
      const q = blogListQuerySchema.parse(req.valid?.query);
      return AppResponse.ok({
        ...term,
        posts: term.redirect
          ? []
          : await service.listPosts(
              q.page,
              q.limit,
              q.search,
              true,
              kind === 'categories' ? { category: term.slug } : { tag: term.slug },
            ),
      }).send(res);
    }),
  );
}
blogPublicRouter.get(
  '/authors/:slug/posts',
  validate({ params: blogSlugParamsSchema, query: blogListQuerySchema }),
  asyncHandler(async (req, res) => {
    const author = await service.resolvePublicAuthor(
      blogSlugParamsSchema.parse(req.valid?.params).slug,
    );
    const q = blogListQuerySchema.parse(req.valid?.query);
    return AppResponse.ok({
      ...author,
      posts: author.redirect
        ? []
        : await service.listPosts(q.page, q.limit, q.search, true, { author: author.slug }),
    }).send(res);
  }),
);
blogPublicRouter.get(
  '/categories',
  asyncHandler(async (_req, res) => AppResponse.ok(await service.publicCategories()).send(res)),
);
blogPublicRouter.get(
  '/sitemap',
  asyncHandler(async (_req, res) => AppResponse.ok(await service.sitemapPosts()).send(res)),
);

blogPublicRouter.get(
  '/posts',
  validate({ query: blogListQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = blogListQuerySchema.parse(req.valid?.query);
    return AppResponse.ok(await service.listPosts(q.page, q.limit, q.search, true, q)).send(res);
  }),
);
blogPublicRouter.get(
  '/posts/:slug',
  validate({ params: blogSlugParamsSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await service.resolvePublicPost(blogSlugParamsSchema.parse(req.valid?.params).slug),
    ).send(res),
  ),
);
