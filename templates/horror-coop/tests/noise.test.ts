/** Input stimuli and pickup ownership regressions, through the real guest loop. */
import { expect, it } from 'vitest';
import { press } from 'gameable/test';
import { actors, addItem, countItem } from 'gameable';
import { run } from '../src/state';
import { boot } from './harness';

it('sprinting while moving emits an audible noise', () => {
  const h = boot();
  h.key('Enter');
  h.player(8, -17);
  press(h.input, 'ShiftLeft');
  press(h.input, 'W');
  h.step(3);
  expect(run.heard).toBeGreaterThan(0);
});
it('dropping loot removes it from cargo and creates a recoverable Pickup', () => {
  const h = boot();
  h.key('Enter');
  h.parkMonster();
  h.act(() => addItem(actors.named('cargo')!, 'core'));
  h.key('G');
  h.check(() => {
    expect(countItem(actors.named('cargo')!, 'core')).toBe(0);
    expect(actors.all().some((a) => a.class.name === 'Salvage' && !a.name)).toBe(true);
  });
});
it('a companion cannot collect a Pickup already consumed by the player', () => {
  const h = boot();
  h.key('Enter');
  h.parkMonster();
  h.player(-2, 1);
  h.step(2);
  h.act((ctx) => actors.named('mate1')!.setPosition(ctx, { x: -2, y: 1.15, z: 1 }));
  h.check(() => expect(countItem(actors.named('mate1')!, 'relay')).toBe(0));
});
it('briefing does not drain the flashlight or consume salvage', () => {
  const h = boot();
  h.player(-2, 1);
  h.step(60);
  h.check(() => expect(countItem(actors.named('cargo')!, 'relay')).toBe(0));
  expect(run.value).toBe(0);
  expect(run.light).toBe(true);
});

it('keeps quota and flashlight HUD data when a nearby Interactable publishes its prompt', () => {
  const h = boot();
  h.key('Enter');
  h.parkMonster();
  h.player(-5, 1);
  h.step(20);
  expect(h.hud().battery).toBeTypeOf('number');
  expect((h.hud().text as { quota: string }).quota).toContain('Day 1/3');
});
