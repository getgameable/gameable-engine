import { expect, it } from 'vitest';
import { createInputState, press, simulate } from '@gameable/test-harness';
import { HingedDoor } from './HingedDoor';
import { SlidingDoor } from './SlidingDoor';
import {
  openDoor,
  closeDoor,
  lockDoor,
  unlockDoor,
  isDoorOpen,
  isDoor,
  doorState,
} from './doorApi';
import { setSignal, isSignalOn } from './signals';
import { Door } from '../door';
import { PickupActor } from '../pickup';
import { boot, origin } from '../testUtils';
import { spawnActor } from '../../../spawn';
import { defineActor } from '../../../registry';
import { scene } from '../../../components';
import { createInventory } from '../../../../gameplay/inventory';
import { Transform as T } from '../../../../ecs';
import type { DoorCoreProps } from './doorState';
import type { ActorClass, ActorHandle } from '../../../types';
import type { HingedDoorProps } from './HingedDoor';
import type { SlidingDoorProps } from './SlidingDoor';

it('identifies the whole family and inherited specs by marker, excluding pickups', () => {
  const derived = defineActor('KitDerivedMarker', { ...HingedDoor.spec });
  boot({
    init(ctx) {
      for (const cls of [HingedDoor, SlidingDoor, derived] as ActorClass<DoorCoreProps>[])
        expect(isDoor(spawnActor(ctx, cls, { position: origin }))).toBe(true);
      expect(isDoor(spawnActor(ctx, Door, { position: origin }))).toBe(true);
      expect(isDoor(spawnActor(ctx, PickupActor, { position: origin }))).toBe(false);
      expect(isDoor(null)).toBe(false);
    },
  });
});

it('shows locked prompts and notices, fires onLocked, then unlocks before opening and consumes one key', () => {
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key', stack: 3 }] });
  const events: string[] = [];
  let door!: ActorHandle<HingedDoorProps>;
  const cls = defineActor('KitLockedTest', {
    ...HingedDoor.spec,
    onLocked() {
      events.push('locked');
    },
    onUnlocked() {
      events.push('unlocked');
    },
    onOpened() {
      events.push('opened');
    },
  });
  const env = boot(
    {
      init(ctx) {
        door = spawnActor(ctx, cls, {
          position: { x: 0, y: 0, z: -1 },
          props: {
            lockedBy: 'key',
            consumeKey: true,
            lockedPrompt: 'Need key',
            lockedMessage: 'Find a key!',
            seconds: 0,
          },
        });
      },
    },
    { inventory: bag },
  );
  const failed = simulate(env.guest, {
    frames: 1,
    script(_frame, input) {
      press(input, 'E');
    },
  });
  expect(failed.hud[0].json).toContain('Need key');
  expect(failed.hud[0].json).toContain('Find a key!');
  expect(doorState(door)).toMatchObject({ phase: 'closed', fraction: 0, locked: true });
  expect(events).toEqual(['locked']);
  bag.add(0, 'key', 2);
  simulate(env.guest, {
    frames: 2,
    script(frame, input) {
      if (frame === 1) press(input, 'E');
    },
  });
  expect(events).toEqual(['locked', 'unlocked', 'opened']);
  expect(bag.count(0, 'key')).toBe(1);
  expect(door.props.lockedBy).toBe('');
  expect(isDoorOpen(door)).toBe(true);
});

it('retains reusable keys, and supports explicit lock/unlock requests', () => {
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key' }] });
  let door!: ActorHandle<HingedDoorProps>;
  const env = boot(
    {
      init(ctx) {
        door = spawnActor(ctx, HingedDoor, {
          position: origin,
          props: { seconds: 0, lockedBy: 'key' },
        });
        bag.add(0, 'key');
        HingedDoor.spec.onInteract!(door, ctx.player, ctx);
      },
    },
    { inventory: bag },
  );
  env.run();
  expect(bag.count(0, 'key')).toBe(1);
  closeDoor(env.ctx, door);
  env.run();
  lockDoor(door, 'other');
  openDoor(env.ctx, door);
  env.run();
  expect(doorState(door).phase).toBe('closed');
  unlockDoor(door);
  openDoor(env.ctx, door);
  env.run();
  expect(doorState(door).locked).toBe(false);
  expect(isDoorOpen(door)).toBe(true);
});

