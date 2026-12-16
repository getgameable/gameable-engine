import { expect, it } from 'vitest';
import { createGameConfig, createMockHost, simulate } from '@gameable/test-harness';
import { defineGame } from '../../../defineGame';
import { createGuest } from '../../../runtime';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import { runWorld } from '../world/testHelpers';
import { WorldText } from '../scene/WorldText';
import { actorWidgets } from './actorWidgets';
import { worldWidget } from './worldWidget';
import { worldText, setText } from './worldText';

it('updates text and numeric values while preserving style and anchor', () => {
  const Label = defineActor('WorldTextUpdateTest', {
    components: {
      root: scene(),
      bar: worldWidget({ type: 'bar', value: 1, max: 2 }),
      label: worldText('Hello', { size: 'xl', tone: 'accent', offset: [1, 2, 3] }),
    },
  });
  const run = runWorld({
    init(ctx) {
      const actor = spawnActor(ctx, Label, { position: { x: 0, y: 0, z: 0 } });
      setText(actor, 'World');
      setText(actor, 42, 'label');
      expect(actorWidgets()[1]).toMatchObject({
        type: 'text',
        text: 42,
        size: 'xl',
        tone: 'accent',
        anchor: { entity: actor.component('label'), offset: [1, 2, 3] },
      });
      expect(() => {
        setText(actor, 'No', 'bar');
      }).toThrow('Not a text component');
      expect(() => {
        setText(actor, 'No', 'missing');
      }).toThrow();
    },
  });
  expect(run.host.log_).toEqual([]);
});

it('initializes guest display data on clients without invoking actor authority hooks', () => {
  const Label = defineActor('WorldTextClientTest', {
    components: { root: worldText('Client label') },
    construct() {
      throw new Error('authority only');
    },
  });
  const host = createMockHost();
  const guest = createGuest(
    host,
    defineGame({
      world: { maxEntities: 64 },
      init(ctx) {
        const actor = spawnActor(ctx, Label, { position: { x: 0, y: 0, z: 0 } });
        setText(actor, 'Local');
        spawnActor(ctx, WorldText, {
          position: { x: 0, y: 0, z: 0 },
          props: { text: 'Placed client text' },
        });
        expect(actorWidgets()).toMatchObject([{ text: 'Local' }, { text: 'Placed client text' }]);
      },
      systems: [
        {
          on: 'client',
          run() {
            expect(actorWidgets()).toHaveLength(2);
          },
        },
      ],
    }),
  );
  guest.init(createGameConfig({ options: JSON.stringify({ net: { role: 'client' } }) }));
  simulate(guest, { frames: 2 });
  expect(host.log_).toEqual([]);
});
