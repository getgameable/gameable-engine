import { expect, it } from 'vitest';
import { sceneCapture } from '../../../sceneCapture';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { SceneCaptureCubeActor } from './SceneCaptureCubeActor';
import { runScene } from './testSupport';

it('places an independent cube capture actor, exposes its pose/handle and toggles rendering from props', () => {
  let actor!: ActorHandle<{ enabled: boolean }>;
  const pose = { position: { x: 0, y: 0, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };
  const run = runScene(
    {
      init(ctx) {
        actor = spawnActor(ctx, SceneCaptureCubeActor, {
          position: { x: 2, y: 4, z: 6 },
          props: { enabled: false },
        });
      },
      systems: [
        (ctx) => {
          expect(sceneCapture.kind(actor.entity)).toBe('cube');
          expect(sceneCapture.captureOf(actor)).toBe(actor.entity);
          expect(sceneCapture.camera(actor.entity, pose)).toBe(pose);
          expect(pose.position).toEqual({ x: 2, y: 4, z: 6 });
          if (ctx.frame === 0) actor.props.enabled = true;
        },
      ],
    },
    2,
  );
  const enabled = run.outputs.map((out) =>
    out.commands
      .filter(
        (command) =>
          command.tag === 'set-material-param' &&
          command.val.entity === actor.entity &&
          command.val.name === 'sceneCapture.enabled',
      )
      .at(-1),
  );
  expect(enabled[0]).toMatchObject({ val: { value: { tag: 'boolean', val: false } } });
  expect(enabled[1]).toMatchObject({ val: { value: { tag: 'boolean', val: true } } });
  expect(run.host.warnings()).toEqual([]);
});
