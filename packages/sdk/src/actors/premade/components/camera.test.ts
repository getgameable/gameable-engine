import { createGuest } from '../../../runtime';
import { defineGame } from '../../../defineGame';
import { viewport } from '../../../view';
import { possess, setSeat } from '../../framework/possession';
import { runWorld } from '../world/testHelpers';
import { cameraArm } from './cameraArm';
import { setViewTarget } from './view';
import { expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { defineActor } from '../../registry';
import { scene } from '../../components';
import { cameraComponent } from './camera';
import { CameraActor, cameraActorComponent, notifyCameraCut } from '../scene/CameraActor';
import { runScene } from '../scene/testSupport';
import { viewInfo } from '../../../camera/viewInfo';

const eye = cameraComponent({ fov: 70, projection: 'orthographic', orthoWidth: 20 });
const TestCamera = defineActor('SavedComponentCameraTest', { components: { root: scene(), eye } });

it('owns a camera component and emits saved projection settings and cuts for one step', () => {
  const run = runScene({
    init(ctx) {
      const actor = spawnActor(ctx, CameraActor, {
        position: { x: 1, y: 2, z: 3 },
        props: { autoActivateSeat: 0 },
      });
      cameraActorComponent.configure(actor, {
        projection: 'orthographic',
        orthoWidth: 40,
        aspectRatio: 1,
        constrainAspectRatio: true,
      });
      notifyCameraCut(actor);
    },
  });
  expect(run.outputs[0].camera).toMatchObject({
    projection: 'orthographic',
    orthoWidth: 40,
    cameraCut: true,
    position: { x: 1, y: 2, z: 3 },
  });
  expect(run.outputs[1].camera.cameraCut).toBe(false);
  const saved = run.guest.snapshot();
  run.guest.restore(saved);
  expect(run.guest.tick(createFrameInput()).camera.orthoWidth).toBe(40);
});

it('composes per-instance offsets and weighted grading and restores them from snapshots', () => {
  const out = viewInfo.create();
  const run = runScene(
    {
      init(ctx) {
        const actor = spawnActor(ctx, TestCamera, {
          name: 'offset-view',
          position: { x: 2, y: 0, z: 0 },
        });
        eye.addAdditiveOffset(actor, { x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 10, 'eye');
        eye.addOrUpdateBlendable(actor, 'bright', { exposure: 3 }, 0.5, 'eye');
        eye.addExtraPostProcessBlend(actor, { vignette: 1 }, 0.25, 'eye');
      },
      systems: [
        () => {
          const actor = actors.named('offset-view');
          if (!actor) throw new Error('missing actor');
          eye.getView(actor, out, 'eye');
          expect(out.position.x).toBe(3);
          expect(out.fovYDeg).toBe(80);
          expect(out.postProcessSettings).toMatchObject({ exposure: 2, vignette: 0.25 });
          expect(eye.getExtraPostProcessBlends(actor, 'eye')).toHaveLength(1);
        },
      ],
    },
    1,
  );
  const saved = run.guest.snapshot();
  run.guest.restore(saved);
  run.guest.tick(createFrameInput());
  expect(run.host.warnings()).toEqual([]);
});

it('clears component offsets, removes named blends and clears extra blends independently', () => {
  const run = runScene(
    {
      init(ctx) {
        const actor = spawnActor(ctx, TestCamera, {
          name: 'clear-view',
          position: { x: 0, y: 0, z: 0 },
        });
        eye.addAdditiveOffset(actor, { x: 3, y: 0, z: 0 }, { x: 0, y: 0, z: 0, w: 1 }, 10, 'eye');
        eye.addOrUpdateBlendable(actor, 'named', { exposure: 2 }, 1, 'eye');
        eye.addOrUpdateBlendable(actor, 'named', { exposure: 3 }, 1, 'eye');
        eye.addExtraPostProcessBlend(actor, { vignette: 1 }, 1, 'eye');
        eye.clearExtraPostProcessBlends(actor, 'eye');
        expect(eye.getExtraPostProcessBlends(actor, 'eye')).toHaveLength(0);
        eye.clearAdditiveOffset(actor, 'eye');
        expect(eye.getAdditiveOffset(actor, 'eye').fov).toBe(0);
        const view = viewInfo.create();
        eye.getView(actor, view, 'eye');
        expect(view.postProcessSettings?.exposure).toBe(3);
        eye.removeBlendable(actor, 'named', 'eye');
        eye.getView(actor, view, 'eye');
        expect(view.postProcessSettings).toBeUndefined();
        expect(view.fovYDeg).toBe(70);
      },
    },
    1,
  );
  expect(run.host.warnings()).toEqual([]);
});

const Controller = defineActor('CameraComponentTestController', {
  components: { root: scene() },
});
const Eye = defineActor('CameraComponentTestEye', {
  components: {
    root: scene(),
    eye: cameraComponent({ offset: [0, 2, 0] }),
  },
});
const Boom = defineActor('CameraComponentTestBoom', {
  components: {
    root: scene(),
    arm: cameraArm(5, { collide: false }),
    eye: cameraComponent({ attach: 'arm', fov: 90 }),
  },
});

it('defaults to 70 degrees and routes the camera world transform from any actor target', () => {
  const run = runWorld({
    init(ctx) {
      const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
      const target = spawnActor(ctx, Eye, { position: { x: 3, y: 4, z: 5 }, yaw: 90 });
      setSeat(controller, 0);
      setViewTarget(ctx, 0, target);
    },
    systems: [
      (ctx) => {
        const state = ctx.camera.state;
        expect(state.position).toEqual({ x: 3, y: 6, z: 5 });
        expect(state.rotation.y).toBeCloseTo(Math.SQRT1_2);
        expect(state.rotation.w).toBeCloseTo(Math.SQRT1_2);
        expect(state.fovYDeg).toBe(70);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('does not query or shorten an arm when collision is disabled', () => {
  let calls = 0;
  let restore = () => {};
  try {
    const run = runWorld({
      init(ctx) {
        const pawn = spawnActor(ctx, Boom, { position: { x: 0, y: 0, z: 0 } });
        const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        setSeat(controller, 0);
        possess(ctx, controller, pawn);
        const raycast = ctx.physics.raycast;
        ctx.physics.raycast = () => {
          calls++;
          return null;
        };
        restore = () => {
          ctx.physics.raycast = raycast;
        };
      },
      systems: [
        (ctx) => {
          expect(ctx.camera.state.position.z).toBe(-5);
          expect(ctx.camera.state.fovYDeg).toBe(90);
        },
      ],
    });
    expect(calls).toBe(0);
    expect(run.host.log_).toEqual([]);
  } finally {
    restore();
  }
});

it('rejects invalid fields of view and arm settings at declaration time', () => {
  for (const fov of [0, 180, -1, Infinity, NaN]) expect(() => cameraComponent({ fov })).toThrow();
  expect(() => cameraArm(-1)).toThrow();
  expect(() => cameraArm(1, { probeMargin: -1 })).toThrow();
  expect(() => cameraArm(1, { lagSpeed: Infinity })).toThrow();
});

it('chooses the owning pawn control rotation and exposes constrained viewport rectangles', () => {
  const controlEye = cameraComponent({
    usePawnControlRotation: true,
    aspectRatio: 1,
    constrainAspectRatio: true,
  });
  const Pawn = defineActor('CameraControlRotationTestPawn', {
    components: { root: scene(), eye: controlEye },
  });
  const run = runScene(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: { x: 0, y: 0, z: 0 } });
        const pawn = spawnActor(ctx, Pawn, { position: { x: 0, y: 0, z: 0 } });
        setSeat(controller, 0);
        possess(ctx, controller, pawn);
        ctx.camera.look.yaw = Math.PI / 2;
        setViewTarget(ctx, 0, pawn);
      },
      systems: [
        (ctx) => {
          expect(ctx.camera.state.rotation.y).toBeCloseTo(Math.SQRT1_2);
          expect(ctx.camera.state.rotation.w).toBeCloseTo(Math.SQRT1_2);
          const size = viewport();
          expect(size.constrained?.width).toBe(size.constrained?.height);
          expect(size.unscaled?.width).toBe(size.width);
        },
      ],
    },
    1,
  );
  expect(run.host.warnings()).toEqual([]);
});

it('auto-activates independent seats and saves each seat camera presentation', () => {
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 128 },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) {
            spawnActor(ctx, CameraActor, {
              position: { x: 10, y: 0, z: 0 },
              props: { autoActivateSeat: 1 },
            });
            const second = spawnActor(ctx, CameraActor, {
              position: { x: 20, y: 0, z: 0 },
              props: { autoActivateSeat: 2 },
            });
            cameraActorComponent.configure(second, { projection: 'orthographic', orthoWidth: 32 });
          } else {
            expect(ctx.players.get(1)?.camera.state.position.x).toBe(10);
            expect(ctx.players.get(2)?.camera.state.position.x).toBe(20);
            expect(ctx.players.get(2)?.camera.state.orthoWidth).toBe(32);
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
  const saved = guest.snapshot();
  guest.restore(saved);
  guest.tick(createFrameInput());
  expect(host.warnings()).toEqual([]);
});
