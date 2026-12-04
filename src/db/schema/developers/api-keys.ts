import { foreignKey, index, integer, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { departments, shifts } from '../org/structures';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const apiKeys = pgTable(
  'ApiKey',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    prefix: text('prefix').notNull(), // first 8 chars of raw random token for rapid lookup
    keyHash: text('keyHash').notNull(), // sha256 hex digest of full key
    scopes: text('scopes').array().notNull().$type<string[]>(), // permission code subset (e.g. ['files:read', 'members:read'])
    createdByMemberId: uuid('createdByMemberId').references(() => tenantMembers.id, {
      onDelete: 'set null',
    }),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    lastUsedAt: ts('lastUsedAt'),
    lastUsedIp: text('lastUsedIp'),
    expiresAt: ts('expiresAt'),
    revokedAt: ts('revokedAt'),
    rateLimitPerMin: integer('rateLimitPerMin').notNull().default(60),
    allowedIps: text('allowedIps').array().notNull().$type<string[]>().default([]), // Optional CIDR or IP allowlist
    createdAt: ts('createdAt').notNull().defaultNow(),
    updatedAt: ts('updatedAt')
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    foreignKey({
      name: 'ApiKey_tenant_creator_fk',
      columns: [table.tenantId, table.createdByMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'ApiKey_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'ApiKey_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    index('ApiKey_tenant_creator_idx').on(table.tenantId, table.createdByMemberId),
    index('ApiKey_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('ApiKey_tenant_shift_idx').on(table.tenantId, table.shiftId),
    uniqueIndex('ApiKey_keyHash_unique').on(table.keyHash),
    index('ApiKey_tenant_prefix_idx').on(table.tenantId, table.prefix),
    index('ApiKey_tenant_revoked_idx').on(table.tenantId, table.revokedAt),
    index('ApiKey_tenant_created_idx').on(table.tenantId, table.createdAt),
  ],
);

export type ApiKeyRecord = typeof apiKeys.$inferSelect;
export type NewApiKeyRecord = typeof apiKeys.$inferInsert;
