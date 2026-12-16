import { expect, it } from 'vitest';
import { ui } from '../ui/ui';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { defineActor } from '../actors/registry';
import { scene } from '../actors/components';
import { spawnActor } from '../actors/spawn';
import { setSeat } from '../actors/framework/possession';
import { runWorld } from '../actors/premade/world/testHelpers';
import { cameraComponent } from '../actors/premade/components/camera';
import type { CameraState } from '../types';
import { CameraActor } from '../actors/premade/scene/CameraActor';
import { setViewTargetWithBlend } from '../actors/premade/components/view';
import { cameraManager } from './index';
import { blendAlpha, blendPOV, makePOV } from './blend';
import { anglesRotation, rotationAngles } from './limits';
import type { CameraPOV } from './types';

const Controller = defineActor('ManagerTestController', { components: { root: scene() } });
const origin = { x: 0, y: 0, z: 0 };

it('evaluates every transition curve and shortest arc quaternion blend', () => {
  expect(blendAlpha(0.25)).toBe(0.25);
  expect(blendAlpha(0.25, 'cubic')).toBe(0.15625);
  expect(blendAlpha(0.25, 'easeIn', 2)).toBe(0.0625);
  expect(blendAlpha(0.25, 'easeOut', 2)).toBe(0.4375);
  expect(blendAlpha(0.25, 'easeInOut', 2)).toBe(0.125);
  expect(blendAlpha(0.75, 'easeInOut', 2)).toBe(0.875);
  expect(blendAlpha(0, 'preBlended')).toBe(1);
  expect(blendAlpha(-1)).toBe(0);
  expect(blendAlpha(2)).toBe(1);
  const a = makePOV(),
    b = makePOV(),
    out = makePOV();
  b.position.x = 10;
  b.fovYDeg = 45;
  b.rotation.w = -1;
  blendPOV(out, a, b, 0.5);
  expect(out.position.x).toBe(5);
  expect(out.fovYDeg).toBe(60);
  expect(Math.abs(out.rotation.w)).toBeCloseTo(1);
});

it('blends outgoing views, dispatches actor hooks, completes once and resets camera cuts', () => {
  const seen: string[] = [];
  const Eye = defineActor('ManagerTestEye', {
    components: { root: scene() },
    calcCamera(self, _ctx, out) {
      out.position.x = self.position.x;
      out.position.y = 0;
      out.position.z = 0;
      out.rotation.x = 0;
      out.rotation.y = 0;
      out.rotation.z = 0;
      out.rotation.w = 1;
      out.fovYDeg = 50;
      return true;
    },
    onBecomeViewTarget() {
      seen.push('become');
    },
    onEndViewTarget() {
      seen.push('end');
    },
  });
  let target: ReturnType<typeof spawnActor>;
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const first = spawnActor(ctx, Eye, { position: origin });
        target = spawnActor(ctx, Eye, { position: { x: 10, y: 0, z: 0 } });
        cameraManager.forSeat(0)!.setViewTarget(ctx, first);
        cameraManager.forSeat(0)!.onBlendComplete = () => {
          seen.push('complete');
        };
      },
      systems: [
        (ctx) => {
          const manager = cameraManager.forSeat(0)!;
          if (ctx.frame === 1) {
            expect(manager.gameCameraCutThisFrame).toBe(true);
            setViewTargetWithBlend(ctx, 0, target, { blendTime: ctx.dt * 2, lockOutgoing: true });
          }
          if (ctx.frame === 2) {
            expect(manager.cameraLocation.x).toBeCloseTo(5);
            expect(manager.pendingViewTarget).toBe(target);
            expect(manager.gameCameraCutThisFrame).toBe(false);
          }
          if (ctx.frame === 3) {
            expect(manager.cameraLocation.x).toBe(10);
            expect(manager.pendingViewTarget).toBeNull();
          }
        },
      ],
    },
    4,
  );
  expect(seen).toEqual(['become', 'end', 'become', 'complete']);
  expect(run.host.log_).toEqual([]);
});

