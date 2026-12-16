import { expect, it } from 'vitest';
import { createNavGrid } from './navGrid';

function arena() {
  const grid = createNavGrid({ min: [0, 0], max: [10, 7], cellSize: 1, agentRadius: 0.1 });
  grid.buildFlat();
  return grid;
}

it('avoids mud when cheaper, crosses it when necessary, and removes its cost', () => {
  const grid = arena(),
    out = new Float32Array(768);
  const mud = grid.addCostArea(5, 3.5, 2, 0.4, 20);
  let n = grid.findPath(1.5, 3.5, 8.5, 3.5, out);
  expect(n).toBeGreaterThan(2);
  for (let i = 0; i < n; i++)
    expect(out[i * 3] >= 3 && out[i * 3] <= 7 && out[i * 3 + 2] === 3.5).toBe(false);
  grid.addObstacle(5, 1, 5, 1.4);
  grid.addObstacle(5, 6, 5, 1.4);
  n = grid.findPath(1.5, 3.5, 8.5, 3.5, out);
  expect(n).toBeGreaterThan(0);
  expect(Array.from(out.subarray(0, n * 3)).filter((_, i) => i % 3 === 2)).toContain(3.5);
  grid.removeCostArea(mud);
  expect(grid.findPath(1.5, 3.5, 8.5, 3.5, out)).toBe(2);
});

it('flow integration uses destination cost, max overlaps, fractional costs and revision refresh', () => {
  const grid = createNavGrid({ min: [0, 0], max: [5, 1], cellSize: 1, agentRadius: 0.1 });
  grid.buildFlat();
  const field = grid.createFlowField();
  field.setGoal(4.5, 0.5);
  expect(field.distance(0.5, 0.5)).toBe(4);
  const a = grid.addCostArea(2.5, 0.5, 0, 0, 3.5);
  const b = grid.addCostArea(2.5, 0.5, 0, 0, 2);
  expect(field.distance(0.5, 0.5)).toBe(6.5);
  expect(field.distance(2.5, 0.5)).toBe(2);
  grid.removeCostArea(a);
  expect(field.distance(0.5, 0.5)).toBe(5);
  grid.removeCostArea(b);
  expect(field.distance(0.5, 0.5)).toBe(4);
});

it('flow direction detours around high entry costs', () => {
  const grid = arena(),
    field = grid.createFlowField(),
    dir = { x: 0, z: 0 };
  field.setGoal(8.5, 3.5);
  grid.addCostArea(4.5, 3.5, 1, 0.4, 20);
  expect(field.direction(2.5, 3.5, dir)).toBe(true);
  expect(Math.abs(dir.z)).toBeGreaterThan(0.1);
});

it.each([false, true])(
  'connects islands with exact endpoints and directed flags (two-way %s)',
  (bidirectional) => {
    const grid = arena(),
      out = new Float32Array(768),
      flags = new Uint8Array(256);
    grid.addObstacle(5, 3.5, 0.6, 4);
    expect(grid.hasPath(1, 3, 9, 3)).toBe(false);
    const id = grid.addLink(3.2, 3.3, 6.7, 3.4, { bidirectional, cost: 1 });
    const n = grid.findPath(1, 3, 9, 3, out, flags);
    expect(n).toBeGreaterThan(0);
    const start = flags.indexOf(1);
    expect(start).toBeGreaterThan(0);
    expect(Array.from(out.subarray(start * 3, start * 3 + 6))).toEqual([
      Math.fround(3.2),
      0,
      Math.fround(3.3),
      Math.fround(6.7),
      0,
      Math.fround(3.4),
    ]);
    // Cache hits also fill flags; short buffers must not leave an unmatched link start.
    flags.fill(0);
    expect(grid.findPath(1, 3, 9, 3, out, flags)).toBe(n);
    expect(flags[start]).toBe(1);
    const short = new Float32Array((start + 1) * 3);
    expect(grid.findPath(1, 3, 9, 3, short)).toBe(start);
    expect(grid.hasPath(9, 3, 1, 3)).toBe(bidirectional);
    if (bidirectional) {
      grid.findPath(9, 3, 1, 3, out, flags);
      const reverse = flags.indexOf(1) * 3;
      expect(out[reverse]).toBeCloseTo(6.7);
      expect(out[reverse + 3]).toBeCloseTo(3.2);
    }
    grid.removeLink(id);
    expect(grid.hasPath(1, 3, 9, 3)).toBe(false);
  },
);

it('uses link costs to choose between connections and disables blocked endpoints', () => {
  const grid = arena(),
    out = new Float32Array(768),
    flags = new Uint8Array(256);
  grid.addObstacle(5, 3.5, 0.6, 4);
  grid.addLink(3.5, 3.5, 6.5, 3.5, { cost: 100 });
  grid.addLink(3.5, 1.5, 6.5, 1.5, { cost: 1 });
  grid.findPath(1.5, 3.5, 8.5, 3.5, out, flags);
  expect(out[flags.indexOf(1) * 3 + 2]).toBe(1.5);
  const block = grid.addObstacle(6.5, 1.5, 0.1, 0.1);
  grid.findPath(1.5, 3.5, 8.5, 3.5, out, flags);
  expect(out[flags.indexOf(1) * 3 + 2]).toBe(3.5);
  grid.removeObstacle(block);
});

it('validates capacities and edits without changing revision for invalid removals', () => {
  const grid = createNavGrid({ min: [0, 0], max: [5, 5], maxCostAreas: 1, maxLinks: 1 });
  grid.buildFlat();
  expect(grid.addCostArea(1, 1, 1, 1, 0.9)).toBe(-1);
  expect(grid.addLink(1, 1, 2, 2, { cost: NaN })).toBe(-1);
  expect(grid.addCostArea(1, 1, 1, 1, 3)).toBe(0);
  expect(grid.addCostArea(1, 1, 1, 1, 3)).toBe(-1);
  expect(grid.addLink(1, 1, 2, 2)).toBe(0);
  expect(grid.addLink(1, 1, 2, 2)).toBe(-1);
  const revision = grid.revision;
  for (const id of [NaN, -1, 0.5, 9]) {
    grid.removeLink(id);
    grid.removeCostArea(id);
  }
  expect(grid.revision).toBe(revision);
  grid.removeLink(0);
  grid.removeCostArea(0);
  expect(grid.addLink(1, 1, 2, 2)).toBe(0);
  expect(grid.addCostArea(1, 1, 1, 1, 3)).toBe(0);
});

it('keeps warmed heap growth small with areas and links and changing queries', () => {
  const grid = arena(),
    out = new Float32Array(768),
    flags = new Uint8Array(256);
  grid.addCostArea(4, 3, 1, 1, 3.25);
  grid.addLink(2.25, 2.25, 8.25, 3.25, { cost: 1.5 });
  const env = globalThis as typeof globalThis & { gc?: () => void };
  function run() {
    for (let i = 0; i < 4000; i++) grid.findPath(1 + (i & 1), 1, 9, 5, out, flags);
  }
  run();
  const growth: number[] = [];
  for (let w = 0; w < 5; w++) {
    env.gc?.();
    const before = process.memoryUsage().heapUsed;
    run();
    env.gc?.();
    growth.push(process.memoryUsage().heapUsed - before);
  }
  growth.sort((a, b) => a - b);
  expect(growth[2]).toBeLessThan(100000);
});
