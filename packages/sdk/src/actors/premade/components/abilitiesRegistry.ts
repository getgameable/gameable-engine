import { getActiveRuntime } from '../../../state';
import { actorState } from '../../state';
import type { AbilityDefinition, EffectDefinition } from './abilitiesTypes';
import { invalid } from './abilitiesState';
const declarations = {
  effects: new Map<string, EffectDefinition>(),
  abilities: new Map<string, AbilityDefinition>(),
};
let registries = new WeakMap<
  object,
  { effects: Map<string, EffectDefinition>; abilities: Map<string, AbilityDefinition> }
>();

/**
 * Resolve definitions owned by the current actor runtime.
 *
 * @returns The current runtime definition tables.
 * @internal
 * @example const definitions = registry();
 */
export function registry() {
  if (!getActiveRuntime()) return declarations;
  const owner = actorState();
  let result = registries.get(owner);
  if (!result) {
    result = { effects: new Map(declarations.effects), abilities: new Map(declarations.abilities) };
    registries.set(owner, result);
  }
  return result;
}

/**
 * Clear module declarations and runtime definition caches for isolated tests.
 * Existing active slots keep their serialized definitions until expiry.
 *
 * @example resetAbilitiesRegistry();
 */
export function resetAbilitiesRegistry(): void {
  declarations.effects.clear();
  declarations.abilities.clear();
  registries = new WeakMap();
}

/**
 * Register a unique effect. Init-time definitions reset with the actor runtime;
 * module-scope declarations seed each fresh runtime, like actor classes.
 *
 * @param definition Effect settings; stack uses independent lifetimes, refresh restarts one lifetime.
 * @example defineEffect({ id: 'armor', duration: 'infinite', modifiers: [] });
 */
export function defineEffect(definition: EffectDefinition): void {
  if (
    !definition.id ||
    (typeof definition.duration === 'number' &&
      (!Number.isFinite(definition.duration) || definition.duration < 0)) ||
    (definition.period !== undefined &&
      (!Number.isFinite(definition.period) ||
        definition.period <= 0 ||
        definition.duration === 'instant')) ||
    (definition.maxStacks !== undefined &&
      (!Number.isSafeInteger(definition.maxStacks) || definition.maxStacks < 1))
  )
    throw invalid;
  for (const modifier of definition.modifiers)
    if (
      !modifier.attribute ||
      !Number.isFinite(modifier.magnitude) ||
      !['add', 'multiply', 'override'].includes(modifier.op)
    )
      throw invalid;
  const entries = registry().effects;
  if (entries.has(definition.id)) throw invalid;
  entries.set(definition.id, JSON.parse(JSON.stringify(definition)) as typeof definition);
}

/**
 * Register a unique ability at module scope or during init.
 *
 * @param definition Cost, tags and simulated-second timers.
 * @example defineAbility({ id: 'jump', cooldown: 0, cost: { attribute: 'energy', amount: 1 } });
 */
export function defineAbility(definition: AbilityDefinition): void {
  if (
    !definition.id ||
    !Number.isFinite(definition.cooldown) ||
    definition.cooldown < 0 ||
    !Number.isFinite(definition.cost.amount) ||
    definition.cost.amount < 0 ||
    !definition.cost.attribute ||
    (definition.duration !== undefined &&
      (!Number.isFinite(definition.duration) || definition.duration < 0))
  )
    throw invalid;
  const entries = registry().abilities;
  if (entries.has(definition.id)) throw invalid;
  entries.set(definition.id, JSON.parse(JSON.stringify(definition)) as typeof definition);
}
