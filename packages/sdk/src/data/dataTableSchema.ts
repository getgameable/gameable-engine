import { validatePropMeta } from '../actors/metadata';
import type { DataRowHandle, DataSchema } from './dataTableTypes';

/**
 * Check authored rows, including untyped input from content loaders.
 *
 * @param value An authored row or asset.
 * @returns Whether it is a non-array object.
 * @example const valid = isRow({ lives: 3 });
 */
export function isRow(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Validate both schema shape (even for empty tables) and all declared row fields.
 *
 * @param name Content name.
 * @param rows Named objects.
 * @param schema Field metadata.
 * @example validateRows('Items', new Map([['coin', { cost: 1 }]]), {});
 */
export function validateRows(
  name: string,
  rows: ReadonlyMap<string, object>,
  schema: DataSchema,
): void {
  for (const [field, meta] of Object.entries(schema)) {
    const location = `${name} row ${rows.keys().next().value ?? '<schema>'} field ${field}`;
    if (
      !['number', 'string', 'boolean', 'vec3', 'tableRef', 'enum'].includes(meta.type) ||
      typeof meta.description !== 'string' ||
      (meta.type === 'enum' && !meta.values?.length) ||
      (meta.values !== undefined &&
        ((meta.type !== 'enum' && meta.type !== 'string') ||
          !meta.values.length ||
          meta.values.some((value) => typeof value !== 'string'))) ||
      ((meta.min !== undefined || meta.max !== undefined) &&
        ((meta.type !== 'number' && meta.type !== 'vec3') ||
          (meta.min !== undefined && !Number.isFinite(meta.min)) ||
          (meta.max !== undefined && !Number.isFinite(meta.max)) ||
          (meta.min !== undefined && meta.max !== undefined && meta.min > meta.max)))
    )
      throw new Error(`Invalid data schema: ${location}`);
    for (const [key, row] of rows) {
      const value: unknown = (row as Record<string, unknown>)[field];
      const path = `${name} row ${key} field ${field}`;
      if (!Object.hasOwn(row, field)) throw new Error(`Missing data field: ${path}`);
      if (meta.type === 'tableRef') {
        if (!isHandle(value)) throw new Error(`Invalid data tableRef: ${path}`);
      } else {
        validatePropMeta(path, value, { ...meta, type: meta.type });
      }
    }
  }
}

/**
 * Check a reference's structural shape without resolving it.
 *
 * @param value Authored value.
 * @returns Whether it is a table/row reference.
 */
function isHandle(value: unknown): value is DataRowHandle {
  if (value === null || typeof value !== 'object') return false;
  const handle = value as Record<string, unknown>;
  return (
    Object.hasOwn(handle, 'table') &&
    Object.hasOwn(handle, 'key') &&
    typeof handle.table === 'string' &&
    typeof handle.key === 'string'
  );
}
