CREATE UNIQUE INDEX IF NOT EXISTS "BlogCategory_name_lower_idx"
  ON "BlogCategory" (lower("name"));
