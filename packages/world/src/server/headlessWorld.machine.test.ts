import { describe, expect, it } from 'vitest';

import { readWorld } from '../format.js';
import { WORLD_BODY_BASE } from '../ids.js';

/**
 * A plain glb of one mesh under a node (the test's own writer).
 *
 * @param positions Metres, three a point.
 * @param indices Three a triangle.
 * @param node The node's own fields (a translation, a scale).
 * @returns The file's bytes.
 */
function glb(positions: Float32Array, indices: Uint32Array, node: object = {}): ArrayBuffer {
  const pos = new Uint8Array(positions.buffer.slice(0));
  const idx = new Uint8Array(indices.buffer.slice(0));
  const doc = {
    asset: { version: '2.0' },
    nodes: [{ name: 'shape', mesh: 0, ...node }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: positions.length / 3, type: 'VEC3' },
      { bufferView: 1, componentType: 5125, count: indices.length, type: 'SCALAR' },
    ],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: pos.byteLength },
      { buffer: 0, byteOffset: pos.byteLength, byteLength: idx.byteLength },
    ],
    buffers: [{ byteLength: pos.byteLength + idx.byteLength }],
  };
  let json = JSON.stringify(doc);
  while (json.length % 4 !== 0) json += ' ';
  const jsonBytes = new TextEncoder().encode(json);
  const bin = new Uint8Array(pos.byteLength + idx.byteLength);
  bin.set(pos, 0);
  bin.set(idx, pos.byteLength);
  const total = 12 + 8 + jsonBytes.byteLength + 8 + bin.byteLength;
  const file = new ArrayBuffer(total);
  const view = new DataView(file);
  const bytes = new Uint8Array(file);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, total, true);
  view.setUint32(12, jsonBytes.byteLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(jsonBytes, 20);
  const at = 20 + jsonBytes.byteLength;
  view.setUint32(at, bin.byteLength, true);
  view.setUint32(at + 4, 0x004e4942, true);
  bytes.set(bin, at + 8);
  return file;
}

/**
 * A level square.
 *
 * @param half Metres each way from the middle.
 * @param y Its height.
 * @returns The points and the triangles.
 */
function square(half: number, y: number): { positions: Float32Array; indices: Uint32Array } {
  return {
    positions: new Float32Array([-half, y, -half, half, y, -half, half, y, half, -half, y, half]),
    indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
  };
}

/**
 * A closed box from `-h` to `h` each way (twelve triangles).
 *
 * @param h Metres each way from the middle.
 * @returns The points and the triangles.
 */
function cube(h: number): { positions: Float32Array; indices: Uint32Array } {
  const p: number[] = [];
  for (const x of [-h, h]) for (const y of [-h, h]) for (const z of [-h, h]) p.push(x, y, z);
  const faces = [
    [0, 1, 3, 2],
    [4, 6, 7, 5],
    [0, 4, 5, 1],
    [2, 3, 7, 6],
    [0, 2, 6, 4],
    [1, 5, 7, 3],
  ];
  const idx: number[] = [];
  for (const [a, b, c, d] of faces) idx.push(a, b, c, a, c, d);
  return { positions: new Float32Array(p), indices: new Uint32Array(idx) };
}

