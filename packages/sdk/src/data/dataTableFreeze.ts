import type { FrozenData } from './dataTableTypes';

/**
 * Freeze nested content, including already shallow-frozen objects and cyclic graphs.
 *
 * @param value Content to freeze in place.
 * @param seen Objects already visited.
 * @returns The same value with immutable typing.
 * @example const config = freeze({ lives: 3 });
 */
export function freeze<T>(value: T, seen = new WeakSet()): FrozenData<T> {
  if (value !== null && typeof value === 'object' && !seen.has(value)) {
    seen.add(value);
    // Content is plain JSON data: reject objects whose internal state Object.freeze cannot protect.
    const prototype: unknown = Object.getPrototypeOf(value);
    if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null)
      throw new Error('Data content must contain plain objects and arrays');
    for (const child of Object.values(value)) freeze(child, seen);
    Object.freeze(value);
  } else if (typeof value === 'function') {
    throw new Error('Data content cannot contain functions');
  }
  return value as FrozenData<T>;
}
