import { expect, it } from 'vitest';
import { createInputState, press, simulate } from '@gameable/test-harness';
import { Lever, type LeverProps } from './Lever';
import { isSignalOn } from '../doors/signals';
import { boot, origin } from '../testUtils';
import { spawnActor } from '../../../spawn';
import { defineActor } from '../../../registry';
import type { ActorHandle } from '../../../types';
import { Transform as T, RigidBody } from '../../../../ecs';
import { createInventory } from '../../../../gameplay/inventory';

it('flips on E and Tap, changes handle pose, and reports the new signal and player', () => {
  let lever!: ActorHandle<LeverProps>;
  const changes: [boolean, number][] = [];
  const cls = defineActor('SwitchEventsTest', {
    ...Lever.spec,
    onSwitched(self, on, who) {
      expect(isSignalOn(self)).toBe(on);
      changes.push([on, who]);
    },
  });
  const env = boot(
    {
      init(ctx) {
        lever = spawnActor(ctx, cls, {
          position: { x: 0, y: 0, z: -1 },
          props: { seconds: 0, onPrompt: 'Pull', offPrompt: 'Reset', switchSound: 'click' },
        });
      },
    },
    { host: { assets: ['click'] } },
  );
  const initial = T.qx[lever.component('handle')];
  expect(RigidBody.handle[lever.component('handle')]).toBe(0);
  expect(RigidBody.handle[lever.component('base')]).toBe(0);
  expect(Lever.spec.interactPrompt!(lever, 0, env.ctx)).toBe('Pull');
  const result = simulate(env.guest, {
    frames: 3,
    script(frame, input) {
      if (frame === 0) press(input, 'E');
      if (frame === 2) press(input, 'Tap');
    },
    onOutput(frame) {
      expect(isSignalOn(lever)).toBe(frame < 2);
      if (frame === 0) {
        expect(T.qx[lever.component('handle')]).not.toBe(initial);
        expect(Lever.spec.interactPrompt!(lever, 0, env.ctx)).toBe('Reset');
      }
    },
  });
  expect(T.qx[lever.component('handle')]).toBeCloseTo(initial);
  expect(changes).toEqual([
    [true, env.ctx.player],
    [false, env.ctx.player],
  ]);
  expect(result.commandTags.flat()).toContain('play-sound');
});

it('accepts only one flip when two room players press in the same frame', () => {
  let lever!: ActorHandle<LeverProps>;
  const env = boot(
    {
      init(ctx) {
        lever = spawnActor(ctx, Lever, { position: { x: 0, y: 0, z: -1 } });
      },
    },
    { authority: true },
  );
  const one = createInputState(),
    two = createInputState();
  press(one, 'E');
  press(two, 'E');
  simulate(env.guest, {
    frames: 1,
    script() {
      return {
        players: [
          { player: 1, seq: 0, input: one },
          { player: 2, seq: 0, input: two },
        ],
        events: [
          { tag: 'player-joined', val: { player: 1, name: 'one' } },
          { tag: 'player-joined', val: { player: 2, name: 'two' } },
        ],
      };
    },
  });
  expect(isSignalOn(lever)).toBe(true);
});

it.each([false, true])('springs off after resetSeconds and respects once=%s', (once) => {
  let lever!: ActorHandle<LeverProps>;
  const env = boot({
    init(ctx) {
      lever = spawnActor(ctx, Lever, {
        position: { x: 0, y: 0, z: -1 },
        props: { once, resetSeconds: 3 / 60 },
      });
    },
  });
  simulate(env.guest, {
    frames: 5,
    script(frame, input) {
      if (frame === 0 || frame === 4) press(input, 'E');
    },
    onOutput(frame) {
      expect(isSignalOn(lever)).toBe(frame < 3 || (frame === 4 && !once));
      if (once && frame === 0) expect(Lever.spec.interactPrompt!(lever, 0, env.ctx)).toBeNull();
    },
  });
});

it('starts on at its pulled pose and consumes once before any interaction', () => {
  let lever!: ActorHandle<LeverProps>;
  const env = boot({
    init(ctx) {
      lever = spawnActor(ctx, Lever, { position: origin, props: { startOn: true, once: true } });
    },
  });
  expect(isSignalOn(lever)).toBe(true);
  expect(T.qx[lever.component('handle')]).toBeGreaterThan(0);
  expect(Lever.spec.interactPrompt!(lever, 0, env.ctx)).toBeNull();
  env.run(30);
  expect(isSignalOn(lever)).toBe(true);
});

it.each([false, true])('rejects a missing key, then unlocks; consumeKey=%s', (consumeKey) => {
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key', stack: 3 }] });
  let lever!: ActorHandle<LeverProps>;
  const env = boot(
    {
      init(ctx) {
        lever = spawnActor(ctx, Lever, {
          position: { x: 0, y: 0, z: -1 },
          props: { once: true, lockedBy: 'key', lockedMessage: 'Find key', consumeKey },
        });
      },
    },
    { inventory: bag },
  );
  const result = simulate(env.guest, {
    frames: 3,
    script(frame, input) {
      if (frame === 2) bag.add(0, 'key', 2);
      if (frame === 0 || frame === 2) press(input, 'E');
    },
    onOutput(frame) {
      expect(isSignalOn(lever)).toBe(frame === 2);
    },
  });
  expect(result.hud[0].json).toContain('Locked');
  expect(result.hud[0].json).toContain('Find key');
  expect(lever.props.lockedBy).toBe('');
  expect(bag.count(0, 'key')).toBe(consumeKey ? 1 : 2);
});
