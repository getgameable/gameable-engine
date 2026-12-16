import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { makeCameraState } from '../camera';
import { scene } from '../actors/components';
import { actors } from '../actors/query';
import { defineActor } from '../actors/registry';
import { spawnActor } from '../actors/spawn';
import { setSeat } from '../actors/framework/possession';
import { cameraComponent } from '../actors/premade/components/camera';
import { CameraActor, cameraActorComponent } from '../actors/premade/scene/CameraActor';
import { runWorld } from '../actors/premade/world/testHelpers';
import { calcActorCamera } from './actorView';
import { copyViewSettings } from './viewSettings';
import { cameraManager } from './index';

const origin = { x: 0, y: 0, z: 0 };
const Controller = defineActor('ManagerIntegrationController', { components: { root: scene() } });

it('defaults to the first main camera declaration even when a calcCamera override declines', () => {
  const eye = cameraComponent({
    offset: [0, 2, 0],
    projection: 'orthographic',
    near: 0.25,
    far: 80,
    orthoWidth: 32,
    aspectRatio: 2,
    desiredFOV: 65,
    overscan: 0.2,
    asymmetricOverscan: { x: 0.1, y: 0.2, z: 0.3, w: 0.4 },
    postProcessSettings: { exposure: 2, depthOfField: { focus: 4 } },
  });
  const Eye = defineActor('ManagerIntegrationDefaultEye', {
    components: { root: scene(), first: eye, second: cameraComponent({ fov: 20 }) },
    calcCamera() {
      return false;
    },
  });
  const expected = makeCameraState(),
    actual = makeCameraState();
  const run = runWorld(
    {
      init(ctx) {
        const actor = spawnActor(ctx, Eye, { name: 'default-eye', position: origin });
        eye.notifyCameraCut(actor, 'first');
      },
      systems: [
        (ctx) => {
          const actor = actors.named('default-eye');
          if (!actor) throw new Error('missing eye');
          eye.getView(actor, expected, 'first');
          expect(calcActorCamera(actor, ctx, actual)).toBe(true);
          expect(actual).toEqual(expected);
          expect(actual.position.y).toBe(2);
          expect(actual.cameraCut).toBe(ctx.frame === 0);
        },
      ],
    },
    2,
  );
  expect(run.host.log_).toEqual([]);
});

it('uses main CameraActor component settings and applies the property delta to both FOV values', () => {
  const expected = makeCameraState(),
    actual = makeCameraState();
  const run = runWorld(
    {
      init(ctx) {
        const actor = spawnActor(ctx, CameraActor, {
          position: { x: 3, y: 4, z: 5 },
          props: { fov: 85 },
        });
        cameraActorComponent.configure(actor, { fovYDeg: 60, desiredFOV: 50, orthoWidth: 25 });
        cameraActorComponent.getView(actor, expected, 'cameraComponent');
        const delta = 85 - cameraActorComponent.fov;
        expected.fovYDeg += delta;
        if (expected.desiredFOV !== undefined) expected.desiredFOV += delta;
        expect(calcActorCamera(actor, ctx, actual)).toBe(true);
        expect(actual).toEqual(expected);
      },
    },
    1,
  );
  expect(run.host.log_).toEqual([]);
});

it('copies and clears main optional settings together with projection, clipping and camera cuts', () => {
  const source = makeCameraState(),
    out = makeCameraState();
  source.projection = 'orthographic';
  source.near = 0.5;
  source.far = 50;
  source.orthoWidth = 30;
  source.aspectRatio = 2;
  source.desiredFOV = 55;
  source.previousTransform = { position: origin, rotation: { x: 0, y: 0, z: 0, w: 1 } };
  source.postProcessSettings = { depthOfField: { focus: 4 }, exposure: 2 };
  source.cameraCut = true;
  copyViewSettings(out, source);
  expect(out).toMatchObject({
    projection: 'orthographic',
    near: 0.5,
    far: 50,
    orthoWidth: 30,
    aspectRatio: 2,
    desiredFOV: 55,
    cameraCut: true,
    previousTransform: source.previousTransform,
    postProcessSettings: source.postProcessSettings,
  });
  copyViewSettings(out, makeCameraState());
  expect(out.projection).toBe('perspective');
  expect(out.orthoWidth).toBeUndefined();
  expect(out.aspectRatio).toBeUndefined();
  expect(out.desiredFOV).toBeUndefined();
  expect(out.cameraCut).toBeUndefined();
  expect(out.previousTransform).toBeUndefined();
  expect(out.postProcessSettings).toBeUndefined();
});

function composedRun() {
  return runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const actor = spawnActor(ctx, CameraActor, { position: origin });
        cameraActorComponent.configure(actor, {
          projection: 'orthographic',
          near: 0.25,
          far: 80,
          orthoWidth: 32,
          aspectRatio: 2,
          constrainAspectRatio: true,
          postProcessBlendWeight: 0.5,
          postProcessSettings: { exposure: 3, depthOfField: { focus: 4, strength: 0.8 } },
        });
        const manager = cameraManager.forSeat(0)!;
        manager.setViewTarget(ctx, actor);
        manager.addCachedPPBlend({ exposure: 4 }, 0.5, 'override');
        manager.setDesiredColorScale({ x: 0.5, y: 1, z: 1 });
      },
    },
    1,
  );
}

it('layers manager grading onto main post settings while preserving weighted DOF and snapshot hashes', () => {
  const first = composedRun();
  const output = first.guest.tick(createFrameInput({ frame: 1 }));
  expect(output.camera).toMatchObject({
    projection: 'orthographic',
    near: 0.25,
    far: 80,
    orthoWidth: 32,
    aspectRatio: 2,
    constrainAspectRatio: true,
    postProcessBlendWeight: 1,
    postProcessSettings: {
      exposure: 3,
      tint: { x: 0.5, y: 1, z: 1 },
      depthOfField: { focus: 4, strength: Math.fround(0.4) },
    },
  });
  const saved = first.guest.snapshot();
  // One direct guest owns the realm at a time: finish the first run before the restored one starts.
  const expected: number[] = [];
  for (let frame = 2; frame < 5; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = composedRun();
  second.guest.restore(saved);
  const actual: number[] = [];
  for (let frame = 2; frame < 5; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});
