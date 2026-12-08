/**
 * Converts a readonly tuple of string literals into a frozen key-mirror enum object.
 */
export function toEnum<const T extends readonly string[]>(values: T) {
  return Object.freeze(Object.fromEntries(values.map((v) => [v, v]))) as {
    readonly [K in T[number]]: K;
  };
}
