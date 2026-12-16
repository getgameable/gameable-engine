import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import { DirectionalLight } from './DirectionalLight';
import { runScene } from './testSupport';

it('keeps a placeable transform, warns once per instance and creates no unsupported commands', () => {
  const run = runScene(
    {
      init(ctx) {
        spawnActor(ctx, DirectionalLight, { position: { x: 1, y: 2, z: 3 }, name: 'placed' });
      },
      systems: [
        (ctx) => {
          const actor = actors.named('placed');
          if (ctx.frame === 2 && actor) destroyActor(ctx, actor);
        },
      ],
    },
    4,
  );
  expect(run.host.warnings()).toHaveLength(1);
  expect(run.host.warnings()[0].msg).toContain('requires');
  expect(run.outputs[0].commands.map((c) => c.tag)).toEqual(['spawn']);
  expect(Array.from(run.outputs[0].transforms.slice(2, 5))).toEqual([1, 2, 3]);
  expect(run.outputs[1].commands).toEqual([]);
  expect(run.outputs[2].commands.map((c) => c.tag)).toEqual(['despawn']);
  expect(run.outputs[0].hud).toBeUndefined();
});

it('does not warn for a placeholder destroyed before beginPlay', () => {
  const run = runScene({
    init(ctx) {
      const actor = spawnActor(ctx, DirectionalLight, { position: { x: 0, y: 0, z: 0 } });
      destroyActor(ctx, actor);
    },
  });
  expect(run.host.warnings()).toEqual([]);
});
