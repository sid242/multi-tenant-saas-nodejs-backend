import {
  bigint,
  boolean,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { fileScanStatusEnum, fileStatusEnum, fileVisibilityEnum } from '../enums';
import { users } from '../identity/users';
import { departments, shifts } from '../org/structures';
import { tenantMembers, tenants } from '../tenancy/index';

// scope: tenant
export const fileFolders = pgTable(
  'FileFolder',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    parentId: uuid('parentId').references((): AnyPgColumn => fileFolders.id, {
      onDelete: 'cascade',
    }),
    name: text('name').notNull(),
    color: text('color'),
    createdBy: uuid('createdBy')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdByMemberId: uuid('createdByMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('FileFolder_tenantId_id_unique').on(table.tenantId, table.id),
    foreignKey({
      name: 'FileFolder_tenant_parent_fk',
      columns: [table.tenantId, table.parentId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('cascade'),
    index('FileFolder_tenantId_parentId_idx').on(table.tenantId, table.parentId),
    index('FileFolder_tenantId_name_idx').on(table.tenantId, table.name),
    index('FileFolder_tenantId_departmentId_idx').on(table.tenantId, table.departmentId),
    index('FileFolder_tenantId_shiftId_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'FileFolder_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'FileFolder_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'FileFolder_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

// scope: tenant
export const files = pgTable(
  'File',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    key: text('key').notNull().unique(),
    filename: text('filename').notNull(),
    contentType: text('contentType').notNull(),
    size: bigint('size', { mode: 'number' }),
    status: fileStatusEnum('status').notNull().default('PENDING'),
    ownerId: uuid('ownerId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ownerMemberId: uuid('ownerMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    folderId: uuid('folderId').references(() => fileFolders.id, { onDelete: 'set null' }),
    checksumSha256: text('checksumSha256'),
    etag: text('etag'),
    width: integer('width'),
    height: integer('height'),
    durationMs: integer('durationMs'),
    scanStatus: fileScanStatusEnum('scanStatus').notNull().default('CLEAN'),
    scannedAt: ts('scannedAt'),
    visibility: fileVisibilityEnum('visibility').notNull().default('PRIVATE'),
    description: text('description'),
    tags: text('tags').array(),
    isDeleted: boolean('isDeleted').notNull().default(false),
    deletedAt: ts('deletedAt'),
    deletedByMemberId: uuid('deletedByMemberId'),
    version: integer('version').notNull().default(1),
    updatedAt: ts('updatedAt').notNull().defaultNow(),
    sourceModule: text('sourceModule'),
    lastAccessedAt: ts('lastAccessedAt'),
    downloadCount: integer('downloadCount').notNull().default(0),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('File_ownerId_createdAt_idx').on(table.ownerId, table.createdAt),
    uniqueIndex('File_tenantId_id_unique').on(table.tenantId, table.id),
    foreignKey({
      name: 'File_tenant_folder_fk',
      columns: [table.tenantId, table.folderId],
      foreignColumns: [fileFolders.tenantId, fileFolders.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'File_tenant_deletedByMember_fk',
      columns: [table.tenantId, table.deletedByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    index('File_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('File_tenantId_status_createdAt_idx').on(table.tenantId, table.status, table.createdAt),
    index('File_status_createdAt_idx').on(table.status, table.createdAt),
    index('File_tenantId_folderId_idx').on(table.tenantId, table.folderId),
    index('File_tenantId_departmentId_idx').on(table.tenantId, table.departmentId),
    index('File_tenantId_shiftId_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'File_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'File_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('File_tenantId_isDeleted_idx').on(table.tenantId, table.isDeleted),
    foreignKey({
      columns: [table.tenantId, table.ownerMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'File_tenantId_ownerMemberId_fk',
    }).onDelete('set null'),
  ],
);

// scope: tenant
export const fileShares = pgTable(
  'FileShare',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fileId: uuid('fileId')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    tokenHash: text('tokenHash').notNull().unique(),
    passwordHash: text('passwordHash'),
    maxDownloads: integer('maxDownloads'),
    downloadCount: integer('downloadCount').notNull().default(0),
    expiresAt: ts('expiresAt'),
    createdBy: uuid('createdBy')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdByMemberId: uuid('createdByMemberId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('FileShare_tenantId_fileId_idx').on(table.tenantId, table.fileId),
    foreignKey({
      name: 'FileShare_tenant_file_fk',
      columns: [table.tenantId, table.fileId],
      foreignColumns: [files.tenantId, files.id],
    }).onDelete('cascade'),
    index('FileShare_tokenHash_idx').on(table.tokenHash),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'FileShare_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

// scope: tenant
export const fileVersions = pgTable(
  'FileVersion',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    fileId: uuid('fileId')
      .notNull()
      .references(() => files.id, { onDelete: 'cascade' }),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    versionNumber: integer('versionNumber').notNull(),
    key: text('key').notNull(),
    size: bigint('size', { mode: 'number' }),
    checksumSha256: text('checksumSha256'),
    createdBy: uuid('createdBy')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdByMemberId: uuid('createdByMemberId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('FileVersion_tenantId_fileId_idx').on(table.tenantId, table.fileId),
    foreignKey({
      name: 'FileVersion_tenant_file_fk',
      columns: [table.tenantId, table.fileId],
      foreignColumns: [files.tenantId, files.id],
    }).onDelete('cascade'),
    index('FileVersion_fileId_version_idx').on(table.fileId, table.versionNumber),
    foreignKey({
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
      name: 'FileVersion_tenantId_createdByMemberId_fk',
    }).onDelete('set null'),
  ],
);

export type FileFolderRecord = typeof fileFolders.$inferSelect;
export type NewFileFolderRecord = typeof fileFolders.$inferInsert;
export type FileRecord = typeof files.$inferSelect;
export type NewFileRecord = typeof files.$inferInsert;
export type FileShareRecord = typeof fileShares.$inferSelect;
export type NewFileShareRecord = typeof fileShares.$inferInsert;
export type FileVersionRecord = typeof fileVersions.$inferSelect;
export type NewFileVersionRecord = typeof fileVersions.$inferInsert;
