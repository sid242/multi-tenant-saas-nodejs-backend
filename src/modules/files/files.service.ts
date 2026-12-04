import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { PresignedPost } from '@aws-sdk/s3-presigned-post';

import { logger } from '@/config/logger';
import { redis } from '@/config/redis';
import type {
  FileFolderRecord,
  FileRecord,
  FileShareRecord,
  FileVersionRecord,
} from '@/db/schema/index';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { tenantDb } from '@/db/tenancy/context';
import { validateOrgScope } from '@/db/tenancy/org-scope';
import { withPlatformTransaction, withTenantTransaction } from '@/db/tenancy/rls';
import { incrementFixedWindow } from '@/lib/cache';
import { AppError } from '@/lib/errors';
import { passwordHasher as bcrypt } from '@/lib/password-hasher';
import { createDownloadUrl, createUploadPost, deleteObject, headObject } from '@/lib/s3';
import { safeFilename } from '@/lib/utils';
import * as auditService from '@/modules/audit/audit.service';
import {
  ALLOWED_TYPES,
  type CreateFolderDto,
  type CreateShareDto,
  type ListFilesQueryDto,
  type RequestUploadDto,
  type UpdateFileDto,
  type UpdateFolderDto,
} from '@/modules/files/files.dto';
import * as fileRepo from '@/modules/files/files.repository';
import { fileQueue } from '@/queues/index';

import { enforceProposedFile, resolveFileOrgScope } from './files.policy';

export { ALLOWED_TYPES };

export interface RequestUploadResult {
  fileId: string;
  upload: PresignedPost;
}

export interface DownloadUrlResult {
  url: string;
  expiresInSeconds: number;
}

export interface PublicShareAccessResult {
  file: {
    id: string;
    filename: string;
    contentType: string;
    size: number | null;
    createdAt: Date;
  };
  downloadUrl: string;
  expiresInSeconds: number;
}

export interface ShareCreationResult {
  shareId: string;
  token: string;
  expiresAt: Date | null;
  maxDownloads: number | null;
}

async function getOwned(
  userId: string,
  id: string,
  tenantId?: string,
  includeDeleted = false,
): Promise<FileRecord> {
  const file = await fileRepo.findById(id, tenantId, includeDeleted);
  if (!file) {
    throw AppError.notFound('File not found');
  }

  if (file.tenantId && !tenantId) throw AppError.notFound('File not found');

  if (file.tenantId) {
    if (tenantId && file.tenantId !== tenantId) {
      throw AppError.notFound('File not found');
    }
    if (!tenantId && file.ownerId !== userId) {
      throw AppError.notFound('File not found');
    }
    return file;
  }

  if (file.ownerId !== userId) {
    throw AppError.notFound('File not found');
  }

  return file;
}

/** Step 1: client asks for permission to upload -> gets a short-lived presigned POST. */
export async function requestUpload(
  userId: string,
  dto: RequestUploadDto,
  tenantId?: string,
): Promise<RequestUploadResult> {
  if (!tenantId) {
    throw AppError.badRequest('Tenant context is required for file upload');
  }

  const fileId = randomUUID();
  const date = new Date();
  const yyyy = date.getUTCFullYear().toString();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const sanitized = safeFilename(dto.filename);
  const key = `private-files/staging/${tenantId}/${yyyy}/${mm}/${fileId}/${sanitized}`;

  if (dto.folderId) {
    const folder = await fileRepo.findFolderById(dto.folderId, tenantId);
    if (!folder) {
      throw AppError.badRequest('Target folder does not exist');
    }
  }

  const scope = await resolveFileOrgScope(tenantId, userId, dto, dto.folderId);
  await validateOrgScope(tenantId, scope, tenantDb());
  await enforceProposedFile({
    tenantId,
    ownerMemberId: await resolveActorMemberId(tenantId, userId, tenantDb()),
    folderId: dto.folderId,
    ...scope,
  });
  const file = await fileRepo.createFile({
    ...scope,
    id: fileId,
    key,
    filename: dto.filename,
    contentType: dto.contentType,
    folderId: dto.folderId ?? null,
    description: dto.description ?? null,
    tags: dto.tags ?? [],
    ownerId: userId,
    tenantId,
    scanStatus: 'PENDING',
    status: 'PENDING',
  });

  try {
    const upload = await createUploadPost({ key, contentType: dto.contentType });
    return { fileId: file.id, upload };
  } catch (uploadErr) {
    await fileRepo.deleteById(file.id, tenantId).catch(() => {});
    throw uploadErr;
  }
}