it('accepts only one toggle when two room players press in the same frame', () => {
  let door!: ActorHandle<HingedDoorProps>;
  const env = boot(
    {
      init(ctx) {
        door = spawnActor(ctx, HingedDoor, {
          position: { x: 0, y: 0, z: -1 },
          props: { seconds: 0 },
        });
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
  expect(isDoorOpen(door)).toBe(true);
});

it('stayOpen latches immediately, ignores close and auto-close, and removes the prompt', () => {
  let door!: ActorHandle<HingedDoorProps>;
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, HingedDoor, {
        position: { x: 0, y: 0, z: -1 },
        props: { stayOpen: true, seconds: 0, autoCloseSeconds: 1 / 60 },
      });
    },
  });
  const opened = simulate(env.guest, {
    frames: 1,
    script(_f, input) {
      press(input, 'E');
    },
  });
  closeDoor(env.ctx, door);
  env.run(5);
  expect(isDoorOpen(door)).toBe(true);
  expect(opened.hud.at(-1)?.json).toContain('"prompt":""');
});

it('startOpen applies its pose immediately and autoClose fires each endpoint once', () => {
  let door!: ActorHandle<SlidingDoorProps>;
  const events: string[] = [];
  const cls = defineActor('KitEndpoints', {
    ...SlidingDoor.spec,
    onOpened() {
      events.push('open');
    },
    onClosed() {
      events.push('closed');
    },
  });
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, cls, {
        position: origin,
        props: { startOpen: true, seconds: 0, autoCloseSeconds: 2 / 60 },
      });
    },
  });
  expect(isDoorOpen(door)).toBe(true);
  expect(T.x[door.component('leaf')]).toBeCloseTo(1);
  env.run(4);
  expect(events).toEqual(['closed']);
  openDoor(env.ctx, door);
  env.run(6);
  expect(events).toEqual(['closed', 'open', 'closed']);
});

it('reads every required signal, closes when one turns off, and ignores interaction in signal mode', () => {
  const signal = defineActor('KitSignal', {
    components: { root: scene() },
    construct(self) {
      setSignal(self, false);
    },
  });
  let door!: ActorHandle<HingedDoorProps>, one!: ActorHandle, two!: ActorHandle;
  const env = boot({
    init(ctx) {
      one = spawnActor(ctx, signal, { position: origin, name: 'one' });
      two = spawnActor(ctx, signal, { position: origin, name: 'two' });
      door = spawnActor(ctx, HingedDoor, {
        position: origin,
        props: { toggledBy: 'signal', opensWhen: ['one', 'two'], seconds: 0 },
      });
      HingedDoor.spec.onInteract!(door, ctx.player, ctx);
    },
  });
  setSignal(one, true);
  env.run();
  expect(isSignalOn(one)).toBe(true);
  expect(isDoorOpen(door)).toBe(false);
  setSignal(two, true);
  env.run();
  expect(isDoorOpen(door)).toBe(true);
  setSignal(one, false);
  env.run();
  expect(doorState(door).phase).toBe('closed');
});

it('fires onPassed once per crossing of the closed plane after the panel slides away', () => {
  const passed: number[] = [];
  let door!: ActorHandle<SlidingDoorProps>;
  const cls = defineActor('KitCrossing', {
    ...SlidingDoor.spec,
    onPassed(_self, who) {
      passed.push(who);
    },
  });
  const env = boot({
    init(ctx) {
      T.z[ctx.player] = 0.2;
      door = spawnActor(ctx, cls, { position: origin, props: { startOpen: true, travel: 4 } });
    },
  });
  env.run();
  T.z[env.ctx.player] = 0;
  env.run();
  T.z[env.ctx.player] = -0.2;
  env.run(3);
  expect(passed).toEqual([env.ctx.player]);
  T.z[env.ctx.player] = 0.2;
  env.run();
  expect(passed).toHaveLength(2);
  T.x[env.ctx.player] = 2;
  T.z[env.ctx.player] = -0.2;
  env.run();
  expect(passed).toHaveLength(2);
  closeDoor(env.ctx, door);
  env.run(40);
  T.x[env.ctx.player] = 0;
  T.z[env.ctx.player] = 0.2;
  env.run();
  expect(passed).toHaveLength(2);
});

it('opens within proximity range, closes after leaving, and never offers an interaction prompt', () => {
  let door!: ActorHandle<HingedDoorProps>;
  const env = boot({
    init(ctx) {
      T.z[ctx.player] = 2;
      door = spawnActor(ctx, HingedDoor, {
        position: { x: 0, y: 0, z: -1 },
        props: { toggledBy: 'proximity', range: 2, seconds: 0 },
      });
    },
  });
  const result = simulate(env.guest, {
    frames: 3,
    script(frame, input) {
      T.z[env.ctx.player] = frame === 1 ? 0 : 2;
      if (frame === 1) press(input, 'E');
    },
    onOutput(frame) {
      expect(doorState(door).phase).toBe(frame === 1 ? 'open' : 'closed');
    },
  });
  expect(result.hud.length).toBeGreaterThan(0);
  for (const hud of result.hud) {
    expect(JSON.parse(hud.json)).toMatchObject({ text: { prompt: '' }, target: 0 });
  }
});
