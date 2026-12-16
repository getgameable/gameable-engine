import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { prefab } from '../../../prefab';
import type { ActorHandle } from '../../types';
import { CameraActor, activateCamera, deactivateCamera } from './CameraActor';
import { runScene } from './testSupport';

it('switches targets, follows actor transforms each step and releases to the player rig', () => {
  let a!: ActorHandle<{ fov: number; activateOnStart: boolean }>;
  let b!: typeof a;
  const run = runScene(
    {
      player: { prefab: prefab({}), camera: 'firstPerson' },
      init(ctx) {
        a = spawnActor(ctx, CameraActor, {
          position: { x: 1, y: 2, z: 3 },
          props: { fov: 50, activateOnStart: true },
        });
        b = spawnActor(ctx, CameraActor, { position: { x: 4, y: 5, z: 6 }, props: { fov: 80 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 0) a.setPosition(ctx, { x: 2, y: 3, z: 4 });
          if (ctx.frame === 2) activateCamera(ctx, b);
          if (ctx.frame === 3) deactivateCamera(ctx);
        },
      ],
    },
    5,
  );
  expect(run.outputs[0].camera.position).toEqual({ x: 1, y: 2, z: 3 });
  expect(run.outputs[1].camera.position).toEqual({ x: 2, y: 3, z: 4 });
  expect(run.outputs[1].camera.fovYDeg).toBe(50);
  expect(run.outputs[2].camera.position).toEqual({ x: 4, y: 5, z: 6 });
  expect(run.outputs[2].camera.fovYDeg).toBe(80);
  expect(run.outputs[4].camera.mode).toBe('first-person');
  expect(run.host.warnings()).toEqual([]);
});

it('ignores dead targets and lets later systems override the active camera', () => {
  const run = runScene({
    init(ctx) {
      const actor = spawnActor(ctx, CameraActor, {
        position: { x: 10, y: 0, z: 0 },
        props: { activateOnStart: true },
      });
      destroyActor(ctx, actor);
      activateCamera(ctx, actor);
    },
    systems: [
      (ctx) => {
        ctx.camera.set({ x: 9, y: 8, z: 7 }, { x: 0, y: 0, z: 0, w: 1 });
      },
    ],
  });
  expect(run.outputs.every((out) => out.camera.position.x === 9)).toBe(true);
});
