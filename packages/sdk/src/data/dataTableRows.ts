import type { Rng } from '../rng';
import { freeze } from './dataTableFreeze';
import { checkName, registry } from './dataTableRegistry';
import { isRow, validateRows } from './dataTableSchema';
import type { DataSchema, DataTable, FrozenData } from './dataTableTypes';

/**
 * Define, validate and deeply freeze a table in declaration order. Missing lookups
 * return undefined. Definitions share one namespace with assets and persist until
 * resetDataTableRegistry(), just like actor declarations. Seed the supplied RNG in init.
 *
 * @param name Unique content name.
 * @param spec Rows, optional schema and authoring description.
 * @param spec.rows Named content rows.
 * @param spec.schema Optional required-field constraints.
 * @param spec.description Authoring description.
 * @returns The registered table.
 * @example
 * const loot = defineDataTable('Loot', {
 *   description: 'Drop weights.', rows: { coin: { weight: 3 }, gem: { weight: 1 } },
 * });
 */
export function defineDataTable<Row extends object>(
  name: string,
  spec: { rows: Record<string, Row>; schema?: DataSchema; description: string },
): DataTable<Row> {
  checkName(name);
  const keys = Object.freeze(Object.keys(spec.rows));
  const rows = new Map<string, Row>();
  for (const key of keys) {
    const row = spec.rows[key];
    if (!isRow(row)) throw new Error(`Invalid data row: ${name} row ${key}`);
    rows.set(key, row);
  }
  const schema = spec.schema ?? {};
  validateRows(name, rows, schema);
  freeze(spec.rows);
  freeze(schema);
  const values = keys.map((key) => rows.get(key) as FrozenData<Row>);
  const points = keys
    .filter((key) => key.trim() !== '' && Number.isFinite(Number(key)))
    .map((key) => ({ x: Number(key), row: rows.get(key) as Record<string, unknown> }))
    .sort((a, b) => a.x - b.x);
  // Collapse numeric aliases once; the last declared row wins.
  for (let i = points.length - 2; i >= 0; i -= 1)
    if (points[i].x === points[i + 1].x) points.splice(i, 1);

  const table: DataTable<Row> = Object.freeze({
    name,
    size: keys.length,
    get: (key: string) => rows.get(key) as FrozenData<Row> | undefined,
    has: (key: string) => rows.has(key),
    keys: () => keys,
    find: (predicate: (row: FrozenData<Row>, key: string) => boolean) => {
      for (let i = 0; i < values.length; i += 1)
        if (predicate(values[i], keys[i])) return values[i];
      return undefined;
    },
    pickWeighted: (rng: Rng, field: keyof Row & string): FrozenData<Row> => {
      let total = 0;
      for (let i = 0; i < values.length; i += 1) {
        const weight: unknown = (values[i] as Record<string, unknown>)[field];
        if (typeof weight !== 'number' || !Number.isFinite(weight) || weight < 0)
          throw new Error(`Invalid weight: ${name} row ${keys[i]} field ${field}`);
        total += weight;
      }
      if (!(total > 0) || !Number.isFinite(total))
        throw new Error(`Data table ${name} field ${field} needs a finite positive total weight`);
      const target = rng.float() * total;
      let cumulative = 0;
      let last = 0;
      for (let i = 0; i < values.length; i += 1) {
        const weight = (values[i] as Record<string, number>)[field];
        if (weight === 0) continue;
        last = i;
        cumulative += weight;
        if (target < cumulative) return values[i];
      }
      return values[last];
    },
    curve: (field: keyof Row & string, x: number): number => {
      if (points.length === 0 || Number.isNaN(x))
        throw new Error(`Invalid data curve: ${name} field ${field} needs numeric keys and x`);
      // Upper bound gives the last point at/below x; no per-sample closures or arrays.
      let low = 0;
      let high = points.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (points[mid].x <= x) low = mid + 1;
        else high = mid;
      }
      const left = points[Math.max(0, low - 1)];
      const right = points[Math.min(points.length - 1, low)];
      const a = left.row[field];
      const b = right.row[field];
      if (
        typeof a !== 'number' ||
        !Number.isFinite(a) ||
        typeof b !== 'number' ||
        !Number.isFinite(b)
      )
        throw new Error(`Invalid data curve: ${name} field ${field} needs finite numbers`);
      if (left === right) return a;
      return a + (b - a) * ((x - left.x) / (right.x - left.x));
    },
  });
  registry.set(name, {
    table,
    rows,
    catalog: {
      name,
      description: spec.description,
      schema,
      rowKeys: [...keys],
    },
  });
  return table;
}

/**
 * Find a registered table by name, or null when absent (including asset names).
 *
 * @param name Table name.
 * @returns The typed table, or null. The caller supplies its known row type.
 * @example const loot = dataTable<{ weight: number }>('Loot');
 */
export function dataTable<Row extends object = Record<string, unknown>>(
  name: string,
): DataTable<Row> | null {
  return (registry.get(name)?.table as DataTable<Row> | undefined) ?? null;
}
