import { getTableColumns, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import type { RequestHandler } from 'express';
import { z } from 'zod';

import { fileFolders, files } from '@/db/schema';
import { tenantDb } from '@/db/tenancy/context';
import { memberOrgDefaults } from '@/db/tenancy/org-scope';
import { AppError } from '@/lib/errors';
import { requirePermission } from '@/middleware/rbac';
import {
  enforceProposedResource,
  requireResourcePolicy,
  resourceActionFlag,
  resourcePolicyWhere,
} from '@/modules/pbac/pbac.resource-scope';

import { createFolderDto, requestUploadDto } from './files.dto';
import * as repo from './files.repository';

export { bindResourcePolicy as bindFilePolicy } from '@/modules/pbac/pbac.resource-scope';

type FileAction = 'read' | 'create' | 'update' | 'delete' | 'share';

/**
 * Normalizes file resource.
 * @param record - Input parameter.
 */
export function normalizeFileResource(record: Record<string, unknown>): Record<string, unknown> {
  return {
    ...record,
    createdByMemberId: record.ownerMemberId ?? record.createdByMemberId,
    folderId: record.folderId ?? record.parentId,
  };
}

/**
 * Handles file policy columns.
 * @param folder - Input parameter.
 */
export function filePolicyColumns(folder = false): Record<string, PgColumn> {
  return folder
    ? {
        ...getTableColumns(fileFolders),
        ownerMemberId: fileFolders.createdByMemberId,
        folderId: fileFolders.parentId,
      }
    : { ...getTableColumns(files), createdByMemberId: files.ownerMemberId };
}

/**
 * Handles file policy where.
 * @param tenantId - Input parameter.
 * @param folder - Input parameter.
 */
export async function filePolicyWhere(tenantId: string, folder = false): Promise<SQL | undefined> {
  return resourcePolicyWhere(tenantId, 'files', filePolicyColumns(folder));
}

/**
 * Handles file action columns.
 * @param tenantId - Input parameter.
 * @param folder - Input parameter.
 */
export async function fileActionColumns(tenantId: string, folder = false) {
  const columns = filePolicyColumns(folder);
  const [canUpdate, canDelete, canShare] = await Promise.all([
    resourceActionFlag(tenantId, 'files', 'update', columns, 'files:update'),
    resourceActionFlag(tenantId, 'files', 'delete', columns, 'files:delete'),
    resourceActionFlag(tenantId, 'files', 'share', columns, 'files:share'),
  ]);
  return { canUpdate, canDelete, canShare };
}

/**
 * Enforces proposed file.
 * @param record - Input parameter.
 */
export async function enforceProposedFile(record: Record<string, unknown>): Promise<void> {
  return enforceProposedResource('files', normalizeFileResource(record));
}

/**
 * Resolves file org scope.
 * @param tenantId - Input parameter.
 * @param userId - Input parameter.
 * @param input - Input parameter.
 * @param folderId - Input parameter.
 */
export async function resolveFileOrgScope(
  tenantId: string,
  userId: string | undefined,
  input: { departmentId?: string | null; shiftId?: string | null },
  folderId?: string | null,
) {
  const defaults = await memberOrgDefaults(tenantId, userId, tenantDb());
  const folder = folderId ? await repo.findFolderById(folderId, tenantId) : null;
  if (folderId && !folder) throw AppError.badRequest('Target folder does not exist');
  return {
    departmentId:
      input.departmentId === undefined
        ? (folder?.departmentId ?? defaults.departmentId)
        : input.departmentId,
    shiftId: input.shiftId === undefined ? (folder?.shiftId ?? defaults.shiftId) : input.shiftId,
  };
}

/** RBAC verbs and PBAC actions are independent and must both allow the operation. */
export const requireFilePolicy: RequestHandler = (req, res, next) => {
  if (!req.tenant) {
    // A supplied tenant header must never become a personal-file request.
    if (req.headers['x-tenant-id'] || req.headers['x-tenant-slug'])
      return next(AppError.forbidden('Tenant context is required'));
    return next();
  }
  const parts = req.path.split('/').filter(Boolean);
  const isFolder = parts[0] === 'folders';
  const isCreate =
    req.method === 'POST' && (parts[0] === 'upload-url' || (isFolder && parts.length === 1));
  let action: FileAction = 'update';
  if (['GET', 'HEAD'].includes(req.method)) action = 'read';
  else if (parts.includes('shares')) action = 'share';
  else if (req.method === 'DELETE') action = 'delete';
  else if (isCreate) action = 'create';
  requirePermission(`files:${action}`)(req, res, (error) => {
    if (error) return next(error);
    const id = parts[isFolder ? 1 : 0];
    const isRecord = z.string().uuid().safeParse(id).success;
    const policy = requireResourcePolicy({
      resource: 'files',
      action,
      ...(isCreate
        ? {
            getTargetResource: async () => {
              const body = isFolder
                ? createFolderDto.parse(req.body)
                : requestUploadDto.parse(req.body);
              const folderId =
                'folderId' in body ? body.folderId : 'parentId' in body ? body.parentId : undefined;
              const scope = await resolveFileOrgScope(req.tenant!.id, req.user?.id, body, folderId);
              return {
                tenantId: req.tenant?.id,
                createdByMemberId: req.membership?.id,
                ownerMemberId: req.membership?.id,
                folderId,
                ...scope,
              };
            },
          }
        : isRecord && id
          ? {
              getTargetResource: async () => {
                const record = isFolder
                  ? await repo.findFolderById(id, req.tenant!.id)
                  : await repo.findById(id, req.tenant!.id, true);
                return record ? normalizeFileResource(record) : null;
              },
            }
          : {}),
    });
    return policy(req, res, (policyError) => {
      if (policyError) return next(policyError);
      return next();
    });
  });
};
