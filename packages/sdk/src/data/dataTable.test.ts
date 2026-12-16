import { beforeEach, describe, expect, it } from 'vitest';
import {
  dataAsset,
  dataTable,
  defineDataAsset,
  defineDataTable,
  describeDataTables,
  resetDataTableRegistry,
  rowHandle,
  validateDataTables,
  type DataFieldSchema,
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

describe('data declarations', () => {
  it('looks up typed rows, caches frozen keys and searches in key order', () => {
    const table = loot();
    expect(dataTable('Loot')).toBe(table);
    expect(table.name).toBe('Loot');
    expect(table.size).toBe(3);
    expect(table.keys()).toEqual(['none', 'coin', 'gem']);
    expect(table.keys()).toBe(table.keys());
    expect(Object.isFrozen(table.keys())).toBe(true);
    expect(Object.isFrozen(table)).toBe(true);
    expect(table.has('coin')).toBe(true);
    expect(table.has('missing')).toBe(false);
    expect(table.get('coin')).toEqual({ weight: 3 });
    expect(table.get('missing')).toBeUndefined();
    expect(table.get('toString')).toBeUndefined();
    expect(table.get('__proto__')).toBeUndefined();
    expect(table.find((row, key) => key !== 'none' && row.weight > 0)).toBe(table.get('coin'));
    expect(table.find(() => false)).toBeUndefined();
    expect(dataTable('missing')).toBeNull();
  });

  it('deeply freezes rows, row containers, arrays and already shallow-frozen children', () => {
    const nested = Object.freeze({ list: [{ count: 2 }] });
    const rows = { item: { nested } };
    const table = defineDataTable('Nested', { description: '', rows });
    expect(Object.isFrozen(rows)).toBe(true);
    expect(Object.isFrozen(nested.list)).toBe(true);
    expect(Object.isFrozen(nested.list[0])).toBe(true);
    expect(() => {
      nested.list[0].count = 9;
    }).toThrow();
    expect(() => {
      nested.list.push({ count: 9 });
    }).toThrow();
    expect(table.get('item')?.nested.list[0].count).toBe(2);
  });

  it('rejects empty and duplicate names across tables and assets without replacing originals', () => {
    const table = loot();
    expect(() => loot()).toThrow(/Duplicate.*Loot/);
    expect(() => defineDataAsset('Loot', {})).toThrow(/Duplicate.*Loot/);
    defineDataAsset('Rules', { lives: 3 });
    expect(() => loot('Rules')).toThrow(/Duplicate.*Rules/);
    expect(() => defineDataAsset('Rules', {})).toThrow(/Duplicate.*Rules/);
    expect(() => loot(' ')).toThrow(/empty/);
    expect(() => defineDataAsset('', {})).toThrow(/empty/);
    expect(dataTable('Loot')).toBe(table);
  });

  it('validates each supported schema type and leaves extra fields available', () => {
    const table = defineDataTable('Types', {
      description: 'All types.',
      schema: {
        count: { type: 'number', min: 0, max: 3, description: '' },
        label: { type: 'string', description: '' },
        enabled: { type: 'boolean', description: '' },
        position: { type: 'vec3', min: 0, max: 3, description: '' },
        mode: { type: 'enum', values: ['easy', 'hard'], description: '' },
        item: { type: 'tableRef', description: '' },
      },
      rows: {
        array: {
          count: 0,
          label: '',
          enabled: false,
          position: [0, 1, 3],
          mode: 'easy',
          item: rowHandle('Types', 'object'),
          extra: 2,
        },
        object: {
          count: 3,
          label: 'yes',
          enabled: true,
          position: { x: 0, y: 1, z: 3 },
          mode: 'hard',
          item: rowHandle('Types', 'array'),
          extra: 3,
        },
      },
    });
    expect(table.size).toBe(2);
    expect(table.get('array')?.extra).toBe(2);
    expect(validateDataTables()).toEqual([]);
  });

  it('names the table, row and field in missing/type/bounds/schema errors and does not register failures', () => {
    const cases: [unknown, DataFieldSchema][] = [
      ['2', { type: 'number', description: '' }],
      [NaN, { type: 'number', description: '' }],
      [Infinity, { type: 'number', description: '' }],
      [-1, { type: 'number', min: 0, description: '' }],
      [4, { type: 'number', max: 3, description: '' }],
      [2, { type: 'number', min: 3, max: 1, description: '' }],
      [2, { type: 'number', min: NaN, description: '' }],
      [2, { type: 'number', max: Infinity, description: '' }],
      [false, { type: 'string', description: '' }],
      [0, { type: 'boolean', description: '' }],
      [null, { type: 'number', description: '' }],
      [[0, 1], { type: 'vec3', description: '' }],
      [[0, 1, Infinity], { type: 'vec3', description: '' }],
      [
        { x: 1, y: 2 },
        { type: 'vec3', description: '' },
      ],
      [[0, -1, 2], { type: 'vec3', min: 0, description: '' }],
      ['other', { type: 'enum', values: ['one'], description: '' }],
      ['one', { type: 'enum', values: [], description: '' }],
      ['one', { type: 'enum', description: '' }],
      [2, { type: 'number', values: ['one'], description: '' }],
      [true, { type: 'boolean', min: 0, description: '' }],
      ['Items.potion', { type: 'tableRef', description: '' }],
      [{ table: 'Items' }, { type: 'tableRef', description: '' }],
      [
        { table: 'Items', key: 2 },
        { type: 'tableRef', description: '' },
      ],
    ];
    for (const [value, field] of cases) {
      expect(() =>
        defineDataTable('Bad', {
          description: '',
          rows: { broken: { value } },
          schema: { value: field },
        }),
      ).toThrow(/Bad.*row broken.*field value/);
      expect(dataTable('Bad')).toBeNull();
    }
    expect(() =>
      defineDataTable('Bad', {
        description: '',
        rows: { broken: {} },
        schema: weightSchema,
      }),
    ).toThrow(/Bad.*row broken.*field weight/);
    expect(() =>
      defineDataTable('Empty', {
        description: '',
        rows: {},
        schema: { mode: { type: 'enum', description: '' } },
      }),
    ).toThrow(/Empty.*field mode/);
    expect(() =>
      defineDataTable('Empty', {
        description: '',
        rows: {},
        schema: { weight: { type: 'number', min: 3, max: 1, description: '' } },
      }),
    ).toThrow(/Empty.*field weight/);
  });

  it('registers immutable assets with the same validation and distinct lookups', () => {
    const value = { description: 'Difficulty.', lives: 3, nested: { speeds: [2, 4] } };
    const schema: DataSchema = { lives: { type: 'number', min: 1, description: 'Lives.' } };
    const asset = defineDataAsset('Rules', value, schema);
    expect(dataAsset('Rules')).toBe(asset);
    expect(dataAsset('missing')).toBeNull();
    expect(dataTable('Rules')).toBeNull();
    loot();
    expect(dataAsset('Loot')).toBeNull();
    expect(Object.isFrozen(asset.nested.speeds)).toBe(true);
    expect(Object.isFrozen(schema.lives)).toBe(true);
    expect(() => {
      value.nested.speeds[0] = 9;
    }).toThrow();
    expect(() => defineDataAsset('Bad', { lives: 0 }, schema)).toThrow(/Bad.*row Bad.*field lives/);
    expect(dataAsset('Bad')).toBeNull();
  });

  it('clears tables, assets and deferred validation with the actor-style registry reset', () => {
    loot();
    defineDataAsset(
      'Rules',
      { item: rowHandle('Missing', 'row') },
      { item: { type: 'tableRef', description: '' } },
    );
    expect(validateDataTables()).toHaveLength(1);
    resetDataTableRegistry();
    expect(dataTable('Loot')).toBeNull();
    expect(dataAsset('Rules')).toBeNull();
    expect(describeDataTables()).toEqual([]);
    expect(validateDataTables()).toEqual([]);
    expect(() => loot()).not.toThrow();
    expect(() => defineDataAsset('Rules', {})).not.toThrow();
  });
});
