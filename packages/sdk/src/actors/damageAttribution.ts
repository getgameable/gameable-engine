/**
 * Who last hurt an entity: the `instigator` of the last `applyDamage` that removed health
 * (tracked as the damage instigator). A game mode reads it to credit a kill. Kept per
 * entity until the entity is removed, and saved with the game.
 */
import { entityRemoving } from '../gameplay/hooks';
import { registerGameplayPart } from '../gameplay/registry';
import type { GameplayPart } from '../gameplay/steps';

const instigators = new Map<number, number>();

/**
 * Record a hit that removed health.
 *
 * @param entity The entity that was hurt.
 * @param instigator The instigator's entity, or 0 for none.
 */
export function noteDamage(entity: number, instigator: number): void {
  if (!cleaning) {
    // Registered on first use, so a game that never deals damage adds no removal hook.
    entityRemoving.push(forget);
    cleaning = true;
  }
  if (instigator === 0) instigators.delete(entity);
  else instigators.set(entity, instigator);
}

/**
 * @param entity An entity.
 * @returns The instigator entity of the last hit that removed its health, or 0.
 * @example const killer = lastDamageInstigator(pawn);
 */
export function lastDamageInstigator(entity: number): number {
  return instigators.get(entity) ?? 0;
}

let cleaning = false;

/**
 * Forget an entity that is being removed, as a victim and as an instigator.
 *
 * @param _world The ECS world.
 * @param entity The removed entity.
 */
function forget(_world: object, entity: number): void {
  instigators.delete(entity);
  for (const [victim, by] of instigators) if (by === entity) instigators.delete(victim);
}

const part: GameplayPart = {
  reset() {
    instigators.clear();
  },
  snapshot() {
    return instigators.size === 0 ? null : [...instigators];
  },
  restore(value) {
    instigators.clear();
    if (Array.isArray(value))
      for (const [victim, by] of value as [number, number][]) instigators.set(victim, by);
  },
};
registerGameplayPart('damageAttribution', part);
