import { Router, type Request, type Response } from 'express';
import { z } from 'zod';

import { asyncHandler } from '@/lib/async-handler';
import { AppResponse } from '@/lib/responses';
import { requireApiKey, requireApiKeyScope } from '@/modules/access/guards/api-key';

import { listPublicApiFiles, listPublicApiMembers } from './public-api.service';

const pagination = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const router: Router = Router();

// Enforce API key authentication across all /v1 routes
router.use(requireApiKey);

/**
 * GET /v1/me
 * Returns the authenticated workspace and API key identity.
 */
router.get(
  '/me',
  asyncHandler(async (req: Request, res: Response) => {
    return AppResponse.ok({
      tenant: req.tenant,
      apiKey: {
        id: req.apiKey?.id,
        name: req.apiKey?.name,
        prefix: req.apiKey?.prefix,
        scopes: req.apiKey?.scopes,
      },
    }).send(res);
  }),
);

/**
 * GET /v1/members
 * Lists active workspace team members.
 */
router.get(
  '/members',
  requireApiKeyScope('members:read'),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = req.tenant!.id;
    const members = await listPublicApiMembers(tenantId);
    return AppResponse.ok(members).send(res);
  }),
);

/**
 * GET /v1/files
 * Lists uploaded workspace files.
 */
router.get(
  '/files',
  requireApiKeyScope('files:read'),
  asyncHandler(async (req: Request, res: Response) => {
    const tenantId = req.tenant!.id;
    const { page, limit } = pagination.parse(req.query);
    const result = await listPublicApiFiles(tenantId, page, limit);

    return AppResponse.ok(result.items, undefined, {
      total: result.total,
      page,
      limit,
    }).send(res);
  }),
);

export default router;
