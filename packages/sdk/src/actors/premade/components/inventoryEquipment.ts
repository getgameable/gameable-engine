import type { ActorHandle } from '../../types';
import { mutable, stateOf, storeOf, configOf, capacity } from './inventoryRuntime';

/**
 * Move one bag item into its declared equipment slot, returning old equipment to the bag.
 * Fails without changes when the old item cannot fit after taking the new one.
 *
 * @param actor Owning actor.
 * @param slot Named equipment slot.
 * @param item Catalog id with a matching equipSlot.
 * @returns Whether equipment was set.
 * @example const changed = equipItem(actor, 'hand', 'sword');
 */
export function equipItem(actor: ActorHandle, slot: string, item: string): boolean {
  if (!mutable(actor)) return false;
  const state = stateOf(actor),
    store = storeOf(actor),
    config = configOf(actor);
  const index = store.bag.item(item),
    position = config.equipSlots.indexOf(slot);
  if (position < 0 || config.items[index].equipSlot !== slot) return false;
  const old = state.equipment[position];
  if (old === index) return true;
  if (!store.bag.has(state.owner, index)) return false;
  if (old >= 0) {
    let room = capacity(store, state.owner, old);
    // Library removal takes from the highest matching slot first.
    for (let i = config.slots - 1; i >= 0; i--) {
      if (store.bag.slotItem(state.owner, i) !== index) continue;
      if (store.bag.slotCount(state.owner, i) === 1) room += config.items[old].stack ?? 1;
      break;
    }
    if (room < 1) {
      config.onInventoryFull?.(actor, store.bag.itemId(old), 1);
      return false;
    }
  }
  store.bag.remove(state.owner, index);
  if (old >= 0) store.bag.add(state.owner, old);
  state.equipment[position] = index;
  config.onItemRemoved?.(actor, item, 1);
  if (old >= 0) {
    const oldId = store.bag.itemId(old);
    config.onItemAdded?.(actor, oldId, 1);
    config.onItemUnequipped?.(actor, slot, oldId);
  }
  config.onItemEquipped?.(actor, slot, item);
  return true;
}

/**
 * Return equipment to the bag atomically; an empty slot succeeds without events.
 *
 * @param actor Owning actor.
 * @param slot Named equipment slot.
 * @returns Whether the item was returned or the slot was empty.
 * @example const returned = unequipItem(actor, 'hand');
 */
export function unequipItem(actor: ActorHandle, slot: string): boolean {
  if (!mutable(actor)) return false;
  const state = stateOf(actor),
    store = storeOf(actor),
    config = configOf(actor);
  const position = config.equipSlots.indexOf(slot);
  if (position < 0) return false;
  const item = state.equipment[position];
  if (item < 0) return true;
  const id = store.bag.itemId(item);
  if (capacity(store, state.owner, item) < 1) {
    config.onInventoryFull?.(actor, id, 1);
    return false;
  }
  store.bag.add(state.owner, item);
  state.equipment[position] = -1;
  config.onItemAdded?.(actor, id, 1);
  config.onItemUnequipped?.(actor, slot, id);
  return true;
}

/**
 * Read an equipment id, or undefined for empty, unknown slots or dead actors.
 *
 * @param actor Owning actor.
 * @param slot Named equipment slot.
 * @returns Equipped item id or undefined.
 * @example const weapon = equipped(actor, 'hand');
 */
export function equipped(actor: ActorHandle, slot: string): string | undefined {
  if (!actor.alive) return undefined;
  const state = stateOf(actor),
    position = configOf(actor).equipSlots.indexOf(slot);
  const item = state.equipment[position] ?? -1;
  return item < 0 ? undefined : storeOf(actor).bag.itemId(item);
}
