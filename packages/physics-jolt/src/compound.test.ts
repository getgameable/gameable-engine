import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { loadJolt, type JoltModule } from './jolt.js';
import { compoundShapeFromHulls } from './mesh.js';
import { BODY_STRIDE, createPhysicsWorld, type BodyArgs, type PhysicsWorld } from './world.js';

let jolt: JoltModule;
const live: PhysicsWorld[] = [];

beforeAll(async () => {
  jolt = await loadJolt();
}, 60_000);

afterEach(() => {
  while (live.length > 0) live.pop()?.dispose();
});

/**
 * The eight corners of a box, as points.
 *
 * @param lo The low corner.
 * @param hi The high corner.
 * @returns Twenty-four numbers.
 */
function box(lo: readonly number[], hi: readonly number[]): Float32Array {
  const out: number[] = [];
  for (const x of [lo[0], hi[0]])
    for (const y of [lo[1], hi[1]]) for (const z of [lo[2], hi[2]]) out.push(x, y, z);
  return new Float32Array(out);
}

/** A table a metre long: four legs 0.7 m tall and a top 0.1 m thick on them. */
const TABLE = [
  box([-0.5, 0, -0.2], [-0.44, 0.7, -0.14]),
  box([0.44, 0, -0.2], [0.5, 0.7, -0.14]),
  box([-0.5, 0, 0.14], [-0.44, 0.7, 0.2]),
  box([0.44, 0, 0.14], [0.5, 0.7, 0.2]),
  box([-0.5, 0.7, -0.2], [0.5, 0.8, 0.2]),
];

/**
 * A world with a floor whose top is at y = 0, the table standing on it, and a ball.
 *
 * @param ballY Where the ball starts, over the table's middle.
 * @returns The world and where the ball rests after four seconds.
 */
function restOf(ballY: number): number {
  const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0], maxBodies: 64 });
  live.push(world);
  const base: Omit<BodyArgs, 'id' | 'shape' | 'dims' | 'position'> = {
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 1,
    mask: 0xffff,
    friction: 0.6,
    restitution: 0,
  };
  world.addBody({ ...base, id: 1, shape: 'box', dims: [10, 0.5, 10], position: [0, -0.5, 0] });
  const table = compoundShapeFromHulls(jolt, TABLE);
  world.addBody({
    ...base,
    id: 2,
    shape: 'convex',
    dims: [],
    position: [0, 0, 0],
    geometry: table,
  });
  table.Release();
  world.addBody({
    ...base,
    id: 3,
    shape: 'sphere',
    dims: [0.1],
    position: [0, ballY, 0],
    mass: 1,
    kind: 'dynamic',
    layer: 2,
  });
  for (let i = 0; i < 240; i += 1) world.step(1 / 60);
  const rows = new Float32Array(BODY_STRIDE);
  world.readBodies(rows);
  return rows[2];
}

describe('compoundShapeFromHulls', () => {
  it('leaves open what is open between the hulls: a ball under the top rests on the floor', () => {
    expect(restOf(0.4)).toBeCloseTo(0.1, 1);
  });

  it('is solid where a hull is: a ball dropped on the top rests on it', () => {
    expect(restOf(1.5)).toBeCloseTo(0.9, 1);
  });

  it('backs a body that moves, and gives the one hull when only one could be built', () => {
    const world = createPhysicsWorld(jolt, { gravity: [0, -9.81, 0], maxBodies: 64 });
    live.push(world);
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
      friction: 0.6,
      restitution: 0,
    });
    const table = compoundShapeFromHulls(jolt, TABLE);
    world.addBody({
      id: 2,
      shape: 'convex',
      dims: [],
      position: [0, 0.5, 0],
      rotation: [0, 0, 0, 1],
      mass: 20,
      kind: 'dynamic',
      layer: 2,
      mask: 0xffff,
      friction: 0.6,
      restitution: 0,
      geometry: table,
    });
    table.Release();
    for (let i = 0; i < 240; i += 1) world.step(1 / 60);
    const rows = new Float32Array(BODY_STRIDE);
    world.readBodies(rows);
    // It fell the half metre and stands on its legs: its own origin (the foot of its legs) on the floor.
    expect(Math.abs(rows[2])).toBeLessThan(0.03);
    const one = compoundShapeFromHulls(jolt, [TABLE[4], new Float32Array(6)]);
    expect(one.GetSubShapeIDBitsRecursive()).toBe(0);
    one.Release();
    expect(() => compoundShapeFromHulls(jolt, [new Float32Array(6)])).toThrow(/no hull/);
  });
});
