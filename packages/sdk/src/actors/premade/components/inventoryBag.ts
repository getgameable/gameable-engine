import type { ActorHandle } from '../../types';
import { mutable, stateOf, storeOf, configOf } from './inventoryRuntime';

/**
 * Add to existing stacks then empty slots; return overflow (all on clients or dead actors).
 *
 * @param actor Owning actor.
 * @param item Catalog id.
 * @param amount Nonnegative safe integer; defaults to one.
 * @returns Uninserted amount.
 * @example const overflow = addItem(actor, 'coin', 5);
 */
export function addItem(actor: ActorHandle, item: string, amount = 1): number {
  if (!mutable(actor)) return amount;
  const state = stateOf(actor),
    store = storeOf(actor),
    config = configOf(actor);
  const overflow = store.bag.add(state.owner, item, amount);
  if (amount > overflow) config.onItemAdded?.(actor, item, amount - overflow);
  if (overflow > 0) config.onInventoryFull?.(actor, item, overflow);
  return overflow;
}

/**
 * Remove atomically from highest bag slots; equipment is excluded.
 *
 * @param actor Owning actor.
 * @param item Catalog id.
 * @param amount Nonnegative safe integer; defaults to one.
 * @returns Whether the entire amount was removed.
 * @example const removed = removeItem(actor, 'coin', 2);
 */
export function removeItem(actor: ActorHandle, item: string, amount = 1): boolean {
  if (!mutable(actor)) return false;
  const success = storeOf(actor).bag.remove(stateOf(actor).owner, item, amount);
  if (success && amount > 0) configOf(actor).onItemRemoved?.(actor, item, amount);
  return success;
}

/**
 * Count bag items, excluding equipment; dead actors hold zero.
 *
 * @param actor Owning actor.
 * @param item Catalog id.
 * @returns Total held in the bag.
 * @example const coins = countItem(actor, 'coin');
 */
export function countItem(actor: ActorHandle, item: string): number {
  return actor.alive ? storeOf(actor).bag.count(stateOf(actor).owner, item) : 0;
}

/**
 * Test bag contents, excluding equipment.
 *
 * @param actor Owning actor.
 * @param item Catalog id.
 * @param amount Nonnegative safe integer; defaults to one.
 * @returns Whether the bag holds the requested amount.
 * @example if (hasItem(actor, 'key')) actor.state.unlocked = true;
 */
export function hasItem(actor: ActorHandle, item: string, amount = 1): boolean {
  return actor.alive && storeOf(actor).bag.has(stateOf(actor).owner, item, amount);
}

/**
 * Merge matching stacks or swap bag slots; emits no item events.
 *
 * @param actor Owning actor.
 * @param from Source bag slot.
 * @param to Destination bag slot.
 * @example moveItem(actor, 0, 1);
 */
export function moveItem(actor: ActorHandle, from: number, to: number): void {
  if (mutable(actor)) storeOf(actor).bag.move(stateOf(actor).owner, from, to);
}
