import { index, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { tenants } from '../tenancy/index';
import { platformStaff } from './platform-staff';

// scope: primary
export const platformAuditLogs = pgTable(
  'PlatformAuditLog',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    actorStaffId: uuid('actorStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    actorEmail: text('actorEmail'),
    actorName: text('actorName'),
    action: text('action').notNull(),
    targetType: text('targetType').notNull(), // e.g. 'staff', 'role', 'tenant', 'billing'
    targetId: text('targetId'),
    tenantId: uuid('tenantId').references(() => tenants.id, { onDelete: 'set null' }),
    supportSessionId: uuid('supportSessionId'),
    metadata: jsonb('metadata'), // allow-listed fields only
    requestId: text('requestId'),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    prevHash: text('prevHash'),
    rowHash: text('rowHash'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('PlatformAuditLog_actorStaffId_idx').on(table.actorStaffId),
    index('PlatformAuditLog_action_idx').on(table.action),
    index('PlatformAuditLog_targetType_idx').on(table.targetType),
    index('PlatformAuditLog_tenantId_idx').on(table.tenantId),
    index('PlatformAuditLog_supportSessionId_idx').on(table.supportSessionId),
    index('PlatformAuditLog_createdAt_idx').on(table.createdAt),
  ],
);

export type PlatformAuditLog = typeof platformAuditLogs.$inferSelect;
export type NewPlatformAuditLog = typeof platformAuditLogs.$inferInsert;
