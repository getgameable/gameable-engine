import { expect, it, vi } from 'vitest';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { runWorld } from '../world/testHelpers';
import { actorWidgets } from './actorWidgets';
import { worldWidget, setWidget, setWidgetVisible } from './worldWidget';

it('anchors widgets to component entities and retains ids when replaced', () => {
  const Label = defineActor('WidgetAnchorTest', {
    components: {
      root: scene(),
      label: worldWidget({ type: 'bar', value: 5, max: 10 }, { offset: [0, 2, 0] }),
      prompt: worldWidget({ type: 'button', id: 'interact', text: 'Use' }),
    },
  });
  const run = runWorld({
    init(ctx) {
      const actor = spawnActor(ctx, Label, { position: { x: 1, y: 0, z: 0 } });
      const nodes = actorWidgets();
      expect(nodes).toHaveLength(2);
      expect(nodes[0]).toMatchObject({
        id: `actor-${String(actor.entity)}-label`,
        anchor: { entity: actor.component('label'), offset: [0, 2, 0] },
      });
      expect(actor.component('label')).not.toBe(actor.entity);
      expect(nodes[1].id).toBe('interact');
      setWidget(actor, { type: 'text', text: 'Ready', anchor: 'top' });
      expect(actorWidgets()[0]).toMatchObject({
        text: 'Ready',
        id: `actor-${String(actor.entity)}-label`,
        anchor: { entity: actor.component('label'), offset: [0, 2, 0] },
      });
      setWidgetVisible(actor, false);
      expect(actorWidgets().map((node) => node.id)).toEqual(['interact']);
      setWidgetVisible(actor, true);
      expect(actorWidgets()).toHaveLength(2);
      destroyActor(ctx, actor);
      destroyActor(ctx, actor);
      expect(actorWidgets()).toEqual([]);
    },
  });
  expect(run.host.log_).toEqual([]);
});

it('omits initially invisible and hidden nodes and never publishes a UI model', () => {
  const Label = defineActor('WidgetHiddenTest', {
    components: {
      root: worldWidget({ type: 'text', text: 'Hidden' }, { visible: false }),
      hidden: worldWidget({ type: 'text', text: 'Also hidden', hidden: true }),
    },
  });
  let publish: { mockRestore(): void } | undefined;
  const run = runWorld({
    init(ctx) {
      publish = vi.spyOn(ctx.ui, 'set');
      const actor = spawnActor(ctx, Label, { position: { x: 0, y: 0, z: 0 } });
      expect(actorWidgets()).toEqual([]);
      setWidgetVisible(actor, true);
      expect(actorWidgets()).toHaveLength(1);
      setWidget(actor, { type: 'text', text: 'Shown' }, 'hidden');
      expect(actorWidgets()).toHaveLength(2);
    },
  });
  expect(publish).not.toHaveBeenCalled();
  publish?.mockRestore();
  expect(run.host.log_).toEqual([]);
});
