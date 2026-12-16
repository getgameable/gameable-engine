import { expect, it } from 'vitest';
import { componentCatalog } from '../../componentCatalog';
import { spawnActor } from '../../spawn';
import { origin } from '../framework/testHelpers';
import { runWorld } from '../world/testHelpers';
import {
  addItem,
  countItem,
  hasItem,
  inventoryComponent,
  moveItem,
  removeItem,
} from './inventoryComponent';
import { schema, Carrier, carrier } from './inventoryTestHelpers';

it('validates schemas, ids, amounts and slot indices', () => {
  for (const options of [
    { ...schema, slots: 0 },
    { ...schema, items: [{ id: 'x', stack: 0 }] },
    { ...schema, items: [{ id: 'x' }, { id: 'x' }] },
    { ...schema, equipSlots: ['hand', 'hand'] },
    { ...schema, items: [{ id: 'x', equipSlot: 'missing' }] },
  ])
    expect(() => inventoryComponent(options)).toThrow();
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Carrier, { position: origin });
      expect(() => addItem(a, 'missing')).toThrow('known ids');
      expect(() => addItem(a, 'coin', -1)).toThrow();
      expect(() => removeItem(a, 'coin', NaN)).toThrow();
      expect(() => hasItem(a, 'coin', 0.5)).toThrow();
      expect(() => {
        moveItem(a, -1, 0);
      }).toThrow();
      expect(() => {
        moveItem(a, 0, 2);
      }).toThrow();
    },
  });
});

it('does not noticeably allocate over 10k add/remove loops after warmup', () => {
  let notifications = 0;
  const Type = carrier({
    ...schema,
    onItemAdded() {
      notifications++;
    },
    onItemRemoved() {
      notifications++;
    },
  });
  runWorld({
    init(ctx) {
      const a = spawnActor(ctx, Type, { position: origin });
      for (let i = 0; i < 10000; i++) {
        addItem(a, 'coin');
        removeItem(a, 'coin');
      }
      const before = process.memoryUsage().heapUsed;
      for (let i = 0; i < 10000; i++) {
        addItem(a, 'coin');
        removeItem(a, 'coin');
      }
      const growth = process.memoryUsage().heapUsed - before;
      expect(growth).toBeLessThan(128 * 1024);
      expect(countItem(a, 'coin')).toBe(0);
      expect(notifications).toBe(40000);
    },
  });
});

it('describes all options, item fields and events', () => {
  const metadata = componentCatalog().components.find(
    (entry) => entry.name === 'inventoryComponent',
  )!;
  expect(Object.keys(metadata.options)).toEqual(['slots', 'items', 'equipSlots']);
  expect(metadata.options.items.items?.fields).toHaveProperty('equipSlot');
  expect(metadata.events?.map((event) => event.name)).toEqual([
    'onItemAdded',
    'onItemRemoved',
    'onItemEquipped',
    'onItemUnequipped',
    'onInventoryFull',
  ]);
});
