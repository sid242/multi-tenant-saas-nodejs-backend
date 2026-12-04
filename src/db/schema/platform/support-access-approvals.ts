import { sql } from 'drizzle-orm';
import { check, index, integer, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { supportSessionModeEnum, supportSessionScopeEnum } from '../enums';
import { tenants } from '../tenancy/tenants';
import { platformStaff } from './platform-staff';

// scope: primary
export const supportAccessApprovals = pgTable(
  'SupportAccessApproval',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    tenantId: uuid('tenantId')
      .notNull()
      .references(() => tenants.id, { onDelete: 'restrict' }),
    requestedByStaffId: uuid('requestedByStaffId')
      .notNull()
      .references(() => platformStaff.id, { onDelete: 'restrict' }),
    kind: text('kind').notNull().$type<'STAFF' | 'TENANT_CONSENT'>(),
    scope: supportSessionScopeEnum('scope').notNull(),
    mode: supportSessionModeEnum('mode').notNull(),
    // Tenant-owned member records may reside in a dedicated database.
    targetMemberId: uuid('targetMemberId'),
    durationMinutes: integer('durationMinutes').notNull(),
    reason: text('reason').notNull(),
    approvedByStaffId: uuid('approvedByStaffId').references(() => platformStaff.id, {
      onDelete: 'restrict',
    }),
    approvedByMemberId: uuid('approvedByMemberId'),
    approvedAt: ts('approvedAt'),
    expiresAt: ts('expiresAt').notNull(),
    consumedAt: ts('consumedAt'),
    requestId: text('requestId'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('SupportAccessApproval_tenantId_expiresAt_idx').on(table.tenantId, table.expiresAt),
    index('SupportAccessApproval_requester_createdAt_idx').on(
      table.requestedByStaffId,
      table.createdAt,
    ),
    check('SupportAccessApproval_kind_check', sql`${table.kind} IN ('STAFF', 'TENANT_CONSENT')`),
  ],
);
