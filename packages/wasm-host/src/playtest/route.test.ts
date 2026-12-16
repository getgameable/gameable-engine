import { describe, expect, it } from 'vitest';

import { boxWorld, type Box } from '../testing/boxWorld';
import { CELL, LevelMap } from './levelmap';
import { Route } from './route';

/** A start platform, then a zig-zag of 2 m gaps, one of them a 1 m step up, to the goal. */
const ZIGZAG: Box[] = [
  { x: [-2, 2], z: [6, 10], top: 12 },
  { x: [-2, 2], z: [0, 4], top: 12 },
  { x: [4, 8], z: [0, 4], top: 13 },
  { x: [4, 8], z: [-6, -2], top: 13 },
];

const start = { x: 0, y: 12.9, z: 8 };
const goal = { x: 6, y: 15, z: -4 };
const reach = { carry: 3, rise: 1.2 };

/**
 * @param boxes The level.
 * @returns The level scanned.
 */
function scanned(boxes: Box[]): LevelMap {
  const map = new LevelMap();
  map.scan(boxWorld(boxes), start, goal, 8, 0, 12);
  return map;
}

describe('LevelMap', () => {
  it('maps the tops, the gaps and nothing below the floor', () => {
    const map = scanned([...ZIGZAG, { x: [-50, 50], z: [-50, 50], top: 0 }]);
    const on = map.cellAt(0, 8);
    expect(map.kind[on]).toBe(CELL.stand);
    expect(map.top[on]).toBeCloseTo(12, 3);
    expect(map.kind[map.cellAt(6, -4)]).toBe(CELL.stand);
    expect(map.top[map.cellAt(6, -4)]).toBeCloseTo(13, 3);
    // Between the first two platforms is the void, not the ground 12 m below.
    expect(map.kind[map.cellAt(0, 5)]).toBe(CELL.void);
  });

  it('stands on a floor whose triangles face down', () => {
    const map = scanned(ZIGZAG.map((box) => ({ ...box, facesDown: true })));
    expect(map.kind[map.cellAt(0, 8)]).toBe(CELL.stand);
  });

  it('reads a small thing standing on the ground as the ground', () => {
    const map = scanned([...ZIGZAG, { x: [-0.2, 0.2], z: [2.3, 2.7], top: 12.8 }]);
    const coin = map.cellAt(0, 2.5);
    expect(map.kind[coin]).toBe(CELL.stand);
    expect(map.top[coin]).toBeCloseTo(12, 3);
  });
});

describe('Route', () => {
  it('finds the way through a zig-zag and up a step', () => {
    const map = scanned(ZIGZAG);
    const route = new Route();
    expect(route.build(map, goal.x, goal.z, reach)).toBe(true);
    const fromStart = route.distanceAt(map, start.x, start.z);
    expect(Number.isFinite(fromStart)).toBe(true);
    // Longer than the straight line, which crosses the void.
    expect(fromStart).toBeGreaterThan(Math.hypot(goal.x - start.x, goal.z - start.z));
    expect(route.gapFrom(map, start.x, start.z)).toBeNull();
  });

  it('routes to safe ground beside a goal on a hazard', () => {
    const map = scanned(ZIGZAG);
    const hazard = map.cellAt(goal.x, goal.z);
    map.hazard[hazard] = 1;
    expect(map.kind[hazard + 1]).toBe(CELL.stand);
    const route = new Route();
    expect(route.build(map, goal.x, goal.z, reach)).toBe(true);
    expect(map.hazard[route.goal]).toBe(0);
    expect(Number.isFinite(route.dist[map.cellAt(start.x, start.z)])).toBe(true);
  });

  it('heads for the far side of the next jump', () => {
    const map = scanned(ZIGZAG);
    const route = new Route();
    route.build(map, goal.x, goal.z, reach);
    const waypoint = { set: false, x: 0, y: 0, z: 0, jump: false };
    // Near the start platform's far edge: the next thing is the jump to the second platform.
    expect(route.waypoint(map, 0, 6.5, waypoint)).toBe(true);
    expect(waypoint.jump).toBe(true);
    expect(waypoint.z).toBeLessThanOrEqual(4.01);
    expect(waypoint.z).toBeGreaterThanOrEqual(0);
    // On the second platform the way goes right, up the step.
    route.waypoint(map, 0, 2, waypoint);
    expect(waypoint.x).toBeGreaterThan(0);
  });

  it('gets nearer the goal along the route', () => {
    const map = scanned(ZIGZAG);
    const route = new Route();
    route.build(map, goal.x, goal.z, reach);
    const a = route.distanceAt(map, 0, 8);
    const b = route.distanceAt(map, 0, 2);
    const c = route.distanceAt(map, 6, 2);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(route.distanceAt(map, 6, -4)).toBeLessThan(1);
  });

  it('says where the route breaks when a gap is too wide', () => {
    const wide: Box[] = [
      { x: [-2, 2], z: [6, 10], top: 12 },
      { x: [-2, 2], z: [-3, 1], top: 12 },
    ];
    const map = new LevelMap();
    map.scan(boxWorld(wide), start, { x: 0, y: 13, z: -1 }, 8, 0, 12);
    const route = new Route();
    route.build(map, 0, -1, reach);
    expect(route.distanceAt(map, start.x, start.z)).toBe(Number.POSITIVE_INFINITY);
    const gap = route.gapFrom(map, start.x, start.z);
    expect(gap).not.toBeNull();
    expect(gap?.gap ?? 0).toBeGreaterThan(4.4);
    expect(gap?.gap ?? 0).toBeLessThan(5.6);
    expect(gap?.z ?? 0).toBeGreaterThan(5.5);
  });
});
