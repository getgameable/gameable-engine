import { expect, it } from 'vitest';
import { createFrameInput, hashFrameOutput } from '@gameable/test-harness';
import { CameraActor, activateCamera, deactivateCamera } from '../scene/CameraActor';
import { runScene } from '../scene/testSupport';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { topDownCamera } from './topDownCamera';
import { componentDescription } from '../../componentCatalog';
import type { TopDownCameraState } from '../../../view/topDown';

const MapCamera = defineActor('TopDownTestCamera', {
  ...CameraActor.spec,
  components: { ...CameraActor.spec.components, view: topDownCamera({ distance: 10 }) },
});

function makeRun(focusX = 12) {
  return runScene(
    {
      init(ctx) {
        spawnActor(ctx, MapCamera, {
          position: { x: 2, y: 0, z: 3 },
          props: { activateOnStart: true },
        });
        spawnActor(ctx, MapCamera, { position: { x: -4, y: 1, z: 5 } });
      },
      systems: [
        (ctx) => {
          if (ctx.frame !== 0) return;
          const actor = actors.ofClass(MapCamera)[0];
          const pose = (actor.state['camera:top-down'] as Record<string, TopDownCameraState>).view;
          pose.focus.x = focusX;
          pose.yaw = 0.6;
          pose.distance = 18;
        },
      ],
    },
    1,
  );
}

it('writes only for the active camera, overrides the base tick, and deactivates derived actors', () => {
  const run = runScene(
    {
      init(ctx) {
        spawnActor(ctx, MapCamera, {
          position: { x: 2, y: 0, z: 3 },
          props: { activateOnStart: true },
        });
        spawnActor(ctx, MapCamera, {
          position: { x: -4, y: 1, z: 5 },
          props: { activateOnStart: true },
        });
      },
      systems: [
        (ctx) => {
          if (ctx.frame === 1) activateCamera(ctx, actors.ofClass(MapCamera)[0]);
          if (ctx.frame === 3) deactivateCamera(ctx);
        },
      ],
    },
    5,
  );
  expect(run.outputs[0].camera.target).toEqual({ x: -4, y: 1, z: 5 });
  expect(run.outputs[2].camera.target).toEqual({ x: 2, y: 0, z: 3 });
  expect(run.outputs[2].camera.position.y).toBeCloseTo(10 * Math.sin((55 * Math.PI) / 180));
  const list = run.guest.snapshot();
  expect(list).toBeDefined();
  expect(run.outputs[4].camera).toEqual(run.outputs[3].camera);
  expect(run.host.warnings()).toEqual([]);
});

it('keeps separate actor poses and restores the active pose into a fresh guest', () => {
  const first = makeRun();
  const saved = first.guest.snapshot();
  const hashes: number[] = [];
  for (let frame = 1; frame < 4; frame++)
    hashes.push(hashFrameOutput(first.guest.tick(createFrameInput({ frame }))));
  const second = makeRun(-20);
  second.guest.restore(saved);
  const replay: number[] = [];
  for (let frame = 1; frame < 4; frame++)
    replay.push(hashFrameOutput(second.guest.tick(createFrameInput({ frame }))));
  expect(replay).toEqual(hashes);
  expect(second.host.warnings()).toEqual([]);
});

it('registers all rig options for the planner', () => {
  const entry = componentDescription('topDownCamera');
  expect(entry?.options).toHaveProperty('bounds');
  expect(entry?.options).toHaveProperty('keys');
  expect(entry?.options).toHaveProperty('edgePan');
});
