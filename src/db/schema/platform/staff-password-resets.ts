import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts } from '../_columns';
import { platformStaff } from './platform-staff';

// scope: primary
export const staffPasswordResets = pgTable(
  'StaffPasswordReset',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    staffId: uuid('staffId')
      .notNull()
      .references(() => platformStaff.id, { onDelete: 'cascade' }),
    requestedByStaffId: uuid('requestedByStaffId').references(() => platformStaff.id, {
      onDelete: 'set null',
    }),
    tokenHash: text('tokenHash').notNull().unique(),
    reason: text('reason').notNull(),
    createdAt: createdAt(),
    expiresAt: ts('expiresAt').notNull(),
    consumedAt: ts('consumedAt'),
  },
  (table) => [index('StaffPasswordReset_staffId_expiresAt_idx').on(table.staffId, table.expiresAt)],
);
