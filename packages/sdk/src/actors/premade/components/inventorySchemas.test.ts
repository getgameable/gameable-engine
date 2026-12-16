import { expect, it, vi } from 'vitest';
import { createFrameInput, createGameConfig } from '@gameable/test-harness';
import { destroyActor } from '../../lifecycle';
import { actors } from '../../query';
import { actorRuntime } from '../../save';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { bootFramework, origin } from '../framework/testHelpers';
import { runWorld } from '../world/testHelpers';
import { addItem, countItem, equipped, equipItem, transferItem } from './inventoryComponent';
import { schema, Carrier, carrier, owner, slots } from './inventoryTestHelpers';

const smallSchema = { slots: 1, items: [{ id: 'gem' }, { id: 'coin', stack: 3 }] };
const SmallCarrier = carrier(smallSchema);

it('keeps different catalogs and slot counts side by side and transfers by id', () => {
  const observations: number[][] = [];
  let a: ActorHandle, b: ActorHandle;
  const changed = () => observations.push([countItem(a, 'coin'), countItem(b, 'coin')]);
  const Source = carrier({ ...schema, onItemRemoved: changed });
  const Target = carrier({ ...smallSchema, onItemAdded: changed });
  runWorld({
    init(ctx) {
      a = spawnActor(ctx, Source, { position: origin });
      b = spawnActor(ctx, Target, { position: origin });
      expect([owner(a), owner(b)]).toEqual([0, 0]);
      addItem(a, 'coin', 7);
      expect(transferItem(a, b, 'coin', 3)).toBe(true);
      expect(slots(a)).toEqual({ items: [0, -1], counts: [4, 0] });
      expect(slots(b, smallSchema)).toEqual({ items: [1], counts: [3] });
      expect(observations).toEqual([
        [4, 3],
        [4, 3],
      ]);
      expect(transferItem(b, a, 'coin', 2)).toBe(true);
      expect(countItem(a, 'coin')).toBe(6);
      expect(countItem(b, 'coin')).toBe(1);
    },
  });
});

it('rejects cross-schema transfers without room or a destination id without changing slots', () => {
  const changed = vi.fn(),
    full = vi.fn();
  const Target = carrier({ ...smallSchema, onItemAdded: changed, onInventoryFull: full });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const b = spawnActor(ctx, Target, { position: origin });
      addItem(a, 'coin', 5);
      addItem(a, 'key');
      addItem(b, 'coin', 2);
      changed.mockClear();
      const beforeA = slots(a),
        beforeB = slots(b, smallSchema);
      expect(transferItem(a, b, 'coin', 2)).toBe(false);
      expect(full.mock.calls).toEqual([[b, 'coin', 1]]);
      expect(transferItem(a, b, 'key', 1)).toBe(false);
      expect(transferItem(a, b, 'key', 0)).toBe(false);
      expect(transferItem(a, b, 'coin', 6)).toBe(false);
      expect(transferItem(a, b, 'coin', 0)).toBe(true);
      expect(() => transferItem(a, b, 'coin', -1)).toThrow();
      expect(slots(a)).toEqual(beforeA);
      expect(slots(b, smallSchema)).toEqual(beforeB);
      expect(changed).not.toHaveBeenCalled();
      expect(full).toHaveBeenCalledTimes(1);
    },
  });
});

it('reuses owners lowest first independently for each schema', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const b = spawnActor(ctx, SmallCarrier, { position: origin });
      const c = spawnActor(ctx, SmallCarrier, { position: origin });
      addItem(a, 'key');
      addItem(b, 'gem');
      destroyActor(ctx, a);
      destroyActor(ctx, b);
      const d = spawnActor(ctx, SmallCarrier, { position: origin });
      const e = spawnActor(ctx, Carrier, { position: origin });
      expect([owner(d), owner(e), owner(c)]).toEqual([0, 0, 1]);
      expect(countItem(d, 'gem')).toBe(0);
      expect(countItem(e, 'key')).toBe(0);
    },
  });
});