it('orders modifiers, stops the stack, locks FOV and clamps rotation', () => {
  const order: string[] = [];
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const eye = spawnActor(ctx, CameraActor, { position: origin });
        const m = cameraManager.forSeat(0)!;
        m.setViewTarget(ctx, eye);
        m.viewPitchMin = -0.1;
        m.viewPitchMax = 0.1;
        m.viewYawMin = -0.2;
        m.viewYawMax = 0.2;
        m.viewRollMin = -0.3;
        m.viewRollMax = 0.3;
        m.addNewCameraModifier({
          id: 'late',
          priority: 20,
          modify() {
            order.push('late');
          },
        });
        m.addNewCameraModifier({
          id: 'early',
          priority: 10,
          modify(view) {
            order.push('early');
            anglesRotation({ x: 0.5, y: 0.6, z: 0.7 }, view.rotation);
            return true;
          },
        });
        expect(
          m.addNewCameraModifier({ id: 'exclusive', priority: 10, exclusive: true, modify() {} }),
        ).toBeNull();
        m.setFOV(42);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) return;
          const m = cameraManager.forSeat(0)!;
          expect(m.fovAngle).toBe(42);
          expect(m.getLockedFOV()).toBe(42);
          const angles = { x: 0, y: 0, z: 0 };
          rotationAngles(m.getCameraRotation(), angles);
          expect(angles.x).toBeCloseTo(0.1);
          expect(angles.y).toBeCloseTo(0.2);
          expect(angles.z).toBeCloseTo(0.3);
          m.unlockFOV();
          expect(m.getLockedFOV()).toBe(0);
          m.setFov(42);
        },
      ],
    },
    3,
  );
  expect(order).toEqual(['early', 'early', 'early']);
  expect(run.host.log_).toEqual([]);
});

function replay() {
  return runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const eye = spawnActor(ctx, CameraActor, { position: { x: 12, y: 2, z: 0 } });
        const m = cameraManager.forSeat(0)!;
        m.setViewTarget(ctx, eye, { blendTime: 0.2, blendFunction: 'easeInOut' });
        m.startCameraShake(ctx, {
          amplitude: 0.1,
          rotationAmplitude: 0.02,
          fovAmplitude: 1,
          duration: 1,
          blendIn: 0.1,
          blendOut: 0.2,
        });
        m.startCameraFade(0, 1, 0.4, { x: 0.1, y: 0.2, z: 0.3 }, true);
        m.addNewCameraModifier({
          id: 'raise',
          modify(view, _dt, alpha) {
            view.position.y += alpha;
          },
        });
      },
    },
    3,
  );
}

it('round trips in-flight blends, fades, seeded shakes and modifier enable envelopes', () => {
  const first = replay(),
    saved = first.guest.snapshot();
  const expected = [];
  for (let frame = 3; frame < 12; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = replay();
  second.guest.restore(saved);
  const actual = [];
  for (let frame = 3; frame < 12; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('transports seat fades without replacing page UI and clears manual fades', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        cameraManager.forSeat(0)!.setManualCameraFade(0.5, { x: 1, y: 0, z: 0 });
      },
      systems: [
        (ctx) => {
          ui.set({ type: 'button', id: 'fade-test', text: String(ctx.frame) });
          if (ctx.frame >= 2) cameraManager.forSeat(0)!.stopCameraFade();
        },
      ],
    },
    1,
  );
  const output = run.guest.tick(createFrameInput({ frame: 1 }));
  const model = JSON.parse(output.ui!) as { cameraFades: { seat: number; alpha: number }[] };
  expect(model.cameraFades).toEqual([{ seat: 0, r: 1, g: 0, b: 0, alpha: 0.5 }]);
  expect((JSON.parse(output.ui!) as { nodes: unknown }).nodes).toEqual([
    { type: 'button', id: 'fade-test', text: '1' },
  ]);
  const cleared = run.guest.tick(createFrameInput({ frame: 2 }));
  expect(
    (JSON.parse(cleared.ui!) as { cameraFades: { alpha: number }[] }).cameraFades[0].alpha,
  ).toBe(0);
});

it('honors eye hooks without requiring camera components', () => {
  const Eye = defineActor('ManagerHookEye', {
    components: { root: scene() },
    hasActiveCameraComponent() {
      return false;
    },
    getEyesViewPoint(_self, _ctx, out: CameraPOV) {
      out.position.y = 3;
    },
  });
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        cameraManager.forSeat(0)!.setViewTarget(ctx, spawnActor(ctx, Eye, { position: origin }));
      },
      systems: [
        (ctx) => {
          if (ctx.frame > 0) expect(cameraManager.forSeat(0)!.cameraLocation.y).toBe(3);
        },
      ],
    },
    2,
  );
  expect(run.host.log_).toEqual([]);
});

it('uses optional component view readers and preserves their projection and clip settings', () => {
  const component = Object.assign(cameraComponent(), {
    getView(_self: unknown, out: CameraState) {
      out.position.x = 4;
      out.position.y = 0;
      out.position.z = 0;
      out.projection = 'orthographic';
      out.near = 0.25;
      out.far = 50;
      out.fovYDeg = 40;
    },
  });
  const Eye = defineActor('ManagerExtendedComponent', {
    components: { root: scene(), eye: component },
  });
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        cameraManager.forSeat(0)!.setViewTarget(ctx, spawnActor(ctx, Eye, { position: origin }));
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) return;
          const view = ctx.camera.state;
          expect(view.projection).toBe('orthographic');
          expect(view.near).toBe(0.25);
          expect(view.far).toBe(50);
        },
      ],
    },
    2,
  );
  expect(run.host.log_).toEqual([]);
});
