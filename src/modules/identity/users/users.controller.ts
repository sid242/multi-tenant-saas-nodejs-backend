import type { Request, Response } from 'express';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import * as service from '@/modules/identity/users/users.service';

import type {
  AvatarUploadUrlDto,
  ConfirmEmailChangeDto,
  GenerateActivationLinkDto,
  ListLoginHistoryQueryDto,
  ListUsersQueryDto,
  RequestEmailChangeDto,
  UpdateMeDto,
  UpdateUserStatusDto,
} from './users.dto';

export const getMe = asyncHandler(async (req: Request, res: Response) => {
  const user = await service.getMe(req.user!.id);
  const support = req.supportSession;
  AppResponse.ok(
    support
      ? {
          ...user,
          support: {
            id: support.id,
            tenantSlug: req.tenant?.slug,
            scope: support.scope,
            expiresAt: support.expiresAt,
          },
        }
      : user,
  ).send(res);
});

export const updateMe = asyncHandler(async (req: Request, res: Response) => {
  const user = await service.updateMe(req.user!.id, req.valid?.body as UpdateMeDto);
  AppResponse.ok(user, 'Profile updated').send(res);
});

export const getLoginHistory = asyncHandler(async (req: Request, res: Response) => {
  const history = await service.getLoginHistory(
    req.user!.id,
    req.valid?.query as ListLoginHistoryQueryDto,
  );
  AppResponse.ok(history).send(res);
});

export const listUsers = asyncHandler(async (req: Request, res: Response) => {
  const data = await service.listUsers(req.valid?.query as ListUsersQueryDto);
  AppResponse.ok(data).send(res);
});

export const getUser = asyncHandler(async (req: Request, res: Response) => {
  const user = await service.getUserById(String(req.params.userId));
  AppResponse.ok(user).send(res);
});

export const updateUserStatus = asyncHandler(async (req: Request, res: Response) => {
  const { status } = req.valid!.body as UpdateUserStatusDto;
  const user = await service.updateUserStatus(String(req.params.userId), status);
  AppResponse.ok(user, 'User status updated successfully').send(res);
});

export const generateActivationLink = asyncHandler(async (req: Request, res: Response) => {
  const { sendEmail } = (req.valid?.body ?? {}) as GenerateActivationLinkDto;
  const result = await service.generateUserActivationMagicLink(
    req.staff!.id,
    String(req.params.userId),
    Boolean(sendEmail),
    req.id ? String(req.id) : undefined,
  );
  AppResponse.ok(result, 'Activation magic link generated').send(res);
});

export const getAvatarUploadUrl = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.getAvatarUploadUrl(
    req.user!.id,
    req.valid?.body as AvatarUploadUrlDto,
  );
  AppResponse.ok(result, 'Avatar upload URL generated').send(res);
});

export const getMemberships = asyncHandler(async (req: Request, res: Response) => {
  const memberships = await service.getMemberships(req.user!.id);
  AppResponse.ok(memberships).send(res);
});

export const requestEmailChange = asyncHandler(async (req: Request, res: Response) => {
  const { newEmail } = req.valid!.body as RequestEmailChangeDto;
  const result = await service.requestEmailChange(req.user!.id, newEmail);
  AppResponse.ok(result, result.message).send(res);
});

export const confirmEmailChange = asyncHandler(async (req: Request, res: Response) => {
  const { token } = req.valid!.body as ConfirmEmailChangeDto;
  const result = await service.confirmEmailChange(req.user!.id, token);
  AppResponse.ok(result, result.message).send(res);
});
