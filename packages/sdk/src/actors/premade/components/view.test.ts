import { expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  hashFrameOutput,
  simulate,
} from '@gameable/test-harness';
import { defineGame } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { possess, setSeat } from '../../framework/possession';
import type { ActorHandle } from '../../types';
import { CameraActor } from '../scene/CameraActor';
import { runWorld } from '../world/testHelpers';
import { cameraComponent } from './camera';
import { cameraArm } from './cameraArm';
import { setViewTarget, viewTargetOf } from './view';

const Controller = defineActor('ViewTestController', { components: { root: scene() } });
const Pawn = defineActor('ViewTestPawn', {
  components: {
    root: scene(),
    arm: cameraArm(3, { collide: false, lagSpeed: 4 }),
    eye: cameraComponent({ attach: 'arm', fov: 85 }),
  },
  tick(self, ctx) {
    if (ctx.frame > 0) self.setPosition(ctx, { x: ctx.frame, y: 0, z: 0 });
  },
});
const Empty = defineActor('ViewTestEmpty', { components: { root: scene() } });

it('routes a pawn camera, supports CameraActor targets, null reset, and destroyed target fallback', () => {
  let target: ActorHandle;
  const run = runWorld(
    {
      init(ctx) {
        const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } });
        const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        setSeat(controller, 0);
        possess(ctx, controller, pawn);
        target = spawnActor(ctx, CameraActor, {
          position: { x: 8, y: 2, z: 4 },
          props: { fov: 50 },
        });
      },
      systems: [
        (ctx) => {
          const view = ctx.camera.state;
          if (ctx.frame === 0 || ctx.frame === 2 || ctx.frame === 4) {
            expect(view.fovYDeg).toBe(85);
            expect(view.position.z).toBe(-3);
          } else {
            expect(view.fovYDeg).toBe(50);
            expect(view.position.x).toBe(8);
          }
          if (ctx.frame === 0 || ctx.frame === 2) setViewTarget(ctx, 0, target);
          if (ctx.frame === 1) setViewTarget(ctx, 0, null);
          if (ctx.frame === 3) {
            destroyActor(ctx, target);
            // Reusing an ECS slot must not revive the saved target identity.
            spawnActor(ctx, CameraActor, { position: { x: 99, y: 0, z: 0 } });
          }
          if (ctx.frame === 4) expect(viewTargetOf(0)).toBeNull();
        },
      ],
    },
    5,
  );
  expect(run.host.log_).toEqual([]);
});

it('leaves an actor without a camera alone', () => {
  const run = runWorld({
    init(ctx) {
      const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
      const empty = spawnActor(ctx, Empty, { position: { x: 99, y: 0, z: 0 } });
      setSeat(controller, 0);
      possess(ctx, controller, empty);
      ctx.camera.set({ x: 7, y: 8, z: 9 }, { x: 0, y: 0, z: 0, w: 1 }, 42);
      setViewTarget(ctx, 0, empty);
    },
    systems: [
      (ctx) => {
        expect(ctx.camera.state.position.x).toBe(7);
        expect(ctx.camera.state.fovYDeg).toBe(42);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('writes each room seat camera independently using its own look', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            for (const seat of [1, 2]) {
              const pawn = spawnActor(ctx, Pawn, { position: { x: seat * 10, y: 0, z: 0 } });
              const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
              setSeat(controller, seat);
              possess(ctx, controller, pawn);
              ctx.players.get(seat)!.camera.look.yaw = seat === 1 ? 0 : Math.PI / 2;
            }
          } else {
            expect(ctx.players.get(1)!.camera.state.position.z).toBeCloseTo(-3);
            expect(ctx.players.get(2)!.camera.state.position.z).toBeCloseTo(0);
            expect(ctx.players.get(1)!.camera.state.fovYDeg).toBe(85);
            expect(ctx.players.get(2)!.camera.state.fovYDeg).toBe(85);
          }
        },
      ],
    }),
  );
  guest.init(
    createGameConfig({ options: JSON.stringify({ net: { role: 'authority', maxPlayers: 2 } }) }),
  );
  simulate(guest, {
    frames: 2,
    script: (frame) =>
      frame === 0
        ? {
            events: [
              { tag: 'player-joined', val: { player: 1, name: 'one', data: '{}' } },
              { tag: 'player-joined', val: { player: 2, name: 'two', data: '{}' } },
            ],
          }
        : {},
  });
  expect(host.log_).toEqual([]);
});

/**
 * Create a fresh guest with saved view-target and lag state.
 *
 * @returns A stepped guest and mock host.
 */
function replayRun() {
  return runWorld(
    {
      init(ctx) {
        const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } });
        const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        setSeat(controller, 0);
        possess(ctx, controller, pawn);
        const target = spawnActor(ctx, CameraActor, {
          name: 'saved-view',
          position: { x: 8, y: 0, z: 0 },
        });
        setViewTarget(ctx, 0, target);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 3) setViewTarget(ctx, 0, null);
          if (ctx.frame < 3) expect(viewTargetOf(0)).toBe(actors.named('saved-view'));
        },
      ],
    },
    2,
  );
}

it('restores explicit targets and in-flight arm lag into a fresh guest deterministically', () => {
  const first = replayRun();
  const saved = first.guest.snapshot();
  const expected = [];
  for (let frame = 2; frame < 7; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = replayRun();
  second.guest.restore(saved);
  const actual = [];
  for (let frame = 2; frame < 7; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('does not route views or accept view target changes on a client', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        const eye = spawnActor(ctx, CameraActor, { position: { x: 99, y: 0, z: 0 } });
        setSeat(controller, 0);
        setViewTarget(ctx, 0, eye);
        expect(viewTargetOf(0)).toBeNull();
        ctx.camera.set({ x: 7, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
      },
      systems: [
        {
          on: 'client',
          run(ctx) {
            expect(ctx.camera.state.position.x).toBe(7);
          },
        },
      ],
    }),
  );
  guest.init(
    createGameConfig({ options: JSON.stringify({ net: { role: 'client', maxPlayers: 2 } }) }),
  );
  simulate(guest, { frames: 2 });
  expect(host.log_).toEqual([]);
});
