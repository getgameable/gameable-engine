import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { scene } from '../actors/components';
import { defineActor } from '../actors/registry';
import { spawnActor } from '../actors/spawn';
import { setSeat } from '../actors/framework/possession';
import { CameraActor } from '../actors/premade/scene/CameraActor';
import { runWorld } from '../actors/premade/world/testHelpers';
import { cameraManager } from './index';
import type { CameraColorSettings } from './postProcess';

const Controller = defineActor('ManagerSettingsController', { components: { root: scene() } });
const origin = { x: 0, y: 0, z: 0 };

it('applies saved projection defaults, orthographic locking and explicit perspective reset', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const m = cameraManager.forSeat(0)!;
        m.setViewTarget(ctx, spawnActor(ctx, CameraActor, { position: origin }));
        m.defaultOrthoWidth = 30;
        m.isOrthographic = true;
        m.setOrthoWidth(12);
        m.defaultAspectRatio = 2;
        m.defaultConstrainAspectRatio = true;
        m.autoCalculateOrthoPlanes = true;
        m.autoPlaneShift = 2;
        m.updateOrthoPlanes = true;
        m.useCameraHeightAsViewTarget = true;
      },
      systems: [
        (ctx) => {
          const m = cameraManager.forSeat(0)!;
          if (ctx.frame === 1) {
            const view = ctx.camera.state;
            expect(view.projection).toBe('orthographic');
            expect(Reflect.get(view, 'orthoWidth')).toBe(12);
            expect(Reflect.get(view, 'aspectRatio')).toBe(2);
            expect(Reflect.get(view, 'constrainAspectRatio')).toBe(true);
            expect(Reflect.get(view, 'autoCalculateOrthoPlanes')).toBe(true);
            expect(Reflect.get(view, 'autoPlaneShift')).toBe(2);
            expect(Reflect.get(view, 'updateOrthoPlanes')).toBe(true);
            expect(Reflect.get(view, 'useCameraHeightAsViewTarget')).toBe(true);
            m.unlockOrthoWidth();
            expect(m.getOrthoWidth()).toBe(30);
            m.isOrthographic = false;
          }
          if (ctx.frame === 2) expect(ctx.camera.state.projection).toBe('perspective');
        },
      ],
    },
    3,
  );
  expect(run.host.log_).toEqual([]);
});

function gradingRun() {
  return runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        const m = cameraManager.forSeat(0)!;
        m.setViewTarget(ctx, spawnActor(ctx, CameraActor, { position: origin }));
        m.addCachedPPBlend({ exposure: 2 }, 0.5, 'base');
        m.addCachedPPBlend({ exposure: 3 }, 0.5, 'override');
        m.setDesiredColorScale({ x: 0.5, y: 1, z: 1 }, ctx.dt * 2);
        m.addNewCameraModifier({
          id: 'grade',
          modify() {},
          modifyPostProcess(settings) {
            settings.exposure = (settings.exposure ?? 1) + 0.25;
          },
        });
        expect(m.getCachedPostProcessBlends().count).toBe(2);
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) return;
          const settings = Reflect.get(
            ctx.camera.state,
            'postProcessSettings',
          ) as CameraColorSettings;
          expect(settings.exposure).toBe(2.5);
          expect(settings.tint?.x).toBe(ctx.frame === 1 ? 0.75 : 0.5);
        },
      ],
    },
    3,
  );
}

it('orders cached grading, color scale and modifier hooks without compounding across frames', () => {
  const run = gradingRun();
  expect(run.host.log_).toEqual([]);
});

it('restores cached grading and color interpolation without carrying stale host overrides', () => {
  const first = gradingRun(),
    saved = first.guest.snapshot();
  const expected = [];
  for (let frame = 3; frame < 7; frame++)
    expected.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = gradingRun();
  second.guest.restore(saved);
  const actual = [];
  for (let frame = 3; frame < 7; frame++)
    actual.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(actual).toEqual(expected);
  expect(first.host.log_).toEqual([]);
  expect(second.host.log_).toEqual([]);
});

it('projects and queries from the manager eye with a controller projection-adjustment hook', () => {
  const run = runWorld(
    {
      init(ctx) {
        const controller = spawnActor(ctx, Controller, { position: origin });
        setSeat(controller, 0);
        cameraManager
          .forSeat(0)!
          .setViewTarget(ctx, spawnActor(ctx, CameraActor, { position: origin }));
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) return;
          const m = cameraManager.forSeat(0)!;
          const out = { x: 0, y: 0, depth: 0, visible: false };
          expect(m.worldToScreen(ctx, { x: 0, y: 0, z: -10 }, out)).toBe(true);
          const center = out.x;
          m.onProjectWorldToScreen = (point) => {
            point.x += 2;
          };
          expect(m.worldToScreen(ctx, { x: 0, y: 0, z: -10 }, out)).toBe(true);
          expect(out.x).toBe(center + 2);
          expect(out.depth).toBe(10);
          m.onProjectWorldToScreen = () => false;
          expect(m.worldToScreen(ctx, { x: 0, y: 0, z: -10 }, out)).toBe(false);
          const ray = { origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: 0 } };
          expect(m.screenRay(ctx, center, out.y, ray)).toBe(true);
          expect(ray.direction.z).toBeCloseTo(-1);
          const hit = {
            point: { x: 1, y: 2, z: 3 },
            normal: { x: 0, y: 1, z: 0 },
            entity: 123,
            distance: 5,
          };
          expect(m.getHitResultAtScreenPosition(ctx, center, out.y, hit, { maxDistance: 0 })).toBe(
            false,
          );
          expect(hit.entity).toBe(123);
        },
      ],
    },
    2,
  );
  expect(run.host.log_).toEqual([]);
});
