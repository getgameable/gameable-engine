import { registry } from './dataTableRegistry';
import type { DataRowHandle, DataTableCatalogEntry } from './dataTableTypes';

/**
 * Check deferred references in tables and assets after all declarations are loaded.
 *
 * @returns Problems naming the source row, field and missing target; empty means valid.
 * @example const problems = validateDataTables();
 */
export function validateDataTables(): string[] {
  const problems: string[] = [];
  for (const [name, entry] of registry) {
    for (const [field, meta] of Object.entries(entry.catalog.schema)) {
      if (meta.type !== 'tableRef') continue;
      for (const [key, row] of entry.rows) {
        const handle = (row as Record<string, DataRowHandle>)[field];
        if (!registry.get(handle.table)?.table?.has(handle.key))
          problems.push(
            `Invalid tableRef: ${name} row ${key} field ${field} -> ${handle.table} row ${handle.key}`,
          );
      }
    }
  }
  return problems;
}

/**
 * Describe declarations in registration order, detached from frozen runtime values.
 *
 * @returns JSON-safe entries for tables and assets, with row schemas and reference metadata.
 * @example const catalog = JSON.stringify(describeDataTables());
 */
export function describeDataTables(): DataTableCatalogEntry[] {
  return JSON.parse(
    JSON.stringify([...registry.values()].map((entry) => entry.catalog)),
  ) as DataTableCatalogEntry[];
}
