import type { Request, Response } from 'express';
import { z } from 'zod';

import { env } from '@/config/env';
import { cacheRedis, createRedis } from '@/config/redis';
import { asyncHandler } from '@/lib/async-handler';
import { authorizationCacheKey } from '@/lib/authorization-cache';
import { AppError } from '@/lib/errors';
import { AppResponse } from '@/lib/responses';
import { assertResourcePolicyGranted } from '@/modules/access/pbac/context/pbac.resource-scope';
import * as service from '@/modules/files/files.service';
import { findTenantById, findTenantMember } from '@/modules/tenants/tenants.repository';

import type {
  CreateFolderDto,
  CreateShareDto,
  FileAndShareIdParamDto,
  FileIdParamDto,
  FolderIdParamDto,
  ListFilesQueryDto,
  RequestUploadDto,
  RestoreVersionDto,
  ShareTokenParamDto,
  UpdateFileDto,
  UpdateFolderDto,
} from './files.dto';
import { bindFilePolicy, filePolicyColumns } from './files.policy';
import * as fileRepo from './files.repository';

export const listFiles = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.listFiles(
    req.user!.id,
    req.tenant?.id,
    req.valid?.query as ListFilesQueryDto,
  );
  AppResponse.ok(result).send(res);
});

export const requestUpload = asyncHandler(async (req: Request, res: Response) => {
  const result = await service.requestUpload(
    req.user!.id,
    req.valid?.body as RequestUploadDto,
    req.tenant?.id,
  );
  AppResponse.created(result, 'Upload requested').send(res);
});

export const confirmUpload = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as FileIdParamDto;
  const result = await service.confirmUpload(req.user!.id, id, req.tenant?.id);
  AppResponse.ok(result, 'Upload confirmed').send(res);
});

export const getDownloadUrl = asyncHandler(async (req: Request, res: Response) => {
  const disposition = req.query.disposition === 'inline' ? 'inline' : 'attachment';
  const params = req.valid?.params as Partial<FileIdParamDto> | undefined;
  const result = await service.getDownloadUrl(
    req.user!.id,
    params?.id ?? String(req.params.id),
    req.tenant?.id,
    disposition,
  );
  AppResponse.ok(result).send(res);
});

export const updateFile = asyncHandler(async (req: Request, res: Response) => {
  const { id } = req.valid!.params as FileIdParamDto;
  const result = await service.updateFile(
    req.user!.id,
    id,
    req.tenant?.id,
    req.valid?.body as UpdateFileDto,
  );
  AppResponse.ok(result, 'File updated').send(res);
});

export const deleteFile = asyncHandler(async (req: Request, res: Response) => {
  const permanent = req.query.permanent === 'true';
  const { id } = req.valid!.params as FileIdParamDto;
  await service.deleteFile(req.user!.id, id, req.tenant?.id, permanent);
  res.status(204).end();
});

export const restoreFile = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FileIdParamDto;
  const result = await service.restoreFile(req.user!.id, id, req.tenant.id);
  AppResponse.ok(result, 'File restored').send(res);
});

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

export const listFolders = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const parentId = typeof req.query.parentId === 'string' ? req.query.parentId : undefined;
  const folders = await service.listFolders(req.tenant.id, parentId);
  AppResponse.ok(folders).send(res);
});

export const createFolder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const folder = await service.createFolder(
    req.user!.id,
    req.tenant.id,
    req.valid?.body as CreateFolderDto,
  );
  AppResponse.created(folder, 'Folder created').send(res);
});

export const getFolder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FolderIdParamDto;
  const folder = await service.getFolder(req.tenant.id, id);
  AppResponse.ok(folder).send(res);
});

export const updateFolder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FolderIdParamDto;
  const folder = await service.updateFolder(req.tenant.id, id, req.valid?.body as UpdateFolderDto);
  AppResponse.ok(folder, 'Folder updated').send(res);
});

export const deleteFolder = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FolderIdParamDto;
  await service.deleteFolder(req.tenant.id, id);
  res.status(204).end();
});

// ---------------------------------------------------------------------------
// Shares
// ---------------------------------------------------------------------------

export const createShare = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FileIdParamDto;
  const share = await service.createShare(
    req.user!.id,
    req.tenant.id,
    id,
    req.valid?.body as CreateShareDto,
  );
  AppResponse.created(share, 'Share link created').send(res);
});

export const listShares = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FileIdParamDto;
  const shares = await service.listShares(req.user!.id, req.tenant.id, id);
  AppResponse.ok(shares).send(res);
});

