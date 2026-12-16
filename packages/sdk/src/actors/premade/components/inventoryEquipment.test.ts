import { expect, it, vi } from 'vitest';
import { destroyActor } from '../../lifecycle';
import { spawnActor } from '../../spawn';
import { origin } from '../framework/testHelpers';
import { runWorld } from '../world/testHelpers';
import {
  addItem,
  countItem,
  equipped,
  equipItem,
  hasItem,
  removeItem,
  unequipItem,
} from './inventoryComponent';
import { schema, Carrier, carrier, slots } from './inventoryTestHelpers';

it('equips, swaps into the slot freed by taking the new item, and returns old equipment', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      addItem(a, 'sword');
      expect(equipItem(a, 'hand', 'sword')).toBe(true);
      expect(equipped(a, 'hand')).toBe('sword');
      expect(countItem(a, 'sword')).toBe(0);
      addItem(a, 'axe');
      addItem(a, 'key');
      expect(equipItem(a, 'hand', 'axe')).toBe(true);
      expect(equipped(a, 'hand')).toBe('axe');
      expect(hasItem(a, 'sword')).toBe(true);
      expect(hasItem(a, 'axe')).toBe(false);
      expect(equipItem(a, 'hand', 'axe')).toBe(true);
      expect(unequipItem(a, 'hand')).toBe(false);
      expect(equipped(a, 'hand')).toBe('axe');
      removeItem(a, 'key');
      expect(unequipItem(a, 'hand')).toBe(true);
      expect(equipped(a, 'hand')).toBeUndefined();
      expect(countItem(a, 'axe')).toBe(1);
      expect(unequipItem(a, 'hand')).toBe(true);
    },
  });
});

it('fails an equipment swap atomically when taking one from a stack cannot free space', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      addItem(a, 'sword');
      equipItem(a, 'hand', 'sword');
      addItem(a, 'axe', 2);
      addItem(a, 'key');
      const before = slots(a);
      expect(equipItem(a, 'hand', 'axe')).toBe(false);
      expect(slots(a)).toEqual(before);
      expect(equipped(a, 'hand')).toBe('sword');
      expect(equipItem(a, 'head', 'axe')).toBe(false);
      expect(equipItem(a, 'hand', 'key')).toBe(false);
      expect(unequipItem(a, 'head')).toBe(false);
      expect(equipped(a, 'head')).toBeUndefined();
    },
  });
});

it('fires each event once with actor, id, amount or equipment slot payloads', () => {
  const added = vi.fn(),
    removed = vi.fn(),
    worn = vi.fn(),
    unworn = vi.fn(),
    full = vi.fn();
  const Type = carrier({
    ...schema,
    onItemAdded: added,
    onItemRemoved: removed,
    onItemEquipped: worn,
    onItemUnequipped: unworn,
    onInventoryFull: full,
  });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Type, { position: origin });
      addItem(a, 'coin', 12);
      expect(added.mock.calls).toEqual([[a, 'coin', 10]]);
      expect(full.mock.calls).toEqual([[a, 'coin', 2]]);
      removeItem(a, 'coin', 11);
      expect(removed).not.toHaveBeenCalled();
      removeItem(a, 'coin', 10);
      expect(removed.mock.calls).toEqual([[a, 'coin', 10]]);
      addItem(a, 'sword');
      added.mockClear();
      removed.mockClear();
      full.mockClear();
      equipItem(a, 'hand', 'sword');
      expect(removed.mock.calls).toEqual([[a, 'sword', 1]]);
      expect(worn.mock.calls).toEqual([[a, 'hand', 'sword']]);
      unequipItem(a, 'hand');
      expect(added.mock.calls).toEqual([[a, 'sword', 1]]);
      expect(unworn.mock.calls).toEqual([[a, 'hand', 'sword']]);
      expect(full).not.toHaveBeenCalled();
      expect(worn).toHaveBeenCalledTimes(1);
      expect(removed).toHaveBeenCalledTimes(1);
      destroyActor(ctx, a);
      expect(unworn).toHaveBeenCalledTimes(1);
    },
  });
});

it('swap events observe committed equipment and each bag change once', () => {
  const calls: string[] = [];
  const Type = carrier({
    ...schema,
    onItemAdded(a, id, n) {
      calls.push(`add:${id}:${String(n)}:${String(equipped(a, 'hand'))}`);
    },
    onItemRemoved(a, id, n) {
      calls.push(`remove:${id}:${String(n)}:${String(equipped(a, 'hand'))}`);
    },
    onItemEquipped(a, slot, id) {
      calls.push(`equip:${slot}:${id}:${String(equipped(a, 'hand'))}`);
    },
    onItemUnequipped(a, slot, id) {
      calls.push(`unequip:${slot}:${id}:${String(equipped(a, 'hand'))}`);
    },
  });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Type, { position: origin });
      addItem(a, 'sword');
      equipItem(a, 'hand', 'sword');
      addItem(a, 'axe');
      calls.length = 0;
      equipItem(a, 'hand', 'axe');
      expect(calls).toEqual([
        'remove:axe:1:axe',
        'add:sword:1:axe',
        'unequip:hand:sword:axe',
        'equip:hand:axe:axe',
      ]);
    },
  });
});
