import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { defineGame, prefab, peekSnapshotHeader } from '@gameable/sdk';
import { expect, it } from 'vitest';

import { bootHeadlessGame, createEngineRoomGame } from './createEngineRoomGame.js';

const Pawn = prefab({
  name: 'hero',
  body: {
    shape: 'capsule',
    dims: [0.3, 0.6],
    kind: 'character',
    mass: 75,
    mask: { staticGeometry: true },
    flags: { noSleep: true },
  },
});
for (const room of [false, true])
  it(`${room ? 'room authority' : 'headless solo'} stands on a made world and falls without it`, async () => {
    const dir = await mkdtemp(join(tmpdir(), 'world-collision-'));
    try {
      await mkdir(join(dir, 'place'));
      await writeFile(
        join(dir, 'world.json'),
        JSON.stringify({
          version: 1,
          id: 'tiny',
          kind: 'object',
          place: {
            collision: { shape: 'mesh', file: 'place/collision.glb' },
            fileTransform: { scale: 2, flipY: true, floorOffset: 2 },
          },
        }),
      );
      await writeFile(join(dir, 'place/collision.glb'), new Uint8Array(boxWorldGlb()));
      const definition = defineGame({
        player: { prefab: Pawn, spawn: [0, 3, 0] },
        features: room ? { multiplayer: { maxPlayers: 2 } } : {},
      });
      for (const load of [false, true]) {
        const options = {
          definition,
          physicsOptions: { maxBodies: 16 },
          ...(load
            ? {
                world: {
                  dir: pathToFileURL(dir).href + '/',
                  readFile: async (url: string): Promise<ArrayBuffer> => {
                    const data = await readFile(new URL(url));
                    return data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
                  },
                },
              }
            : {}),
        };
        const game = await (room ? createEngineRoomGame(options) : bootHeadlessGame(options));
        try {
          if (room) game.join(0, 'test', null);
          game.tick(0);
          for (let i = 1; i <= 180; i += 1) game.tick((i * 1000) / 60);
          const id = room
            ? game.adapter.world.entityOfPlayer(0)
            : peekSnapshotHeader(game.sandbox.snapshot()).player;
          const pawn = game.adapter.world.entities.get(id);
          expect(pawn).toBeDefined();
          if (pawn === undefined || pawn.body === undefined) throw new Error('missing pawn body');
          const physics = game.engine.modules.get('physics');
          if (load) {
            expect(pawn.position[1]).toBeGreaterThan(1.9);
            expect(physics.groundState(pawn.body)).toBe('on-ground');
            expect(game.floorSources).toEqual(['made world tiny']);
          } else {
            expect(pawn.position[1]).toBeLessThan(-20);
            expect(physics.groundState(pawn.body)).not.toBe('on-ground');
          }
        } finally {
          game.dispose();
          await game.disposed;
        }
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }, 60_000);

/**
 * Synthetic box, made locally; no game assets.
 *
 * @param meshes Generated mesh geometry.
 * @returns A binary glTF file.
 */
function glb(meshes: { positions: Float32Array; indices: Uint32Array }[]): ArrayBuffer {
  const chunks: Uint8Array[] = [];
  const views: object[] = [];
  const accessors: object[] = [];
  let at = 0;
  const put = (bytes: Uint8Array): number => {
    views.push({ buffer: 0, byteOffset: at, byteLength: bytes.byteLength });
    chunks.push(bytes);
    at += bytes.byteLength;
    return views.length - 1;
  };
  const doc = {
    asset: { version: '2.0' },
    nodes: meshes.map((_, k) => ({ name: k === 0 ? 'ground' : `place:p${String(k)}`, mesh: k })),
    meshes: meshes.map((mesh) => {
      const pos = put(new Uint8Array(mesh.positions.buffer.slice(0)));
      accessors.push({
        bufferView: pos,
        componentType: 5126,
        count: mesh.positions.length / 3,
        type: 'VEC3',
      });
      const idx = put(new Uint8Array(mesh.indices.buffer.slice(0)));
      accessors.push({
        bufferView: idx,
        componentType: 5125,
        count: mesh.indices.length,
        type: 'SCALAR',
      });
      return {
        primitives: [
          { attributes: { POSITION: accessors.length - 2 }, indices: accessors.length - 1 },
        ],
      };
    }),
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: at }],
  };
  let json = JSON.stringify(doc);
  while (json.length % 4 !== 0) json += ' ';
  const out = new ArrayBuffer(20 + json.length + 8 + at);
  const view = new DataView(out);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.byteLength, true);
  view.setUint32(12, json.length, true);
  view.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out, 20, json.length).set(new TextEncoder().encode(json));
  view.setUint32(20 + json.length, at, true);
  view.setUint32(24 + json.length, 0x004e4942, true);
  let o = 28 + json.length;
  for (const chunk of chunks) {
    new Uint8Array(out, o, chunk.byteLength).set(chunk);
    o += chunk.byteLength;
  }
  return out;
}
/** @returns An uncompressed box GLB with its upper face at file y = 1. */
function boxWorldGlb(): ArrayBuffer {
  return glb([
    {
      positions: new Float32Array([
        -5, 0, -5, 5, 0, -5, 5, 0, 5, -5, 0, 5, -5, 1, -5, 5, 1, -5, 5, 1, 5, -5, 1, 5,
      ]),
      indices: new Uint32Array([
        4, 7, 6, 4, 6, 5, 0, 1, 2, 0, 2, 3, 0, 4, 5, 0, 5, 1, 1, 5, 6, 1, 6, 2, 2, 6, 7, 2, 7, 3, 3,
        7, 4, 3, 4, 0,
      ]),
    },
  ]);
}
