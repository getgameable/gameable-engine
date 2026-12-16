import type { GameSpec } from './defineGame';
import { requireRuntime, type RuntimeState } from './state';

interface Budget {
  perStep: number;
  actors: number;
  spawns: number;
  live: number;
  warned: boolean;
  entities: Set<number>;
}
const budgets = new WeakMap<RuntimeState, Budget>();

/**
 * Configure guest-owned spawn limits at init.
 *
 * @param limits Game declaration overrides.
 * @returns The guest-owned accounting record.
 * @example resetSpawnBudget({ spawnsPerStep: 64 });
 */
export function resetSpawnBudget(limits?: GameSpec['limits']): Budget {
  const b: Budget = {
    perStep: limits?.spawnsPerStep ?? 64,
    actors: limits?.actors ?? 2048,
    spawns: 0,
    live: 0,
    warned: false,
    entities: new Set(),
  };
  budgets.set(requireRuntime(), b);
  return b;
}
/**
 * Resolve accounting for the active guest.
 *
 * @returns The current accounting record.
 */
function budget(): Budget {
  const rt = requireRuntime();
  return budgets.get(rt) ?? resetSpawnBudget();
}
/**
 * Reset the step allowance, including when the host repeats a frame number.
 *
 * @example beginSpawnStep();
 */
export function beginSpawnStep(): void {
  const b = budget();
  b.spawns = 0;
  b.warned = false;
}
/**
 * Reserve one actor or standalone prefab before allocating.
 *
 * @returns Whether the attempt reserved a live slot.
 * @example if (!reserveSpawn()) return null;
 */
export function reserveSpawn(): boolean {
  const b = budget();
  if (b.spawns >= b.perStep || b.live >= b.actors) {
    if (!b.warned) {
      b.warned = true;
      requireRuntime().host.log(
        'warn',
        `GAMEABLE_SPAWN_LIMIT: ${String(b.spawns)} spawns this step / ${String(b.live)} live actors; extra spawns were skipped`,
      );
    }
    return false;
  }
  b.spawns++;
  b.live++;
  return true;
}
/**
 * Associate a reservation with its root entity.
 *
 * @param entity Reserved root entity.
 * @example bindSpawn(entity);
 */
export function bindSpawn(entity: number): void {
  budget().entities.add(entity);
}
/**
 * Release an unbound failed reservation. Attempts still count this step.
 *
 * @example cancelSpawn();
 */
export function cancelSpawn(): void {
  budget().live--;
}
/**
 * Release a live actor or prefab slot on despawn.
 *
 * @param entity Entity being removed.
 * @example releaseSpawn(entity);
 */
export function releaseSpawn(entity: number): void {
  const b = budget();
  if (b.entities.delete(entity)) b.live--;
}

/**
 * Saved accounting for replay and save-game parity.
 *
 * @returns Serializable counters and root identities.
 * @example const saved = saveSpawnBudget();
 */
export function saveSpawnBudget(): { spawns: number; entities: number[]; warned: boolean } {
  const b = budget();
  return { spawns: b.spawns, entities: [...b.entities], warned: b.warned };
}
/**
 * Restore accounting without consuming the current step's allowance.
 *
 * @param saved Previously saved accounting, when available.
 * @example restoreSpawnBudget(saved);
 */
export function restoreSpawnBudget(saved?: ReturnType<typeof saveSpawnBudget>): void {
  const b = budget();
  b.entities.clear();
  for (const entity of saved?.entities ?? []) b.entities.add(entity);
  b.live = b.entities.size;
  b.spawns = saved?.spawns ?? 0;
  b.warned = saved?.warned ?? false;
}