/** The yard with a motorbike on it: the parts test's bike (its root part's hull, its two wheels), and a crate. */
const record = readWorld({
  version: 1,
  id: 'yard',
  name: 'The yard',
  about: 'a test',
  place: {
    collision: { shape: 'mesh', file: 'place/collision.glb' },
    forms: { mesh: { file: 'place/place.glb' } },
    use: 'mesh',
    spawn: { position: [0, 0, 0], facing: 0 },
    walk: { shape: 'inside-collision' },
  },
  things: [
    {
      id: 'bike',
      label: 'motorbike',
      kind: 'vehicle',
      about: 'a motorbike',
      state: 'loose',
      placement: { position: [0, 0.01, 0], yaw: 0, scale: 1 },
      size: [1, 1, 2.5],
      forms: { mesh: { file: 'things/bike/thing.glb' } },
      use: 'mesh',
      body: {
        kind: 'dynamic',
        shape: 'hull',
        mass: 350,
        material: 'steel',
        hull: 'things/bike/hull.glb',
      },
      parts: [
        {
          id: 'body',
          parent: null,
          joint: null,
          forms: { mesh: { file: 'things/bike/thing.glb', node: 'body' } },
          box: { min: [-0.3, 0.35, -0.9], max: [0.3, 0.95, 0.9] },
          body: { shape: 'hull', hull: 'things/bike/parts/body.hull.glb', mass: 300 },
        },
      ],
      rider: {
        seat: { part: 'body', position: [0, 0.806, -0.253], forward: [0, 0, 1], up: [0, 1, 0] },
      },
      vehicle: {
        kind: 'motorbike',
        mass: 350,
        wheelbase: 1.829,
        steeringLimit: 14,
        wheels: [
          {
            part: 'body',
            axle: [0, 0.349, 0.917],
            radius: 0.349,
            width: 0.332,
            spin: null,
            travel: null,
            steer: null,
            driven: false,
            rise: { up: 0.045, down: 0.027 },
          },
          {
            part: 'body',
            axle: [0, 0.354, -0.912],
            radius: 0.354,
            width: 0.332,
            spin: null,
            travel: null,
            steer: null,
            driven: true,
            rise: { up: 0.05, down: 0.032 },
          },
        ],
      },
    },
    {
      id: 'crate',
      label: 'crate',
      kind: 'crate',
      about: 'a crate',
      state: 'loose',
      placement: { position: [6, 0, 0], yaw: 0, scale: 1 },
      size: [1, 1, 1],
      body: { kind: 'dynamic', shape: 'box', mass: 5, material: 'wood' },
    },
  ],
});

