// Small closed schemas keep the transport JSON-only without a runtime dependency.
export type Schema<T> = (value: unknown, path: string) => T;
/**
 * Reject a value with its settings location.
 *
 * @param path The invalid field path.
 */
export function fail(path: string): never {
  throw new Error(`Invalid settings.${path}`);
}
export const number =
  (min = -1e6, max = 1e6, integer = false): Schema<number> =>
  (v, p) => {
    if (
      typeof v !== 'number' ||
      !Number.isFinite(v) ||
      v < min ||
      v > max ||
      (integer && !Number.isInteger(v))
    )
      fail(p);
    return v;
  };
export const boolean: Schema<boolean> = (v, p) => (typeof v === 'boolean' ? v : fail(p));
export const string: Schema<string> = (v, p) =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= 2048 &&
  !/[<>]/.test(v) &&
  !Array.from(v).some((c) => c.charCodeAt(0) < 9)
    ? v
    : fail(p);
export const choice =
  <const T extends readonly (string | number | boolean)[]>(...values: T): Schema<T[number]> =>
  (v, p) =>
    values.includes(v as T[number]) ? (v as T[number]) : fail(p);
export const optional =
  <T>(schema: Schema<T>): Schema<T | undefined> =>
  (v, p) =>
    v === undefined ? undefined : schema(v, p);
export const array =
  <T>(schema: Schema<T>, max = 65536): Schema<T[]> =>
  (v, p) => {
    if (!Array.isArray(v) || v.length > max) fail(p);
    return v.map((item, i) => schema(item, `${p}[${String(i)}]`));
  };
export const tuple =
  <T>(schema: Schema<T>, length: number): Schema<T[]> =>
  (v, p) => {
    const result = array(schema, length)(v, p);
    if (result.length !== length) fail(p);
    return result;
  };
export const object =
  <T extends Record<string, Schema<unknown>>>(
    fields: T,
  ): Schema<{ [K in keyof T]: ReturnType<T[K]> }> =>
  (v, p) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) fail(p);
    const prototype: unknown = Object.getPrototypeOf(v);
    if (prototype !== Object.prototype && prototype !== null) fail(p);
    const input = v as Record<string, unknown>;
    for (const key of Object.keys(input)) if (!Object.hasOwn(fields, key)) fail(`${p}.${key}`);
    const result: Record<string, unknown> = {};
    for (const [key, schema] of Object.entries(fields)) {
      const value = schema(input[key], `${p}.${key}`);
      if (value !== undefined) result[key] = value;
    }
    return result as { [K in keyof T]: ReturnType<T[K]> };
  };
