import type { Request } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';

import {
  blogListQuerySchema,
  blogPostIdSchema,
  createBlogPostSchema,
  updateBlogPostSchema,
} from './blog.dto';
import * as service from './blog.service';

export function requestActor(req: Request) {
  if (!req.staff) throw AppError.unauthorized();
  return { id: req.staff.id, requestId: req.id === undefined ? undefined : String(req.id) };
}
export const listPosts = asyncHandler(async (req, res) => {
  const q = blogListQuerySchema.parse(req.valid?.query);
  return AppResponse.ok(await service.listPosts(q.page, q.limit, q.search, false, q)).send(res);
});
export const createPost = asyncHandler(async (req, res) =>
  AppResponse.created(
    await service.createDraft(createBlogPostSchema.parse(req.valid?.body), requestActor(req)),
  ).send(res),
);
export const getPost = asyncHandler(async (req, res) =>
  AppResponse.ok(await service.getAdminPost(blogPostIdSchema.parse(req.valid?.params).postId)).send(
    res,
  ),
);
export const updatePost = asyncHandler(async (req, res) =>
  AppResponse.ok(
    await service.updatePost(
      blogPostIdSchema.parse(req.valid?.params).postId,
      updateBlogPostSchema.parse(req.valid?.body),
      requestActor(req),
    ),
  ).send(res),
);
