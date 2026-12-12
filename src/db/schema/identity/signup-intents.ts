import { index, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

import { createdAt, ts, updatedAt } from '../_columns';
import { users } from './users';

// scope: primary
export const signupIntents = pgTable(
  'SignupIntent',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('userId')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    planKey: text('planKey').notNull(),
    couponCode: text('couponCode'),
    interval: text('interval').notNull().default('monthly'),
    expiresAt: ts('expiresAt').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    uniqueIndex('SignupIntent_userId_unique').on(table.userId),
    index('SignupIntent_expiresAt_idx').on(table.expiresAt),
  ],
);

export type SignupIntent = typeof signupIntents.$inferSelect;
export type NewSignupIntent = typeof signupIntents.$inferInsert;
