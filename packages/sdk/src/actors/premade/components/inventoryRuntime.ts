import { getMaxEntities } from '../../../ecs';
import { createInventory } from '../../../gameplay/inventory';
import { requireRuntime } from '../../../state';
import { actorState, registerActorPart } from '../../state';
import type { ActorHandle } from '../../types';
import {
  configs,
  stores,
  schemas,
  unavailable,
  invalid,
  type Config,
  type BagState,
  type Store,
} from './inventorySchema';

/**
 * @param actor Owning actor.
 * @returns Whether mutations are permitted.
 * @example mutable(actor);
 */
export function mutable(actor: ActorHandle): boolean {
  return actor.alive && requireRuntime().net.role !== 'client';
}
/**
 * @param actor Owning actor.
 * @returns The declared inventory callbacks and schema.
 * @example configOf(actor);
 */
export function configOf(actor: ActorHandle): Config {
  for (let i = 0; i < actor.class.order.length; i++) {
    const config = configs.get(actor.class.spec.components[actor.class.order[i]]);
    if (config) return config;
  }
  throw unavailable;
}
/**
 * @param actor Owning actor.
 * @returns The actor's serialized inventory state.
 * @example stateOf(actor);
 */
export function stateOf(actor: ActorHandle): BagState {
  const runtime = actorState();
  if (runtime.byEntity.get(actor.entity) !== actor) throw unavailable;
  for (let i = 0; i < actor.class.order.length; i++) {
    const name = actor.class.order[i];
    if (configs.has(actor.class.spec.components[name])) {
      const state = actor.state[name] as BagState | undefined;
      if (state?.inventoryComponent) return state;
    }
  }
  throw unavailable;
}
/**
 * @param actor Inventory actor.
 * @returns The current runtime's bag for the actor's schema.
 * @example storeOf(actor);
 */
export function storeOf(actor: ActorHandle): Store {
  const store = stores.get(actorState())?.get(configOf(actor).signature);
  if (!store) throw unavailable;
  return store;
}
/**
 * Count available space without mutating bag slots.
 *
 * @param store Shared storage.
 * @param owner Owner index.
 * @param item Item index.
 * @returns Free capacity.
 * @example capacity(store, 0, 0);
 */
export function capacity(store: Store, owner: number, item: number): number {
  let room = 0;
  const stack = store.config.items[item].stack ?? 1;
  for (let i = 0; i < store.config.slots; i++) {
    const held = store.bag.slotItem(owner, i);
    if (held === -1) room += stack;
    else if (held === item) room += stack - store.bag.slotCount(owner, i);
  }
  return room;
}
/**
 * @param config Declaration schema.
 * @returns Shared storage, allocated only during creation.
 * @example initialize(config);
 */
export function initialize(config: Config): Store {
  const runtime = actorState();
  let libraries = stores.get(runtime);
  if (libraries) {
    const existing = libraries.get(config.signature);
    if (existing) return existing;
  } else {
    libraries = new Map<string, Store>();
    stores.set(runtime, libraries);
    registerLibraries(libraries);
  }
  const store: Store = {
    config,
    bag: createInventory({ owners: getMaxEntities(), slots: config.slots, items: config.items }),
    owners: new Uint8Array(getMaxEntities()),
  };
  libraries.set(config.signature, store);
  return store;
}
/**
 * Register one lifecycle part covering every schema, including schemas first used after a save.
 *
 * @param libraries Current runtime's schema libraries.
 */
function registerLibraries(libraries: Map<string, Store>): void {
  const runtime = actorState();
  registerActorPart('inventory-component', {
    reset() {
      for (const store of libraries.values()) {
        store.bag.reset();
        store.owners.fill(0);
      }
    },
    snapshot() {
      return Array.from(libraries, ([signature, store]) => ({
        signature,
        bag: store.bag.snapshot(),
      }));
    },
    restore(value) {
      if (!Array.isArray(value)) throw invalid;
      for (const store of libraries.values()) {
        store.bag.reset();
        store.owners.fill(0);
      }
      const restored = new Set<string>();
      for (const entry of value as { signature: string; bag: unknown }[]) {
        const config = schemas.get(entry.signature);
        if (!config || restored.has(entry.signature)) throw invalid;
        restored.add(entry.signature);
        initialize(config).bag.restore(entry.bag);
      }
      for (const actor of runtime.list) {
        for (const name of actor.class.order) {
          const config = configs.get(actor.class.spec.components[name]);
          if (!config) continue;
          const store = libraries.get(config.signature);
          if (!store || !restored.has(config.signature)) throw invalid;
          const state = actor.state[name] as BagState | undefined;
          if (
            !state?.inventoryComponent ||
            !Number.isInteger(state.owner) ||
            state.owner < 0 ||
            state.owner >= store.owners.length ||
            store.owners[state.owner] ||
            state.equipment.length !== config.equipSlots.length
          )
            throw invalid;
          for (let i = 0; i < state.equipment.length; i++) {
            const item = state.equipment[i];
            if (
              !Number.isInteger(item) ||
              item < -1 ||
              item >= config.items.length ||
              (item >= 0 && config.items[item].equipSlot !== config.equipSlots[i])
            )
              throw invalid;
          }
          store.owners[state.owner] = 1;
        }
      }
    },
  });
}
