/**
 * A room with a made world: the yard's bike on the authority, a script that seats a rider on it, drives it,
 * reads the bike's place live, throws the rider off and hears it fall. One direct room at a time.
 */
import { character, defineGame, prefab, things, type GameContext } from '@gameable/sdk';
import { afterEach, describe, expect, it } from 'vitest';

import { createEngineRoomGame } from './createEngineRoomGame.js';
import { createMadeWorldDoors } from './madeWorld.js';
import type { EngineRoomGame } from './EngineRoomGame.js';

const MS = 1000 / 60;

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

/** The yard with a motorbike that has a seat, and a crate. */
const WORLD = {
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
};

/**
 * A skeleton as an exported character's `skeleton.json` states it: a 1.75 m figure standing on the floor.
 *
 * @returns The parsed file's shape.
 */
function skeleton(): unknown {
  const at = (name: string, x: number, y: number, z: number): object => ({
    name,
    parent: 0,
    local_position: [x, y, z],
    local_rotation_xyzw: [0, 0, 0, 1],
    rest_world_position: [x, y, z],
    rest_world_rotation_xyzw: [0, 0, 0, 1],
  });
  const side = (s: 1 | -1, name: string): object[] => [
    at(`${name}Arm`, s * 0.18, 1.45, 0),
    at(`${name}ForeArm`, s * 0.45, 1.45, 0),
    at(`${name}Hand`, s * 0.72, 1.45, 0),
    at(`${name}HandMiddle1`, s * 0.8, 1.45, 0),
    at(`${name}Leg`, s * 0.1, 0.92, 0),
    at(`${name}Shin`, s * 0.1, 0.5, 0),
    at(`${name}Foot`, s * 0.1, 0.08, 0.02),
    at(`${name}ToeBase`, s * 0.1, 0.02, 0.14),
  ];
  return {
    format: 'aosrig-v2',
    floor_y: 0,
    joints: [
      { ...at('Root', 0, 0, 0), parent: -1 },
      at('Hips', 0, 0.95, 0),
      at('Spine1', 0, 1.05, 0),
      at('Spine2', 0, 1.18, 0),
      at('Chest', 0, 1.3, 0),
      at('Neck1', 0, 1.5, 0),
      at('Head', 0, 1.6, 0),
      at('HeadEnd', 0, 1.75, 0),
      ...side(1, 'Left'),
      ...side(-1, 'Right'),
    ],
  };
}

const Rider = prefab({ name: 'rider', character: 'char.rider' });

let game: EngineRoomGame | null = null;
afterEach(async () => {
  game?.dispose();
  await game?.disposed;
  game = null;
});

describe('createEngineRoomGame with a made world', () => {
  it("opens the package on the room's physics, and a script seats a rider on the bike, drives it, reads it live, throws the rider off and hears it fall", async () => {
    const { loadJolt } = await import('@gameable/physics-jolt');
    const { readWorld } = await import('@gameable/world/server');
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
    const seen = {
      loaded: false,
      bikeBody: 0,
      rider: 0,
      z: [] as number[],
      speed: 0,
      thrownAt: -1,
      fellAt: -1,
      moved: 0,
    };
    const definition = defineGame({
      world: { gravity: -9.81, maxEntities: 64 },
      systems: [
        (ctx: GameContext) => {
          for (const event of ctx.events) {
            if (event.tag === 'world-event' && event.val.kind === 'loaded') {
              seen.loaded = true;
              const bike = things.find('motorbike');
              if (bike === null) return;
              seen.bikeBody = bike.body;
              seen.rider = ctx.spawn(Rider, { x: 0, y: 0, z: 0 });
              things.getOn(bike, seen.rider, { seatShift: { x: 0, y: 0.02, z: 0 } });
            }
            if (event.tag === 'world-event' && event.val.kind === 'moved') seen.moved += 1;
            if (event.tag === 'anim-event' && event.val.name === 'fell') seen.fellAt = ctx.frame;
          }
          const bike = things.find('motorbike');
          if (bike === null || seen.rider === 0) return;
          if (seen.thrownAt < 0) {
            things.drive(bike, 1, 0);
            seen.z.push(bike.position.z);
            seen.speed = Math.hypot(bike.velocity?.x ?? 0, bike.velocity?.z ?? 0);
            // Three seconds in: thrown off at the bike's speed.
            if (ctx.frame === 180) {
              character.eject(seen.rider, {
                linear: bike.velocity ?? { x: 0, y: 0, z: 0 },
                angular: { x: 0, y: 0, z: 0 },
              });
              seen.thrownAt = ctx.frame;
            }
          }
        },
      ],
    });
    const doors = createMadeWorldDoors({
      world: {
        record: readWorld(WORLD),
        base: 'pkg://yard',
        file: (url) =>
          url in files ? Promise.resolve(files[url]) : Promise.reject(new Error(`no ${url}`)),
        clock: () => 0,
        settle: true,
      },
      jolt: await loadJolt(),
      skeletons: () => skeleton(),
    });
    game = await createEngineRoomGame({
      definition,
      maxPlayers: 1,
      seed: 7,
      manifest: {
        version: 1,
        baseUrl: 'pkg://yard/',
        assets: [
          {
            id: 'char.rider',
            type: 'character',
            src: 'characters/rider/',
            rig: { backend: 'orl' },
          },
        ],
      },
      physicsOptions: { gravity: [0, -9.81, 0], maxBodies: 256 },
      prepareWorld: doors.prepareWorld,
      stepWorld: doors.stepWorld,
      things: doors.things,
      riders: doors.riders,
    });
    expect(doors.world).not.toBeNull();
    // Three seconds to the throw and a third of a second of flight: the body (a ragdoll of its own, its hips read
    // while it moves) is beyond where the throw was, carried on at the bike's speed.
    for (let i = 1; i <= 200; i += 1) game.tick(i * MS);
    const physics = game.engine.modules.get('physics');
    const partRows = new Float32Array(64 * 15);
    const parts = physics.readRagdollRows?.(partRows, 0) ?? 0;
    const thrownFrom = seen.z[seen.z.length - 1] ?? 0;
    let flown = 0;
    for (let i = 0; i < parts; i += 1) if ((partRows[i * 15 + 3] ?? 0) > thrownFrom - 1) flown += 1;
    // (one row a ragdoll: its hips)
    expect(parts).toBe(1);
    expect(flown).toBe(1);
    // Then three more seconds for the body to lie and be said to have fallen.
    for (let i = 201; i <= 480; i += 1) game.tick(i * MS);
    expect(seen.loaded).toBe(true);
    expect(seen.bikeBody).toBeGreaterThan(1_000_000);
    expect(seen.rider).toBeGreaterThan(0);
    // The bike drove off along +z while the rider sat, read live in the script each tick (not the quarter-second notices).
    const before = seen.z[10] ?? 0;
    const atThrow = seen.z[seen.z.length - 1] ?? 0;
    expect(atThrow - before).toBeGreaterThan(4);
    expect(seen.speed).toBeGreaterThan(3);
    expect(seen.moved).toBeGreaterThan(2);
    // Thrown off: the body on the physics (its parts are bodies), the rider's entity on its hips, fell said.
    expect(seen.thrownAt).toBe(180);
    expect(seen.fellAt).toBeGreaterThan(180);
    expect(doors.world?.state().riders).toBe(0);
    doors.dispose();
  }, 60_000);
});
