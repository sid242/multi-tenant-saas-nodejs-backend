/** Match SQL UPDATE semantics: omitted/undefined values preserve stored fields; null clears them. */
export function mergeDefined<T extends object>(record: T, patch: Partial<T>): T {
  const merged = { ...record };
  for (const key of Object.keys(patch) as (keyof T)[]) {
    if (!Object.prototype.hasOwnProperty.call(record, key)) continue;
    const value = patch[key];
    if (value !== undefined) merged[key] = value;
  }
  return merged;
}
