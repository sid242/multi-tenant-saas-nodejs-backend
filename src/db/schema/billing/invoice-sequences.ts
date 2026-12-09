import { integer, pgTable, primaryKey } from 'drizzle-orm/pg-core';

import { createdAt, updatedAt } from '../_columns';

// scope: primary
export const invoiceSequences = pgTable(
  'InvoiceSequence',
  {
    year: integer('year').notNull(),
    nextSeq: integer('nextSeq').notNull().default(1),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [primaryKey({ columns: [table.year], name: 'InvoiceSequence_pkey' })],
);

export type InvoiceSequence = typeof invoiceSequences.$inferSelect;
export type NewInvoiceSequence = typeof invoiceSequences.$inferInsert;
