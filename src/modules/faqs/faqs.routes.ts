import { Router, type Request } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import { requirePlatformAuth, requirePlatformPermission } from '@/middleware/platform';
import { validate } from '@/middleware/validate';
import { PLATFORM_PERMISSIONS } from '@/modules/platform/platform.permissions';

import {
  createFaqSchema,
  faqAdminListQuerySchema,
  faqGroupSchema,
  faqIdParamsSchema,
  faqPublicQuerySchema,
  faqVersionSchema,
  reorderFaqsSchema,
  updateFaqSchema,
} from './faqs.dto';
import * as repo from './faqs.repository';

function actor(req: Request) {
  if (!req.staff) throw AppError.unauthorized();
  return { id: req.staff.id, requestId: req.id === undefined ? undefined : String(req.id) };
}

export const faqAdminRouter: Router = Router();
faqAdminRouter.use(requirePlatformAuth);
faqAdminRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  res.set('X-Robots-Tag', 'noindex');
  next();
});

faqAdminRouter.get(
  '/',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_READ),
  validate({ query: faqAdminListQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = faqAdminListQuerySchema.parse(req.valid?.query);
    return AppResponse.ok(await repo.listAdminFaqs(q)).send(res);
  }),
);

faqAdminRouter.get(
  '/groups',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_READ),
  asyncHandler(async (_req, res) => AppResponse.ok(await repo.listFaqGroups()).send(res)),
);

faqAdminRouter.post(
  '/groups',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_UPDATE),
  validate({ body: faqGroupSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.created(
      await repo.saveFaqGroup(faqGroupSchema.parse(req.valid?.body), actor(req)),
    ).send(res),
  ),
);

faqAdminRouter.post(
  '/',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_CREATE),
  validate({ body: createFaqSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.created(
      await repo.createFaq(createFaqSchema.parse(req.valid?.body), actor(req)),
    ).send(res),
  ),
);

faqAdminRouter.patch(
  '/reorder',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_UPDATE),
  validate({ body: reorderFaqsSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await repo.reorderFaqs(reorderFaqsSchema.parse(req.valid?.body).orderedIds, actor(req)),
    ).send(res),
  ),
);

faqAdminRouter.patch(
  '/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_UPDATE),
  validate({ params: faqIdParamsSchema, body: updateFaqSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await repo.updateFaq(
        faqIdParamsSchema.parse(req.valid?.params).id,
        updateFaqSchema.parse(req.valid?.body),
        actor(req),
      ),
    ).send(res),
  ),
);

for (const [action, status] of [
  ['publish', 'published'],
  ['unpublish', 'draft'],
  ['archive', 'archived'],
] as const) {
  faqAdminRouter.post(
    `/:id/${action}`,
    requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_PUBLISH),
    validate({ params: faqIdParamsSchema, body: faqVersionSchema }),
    asyncHandler(async (req, res) =>
      AppResponse.ok(
        await repo.changeFaqStatus(
          faqIdParamsSchema.parse(req.valid?.params).id,
          faqVersionSchema.parse(req.valid?.body).version,
          status,
          actor(req),
        ),
      ).send(res),
    ),
  );
}

faqAdminRouter.delete(
  '/:id',
  requirePlatformPermission(PLATFORM_PERMISSIONS.FAQ_PUBLISH),
  validate({ params: faqIdParamsSchema }),
  asyncHandler(async (req, res) =>
    AppResponse.ok(
      await repo.deleteFaq(faqIdParamsSchema.parse(req.valid?.params).id, actor(req)),
    ).send(res),
  ),
);

export const faqPublicRouter: Router = Router();
faqPublicRouter.use((_req, res, next) => {
  res.set('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
  next();
});

faqPublicRouter.get(
  '/',
  validate({ query: faqPublicQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = faqPublicQuerySchema.parse(req.valid?.query);
    return AppResponse.ok(await repo.listPublicFaqs(q.surface, q.locale)).send(res);
  }),
);
