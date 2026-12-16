import { afterEach, beforeAll, expect, it } from 'vitest';
import { loadJolt, type JoltModule } from '../jolt.js';
import { createPhysicsWorld, type PhysicsWorld, type BodyArgs } from '../world.js';
import { joltMoveQuery } from './moveQuery.js';
let jolt: JoltModule, world: PhysicsWorld;
beforeAll(async () => {
  jolt = await loadJolt();
});
afterEach(() => {
  world.dispose();
});
function box(id: number, x: number, overrides: Partial<BodyArgs> = {}): void {
  world.addBody({
    id,
    shape: 'box',
    dims: [0.5, 2, 2],
    position: [x, 0, 0],
    rotation: [0, 0, 0, 1],
    kind: 'static',
    mass: 0,
    layer: 1,
    mask: 0xffff,
    friction: 0,
    restitution: 0,
    ...overrides,
  });
}
it('reports real penetration axis/depth and resolves outward-facing sweeps', () => {
  world = createPhysicsWorld(jolt);
  box(1, 0.5);
  const q = joltMoveQuery(
    world,
    { radius: 0.35, halfHeight: 0.55 },
    { mask: 1, surfaces: new Map([[1, { isPawn: true, canStepUp: false, walkableFloorZ: 2 }]]) },
  );
  const overlaps = q.overlap({ x: -0.25, y: 0, z: 0 });
  expect(overlaps).toHaveLength(1);
  expect(overlaps[0].normal.x).toBeCloseTo(-1, 3);
  expect(overlaps[0].depth).toBeCloseTo(0.1, 3);
  expect(overlaps[0].isPawn).toBe(true);
  const h = q.sweep({ x: -0.25, y: 0, z: 0 }, { x: 0.1, y: 0, z: 0 });
  expect(h?.startPenetrating).toBe(true);
  expect(h?.depth).toBeCloseTo(0.1, 3);
  expect(h?.canStepUp).toBe(false);
  expect(h?.walkableFloorZ).toBe(2);
  expect(q.sweep({ x: -0.25, y: 0, z: 0 }, { x: -0.2, y: 0, z: 0 })).toBeNull();
  expect(q.overlap({ x: -0.3515, y: 0, z: 0 })).toHaveLength(0);
});
it('filters self, sensors and reciprocal nonblocking bodies before closest-hit selection', () => {
  world = createPhysicsWorld(jolt);
  box(1, 0, { kind: 'kinematic', mass: 1 });
  box(2, 1, { flags: { sensor: true } });
  box(3, 2, { mask: 2 });
  box(4, 4);
  const q = joltMoveQuery(
    world,
    { radius: 0.35, halfHeight: 0.55 },
    { mask: 1, ignoreBody: 1, layer: 4 },
  );
  const h = q.sweep({ x: 0, y: 0, z: 0 }, { x: 6, y: 0, z: 0 });
  expect(h?.entity).toBe(4);
  expect(h?.distance).toBeCloseTo(3.15, 2);
  const ray = q.raycast({ x: 0, y: 0, z: 0 }, { x: 6, y: 0, z: 0 });
  expect(ray?.entity).toBe(4);
  expect(ray?.distance).toBeCloseTo(3.5, 5);
  expect(q.overlap({ x: 0, y: 0, z: 0 })).toHaveLength(0);
  expect(q.overlap({ x: 1, y: 0, z: 0 })).toHaveLength(0);
});
it('returns required contact capacity and no stale results for empty masks', () => {
  world = createPhysicsWorld(jolt);
  box(1, 0.5);
  const shape = { kind: 'capsule', radius: 0.35, halfHeight: 0.55 } as const;
  expect(
    world.overlapShapeContactsInto(shape, [-0.25, 0, 0], [0, 0, 0, 1], 1, new Float64Array(0)),
  ).toBe(1);
  const rows = new Float64Array(5);
  expect(world.overlapShapeContactsInto(shape, [-0.25, 0, 0], [0, 0, 0, 1], 1, rows)).toBe(1);
  expect(rows[0]).toBe(1);
  expect(rows[1]).toBeCloseTo(-1, 3);
  expect(rows[4]).toBeCloseTo(0.1, 3);
  expect(world.overlapShapeContactsInto(shape, [-0.25, 0, 0], [0, 0, 0, 1], 0, rows)).toBe(0);
});
