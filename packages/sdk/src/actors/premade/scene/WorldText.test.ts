import { expect, it } from 'vitest';
import { spawnActor } from '../../spawn';
import { actors } from '../../query';
import { destroyActor } from '../../lifecycle';
import { WorldText } from './WorldText';
import { runScene } from './testSupport';
import { actorWidgets } from '../components/actorWidgets';

it('keeps a placeable transform and exposes world text without publishing a UI model', () => {
  const run = runScene(
    {
      init(ctx) {
        spawnActor(ctx, WorldText, { position: { x: 1, y: 2, z: 3 }, name: 'placed' });
        expect(actorWidgets()).toMatchObject([{ text: '', size: 'lg', tone: 'default' }]);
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
  expect(run.host.warnings()).toEqual([]);
  expect(run.outputs[0].commands.map((c) => c.tag)).toEqual(['spawn']);
  expect(Array.from(run.outputs[0].transforms.slice(2, 5))).toEqual([1, 2, 3]);
  expect(run.outputs[1].commands).toEqual([]);
  expect(run.outputs[2].commands.map((c) => c.tag)).toEqual(['despawn']);
  expect(run.outputs[0].hud).toBeUndefined();
});

it('removes text destroyed before beginPlay', () => {
  const run = runScene({
    init(ctx) {
      const actor = spawnActor(ctx, WorldText, { position: { x: 0, y: 0, z: 0 } });
      destroyActor(ctx, actor);
      expect(actorWidgets()).toEqual([]);
    },
  });
  expect(run.host.warnings()).toEqual([]);
});

it('shows text and style authored in a level file', () => {
  const run = runScene({
    level: {
      format: 1,
      actors: [
        {
          class: 'WorldText',
          name: 'sign',
          position: [2, 3, 4],
          props: { text: 'Welcome', size: 'xl', tone: 'accent' },
        },
      ],
    },
    systems: [
      () => {
        const actor = actors.named('sign')!;
        expect(actorWidgets()).toMatchObject([
          {
            type: 'text',
            text: 'Welcome',
            size: 'xl',
            tone: 'accent',
            id: `actor-${String(actor.entity)}-root`,
            anchor: { entity: actor.entity, offset: [0, 0, 0] },
          },
        ]);
      },
    ],
  });
  expect(run.host.warnings()).toEqual([]);
});
