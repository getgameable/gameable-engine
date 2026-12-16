import type { GameContext } from '../defineGame';
import { formatGuestError } from '../guest/parts';
import { requireRuntime } from '../state';
import type { AnyActor } from './state';

/**
 * Invoke one actor callback without allocating a closure on the tick path.
 *
 * @param actor Live actor record.
 * @param ctx Current context.
 * @param callback Lifecycle hook or component step.
 * @param key Component name for a step.
 * @example guardActorCallback(actor, ctx, 'tick');
 */
export function guardActorCallback(
  actor: AnyActor,
  ctx: GameContext,
  callback: 'beginPlay' | 'tick' | 'clientTick' | 'step',
  key = '',
): void {
  try {
    if (callback === 'step') actor.class.spec.components[key].step?.(actor, ctx, key);
    else actor.class.spec[callback]?.(actor, ctx);
  } catch (err) {
    actor.threwThisTick = true;
    const label = callback === 'step' ? `component ${key} step` : callback;
    requireRuntime().host.log(
      'error',
      `actor ${actor.class.name} "${actor.name || String(actor.id)}" (entity ${String(actor.entity)}) ${label} threw: ${formatGuestError(err)}`,
    );
  }
}

/**
 * Count failing ticks once per actor, including beginPlay and component failures.
 *
 * @param actor Live actor record.
 * @example finishActorTick(actor);
 */
export function finishActorTick(actor: AnyActor): void {
  actor.consecutiveThrowingTicks = actor.threwThisTick ? actor.consecutiveThrowingTicks + 1 : 0;
  if (actor.consecutiveThrowingTicks !== 8) return;
  actor.quarantined = true;
  requireRuntime().host.log(
    'error',
    `GAMEABLE_ACTOR_QUARANTINED ${actor.class.name} "${actor.name || String(actor.id)}" (entity ${String(actor.entity)}): threw 8 ticks in a row; it no longer ticks`,
  );
}
