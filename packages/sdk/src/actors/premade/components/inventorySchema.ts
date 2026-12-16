import type { Inventory } from '../../../gameplay/inventory';
import type { ActorComponent } from '../../components';
import type { ActorHandle } from '../../types';

/**
 * Bag schema and synchronous notifications. Amounts count bag items, excluding equipment.
 * Identical schemas share storage. Callbacks observe committed state.
 *
 * @example const options: InventoryComponentOptions = { slots: 4, items: [{ id: 'key' }] };
 */
export interface InventoryComponentOptions {
  /**
   * Positive number of bag slots per actor.
   */
  slots: number;
  /**
   * Unique ids, per-slot stack limits (default one), and optional allowed equipment slot.
   */
  items: readonly { id: string; stack?: number; equipSlot?: string }[];
  /**
   * Unique equipment slot names; defaults to none.
   */
  equipSlots?: readonly string[];
  /**
   * Once per successful insertion, with the amount inserted.
   */
  onItemAdded?: (actor: ActorHandle, item: string, amount: number) => void;
  /**
   * Once per successful removal, with the amount removed.
   */
  onItemRemoved?: (actor: ActorHandle, item: string, amount: number) => void;
  /**
   * Once after equipping, with the equipment slot and item id.
   */
  onItemEquipped?: (actor: ActorHandle, slot: string, item: string) => void;
  /**
   * Once after unequipping or replacing equipment.
   */
  onItemUnequipped?: (actor: ActorHandle, slot: string, item: string) => void;
  /**
   * Once when an insertion cannot fit, with its overflow; failed atomic operations keep all items.
   */
  onInventoryFull?: (actor: ActorHandle, item: string, overflow: number) => void;
}
/**
 * Canonical declaration schema.
 *
 * @example const config: Config = { slots: 1, items: [], equipSlots: [], signature: "[1,[],[]]" };
 */
export interface Config extends InventoryComponentOptions {
  equipSlots: readonly string[];
  signature: string;
}
/**
 * Saved actor inventory state.
 *
 * @example const state: BagState = { inventoryComponent: true, owner: 0, equipment: [] };
 */
export interface BagState {
  inventoryComponent: true;
  owner: number;
  equipment: number[];
}
/**
 * Shared bag and owner allocation.
 *
 * @example const store: Store = initialize(config);
 */
export interface Store {
  bag: Inventory;
  config: Config;
  owners: Uint8Array;
}
/**
 * Component declarations and their callbacks.
 *
 * @example configs.get(component);
 */
export const configs = new WeakMap<ActorComponent, Config>();
// ActorState identity changes on reset, even when the guest runtime object is reused.
/**
 * Libraries keyed by actor runtime identity.
 *
 * @example stores.get(actorState());
 */
export const stores = new WeakMap<object, Map<string, Store>>();
/**
 * Declared schemas available during restore.
 *
 * @example schemas.get(config.signature);
 */
export const schemas = new Map<string, Config>();
/**
 * Reusable missing inventory error.
 *
 * @example throw unavailable;
 */
export const unavailable = new Error('Actor has no live inventory component in this runtime');
/**
 * Reusable schema validation error.
 *
 * @example throw invalid;
 */
export const invalid = new Error('Invalid inventory component schema or equipment slot');
