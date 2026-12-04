import { foreignKey, index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { departments, shifts } from '../org/structures';
import { tenantMembers } from '../tenancy/tenant-members';
import { tenants } from '../tenancy/tenants';

// scope: tenant
export const activityFeed = pgTable(
  'ActivityFeed',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    actorMemberId: uuid('actorMemberId'),
    departmentId: uuid('departmentId'),
    shiftId: uuid('shiftId'),
    actorId: uuid('actorId'),
    actorName: text('actorName'),
    actorAvatarUrl: text('actorAvatarUrl'),
    verb: text('verb').notNull(), // 'MEMBER_JOINED' | 'ROLE_UPDATED' | 'FILE_UPLOADED' | 'SETTINGS_CHANGED' | 'INVITATION_SENT' | 'SECURITY_ALERT'
    entityType: text('entityType').notNull(), // 'MEMBER' | 'ROLE' | 'FILE' | 'WORKSPACE' | 'BILLING' | 'SECURITY'
    entityId: text('entityId'),
    summary: text('summary').notNull(),
    metadata: jsonb('metadata'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('ActivityFeed_tenant_actor_idx').on(table.tenantId, table.actorMemberId),
    index('ActivityFeed_tenant_department_idx').on(table.tenantId, table.departmentId),
    index('ActivityFeed_tenant_shift_idx').on(table.tenantId, table.shiftId),
    foreignKey({
      name: 'ActivityFeed_tenant_department_fk',
      columns: [table.tenantId, table.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'ActivityFeed_tenant_shift_fk',
      columns: [table.tenantId, table.shiftId],
      foreignColumns: [shifts.tenantId, shifts.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'ActivityFeed_tenant_actor_fk',
      columns: [table.tenantId, table.actorMemberId],
      foreignColumns: [tenantMembers.tenantId, tenantMembers.id],
    }).onDelete('set null'),
    index('ActivityFeed_tenantId_createdAt_idx').on(table.tenantId, table.createdAt),
    index('ActivityFeed_tenant_entity_idx').on(table.tenantId, table.entityType, table.createdAt),
  ],
);

export type ActivityFeedItem = typeof activityFeed.$inferSelect;
export type NewActivityFeedItem = typeof activityFeed.$inferInsert;
