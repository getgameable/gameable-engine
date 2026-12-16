import { expect, it } from 'vitest';
import { createFrameInput, createGameConfig } from '@gameable/test-harness';
import type { GameContext } from '../../../defineGame';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { actorRuntime } from '../../save';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { bootFramework, origin } from '../framework/testHelpers';
import { runWorld } from '../world/testHelpers';
import {
  addItem,
  countItem,
  equipped,
  equipItem,
  moveItem,
  removeItem,
  transferItem,
  unequipItem,
} from './inventoryComponent';
import { Carrier, owner, slots } from './inventoryTestHelpers';

it('reuses the lowest freed owner with an empty bag and no equipment', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const b = spawnActor(ctx, Carrier, { position: origin });
      const c = spawnActor(ctx, Carrier, { position: origin });
      addItem(a, 'coin');
      addItem(a, 'sword');
      equipItem(a, 'hand', 'sword');
      addItem(b, 'key');
      destroyActor(ctx, b);
      destroyActor(ctx, a);
      destroyActor(ctx, a);
      const d = spawnActor(ctx, Carrier, { position: origin });
      const e = spawnActor(ctx, Carrier, { position: origin });
      expect([owner(d), owner(e), owner(c)]).toEqual([0, 1, 2]);
      expect(countItem(d, 'coin')).toBe(0);
      expect(countItem(e, 'key')).toBe(0);
      expect(equipped(d, 'hand')).toBeUndefined();
      expect(addItem(a, 'coin', 3)).toBe(3);
      expect(removeItem(a, 'coin')).toBe(false);
      expect(countItem(a, 'coin')).toBe(0);
    },
  });
});

it('round-trips bag layouts, equipment, and freed owners in a fresh guest', () => {
  let observed: unknown;
  function boot() {
    return bootFramework({
      init(ctx) {
        const a = spawnActor(ctx, Carrier, { position: origin, name: 'a' });
        const b = spawnActor(ctx, Carrier, { position: origin, name: 'b' });
        spawnActor(ctx, Carrier, { position: origin, name: 'c' });
        addItem(a, 'sword');
        equipItem(a, 'hand', 'sword');
        addItem(a, 'coin', 7);
        moveItem(a, 0, 1);
        destroyActor(ctx, b);
      },
      systems: [
        (ctx) => {
          const a = actors.named('a')!;
          expect(equipped(a, 'hand')).toBe('sword');
          expect(slots(a)).toEqual({ items: [0, 0], counts: [2, 5] });
          expect(owner(spawnActor(ctx, Carrier, { position: origin }))).toBe(1);
          removeItem(a, 'coin', 7);
          unequipItem(a, 'hand');
          observed = actorRuntime.snapshot();
        },
      ],
    });
  }
  const first = boot();
  const saved = first.guest.snapshot();
  first.guest.tick(createFrameInput({ frame: 0 }));
  const expected = structuredClone(observed);
  first.guest.restore(saved);
  first.guest.tick(createFrameInput({ frame: 0 }));
  expect(observed).toEqual(expected);
  const second = boot();
  second.guest.restore(saved);
  second.guest.tick(createFrameInput({ frame: 0 }));
  expect(observed).toEqual(expected);
});

it('resets owner allocation and contents when the same guest initializes again', () => {
  let boots = 0;
  const run = bootFramework({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      expect(owner(a)).toBe(0);
      expect(countItem(a, 'coin')).toBe(0);
      expect(equipped(a, 'hand')).toBeUndefined();
      addItem(a, 'coin', 5);
      addItem(a, 'sword');
      equipItem(a, 'hand', 'sword');
      boots++;
    },
  });
  run.guest.init(createGameConfig());
  expect(boots).toBe(2);
});

it.each(['solo', 'authority', 'client'] as const)('guards every mutation in %s role', (role) => {
  let a: ActorHandle, b: ActorHandle, context: GameContext;
  const run = bootFramework(
    {
      init(ctx) {
        context = ctx;
        a = spawnActor(ctx, Carrier, { position: origin });
        b = spawnActor(ctx, Carrier, { position: origin });
        expect(addItem(a, 'sword')).toBe(role === 'client' ? 1 : 0);
        expect(equipItem(a, 'hand', 'sword')).toBe(role !== 'client');
        expect(unequipItem(a, 'hand')).toBe(role !== 'client');
        expect(transferItem(a, b, 'sword', 1)).toBe(role !== 'client');
        expect(removeItem(b, 'sword')).toBe(role !== 'client');
        expect(() => {
          moveItem(a, 0, 1);
        }).not.toThrow();
      },
      systems: [
        () => {
          // Direct calls remain guarded even from client systems.
          if (role !== 'client') return;
          expect(addItem(a, 'key')).toBe(1);
          expect(removeItem(a, 'key')).toBe(false);
          expect(transferItem(a, b, 'key', 1)).toBe(false);
          expect(equipItem(a, 'hand', 'sword')).toBe(false);
          expect(unequipItem(a, 'hand')).toBe(false);
          expect(() => {
            moveItem(a, 0, 1);
          }).not.toThrow();
          destroyActor(context, a);
        },
      ],
    },
    role,
  );
  run.guest.tick(createFrameInput({ frame: 0 }));
});
