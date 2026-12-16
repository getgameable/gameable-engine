import { requireRuntime } from '../../../../state';
import type { GameContext } from '../../../../defineGame';
import type { ActorHandle } from '../../../types';
import { actors } from '../../../query';
import { afterActorSteps } from '../../../stepHooks';
import { PlayerStart } from '../../world/PlayerStart';
import { TargetPoint } from '../../world/TargetPoint';
import type { LevelDoorProps } from './LevelDoor';
import { arriveAtLevelStart } from './levelArrival';

interface TravelState {
  used: boolean;
  pending: boolean;
  who: number;
}

/**
 * Accept one crossing, retaining the request in serializable actor state.
 *
 * @param self Traveling door.
 * @param who Crossing player entity.
 * @param ctx Current context.
 * @example queueLevelTravel(self, who, ctx);
 */
export function queueLevelTravel(
  self: ActorHandle<LevelDoorProps>,
  who: number,
  ctx: GameContext,
): void {
  const state = self.state.levelTravel as TravelState;
  if (state.used || ctx.net.role === 'client') return;
  const all = actors.all();
  for (let i = 0; i < all.length; i++)
    if ((all[i].state.levelTravel as TravelState | undefined)?.pending) return;
  state.used = true;
  state.pending = true;
  state.who = who;
  self.class.spec.onTravel?.(self, who, ctx);
}

/**
 * Load only after the actor iterator and destruction queue have finished.
 *
 * @param ctx Current context.
 */
function flushLevelTravel(ctx: GameContext): void {
  if (ctx.net.role === 'client') return;
  const all = actors.all();
  for (let i = 0; i < all.length; i++) {
    const self = all[i] as ActorHandle<LevelDoorProps>;
    const state = self.state.levelTravel as TravelState | undefined;
    if (!state?.pending) continue;
    state.pending = false;
    // The load destroys self. Copy everything needed before making that call.
    const level = self.props.toLevel,
      name = self.props.toPlayerStart,
      party = self.props.travel === 'party',
      who = state.who;
    if (!level) return;
    let placed;
    try {
      placed = ctx.levels.load(ctx, level, { arrival: name || true });
    } catch (error) {
      state.used = false;
      requireRuntime().host.log(
        'warn',
        `GAMEABLE_TRAVEL_FAILED: ${self.name || self.class.name} -> ${level}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return;
    }
    let start: ActorHandle | undefined;
    if (name) {
      start = Object.hasOwn(placed.named, name) ? placed.named[name] : undefined;
      if (start?.class !== PlayerStart && start?.class !== TargetPoint)
        throw new Error(`LevelDoor arrival "${name}" must name a PlayerStart or TargetPoint`);
    } else {
      for (let j = 0; j < placed.actors.length; j++)
        if (placed.actors[j].class === PlayerStart) {
          start = placed.actors[j];
          break;
        }
    }
    if (!start) throw new Error('LevelDoor destination has no PlayerStart');
    if (!party) arriveAtLevelStart(ctx, who, start);
    else {
      let index = 0;
      if (ctx.player) arriveAtLevelStart(ctx, ctx.player, start, index++);
      const players = ctx.players.list;
      for (let j = 0; j < players.length; j++)
        if (players[j].entity && players[j].entity !== ctx.player)
          arriveAtLevelStart(ctx, players[j].entity, start, index++);
    }
    return;
  }
}
afterActorSteps.push(flushLevelTravel);
