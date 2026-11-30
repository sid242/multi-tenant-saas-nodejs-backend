import { timestamp } from 'drizzle-orm/pg-core';

/** All new timestamps store instants independently of the process/session timezone. */
export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, precision: 3, mode: 'date' });
export const createdAt = () => ts('createdAt').notNull().defaultNow();
export const updatedAt = () =>
  ts('updatedAt')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
export const deletedAt = () => ts('deletedAt');
