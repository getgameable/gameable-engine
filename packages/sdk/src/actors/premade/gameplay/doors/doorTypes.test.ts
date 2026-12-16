import { expect, it } from 'vitest';
import { simulate, press } from '@gameable/test-harness';
import { DoubleDoor } from './DoubleDoor';
import { AutomaticDoor } from './AutomaticDoor';
import { Gate } from './Gate';
import { TrapDoor } from './TrapDoor';
import { openDoor, doorState, isDoorOpen } from './doorApi';
import { setSignal } from './signals';
import { boot, origin } from '../testUtils';
import { spawnActor } from '../../../spawn';
import { defineActor } from '../../../registry';
import { scene } from '../../../components';
import { Transform as T, RigidBody } from '../../../../ecs';
import { createInventory } from '../../../../gameplay/inventory';
import type { ActorClass, ActorHandle } from '../../../types';
import type { DoorCoreProps } from './doorState';
import type { DoubleDoorProps } from './DoubleDoor';
import type { AutomaticDoorProps } from './AutomaticDoor';
import type { GateProps } from './Gate';
import type { TrapDoorProps } from './TrapDoor';

it.each([DoubleDoor, AutomaticDoor, Gate, TrapDoor])('spawns $name with zero props', (cls) => {
  let door!: ActorHandle<DoorCoreProps>;
  const env = boot({
    init(ctx) {
      door = spawnActor(ctx, cls as ActorClass<DoorCoreProps>, { position: origin });
    },
  });
  expect(door.hasTag('gameable:door')).toBe(true);
  expect(RigidBody.handle[door.component('leaf')]).toBeGreaterThan(0);
  expect(doorState(door).fraction).toBe(0);
  expect(door.props.look).toBe(cls === DoubleDoor || cls === TrapDoor ? 'wood' : 'metal');
  expect(env.run().commandTags.flat()).toContain('set-material-param');
});

it.each([-1, 1])(
  'swings both double leaves away from player side %i around outer edges',
  (side) => {
    let door!: ActorHandle<DoubleDoorProps>;
    const env = boot({
      init(ctx) {
        T.z[ctx.player] = side;
        door = spawnActor(ctx, DoubleDoor, { position: origin, props: { seconds: 0 } });
        DoubleDoor.spec.onInteract!(door, ctx.player, ctx);
      },
    });
    expect(T.x[door.component('leaf')]).toBeCloseTo(-0.5);
    expect(T.x[door.component('second')]).toBeCloseTo(0.5);
    const out = env.run();
    for (const [name, edge] of [
      ['leaf', -0.5],
      ['second', 0.5],
    ] as const) {
      const e = door.component(name);
      expect(T.x[e] + edge * (1 - 2 * T.qy[e] ** 2)).toBeCloseTo(edge * 2);
      expect(T.z[e] - edge * 2 * T.qw[e] * T.qy[e]).toBeCloseTo(0);
      expect(T.z[e] * side).toBeLessThan(0);
      expect(Math.abs(T.x[e])).toBeCloseTo(1); // Each leaf clears its half of the doorway.
    }
    expect(T.qy[door.component('leaf')]).toBeCloseTo(-T.qy[door.component('second')]);
    expect(out.commandTags.flat()).toContain('set-body-transform');
  },
);

it('automatically splits panels, never selects an E prompt, and holds after departure', () => {
  let door!: ActorHandle<AutomaticDoorProps>;
  const env = boot({
    init(ctx) {
      T.z[ctx.player] = 4;
      door = spawnActor(ctx, AutomaticDoor, {
        position: origin,
        props: { seconds: 0, holdSeconds: 3 / 60 },
      });
    },
  });
  env.run();
  expect(isDoorOpen(door)).toBe(false);
  T.z[env.ctx.player] = 1;
  const out = simulate(env.guest, {
    frames: 1,
    script(_f, input) {
      press(input, 'E');
    },
  });
  expect(isDoorOpen(door)).toBe(true);
  expect(T.x[door.component('leaf')]).toBeCloseTo(-0.75);
  expect(T.x[door.component('second')]).toBeCloseTo(0.75);
  for (const hud of out.hud)
    expect(JSON.parse(hud.json)).toMatchObject({ text: { prompt: '' }, target: 0 });
  T.z[env.ctx.player] = 4;
  env.run(2);
  expect(isDoorOpen(door)).toBe(true);
  env.run();
  expect(isDoorOpen(door)).toBe(false);
});

