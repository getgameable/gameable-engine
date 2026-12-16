import { createInventory } from '../../../gameplay/inventory';
import type { ActorComponent } from '../../components';
import { describeComponent } from '../../componentCatalog';
import { actorState } from '../../state';
import {
  configs,
  stores,
  schemas,
  invalid,
  unavailable,
  type Config,
  type BagState,
  type InventoryComponentOptions,
} from './inventorySchema';
import { initialize } from './inventoryRuntime';

/**
 * Attach a bag and named equipment to each actor. Owner indices are reused lowest first.
 * Each distinct schema gets one library per runtime; identical schemas share it, even with different callbacks.
 * Library storage allocates once on the first spawn of each schema; subsequent item calls allocate nothing.
 * Equipment swaps emit bag removal/addition followed by unequipped/equipped events.
 * Destruction and snapshot restoration are silent. Dropping world pickups is not supported.
 *
 * @param options Bag schema and event callbacks.
 * @returns A scene component with authority lifecycle hooks.
 * @example
 * ```ts
 * import { defineActor, scene, inventoryComponent } from 'gameable';
 * const Chest = defineActor('Chest', {
 *   components: { root: scene(), bag: inventoryComponent({ slots: 8, items: [{ id: 'coin', stack: 99 }] }) },
 * });
 * ```
 */
export function inventoryComponent(options: InventoryComponentOptions): ActorComponent {
  const config: Config = {
    ...options,
    signature: JSON.stringify([
      options.slots,
      options.items.map((item) => [item.id, item.stack ?? 1, item.equipSlot ?? null]),
      options.equipSlots ?? [],
    ]),
    items: options.items.map((item) => ({ ...item })),
    equipSlots: [...(options.equipSlots ?? [])],
  };
  // Reuse the library's exact validation at declaration time, outside gameplay calls.
  createInventory({ owners: 1, slots: config.slots, items: config.items });
  if (new Set(config.equipSlots).size !== config.equipSlots.length) throw invalid;
  for (const slot of config.equipSlots) if (typeof slot !== 'string' || !slot) throw invalid;
  for (const item of config.items)
    if (item.equipSlot !== undefined && !config.equipSlots.includes(item.equipSlot)) throw invalid;
  schemas.set(config.signature, config);
  const component: ActorComponent = {
    kind: 'scene',
    create(self, ctx, name) {
      if (ctx.net.role === 'client') return;
      const store = initialize(config);
      let owner = 0;
      while (owner < store.owners.length && store.owners[owner]) owner++;
      if (owner === store.owners.length) throw unavailable;
      store.bag.clear(owner);
      store.owners[owner] = 1;
      self.state[name] = {
        inventoryComponent: true,
        owner,
        equipment: new Array<number>(config.equipSlots.length).fill(-1),
      } satisfies BagState;
    },
    destroy(self, _ctx, name) {
      const store = stores.get(actorState())?.get(config.signature);
      const state = self.state[name] as BagState | undefined;
      if (!store || !state) return;
      store.bag.clear(state.owner);
      store.owners[state.owner] = 0;
      state.equipment.fill(-1);
    },
  };

  configs.set(component, config);
  return component;
}

describeComponent({
  name: 'inventoryComponent',
  description: 'Actor-owned stackable inventory with atomic transfers and named equipment slots.',

  options: {
    slots: {
      description: 'Positive bag slot count per actor; identical schemas share a library.',
      type: 'number',
      min: 1,
    },
    items: {
      description: 'Unique item ids, stack limits (default one) and allowed equipSlot names.',
      type: 'array',
      items: {
        description: 'Item definition.',
        type: 'object',
        fields: {
          id: { description: 'Unique item id.', type: 'string' },
          stack: {
            description: 'Maximum count per bag slot; defaults to one.',
            type: 'number',
            min: 1,
            max: 65535,
          },
          equipSlot: {
            description: 'Allowed equipment slot; absent items cannot be equipped.',
            type: 'string',
          },
        },
      },
    },
    equipSlots: { description: 'Unique named equipment slots; defaults to none.', type: 'array' },
  },
  events: [
    { name: 'onItemAdded', description: 'After insertion: actor, item id and amount added.' },
    { name: 'onItemRemoved', description: 'After removal: actor, item id and amount removed.' },
    { name: 'onItemEquipped', description: 'After equipping: actor, slot name and item id.' },
    {
      name: 'onItemUnequipped',
      description: 'After returning equipment: actor, slot name and item id.',
    },
    {
      name: 'onInventoryFull',
      description: 'On insufficient bag capacity: actor, item id and overflow.',
    },
  ],
});
