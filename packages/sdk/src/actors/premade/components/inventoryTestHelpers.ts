import { scene } from '../../components';
import { defineActor } from '../../registry';
import { actorRuntime } from '../../save';
import type { ActorHandle } from '../../types';
import { inventoryComponent, type InventoryComponentOptions } from './inventoryComponent';

/**
 * Shared bag schema.
 *
 * @example inventoryComponent(schema);
 */
export const schema = {
  slots: 2,
  items: [
    { id: 'coin', stack: 5 },
    { id: 'sword', equipSlot: 'hand' },
    { id: 'axe', stack: 2, equipSlot: 'hand' },
    { id: 'key' },
  ],
  equipSlots: ['hand'],
};
/**
 * Shared inventory actor.
 *
 * @example spawnActor(ctx, Carrier, { position: origin });
 */
export const Carrier = defineActor('InventoryTestCarrier', {
  components: { root: scene(), bag: inventoryComponent(schema) },
});
let ordinal = 0;
/**
 * @param options Schema and callbacks.
 * @returns A uniquely named test actor class.
 * @example carrier(schema);
 */
export function carrier(options: InventoryComponentOptions) {
  return defineActor(`InventoryTestCustom${String(ordinal++)}`, {
    components: { root: scene(), bag: inventoryComponent(options) },
  });
}
/**
 * @param actor Inventory actor.
 * @returns Serialized owner index.
 * @example owner(actor);
 */
export function owner(actor: ActorHandle): number {
  return (actor.state.bag as { owner: number }).owner;
}
/**
 * @param actor Inventory actor.
 * @param options Actor schema.
 * @returns Bag slots from the automatic actor-part snapshot.
 * @example slots(actor);
 */
export function slots(actor: ActorHandle, options: InventoryComponentOptions = schema) {
  const saved = actorRuntime.snapshot() as {
    parts: {
      'inventory-component': { signature: string; bag: { items: number[]; counts: number[] } }[];
    };
  };
  const signature = JSON.stringify([
    options.slots,
    options.items.map((item) => [item.id, item.stack ?? 1, item.equipSlot ?? null]),
    options.equipSlots ?? [],
  ]);
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion -- Test fixture requires a saved schema.
  const bag = saved.parts['inventory-component'].find(
    (entry) => entry.signature === signature,
  )!.bag;
  const start = owner(actor) * options.slots;
  return {
    items: bag.items.slice(start, start + options.slots),
    counts: bag.counts.slice(start, start + options.slots),
  };
}
