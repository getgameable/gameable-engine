import { beforeEach, describe, expect, it } from 'vitest';
import {
  defineDataAsset,
  defineDataTable,
  describeDataTables,
  resetDataTableRegistry,
  resolveRow,
  rowHandle,
  validateDataTables,
  type DataSchema,
} from './dataTable';

beforeEach(resetDataTableRegistry);

const weightSchema: DataSchema = {
  weight: { type: 'number', min: 0, description: 'Drop weight.' },
};

function loot(name = 'Loot') {
  return defineDataTable(name, {
    description: 'Drops.',
    schema: weightSchema,
    rows: { none: { weight: 0 }, coin: { weight: 3 }, gem: { weight: 1 } },
  });
}

describe('references and catalogs', () => {
  it('resolves serialized handles and returns undefined for missing targets', () => {
    const table = loot();
    const handle = rowHandle('Loot', 'coin');
    expect(handle).toEqual({ table: 'Loot', key: 'coin' });
    expect(Object.isFrozen(handle)).toBe(true);
    expect(resolveRow(JSON.parse(JSON.stringify(handle)) as typeof handle)).toBe(table.get('coin'));
    expect(resolveRow(rowHandle('Loot', 'missing'))).toBeUndefined();
    expect(resolveRow(rowHandle('missing', 'coin'))).toBeUndefined();
  });

  it('defers references for tables and assets, reports precise problems, supports forward/cyclic references', () => {
    const schema: DataSchema = { target: { type: 'tableRef', description: 'Next.' } };
    defineDataTable('First', {
      description: '',
      schema,
      rows: { a: { target: rowHandle('Second', 'b') } },
    });
    defineDataAsset('Config', { target: rowHandle('First', 'absent') }, schema);
    expect(validateDataTables()).toEqual([
      'Invalid tableRef: First row a field target -> Second row b',
      'Invalid tableRef: Config row Config field target -> First row absent',
    ]);
    defineDataTable('Second', {
      description: '',
      schema,
      rows: { b: { target: rowHandle('First', 'a') } },
    });
    expect(validateDataTables()).toEqual([
      'Invalid tableRef: Config row Config field target -> First row absent',
    ]);
    defineDataTable('AssetRef', {
      description: '',
      schema,
      rows: { a: { target: rowHandle('Config', 'Config') } },
    });
    expect(validateDataTables()[1]).toMatch(/AssetRef.*Config/);
  });

  it('returns stable JSON-safe detached catalog entries with row schemas and reference metadata', () => {
    loot();
    defineDataAsset('Rules', { description: 'Round rules.', lives: 3 });
    const catalog = describeDataTables();
    expect(JSON.parse(JSON.stringify(catalog))).toEqual(catalog);
    expect(catalog).toEqual([
      {
        name: 'Loot',
        description: 'Drops.',
        schema: weightSchema,
        rowKeys: ['none', 'coin', 'gem'],
      },
      {
        name: 'Rules',
        description: 'Round rules.',
        schema: {},
        rowKeys: ['Rules'],
      },
    ]);
    catalog[0].schema.weight.description = 'Changed';
    catalog[0].rowKeys.push('changed');
    expect(describeDataTables()[0].schema.weight.description).toBe('Drop weight.');
    expect(describeDataTables()[0].rowKeys).toEqual(['none', 'coin', 'gem']);
  });
});
