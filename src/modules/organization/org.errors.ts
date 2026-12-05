/** Checks whether a database error is a PostgreSQL unique constraint violation (23505). */
export function isUniqueViolation(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === '23505';
}

/** Checks whether a database error is a PostgreSQL foreign key violation (23503). */
export function isForeignKeyViolation(err: unknown): boolean {
  const code =
    (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  return code === '23503';
}
