/**
 * A made world instead of the arena, driven headlessly: the host's `loaded`
 * event makes the world the level.
 */
import {
  actors,
  createGuest,
  spawnActor,
  TargetPoint,
  type GameEvent,
  type WorldList,
} from 'gameable';
import { createFrameInput, createGameConfig, createMockHost } from 'gameable/test';
import { describe, expect, it } from 'vitest';

import game from '../src/game';
import { HERO_CENTRE } from '../src/prefabs';
import { locomotionState } from '../src/systems/locomotion';

/** The entity the declarative `player` block spawns. */
let HERO = 0;

/** A made room: the start two metres along x, looking along -z. */
const ATTIC: WorldList = {
  version: 1,
  id: 'attic',
  name: 'Attic',
  about: '',
  kind: 'room',
  spawn: { x: 2, y: 0.1, z: -1, facing: 180 },
  eyeHeight: 1.6,
  walk: { shape: 'inside-collision', centre: { x: 0, y: 0, z: 0 }, radius: 0, fadeFrom: 0 },
  bounds: null,
  things: [],
};

/** A `world-event` as the host's world bridge sends it. */
function loaded(list: WorldList): GameEvent {
  return {
    tag: 'world-event',
    val: {
      kind: 'loaded',
      thing: 0,
      text: JSON.stringify(list),
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      strength: 0,
    },
  };
}

describe('a made world instead of the arena', () => {
  it('stands the hero at the world’s start and takes the arena’s level out', () => {
    const host = createMockHost({
      seed: 1,
      nowMs: () => 0,
      assets: [
        'env.arena',
        'char.hero',
        'char.guide',
        'sfx.key',
        'sfx.door',
        'sfx.talk',
        'sfx.step',
      ],
      raycast: () => null,
    });
    const arenaEntities: number[] = [];
    let survivor = 0;
    const guest = createGuest(host, {
      ...game,
      init(ctx) {
        game.init?.(ctx);
        for (const actor of actors.withTag('arena'))
          for (const name of actor.class.order) arenaEntities.push(actor.component(name));
        survivor = spawnActor(ctx, TargetPoint, { position: { x: 1, y: 0, z: 1 } }).entity;
      },
    });
    guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
    HERO = guest.state.player;
    guest.tick(createFrameInput({ frame: 0 }));

    const output = guest.tick(createFrameInput({ frame: 1, events: [loaded(ATTIC)] }));
    const commands = output.commands;
    // The hero's body goes to the start, its middle above its feet.
    const moves = commands.filter((c) => c.tag === 'set-body-transform');
    expect(moves).toHaveLength(1);
    const move = moves[0];
    expect(move.val.position.x).toBeCloseTo(2);
    expect(move.val.position.y).toBeCloseTo(0.1 + HERO_CENTRE + 0.05);
    expect(move.val.position.z).toBeCloseTo(-1);
    expect(move.val.teleport).toBe(true);
    // Facing 180 looks along -z, the camera behind it.
    expect(locomotionState.facing).toBeCloseTo(Math.PI);
    // The arena's two people, two chests and door are gone; the hero stays.
    const gone = commands.filter((c) => c.tag === 'despawn').map((c) => c.val);
    expect(gone.sort((a, b) => a - b)).toEqual(arenaEntities.sort((a, b) => a - b));
    expect(gone).not.toContain(survivor);
    expect(gone).not.toContain(HERO);
  });

  it('does nothing while no world is loaded', () => {
    const host = createMockHost({
      seed: 1,
      nowMs: () => 0,
      assets: [
        'env.arena',
        'char.hero',
        'char.guide',
        'sfx.key',
        'sfx.door',
        'sfx.talk',
        'sfx.step',
      ],
      raycast: () => null,
    });
    const guest = createGuest(host, game);
    guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
    HERO = guest.state.player;
    guest.tick(createFrameInput({ frame: 0 }));
    const output = guest.tick(createFrameInput({ frame: 1 }));
    const commands = output.commands;
    expect(commands.some((c) => c.tag === 'despawn' || c.tag === 'set-body-transform')).toBe(false);
  });
});
