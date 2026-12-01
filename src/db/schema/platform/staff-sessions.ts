import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts } from '../_columns';
import { platformStaff } from './platform-staff';

// scope: primary
export const staffSessions = pgTable(
  'StaffSession',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    staffId: uuid('staffId')
      .notNull()
      .references(() => platformStaff.id, { onDelete: 'cascade' }),
    ipAddress: text('ipAddress'),
    userAgent: text('userAgent'),
    createdAt: createdAt(),
    expiresAt: ts('expiresAt').notNull(),
    revokedAt: ts('revokedAt'),
  },
  (table) => [index('StaffSession_staffId_expiresAt_idx').on(table.staffId, table.expiresAt)],
);
