import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { defineActor } from '../actors/registry';
import { scene } from '../actors/components';
import { spawnActor } from '../actors/spawn';
import { destroyActor } from '../actors/lifecycle';
import { possess, setSeat } from '../actors/framework/possession';
import { runWorld } from '../actors/premade/world/testHelpers';
import { cameraComponent } from '../actors/premade/components/camera';
import { CameraActor } from '../actors/premade/scene/CameraActor';
import type { ActorHandle } from '../actors/types';
import { cameraManager, type CameraManager } from './index';
import { rotationAngles } from './limits';

const Controller = defineActor('ManagerRegressionController', { components: { root: scene() } });
const LegacyPawn = defineActor('ManagerLegacyPawn', {
  components: { root: scene(), eye: cameraComponent() },
});
const origin = { x: 0, y: 0, z: 0 };

function unusedRun(obtain: boolean) {
  let controller: ActorHandle;
  const random: number[] = [];
  const run = runWorld(
    {
      init(ctx) {
        controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        possess(ctx, controller, spawnActor(ctx, LegacyPawn, { position: origin }));
        if (obtain) expect(cameraManager.forSeat(0)).not.toBeNull();
      },
      systems: [
        (ctx) => {
          expect(controller.state['camera:manager']).toBeUndefined();
          random.push(ctx.rng.float());
          if (ctx.frame === 1) {
            const temporary = spawnActor(ctx, Controller, { position: origin });
            destroyActor(ctx, temporary);
          }
        },
      ],
    },
    3,
  );
  expect(controller!.state['camera:manager']).toBeUndefined();
  expect(run.host.log_).toEqual([]);
  return { ...run, random };
}

it('leaves unused managers out of actor state, randomness and replay output after compaction', () => {
  const first = unusedRun(false),
    saved = first.guest.snapshot();
  const expected = hashFrameOutput(first.guest.tick(createFrameInput({ frame: 3 })));
  const second = unusedRun(true);
  expect(second.random).toEqual(first.random.slice(0, 3));
  expect(hashFrameOutput(second.guest.tick(createFrameInput({ frame: 3 })))).toBe(expected);
  const restored = unusedRun(false);
  restored.guest.restore(saved);
  expect(hashFrameOutput(restored.guest.tick(createFrameInput({ frame: 3 })))).toBe(expected);
  expect(restored.host.log_).toEqual([]);
});

it('tolerates absent and destroyed targets, controllers and seats', () => {
  let controller: ActorHandle, target: ActorHandle, manager: CameraManager;
  const run = runWorld(
    {
      init(ctx) {
        controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        manager = cameraManager.forSeat(0)!;
        manager.setFOV(55);
        target = spawnActor(ctx, CameraActor, { position: origin });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) manager.setViewTarget(ctx, target);
          if (ctx.frame === 1) destroyActor(ctx, target);
          if (ctx.frame === 2) {
            expect(manager.viewTarget).toBeNull();
            destroyActor(ctx, controller);
            expect(manager.update(ctx, true)).toBe(false);
            expect(cameraManager.forSeat(0)).toBeNull();
            expect(cameraManager.forSeat(99)).toBeNull();
          }
        },
      ],
    },
    4,
  );
  expect(run.host.log_).toEqual([]);
});

function modeRun() {
  return runWorld(
    {
      player: { camera: 'thirdPerson', distance: 9, height: 2 },
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        possess(ctx, controller, spawnActor(ctx, Controller, { position: origin }));
        const m = cameraManager.forSeat(0)!;
        m.freeCamDistance = 6;
        m.freeCamOffset = { x: 1, y: 0, z: 0 };
        m.viewTargetOffset = { x: 0, y: 2, z: 0 };
        m.setCameraMode('free');
        m.viewRollMin = -0.2;
        m.viewRollMax = 0.2;
        m.addRollInput(0.4);
      },
      systems: [
        (ctx) => {
          if (!ctx.frame) return;
          const m = cameraManager.forSeat(0)!;
          if (ctx.frame >= 4) {
            // Reading ctx.camera.state takes camera ownership for the tick, which would keep the
            // declared rig from resuming; the resumed rig is checked on the frame output instead.
            expect(m.cameraMode).toBeNull();
            return;
          }
          const view = ctx.camera.state;
          if (ctx.frame === 1) {
            expect(view.mode).toBe('free');
            expect(view.follow).toBeUndefined();
            expect(m.cameraLocation.x).toBe(1);
            expect(m.cameraLocation.y).toBeCloseTo(3.6);
            expect(m.cameraLocation.z).toBe(6);
            const angles = { x: 0, y: 0, z: 0 };
            rotationAngles(m.cameraRotation, angles);
            expect(angles.z).toBeCloseTo(0.2);
            m.setCameraMode('first-person');
          }
          if (ctx.frame === 2) {
            expect(view.mode).toBe('first-person');
            expect(view.armLength).toBe(0);
            expect(m.cameraLocation.y).toBeCloseTo(3.7);
            m.setCameraMode('third-person');
          }
          if (ctx.frame === 3) {
            expect(view.mode).toBe('third-person');
            expect(view.armLength).toBe(6);
            m.resetCameraMode();
          }
        },
      ],
    },
    1,
  );
}

it('persists builtin mode overrides, distance, offsets and local roll, then resets to the declared rig', () => {
  const first = modeRun(),
    saved = first.guest.snapshot(),
    expected = [];
  let last: ReturnType<typeof first.guest.tick> | undefined;
  for (let frame = 1; frame < 6; frame++) {
    last = first.guest.tick(createFrameInput({ frame }));
    expected.push(hashFrameOutput(last));
  }
  expect(last?.camera).toMatchObject({ mode: 'third-person', armLength: 9 });
  const second = modeRun();
  second.guest.restore(saved);
  const actual = [];
  for (let frame = 1; frame < 6; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('holds a fixed mode without a pawn and applies local roll without accumulating it each tick', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        ctx.camera.set({ x: 3, y: 4, z: 5 }, { x: 0, y: 0, z: 0, w: 1 });
        const manager = cameraManager.forSeat(0)!;
        manager.setCameraMode('fixed');
        manager.addRollInput(0.2);
      },
      systems: [
        (ctx) => {
          if (ctx.frame > 0) {
            const manager = cameraManager.forSeat(0)!;
            expect(ctx.camera.state.mode).toBe('fixed');
            expect(manager.cameraLocation).toEqual({ x: 3, y: 4, z: 5 });
            const angles = { x: 0, y: 0, z: 0 };
            rotationAngles(manager.cameraRotation, angles);
            expect(angles.z).toBeCloseTo(0.2);
          }
          if (ctx.frame === 1) ctx.camera.set({ x: 99, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
        },
      ],
    },
    4,
  );
  expect(run.host.log_).toEqual([]);
});
