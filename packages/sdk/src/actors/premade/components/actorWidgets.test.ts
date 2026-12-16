import { expect, it } from 'vitest';
import { createFrameInput } from '@gameable/test-harness';
import type { UiNode } from '../../../ui/model';
import { scene } from '../../components';
import { actors } from '../../query';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { runWorld } from '../world/testHelpers';
import { actorWidgets } from './actorWidgets';
import { worldText, setText } from './worldText';
import { worldWidget, setWidget, setWidgetVisible } from './worldWidget';

it('reuses its array and unchanged nodes across steps and batches edits', () => {
  const Label = defineActor('WidgetIdentityTest', {
    components: { root: worldText('A') },
  });
  let previous: readonly UiNode[] | undefined;
  let unchanged: UiNode | undefined;
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, Label, { position: { x: 0, y: 0, z: 0 } });
      spawnActor(ctx, Label, { position: { x: 1, y: 0, z: 0 } });
      previous = actorWidgets();
      unchanged = previous[1];
    },
    systems: [
      (ctx) => {
        const actor = actors.ofClass(Label)[0];
        if (ctx.frame === 1) {
          setText(actor, 'B');
          setText(actor, 'C');
        }
        const view = actorWidgets();
        expect(view).toBe(previous);
        expect(view[1]).toBe(unchanged);
        expect(actorWidgets()).toBe(view);
        expect(view[0]).toMatchObject({ text: ctx.frame === 0 ? 'A' : 'C' });
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('removes a widget destroyed during actor stepping before game UI composition', () => {
  const Label = defineActor('WidgetStepDestroyTest', {
    components: { root: worldText('Temporary') },
    tick(self, ctx) {
      destroyActor(ctx, self);
    },
  });
  const run = runWorld({
    init(ctx) {
      spawnActor(ctx, Label, { position: { x: 0, y: 0, z: 0 } });
      expect(actorWidgets()).toHaveLength(1);
    },
    systems: [
      () => {
        expect(actorWidgets()).toEqual([]);
      },
    ],
  });
  expect(run.host.log_).toEqual([]);
});

it('restores edited text, replaced nodes, visibility, anchors and ids from snapshots', () => {
  const Label = defineActor('WidgetSnapshotTest', {
    components: {
      root: scene(),
      text: worldText('Original'),
      bar: worldWidget({ type: 'bar', value: 1, max: 10 }),
      hidden: worldText('Hidden'),
    },
  });
  const run = runWorld(
    {
      init(ctx) {
        const actor = spawnActor(ctx, Label, { position: { x: 0, y: 0, z: 0 } });
        setText(actor, 'Saved', 'text');
        setWidget(actor, { type: 'bar', value: 7, max: 10 }, 'bar');
        setWidgetVisible(actor, false, 'hidden');
      },
      systems: [
        (ctx) => {
          const actor = actors.ofClass(Label)[0];
          if (ctx.frame === 1) {
            setText(actor, 'Later', 'text');
            setWidgetVisible(actor, true, 'hidden');
          }
          if (ctx.frame === 2) destroyActor(ctx, actor);
          ctx.ui.set(actorWidgets());
        },
      ],
    },
    1,
  );
  const saved = run.guest.snapshot();
  const outputs = [1, 2].map((frame) =>
    JSON.stringify(run.guest.tick(createFrameInput({ frame }))),
  );
  run.guest.restore(saved);
  const replay = [1, 2].map((frame) => JSON.stringify(run.guest.tick(createFrameInput({ frame }))));
  expect(replay).toEqual(outputs);
  expect(run.host.log_).toEqual([]);
});
