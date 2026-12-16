import { describe, expect, it, vi } from 'vitest';

import { readWorld } from '../format.js';
import { WORLD_BODY_BASE } from '../ids.js';

// Records whether anything loaded three/webgpu, and lets the real module through.
const threeLoads = vi.hoisted(() => ({ count: 0 }));
vi.mock('three/webgpu', async (importOriginal) => {
  threeLoads.count += 1;
  return importOriginal();
});

/**
 * A plain collision glb of one mesh (the test's own writer: the file format the reader takes).
 *
 * @param positions Metres, three a point.
 * @param indices Three a triangle.
 * @returns The file's bytes.
 */
function glb(positions: Float32Array, indices: Uint32Array): ArrayBuffer {
  const pos = new Uint8Array(positions.buffer.slice(0));
  const idx = new Uint8Array(indices.buffer.slice(0));
  const doc = {
    asset: { version: '2.0' },
    nodes: [{ name: 'ground', mesh: 0 }],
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

/** A level square of ground at y = 0, `half` metres each way, as two triangles. */
function ground(half: number): { positions: Float32Array; indices: Uint32Array } {
  return {
    positions: new Float32Array([-half, 0, -half, half, 0, -half, half, 0, half, -half, 0, half]),
    indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
  };
}

/**
 * The same ground in squares, so it is cut into many pieces.
 *
 * @param half Metres each way.
 * @param cell A square's side.
 * @returns Points and triangles.
 */
function groundInSquares(
  half: number,
  cell: number,
): { positions: Float32Array; indices: Uint32Array } {
  const side = Math.round((half * 2) / cell);
  const positions = new Float32Array((side + 1) * (side + 1) * 3);
  const indices = new Uint32Array(side * side * 6);
  for (let j = 0; j <= side; j += 1) {
    for (let i = 0; i <= side; i += 1) {
      positions.set([-half + i * cell, 0, -half + j * cell], (j * (side + 1) + i) * 3);
    }
  }
  for (let j = 0; j < side; j += 1) {
    for (let i = 0; i < side; i += 1) {
      const a = j * (side + 1) + i;
      const b = a + side + 1;
      indices.set([a, b + 1, a + 1, a, b, b + 1], (j * side + i) * 6);
    }
  }
  return { positions, indices };
}

/** A record of one place with a mesh collision and two loose things: a crate that moves, a plinth that does not. */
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
      id: 'crate',
      label: 'crate',
      kind: 'crate',
      about: 'a crate',
      state: 'loose',
      placement: { position: [2, 3, 0], yaw: 0, scale: 1 },
      size: [1, 1, 1],
      body: { kind: 'dynamic', shape: 'box', mass: 5, material: 'wood' },
    },
    {
      id: 'plinth',
      label: 'plinth',
      kind: 'plinth',
      about: 'a plinth',
      state: 'loose',
      placement: { position: [-4, 0, 0], yaw: 90, scale: 1 },
      size: [1, 2, 1],
      body: { kind: 'static', shape: 'box', mass: 0, material: 'stone' },
    },
  ],
});