describe('openHeadlessWorld with a machine', () => {
  it("puts a motorbike on the physics' own controller with the page's recipe, drives it through the thing door, and moves and resets it", async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    const ground = square(60, 0);
    // The thing's model: a box the record's size, standing on its base (fit 1, no shift).
    const model = cube(0.5);
    const frame = cube(0.3);
    const files: Record<string, ArrayBuffer> = {
      'pkg://yard/place/collision.glb': glb(ground.positions, ground.indices),
      'pkg://yard/things/bike/thing.glb': glb(model.positions, model.indices, {
        translation: [0, 0.5, 0],
        scale: [1, 1, 2.5],
      }),
      // The root part's hull: the frame between the wheels, 0.35 to 0.95 m up, 1.8 m long.
      'pkg://yard/things/bike/parts/body.hull.glb': glb(frame.positions, frame.indices, {
        translation: [0, 0.65, 0],
        scale: [1, 1, 3],
      }),
    };
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://yard',
      file: (url) =>
        url in files ? Promise.resolve(files[url]) : Promise.reject(new Error(`no ${url}`)),
      physics: world,
      jolt: await loadJolt(),
      clock: () => 0,
      settle: true,
      rideSpeed: 12,
    });
    const state = opened.state();
    expect(state.skipped).toEqual([]);
    expect(state.machines).toBe(1);
    expect(state.shapes).toEqual({ box: 1, convex: 1, mesh: 0 });
    expect(opened.things).toEqual([WORLD_BODY_BASE + 1, WORLD_BODY_BASE + 2]);
    expect(opened.machineOf(0)).not.toBeNull();
    expect(opened.machineOf(1)).toBeNull();
    expect(opened.balance(0, true)).toBe(true);
    expect(opened.balance(1, true)).toBe(false);
    expect(opened.speedOf(0)).toBe(0);
    const rows = new Float32Array(64 * 15);
    const bikeAt = (): [number, number, number] => {
      const count = world.readBodies(rows);
      for (let i = 0; i < count; i += 1) {
        if (rows[i * 15] === WORLD_BODY_BASE + 1) {
          return [rows[i * 15 + 1], rows[i * 15 + 2], rows[i * 15 + 3]];
        }
      }
      return [NaN, NaN, NaN];
    };
    // Full throttle (z), no steering (x), no brake (y) for three seconds: it goes forward, upright.
    engine.step(0);
    for (let i = 1; i <= 180; i += 1) {
      opened.thing('drive', 0, 0, 0, 1);
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    const [x, y, z] = bikeAt();
    expect(z).toBeGreaterThan(4);
    expect(Math.abs(x)).toBeLessThan(0.5);
    expect(y).toBeGreaterThan(0.35);
    expect(y).toBeLessThan(0.75);
    expect(opened.speedOf(0)).toBeGreaterThan(3);
    // The crate stays where it was.
    expect(opened.speedOf(1)).toBe(0);
    // A move puts its base on the point; a reset puts it back where the package placed it.
    opened.thing('move', 0, 10, 0, -10);
    expect(bikeAt().map((v) => Math.round(v * 100) / 100)).toEqual([10, 0.5, -10]);
    opened.thing('reset', 0, 0, 0, 0);
    expect(bikeAt().map((v) => Math.round(v * 100) / 100)).toEqual([0, 0.51, 0]);
    // A thing with no controller takes a drive quietly; a thing off the list too.
    opened.thing('drive', 1, 0, 0, 1);
    opened.thing('drive', 7, 0, 0, 1);
    opened.dispose();
    expect(world.readBodies(rows)).toBe(0);
    await engine.dispose();
  }, 20_000);

  it("runs the engine's own driving layer on a machine the game has tuned: placed with a heading, ridden, it launches past the bare controller's speed; unridden it is let go", async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    const ground = square(60, 0);
    const model = cube(0.5);
    const frame = cube(0.3);
    const files: Record<string, ArrayBuffer> = {
      'pkg://yard/place/collision.glb': glb(ground.positions, ground.indices),
      'pkg://yard/things/bike/thing.glb': glb(model.positions, model.indices, {
        translation: [0, 0.5, 0],
        scale: [1, 1, 2.5],
      }),
      'pkg://yard/things/bike/parts/body.hull.glb': glb(frame.positions, frame.indices, {
        translation: [0, 0.65, 0],
        scale: [1, 1, 3],
      }),
    };
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://yard',
      file: (url) =>
        url in files ? Promise.resolve(files[url]) : Promise.reject(new Error(`no ${url}`)),
      physics: world,
      jolt: await loadJolt(),
      clock: () => 0,
      settle: true,
      rideSpeed: 12,
    });
    const handling = { topSpeed: 30, zeroToTwenty: 2, turnLow: 1.7, turnHigh: 0.62, grip: 7, slideGrip: 0.45 };
    const conditions = {
      surface: 1,
      balanced: true,
      playerDriven: false,
      mayReverse: true,
      boost: 0,
      boostSeconds: 0,
      gripScale: 1,
      gripSeconds: 0,
      powerOffSeconds: 0,
    };
    // The crate is no machine; the bike takes a handling and a place facing +x, and a rider.
    expect(opened.tune(1, conditions)).toBe(false);
    expect(opened.driveOf(0)).toBeNull();
    expect(
      opened.tune(0, {
        ...conditions,
        handling,
        place: { position: { x: 0, y: 0, z: 0 }, heading: Math.PI / 2 },
      }),
    ).toBe(true);
    expect(opened.state().tuned).toBe(1);
    const drive = opened.driveOf(0);
    expect(drive).not.toBeNull();
    expect(Math.abs((drive?.heading ?? 0) - Math.PI / 2)).toBeLessThan(0.01);
    expect(opened.ride(0, 7)).toBe(true);
    const rows = new Float32Array(64 * 15);
    const bikeAt = (): [number, number, number] => {
      const count = world.readBodies(rows);
      for (let i = 0; i < count; i += 1) {
        if (rows[i * 15] === WORLD_BODY_BASE + 1) {
          return [rows[i * 15 + 1], rows[i * 15 + 2], rows[i * 15 + 3]];
        }
      }
      return [NaN, NaN, NaN];
    };
    // Full throttle for three seconds through the layer: the launch takes it past the bare controller's 12 m/s
    // (0 to 20 in two seconds asked), along +x, upright.
    engine.step(0);
    for (let i = 1; i <= 180; i += 1) {
      opened.thing('drive', 0, 0, 0, 1);
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    const [x, y, z] = bikeAt();
    expect(x).toBeGreaterThan(20);
    expect(Math.abs(z)).toBeLessThan(2);
    expect(y).toBeGreaterThan(0.35);
    expect(drive?.speed ?? 0).toBeGreaterThan(14);
    expect(drive?.ridden).toBe(true);
    expect(drive?.balanced).toBe(true);
    // The rider off: nothing holds it; the layer says so and the controller is told.
    expect(opened.ride(0, 0)).toBe(true);
    opened.step(181 * (1000 / 60));
    expect(drive?.ridden).toBe(false);
    expect(drive?.balanced).toBe(false);
    expect(opened.machineOf(0)?.balanced).toBe(false);
    opened.dispose();
    expect(opened.state().tuned).toBe(0);
    await engine.dispose();
  }, 20_000);
});
