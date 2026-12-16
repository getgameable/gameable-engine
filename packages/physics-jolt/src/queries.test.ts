import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { loadJolt, type JoltModule } from './jolt.js';
import { createPhysicsWorld, type PhysicsWorld, type QueryShape } from './world.js';
let jolt: JoltModule;
let world: PhysicsWorld;
beforeAll(async () => {
  jolt = await loadJolt();
});
afterEach(() => {
  world.dispose();
  vi.restoreAllMocks();
});
function setup(): void {
  world = createPhysicsWorld(jolt, { maxBodies: 64 });
  world.addBody({
    id: 1,
    shape: 'box',
    dims: [10, 0.5, 10],
    position: [0, -0.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 1,
    mask: 0xffff,
    friction: 0,
    restitution: 0,
  });
}
const shapes: QueryShape[] = [
  { kind: 'sphere', radius: 0.5 },
  { kind: 'box', halfExtents: [0.5, 0.5, 0.5] },
  { kind: 'capsule', radius: 0.25, halfHeight: 0.25 },
  { kind: 'cylinder', radius: 0.5, halfHeight: 0.5 },
];
it.each(shapes)('casts $kind onto the floor with distance, normal and masks', (shape) => {
  setup();
  const hit = world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, -2, 0], 10, 1);
  expect(hit?.body).toBe(1);
  expect(hit?.distance).toBeCloseTo(2.5, 2);
  expect(hit?.ny).toBeCloseTo(1, 3);
  expect(hit?.py).toBeCloseTo(0, 2);
  expect(world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, -1, 0], 2, 1)).toBeNull();
  expect(world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, 1, 0], 10, 1)).toBeNull();
  expect(world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, -1, 0], 10, 2)).toBeNull();
  expect(world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, 0, 0], 10, 1)).toBeNull();
  expect(world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, -1, 0], 10, 1)).toBe(hit);
});
it.each(shapes)('overlaps $kind with deduplication, masks and required capacity', (shape) => {
  setup();
  const out = new Uint32Array(4);
  expect(world.overlapShapeInto(shape, [0, 0.1, 0], [0, 0, 0, 1], 1, out)).toBe(1);
  expect(out[0]).toBe(1);
  expect(world.overlapShapeInto(shape, [0, 0.1, 0], [0, 0, 0, 1], 1, new Uint32Array(0))).toBe(1);
  expect(world.overlapShapeInto(shape, [0, 0.1, 0], [0, 0, 0, 1], 2, out)).toBe(0);
  expect(world.overlapShapeInto(shape, [0, 2, 0], [0, 0, 0, 1], 1, out)).toBe(0);
});
it('applies rotations to casts and overlaps', () => {
  setup();
  const shape: QueryShape = { kind: 'box', halfExtents: [1, 0.2, 0.2] };
  const q = [0, 0, Math.SQRT1_2, Math.SQRT1_2] as const;
  expect(world.castShape(shape, [0, 3, 0], q, [0, -1, 0], 10, 1)?.distance).toBeCloseTo(2, 2);
  expect(world.overlapShapeInto(shape, [0, 0.8, 0], q, 1, new Uint32Array(1))).toBe(1);
});
it('caches repeated queries and releases a bounded cache', () => {
  setup();
  const shapesCreated = vi.spyOn(jolt, 'SphereShape');
  const castsCreated = vi.spyOn(jolt, 'RShapeCast');
  const shape = shapes[0];
  const out = new Uint32Array(1);
  for (let i = 0; i < 100; i += 1) {
    world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, -1, 0], 10, 1);
    world.overlapShapeInto(shape, [0, 0.1, 0], [0, 0, 0, 1], 1, out);
  }
  expect(shapesCreated).toHaveBeenCalledTimes(1);
  expect(castsCreated).toHaveBeenCalledTimes(1);
  const destroy = vi.spyOn(jolt, 'destroy');
  for (let i = 1; i <= 40; i += 1)
    world.castShape(
      { kind: 'sphere', radius: i / 100 },
      [0, 3, 0],
      [0, 0, 0, 1],
      [0, -1, 0],
      10,
      1,
    );
  const before = destroy.mock.calls.filter(([v]) => v instanceof jolt.RShapeCast).length;
  expect(before).toBe(9);
  world.dispose();
  expect(destroy.mock.calls.filter(([v]) => v instanceof jolt.RShapeCast)).toHaveLength(41);
});
it('maps large host-owned body ids without allocating an id-sized array', () => {
  setup();
  world.addBody({
    id: 1 << 30,
    shape: 'box',
    dims: [0.2, 0.2, 0.2],
    position: [2, 1, 0],
    rotation: [0, 0, 0, 1],
    mass: 1,
    kind: 'dynamic',
    layer: 2,
    mask: 0,
    friction: 0,
    restitution: 0,
  });
  const out = new Uint32Array(2);
  expect(world.castShape(shapes[0], [2, 3, 0], [0, 0, 0, 1], [0, -1, 0], 10, 2)?.body).toBe(
    1 << 30,
  );
  expect(world.overlapShapeInto(shapes[0], [2, 1, 0], [0, 0, 0, 1], 2, out)).toBe(1);
  expect(out[0]).toBe(1 << 30);
});

it('maps actual ragdoll parts identically to raycast and sphere overlap', () => {
  setup();
  const ragdoll = world.createRagdoll({
    layer: 2,
    mask: 0,
    parts: [
      {
        name: 'part',
        parent: -1,
        mass: 1,
        shape: { kind: 'capsule', a: [2, 1, 0], b: [2, 1.5, 0], radius: 0.2 },
        restPosition: [2, 1, 0],
        restRotation: [0, 0, 0, 1],
        limit: null,
      },
    ],
  });
  const ray = world.raycast([2, 3, 0], [0, -1, 0], 10, 2)!;
  const id = ray.body;
  const out = new Uint32Array(4);
  expect(world.castShape(shapes[0], [2, 3, 0], [0, 0, 0, 1], [0, -1, 0], 10, 2)?.body).toBe(id);
  expect(world.overlapShapeInto(shapes[0], [2, 1.2, 0], [0, 0, 0, 1], 2, out)).toBe(1);
  expect(out[0]).toBe(id);
  expect(world.overlapSphereInto([2, 1.2, 0], 0.5, 2, out)).toBe(1);
  expect(out[0]).toBe(id);
  expect(world.ragdollPartOf(id)).toEqual({ ragdoll, part: 0 });
});

it('updates cached cast bounds as its position and rotation change', () => {
  setup();
  const shape: QueryShape = { kind: 'box', halfExtents: [1, 0.2, 0.2] };
  expect(world.castShape(shape, [0, 3, 0], [0, 0, 0, 1], [0, -1, 0], 10, 1)?.distance).toBeCloseTo(
    2.8,
    2,
  );
  expect(
    world.castShape(shape, [5, 4, 0], [0, 0, Math.SQRT1_2, Math.SQRT1_2], [0, -1, 0], 10, 1)
      ?.distance,
  ).toBeCloseTo(3, 2);
});
