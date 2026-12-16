import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createGameConfig, createFrameInput } from '@gameable/test-harness';
import { characterTestHost } from '../../../movement/characterTestHost';
import { spawnTileColliders } from '../../../collision/tileColliders';
import { defineGame } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { physics } from '../../../physics';
import { setActiveRuntime } from '../../../state';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { box } from '../../components';
import type { ActorHandle } from '../../types';
import { gridMovement } from './gridMovement';
import { gridStateOf, requestGridMove } from './gridMovementRuntime';

let bridge: Awaited<ReturnType<typeof characterTestHost>>;
let serial = 0;
beforeEach(async () => {
  bridge = await characterTestHost();
});
afterEach(() => {
  bridge.world.dispose();
  setActiveRuntime(null);
  vi.restoreAllMocks();
});

function setup(obstacle: 'wall' | 'fence' | 'Pawn' | 'block' | 'border', distance = 1) {
  let hero!: ActorHandle, blocker!: number;
  const onBump = vi.fn();
  const add = vi.spyOn(bridge.world, 'addBody');
  const overlap = vi.spyOn(bridge.world, 'overlapShapeInto');
  const contacts = vi.spyOn(bridge.world, 'overlapShapeContactsInto');
  const guest = createGuest(
    bridge.host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        if (obstacle === 'border') {
          const cells = [];
          for (let z = 0; z < 12; z++)
            for (let x = 0; x < 12; x++)
              if (x === 0 || z === 0 || x === 11 || z === 11) cells.push({ x, z, height: 2 });
          [blocker] = spawnTileColliders(ctx, cells, { collision: 'BlockAll' });
        } else if (obstacle === 'wall' || obstacle === 'fence') {
          [blocker] = spawnTileColliders(
            ctx,
            [-1, 0, 1].map((z) => ({ x: distance, z, height: obstacle === 'wall' ? 2 : 0.9 })),
            { collision: 'BlockAll' },
          );
        } else {
          const Blocker = defineActor(`GridBlocker${String(serial++)}`, {
            components: {
              root: box(obstacle === 'Pawn' ? [0.35, 0.9, 0.35] : [1, 1, 1], {
                collision: obstacle,
              }),
            },
          });
          blocker = spawnActor(ctx, Blocker, { position: { x: distance, y: 0.9, z: 0 } }).entity;
        }
        const Hero = defineActor(`GridPhysics${String(serial++)}`, {
          components: { root: gridMovement({ collision: 'Pawn', turnInPlaceSeconds: 0, onBump }) },
        });
        hero = spawnActor(ctx, Hero, {
          position: { x: obstacle === 'border' ? 5 : 0, y: 0.9, z: obstacle === 'border' ? 5 : 0 },
        });
      },
    }),
  );
  guest.init(createGameConfig());
  setActiveRuntime(guest.state);
  let frame = 0;
  function tick(dt = 1 / 60) {
    bridge.apply(guest.tick(createFrameInput({ frame: frame++, dt })));
  }
  tick(); // Flush initialization bodies before issuing synchronous queries.
  return { hero, blocker, onBump, tick, add, overlap, contacts };
}

it.each(['wall', 'fence', 'Pawn', 'block'] as const)(
  'held grid input bumps and stays before a real Jolt %s',
  (obstacle) => {
    const t = setup(obstacle);
    for (let i = 0; i < 120; i++) {
      requestGridMove(t.hero.entity, 'east');
      t.tick();
      expect(t.hero.position.x).toBe(0);
    }
    expect(t.onBump).toHaveBeenCalled();
    expect(t.onBump.mock.calls[0][2]).toBe(t.blocker);
    expect(gridStateOf(t.hero.entity)).toMatchObject({ bumped: true, moving: false });
  },
);

it('carries a long dt through an empty tile and stops at a real wall', () => {
  const t = setup('wall', 2);
  requestGridMove(t.hero.entity, 'east');
  t.tick(0.5);
  expect(t.hero.position.x).toBeCloseTo(1);
  expect(t.onBump).toHaveBeenCalledTimes(1);
});

it.each([false, true])('keeps a held walker inside a 12x12 border (running=%s)', (run) => {
  const t = setup('border');
  for (let i = 0; i < 360; i++) {
    requestGridMove(t.hero.entity, 'east', run);
    t.tick();
    expect(t.hero.position.x).toBeLessThanOrEqual(10);
  }
  expect(t.hero.position.x).toBe(10);
  expect(t.onBump).toHaveBeenCalled();
});

it('observes solid fixed tile geometry, intersecting masks and real box contacts', () => {
  const t = setup('fence');
  expect(t.add.mock.calls[0][0]).toMatchObject({
    kind: 'static',
    shape: 'box',
    dims: [0.5, expect.closeTo(0.45, 6), 1.5],
    position: [1.5, expect.closeTo(0.45, 6), 0.5],
    layer: 2,
    flags: { sensor: false },
  });
  const hits = physics.overlapBox(
    { x: 1, y: 0.9, z: 0 },
    { x: 0.45, y: 0.81, z: 0.45 },
    { x: 0, y: 0, z: 0, w: 1 },
    16,
    undefined,
    t.hero.entity,
  );
  expect(hits).toHaveLength(1);
  expect(hits[0].entity).toBe(t.blocker);
  expect(hits[0].depth).toBeGreaterThan(0);
  expect(
    physics.overlapBox(
      t.hero.position,
      { x: 0.45, y: 0.81, z: 0.45 },
      { x: 0, y: 0, z: 0, w: 1 },
      16,
      undefined,
      t.hero.entity,
    ),
  ).toHaveLength(0);
  requestGridMove(t.hero.entity, 'east');
  t.tick();
  const query = t.overlap.mock.calls.at(-1)!;
  expect(query[3] & t.add.mock.calls[0][0].layer).toBe(2);
  expect(t.contacts.mock.results.at(-1)!.value).toBeGreaterThan(0);
  expect(t.hero.position.x).toBe(0);
});
