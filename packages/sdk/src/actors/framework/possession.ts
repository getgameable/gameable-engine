/**
 * Who drives which pawn: a controller and pawn link with possession hooks. A controller is any actor. Possession lives in the controller's own
 * `state` (`seat`, `pawn`), so actor snapshots carry it and nothing else is saved. A controller
 * with a seat (a player's) also moves that player's control: the room's `PlayerHandle`, or the
 * solo player.
 */
import { seatAssignedHooks } from '../stepHooks';
import type { GameContext } from '../../defineGame';
import { requireRuntime } from '../../state';
import { actors } from '../query';
import { actorState } from '../state';
import type { ActorHandle } from '../types';

/** The seat of a controller that belongs to no player (an AI controller). */
export const NO_SEAT = -1;

/** A player's input, read like `ctx.input`. */
export type PawnInput = GameContext['input'];

/**
 * @param controller A controller actor.
 * @returns Its player's seat, or {@link NO_SEAT} for an AI controller.
 * @example const seat = seatOf(controller);
 */
export function seatOf(controller: ActorHandle): number {
  const seat = controller.state.seat;
  return typeof seat === 'number' ? seat : NO_SEAT;
}

/**
 * Give a controller a player's seat; a PlayerController gets one at login.
 *
 * @param controller A controller actor.
 * @param seat The player's seat (0 in a single-player game).
 * @example setSeat(controller, player.id);
 */
export function setSeat(controller: ActorHandle, seat: number): void {
  controller.state.seat = seat;
  for (let i = 0; i < seatAssignedHooks.length; i++) seatAssignedHooks[i](controller);
}

/**
 * @param controller A controller actor.
 * @returns The entity it possesses, or 0.
 * @example const pawn = pawnOf(controller);
 */
export function pawnOf(controller: ActorHandle): number {
  const pawn = controller.state.pawn;
  return typeof pawn === 'number' ? pawn : 0;
}

/**
 * @param pawn A pawn: its entity or its actor.
 * @returns The living controller that possesses it, or null.
 * @example const controller = controllerOf(self);
 */
export function controllerOf(pawn: number | ActorHandle): ActorHandle | null {
  const entity = typeof pawn === 'number' ? pawn : pawn.entity;
  if (entity === 0) return null;
  const state = actorState(false);
  if (!state) return null;
  for (let i = 0; i < state.list.length; i++) {
    const actor = state.list[i];
    if (actor.alive && pawnOf(actor) === entity) return actor;
  }
  return null;
}

/**
 * Make a controller drive a pawn. Any pawn it drove, and any controller that drove this pawn,
 * let go first. A player's controller moves that player's control to the pawn.
 *
 * @param ctx The game context.
 * @param controller The controller actor.
 * @param pawn The pawn: an entity (a `definition.player` body works) or an actor.
 * @example possess(ctx, controller, spawnActor(ctx, FlyingPawn, { position }));
 */
export function possess(
  ctx: GameContext,
  controller: ActorHandle,
  pawn: number | ActorHandle,
): void {
  const entity = typeof pawn === 'number' ? pawn : pawn.entity;
  if (pawnOf(controller) === entity) return;
  const previous = controllerOf(entity);
  if (previous) unPossess(ctx, previous);
  unPossess(ctx, controller);
  controller.state.pawn = entity;
  drivePlayer(ctx, seatOf(controller), entity);
  controller.class.spec.onPossess?.(controller, entity, ctx);
  const actor = actors.of(entity);
  if (actor && actor.entity === entity) actor.class.spec.possessedBy?.(actor, controller, ctx);
}

/**
 * Make a controller let its pawn go. Its player then controls nothing until the next possess.
 *
 * @param ctx The game context.
 * @param controller The controller actor.
 * @example unPossess(ctx, controller);
 */
export function unPossess(ctx: GameContext, controller: ActorHandle): void {
  const entity = pawnOf(controller);
  if (entity === 0) return;
  controller.state.pawn = 0;
  drivePlayer(ctx, seatOf(controller), 0);
  controller.class.spec.onUnPossess?.(controller, entity, ctx);
  const actor = actors.of(entity);
  if (actor && actor.entity === entity) actor.class.spec.unPossessed?.(actor, controller, ctx);
}

/**
 * The input that drives a pawn: its player's, or null for an AI's pawn or no controller.
 *
 * @param ctx The game context.
 * @param pawn The pawn.
 * @returns The player's input, read like `ctx.input`, or null.
 * @example const move = inputFor(ctx, self)?.axis('move');
 */
export function inputFor(ctx: GameContext, pawn: number | ActorHandle): PawnInput | null {
  const controller = controllerOf(pawn);
  if (!controller) return null;
  const seat = seatOf(controller);
  if (seat === NO_SEAT) return null;
  if (ctx.net.role === 'solo') return seat === 0 ? ctx.input : null;
  return ctx.players.get(seat)?.input ?? null;
}

/**
 * Move a player's control to an entity (0 for none). AI controllers drive nobody's control.
 *
 * @param ctx The game context.
 * @param seat The controller's seat.
 * @param entity The entity.
 */
function drivePlayer(ctx: GameContext, seat: number, entity: number): void {
  if (seat === NO_SEAT) return;
  const rt = requireRuntime();
  if (rt.net.role === 'solo') {
    if (seat === 0) rt.player = entity;
    return;
  }
  ctx.players.get(seat)?.possess(entity);
}
