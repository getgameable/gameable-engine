import type { DataTable, DataTableCatalogEntry } from './dataTableTypes';

interface Registration {
  table?: DataTable<object>;
  asset?: object;
  rows: ReadonlyMap<string, object>;
  catalog: DataTableCatalogEntry;
}

/**
 * Shared content declarations.
 *
 * @example registry.clear();
 */
export const registry = new Map<string, Registration>();

/**
 * Check the shared content namespace before registering a declaration.
 *
 * @param name Unique content name.
 * @example checkName('Items');
 */
export function checkName(name: string): void {
  if (!name.trim()) throw new Error('Data content name must not be empty');
  if (registry.has(name)) throw new Error(`Duplicate data content name: ${name}`);
}

/**
 * Clear content declarations between isolated runtimes/tests, matching resetActorRegistry.
 * Existing table references stay immutable but are no longer registered.
 *
 * @example resetDataTableRegistry();
 */
export function resetDataTableRegistry(): void {
  registry.clear();
}
