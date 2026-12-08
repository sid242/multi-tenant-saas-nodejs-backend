import { index, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { ts } from '../_columns';
import { platformStaff } from './platform-staff';

// scope: primary
export const staffNotifications = pgTable(
  'StaffNotification',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    recipientStaffId: uuid('recipientStaffId')
      .notNull()
      .references(() => platformStaff.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    link: text('link'),
    readAt: ts('readAt'),
    archivedAt: ts('archivedAt'),
    createdAt: ts('createdAt').notNull().defaultNow(),
  },
  (table) => [
    index('StaffNotification_recipient_created_idx').on(
      table.recipientStaffId,
      table.createdAt,
      table.id,
    ),
    index('StaffNotification_recipient_read_idx').on(
      table.recipientStaffId,
      table.readAt,
      table.archivedAt,
    ),
  ],
);
