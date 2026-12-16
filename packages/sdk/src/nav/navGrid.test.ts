import { afterEach, describe, expect, it, vi } from 'vitest';
import { requireRuntime } from '../state';
import type { RayHit, RayQuery } from '../types';
import { createNavGrid } from './navGrid';

vi.mock('../state', () => ({ requireRuntime: vi.fn() }));
afterEach(() => vi.resetAllMocks());

/** A box whose top is visible to a downward physics probe. */
interface Box {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
}

/**
 * Install the narrow host service used by navigation, with box ray intersections.
 *
 * @param boxes Static collider tops.
 * @param steep Whether all hit normals are too steep.
 * @returns A spy that records each batched query.
 */
function physicsBoxes(boxes: readonly Box[], steep = false) {
  const batch = vi.fn((rays: readonly RayQuery[]) =>
    rays.map((ray): RayHit | null => {
      let y = -Infinity;
      for (const box of boxes) {
        if (
          ray.origin.x >= box.minX &&
          ray.origin.x <= box.maxX &&
          ray.origin.z >= box.minZ &&
          ray.origin.z <= box.maxZ &&
          box.y <= ray.origin.y &&
          box.y >= ray.origin.y - ray.maxDistance
        )
          y = Math.max(y, box.y);
      }
      if (y === -Infinity) return null;
      return {
        body: 1,
        entity: 1,
        point: { x: ray.origin.x, y, z: ray.origin.z },
        normal: { x: steep ? 1 : 0, y: steep ? 0 : 1, z: 0 },
        distance: ray.origin.y - y,
      };
    }),
  );
  // Only host.raycastBatch is accessed: the fake deliberately has no other runtime services.
  vi.mocked(requireRuntime).mockReturnValue({
    host: { raycastBatch: batch },
  } as unknown as ReturnType<typeof requireRuntime>);
  return batch;
}

/**
 * @returns A flat 20 metre arena.
 */
function flat() {
  const grid = createNavGrid({ min: [0, 0], max: [20, 20], cellSize: 0.5, agentRadius: 0.4 });
  grid.buildFlat();
  return grid;
}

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