describe('openHeadlessWorld', () => {
  it("builds a package's collision and its loose things in a Jolt world without three.js, and a crate lands on the ground", async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    expect(threeLoads.count).toBe(0);
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    const file = glb(ground(40).positions, ground(40).indices);
    const reads: string[] = [];
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://yard',
      file: (url) => {
        reads.push(url);
        return Promise.resolve(file);
      },
      physics: world,
      jolt: await loadJolt(),
      clock: () => 0,
      settle: true,
    });
    expect(reads).toEqual(['pkg://yard/place/collision.glb']);
    expect(opened.things).toEqual([WORLD_BODY_BASE + 1, WORLD_BODY_BASE + 2]);
    const state = opened.state();
    expect(state.things).toBe(2);
    expect(state.pieces).not.toBeNull();
    // (the ground round the start is in before it returns: a piece or more built)
    expect(state.pieces?.built ?? 0).toBeGreaterThan(0);
    // The crate falls from 3.5 m onto the ground and rests on it, half a metre up; the plinth never moves.
    const pose = new Float32Array(7);
    let moved = 0;
    engine.step(0);
    for (let i = 1; i <= 240; i += 1) {
      opened.step(i * (1000 / 60));
      opened.notices((event) => {
        if (event.kind !== 'moved' || event.thing !== 0) return;
        expect(world.readBodyPose(WORLD_BODY_BASE + 1, pose, 0)).toBe(true);
        const { x, z } = event.rotation;
        expect(event.position.y).toBeCloseTo(pose[1] - (1 - 2 * (x * x + z * z)) * 0.5, 5);
        moved += 1;
      });
      engine.step(i * (1000 / 60));
    }
    expect(moved).toBeGreaterThan(0);
    const rows = new Float32Array(64 * 15);
    const count = world.readBodies(rows);
    let crateY = NaN;
    for (let i = 0; i < count; i += 1) {
      if (rows[i * 15] === WORLD_BODY_BASE + 1) crateY = rows[i * 15 + 2];
    }
    expect(crateY).toBeGreaterThan(0.4);
    expect(crateY).toBeLessThan(0.6);
    opened.dispose();
    expect(world.readBodies(rows)).toBe(0);
    await engine.dispose();
    expect(threeLoads.count).toBe(0);
  }, 20_000);

  it('opens a place with no mesh collision as the things alone', async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({})] });
    const flat = readWorld({
      version: 1,
      id: 'flat',
      name: 'Flat',
      about: 'a test',
      place: {
        collision: { shape: 'plane', height: 0 },
        forms: { mesh: { file: 'place/place.glb' } },
        use: 'mesh',
        spawn: { position: [0, 0, 0], facing: 0 },
        walk: { shape: 'inside-collision' },
      },
      things: [],
    });
    const opened = await openHeadlessWorld({
      record: flat,
      base: 'pkg://flat/',
      file: () => Promise.reject(new Error('nothing to read')),
      physics: engine.modules.get('physics'),
      jolt: await loadJolt(),
    });
    expect(opened.pieces).toBeNull();
    expect(opened.step(16)).toBe(0);
    expect(opened.state()).toMatchObject({ pieces: null, things: 0, placed: 0 });
    opened.dispose();
    await engine.dispose();
  }, 20_000);
});

describe('a character held out of the simulation, far from the start', () => {
  it('has its ground brought in under it, as a walking one has', async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    const squares = groundInSquares(120, 4);
    const file = glb(squares.positions, squares.indices);
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://yard',
      file: () => Promise.resolve(file),
      physics: world,
      jolt: await loadJolt(),
      clock: () => 0,
    });
    // A game holds its hero at a start a person placed 80 m from the package's own, its body
    // taken out of the simulation until a ray down from the start finds a floor.
    const hero = 7;
    const start: [number, number, number] = [80, 1, 9];
    world.addBody({
      id: hero,
      shape: 'capsule',
      dims: [0.35, 0.8],
      position: start,
      rotation: [0, 0, 0, 1],
      mass: 70,
      kind: 'character',
      layer: 1,
      mask: 0xffff,
      friction: 0.5,
      restitution: 0,
    });
    world.setEnabled(hero, false);
    const floorUnder = (x: number, z: number): boolean =>
      world.raycast([x, 1.05, z], [0, -1, 0], 50, 0xffff) !== null;
    // (the package's start has its ground from the load; the placed one has none yet)
    expect(floorUnder(0, 0)).toBe(true);
    expect(floorUnder(start[0], start[2])).toBe(false);
    engine.step(0);
    for (let i = 1; i <= 120; i += 1) {
      world.setTransform(hero, start, [0, 0, 0, 1], true);
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    expect(floorUnder(start[0], start[2])).toBe(true);
    // Put back, it stands on that ground.
    world.setEnabled(hero, true);
    for (let i = 121; i <= 240; i += 1) {
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    const pose = new Float32Array(7);
    expect(world.readBodyPose(hero, pose, 0)).toBe(true);
    expect(pose[1]).toBeGreaterThan(0.5);
    opened.dispose();
    await engine.dispose();
  }, 20_000);

  it('has its ground in when the world opens, if it was held there already', async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    world.addBody({
      id: 7,
      shape: 'capsule',
      dims: [0.35, 0.8],
      position: [80, 1, 9],
      rotation: [0, 0, 0, 1],
      mass: 70,
      kind: 'character',
      layer: 1,
      mask: 0xffff,
      friction: 0.5,
      restitution: 0,
    });
    world.setEnabled(7, false);
    const squares = groundInSquares(120, 4);
    const file = glb(squares.positions, squares.indices);
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://yard',
      file: () => Promise.resolve(file),
      physics: world,
      jolt: await loadJolt(),
      clock: () => 0,
    });
    expect(world.raycast([80, 1.05, 9], [0, -1, 0], 50, 0xffff)).not.toBeNull();
    // (and only there: ground nothing stands on is still out)
    expect(world.raycast([-80, 1.05, 9], [0, -1, 0], 50, 0xffff)).toBeNull();
    opened.dispose();
    await engine.dispose();
  }, 20_000);
});
