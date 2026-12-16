import { expect, it, vi } from 'vitest';
import { spawnActor } from '../../spawn';
import type { ActorHandle } from '../../types';
import { origin } from '../framework/testHelpers';
import { runWorld } from '../world/testHelpers';
import {
  addItem,
  countItem,
  hasItem,
  moveItem,
  removeItem,
  transferItem,
} from './inventoryComponent';
import { schema, Carrier, carrier, owner, slots } from './inventoryTestHelpers';

it('adds, stacks, returns overflow, and isolates two actors', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const b = spawnActor(ctx, Carrier, { position: origin });
      expect(addItem(a, 'coin', 7)).toBe(0);
      expect(slots(a)).toEqual({ items: [0, 0], counts: [5, 2] });
      expect(addItem(a, 'coin', 5)).toBe(2);
      expect(countItem(a, 'coin')).toBe(10);
      expect(countItem(b, 'coin')).toBe(0);
      expect(hasItem(a, 'coin', 10)).toBe(true);
      expect(hasItem(a, 'coin', 11)).toBe(false);
      expect(addItem(b, 'key')).toBe(0);
      expect(countItem(a, 'key')).toBe(0);
    },
  });
});

it('removes atomically from highest slots and ignores zero amounts', () => {
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      addItem(a, 'coin', 7);
      const before = slots(a);
      expect(removeItem(a, 'coin', 8)).toBe(false);
      expect(slots(a)).toEqual(before);
      expect(removeItem(a, 'coin', 0)).toBe(true);
      expect(addItem(a, 'coin', 0)).toBe(0);
      expect(removeItem(a, 'coin', 3)).toBe(true);
      expect(slots(a)).toEqual({ items: [0, -1], counts: [4, 0] });
    },
  });
});

it('moves, merges matching stacks, and swaps different items without events', () => {
  const changed = vi.fn();
  const Type = carrier({ ...schema, onItemAdded: changed, onItemRemoved: changed });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Type, { position: origin });
      addItem(a, 'coin', 7);
      removeItem(a, 'coin', 3);
      moveItem(a, 0, 1);
      addItem(a, 'coin', 3);
      expect(slots(a)).toEqual({ items: [0, 0], counts: [2, 5] });
      moveItem(a, 1, 0);
      expect(slots(a)).toEqual({ items: [0, 0], counts: [5, 2] });
      removeItem(a, 'coin', 2);
      addItem(a, 'key');
      changed.mockClear();
      moveItem(a, 0, 1);
      moveItem(a, 0, 0);
      expect(slots(a)).toEqual({ items: [3, 0], counts: [1, 5] });
      expect(changed).not.toHaveBeenCalled();
    },
  });
});

it('transfers atomically between actors with committed state visible in callbacks', () => {
  let a: ActorHandle, b: ActorHandle;
  const observations: number[][] = [];
  const callback = () => {
    observations.push([countItem(a, 'coin'), countItem(b, 'coin')]);
  };
  const Type = carrier({ ...schema, onItemAdded: callback, onItemRemoved: callback });
  runWorld({
    init(ctx) {
      a = spawnActor(ctx, Type, { position: origin });
      b = spawnActor(ctx, Type, { position: origin });
      // b must exist before callbacks inspect both actors.
      addItem(a, 'coin', 7);
      addItem(b, 'coin', 3);
      addItem(b, 'key');
      observations.length = 0;
      const beforeA = slots(a),
        beforeB = slots(b);
      expect(transferItem(a, b, 'coin', 3)).toBe(false);
      expect(transferItem(a, b, 'coin', 8)).toBe(false);
      expect(slots(a)).toEqual(beforeA);
      expect(slots(b)).toEqual(beforeB);
      expect(observations).toEqual([]);
      expect(transferItem(a, b, 'coin', 2)).toBe(true);
      expect(observations).toEqual([
        [5, 5],
        [5, 5],
      ]);
      expect(transferItem(a, a, 'coin', 5)).toBe(true);
      expect(transferItem(a, a, 'coin', 6)).toBe(false);
      expect(transferItem(a, b, 'coin', 0)).toBe(true);
      expect(observations).toHaveLength(2);
    },
  });
});

it('shares a library across separate declarations with the same schema', () => {
  const Type = carrier(schema);
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      const b = spawnActor(ctx, Type, { position: origin });
      expect(owner(a)).toBe(0);
      expect(owner(b)).toBe(1);
      addItem(a, 'key');
      expect(transferItem(a, b, 'key', 1)).toBe(true);
      expect(countItem(b, 'key')).toBe(1);
    },
  });
});