describe('nav grid', () => {
  it('validates bounds, capacities and cell limit', () => {
    expect(() => createNavGrid({ min: [0, 0], max: [0, 2] })).toThrow('options');
    expect(() => createNavGrid({ min: [0, 0], max: [1, 1], cellSize: 0 })).toThrow('options');
    expect(() => createNavGrid({ min: [0, 0], max: [1, 1], agentRadius: NaN })).toThrow('options');
    expect(() => createNavGrid({ min: [0, 0], max: [1000, 1000] })).toThrow('512');
    const grid = createNavGrid({ min: [0, 0], max: [2.1, 3.1], cellSize: 1 });
    expect([grid.cols, grid.rows]).toEqual([3, 4]);
  });

  it('pulls a safe path around a 2m box, including continuous segment clearance', () => {
    const grid = flat();
    grid.addObstacle(10, 10, 1, 1);
    const out = new Float32Array(256 * 3);
    const n = grid.findPath(2, 10, 18, 10, out);
    expect(n).toBeGreaterThan(2);
    expect(out[0]).toBe(2.25);
    expect(out[(n - 1) * 3]).toBe(18.25);
    for (let i = 1; i < n; i += 1) {
      const ax = out[(i - 1) * 3],
        az = out[(i - 1) * 3 + 2],
        bx = out[i * 3],
        bz = out[i * 3 + 2];
      expect(grid.lineOfSight(ax, az, bx, bz)).toBe(true);
      const steps = Math.ceil(Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az)) / 0.05);
      for (let k = 0; k <= steps; k += 1) {
        const x = ax + ((bx - ax) * k) / steps,
          z = az + ((bz - az) * k) / steps;
        const dx = Math.max(9 - x, 0, x - 11),
          dz = Math.max(9 - z, 0, z - 11);
        expect(Math.sqrt(dx * dx + dz * dz)).toBeGreaterThanOrEqual(grid.agentRadius);
      }
    }
    const again = new Float32Array(out.length);
    expect(grid.findPath(2, 10, 18, 10, again)).toBe(n);
    expect(again).toEqual(out);
    expect(grid.findPath(2, 10, 18, 10, new Float32Array(4))).toBe(1);
  });

  it('rejects a wall and restores a corridor after removing its closure', () => {
    const grid = flat();
    grid.addObstacle(10, 4, 0.5, 4);
    grid.addObstacle(10, 16, 0.5, 4);
    expect(grid.hasPath(3, 10, 17, 10)).toBe(true);
    const door = grid.addObstacle(10, 10, 0.5, 2);
    expect(grid.hasPath(3, 10, 17, 10)).toBe(false);
    expect(grid.findPath(3, 10, 17, 10, new Float32Array(300))).toBe(0);
    grid.removeObstacle(door);
    expect(grid.hasPath(3, 10, 17, 10)).toBe(true);
  });

  it('counts overlaps, reuses obstacle slots, ignores invalid removals, and snaps blocked starts', () => {
    const grid = createNavGrid({ min: [0, 0], max: [20, 20], maxObstacles: 2 });
    grid.buildFlat();
    const a = grid.addObstacle(10, 10, 0.5, 0.5),
      b = grid.addObstacle(10, 10, 0.5, 0.5);
    expect(grid.addObstacle(1, 1, 1, 1)).toBe(-1);
    grid.removeObstacle(a);
    expect(grid.isWalkable(10, 10)).toBe(false);
    grid.removeObstacle(-1);
    grid.removeObstacle(0.5);
    grid.removeObstacle(NaN);
    grid.removeObstacle(a);
    const out = new Float32Array(300);
    expect(grid.findPath(10, 10, 18, 18, out)).toBeGreaterThan(0);
    expect(grid.isWalkable(out[0], out[2])).toBe(true);
    grid.removeObstacle(b);
    expect(grid.isWalkable(10, 10)).toBe(true);
    expect(grid.addObstacle(10, 10, 0.5, 0.5)).toBe(a);
  });

  it('samples exactly one reused ray batch per row with masks, slopes and misses', () => {
    const batch = physicsBoxes([{ minX: 0, maxX: 3, minZ: 0, maxZ: 4, y: 2 }]);
    const grid = createNavGrid({ min: [0, 0], max: [4, 4], cellSize: 1, agentRadius: 0.1 });
    grid.buildFromPhysics();
    expect(batch).toHaveBeenCalledTimes(grid.rows);
    expect(grid.heightAt(1.5, 1.5)).toBe(2);
    expect(grid.heightAt(3.5, 1.5)).toBeNaN();
    expect(batch.mock.calls[0][0]).toBe(batch.mock.calls[1][0]);
    const ray = batch.mock.calls[0][0][0];
    expect(ray.filter).toEqual({
      solidOnly: true,
      layers: {
        defaultLayer: false,
        staticGeometry: true,
        player: false,
        enemy: false,
        projectile: false,
        pickup: false,
        trigger: false,
        character: false,
        debris: false,
        water: false,
        user0: false,
        user1: false,
        user2: false,
        user3: false,
        user4: false,
        user5: false,
      },
    });
    expect(ray.direction).toEqual({ x: 0, y: -1, z: 0 });
    expect(ray.maxDistance).toBe(60);
    const mask = { enemy: true };
    grid.buildFromPhysics(mask);
    expect(ray.filter.layers).toBe(mask);
    physicsBoxes([{ minX: 0, maxX: 4, minZ: 0, maxZ: 4, y: 2 }], true);
    grid.buildFromPhysics();
    expect(grid.isWalkable(1.5, 1.5)).toBe(false);
  });

  it('blocks 1m cliffs while allowing 0.2m ramp steps', () => {
    const grid = createNavGrid({
      min: [0, 0],
      max: [10, 10],
      cellSize: 1,
      agentRadius: 0.1,
      maxClimb: 0.3,
    });
    physicsBoxes([
      { minX: 0, maxX: 10, minZ: 0, maxZ: 10, y: 0 },
      { minX: 5, maxX: 10, minZ: 0, maxZ: 10, y: 1 },
    ]);
    grid.buildFromPhysics();
    expect(grid.hasPath(2, 5, 8, 5)).toBe(false);
    const boxes: Box[] = [];
    for (let c = 0; c < 10; c += 1)
      boxes.push({ minX: c, maxX: c + 1, minZ: 0, maxZ: 10, y: c * 0.2 });
    physicsBoxes(boxes);
    grid.buildFromPhysics();
    expect(grid.hasPath(2, 5, 8, 5)).toBe(true);
  });

  it('erodes grid edges, missing floors and cliffs conservatively', () => {
    const grid = createNavGrid({ min: [0, 0], max: [10, 10], cellSize: 0.5, agentRadius: 0.6 });
    grid.buildFlat();
    expect(grid.isWalkable(0.25, 5)).toBe(false);
    expect(grid.isWalkable(0.75, 5)).toBe(true);
    expect(grid.heightAt(-1, 5)).toBeNaN();
    expect(grid.isWalkable(10, 5)).toBe(false);
    physicsBoxes([{ minX: 0, maxX: 4, minZ: 0, maxZ: 10, y: 0 }]);
    grid.buildFromPhysics();
    expect(grid.isWalkable(3.75, 5)).toBe(false);
    expect(grid.isWalkable(3.25, 5)).toBe(true);
  });

  it('uses supercover visibility and rejects corner cutting and thin obstacles', () => {
    const grid = flat();
    grid.addObstacle(5.25, 4.75, 0.05, 0.05);
    expect(grid.lineOfSight(4.75, 4.75, 5.75, 5.75)).toBe(false);
    expect(grid.lineOfSight(-1, 1, 3, 3)).toBe(false);
    grid.addObstacle(12, 10, 0.001, 1);
    expect(grid.lineOfSight(11.25, 10.25, 12.75, 10.25)).toBe(false);
  });

  it('keeps continuous clearance for obstacles between cell centres', () => {
    const grid = createNavGrid({ min: [0, 0], max: [5, 5], agentRadius: 0.1 });
    grid.buildFlat();
    const id = grid.addObstacle(2, 2, 0.001, 0.5);
    // No centre is inside the inflated rectangle, but a segment crosses it.
    expect(grid.isWalkable(1.75, 2.25)).toBe(true);
    expect(grid.isWalkable(2.25, 2.25)).toBe(true);
    expect(grid.lineOfSight(1.75, 2.25, 2.25, 2.25)).toBe(false);
    grid.removeObstacle(id);
    expect(grid.lineOfSight(1.75, 2.25, 2.25, 2.25)).toBe(true);
  });

  it('matches a full connectivity rebuild after overlapping obstacle edits at grid edges', () => {
    const grid = createNavGrid({ min: [0, 0], max: [6, 6], agentRadius: 0.1 });
    grid.buildFlat();
    const a = grid.addObstacle(0.25, 2.25, 0.5, 0.5);
    grid.addObstacle(0.75, 2.25, 0.5, 0.5);
    const b = grid.addObstacle(5.75, 5.75, 0.5, 0.5);
    grid.removeObstacle(a);
    grid.removeObstacle(b);
    const edited = grid.createFlowField();
    edited.setGoal(4.25, 4.25);
    const expected = new Float64Array(grid.cols * grid.rows);
    for (let r = 0, i = 0; r < grid.rows; r += 1)
      for (let c = 0; c < grid.cols; c += 1, i += 1)
        expected[i] = edited.distance((c + 0.5) * 0.5, (r + 0.5) * 0.5);
    grid.buildFlat();
    const rebuilt = grid.createFlowField();
    rebuilt.setGoal(4.25, 4.25);
    for (let r = 0, i = 0; r < grid.rows; r += 1)
      for (let c = 0; c < grid.cols; c += 1, i += 1)
        expect(rebuilt.distance((c + 0.5) * 0.5, (r + 0.5) * 0.5)).toBe(expected[i]);
  });

  it('limits snapping to four rings and cuts paths to maxPathPoints', () => {
    const grid = createNavGrid({ min: [0, 0], max: [20, 20], maxPathPoints: 1 });
    grid.buildFlat();
    grid.addObstacle(10, 10, 4, 4);
    expect(grid.nearestWalkable(10, 10, { x: 0, z: 0 })).toBe(false);
    expect(grid.hasPath(10, 10, 18, 18)).toBe(false);
    expect(grid.findPath(2, 2, 18, 18, new Float32Array(30))).toBe(1);
  });

  it('reuses paths across output capacities and invalidates them after edits or goal changes', () => {
    const grid = createNavGrid({ min: [0, 0], max: [20, 20] });
    grid.buildFlat();
    const obstacle = grid.addObstacle(10, 10, 1, 1);
    const short = new Float32Array(3),
      full = new Float32Array(256 * 3),
      again = new Float32Array(256 * 3);
    expect(grid.findPath(2, 10, 18, 10, short)).toBe(1);
    const count = grid.findPath(2, 10, 18, 10, full);
    expect(count).toBeGreaterThan(2);
    expect(Array.from(short)).toEqual(Array.from(full.subarray(0, 3)));
    const field = grid.createFlowField();
    field.setGoal(2, 18);
    expect(grid.hasPath(2, 18, 18, 2)).toBe(true);
    expect(grid.findPath(2, 10, 18, 10, again)).toBe(count);
    expect(Array.from(again.subarray(0, count * 3))).toEqual(
      Array.from(full.subarray(0, count * 3)),
    );
    const changed = grid.findPath(2, 10, 2, 18, again);
    expect(changed).toBe(2);
    expect(grid.findPath(2, 10, 18, 10, again)).toBe(count);
    expect(Array.from(again.subarray(0, count * 3))).toEqual(
      Array.from(full.subarray(0, count * 3)),
    );
    grid.removeObstacle(obstacle);
    expect(grid.findPath(2, 10, 18, 10, again)).toBe(2);
    grid.buildFlat(3);
    expect(grid.findPath(2, 10, 18, 10, again)).toBe(2);
    expect(again[1]).toBe(3);
    expect(again[4]).toBe(3);
  });

  it('findPath has small median heap growth over warmed windows', () => {
    const grid = createNavGrid({ min: [0, 0], max: [5, 5] });
    grid.buildFlat();
    const out = new Float32Array(300);
    // Use the same loop for warm-up and measurement. Changing integer endpoints
    // also covers search and smoothing without boxing fractional test arguments.
    function runWindow(changing: boolean): number {
      let hits = 0;
      for (let i = 0; i < 20000; i += 1)
        hits += grid.findPath(changing ? 1 + (i & 1) : 1, 1, 4, 4, out);
      return hits;
    }
    for (const changing of [false, true]) {
      let hits = runWindow(changing);
      const growth: number[] = [];
      for (let w = 0; w < 5; w += 1) {
        const before = heapUsed();
        hits += runWindow(changing);
        growth.push(heapUsed() - before);
      }
      growth.sort((a, b) => a - b);
      expect(growth[2], changing ? 'changing endpoints' : 'cached path').toBeLessThan(100000);
      expect(hits).toBe(240000);
    }
  });
});