it('gives one locked notice and onLocked per automatic entry, then consumes a key to unlock', () => {
  let door!: ActorHandle<AutomaticDoorProps>;
  let locked = 0,
    unlocked = 0;
  const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'key' }] });
  const cls = defineActor('AutomaticLockedEntry', {
    ...AutomaticDoor.spec,
    onLocked() {
      locked++;
    },
    onUnlocked() {
      unlocked++;
    },
  });
  const env = boot(
    {
      init(ctx) {
        T.z[ctx.player] = 4;
        door = spawnActor(ctx, cls, {
          position: origin,
          props: {
            lockedBy: 'key',
            lockedMessage: 'Find a key',
            lockedSound: 'locked',
            consumeKey: true,
            seconds: 0,
          },
        });
      },
    },
    { inventory: bag, host: { assets: ['locked'] } },
  );
  env.run();
  T.z[env.ctx.player] = 1;
  const first = env.run(5);
  expect(locked).toBe(1);
  expect(first.hud.some((h) => h.json.includes('Find a key'))).toBe(true);
  // Sound is an observable one-shot paired with each notice; persistent HUD notices may repeat.
  expect(first.commandTags.flat().filter((tag) => tag === 'play-sound')).toHaveLength(1);
  expect(doorState(door)).toMatchObject({ phase: 'closed', locked: true });
  expect(AutomaticDoor.spec.interactPrompt!(door, 0, env.ctx)).toBeNull();
  T.z[env.ctx.player] = 4;
  env.run();
  T.z[env.ctx.player] = 1;
  env.run(3);
  expect(locked).toBe(2);
  bag.add(0, 'key');
  env.run();
  expect(isDoorOpen(door)).toBe(true);
  expect(unlocked).toBe(1);
  expect(bag.count(0, 'key')).toBe(0);
});

it('raises a gate and its one collision body by height minus lip on signals', () => {
  let door!: ActorHandle<GateProps>, signal!: ActorHandle;
  const cls = defineActor('GateSignal', { components: { root: scene() } });
  const env = boot({
    init(ctx) {
      signal = spawnActor(ctx, cls, { position: origin, name: 'gateSwitch' });
      setSignal(signal, false);
      door = spawnActor(ctx, Gate, {
        position: origin,
        props: {
          height: 4,
          lip: 0.2,
          seconds: 0,
          opensWhen: ['gateSwitch'],
        },
      });
    },
  });
  env.run();
  expect(T.y[door.component('leaf')]).toBe(0);
  for (let i = 0; i < 9; i++) expect(RigidBody.handle[door.component('bar' + String(i))]).toBe(0);
  setSignal(signal, true);
  simulate(env.guest, {
    frames: 1,
    onOutput(_frame, out) {
      expect(
        out.commands.some(
          (c) =>
            c.tag === 'set-body-transform' &&
            c.val.body === RigidBody.handle[door.component('leaf')] &&
            Math.abs(c.val.position.y - 3.8) < 1e-5,
        ),
      ).toBe(true);
    },
  });
  expect(T.y[door.component('leaf')]).toBeCloseTo(3.8);
  expect(T.y[door.component('bar0')]).toBeCloseTo(3.8);
  setSignal(signal, false);
  env.run();
  expect(T.y[door.component('leaf')]).toBe(0);
  door.props.toggledBy = 'interact';
  Gate.spec.onInteract!(door, env.ctx.player, env.ctx);
  env.run();
  expect(isDoorOpen(door)).toBe(true);
});

it('rotates a trap body downward about its local X edge and never fires onPassed', () => {
  let door!: ActorHandle<TrapDoorProps>;
  let passed = 0;
  const cls = defineActor('TrapCrossing', {
    ...TrapDoor.spec,
    onPassed() {
      passed++;
    },
  });
  const env = boot({
    init(ctx) {
      T.y[ctx.player] = 0.1;
      T.z[ctx.player] = 0.2;
      door = spawnActor(ctx, cls, {
        position: origin,
        props: { toggledBy: 'interact', seconds: 0 },
      });
      openDoor(ctx, door);
    },
  });
  // Mock host has no physics stepping: assert the supporting body's pose instead of a falling player.
  const out = env.run();
  const e = door.component('leaf');
  expect(T.qx[e]).toBeCloseTo(Math.SQRT1_2);
  expect(T.qy[e]).toBe(0);
  expect(T.qz[e]).toBe(0);
  expect(T.qw[e]).toBeCloseTo(Math.SQRT1_2);
  expect(T.y[e]).toBeCloseTo(-0.75);
  expect(T.z[e]).toBeCloseTo(-0.75);
  // Local -Z edge remains at (0, 0, -0.75); the body is vertical at the edge, clearing the centre.
  expect(T.y[e] + 0.75 * 2 * T.qw[e] * T.qx[e]).toBeCloseTo(0);
  expect(out.commandTags.flat()).toContain('set-body-transform');
  T.z[env.ctx.player] = -0.2;
  env.run();
  expect(passed).toBe(0);
});
