import { describe, expect, it } from 'vitest';
import {
  createFrameInput,
  createGameConfig,
  createMockHost,
  simulate,
} from '@gameable/test-harness';
import { defineGame } from '../defineGame';
import { createGuest } from '../runtime';
import { createInventory } from './inventory';

const items = [{ id: 'coin', stack: 5 }, { id: 'key' }];
function make() {
  return createInventory({ owners: 2, slots: 4, items });
}

describe('inventory', () => {
  it('starts empty and resolves both ids and indices', () => {
    const bag = make();
    expect(bag.item('coin')).toBe(0);
    expect(bag.itemId(1)).toBe('key');
    expect(bag.slotItem(0, 0)).toBe(-1);
    expect(bag.slotCount(0, 0)).toBe(0);
    expect(bag.count(0, 0)).toBe(0);
    expect(bag.has(0, 'coin')).toBe(false);
    expect(bag.has(0, 0, 0)).toBe(true);
  });

  it('fills existing stacks before empty slots, lowest first, and returns overflow', () => {
    const bag = make();
    expect(bag.add(0, 'coin', 8)).toBe(0);
    bag.move(0, 0, 3);
    expect(bag.add(0, 0, 9)).toBe(0);
    expect([0, 1, 2, 3].map((slot) => bag.slotCount(0, slot))).toEqual([5, 5, 2, 5]);
    expect(bag.add(0, 0, 7)).toBe(4);
    expect(bag.count(0, 'coin')).toBe(20);
    expect(bag.count(1, 'coin')).toBe(0);
  });

  it('defaults stacks and amounts to one', () => {
    const bag = make();
    bag.add(0, 'key', 2);
    expect(bag.slotCount(0, 0)).toBe(1);
    expect(bag.slotCount(0, 1)).toBe(1);
    expect(bag.remove(0, 'key')).toBe(true);
    expect(bag.has(0, 'key')).toBe(true);
    bag.add(0, 'coin');
    expect(bag.count(0, 0)).toBe(1);
  });

  it('removes highest slots first and fails without mutation', () => {
    const bag = make();
    bag.add(0, 0, 12);
    expect(bag.remove(0, 'coin', 4)).toBe(true);
    expect([0, 1, 2].map((slot) => bag.slotCount(0, slot))).toEqual([5, 3, 0]);
    expect(bag.slotItem(0, 2)).toBe(-1);
    const before = bag.snapshot();
    expect(bag.remove(0, 0, 9)).toBe(false);
    expect(bag.snapshot()).toEqual(before);
    expect(bag.remove(0, 0, 0)).toBe(true);
    expect(bag.has(0, 0, 8)).toBe(true);
    expect(bag.has(0, 0, 9)).toBe(false);
  });

  it('merges matching stacks up to their limit and leaves the remainder', () => {
    const bag = make();
    bag.add(0, 0, 8);
    bag.move(0, 0, 1);
    expect(bag.slotCount(0, 0)).toBe(3);
    expect(bag.slotCount(0, 1)).toBe(5);
    bag.move(0, 0, 1);
    expect(bag.slotCount(0, 0)).toBe(3);
    bag.remove(0, 0, 4);
    bag.move(0, 1, 0);
    expect(bag.slotItem(0, 1)).toBe(-1);
    expect(bag.slotCount(0, 0)).toBe(4);
  });

  it('swaps different items and empty slots, including self moves', () => {
    const bag = make();
    bag.add(0, 0, 2);
    bag.add(0, 1);
    bag.move(0, 0, 1);
    expect(bag.slotItem(0, 0)).toBe(1);
    expect(bag.slotItem(0, 1)).toBe(0);
    bag.move(0, 1, 2);
    expect(bag.slotItem(0, 1)).toBe(-1);
    bag.move(0, 1, 2);
    expect(bag.slotCount(0, 1)).toBe(2);
    const before = bag.snapshot();
    bag.move(0, 1, 1);
    bag.move(0, 2, 3);
    expect(bag.snapshot()).toEqual(before);
  });

  it('notifies once per changed call and clears in ascending item order', () => {
    const events: number[][] = [];
    const bag = createInventory({
      owners: 1,
      slots: 3,
      items,
      onChange: (owner, item, total) => events.push([owner, item, total]),
    });
    bag.add(0, 1);
    bag.add(0, 0, 8);
    bag.add(0, 0, 0);
    bag.add(0, 1);
    bag.remove(0, 0, 20);
    bag.remove(0, 0, 0);
    bag.remove(0, 0, 1);
    bag.move(0, 1, 2);
    expect(events).toEqual([
      [0, 1, 1],
      [0, 0, 8],
      [0, 0, 7],
    ]);
    events.length = 0;
    bag.clear(0);
    bag.clear(0);
    expect(events).toEqual([
      [0, 0, 0],
      [0, 1, 0],
    ]);
    expect(bag.count(0, 0)).toBe(0);
    expect(bag.slotItem(0, 0)).toBe(-1);
    bag.reset();
    expect(events).toHaveLength(2);
  });

  it('transfers atomically and notifies in ascending owner order', () => {
    const events: number[][] = [];
    const bag = createInventory({
      owners: 2,
      slots: 2,
      items,
      onChange: (owner, item, total) => events.push([owner, item, total]),
    });
    bag.add(1, 0, 10);
    bag.add(0, 0, 8);
    events.length = 0;
    const before = bag.snapshot();
    expect(bag.transfer(1, 0, 'coin', 3)).toBe(false);
    expect(bag.transfer(0, 1, 'coin', 9)).toBe(false);
    expect(bag.snapshot()).toEqual(before);
    expect(events).toEqual([]);
    expect(bag.transfer(1, 0, 0, 2)).toBe(true);
    expect(events).toEqual([
      [0, 0, 10],
      [1, 0, 8],
    ]);
    expect(bag.transfer(0, 0, 0, 10)).toBe(true);
    expect(bag.transfer(0, 0, 0, 11)).toBe(false);
    expect(bag.transfer(0, 1, 0, 0)).toBe(true);
    expect(events).toHaveLength(2);
    bag.remove(1, 0, 2);
    events.length = 0;
    expect(bag.transfer(0, 1, 0, 3)).toBe(true);
    expect(events).toEqual([
      [0, 0, 7],
      [1, 0, 9],
    ]);
  });

  it('fits transfers into partial stacks and empty slots', () => {
    const bag = make();
    bag.add(0, 0, 15);
    bag.add(1, 0, 3);
    bag.add(1, 1);
    expect(bag.transfer(0, 1, 0, 12)).toBe(true);
    expect([0, 1, 2, 3].map((slot) => bag.slotCount(1, slot))).toEqual([5, 1, 5, 5]);
  });

  it('supports the maximum stack and empty item catalogs', () => {
    const bag = createInventory({ owners: 1, slots: 1, items: [{ id: 'x', stack: 65535 }] });
    expect(bag.add(0, 0, 65536)).toBe(1);
    expect(bag.slotCount(0, 0)).toBe(65535);
    const empty = createInventory({ owners: 1, slots: 1, items: [] });
    empty.clear(0);
    empty.restore(empty.snapshot());
    expect(() => empty.item('x')).toThrow('known ids');
  });

  it.each([-1, 0.5, NaN, Infinity])('rejects invalid indices and amounts: %s', (bad) => {
    const bag = make();
    expect(() => bag.add(bad, 0)).toThrow();
    expect(() => bag.add(0, bad)).toThrow();
    expect(() => bag.add(0, 0, bad)).toThrow();
    expect(() => bag.remove(0, 0, bad)).toThrow();
    expect(() => bag.has(0, 0, bad)).toThrow();
    expect(() => bag.transfer(0, 1, 0, bad)).toThrow();
    expect(() => bag.slotItem(0, bad)).toThrow();
    expect(() => bag.slotCount(0, bad)).toThrow();
  });

  it('rejects out of range and unknown ids with known names', () => {
    const bag = make();
    expect(() => bag.item('missing')).toThrow('coin, key');
    expect(() => bag.itemId(2)).toThrow();
    expect(() => {
      bag.clear(2);
    }).toThrow();
    expect(() => {
      bag.move(0, 0, 4);
    }).toThrow();
    expect(() => bag.transfer(0, 2, 0, 1)).toThrow();
  });

  it('validates capacities and definitions', () => {
    expect(() => createInventory({ owners: 0, slots: 1, items })).toThrow();
    expect(() => createInventory({ owners: 1, slots: 0, items })).toThrow();
    expect(() => createInventory({ owners: 1, slots: 1, items: [items[0], items[0]] })).toThrow();
    for (const stack of [0, -1, 1.5, 65536, Infinity, NaN]) {
      expect(() => createInventory({ owners: 1, slots: 1, items: [{ id: 'x', stack }] })).toThrow();
    }
    expect(() =>
      createInventory({
        owners: 1,
        slots: 1,
        items: Array.from({ length: 32769 }, (_, i) => ({ id: String(i) })),
      }),
    ).toThrow();
  });

  it('snapshots are detached, reset is empty, restore is silent and validates atomically', () => {
    const bag = make();
    bag.add(0, 0, 7);
    const state = JSON.parse(JSON.stringify(bag.snapshot())) as {
      items: number[];
      counts: number[];
    };
    bag.reset();
    expect(bag.count(0, 0)).toBe(0);
    bag.restore(state);
    expect(bag.count(0, 0)).toBe(7);
    state.counts[0] = 1;
    expect(bag.count(0, 0)).toBe(7);
    const before = bag.snapshot();
    for (const malformed of [
      null,
      [],
      {},
      { items: [], counts: [] },
      { ...state, items: state.items.map(() => -2) },
      { ...state, counts: state.counts.map(() => 65536) },
      { ...state, items: state.items.map(() => -1) },
      { ...state, counts: state.counts.map(() => 0) },
      { ...state, counts: state.counts.map(() => NaN) },
    ]) {
      expect(() => {
        bag.restore(malformed);
      }).toThrow('snapshot');
      expect(bag.snapshot()).toEqual(before);
    }
  });

  it('commits both sides before transfer callbacks and restores without notification', () => {
    const observations: number[][] = [];
    const bag = createInventory({
      owners: 2,
      slots: 2,
      items,
      onChange: () => observations.push([bag.count(0, 0), bag.count(1, 0)]),
    });
    bag.add(0, 0, 6);
    observations.length = 0;
    bag.transfer(0, 1, 0, 4);
    expect(observations).toEqual([
      [2, 4],
      [2, 4],
    ]);
    const state = bag.snapshot();
    bag.reset();
    bag.restore(state);
    expect(observations).toHaveLength(2);
  });

  it('copies item ids and stack limits at creation', () => {
    const definitions = [{ id: 'x', stack: 2 }];
    const bag = createInventory({ owners: 1, slots: 1, items: definitions });
    definitions[0].id = 'changed';
    definitions[0].stack = 100;
    expect(bag.itemId(0)).toBe('x');
    expect(bag.add(0, 'x', 3)).toBe(1);
  });

  it('REPLAY DETERMINISM: 300 guest frames expose inventory state in hashes', () => {
    function run(seed: number) {
      const bag = make();
      const hud = { coins: 0, keys: 0, slot: 0 };
      const game = defineGame({
        init: () => {
          bag.reset();
        },
        systems: [
          (ctx) => {
            if (ctx.rng.float() < 0.6) bag.add(0, 'coin');
            else bag.remove(0, 'coin');
            if (ctx.frame % 7 === 0) bag.transfer(0, 1, 0, 1);
            hud.coins = bag.count(0, 0);
            hud.keys = bag.count(1, 0);
            hud.slot = bag.slotCount(0, 0);
            ctx.hud.set(hud);
          },
        ],
      });
      const guest = createGuest(createMockHost({ seed, nowMs: () => 0 }), game);
      guest.init(createGameConfig({ seed: BigInt(seed), fixedHz: 60 }));
      return simulate(guest, { frames: 300 }).hashes;
    }
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
  });

  it('SNAPSHOT: JSON part state continues for 150 guest frames after reset', () => {
    let bag = make();
    const hud = { a: 0, b: 0, slot: 0 };
    const game = defineGame({
      init: () => {
        bag.reset();
      },
      systems: [
        (ctx) => {
          if (ctx.frame % 3 === 0) bag.add(0, 0, 2);
          if (ctx.frame % 5 === 0) bag.transfer(0, 1, 0, 1);
          if (ctx.frame % 7 === 0) bag.remove(1, 0);
          if (ctx.frame % 11 === 0) bag.remove(0, 0, 3);
          hud.a = bag.count(0, 0);
          hud.b = bag.count(1, 0);
          hud.slot = bag.slotCount(0, 1);
          ctx.hud.set(hud);
        },
      ],
    });
    const guest = createGuest(createMockHost({ seed: 42, nowMs: () => 0 }), game);
    guest.init(createGameConfig({ seed: 42n, fixedHz: 60 }));
    for (let frame = 0; frame < 150; frame += 1) guest.tick(createFrameInput({ frame }));
    const state: unknown = JSON.parse(JSON.stringify(bag.snapshot()));
    const checkpoint = guest.snapshot();
    const expected: unknown[] = [];
    for (let frame = 150; frame < 300; frame += 1) {
      expected.push(guest.tick(createFrameInput({ frame })).hud);
    }
    bag = make();
    bag.reset();
    bag.restore(state);
    guest.restore(checkpoint);
    const actual: unknown[] = [];
    for (let frame = 150; frame < 300; frame += 1)
      actual.push(guest.tick(createFrameInput({ frame })).hud);
    expect(actual).toEqual(expected);
  });
});