async function enqueueFileScan(file: FileRecord): Promise<void> {
  if (!file.tenantId) throw AppError.badRequest('Tenant context is required to scan files');
  await fileQueue.add(
    'process',
    { fileId: file.id, tenantId: file.tenantId, ownerId: file.ownerId, version: file.version },
    { jobId: `scan-${file.id}-${file.version}-${file.scannedAt?.getTime() ?? 0}` },
  );
}

function requireAvailableFile(file: FileRecord): void {
  if (file.deletedAt || file.status !== 'UPLOADED') throw AppError.notFound('File is unavailable');
  if (file.scanStatus === 'INFECTED') throw AppError.forbidden('File has been quarantined');
  if (file.scanStatus !== 'CLEAN') {
    throw new AppError(
      409,
      'The file is not available until scanning succeeds',
      'FILE_SCAN_REQUIRED',
    );
  }
}

/** Step 3: verify the uploaded object exists and queue background scanning. */
export async function confirmUpload(
  userId: string,
  id: string,
  tenantId?: string,
): Promise<FileRecord> {
  const file = await getOwned(userId, id, tenantId);
  if (file.status === 'UPLOADED') {
    if (file.scanStatus === 'PENDING') await enqueueFileScan(file);
    if (file.scanStatus !== 'FAILED') return file;

    const retry = await fileRepo.retryFailedFileScan(file);
    if (!retry) return getOwned(userId, id, tenantId);
    try {
      await enqueueFileScan(retry);
      return retry;
    } catch (error) {
      await fileRepo.completeFileScan(retry, 'FAILED');
      throw error;
    }
  }

  const head = await headObject(file.key).catch(() => null);
  if (!head) throw AppError.badRequest('Upload not found in storage yet');

  const resolvedTenantId = file.tenantId ?? tenantId;
  const updated = await fileRepo.updateStatusAndSize(
    id,
    {
      status: 'UPLOADED',
      size: head.ContentLength,
      etag: head.ETag?.replace(/"/g, ''),
    },
    resolvedTenantId,
  );
  if (!updated) throw AppError.notFound('File not found');

  try {
    await enqueueFileScan(updated);
  } catch (queueErr) {
    logger.error(
      { err: queueErr, fileId: id },
      'Failed to enqueue file processing job; reverting status to PENDING',
    );
    await fileRepo
      .updateStatusAndSize(id, { status: 'PENDING', size: null }, resolvedTenantId)
      .catch(() => {});
    throw AppError.internal('Failed to queue file processing, please retry');
  }
  return updated;
}

/**
 * Retrieves download url.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param disposition - Input parameter.
 */
export async function getDownloadUrl(
  userId: string,
  id: string,
  tenantId?: string,
  disposition: 'attachment' | 'inline' = 'attachment',
): Promise<DownloadUrlResult> {
  const file = await getOwned(userId, id, tenantId);
  requireAvailableFile(file);

  const url = await createDownloadUrl(file.key, 300, {
    filename: file.filename,
    contentType: file.contentType,
    disposition,
  });

  await fileRepo.incrementDownloadCount(file.id, tenantId).catch(() => {});

  return {
    url,
    expiresInSeconds: 300,
  };
}

/**
 * Lists files.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param query - Input parameter.
 */
export async function listFiles(
  userId: string,
  tenantId?: string,
  query?: ListFilesQueryDto,
): Promise<{ items: FileRecord[]; total: number }> {
  if (tenantId) {
    return fileRepo.findFiles({
      tenantId,
      folderId: query?.folderId,
      search: query?.search,
      tag: query?.tag,
      isDeleted: query?.isDeleted ?? false,
      scanStatus: query?.scanStatus,
      limit: query?.limit ?? 50,
      offset: query?.offset ?? 0,
    });
  }
  const items = await fileRepo.findByOwnerId(userId);
  return { items, total: items.length };
}

/**
 * Updates file.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param dto - Input parameter.
 */
export async function updateFile(
  userId: string,
  id: string,
  tenantId: string | undefined,
  dto: UpdateFileDto,
): Promise<FileRecord> {
  const existing = await getOwned(userId, id, tenantId);
  if (tenantId) await validateOrgScope(tenantId, dto, tenantDb());
  await enforceProposedFile({ ...existing, ...dto });
  if (dto.folderId) {
    const folder = await fileRepo.findFolderById(dto.folderId, tenantId!);
    if (!folder) throw AppError.badRequest('Target folder does not exist');
  }

  const updated = await fileRepo.updateFile(id, dto, tenantId);
  if (!updated) throw AppError.notFound('File not found');
  return updated;
}

/**
 * Deletes file.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param permanent - Input parameter.
 */
export async function deleteFile(
  userId: string,
  id: string,
  tenantId?: string,
  permanent = false,
): Promise<void> {
  const file = await getOwned(userId, id, tenantId, true);

  if (!permanent && !file.deletedAt) {
    await fileRepo.softDeleteFile(id, tenantId ?? file.tenantId);
    return;
  }

  // Hard delete: remove from storage & purge DB row
  try {
    await deleteObject(file.key);
  } catch (storageErr) {
    logger.warn(
      { err: storageErr, fileId: id, key: file.key },
      'Storage deletion warning during file removal; proceeding with DB deletion',
    );
  }
  await fileRepo.deleteById(id, tenantId);
}

/**
 * Handles restore file.
 * @param userId - Input parameter.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 */
export async function restoreFile(
  userId: string,
  id: string,
  tenantId: string,
): Promise<FileRecord> {
  const file = await getOwned(userId, id, tenantId, true);
  if (!file.deletedAt) {
    return file;
  }
  const restored = await fileRepo.restoreFile(id, tenantId);
  if (!restored) throw AppError.notFound('File not found in trash');
  return restored;
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

/**
 * Creates folder.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param dto - Input parameter.
 */
export async function createFolder(
  userId: string,
  tenantId: string,
  dto: CreateFolderDto,
): Promise<FileFolderRecord> {
  if (dto.parentId) {
    const parent = await fileRepo.findFolderById(dto.parentId, tenantId);
    if (!parent) throw AppError.badRequest('Parent folder not found');
  }
  const scope = await resolveFileOrgScope(tenantId, userId, dto, dto.parentId);
  await validateOrgScope(tenantId, scope, tenantDb());
  await enforceProposedFile({
    tenantId,
    createdByMemberId: await resolveActorMemberId(tenantId, userId, tenantDb()),
    ...scope,
  });
  return fileRepo.createFolder({
    ...scope,
    name: dto.name.trim(),
    parentId: dto.parentId ?? null,
    color: dto.color ?? null,
    tenantId,
    createdBy: userId,
  });
}

/**
 * Lists folders.
 * @param tenantId - Input parameter.
 * @param parentId - Input parameter.
 */
export async function listFolders(
  tenantId: string,
  parentId?: string | null,
): Promise<FileFolderRecord[]> {
  return fileRepo.findFoldersByTenantId(tenantId, parentId);
}

/**
 * Retrieves folder.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function getFolder(tenantId: string, id: string): Promise<FileFolderRecord> {
  const folder = await fileRepo.findFolderById(id, tenantId);
  if (!folder) throw AppError.notFound('Folder not found');
  return folder;
}

/**
 * Updates folder.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 * @param dto - Input parameter.
 */
export async function updateFolder(
  tenantId: string,
  id: string,
  dto: UpdateFolderDto,
): Promise<FileFolderRecord> {
  const existing = await getFolder(tenantId, id);
  await validateOrgScope(tenantId, dto, tenantDb());
  await enforceProposedFile({ ...existing, ...dto });
  if (dto.parentId !== undefined && dto.parentId !== null) {
    if (dto.parentId === id) throw AppError.badRequest('Folder cannot be parent of itself');
    const parent = await fileRepo.findFolderById(dto.parentId, tenantId);
    if (!parent) throw AppError.badRequest('Parent folder not found');

    // Prevent cycle: traverse up the parent chain to make sure id is not an ancestor of dto.parentId
    let curr: FileFolderRecord | null = parent;
    while (curr && curr.parentId) {
      if (curr.parentId === id) {
        throw AppError.badRequest('Cannot move a folder into one of its own subfolders');
      }
      curr = await fileRepo.findFolderById(curr.parentId, tenantId);
    }
  }
  const updated = await fileRepo.updateFolder(id, tenantId, dto);
  if (!updated) throw AppError.notFound('Folder not found');
  return updated;
}

/**
 * Deletes folder.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function deleteFolder(tenantId: string, id: string): Promise<void> {
  const folder = await fileRepo.findFolderById(id, tenantId);
  if (!folder) throw AppError.notFound('Folder not found');
  if (await fileRepo.folderHasChildren(tenantId, id))
    throw AppError.conflict('Move folder contents before deleting this folder');
  await fileRepo.deleteFolder(id, tenantId);
}

// ---------------------------------------------------------------------------
// Shares
// ---------------------------------------------------------------------------

/**
 * Creates share.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param fileId - Input parameter.
 * @param dto - Input parameter.
 */
export async function createShare(
  userId: string,
  tenantId: string,
  fileId: string,
  dto: CreateShareDto,
): Promise<ShareCreationResult> {
  const file = await getOwned(userId, fileId, tenantId);
  requireAvailableFile(file);

  const rawToken = randomBytes(32).toString('hex');
  const tokenHash = createHash('sha256').update(rawToken).digest('hex');

  let passwordHash: string | null = null;
  if (dto.password) {
    passwordHash = await bcrypt.hash(dto.password, 10);
  }

  let expiresAt: Date | null = null;
  if (dto.expiresInHours) {
    expiresAt = new Date(Date.now() + dto.expiresInHours * 3600 * 1000);
  }

  const share = await fileRepo.createShare({
    fileId: file.id,
    tenantId,
    tokenHash,
    passwordHash,
    maxDownloads: dto.maxDownloads ?? null,
    expiresAt,
    createdBy: userId,
  });

  return {
    shareId: share.id,
    token: rawToken,
    expiresAt: share.expiresAt,
    maxDownloads: share.maxDownloads,
  };
}

/**
 * Lists shares.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param fileId - Input parameter.
 */
export async function listShares(
  userId: string,
  tenantId: string,
  fileId: string,
): Promise<FileShareRecord[]> {
  await getOwned(userId, fileId, tenantId);
  return fileRepo.findSharesByFileId(fileId, tenantId);
}

/**
 * Revokes share.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param fileId - Input parameter.
 * @param shareId - Input parameter.
 */
export async function revokeShare(
  userId: string,
  tenantId: string,
  fileId: string,
  shareId: string,
): Promise<void> {
  await getOwned(userId, fileId, tenantId);
  await fileRepo.deleteShare(shareId, tenantId);
}

const SHARE_FAILURE_LOCK_THRESHOLD = 5;
const SHARE_FAILURE_LOCK_SECONDS = 15 * 60;

/**
 * Handles access share.
 * @param token - Input parameter.
 * @param password - Input parameter.
 */
export async function accessShare(
  token: string,
  password?: string,
): Promise<PublicShareAccessResult> {
  const tokenHash = createHash('sha256').update(token).digest('hex');
  const lockKey = `share:lock:${tokenHash}`;
  const failKey = `share:fail:${tokenHash}`;

  const isLocked = await redis.get(lockKey);
  if (isLocked) {
    throw AppError.notFound('Shared file link not found or expired');
  }

  const share = await withPlatformTransaction((tx) => fileRepo.findShareByTokenHash(tokenHash, tx));
  if (!share) {
    throw AppError.notFound('Shared file link not found or expired');
  }

  if (share.expiresAt && new Date() > share.expiresAt) {
    throw AppError.notFound('Shared file link not found or expired');
  }

  if (share.maxDownloads && share.downloadCount >= share.maxDownloads) {
    throw AppError.notFound('Shared file link not found or expired');
  }

  if (share.passwordHash) {
    if (!password) {
      throw AppError.unauthorized('Password required to access this file');
    }
    const valid = await bcrypt.compare(password, share.passwordHash);
    if (!valid) {
      const failures = await incrementFixedWindow(redis, failKey, SHARE_FAILURE_LOCK_SECONDS);
      if (failures >= SHARE_FAILURE_LOCK_THRESHOLD) {
        await redis.set(lockKey, '1', 'EX', SHARE_FAILURE_LOCK_SECONDS);
      }
      throw AppError.unauthorized('Invalid share credentials or expired link');
    }
    await redis.del(failKey);
  }

  requireAvailableFile(share.file);

  const reserved = await withTenantTransaction(share.tenantId, async (tx) => {
    const consumed = await fileRepo.consumeShareDownloadSlot(share.id, share.tenantId, tx);
    if (!consumed) {
      return null;
    }
    await fileRepo.incrementDownloadCount(share.file.id, share.tenantId, tx);
    await auditService.logSecurityEvent({
      tenantId: share.tenantId,
      action: 'FILE_SHARE.ACCESSED',
      entityType: 'FileShare',
      entityId: share.id,
      metadata: {
        fileId: share.file.id,
        downloadCount: consumed.downloadCount,
      },
    });
    return consumed;
  });

  if (!reserved) {
    throw AppError.notFound('Shared file link not found or expired');
  }

  const downloadUrl = await createDownloadUrl(share.file.key, 300, {
    filename: share.file.filename,
    disposition: 'attachment',
  });

  return {
    file: {
      id: share.file.id,
      filename: share.file.filename,
      contentType: share.file.contentType,
      size: share.file.size,
      createdAt: share.file.createdAt,
    },
    downloadUrl,
    expiresInSeconds: 300,
  };
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

/**
 * Lists versions.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param fileId - Input parameter.
 */
export async function listVersions(
  userId: string,
  tenantId: string,
  fileId: string,
): Promise<FileVersionRecord[]> {
  await getOwned(userId, fileId, tenantId);
  return fileRepo.findVersionsByFileId(fileId, tenantId);
}

/**
 * Handles restore version.
 * @param userId - Input parameter.
 * @param tenantId - Input parameter.
 * @param fileId - Input parameter.
 * @param versionNumber - Input parameter.
 */
export async function restoreVersion(
  userId: string,
  tenantId: string,
  fileId: string,
  versionNumber: number,
): Promise<FileRecord> {
  const file = await getOwned(userId, fileId, tenantId);
  const targetVer = await fileRepo.findVersion(fileId, versionNumber, tenantId);
  if (!targetVer) throw AppError.notFound(`Version ${versionNumber} not found`);

  // Snapshot current state as a new version history item
  await fileRepo.createVersion({
    fileId: file.id,
    tenantId,
    versionNumber: file.version,
    key: file.key,
    size: file.size,
    checksumSha256: file.checksumSha256,
    createdBy: userId,
  });

  // Roll file forward to target version content
  const updated = await fileRepo.updateFile(
    file.id,
    {
      key: targetVer.key,
      size: targetVer.size,
      checksumSha256: targetVer.checksumSha256,
      version: file.version + 1,
      scanStatus: 'PENDING',
    },
    tenantId,
  );
  if (!updated) throw AppError.notFound('Failed to restore version');
  await enqueueFileScan(updated);
  return updated;
}

// ---------------------------------------------------------------------------
// Storage Analytics
// ---------------------------------------------------------------------------

/**
 * Retrieves storage stats.
 * @param tenantId - Input parameter.
 */
export async function getStorageStats(tenantId: string) {
  return fileRepo.getTenantStorageStats(tenantId);
}
