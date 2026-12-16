import { expect, it } from 'vitest';
import { defineActor } from '../actors/registry';
import { scene } from '../actors/components';
import { spawnActor } from '../actors/spawn';
import { possess, setSeat } from '../actors/framework/possession';
import { runWorld } from '../actors/premade/world/testHelpers';
import { CameraActor } from '../actors/premade/scene/CameraActor';
import { cameraManager } from './index';
import type { CameraPOV } from './types';

const Controller = defineActor('ManagerEffectsTestController', { components: { root: scene() } });
const origin = { x: 0, y: 0, z: 0 };

it('tracks moving outgoing targets unless locked and rebases interrupted blends', () => {
  const Moving = defineActor('ManagerMovingEye', {
    components: { root: scene() },
    calcCamera(self, ctx, out) {
      out.position.x = self.position.x + ctx.frame;
      out.position.y = 0;
      out.position.z = 0;
      out.rotation.x = 0;
      out.rotation.y = 0;
      out.rotation.z = 0;
      out.rotation.w = 1;
      return true;
    },
  });
  for (const locked of [false, true]) {
    let first: ReturnType<typeof spawnActor>, second: ReturnType<typeof spawnActor>;
    const run = runWorld(
      {
        init(ctx) {
          const controller = spawnActor(ctx, Controller, { position: origin });
          setSeat(controller, 0);
          first = spawnActor(ctx, Moving, { position: origin });
          second = spawnActor(ctx, CameraActor, { position: { x: 10, y: 0, z: 0 } });
          cameraManager.forSeat(0)!.setViewTarget(ctx, first);
        },
        systems: [
          (ctx) => {
            const m = cameraManager.forSeat(0)!;
            if (ctx.frame === 1)
              m.setViewTarget(ctx, second, { blendTime: ctx.dt * 4, lockOutgoing: locked });
            if (ctx.frame === 2) {
              expect(m.cameraLocation.x).toBeCloseTo(locked ? 2.5 : 3.25);
              m.setViewTarget(ctx, first, { blendTime: ctx.dt * 2 });
            }
            if (ctx.frame === 3)
              expect(m.cameraLocation.x).toBeCloseTo(((locked ? 2.5 : 3.25) + 2) / 2);
          },
        ],
      },
      4,
    );
    expect(run.host.log_).toEqual([]);
  }
});

it('ramps modifier alpha and supports disable, toggle, lookup, enumeration and removal', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const m = cameraManager.forSeat(0)!;
        m.setViewTarget(ctx, spawnActor(ctx, CameraActor, { position: origin }));
        const modifier = {
          id: 'offset',
          modify(view: CameraPOV, _dt: number, alpha: number) {
            view.position.x += alpha;
          },
        };
        m.addNewCameraModifier(modifier);
        expect(m.findCameraModifierByClass('offset')).toBe(modifier);
        let count = 0;
        m.forEachCameraModifier(() => {
          count++;
        });
        expect(count).toBe(1);
        m.modifiers.disableModifier('offset', ctx.dt * 2);
        expect(m.modifiers.isPendingDisable('offset')).toBe(true);
      },
      systems: [
        (ctx) => {
          const m = cameraManager.forSeat(0)!;
          if (ctx.frame === 1) expect(m.cameraLocation.x).toBeCloseTo(0.5);
          if (ctx.frame === 2) {
            expect(m.modifiers.isDisabled('offset')).toBe(true);
            m.modifiers.toggleModifier('offset');
          }
          if (ctx.frame === 3) {
            expect(m.cameraLocation.x).toBe(1);
            const modifier = m.findCameraModifierByClass('offset')!;
            expect(m.removeCameraModifier(modifier)).toBe(true);
            expect(m.removeCameraModifier(modifier)).toBe(false);
            expect(m.findCameraModifierByClass('offset')).toBeNull();
          }
        },
      ],
    },
    4,
  );
  expect(run.host.log_).toEqual([]);
});

it('bounds shake capacity, stops instances and source groups and attenuates distant sources', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const m = cameraManager.forSeat(0)!;
        m.setViewTarget(ctx, spawnActor(ctx, CameraActor, { position: origin }));
        const distant = m.startCameraShakeFromSource(
          ctx,
          { amplitude: 100, duration: 1 },
          2,
          { x: 100, y: 0, z: 0 },
          0,
          10,
        );
        expect(distant).toBeGreaterThan(0);
        const local = m.startCameraShake(ctx, {
          amplitude: 1,
          name: 'local',
          blendOut: ctx.dt * 2,
        });
        m.stopCameraShake(local);
        m.stopAllInstancesOfCameraShake('local');
        for (let i = 0; i < 15; i++) m.startCameraShake(ctx, { amplitude: 0 });
        expect(m.startCameraShake(ctx, { amplitude: 1 })).toBe(0);
        m.stopAllCameraShakesFromSource(0);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) {
            const m = cameraManager.forSeat(0)!;
            expect(m.cameraLocation.x).toBe(0);
            m.stopCameraShakesFromSource(2);
            const id = m.startCameraShake(ctx, { amplitude: 1, blendOut: ctx.dt * 2 });
            m.stopCameraShake(id, false);
          }
          if (ctx.frame === 3) {
            const m = cameraManager.forSeat(0)!;
            expect(m.state.shakes.some((s) => s.active)).toBe(false);
            m.stopAllCameraShakes();
          }
        },
      ],
    },
    4,
  );
  expect(run.host.log_).toEqual([]);
});

it('steps fade endpoints, holds completed fades and clears them explicitly', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        cameraManager.forSeat(0)!.startCameraFade(0, 1, ctx.dt * 2, { x: 0, y: 0, z: 0 }, true);
      },
      systems: [
        (ctx) => {
          const m = cameraManager.forSeat(0)!;
          if (ctx.frame === 1) expect(m.state.fade.amount).toBeCloseTo(0.5);
          if (ctx.frame === 2) {
            expect(m.state.fade.amount).toBe(1);
            m.stopCameraFade();
          }
          if (ctx.frame === 3) {
            expect(m.state.fade.amount).toBe(0);
            m.startCameraFade(0, 1, 0, { x: 1, y: 1, z: 1 }, true);
            expect(m.state.fade.amount).toBe(1);
          }
        },
      ],
    },
    4,
  );
  expect(run.host.log_).toEqual([]);
});

it('applies FOV overrides after builtin rigs while preserving follow ownership and arm length', () => {
  const run = runWorld(
    {
      player: { camera: 'thirdPerson', distance: 4, height: 1.6 },
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        possess(ctx, controller, spawnActor(ctx, Controller, { position: origin }));
        cameraManager.forSeat(0)!.setFOV(47);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) return;
          const view = ctx.camera.state;
          expect(view.mode).toBe('third-person');
          expect(view.armLength).toBe(4);
          expect(view.fovYDeg).toBe(47);
        },
      ],
    },
    3,
  );
  expect(run.host.log_).toEqual([]);
});
