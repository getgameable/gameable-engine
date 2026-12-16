import type { GameContext } from '../../../defineGame';
import type { ActorHandle } from '../../types';
import { actors } from '../../query';
import { actorClass } from '../../registry';
import { spawnActor } from '../../spawn';
import { destroyActor } from '../../lifecycle';
import { possess, setSeat, unPossess } from '../../framework/possession';
import { hooksByClass, modeData } from './data';
import type { GameModeProps } from './types';

const ORIGIN = Object.freeze({ x: 0, y: 0, z: 0 });

/**
 * Log in new seats and remove departed seats in deterministic order.
 *
 * @param self
 * @param ctx
 * @example syncLogins(mode, ctx);
 */
export function syncLogins(self: ActorHandle<GameModeProps>, ctx: GameContext): void {
  const seats = modeData(self).seats;
  for (let i = 0; i < seats.length;) {
    if (ctx.net.role === 'solo' || ctx.players.get(seats[i].seat)) i++;
    else logout(self, ctx, i);
  }
  if (ctx.net.role === 'solo') login(self, ctx, 0, '', ctx.player);
  else
    for (let i = 0; i < ctx.players.list.length; i++) {
      const player = ctx.players.list[i];
      login(self, ctx, player.id, player.name, player.entity);
    }
}
/**
 * Spawn a state and controller, then possess the body supplied by the engine.
 *
 * @param self Mode.
 * @param ctx Context.
 * @param seat Seat id.
 * @param name Player display name.
 * @param pawn Existing body, possibly zero before a body is available.
 */
function login(
  self: ActorHandle<GameModeProps>,
  ctx: GameContext,
  seat: number,
  name: string,
  pawn: number,
): void {
  const data = modeData(self);
  for (let i = 0; i < data.seats.length; i++) if (data.seats[i].seat === seat) return;
  const stateClass = actorClass(self.props.playerStateClass);
  const controllerClass = actorClass(self.props.playerControllerClass);
  if (!stateClass || !controllerClass) throw new Error('Unknown GameMode player framework class');
  const playerState = spawnActor(ctx, stateClass, {
    position: ORIGIN,
    props: { playerName: name, seat },
    owner: self,
  });
  const controller = spawnActor(ctx, controllerClass, { position: ORIGIN, owner: self });
  setSeat(controller, seat);
  data.seats.push({
    seat,
    controller: controller.entity,
    playerState: playerState.entity,
    pawn,
    dead: false,
    respawn: -1,
  });
  if (pawn) possess(ctx, controller, pawn);
  hooksByClass.get(self.class)?.onPostLogin?.(self, controller, ctx);
}
/**
 * Release one login, invoking the user hook while its state still exists.
 *
 * @param self
 * @param ctx
 * @param index
 * @example logout(mode, ctx, 0);
 */
export function logout(self: ActorHandle<GameModeProps>, ctx: GameContext, index: number): void {
  const seats = modeData(self).seats,
    row = seats[index];
  const controller = actors.of(row.controller),
    playerState = actors.of(row.playerState);
  if (controller) {
    hooksByClass.get(self.class)?.onLogout?.(self, controller, ctx);
    unPossess(ctx, controller);
    destroyActor(ctx, controller);
  }
  if (playerState) destroyActor(ctx, playerState);
  seats.splice(index, 1);
}
