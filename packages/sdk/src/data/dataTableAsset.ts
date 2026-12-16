import { freeze } from './dataTableFreeze';
import { checkName, registry } from './dataTableRegistry';
import { isRow, validateRows } from './dataTableSchema';
import type { DataSchema, FrozenData } from './dataTableTypes';

/**
 * Validate, deeply freeze and register a single config object. Assets use their
 * name as their catalog row key; tableRef fields must reference tables, not assets.
 *
 * @param name Unique content name.
 * @param value Config object; an optional string description is used in the catalog.
 * @param schema Optional field constraints.
 * @returns The immutable config object.
 * @example const rules = defineDataAsset('Rules', { lives: 3 });
 */
export function defineDataAsset<Value extends object>(
  name: string,
  value: Value,
  schema: DataSchema = {},
): FrozenData<Value> {
  checkName(name);
  if (!isRow(value)) throw new Error(`Invalid data asset: ${name}`);
  const rows = new Map([[name, value]]);
  validateRows(name, rows, schema);
  const asset = freeze(value);
  freeze(schema);
  registry.set(name, {
    asset,
    rows,
    catalog: {
      name,
      description:
        typeof (value as Record<string, unknown>).description === 'string'
          ? (value as Record<string, string>).description
          : '',
      schema,
      rowKeys: [name],
    },
  });
  return asset;
}

/**
 * Find an immutable config by name, or null when absent (including table names).
 *
 * @param name Asset name.
 * @returns The config object, or null.
 * @example const rules = dataAsset<{ lives: number }>('Rules');
 */
export function dataAsset<Value extends object = Record<string, unknown>>(
  name: string,
): FrozenData<Value> | null {
  return (registry.get(name)?.asset as FrozenData<Value> | undefined) ?? null;
}
