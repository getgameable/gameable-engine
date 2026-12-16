import {
  createGuest,
  validateLevel,
  type GameEvent,
  type LevelActor,
  type WorldList,
} from 'gameable';
import {
  createFrameInput,
  createGameConfig,
  createInputState,
  createMockHost,
  press,
} from 'gameable/test';
import { expect, it } from 'vitest';
import game from '../src/game';
import { HERO_CENTRE } from '../src/heroDimensions';
import { levels } from '../src/levels';
import { locomotionState } from '../src/systems/locomotion';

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

it('moves the held hero to the made-world spawn and releases it over the new floor', () => {
  const ground = {
    body: 1000,
    entity: 0,
    point: { x: 2, y: 0.1, z: -1 },
    normal: { x: 0, y: 1, z: 0 },
    distance: 1.2,
  };
  const host = createMockHost({
    assets: ['char.hero'],
    raycast: (origin, direction) => (origin.x === 2 && direction.y === -1 ? ground : null),
  });
  const guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
  const input = createInputState();
  input.mouse.locked = true;
  input.mouse.dx = 100;
  const first = guest.tick(createFrameInput({ frame: 0, input }));
  expect(first.camera.mode).toBe('free');
  expect(first.look?.yaw).not.toBe(0);
  expect(first.commands).toContainEqual(
    expect.objectContaining({
      tag: 'set-body-enabled',
      val: expect.objectContaining({ enabled: false }) as unknown,
    }),
  );

  const output = guest.tick(createFrameInput({ frame: 1, events: [loaded(ATTIC)] }));
  expect(output.camera.mode).toBe('third-person');
  expect(output.camera.follow).toBe(guest.state.player);
  const moves = output.commands.filter((c) => c.tag === 'set-body-transform');
  expect(moves).toHaveLength(1);
  const move = moves[0].val;
  expect(move.position.x).toBeCloseTo(2);
  expect(move.position.y).toBeCloseTo(0.1 + HERO_CENTRE + 0.05);
  expect(move.position.z).toBeCloseTo(-1);
  expect(move.teleport).toBe(true);
  expect(locomotionState.facing).toBeCloseTo(Math.PI);
  expect(output.commands).toContainEqual(
    expect.objectContaining({
      tag: 'set-body-enabled',
      val: { body: move.body, enabled: true },
    }),
  );
});

it('keeps the released hero in play once the floor under PlayerStart is unloaded', () => {
  // Collision that loads by tile takes the start's floor out of physics when the hero has
  // walked or fallen away from it: from then on the probe under PlayerStart misses.
  const floor = {
    body: 1000,
    entity: 0,
    point: { x: 2, y: 0.1, z: -1 },
    normal: { x: 0, y: 1, z: 0 },
    distance: 1.2,
  };
  let startFloorLoaded = true;
  const host = createMockHost({
    assets: ['char.hero'],
    raycast: (origin, direction, distance) =>
      startFloorLoaded && distance === 50 && origin.x === 2 && direction.y === -1 ? floor : null,
  });
  const guest = createGuest(host, game);
  guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
  const input = createInputState();
  const held = guest.tick(createFrameInput({ frame: 0, input }));
  expect(held.commands).toContainEqual(
    expect.objectContaining({
      tag: 'set-body-enabled',
      val: expect.objectContaining({ enabled: false }) as unknown,
    }),
  );
  const released = guest.tick(createFrameInput({ frame: 1, input, events: [loaded(ATTIC)] }));
  expect(released.commands).toContainEqual(
    expect.objectContaining({
      tag: 'set-body-enabled',
      val: expect.objectContaining({ enabled: true }) as unknown,
    }),
  );

  startFloorLoaded = false;
  press(input, 'W');
  for (let frame = 2; frame < 6; frame += 1) {
    const output = guest.tick(createFrameInput({ frame, input }));
    expect(output.camera.mode).toBe('third-person');
    expect(output.commands.some((command) => command.tag === 'set-body-enabled')).toBe(false);
    expect(
      output.commands.some(
        (command) => command.tag === 'set-body-transform' && command.val.teleport,
      ),
    ).toBe(false);
    const walk = output.commands.find((command) => command.tag === 'move-character');
    expect(walk?.val.desiredVelocity.z).toBeLessThan(0);
  }
});

/**
 * Load ATTIC with the main level's start replaced, and every hero move it makes.
 *
 * @param start The level's playerStart entry, beyond its name and class.
 * @returns The teleports of the load tick.
 */
function loadWithStart(start: Omit<LevelActor, 'class' | 'name'>) {
  const template = levels.main;
  levels.main = validateLevel({
    format: 1,
    place: null,
    actors: [{ name: 'playerStart', class: 'PlayerStart', ...start }],
  });
  try {
    const host = createMockHost({ assets: ['char.hero'] });
    const guest = createGuest(host, game);
    guest.init(createGameConfig({ seed: 1n, fixedHz: 60 }));
    guest.tick(createFrameInput({ frame: 0 }));
    const output = guest.tick(createFrameInput({ frame: 1, events: [loaded(ATTIC)] }));
    return output.commands.flatMap((c) => (c.tag === 'set-body-transform' ? [c.val] : []));
  } finally {
    levels.main = template;
  }
}

it('keeps the PlayerStart the person placed over the made-world spawn', () => {
  const moves = loadWithStart({ position: [97.588, 6.056, 9.63], yaw: 84.036 });
  expect(moves.length).toBeGreaterThan(0);
  // Every move stands the hero at the placed start, none at the package's spawn.
  for (const move of moves) {
    expect(move.position.x).toBeCloseTo(97.588, 4);
    expect(move.position.y).toBeCloseTo(6.056, 4);
    expect(move.position.z).toBeCloseTo(9.63, 4);
  }
  expect(locomotionState.facing).toBeCloseTo((84.036 * Math.PI) / 180, 4);
});

it('keeps a start moved with the gizmo alone, facing the world spawn', () => {
  const moves = loadWithStart({ position: [4, 2.15, -3] });
  expect(moves.length).toBeGreaterThan(0);
  for (const move of moves) {
    expect(move.position.x).toBeCloseTo(4, 4);
    expect(move.position.y).toBeCloseTo(2.15, 4);
    expect(move.position.z).toBeCloseTo(-3, 4);
  }
  expect(locomotionState.facing).toBeCloseTo(0, 4);
});

it('stands an unplaced start on the made-world spawn', () => {
  const moves = loadWithStart({ position: [0, HERO_CENTRE, 0] });
  expect(moves.length).toBeGreaterThan(0);
  for (const move of moves) {
    expect(move.position.x).toBeCloseTo(2, 4);
    expect(move.position.y).toBeCloseTo(0.1 + HERO_CENTRE + 0.05, 4);
    expect(move.position.z).toBeCloseTo(-1, 4);
  }
  expect(locomotionState.facing).toBeCloseTo(Math.PI, 4);
});
