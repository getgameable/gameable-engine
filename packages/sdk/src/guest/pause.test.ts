import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig, createMockHost } from '@gameable/test-harness';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';

it('guest pause requests carry named owners and reconcile after a host resume', () => {
  let lastReasons = '';
  const guest = createGuest(
    createMockHost(),
    defineGame({
      update(ctx) {
        if (ctx.frame === 0) {
          ctx.pause.push('menu');
          ctx.pause.push('cutscene');
          ctx.pause.pop('menu');
          expect(ctx.pause.reasons()).toEqual(['cutscene']);
        }
        lastReasons = ctx.pause.reasons().join(',');
      },
    }),
  );
  guest.init(createGameConfig());
  expect(guest.tick(createFrameInput()).commands).toEqual([
    { tag: 'pause-push', val: 'menu' },
    { tag: 'pause-push', val: 'cutscene' },
    { tag: 'pause-pop', val: 'menu' },
  ]);
  expect(lastReasons).toBe('cutscene');
  guest.tick(createFrameInput({ frame: 1, events: [{ tag: 'pause-reasons', val: [] }] }));
  expect(lastReasons).toBe('');
});
