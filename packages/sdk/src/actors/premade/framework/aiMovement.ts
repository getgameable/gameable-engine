import { vehicleMovementOf, setVehicleInput } from '../components/vehicleMovement';
import type { GameContext } from '../../../defineGame';
import { Transform as T } from '../../../ecs';
import { setYaw, yawToward } from '../../../facing';
import { pawnOf, possess } from '../../framework/possession';
import { actors } from '../../query';
import type { ActorHandle } from '../../types';
import { setMovementWish } from '../components/flyingMovement';
import { pathTarget } from './aiPath';
import { navigationOf, navigationReady } from './navigation';
import { aiState, type AIControllerProps, type AIControllerSpec, type AITarget } from './aiState';

const parked = Object.freeze({ throttle: 0, steer: 0, brake: 1, handbrake: 1 });
const waypoint: AITarget = { entity: 0, x: 0, y: 0, z: 0 };
const position = { x: 0, y: 0, z: 0 };

/**
 * End a move before notifying game code, allowing the callback to request another.
 *
 * @param ctx
 * @param ai
 * @param result
 * @param neutralize Submit a stop to the current pawn (drive completion already stops its saved pawn).
 * @example completeMove(ctx, ai, 'aborted');
 */
export function completeMove(
  ctx: GameContext,
  ai: ActorHandle,
  result: 'success' | 'aborted',
  neutralize = true,
): void {
  const state = aiState(ai);
  if (!state.moving) return;
  state.moving = false;
  if (neutralize) drive(ctx, ai, 0, 0, 0);
  (ai.class.spec as AIControllerSpec).onMoveCompleted?.(
    ai as ActorHandle<AIControllerProps>,
    result,
    ctx,
  );
}

/**
 * Resolve an actor target into its saved scratch coordinates; false means it was destroyed.
 *
 * @param target
 */
function resolve(target: AITarget): boolean {
  if (!target.entity) return true;
  const actor = actors.of(target.entity);
  if (!actor) return false;
  const p = actor.position;
  target.x = p.x;
  target.y = p.y;
  target.z = p.z;
  return true;
}

/**
 * Advance straight-line movement and focus from the controller's mandatory component.
 *
 * @param ai
 * @param ctx
 * @example stepAI(ai, ctx);
 */
export function stepAI(ai: ActorHandle, ctx: GameContext): void {
  const state = aiState(ai);
  const props = ai.props as AIControllerProps;
  if (!state.started) {
    state.started = true;
    const pawn = props.possessOnSpawn ? actors.named(props.possessOnSpawn) : null;
    if (pawn) possess(ctx, ai, pawn);
  }
  const entity = pawnOf(ai);
  const pawn = actors.of(entity);
  if (!pawn) {
    completeMove(ctx, ai, 'aborted');
    return;
  }
  if (vehicleMovementOf(pawn)) return;
  if (state.moving) {
    if (!resolve(state.target)) completeMove(ctx, ai, 'aborted');
    else {
      const p = pawn.position;
      const dy = pawn.state.floatingMovement ? state.target.y - p.y : 0;
      const distance = Math.hypot(state.target.x - p.x, dy, state.target.z - p.z);
      if (navigationOf() && !navigationReady()) drive(ctx, ai, 0, 0, 0);
      else if (!pathTarget(ai, pawn, ctx, waypoint)) completeMove(ctx, ai, 'aborted');
      else if (!aiState(ai).moving) drive(ctx, ai, 0, 0, 0);
      else if (distance <= state.radius + 1e-6) completeMove(ctx, ai, 'success');
      else {
        const current = pawn.position;
        const dx = waypoint.x - current.x,
          dz = waypoint.z - current.z;
        const wy = pawn.state.floatingMovement ? waypoint.y - current.y : 0;
        const remaining = Math.hypot(dx, wy, dz);
        const speed = Math.min(
          Math.max(0, props.moveSpeed),
          remaining / ctx.dt,
          Math.max(0, distance - state.radius) / ctx.dt,
        );
        const scale = remaining > 0 ? speed / remaining : 0;
        drive(ctx, ai, dx * scale, wy * scale, dz * scale);
      }
    }
  }
  if (state.focused && resolve(state.focus)) turn(ai, pawn, ctx, state.focus);
}

/**
 * Write the right movement channel for the possessed pawn, using shared scratch.
 *
 * @param ctx
 * @param ai
 * @param x
 * @param y
 * @param z
 */
function drive(ctx: GameContext, ai: ActorHandle, x: number, y: number, z: number): void {
  const pawn = actors.of(pawnOf(ai));
  if (!pawn) return;
  if (vehicleMovementOf(pawn)) {
    setVehicleInput(pawn, parked);
    return;
  }
  const floating = pawn.state.floatingMovement as
    { maxSpeed: number; velocity: { x: number; y: number; z: number } } | undefined;
  if (floating) {
    const maxSpeed = (pawn.props as { maxSpeed?: number }).maxSpeed ?? floating.maxSpeed;
    const inverse = maxSpeed > 0 ? 1 / maxSpeed : 0;
    setMovementWish(pawn, x * inverse, y * inverse, z * inverse);
    if (x === 0 && y === 0 && z === 0) {
      floating.velocity.x = 0;
      floating.velocity.y = 0;
      floating.velocity.z = 0;
    }
  } else if (pawn.class.spec.components.root.kind === 'character') {
    ctx.physics.moveCharacter(pawn.entity, x, 0, z);
    if (!aiState(ai).focused && (x !== 0 || z !== 0)) setYaw(pawn.entity, Math.atan2(x, z));
    // Animation states are the game's: the fps template's enemyAI names its own ('chase', 'idle').
  } else {
    const p = pawn.position;
    position.x = p.x + x * ctx.dt;
    position.y = p.y;
    position.z = p.z + z * ctx.dt;
    pawn.setPosition(ctx, position);
  }
}

/**
 * Rotate through the shortest yaw arc at the authored rate.
 *
 * @param ai
 * @param pawn
 * @param ctx
 * @param target
 */
function turn(ai: ActorHandle, pawn: ActorHandle, ctx: GameContext, target: AITarget): void {
  const e = pawn.entity;
  const yaw = 2 * Math.atan2(T.qy[e], T.qw[e]);
  const wanted = yawToward(e, target);
  const delta = Math.atan2(Math.sin(wanted - yaw), Math.cos(wanted - yaw));
  const limit = ((Math.max(0, (ai.props as AIControllerProps).turnRate) * Math.PI) / 180) * ctx.dt;
  setYaw(e, yaw + Math.max(-limit, Math.min(limit, delta)));
}
