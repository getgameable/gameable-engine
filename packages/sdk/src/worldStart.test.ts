import { describe, expect, it } from 'vitest';
import './actors/premade/world';
import type { LevelActor, LevelFile } from './actors/level';
import { defineGame, type GameDefinition } from './defineGame';
import { prefab } from './prefab';
import { createGuest } from './runtime';
import { createStubHost, stubConfig, stubFrame } from './testing';
import type { GameEvent } from './types';
import { things, type WorldList, type WorldStand } from './world';
import { placedStartSpawn } from './worldStart';

/** The empty template's hero: a 0.35 m capsule with a 0.8 m half height, its centre 1.15 m up. */
const hero = prefab({ body: { shape: 'capsule', dims: [0.35, 0.8], kind: 'character' } });
const marker: GameDefinition = { player: { prefab: hero, spawn: 'playerStart' } };

/** A world whose own spawn is the import's: [-3.538, 0, -2.123], facing 180. */
const WORLD: WorldList = {
  version: 1,
  id: 'plaza',
  name: 'Plaza',
  about: '',
  kind: 'open',
  spawn: { x: -3.538, y: 0, z: -2.123, facing: 180 },
  eyeHeight: 1.6,
  walk: { shape: 'radius', centre: { x: 0, y: 0, z: 0 }, radius: 200, fadeFrom: 180 },
  bounds: null,
  things: [],
};

const loaded: GameEvent = {
  tag: 'world-event',
  val: {
    kind: 'loaded',
    thing: 0,
    text: JSON.stringify(WORLD),
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    strength: 0,
  },
};

/**
 * @param start The playerStart entry beyond its name and class.
 * @param place The level's place; left out when undefined.
 * @returns A one-start level.
 */
function level(start: Omit<LevelActor, 'class' | 'name'>, place: string | null = null): LevelFile {
  return {
    format: 1,
    place,
    actors: [{ name: 'playerStart', class: 'PlayerStart', ...start }],
  };
}

describe('placedStartSpawn', () => {
  const out: WorldStand = { x: 0, y: 0, z: 0, facing: 0 };

  it('reports a placed start as the ground under it and its facing', () => {
    const at = placedStartSpawn(
      marker,
      level({ position: [97.588, 6.056, 9.63], yaw: 84.036 }),
      out,
    );
    expect(at).toBe(out);
    expect(out.x).toBe(97.588);
    // The templates' spawnCentreY (ground + 1.15 + 0.05) gives the start's own height back.
    expect(out.y + 1.15 + 0.05).toBeCloseTo(6.056, 12);
    expect(out.z).toBe(9.63);
    expect(out.facing).toBe(84.036);
  });

  it('takes the facing from a rotation over a yaw', () => {
    const half = (90 * Math.PI) / 360;
    placedStartSpawn(
      marker,
      level({ position: [1, 1.15, 1], yaw: 10, rotation: [0, Math.sin(half), 0, Math.cos(half)] }),
      out,
    );
    expect(out.facing).toBeCloseTo(90, 9);
  });

  it('counts a start the gizmo moved, and only that, as placed', () => {
    expect(placedStartSpawn(marker, level({ position: [4, 2.15, -3] }), out)).toBe(out);
    expect(out.facing).toBe(0);
    expect(placedStartSpawn(marker, level({ position: [0, 1.15, 0] }), out)).toBeNull();
    expect(placedStartSpawn(marker, level({ position: [0, 1.1504, 0] }), out)).toBeNull();
    expect(placedStartSpawn(marker, level({ position: [0, 1.15, 0], yaw: 0 }), out)).toBe(out);
  });

  it("leaves the world's spawn alone when the start is not the level's own in this world", () => {
    const placed = { position: [5, 1.15, 9] as const, yaw: 90 };
    // Third-person's arena start: its level does not say where it plays.
    const arena: LevelFile = {
      format: 1,
      actors: [{ name: 'playerStart', class: 'PlayerStart', ...placed }],
    };
    expect(placedStartSpawn(marker, arena, out)).toBeNull();
    expect(placedStartSpawn(marker, undefined, out)).toBeNull();
    expect(placedStartSpawn(marker, { format: 1, place: null, actors: [] }, out)).toBeNull();
    // A game that does not spawn at a PlayerStart.
    expect(
      placedStartSpawn({ player: { prefab: hero, spawn: [0, 1, 0] } }, level(placed), out),
    ).toBeNull();
    expect(placedStartSpawn({}, level(placed), out)).toBeNull();
    // A start attached to another actor stands somewhere relative to it.
    expect(placedStartSpawn(marker, level({ ...placed, attachTo: 'cart' }), out)).toBeNull();
    // A level naming its place made the start in that world.
    expect(placedStartSpawn(marker, level(placed, 'env.plaza'), out)).toBe(out);
  });

  it('prefers the start named playerStart, else the first', () => {
    const two: LevelFile = {
      format: 1,
      place: null,
      actors: [
        { name: 'side', class: 'PlayerStart', position: [1, 1.15, 1], yaw: 45 },
        { name: 'playerStart', class: 'PlayerStart', position: [2, 1.15, 2], yaw: 90 },
      ],
    };
    placedStartSpawn(marker, two, out);
    expect(out.x).toBe(2);
    placedStartSpawn(marker, { ...two, actors: [two.actors[0]] }, out);
    expect(out.x).toBe(1);
  });
});

describe('things.world.spawn in a guest', () => {
  /**
   * @param main The main level.
   * @returns What `things.world.spawn` said on the tick the world loaded.
   */
  function spawnSeen(main: LevelFile): WorldStand | null {
    let seen: WorldStand | null = null;
    const game = defineGame({
      ...marker,
      levels: { main },
      startLevel: 'main',
      systems: [
        (ctx) => {
          for (const event of ctx.events)
            if (event.tag === 'world-event' && event.val.kind === 'loaded')
              seen = things.world ? { ...things.world.spawn } : null;
        },
      ],
    });
    const guest = createGuest(createStubHost(), game);
    guest.init(stubConfig());
    guest.tick(stubFrame(0));
    guest.tick({ ...stubFrame(1), events: [loaded] });
    return seen;
  }

  it('is the placed start before any system reads it', () => {
    const seen = spawnSeen(level({ position: [97.588, 6.056, 9.63], yaw: 84.036 }));
    expect(seen?.x).toBe(97.588);
    expect((seen?.y ?? 0) + 1.2).toBeCloseTo(6.056, 12);
    expect(seen?.facing).toBe(84.036);
  });

  it("is the world's own for a start nobody placed", () => {
    expect(spawnSeen(level({ position: [0, 1.15, 0] }))).toEqual(WORLD.spawn);
  });
});
