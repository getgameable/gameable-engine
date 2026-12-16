import { beforeEach, describe, expect, it } from 'vitest';
import { createRng } from '../rng';
import { defineDataTable, resetDataTableRegistry, type DataSchema } from './dataTable';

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

describe('weighted selection', () => {
  it('matches 3:1 weights over 40k seeded draws, never selecting zero weight', () => {
    const table = loot();
    const rng = createRng(412);
    let coins = 0;
    let gems = 0;
    for (let i = 0; i < 40_000; i += 1) {
      const row = table.pickWeighted(rng, 'weight');
      if (row === table.get('coin')) coins += 1;
      if (row === table.get('gem')) gems += 1;
    }
    expect(coins + gems).toBe(40_000);
    expect(coins / 40_000).toBeCloseTo(0.75, 2);
  });

  it('reproduces each seed and consumes the supplied RNG, including restored state', () => {
    const table = loot();
    const a = createRng(42);
    const b = createRng(42);
    const c = createRng(43);
    let different = 0;
    for (let i = 0; i < 1000; i += 1) {
      const row = table.pickWeighted(a, 'weight');
      expect(table.pickWeighted(b, 'weight')).toBe(row);
      if (table.pickWeighted(c, 'weight') !== row) different += 1;
    }
    expect(different).toBeGreaterThan(100);
    const state = a.save();
    const row = table.pickWeighted(a, 'weight');
    a.load(state);
    expect(table.pickWeighted(a, 'weight')).toBe(row);
  });

  it('rejects empty/all-zero, negative, missing, nonfinite and overflowing weights', () => {
    const rng = createRng(1);
    const invalid: Record<string, { weight?: unknown }>[] = [
      {},
      { a: { weight: 0 } },
      { a: { weight: -1 } },
      { a: {} },
      { a: { weight: '1' } },
      { a: { weight: Infinity } },
      { a: { weight: NaN } },
      { a: { weight: Number.MAX_VALUE }, b: { weight: Number.MAX_VALUE } },
    ];
    for (const [i, rows] of invalid.entries()) {
      const table = defineDataTable(`Invalid${String(i)}`, { description: '', rows });
      const state = rng.save();
      expect(() => table.pickWeighted(rng, 'weight')).toThrow(/weight/);
      expect(rng.save()).toEqual(state);
    }
  });

  it('accepts fractional weights and multiple weight fields', () => {
    const table = defineDataTable('Multiple', {
      description: '',
      rows: { a: { weight: 0.1, other: 0 }, b: { weight: 0, other: 0.2 } },
    });
    const rng = createRng(9);
    for (let i = 0; i < 20; i += 1) {
      expect(table.pickWeighted(rng, 'weight')).toBe(table.get('a'));
      expect(table.pickWeighted(rng, 'other')).toBe(table.get('b'));
    }
  });
});

describe('curve sampling', () => {
  it('sorts finite numeric keys once, interpolates and clamps at both ends', () => {
    const curve = defineDataTable('Difficulty', {
      description: '',
      rows: { '10': { hp: 100 }, '-5': { hp: 10 }, '2.5': { hp: 40 }, text: { hp: -1 } },
    });
    expect(curve.curve('hp', -Infinity)).toBe(10);
    expect(curve.curve('hp', -5)).toBe(10);
    expect(curve.curve('hp', -1.25)).toBe(25);
    expect(curve.curve('hp', 2.5)).toBe(40);
    expect(curve.curve('hp', 6.25)).toBe(70);
    expect(curve.curve('hp', 10)).toBe(100);
    expect(curve.curve('hp', Infinity)).toBe(100);
    expect(curve.keys()).toEqual(['10', '-5', '2.5', 'text']);
  });

  it('handles singleton curves and numeric aliases deterministically', () => {
    const curve = defineDataTable('Single', {
      description: '',
      rows: { '1': { y: 5 }, '1.0': { y: 7 } },
    });
    expect(curve.curve('y', -100)).toBe(7);
    expect(curve.curve('y', 1)).toBe(7);
    expect(curve.curve('y', 100)).toBe(7);
  });

  it('rejects absent numeric points, NaN input and nonnumeric field values', () => {
    const empty = defineDataTable<{ y: number }>('Empty', { description: '', rows: {} });
    const text = defineDataTable('Text', {
      description: '',
      rows: { '': { y: 2 }, '2oops': { y: 3 }, Infinity: { y: 4 } },
    });
    const bad = defineDataTable('Bad', { description: '', rows: { '0': { y: 'no' } } });
    expect(() => empty.curve('y', 1)).toThrow(/Empty.*y/);
    expect(() => text.curve('y', 1)).toThrow(/Text.*y/);
    expect(() => bad.curve('y', 1)).toThrow(/Bad.*y/);
    expect(() => loot().curve('weight', NaN)).toThrow(/Loot.*weight/);
  });
});

it('has no noticeable steady-state allocation across 10k get/weighted calls per window', () => {
  const env = globalThis as unknown as {
    gc?: () => void;
    process?: { memoryUsage: () => { heapUsed: number } };
  };
  const table = loot();
  const rng = createRng(9);
  let total = 0;
  const run = () => {
    for (let i = 0; i < 10_000; i += 1) {
      total += table.get('coin')!.weight;
      total += table.pickWeighted(rng, 'weight').weight;
    }
  };
  run();
  run();
  const growth: number[] = [];
  for (let window = 0; window < 5; window += 1) {
    env.gc?.();
    const before = env.process?.memoryUsage().heapUsed ?? 0;
    run();
    env.gc?.();
    growth.push((env.process?.memoryUsage().heapUsed ?? 0) - before);
  }
  growth.sort((a, b) => a - b);
  expect(growth[2]).toBeLessThan(150_000);
  expect(total).toBeGreaterThan(210_000);
});
