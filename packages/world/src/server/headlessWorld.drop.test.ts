import { describe, expect, it } from 'vitest';

import { readWorld } from '../format.js';
import { DROP_BODY_BASE, WORLD_BODY_BASE } from '../ids.js';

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

/** A level square at `y`, `half` metres each way. */
function square(half: number, y: number): { positions: Float32Array; indices: Uint32Array } {
  return {
    positions: new Float32Array([-half, y, -half, half, y, -half, half, y, half, -half, y, half]),
    indices: new Uint32Array([0, 2, 1, 0, 3, 2]),
  };
}

/** A closed box from `-h` to `h` each way (twelve triangles). */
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

/**
 * The yard with a painted platform dropped over it 2 m up, a placed cypress list, and a vase with its own hull.
 */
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
  grounds: [
    {
      id: 'deck',
      name: 'the deck',
      file: 'deck.glb',
      position: [10, 2, 0],
      shape: { file: 'deck-shape.glb', ceiling: 3, cuts: [[7, 9, 1.5, 2.5, -3, -1]] },
    },
  ],
  placements: [{ list: 'trees.json', folder: 'trees/', cell: 40, bodies: true }],
  things: [
    {
      id: 'vase',
      label: 'vase',
      kind: 'vase',
      about: 'a vase',
      state: 'loose',
      placement: { position: [-4, 0, 0], yaw: 0, scale: 1 },
      size: [1, 1, 1],
      forms: { mesh: { file: 'things/vase/thing.glb' } },
      use: 'mesh',
      body: {
        kind: 'dynamic',
        shape: 'hull',
        mass: 2,
        material: 'clay',
        hull: 'things/vase/hull.glb',
      },
    },
    {
      id: 'crate',
      label: 'crate',
      kind: 'crate',
      about: 'a crate',
      state: 'loose',
      placement: { position: [10, 6, 0], yaw: 0, scale: 1 },
      size: [1, 1, 1],
      body: { kind: 'dynamic', shape: 'box', mass: 5, material: 'wood' },
    },
  ],
});

describe('openHeadlessWorld with a drop', () => {
  it('cuts the painted ground into tiles (a ceiling and a cut-out kept out), rounds the placed models, hulls a thing, and a crate lands on the deck', async () => {
    const { openHeadlessWorld } = await import('./index.js');
    const { loadJolt, physics } = await import('@gameable/physics-jolt');
    const { createHeadlessEngine } = await import('@gameable/core/headless');
    const engine = await createHeadlessEngine({ modules: [physics({ gravity: [0, -9.81, 0] })] });
    const world = engine.modules.get('physics');
    const ground = square(40, 0);
    // The deck: a 10 m square in its own frame (dropped at x 10, y 2), with a roof 4 m up (over the ceiling: left out)
    // and a bit of deck inside the cut-out (left out too).
    const deck = square(5, 0);
    const roof = square(5, 4);
    const inside = square(0.5, 0);
    for (let i = 0; i < inside.positions.length; i += 3) {
      inside.positions[i] -= 2;
      inside.positions[i + 2] -= 2;
    }
    const deckFile = (() => {
      const parts = [deck, roof, inside];
      const positions = new Float32Array(parts.reduce((n, p) => n + p.positions.length, 0));
      const indices = new Uint32Array(parts.reduce((n, p) => n + p.indices.length, 0));
      let at = 0;
      let o = 0;
      let off = 0;
      for (const p of parts) {
        positions.set(p.positions, at);
        for (let i = 0; i < p.indices.length; i += 1) indices[o + i] = (p.indices[i] ?? 0) + off;
        at += p.positions.length;
        o += p.indices.length;
        off += p.positions.length / 3;
      }
      return glb(positions, indices);
    })();
    const vase = cube(0.5);
    const cypress = cube(0.5);
    const files: Record<string, ArrayBuffer | string> = {
      'pkg://yard/place/collision.glb': glb(ground.positions, ground.indices),
      'pkg://yard/deck-shape.glb': deckFile,
      'pkg://yard/trees.json': JSON.stringify([
        { file: 'cypress/thing.glb', at: [20, 0, 20], scale: 2 },
        { file: 'cypress/thing.glb', at: [22, 0, 20], scale: 0.2 },
        { file: 'cypress/thing.glb', at: [24, 0, 20], instanced: true },
      ]),
      // (the cypress: a 1 m cube raised to stand on its base, 4 m tall by its node's scale)
      'pkg://yard/trees/cypress/thing.glb': glb(cypress.positions, cypress.indices, {
        translation: [0, 2, 0],
        scale: [1, 4, 1],
      }),
      'pkg://yard/things/vase/thing.glb': glb(vase.positions, vase.indices, {
        translation: [0, 0.5, 0],
      }),
      'pkg://yard/things/vase/hull.glb': glb(vase.positions, vase.indices, {
        translation: [0, 0.5, 0],
      }),
    };
    const opened = await openHeadlessWorld({
      record,
      base: 'pkg://yard',
      file: (url) => {
        if (!(url in files)) return Promise.reject(new Error(`no ${url}`));
        const got = files[url];
        return Promise.resolve(
          typeof got === 'string' ? new TextEncoder().encode(got).buffer : got,
        );
      },
      physics: world,
      jolt: await loadJolt(),
      clock: () => 0,
      settle: true,
    });
    const state = opened.state();
    expect(state.skipped).toEqual([]);
    // The deck's 6 triangles: the roof's 2 above the ceiling, the 2 inside the cut-out, the deck's 2 kept, in the two
    // tiles the deck straddles (z either side of 0).
    expect(state.grounds).toEqual({ tiles: 2, triangles: 2, aboveCeiling: 2, cut: 2 });
    // The placed cypress: scale 2 stands (r 0.85, half 4), scale 0.2 is too small (r 0.085), the instanced one has no body.
    expect(state.placed).toBe(1);
    expect(state.shapes).toEqual({ box: 1, convex: 1, mesh: 0 });
    expect(opened.things).toEqual([WORLD_BODY_BASE + 1, WORLD_BODY_BASE + 2]);
    expect(opened.drop).toEqual([DROP_BODY_BASE, DROP_BODY_BASE + 1, DROP_BODY_BASE + 2]);
    // The crate over the deck falls onto it (the deck at y 2), not through to the ground.
    engine.step(0);
    for (let i = 1; i <= 240; i += 1) {
      opened.step(i * (1000 / 60));
      engine.step(i * (1000 / 60));
    }
    const rows = new Float32Array(64 * 15);
    const count = world.readBodies(rows);
    let crateY = NaN;
    let vaseY = NaN;
    for (let i = 0; i < count; i += 1) {
      if (rows[i * 15] === WORLD_BODY_BASE + 2) crateY = rows[i * 15 + 2];
      if (rows[i * 15] === WORLD_BODY_BASE + 1) vaseY = rows[i * 15 + 2];
    }
    expect(crateY).toBeGreaterThan(2.4);
    expect(crateY).toBeLessThan(2.6);
    // The vase's hull is its cube: it rests on the ground with its middle half a metre up.
    expect(vaseY).toBeGreaterThan(0.4);
    expect(vaseY).toBeLessThan(0.6);
    opened.dispose();
    expect(world.readBodies(rows)).toBe(0);
    await engine.dispose();
  }, 20_000);
});