export const revokeShare = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const params = req.valid?.params as Partial<FileAndShareIdParamDto> | undefined;
  const fileId = params?.id ?? String(req.params.id);
  const shareId = params?.shareId ?? String(req.params.shareId);
  await service.revokeShare(req.user!.id, req.tenant.id, fileId, shareId);
  res.status(204).end();
});

export const accessShare = asyncHandler(async (req: Request, res: Response) => {
  const { token } = req.valid!.params as ShareTokenParamDto;
  const result = await service.accessShare(token, req.body?.password);
  AppResponse.ok(result).send(res);
});

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

export const listVersions = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FileIdParamDto;
  const versions = await service.listVersions(req.user!.id, req.tenant.id, id);
  AppResponse.ok(versions).send(res);
});

export const restoreVersion = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const { id } = req.valid!.params as FileIdParamDto;
  const { versionNumber } = req.valid!.body as RestoreVersionDto;
  const result = await service.restoreVersion(req.user!.id, req.tenant.id, id, versionNumber);
  AppResponse.ok(result, 'Version restored').send(res);
});

// ---------------------------------------------------------------------------
// Storage Analytics
// ---------------------------------------------------------------------------

export const getStorageStats = asyncHandler(async (req: Request, res: Response) => {
  if (!req.tenant?.id) throw AppError.badRequest('Tenant context required');
  const stats = await service.getStorageStats(req.tenant.id);
  AppResponse.ok(stats).send(res);
});

// ---------------------------------------------------------------------------
// Realtime SSE
// ---------------------------------------------------------------------------

export const streamEvents = asyncHandler(async (req: Request, res: Response) => {
  const userId = req.user?.id;
  const tenantId = req.tenant?.id;
  if (!userId || !tenantId) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required' } });
    return;
  }
  if (req.isSupportSession) {
    res
      .status(403)
      .json({ error: { code: 'FORBIDDEN', message: 'File streams require a workspace member' } });
    return;
  }

  await assertResourcePolicyGranted(tenantId, 'files', filePolicyColumns(false), 'read');
  const authorizationVersion = await authorizationCacheKey(tenantId, 'file-stream');
  const actorVersion = await cacheRedis.get(`pbac:actor_ver:${tenantId}`);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write(':connected\n\n');

  const subClient = createRedis(`sse-sub-${userId}`, { url: env.SOCKET_REDIS_URL });
  const channel = `sse:workspace-user:${tenantId}:${userId}`;

  void subClient.subscribe(channel).catch(() => res.end());

  const eventSchema = z.discriminatedUnion('event', [
    z.object({ event: z.literal('workspace:revoked'), payload: z.unknown().optional() }),
    z.object({
      event: z.literal('file:processed'),
      payload: z.object({
        fileId: z.string().uuid(),
        scanStatus: z.enum(['PENDING', 'CLEAN', 'INFECTED', 'SKIPPED', 'FAILED']),
      }),
    }),
  ]);
  const forward = bindFilePolicy(async (msg: string) => {
    if (res.writableEnded) return;
    const parsed = eventSchema.safeParse(JSON.parse(msg));
    if (!parsed.success) return;
    if (
      parsed.data.event === 'workspace:revoked' ||
      authorizationVersion !== (await authorizationCacheKey(tenantId, 'file-stream')) ||
      actorVersion !== (await cacheRedis.get(`pbac:actor_ver:${tenantId}`))
    ) {
      res.end();
      return;
    }
    if (parsed.data.event !== 'file:processed' || !parsed.data.payload) return;
    if (!(await fileRepo.findById(parsed.data.payload.fileId, tenantId))) return;
    res.write(`event: file:processed\ndata: ${JSON.stringify(parsed.data.payload)}\n\n`);
  });
  subClient.on('message', (chan, msg) => {
    if (chan === channel) void forward(msg).catch(() => res.end());
  });

  const keepAliveInterval = setInterval(() => {
    void Promise.all([findTenantById(tenantId), findTenantMember(tenantId, userId)])
      .then(([tenant, member]) => {
        if (res.writableEnded) return;
        if (
          !tenant ||
          tenant.deletedAt ||
          !['ACTIVE', 'TRIALING'].includes(tenant.status) ||
          member?.status !== 'ACTIVE'
        ) {
          res.end();
          return;
        }
        res.write(':ping\n\n');
      })
      .catch(() => res.end());
  }, 25_000);

  res.on('close', () => {
    clearInterval(keepAliveInterval);
    subClient.disconnect();
  });
});
