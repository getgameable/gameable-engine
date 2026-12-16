import type { Rng } from '../rng';

/**
 * One content field's authoring constraints. Bounds on vec3 apply to each component.
 *
 * @example const field: DataFieldSchema = { type: 'number', min: 0, description: 'Health.' };
 */
export interface DataFieldSchema {
  type: 'number' | 'string' | 'boolean' | 'vec3' | 'tableRef' | 'enum';
  values?: readonly string[];
  min?: number;
  max?: number;
  description: string;
}

/**
 * Required fields to validate; fields absent from the schema are allowed.
 *
 * @example const schema: DataSchema = { hp: { type: 'number', description: 'Health.' } };
 */
export type DataSchema = Record<string, DataFieldSchema>;

/**
 * A recursively immutable content value.
 *
 * @example const config: FrozenData<{ speeds: number[] }> = { speeds: [2, 3] };
 */
export type FrozenData<T> = T extends object ? { readonly [K in keyof T]: FrozenData<T[K]> } : T;

/**
 * A JSON-safe reference, suitable for level props and saved games.
 *
 * @example const handle: DataRowHandle = { table: 'Items', key: 'potion' };
 */
export interface DataRowHandle {
  readonly table: string;
  readonly key: string;
}

/**
 * Immutable named rows. Missing rows return undefined; find returns the first match.
 * Curves use finite numeric keys and finite numeric field values, with endpoint clamping.
 * Lookup, search, weighted selection and curve sampling allocate no storage per call.
 *
 * @example
 * const items: DataTable<{ cost: number }> = defineDataTable('Items', {
 *   description: 'Shop.', rows: { potion: { cost: 5 } },
 * });
 * const cost = items.get('potion')?.cost;
 */
export interface DataTable<Row extends object> {
  readonly name: string;
  readonly size: number;
  get(key: string): FrozenData<Row> | undefined;
  has(key: string): boolean;
  keys(): readonly string[];
  find(predicate: (row: FrozenData<Row>, key: string) => boolean): FrozenData<Row> | undefined;
  /** Nonnegative finite weights are required; empty/all-zero tables throw. */
  pickWeighted(rng: Rng, weightField: keyof Row & string): FrozenData<Row>;
  /** Equal numeric coordinates use the last row in key order. */
  curve(field: keyof Row & string, x: number): number;
}

/**
 * A detached catalog entry for content authoring tools.
 *
 * @example const entries: DataTableCatalogEntry[] = describeDataTables();
 */
export interface DataTableCatalogEntry {
  name: string;
  description: string;
  schema: DataSchema;
  rowKeys: string[];
}
