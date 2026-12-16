import { afterEach, expect, it, vi } from 'vitest';
import { createGameConfig, createFrameInput, createMockHost } from '@gameable/test-harness';
import { defineGame } from '../../../defineGame';
import { Transform } from '../../../ecs';
import { createGuest } from '../../../runtime';
import { characterTestHost } from '../../../movement/characterTestHost';
import type { GameEvent, Vec3 } from '../../../types';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { box } from '../../components';
import { CharacterPawn } from '../framework/Character';
import { characterMovement } from './characterMovement';
import { characterMovementStates } from './characterMovementState';

afterEach(() => vi.restoreAllMocks());

function loaded(spawnY = 0): GameEvent {
  return {
    tag: 'world-event',
    val: {
      kind: 'loaded',
      thing: 0,
      strength: 0,
      position: { x: 0, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      text: JSON.stringify({
        version: 1,
        id: 'support',
        spawn: { x: 0, y: spawnY, z: 0 },
        things: [],
      }),
    },
  };
}

it('checks placed movement actors after loaded, lifts capsule feet and excludes props', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const raycast = vi.fn((origin: Vec3, _direction: Vec3, maxDistance: number) =>
    maxDistance === 200 && origin.x < 1
      ? {
          entity: 0,
          body: 42,
          point: { x: origin.x, y: 0, z: origin.z },
          normal: { x: 0, y: 1, z: 0 },
          distance: origin.y,
        }
      : null,
  );
  const Walker = defineActor('SupportWalker', { components: { root: characterMovement() } });
  const Prop = defineActor('SupportProp', { components: { root: box([1, 1, 1]) } });
  let buried!: ActorHandle;
  const guest = createGuest(
    createMockHost({ raycast }),
    defineGame({
      level: {
        format: 1,
        actors: [
          { class: Walker.name, name: 'buried', position: [0, 0.5, 0] },
          { class: CharacterPawn.name, name: 'unsupported', position: [2, 1, 0] },
          { class: Prop.name, name: 'prop', position: [4, -1, 0] },
        ],
      },
      init(ctx) {
        // A code-spawned actor is monitored for falls but is not a level placement.
        buried = spawnActor(ctx, Walker, { position: { x: 0, y: 1, z: 2 } });
      },
    }),
  );
  guest.init(createGameConfig());
  guest.tick(createFrameInput({ frame: 0 }));
  const supportQueries = () => raycast.mock.calls.filter((args) => args[2] === 200);
  expect(supportQueries()).toHaveLength(0);
  const out = guest.tick(createFrameInput({ frame: 1, events: [loaded()] }));
  expect(supportQueries()).toHaveLength(2);
  expect(supportQueries().every((args) => args[0].y === 50)).toBe(true);
  expect(warn).toHaveBeenCalledWith(expect.stringContaining('[level] buried was placed'));
  expect(error).toHaveBeenCalledWith('[level] unsupported has no floor under it at (2, 0)');
  expect(
    out.commands.some(
      (c) => c.tag === 'set-body-transform' && c.val.teleport && c.val.position.y >= 0.899,
    ),
  ).toBe(true);
  guest.tick(createFrameInput({ frame: 2 }));
  expect(supportQueries()).toHaveLength(2);
  expect(characterMovementStates.has(buried)).toBe(true);
  guest.tick(createFrameInput({ frame: 3, events: [loaded()] }));
  expect(supportQueries()).toHaveLength(4);
  guest.shutdown();
});

it('reports falls once per actor per load and retains the lowest floor seen', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => {});
  const bridge = await characterTestHost();
  bridge.world.addBody({
    id: 9000,
    shape: 'box',
    dims: [10, 0.5, 10],
    position: [0, -20.5, 0],
    rotation: [0, 0, 0, 1],
    mass: 0,
    kind: 'static',
    layer: 2,
    mask: 0xffff,
    friction: 0.8,
    restitution: 0,
  });
  const Walker = defineActor('SupportFaller', { components: { root: characterMovement() } });
  let pawn!: ActorHandle;
  const guest = createGuest(
    bridge.host,
    defineGame({
      init(ctx) {
        pawn = spawnActor(ctx, Walker, { name: 'faller', position: { x: 0, y: -19.078, z: 0 } });
      },
    }),
  );
  try {
    guest.init(createGameConfig());
    bridge.apply(guest.tick(createFrameInput({ frame: 0, events: [loaded(10)] })));
    // A real lower floor must lower the threshold, even though the world's spawn is high.
    expect(characterMovementStates.get(pawn)!.lowestFloor).toBeCloseTo(-20, 2);
    expect(error).not.toHaveBeenCalled();
    Transform.x[pawn.entity] = 20;
    Transform.y[pawn.entity] = -24;
    bridge.apply(guest.tick(createFrameInput({ frame: 1 })));
    expect(error).not.toHaveBeenCalled();
    Transform.y[pawn.entity] = -26;
    bridge.apply(guest.tick(createFrameInput({ frame: 2 })));
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith(
      expect.stringContaining('[physics] faller fell out of the world'),
    );
    bridge.apply(guest.tick(createFrameInput({ frame: 3 })));
    expect(error).toHaveBeenCalledTimes(1);
    bridge.apply(guest.tick(createFrameInput({ frame: 4, events: [loaded(10)] })));
    expect(error).toHaveBeenCalledTimes(2);
    Transform.y[pawn.entity] = 1;
    bridge.apply(guest.tick(createFrameInput({ frame: 5 })));
    Transform.y[pawn.entity] = -100;
    bridge.apply(guest.tick(createFrameInput({ frame: 6 })));
    expect(error).toHaveBeenCalledTimes(2);
  } finally {
    guest.shutdown();
    bridge.world.dispose();
  }
});
