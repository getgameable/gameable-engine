import { expect, it, vi } from 'vitest';
import { scene } from '../../components';
import { defineActor } from '../../registry';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { origin } from '../framework/testHelpers';
import { runWorld } from '../world/testHelpers';
import {
  addItem,
  countItem,
  equipped,
  equipItem,
  transferItem,
  unequipItem,
} from './inventoryComponent';
import { schema, Carrier, carrier, slots } from './inventoryTestHelpers';

it('reports full failures once and emits no successful change notifications', () => {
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
      const b = spawnActor(ctx, Type, { position: origin });
      addItem(a, 'sword');
      equipItem(a, 'hand', 'sword');
      addItem(a, 'axe', 2);
      addItem(a, 'key');
      addItem(b, 'axe', 2);
      added.mockClear();
      removed.mockClear();
      worn.mockClear();
      unworn.mockClear();
      const before = slots(a);
      expect(equipItem(a, 'hand', 'axe')).toBe(false);
      expect(unequipItem(a, 'hand')).toBe(false);
      expect(transferItem(b, a, 'axe', 2)).toBe(false);
      expect(full.mock.calls).toEqual([
        [a, 'sword', 1],
        [a, 'sword', 1],
        [a, 'axe', 2],
      ]);
      expect(slots(a)).toEqual(before);
      expect(countItem(b, 'axe')).toBe(2);
      expect(equipped(a, 'hand')).toBe('sword');
      expect(added).not.toHaveBeenCalled();
      expect(removed).not.toHaveBeenCalled();
      expect(worn).not.toHaveBeenCalled();
      expect(unworn).not.toHaveBeenCalled();
    },
  });
});

it('returns old equipment into an existing stack even when the bag stays full', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      addItem(a, 'axe', 2);
      equipItem(a, 'hand', 'axe');
      addItem(a, 'sword');
      expect(equipItem(a, 'hand', 'sword')).toBe(true);
      expect(slots(a)).toEqual({ items: [2, -1], counts: [2, 0] });
      addItem(a, 'key');
      expect(unequipItem(a, 'hand')).toBe(false);
      expect(equipped(a, 'hand')).toBe('sword');
    },
  });
});

it('rejects an absent component and cannot use an actor from an earlier runtime', () => {
  const Bare = defineActor('InventoryTestBare', { components: { root: scene() } });
  let previous: ActorHandle;
  runWorld({
    init(ctx) {
      previous = spawnActor(ctx, Carrier, { position: origin });
    },
  });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const bare = spawnActor(ctx, Bare, { position: origin });
      expect(() => addItem(bare, 'key')).toThrow('inventory component');
      expect(() => addItem(previous, 'key')).toThrow('inventory component');
      expect(equipItem(a, 'hand', 'sword')).toBe(false);
      expect(countItem(a, 'key')).toBe(0);
    },
  });
});
