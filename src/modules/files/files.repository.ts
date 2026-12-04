import {
  and,
  arrayContains,
  count,
  desc,
  eq,
  getTableColumns,
  ilike,
  isNotNull,
  isNull,
  sql,
} from 'drizzle-orm';

import type { DbExecutor } from '@/config/db';
import {
  fileFolders,
  files,
  fileShares,
  fileVersions,
  type FileFolderRecord,
  type FileRecord,
  type FileShareRecord,
  type FileVersionRecord,
  type NewFileFolderRecord,
  type NewFileRecord,
  type NewFileShareRecord,
  type NewFileVersionRecord,
} from '@/db/schema/index';
import { resolveActorMemberId } from '@/db/tenancy/actor-member';
import { assertTenantScope, tenantDb } from '@/db/tenancy/context';
import { escapeLike } from '@/lib/utils';

import { fileActionColumns, filePolicyWhere } from './files.policy';

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

/**
 * Finds by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param includeDeleted - Input parameter.
 * @param executor - Input parameter.
 */
export async function findById(
  id: string,
  tenantId?: string,
  includeDeleted = false,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord | null> {
  assertTenantScope(tenantId);
  const conditions = [eq(files.id, id)];
  if (tenantId) conditions.push((await filePolicyWhere(tenantId)) ?? sql`true`);
  if (tenantId) {
    conditions.push(eq(files.tenantId, tenantId));
  }
  if (!includeDeleted) {
    conditions.push(isNull(files.deletedAt));
  }
  const [file] = await executor
    .select()
    .from(files)
    .where(and(...conditions))
    .limit(1);
  return file ?? null;
}

/**
 * Creates file.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createFile(
  data: NewFileRecord,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord> {
  assertTenantScope(data.tenantId);
  const ownerMemberId = await resolveActorMemberId(data.tenantId, data.ownerId, executor);
  const [file] = await executor
    .insert(files)
    .values({ ...data, ownerMemberId })
    .returning();
  return file as FileRecord;
}

export interface UpdateStatusAndSizeOptions {
  status: 'PENDING' | 'UPLOADED';
  size?: number | null;
  checksumSha256?: string | null;
  etag?: string | null;
}

/**
 * Updates status and size.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateStatusAndSize(
  id: string,
  { status, size, checksumSha256, etag }: UpdateStatusAndSizeOptions,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord | null> {
  assertTenantScope(tenantId);
  const conditions = [eq(files.id, id)];
  if (tenantId) conditions.push((await filePolicyWhere(tenantId)) ?? sql`true`);
  if (tenantId) {
    conditions.push(eq(files.tenantId, tenantId));
  }
  const updatePayload: Partial<NewFileRecord> = { status, size, updatedAt: new Date() };
  if (checksumSha256 !== undefined) updatePayload.checksumSha256 = checksumSha256;
  if (etag !== undefined) updatePayload.etag = etag;

  const [updated] = await executor
    .update(files)
    .set(updatePayload)
    .where(and(...conditions))
    .returning();
  return updated ?? null;
}

export interface UpdateFileOptions {
  departmentId?: string | null;
  shiftId?: string | null;
  filename?: string;
  description?: string | null;
  tags?: string[];
  folderId?: string | null;
  visibility?: 'PRIVATE' | 'TENANT' | 'PUBLIC_LINK';
  scanStatus?: FileRecord['scanStatus'];
  scannedAt?: Date;
  version?: number;
  key?: string;
  size?: number | null;
  checksumSha256?: string | null;
}

/**
 * Updates file.
 * @param id - Input parameter.
 * @param data - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateFile(
  id: string,
  data: UpdateFileOptions,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord | null> {
  assertTenantScope(tenantId);
  const conditions = [eq(files.id, id)];
  if (tenantId) conditions.push((await filePolicyWhere(tenantId)) ?? sql`true`);
  if (tenantId) {
    conditions.push(eq(files.tenantId, tenantId));
  }
  const [updated] = await executor
    .update(files)
    .set({ ...data, updatedAt: new Date() })
    .where(and(...conditions))
    .returning();
  return updated ?? null;
}

/**
 * Handles retry failed file scan.
 * @param file - Input parameter.
 */
export async function retryFailedFileScan(file: FileRecord): Promise<FileRecord | null> {
  if (!file.tenantId) return null;
  assertTenantScope(file.tenantId);
  const [updated] = await tenantDb()
    .update(files)
    .set({ scanStatus: 'PENDING', updatedAt: new Date() })
    .where(
      and(
        eq(files.id, file.id),
        eq(files.tenantId, file.tenantId),
        eq(files.version, file.version),
        eq(files.status, 'UPLOADED'),
        eq(files.scanStatus, 'FAILED'),
        isNull(files.deletedAt),
      ),
    )
    .returning();
  return updated ?? null;
}

/**
 * Handles complete file scan.
 * @param file - Input parameter.
 * @param scanStatus - Input parameter.
 * @param verified - Input parameter.
 */
export async function completeFileScan(
  file: FileRecord,
  scanStatus: 'CLEAN' | 'INFECTED' | 'FAILED',
  verified?: { key: string; checksumSha256: string; size: number },
): Promise<boolean> {
  if (!file.tenantId) return false;
  assertTenantScope(file.tenantId);
  const now = new Date();
  const [updated] = await tenantDb()
    .update(files)
    .set({ ...verified, scanStatus, scannedAt: now, updatedAt: now })
    .where(
      and(
        eq(files.id, file.id),
        eq(files.tenantId, file.tenantId),
        eq(files.key, file.key),
        eq(files.version, file.version),
        eq(files.status, 'UPLOADED'),
        eq(files.scanStatus, 'PENDING'),
        isNull(files.deletedAt),
      ),
    )
    .returning({ id: files.id });
  return Boolean(updated);
}

/**
 * Handles increment download count.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function incrementDownloadCount(
  id: string,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<void> {
  assertTenantScope(tenantId);
  const conditions = [eq(files.id, id)];
  if (tenantId) {
    conditions.push(eq(files.tenantId, tenantId));
  }
  await executor
    .update(files)
    .set({
      downloadCount: sql`${files.downloadCount} + 1`,
      lastAccessedAt: new Date(),
    })
    .where(and(...conditions));
}

export interface ListFilesOptions {
  tenantId: string;
  folderId?: string | null;
  search?: string;
  tag?: string;
  isDeleted?: boolean;
  scanStatus?: FileRecord['scanStatus'];
  limit?: number;
  offset?: number;
}

/**
 * Finds files.
 * @param executor - Input parameter.
 */
export async function findFiles(
  {
    tenantId,
    folderId,
    search,
    tag,
    isDeleted = false,
    scanStatus,
    limit = 50,
    offset = 0,
  }: ListFilesOptions,
  executor: DbExecutor = tenantDb(),
): Promise<{ items: FileRecord[]; total: number }> {
  assertTenantScope(tenantId);
  const conditions = [
    eq(files.tenantId, tenantId),
    isDeleted ? isNotNull(files.deletedAt) : isNull(files.deletedAt),
    (await filePolicyWhere(tenantId)) ?? sql`true`,
  ];

  if (folderId !== undefined) {
    if (folderId === 'root' || folderId === null || folderId === 'null') {
      conditions.push(isNull(files.folderId));
    } else {
      conditions.push(eq(files.folderId, folderId));
    }
  }

  if (search?.trim()) {
    conditions.push(ilike(files.filename, `%${escapeLike(search.trim())}%`));
  }

  if (tag?.trim()) {
    conditions.push(arrayContains(files.tags, [tag.trim()]));
  }

  if (scanStatus) {
    conditions.push(eq(files.scanStatus, scanStatus));
  }

  const [totalRes] = await executor
    .select({ count: count() })
    .from(files)
    .where(and(...conditions));
  const total = Number(totalRes?.count ?? 0);

  const items = await executor
    .select({ ...getTableColumns(files), ...(await fileActionColumns(tenantId)) })
    .from(files)
    .where(and(...conditions))
    .orderBy(desc(files.createdAt))
    .limit(limit)
    .offset(offset);

  return { items, total };
}

/**
 * Finds by owner id.
 * @param ownerId - Input parameter.
 * @param limit - Input parameter.
 * @param executor - Input parameter.
 */
export async function findByOwnerId(
  ownerId: string,
  limit = 100,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord[]> {
  return executor
    .select()
    .from(files)
    .where(and(eq(files.ownerId, ownerId), isNull(files.tenantId), isNull(files.deletedAt)))
    .orderBy(desc(files.createdAt))
    .limit(limit);
}

/**
 * Finds all.
 * @param tenantId - Input parameter.
 * @param limit - Input parameter.
 * @param executor - Input parameter.
 */
export async function findAll(
  tenantId: string,
  limit = 100,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord[]> {
  assertTenantScope(tenantId);
  return executor
    .select()
    .from(files)
    .where(
      and(eq(files.tenantId, tenantId), isNull(files.deletedAt), await filePolicyWhere(tenantId)),
    )
    .orderBy(desc(files.createdAt))
    .limit(limit);
}

/**
 * Finds by tenant id.
 * @param tenantId - Input parameter.
 * @param limit - Input parameter.
 * @param executor - Input parameter.
 */
export async function findByTenantId(
  tenantId: string,
  limit = 100,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord[]> {
  assertTenantScope(tenantId);
  return executor
    .select()
    .from(files)
    .where(
      and(eq(files.tenantId, tenantId), isNull(files.deletedAt), await filePolicyWhere(tenantId)),
    )
    .orderBy(desc(files.createdAt))
    .limit(limit);
}

/**
 * Handles soft delete file.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param deletedByMemberId - Input parameter.
 * @param executor - Input parameter.
 */
export async function softDeleteFile(
  id: string,
  tenantId: string,
  deletedByMemberId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<boolean> {
  assertTenantScope(tenantId);
  const [updated] = await executor
    .update(files)
    .set({
      isDeleted: true,
      deletedAt: new Date(),
      deletedByMemberId: deletedByMemberId ?? null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(files.id, id),
        eq(files.tenantId, tenantId),
        isNull(files.deletedAt),
        await filePolicyWhere(tenantId),
      ),
    )
    .returning();
  return !!updated;
}

/**
 * Handles restore file.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function restoreFile(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileRecord | null> {
  assertTenantScope(tenantId);
  const [restored] = await executor
    .update(files)
    .set({
      isDeleted: false,
      deletedAt: null,
      deletedByMemberId: null,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(files.id, id),
        eq(files.tenantId, tenantId),
        isNotNull(files.deletedAt),
        await filePolicyWhere(tenantId),
      ),
    )
    .returning();
  return restored ?? null;
}

/**
 * Deletes by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteById(
  id: string,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<void> {
  assertTenantScope(tenantId);
  const conditions = [eq(files.id, id)];
  if (tenantId) conditions.push((await filePolicyWhere(tenantId)) ?? sql`true`);
  if (tenantId) {
    conditions.push(eq(files.tenantId, tenantId));
  }
  await executor.delete(files).where(and(...conditions));
}

/**
 * Handles reassign owner files.
 * @param tenantId - Input parameter.
 * @param oldOwnerId - Input parameter.
 * @param newOwnerId - Input parameter.
 * @param executor - Input parameter.
 */
export async function reassignOwnerFiles(
  tenantId: string,
  oldOwnerId: string,
  newOwnerId: string,
  executor: DbExecutor = tenantDb(),
): Promise<number> {
  assertTenantScope(tenantId);
  const result = await executor
    .update(files)
    .set({
      ownerId: newOwnerId,
      ownerMemberId: await resolveActorMemberId(tenantId, newOwnerId, executor),
    })
    .where(and(eq(files.tenantId, tenantId), eq(files.ownerId, oldOwnerId)))
    .returning({ id: files.id });
  return result?.length ?? 0;
}

// ---------------------------------------------------------------------------
// Folders
// ---------------------------------------------------------------------------

/**
 * Creates folder.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createFolder(
  data: NewFileFolderRecord,
  executor: DbExecutor = tenantDb(),
): Promise<FileFolderRecord> {
  assertTenantScope(data.tenantId);
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdBy, executor);
  const [folder] = await executor
    .insert(fileFolders)
    .values({ ...data, createdByMemberId })
    .returning();
  return folder as FileFolderRecord;
}

/**
 * Finds folders by tenant id.
 * @param tenantId - Input parameter.
 * @param parentId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findFoldersByTenantId(
  tenantId: string,
  parentId?: string | null,
  executor: DbExecutor = tenantDb(),
): Promise<FileFolderRecord[]> {
  assertTenantScope(tenantId);
  const conditions = [eq(fileFolders.tenantId, tenantId)];
  conditions.push((await filePolicyWhere(tenantId, true)) ?? sql`true`);
  if (parentId !== undefined) {
    if (parentId === null || parentId === 'root' || parentId === 'null') {
      conditions.push(isNull(fileFolders.parentId));
    } else {
      conditions.push(eq(fileFolders.parentId, parentId));
    }
  }
  return executor
    .select({ ...getTableColumns(fileFolders), ...(await fileActionColumns(tenantId, true)) })
    .from(fileFolders)
    .where(and(...conditions))
    .orderBy(fileFolders.name);
}

/**
 * Finds folder by id.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findFolderById(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileFolderRecord | null> {
  assertTenantScope(tenantId);
  const [folder] = await executor
    .select()
    .from(fileFolders)
    .where(
      and(
        eq(fileFolders.id, id),
        eq(fileFolders.tenantId, tenantId),
        await filePolicyWhere(tenantId, true),
      ),
    )
    .limit(1);
  return folder ?? null;
}

/**
 * Updates folder.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function updateFolder(
  id: string,
  tenantId: string,
  data: {
    name?: string;
    parentId?: string | null;
    color?: string | null;
    departmentId?: string | null;
    shiftId?: string | null;
  },
  executor: DbExecutor = tenantDb(),
): Promise<FileFolderRecord | null> {
  assertTenantScope(tenantId);
  const [updated] = await executor
    .update(fileFolders)
    .set({ ...data, updatedAt: new Date() })
    .where(
      and(
        eq(fileFolders.id, id),
        eq(fileFolders.tenantId, tenantId),
        await filePolicyWhere(tenantId, true),
      ),
    )
    .returning();
  return updated ?? null;
}

/**
 * Deletes folder.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteFolder(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<void> {
  assertTenantScope(tenantId);
  await executor
    .delete(fileFolders)
    .where(
      and(
        eq(fileFolders.id, id),
        eq(fileFolders.tenantId, tenantId),
        await filePolicyWhere(tenantId, true),
      ),
    );
}

// ---------------------------------------------------------------------------
// Shares
// ---------------------------------------------------------------------------

/**
 * Creates share.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createShare(
  data: NewFileShareRecord,
  executor: DbExecutor = tenantDb(),
): Promise<FileShareRecord> {
  assertTenantScope(data.tenantId);
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdBy, executor);
  const [share] = await executor
    .insert(fileShares)
    .values({ ...data, createdByMemberId })
    .returning();
  return share as FileShareRecord;
}

/**
 * Handles folder has children.
 * @param tenantId - Input parameter.
 * @param id - Input parameter.
 */
export async function folderHasChildren(tenantId: string, id: string): Promise<boolean> {
  const executor = tenantDb();
  const [childFolder] = await executor
    .select({ id: fileFolders.id })
    .from(fileFolders)
    .where(and(eq(fileFolders.tenantId, tenantId), eq(fileFolders.parentId, id)))
    .limit(1);
  const [childFile] = await executor
    .select({ id: files.id })
    .from(files)
    .where(and(eq(files.tenantId, tenantId), eq(files.folderId, id)))
    .limit(1);
  return Boolean(childFolder || childFile);
}

/**
 * Finds share by token hash.
 * @param tokenHash - Input parameter.
 * @param executor - Input parameter.
 */
export async function findShareByTokenHash(
  tokenHash: string,
  executor: DbExecutor = tenantDb(),
): Promise<(FileShareRecord & { file: FileRecord }) | null> {
  const [row] = await executor
    .select({
      share: fileShares,
      file: files,
    })
    .from(fileShares)
    .innerJoin(files, eq(fileShares.fileId, files.id))
    .where(eq(fileShares.tokenHash, tokenHash))
    .limit(1);

  if (!row) return null;
  return { ...row.share, file: row.file };
}

/**
 * Finds shares by file id.
 * @param fileId - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findSharesByFileId(
  fileId: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileShareRecord[]> {
  assertTenantScope(tenantId);
  return executor
    .select()
    .from(fileShares)
    .where(and(eq(fileShares.fileId, fileId), eq(fileShares.tenantId, tenantId)))
    .orderBy(desc(fileShares.createdAt));
}

/**
 * Deletes share.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function deleteShare(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<void> {
  assertTenantScope(tenantId);
  await executor
    .delete(fileShares)
    .where(and(eq(fileShares.id, id), eq(fileShares.tenantId, tenantId)));
}

/**
 * Handles increment share download count.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function incrementShareDownloadCount(
  id: string,
  tenantId?: string,
  executor: DbExecutor = tenantDb(),
): Promise<void> {
  assertTenantScope(tenantId);
  const conditions = [eq(fileShares.id, id)];
  if (tenantId) {
    conditions.push(eq(fileShares.tenantId, tenantId));
  }
  await executor
    .update(fileShares)
    .set({ downloadCount: sql`${fileShares.downloadCount} + 1` })
    .where(and(...conditions));
}

/**
 * Handles consume share download slot.
 * @param id - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function consumeShareDownloadSlot(
  id: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileShareRecord | null> {
  assertTenantScope(tenantId);
  const [updated] = await executor
    .update(fileShares)
    .set({ downloadCount: sql`${fileShares.downloadCount} + 1` })
    .where(
      and(
        eq(fileShares.id, id),
        eq(fileShares.tenantId, tenantId),
        sql`(${fileShares.maxDownloads} IS NULL OR ${fileShares.downloadCount} < ${fileShares.maxDownloads})`,
        sql`(${fileShares.expiresAt} IS NULL OR ${fileShares.expiresAt} > NOW())`,
      ),
    )
    .returning();
  return updated ?? null;
}

// ---------------------------------------------------------------------------
// Versions
// ---------------------------------------------------------------------------

/**
 * Creates version.
 * @param data - Input parameter.
 * @param executor - Input parameter.
 */
export async function createVersion(
  data: NewFileVersionRecord,
  executor: DbExecutor = tenantDb(),
): Promise<FileVersionRecord> {
  assertTenantScope(data.tenantId);
  const createdByMemberId = await resolveActorMemberId(data.tenantId, data.createdBy, executor);
  const [ver] = await executor
    .insert(fileVersions)
    .values({ ...data, createdByMemberId })
    .returning();
  return ver as FileVersionRecord;
}

/**
 * Finds versions by file id.
 * @param fileId - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findVersionsByFileId(
  fileId: string,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileVersionRecord[]> {
  assertTenantScope(tenantId);
  return executor
    .select()
    .from(fileVersions)
    .where(and(eq(fileVersions.fileId, fileId), eq(fileVersions.tenantId, tenantId)))
    .orderBy(desc(fileVersions.versionNumber));
}

/**
 * Finds version.
 * @param fileId - Input parameter.
 * @param versionNumber - Input parameter.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function findVersion(
  fileId: string,
  versionNumber: number,
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<FileVersionRecord | null> {
  assertTenantScope(tenantId);
  const [ver] = await executor
    .select()
    .from(fileVersions)
    .where(
      and(
        eq(fileVersions.fileId, fileId),
        eq(fileVersions.versionNumber, versionNumber),
        eq(fileVersions.tenantId, tenantId),
      ),
    )
    .limit(1);
  return ver ?? null;
}

// ---------------------------------------------------------------------------
// Storage Analytics
// ---------------------------------------------------------------------------

export interface TenantStorageStats {
  totalBytes: number;
  totalFiles: number;
  deletedFiles: number;
  categoryBreakdown: {
    category: string;
    bytes: number;
    count: number;
  }[];
}

/**
 * Retrieves tenant storage stats.
 * @param tenantId - Input parameter.
 * @param executor - Input parameter.
 */
export async function getTenantStorageStats(
  tenantId: string,
  executor: DbExecutor = tenantDb(),
): Promise<TenantStorageStats> {
  assertTenantScope(tenantId);
  const fileRows = await executor
    .select({
      size: files.size,
      contentType: files.contentType,
      isDeleted: sql<boolean>`${files.deletedAt} IS NOT NULL`,
    })
    .from(files)
    .where(and(eq(files.tenantId, tenantId), await filePolicyWhere(tenantId)));

  let totalBytes = 0;
  let totalFiles = 0;
  let deletedFiles = 0;
  const categories: Record<string, { bytes: number; count: number }> = {
    images: { bytes: 0, count: 0 },
    documents: { bytes: 0, count: 0 },
    archives: { bytes: 0, count: 0 },
    other: { bytes: 0, count: 0 },
  };

  for (const r of fileRows) {
    if (r.isDeleted) {
      deletedFiles++;
      continue;
    }
    const bytes = Number(r.size ?? 0);
    totalBytes += bytes;
    totalFiles++;

    const ct = (r.contentType || '').toLowerCase();
    let cat = 'other';
    if (ct.startsWith('image/')) cat = 'images';
    else if (
      ct.includes('pdf') ||
      ct.includes('word') ||
      ct.includes('sheet') ||
      ct.includes('text')
    )
      cat = 'documents';
    else if (ct.includes('zip') || ct.includes('tar') || ct.includes('compressed'))
      cat = 'archives';

    categories[cat]!.bytes += bytes;
    categories[cat]!.count += 1;
  }

  const categoryBreakdown = Object.entries(categories).map(([category, stats]) => ({
    category,
    bytes: stats.bytes,
    count: stats.count,
  }));

  return { totalBytes, totalFiles, deletedFiles, categoryBreakdown };
}
