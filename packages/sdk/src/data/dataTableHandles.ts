import { dataTable } from './dataTableRows';
import type { DataRowHandle, FrozenData } from './dataTableTypes';

/**
 * Make a JSON-safe reference. Resolution is deferred so declarations may be ordered freely.
 *
 * @param table Target table name.
 * @param key Target row key.
 * @returns A frozen reference.
 * @example const potion = rowHandle('Items', 'potion');
 */
export function rowHandle(table: string, key: string): DataRowHandle {
  return Object.freeze({ table, key });
}

/**
 * Resolve a reference without allocating; missing tables or rows return undefined.
 *
 * @param handle A table/row reference, possibly restored from JSON.
 * @returns The frozen row, or undefined.
 * @example const potion = resolveRow<{ cost: number }>(rowHandle('Items', 'potion'));
 */
export function resolveRow<Row extends object = Record<string, unknown>>(
  handle: DataRowHandle,
): FrozenData<Row> | undefined {
  return dataTable<Row>(handle.table)?.get(handle.key);
}
