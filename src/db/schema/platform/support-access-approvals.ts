import { index, integer, pgTable, text, timestamp, uuid } from 'drizzle-orm/pg-core';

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
    approvedAt: timestamp('approvedAt', { withTimezone: true, mode: 'date' }),
    expiresAt: timestamp('expiresAt', { withTimezone: true, mode: 'date' }).notNull(),
    consumedAt: timestamp('consumedAt', { withTimezone: true, mode: 'date' }),
    requestId: text('requestId'),
    createdAt: timestamp('createdAt', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  },
  (table) => [
    index('SupportAccessApproval_tenantId_expiresAt_idx').on(table.tenantId, table.expiresAt),
    index('SupportAccessApproval_requester_createdAt_idx').on(
      table.requestedByStaffId,
      table.createdAt,
    ),
  ],
);
