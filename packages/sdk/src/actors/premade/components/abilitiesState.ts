import type { GameContext } from '../../../defineGame';
import { requireRuntime } from '../../../state';
import type { ActorComponent } from '../../components';
import { actorState } from '../../state';
import type { ActorHandle } from '../../types';
import type { AbilitiesOptions, State } from './abilitiesTypes';
/**
 * Shared ability system settings.
 *
 * @internal
 * @example settings.set(component, options);
 */
export const settings = new WeakMap<ActorComponent, AbilitiesOptions>();
/**
 * Shared ability system contexts.
 *
 * @internal
 * @example contexts.set(actorState(), ctx);
 */
export const contexts = new WeakMap<object, GameContext>();
/**
 * Shared ability system invalid.
 *
 * @internal
 * @example throw invalid;
 */
export const invalid = new Error('Invalid ability system definition or capacity');

/**
 * Find the first ability component without allocating temporary lists.
 *
 * @param actor Owning actor handle.
 * @returns The first ability component state.
 * @internal
 * @example const saved = state(hero);
 */
export function state(actor: ActorHandle): State {
  for (let i = 0; i < actor.class.order.length; i++) {
    const value = actor.state[actor.class.order[i]] as State | undefined;
    if (value?.abilitiesComponent) return value;
  }
  throw new Error('Actor has no ability system');
}

/**
 * Resolve callbacks from the component declaration.
 *
 * @param actor Owning actor handle.
 * @returns The owning component callbacks.
 * @internal
 * @example const options = config(hero);
 */
export function config(actor: ActorHandle): AbilitiesOptions {
  for (let i = 0; i < actor.class.order.length; i++) {
    const found = settings.get(actor.class.spec.components[actor.class.order[i]]);
    if (found) return found;
  }
  throw invalid;
}

/**
 * Only living authority actors may mutate state.
 *
 * @param actor Owning actor handle.
 * @returns Whether authority mutation is permitted.
 * @internal
 * @example const canWrite = writable(hero);
 */
export function writable(actor: ActorHandle): boolean {
  return actor.alive && requireRuntime().net.role !== 'client';
}

/**
 * Read the current runtime's stable context captured by component creation.
 *
 * @returns The runtime context captured by this component.
 * @internal
 * @example const ctx = requireRuntimeContext();
 */
export function requireRuntimeContext(): GameContext {
  const ctx = contexts.get(actorState());
  if (!ctx) throw invalid;
  return ctx;
}
