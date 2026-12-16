/** Navigation runs unchanged in the room's direct guest, over real manifest colliders. */
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import {
  AgentState,
  createCrowd,
  createNavGrid,
  type Crowd,
  defineGame,
  type GameContext,
  type NavGrid,
  prefab,
} from '@gameable/sdk';
import { afterEach, describe, expect, it } from 'vitest';

import { createEngineRoomGame } from './createEngineRoomGame.js';
import type { EngineRoomGame } from './EngineRoomGame.js';

const MS = 1000 / 60;
const STEPS = 20 * 60;

/**
 * @param closed Whether the wall closes both ends of the navigation field.
 * @returns A level made entirely of static manifest boxes.
 */
function manifest(closed: boolean) {
  return {
    version: 1,
    baseUrl: '',
    assets: [
      {
        id: 'floor',
        type: 'gltf',
        src: 'floor.glb',
        collider: { shape: 'box', halfExtents: [12, 0.5, 12], offset: [0, -0.5, 0] },
      },
      {
        id: 'wall',
        type: 'gltf',
        src: 'wall.glb',
        // The open wall reaches beyond minZ, leaving only the route past z = 4.
        collider: { shape: 'box', halfExtents: [0.5, 1.5, closed ? 16 : 8], offset: [0, 1.5, -4] },
      },
    ],
  };
}

/**
 * @param url A file URL, as read by the room server for mesh colliders.
 * @returns The file's bytes; box-only manifests need no reads.
 */
const readAsset = async (url: string): Promise<ArrayBuffer> => {
  const bytes = await readFile(fileURLToPath(url));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

const Walker = prefab({
  name: 'walker',
  body: {
    shape: 'capsule',
    dims: [0.35, 0.8],
    kind: 'character',
    mass: 75,
    mask: { defaultLayer: true, staticGeometry: true },
    flags: { lockRotation: true, noSleep: true },
  },
});

// One direct runtime at a time: each init replaces these guest observations.
let nav: NavGrid;
let crowd: Crowd;
let enemy = 0;
let added = false;
let pathFound = false;

const definition = defineGame({
  features: { multiplayer: { maxPlayers: 2 } },
  world: { gravity: -9.81 },
  init: (ctx: GameContext) => {
    nav = createNavGrid({ min: [-11, -11], max: [11, 11], cellSize: 0.5, agentRadius: 0.4 });
    nav.buildFromPhysics();
    enemy = ctx.spawn(Walker, { x: -6, y: 1.15, z: -2 });
    crowd = createCrowd(nav, { move: 'character' });
    added = crowd.add(enemy);
    pathFound = crowd.moveTo(enemy, 6, -2);
  },
  systems: [
    (ctx: GameContext) => {
      crowd.update(ctx);
    },
  ],
});

let game: EngineRoomGame | null = null;

afterEach(async () => {
  game?.dispose();
  await game?.disposed;
  game = null;
});

/**
 * @param room The authoritative room game.
 * @returns The enemy's replicated position, rather than the crowd's predicted position.
 */
function positionOf(room: EngineRoomGame): number[] {
  const snapshot = JSON.parse(room.snapshotFor(0)) as {
    entities: { entity: number; position: number[] }[];
  };
  const agent = snapshot.entities.find((e) => e.entity === enemy);
  if (agent === undefined) throw new Error('the enemy has no replicated entity');
  return agent.position;
}

/** Assert the init-time physics bake sees the wall and the floor on either side. */
function expectLevelGrid(): void {
  expect(added).toBe(true);
  expect(nav.isWalkable(0, -2)).toBe(false);
  expect(nav.isWalkable(-6, -2)).toBe(true);
  expect(nav.isWalkable(6, -2)).toBe(true);
  expect(nav.heightAt(-6, -2)).toBeCloseTo(0);
  expect(nav.heightAt(6, -2)).toBeCloseTo(0);
  expect(nav.lineOfSight(-6, -2, 6, -2)).toBe(false);
}

describe('createEngineRoomGame: guest navigation over manifest colliders', () => {
  it('moves a character around the wall and replicates its arrival', async () => {
    game = await createEngineRoomGame({
      definition,
      manifest: manifest(false),
      readAsset,
      seed: 7,
    });
    expectLevelGrid();
    expect(pathFound).toBe(true);
    game.join(0, 'A', null);
    let maxZ = -Infinity;
    for (let i = 0; i <= STEPS; i += 1) {
      game.tick(i * MS);
      const [x, y, z] = positionOf(game);
      maxZ = Math.max(maxZ, z);
      expect(Math.abs(x) < 0.5 && z > -12 && z < 4).toBe(false);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(2);
    }
    const [x, , z] = positionOf(game);
    expect(Math.hypot(x - 6, z + 2)).toBeLessThan(1);
    expect(maxZ).toBeGreaterThan(3);
    expect(crowd.state(enemy)).toBe(AgentState.Arrived);
  }, 60_000);

  it('reports NoPath and leaves the character at its start when the wall closes the field', async () => {
    game = await createEngineRoomGame({ definition, manifest: manifest(true), readAsset, seed: 7 });
    expectLevelGrid();
    expect(pathFound).toBe(false);
    expect(crowd.state(enemy)).toBe(AgentState.NoPath);
    game.join(0, 'A', null);
    for (let i = 0; i <= STEPS; i += 1) {
      game.tick(i * MS);
      const [x, y, z] = positionOf(game);
      expect(Math.hypot(x + 6, z + 2)).toBeLessThan(0.5);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(2);
    }
    expect(crowd.state(enemy)).toBe(AgentState.NoPath);
  }, 60_000);
});
