import type { DataTable } from 'gameable';

/** Look up required authored content without treating a missing row as valid. */
export function requiredRow<Row extends object>(table: DataTable<Row>, key: string) {
  const row = table.get(key);
  if (!row) throw new Error(`Missing content row: ${table.name}.${key}`);
  return row;
}
