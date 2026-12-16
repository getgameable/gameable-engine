import type { GameContext } from '../../../defineGame';
import type { ActorHandle, ActorOther } from '../../types';
import { worldState } from './state';
/**
 * Named trigger transitions, dispatched by the actor runtime's overlap events.
 *
 * @example const handlers: TriggerHandlers = { enter: (other, ctx) => ctx.hud.set({ entered: true }) };
 */
export interface TriggerHandlers {
  /** Runs once on entry; actors need overlaps:true, players are watched automatically. */
  enter?: (other: ActorOther, ctx: GameContext) => void;
  /** Runs once on exit, including watched entity removal. */
  exit?: (other: ActorOther, ctx: GameContext) => void;
}
/**
 * Subscribe during init or a system to an instance name. Returns an unsubscribe function.
 * Registration belongs to the current guest; callbacks are code and are not snapshotted.
 *
 * @param ctx Current context.
 * @param name Trigger instance name.
 * @param handlers Entry and exit callbacks.
 * @returns Unsubscribe function.
 * @example onTrigger(ctx, 'gate', { enter: (other, c) => c.hud.set({ gate: true }) });
 */
export function onTrigger(ctx: GameContext, name: string, handlers: TriggerHandlers): () => void {
  const listeners = worldState(ctx).listeners;
  let list = listeners.get(name);
  if (!list) {
    list = [];
    listeners.set(name, list);
  }
  const slot = list.length;
  list.push(handlers);
  return () => {
    list[slot] = undefined;
  };
}
/**
 * Dispatch runtime overlap entry.
 *
 * @param self Trigger actor.
 * @param other Entering entity or actor.
 * @param ctx Current context.
 * @example triggerEnter(self, other, ctx);
 */
export function triggerEnter(self: ActorHandle, other: ActorOther, ctx: GameContext): void {
  const list = worldState(ctx).listeners.get(self.name);
  if (list) for (let i = 0, n = list.length; i < n; i++) list[i]?.enter?.(other, ctx);
}
/**
 * Dispatch runtime overlap exit.
 *
 * @param self Trigger actor.
 * @param other Leaving entity or actor.
 * @param ctx Current context.
 * @example triggerExit(self, other, ctx);
 */
export function triggerExit(self: ActorHandle, other: ActorOther, ctx: GameContext): void {
  const list = worldState(ctx).listeners.get(self.name);
  if (list) for (let i = 0, n = list.length; i < n; i++) list[i]?.exit?.(other, ctx);
}