it('canonicalizes default stacks and keeps ordered catalogs and equipment schemas distinct', () => {
  const Default = carrier({
    slots: 1,
    items: [
      { id: 'gem', stack: 1 },
      { id: 'coin', stack: 3 },
    ],
    equipSlots: [],
  });
  const Reordered = carrier({ ...smallSchema, items: [...smallSchema.items].reverse() });
  const Equipped = carrier({
    ...smallSchema,
    equipSlots: ['hand'],
    items: [{ id: 'gem', equipSlot: 'hand' }, smallSchema.items[1]],
  });
  const OtherSlots = carrier({ ...smallSchema, equipSlots: ['hand'] });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, SmallCarrier, { position: origin });
      const b = spawnActor(ctx, Default, { position: origin });
      expect([owner(a), owner(b)]).toEqual([0, 1]);
      for (const Type of [Reordered, Equipped, OtherSlots]) {
        expect(owner(spawnActor(ctx, Type, { position: origin }))).toBe(0);
      }
      addItem(a, 'gem');
      expect(transferItem(a, b, 'gem', 1)).toBe(true);
      const saved = actorRuntime.snapshot() as { parts: { 'inventory-component': unknown[] } };
      expect(saved.parts['inventory-component']).toHaveLength(4);
    },
  });
});

it('round-trips and resets all schemas, including one absent during fresh initialization', () => {
  let spawnSecond = true;
  let verifications = 0;
  function boot() {
    return bootFramework({
      init(ctx) {
        const a = spawnActor(ctx, Carrier, { position: origin, name: 'multi-a' });
        expect(owner(a)).toBe(0);
        expect(countItem(a, 'coin')).toBe(0);
        addItem(a, 'sword');
        equipItem(a, 'hand', 'sword');
        addItem(a, 'coin', 7);
        if (!spawnSecond) return;
        const b = spawnActor(ctx, SmallCarrier, { position: origin, name: 'multi-b' });
        expect(owner(b)).toBe(0);
        expect(countItem(b, 'coin')).toBe(0);
        addItem(b, 'coin', 2);
        const freed = spawnActor(ctx, SmallCarrier, { position: origin });
        destroyActor(ctx, freed);
      },
      systems: [
        (ctx) => {
          const a = actors.named('multi-a')!,
            b = actors.named('multi-b')!;
          expect(slots(a)).toEqual({ items: [0, 0], counts: [5, 2] });
          expect(equipped(a, 'hand')).toBe('sword');
          expect(slots(b, smallSchema)).toEqual({ items: [1], counts: [2] });
          expect(owner(spawnActor(ctx, SmallCarrier, { position: origin }))).toBe(1);
          expect(owner(spawnActor(ctx, Carrier, { position: origin }))).toBe(1);
          expect(transferItem(a, b, 'coin', 1)).toBe(true);
          verifications++;
        },
      ],
    });
  }
  const first = boot();
  const saved = first.guest.snapshot();
  first.guest.init(createGameConfig());
  spawnSecond = false;
  const second = boot();
  second.guest.restore(saved);
  second.guest.tick(createFrameInput({ frame: 0 }));
  second.guest.restore(saved);
  second.guest.tick(createFrameInput({ frame: 0 }));
  expect(verifications).toBe(2);
});

it('does not noticeably allocate in cross-schema transfer loops after warmup', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const b = spawnActor(ctx, SmallCarrier, { position: origin });
      addItem(a, 'coin');
      for (let i = 0; i < 10000; i++) {
        transferItem(a, b, 'coin', 1);
        transferItem(b, a, 'coin', 1);
      }
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 10000; i++) {
        transferItem(a, b, 'coin', 1);
        transferItem(b, a, 'coin', 1);
      }
      expect(process.memoryUsage().heapUsed - before).toBeLessThan(128 * 1024);
      expect(countItem(a, 'coin')).toBe(1);
      expect(countItem(b, 'coin')).toBe(0);
    },
  });
});
