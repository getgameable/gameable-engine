import { describe, expect, it } from 'vitest';
import { createNavGrid } from './navGrid';

const nodeEnv = globalThis as unknown as {
  gc?: () => void;
  process?: { memoryUsage(): { heapUsed: number } };
};
/**
 * @returns Used JS heap after GC when available.
 */
function heapUsed(): number {
  nodeEnv.gc?.();
  return nodeEnv.process?.memoryUsage().heapUsed ?? 0;
}

describe('flow field', () => {
  it('guides five starting points around a box to the goal cell without blocked steps', () => {
    const grid = createNavGrid({ min: [0, 0], max: [20, 20] });
    grid.buildFlat();
    grid.addObstacle(10, 10, 1, 1);
    const field = grid.createFlowField(),
      direction = { x: 0, z: 0 };
    expect(field.setGoal(18.25, 10.25)).toBe(true);
    for (const start of [
      [2.25, 10.25],
      [2.25, 2.25],
      [2.25, 18.25],
      [10.25, 2.25],
      [10.25, 18.25],
    ]) {
      let x = start[0],
        z = start[1],
        steps = 0;
      while (field.direction(x, z, direction) && steps < 1000) {
        expect(Math.sqrt(direction.x * direction.x + direction.z * direction.z)).toBeCloseTo(1);
        x += direction.x * 0.1;
        z += direction.z * 0.1;
        steps += 1;
        expect(grid.isWalkable(x, z)).toBe(true);
      }
      expect(steps).toBeLessThan(1000);
      expect(Math.floor(x / 0.5)).toBe(36);
      expect(Math.floor(z / 0.5)).toBe(20);
    }
  });

  it('reports metre costs, invalid goals and unreachable or off-grid cells', () => {
    const grid = createNavGrid({ min: [0, 0], max: [10, 10], cellSize: 1, agentRadius: 0.1 });
    grid.buildFlat();
    const field = grid.createFlowField(),
      out = { x: 7, z: 8 };
    expect(field.direction(1.5, 1.5, out)).toBe(false);
    expect(field.distance(1.5, 1.5)).toBe(Infinity);
    expect(field.setGoal(4.5, 4.5)).toBe(true);
    expect(field.distance(1.5, 4.5)).toBe(3);
    // Integer octile costs use 7/5 metres per diagonal instead of sqrt(2).
    expect(field.distance(1.5, 1.5)).toBeCloseTo((3 * 7) / 5);
    expect(field.direction(4.5, 4.5, out)).toBe(false);
    grid.addObstacle(5, 5, 0.5, 5);
    expect(field.distance(1.5, 4.5)).toBe(Infinity);
    expect(field.setGoal(2.5, 4.5)).toBe(true);
    expect(field.direction(8.5, 4.5, out)).toBe(false);
    expect(field.distance(8.5, 4.5)).toBe(Infinity);
    expect(field.direction(-1, 4, out)).toBe(false);
    expect(field.distance(NaN, 4)).toBe(Infinity);
    expect(field.setGoal(5.5, 5.5)).toBe(false);
    expect(field.direction(2.5, 4.5, out)).toBe(false);
  });

  it('owns independent integration storage and can rebuild after edits', () => {
    const grid = createNavGrid({ min: [0, 0], max: [10, 10] });
    grid.buildFlat();
    const a = grid.createFlowField(),
      b = grid.createFlowField();
    a.setGoal(2.25, 2.25);
    b.setGoal(8.25, 8.25);
    expect(a.distance(2.25, 2.25)).toBe(0);
    expect(b.distance(8.25, 8.25)).toBe(0);
    const id = grid.addObstacle(5, 5, 0.5, 5);
    a.setGoal(2.25, 2.25);
    expect(a.distance(8.25, 8.25)).toBe(Infinity);
    grid.removeObstacle(id);
    a.setGoal(2.25, 2.25);
    expect(a.distance(8.25, 8.25)).toBeLessThan(Infinity);
  });

  it('matches integer Dijkstra costs and row-major direction ties across queue wraps', () => {
    const grid = createNavGrid({ min: [0, 0], max: [12, 12], cellSize: 1, agentRadius: 0.1 });
    grid.buildFlat();
    grid.addObstacle(5.5, 5.5, 0.7, 2.7);
    const field = grid.createFlowField(),
      out = { x: 0, z: 0 };
    const expected = new Float64Array(144),
      done = new Uint8Array(144);
    for (const goal of [130, 13, 130]) {
      expected.fill(Infinity);
      done.fill(0);
      expected[goal] = 0;
      for (let step = 0; step < 144; step += 1) {
        let best = -1,
          cost = Infinity;
        for (let i = 0; i < 144; i += 1) {
          if (!done[i] && expected[i] < cost) {
            best = i;
            cost = expected[i];
          }
        }
        if (best < 0) break;
        done[best] = 1;
        const c = best % 12,
          r = Math.floor(best / 12);
        for (let dz = -1; dz <= 1; dz += 1)
          for (let dx = -1; dx <= 1; dx += 1) {
            if ((dx === 0 && dz === 0) || c + dx < 0 || c + dx >= 12 || r + dz < 0 || r + dz >= 12)
              continue;
            if (!grid.isWalkable(c + dx + 0.5, r + dz + 0.5)) continue;
            if (
              dx !== 0 &&
              dz !== 0 &&
              (!grid.isWalkable(c + dx + 0.5, r + 0.5) || !grid.isWalkable(c + 0.5, r + dz + 0.5))
            )
              continue;
            const next = best + dz * 12 + dx;
            expected[next] = Math.min(expected[next], cost + (dx !== 0 && dz !== 0 ? 7 : 5));
          }
      }
      const gx = (goal % 12) + 0.5,
        gz = Math.floor(goal / 12) + 0.5;
      expect(field.setGoal(gx, gz)).toBe(true);
      // Interleave A* with field queries: both queues reuse the grid's scratch lists.
      expect(grid.hasPath(1.5, 1.5, gx, gz)).toBe(true);
      for (let i = 0; i < 144; i += 1) {
        const c = i % 12,
          r = Math.floor(i / 12);
        expect(field.distance(c + 0.5, r + 0.5)).toBe(expected[i] * (1 / 5));
        if (i === goal || expected[i] === Infinity) continue;
        let best = -1,
          lowest = expected[i];
        for (let dz = -1; dz <= 1; dz += 1)
          for (let dx = -1; dx <= 1; dx += 1) {
            const next = i + dz * 12 + dx;
            if ((dx === 0 && dz === 0) || c + dx < 0 || c + dx >= 12 || r + dz < 0 || r + dz >= 12)
              continue;
            if (
              dx !== 0 &&
              dz !== 0 &&
              (!grid.isWalkable(c + dx + 0.5, r + 0.5) || !grid.isWalkable(c + 0.5, r + dz + 0.5))
            )
              continue;
            if (expected[next] < lowest) {
              best = next;
              lowest = expected[next];
            }
          }
        expect(field.direction(c + 0.2, r + 0.7, out)).toBe(true);
        const dx = (best % 12) + 0.5 - (c + 0.2),
          dz = Math.floor(best / 12) + 0.5 - (r + 0.7);
        const length = Math.sqrt(dx * dx + dz * dz);
        expect(out.x).toBeCloseTo(dx / length, 12);
        expect(out.z).toBeCloseTo(dz / length, 12);
      }
    }
  });

  it('keeps flat-floor integration identical to the queue and invalidates an unchanged goal after edits', () => {
    const grid = createNavGrid({ min: [-2, -3], max: [8.2, 7.1], cellSize: 1, agentRadius: 0.6 });
    grid.buildFlat();
    const field = grid.createFlowField(),
      out = { x: 0, z: 0 };
    field.setGoal(5.5, 4.5);
    const distances: number[] = [],
      directions: number[] = [];
    for (let r = 0; r < grid.rows; r += 1)
      for (let c = 0; c < grid.cols; c += 1) {
        const x = c - 1.8,
          z = r - 2.3;
        distances.push(field.distance(x, z));
        const valid = field.direction(x, z, out);
        directions.push(valid ? out.x : NaN, valid ? out.z : NaN);
      }
    // An off-grid obstacle leaves connectivity unchanged but selects the queue implementation.
    grid.addObstacle(-20, -20, 0.1, 0.1);
    field.setGoal(5.5, 4.5);
    let i = 0;
    for (let r = 0; r < grid.rows; r += 1)
      for (let c = 0; c < grid.cols; c += 1, i += 1) {
        const x = c - 1.8,
          z = r - 2.3;
        expect(field.distance(x, z)).toBe(distances[i]);
        const valid = field.direction(x, z, out);
        expect(valid ? out.x : NaN).toBe(directions[i * 2]);
        expect(valid ? out.z : NaN).toBe(directions[i * 2 + 1]);
      }
    expect(field.setGoal(5.7, 4.8)).toBe(true);
    grid.addObstacle(5.5, 4.5, 0.1, 0.1);
    expect(field.setGoal(5.5, 4.5)).toBe(false);
    expect(field.direction(0.5, 0.5, out)).toBe(false);
  });

  it('direction has small median heap growth over warmed windows', () => {
    const grid = createNavGrid({ min: [0, 0], max: [10, 10] });
    grid.buildFlat();
    const field = grid.createFlowField();
    field.setGoal(8, 8);
    const out = { x: 0, z: 0 };
    // Warm the exact measured loop, including its property stores and call site.
    // A separate warm-up loop leaves this loop's OSR/tiering inside the samples.
    function runWindow(): number {
      let hits = 0;
      for (let i = 0; i < 20000; i += 1) if (field.direction(2, 2, out)) hits += 1;
      return hits;
    }
    let hits = runWindow();
    const growth: number[] = [];
    for (let w = 0; w < 5; w += 1) {
      const before = heapUsed();
      hits += runWindow();
      growth.push(heapUsed() - before);
    }
    growth.sort((a, b) => a - b);
    expect(growth[2]).toBeLessThan(100000);
    expect(hits).toBe(120000);
  });
  it('re-integrates towards its goal after an edit, without another setGoal', () => {
    const grid = createNavGrid({
      min: [-15, -10],
      max: [15, 10],
      cellSize: 0.5,
      agentRadius: 0.35,
    });
    grid.buildFlat();
    const field = grid.createFlowField(),
      out = { x: 0, z: 0 };
    expect(field.setGoal(14, 0)).toBe(true);
    const open = field.distance(-14, 0);
    // A refused tower: added, the way checked, removed again. The field must survive it.
    const plug = grid.addObstacle(10, 0, 0.5, 10);
    expect(grid.hasPath(-14, 0, 14, 0)).toBe(false);
    expect(field.distance(-14, 0)).toBe(Infinity);
    grid.removeObstacle(plug);
    expect(field.distance(-14, 0)).toBe(open);
    expect(field.direction(-14, 0, out)).toBe(true);
    // A kept obstacle lengthens the way.
    grid.addObstacle(0, 0, 1, 6);
    expect(field.distance(-14, 0)).toBeGreaterThan(open);
  });
});
