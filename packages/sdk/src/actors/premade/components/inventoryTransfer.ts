import type { ActorHandle } from '../../types';
import { mutable, stateOf, storeOf, configOf, capacity } from './inventoryRuntime';

/**
 * Transfer all requested items or none; both bags commit before notifications.
 * Across schemas, match items by id and use the destination stack limits.
 * A missing destination id or insufficient space fails without changing either bag.
 *
 * @param from Source actor.
 * @param to Destination actor.
 * @param item Catalog id.
 * @param amount Nonnegative safe integer.
 * @returns Whether the entire transfer succeeded.
 * @example const transferred = transferItem(chest, player, 'coin', 5);
 */
export function transferItem(
  from: ActorHandle,
  to: ActorHandle,
  item: string,
  amount: number,
): boolean {
  if (!mutable(from) || !mutable(to)) return false;
  const store = storeOf(from),
    destination = storeOf(to),
    source = stateOf(from),
    target = stateOf(to);
  let success: boolean;
  if (store === destination) {
    success = store.bag.transfer(source.owner, target.owner, item, amount);
  } else {
    // Validate amount and source id before checking destination compatibility.
    if (!store.bag.has(source.owner, item, amount)) return false;
    let index = -1;
    for (let i = 0; i < destination.config.items.length; i++) {
      if (destination.config.items[i].id === item) {
        index = i;
        break;
      }
    }
    if (index < 0) return false;
    const room = capacity(destination, target.owner, index);
    if (room < amount) {
      configOf(to).onInventoryFull?.(to, item, amount - room);
      return false;
    }
    store.bag.remove(source.owner, item, amount);
    const overflow = destination.bag.add(target.owner, index, amount);
    success = overflow === 0;
    // Libraries have no callbacks; preflight guarantees room. Keep a defensive rollback.
    if (!success) {
      destination.bag.remove(target.owner, index, amount - overflow);
      store.bag.add(source.owner, item, amount);
    }
  }
  if (from === to || amount === 0) return success;
  if (success) {
    configOf(from).onItemRemoved?.(from, item, amount);
    configOf(to).onItemAdded?.(to, item, amount);
  } else if (store === destination && store.bag.has(source.owner, item, amount)) {
    const index = store.bag.item(item);
    configOf(to).onInventoryFull?.(to, item, amount - capacity(store, target.owner, index));
  }
  return success;
}
