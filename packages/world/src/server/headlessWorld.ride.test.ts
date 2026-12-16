import { describe, expect, it } from 'vitest';

import { readWorld } from '../format.js';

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

/** The yard with a motorbike that has a seat (facing its front) and a crate with no seat. */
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
      placement: { position: [0, 0.01, 0], yaw: 90, scale: 1 },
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

/**
 * A quaternion's yaw about y.
 *
 * @param q The quaternion, x y z w.
 * @returns Degrees.
 */
function yawOf(q: readonly number[]): number {
  const [x, y, z, w] = q;
  return (Math.atan2(2 * (w * y + x * z), 1 - 2 * (y * y + x * x)) * 180) / Math.PI;
}

describe('openHeadlessWorld with a rider', () => {
  it("carries a rider's entity on the machine's base turned as the seat is, snaps the first step, and takes it off", async () => {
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
    });
    expect(opened.state().skipped).toEqual([]);
    // The crate has no seat; the bike has one. Entity 7 sits; entity 8 takes the seat from it.
    expect(opened.ride(1, 7)).toBe(false);
    expect(opened.ride(0, 7)).toBe(true);
    expect(opened.riderOf(0)).toBe(7);
    expect(opened.seatOf(7)).toBe(0);
    expect(opened.ride(0, 8)).toBe(true);
    expect(opened.riderOf(0)).toBe(8);
    expect(opened.seatOf(7)).toBe(-1);
    expect(opened.ride(0, 7)).toBe(true);
    expect(opened.seatOf(8)).toBe(-1);
    expect(opened.state().riders).toBe(1);
    const written: { entity: number; at: number[]; turn: number[]; snap: boolean }[] = [];
    const write = (
      entity: number,
      x: number,
      y: number,
      z: number,
      qx: number,
      qy: number,
      qz: number,
      qw: number,
      snap: boolean,
    ): void => {
      written.push({ entity, at: [x, y, z], turn: [qx, qy, qz, qw], snap });
    };
    // At rest: the entity on the bike's base (its placement, half the height under the body's middle), turned as
    // the bike is (yaw 90: the seat faces the bike's front), the first step a snap.
    engine.step(0);
    for (let i = 1; i <= 60; i += 1) {
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    opened.riders(write);
    expect(written).toHaveLength(1);
    expect(written[0]?.entity).toBe(7);
    expect(written[0]?.snap).toBe(true);
    // (the base a centimetre or two under its placement once the wheels have settled)
    expect(Math.abs(written[0]?.at[0] ?? 1)).toBeLessThan(0.02);
    expect(Math.abs(written[0]?.at[2] ?? 1)).toBeLessThan(0.02);
    expect(Math.abs(written[0]?.at[1] ?? 1)).toBeLessThan(0.06);
    expect(Math.round(yawOf(written[0]?.turn ?? [0, 0, 0, 1]))).toBe(90);
    // Driven three seconds along its heading (+x): the entity goes with it, its turn the bike's, no snap.
    opened.balance(0, true);
    for (let i = 61; i <= 240; i += 1) {
      opened.thing('drive', 0, 0, 0, 1);
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    written.length = 0;
    opened.riders(write);
    expect(written[0]?.snap).toBe(false);
    expect(written[0]?.at[0] ?? 0).toBeGreaterThan(4);
    expect(Math.abs(written[0]?.at[2] ?? 1)).toBeLessThan(0.5);
    expect(written[0]?.at[1] ?? 1).toBeLessThan(0.3);
    expect(Math.abs(yawOf(written[0]?.turn ?? [0, 0, 0, 1]) - 90)).toBeLessThan(10);
    // The rider's hips: the seat spot (0, 0.806, -0.253 in the bike's frame, a quarter turn about y: -0.253 along
    // z becomes +0.253 along... the bike's z axis points along -x at yaw 90, so the spot sits 0.253 m behind along +x)
    // shifted 2 cm up as the ride asked; the seat moves at the bike's speed.
    expect(opened.ride(0, 7, { seatShift: { x: 0, y: 0.02, z: 0 } })).toBe(true);
    const hips = new Float32Array(7);
    expect(opened.riderHips(7, hips)).toBe(true);
    const base = written[0]?.at ?? [0, 0, 0];
    expect(hips[1] - (base[1] ?? 0)).toBeCloseTo(0.806 + 0.02, 1);
    expect(Math.hypot(hips[0] - (base[0] ?? 0), hips[2] - (base[2] ?? 0))).toBeCloseTo(0.253, 1);
    const speed = new Float32Array(3);
    expect(opened.riderVelocity(7, speed)).toBe(true);
    expect(speed[0]).toBeGreaterThan(3);
    expect(opened.riderHips(9, hips)).toBe(false);
    expect(opened.riderVelocity(9, speed)).toBe(false);
    // Off the seat: nothing is written for it.
    expect(opened.ride(0, 0)).toBe(true);
    expect(opened.riderOf(0)).toBe(0);
    expect(opened.seatOf(7)).toBe(-1);
    written.length = 0;
    opened.riders(write);
    expect(written).toHaveLength(0);
    opened.dispose();
    await engine.dispose();
  }, 20_000);
});
