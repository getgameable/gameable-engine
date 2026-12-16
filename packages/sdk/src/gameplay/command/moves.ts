import '../../actors/save';
import type { GameContext } from '../../defineGame';
import type { Vec3 } from '../../types';
import { actors } from '../../actors/query';
import { preparePath, pathTarget } from '../../actors/premade/framework/aiPath';
import type { AIState } from '../../actors/premade/framework/aiState';
import { navigationOf, navigationReady } from '../../actors/premade/framework/navigation';
import { characterMovementState } from '../../actors/premade/components/characterMovementState';
import {
  addMovementInput,
  stopMovementImmediately,
} from '../../actors/premade/components/characterMovementInput';
import { registerGameplayPart } from '../registry';

interface Move extends AIState {
  status: 'idle' | 'moving' | 'arrived' | 'failed';
  speedScale: number;
}
const waypoint = { entity: 0, x: 0, y: 0, z: 0 };
const direction = { x: 0, y: 0, z: 0 };

/**
 * Replace a pawn's walking order, independently of possession. Requires characterMovement.
 * Request storage allocates on the first order; tick processing reuses it.
 * State is saved with the actor and query buffers are rebuilt on restore.
 *
 * @param _ctx Current game context.
 * @param pawn Character actor root entity.
 * @param target World-space destination, copied into the request.
 * @param opts Walking options.
 * @param opts.acceptanceRadius Arrival distance in metres (default 0.1).
 * @param opts.speedScale Multiplier of the character's base walking speed (default 1).
 * @example simpleMoveTo(ctx, player, { x: 8, y: 0, z: 4 });
 */
export function simpleMoveTo(
  _ctx: GameContext,
  pawn: number,
  target: Vec3,
  opts?: { acceptanceRadius?: number; speedScale?: number },
): void {
  const actor = actors.of(pawn);
  if (!actor) return;
  let state = actor.state.commandMove as Move | undefined;
  if (!state) {
    state = {
      status: 'idle',
      speedScale: 1,
      drive: null,
      started: true,
      moving: false,
      focused: false,
      radius: 0.1,
      target: { entity: 0, x: 0, y: 0, z: 0 },
      focus: { entity: 0, x: 0, y: 0, z: 0 },
      path: new Array<number>(768).fill(0),
      pathCount: 0,
      pathIndex: 0,
      pathTime: 0,
      pathEndX: 0,
      pathEndZ: 0,
    };
    actor.state.commandMove = state;
    preparePath(actor);
  }
  stopMovementImmediately(pawn);
  state.target.x = target.x;
  state.target.y = target.y;
  state.target.z = target.z;
  state.radius = Math.max(0, opts?.acceptanceRadius ?? 0.1);
  state.speedScale = Math.max(0, opts?.speedScale ?? 1);
  state.pathCount = state.pathIndex = state.pathTime = 0;
  const valid =
    characterMovementState(pawn) &&
    Number.isFinite(target.x) &&
    Number.isFinite(target.y) &&
    Number.isFinite(target.z) &&
    Number.isFinite(state.radius) &&
    Number.isFinite(state.speedScale);
  state.status = valid ? 'moving' : 'failed';
  state.moving = !!valid;
}

/**
 * Cancel an order and clear accumulated input and velocity immediately.
 *
 * @param _ctx Current game context.
 * @param pawn Character actor root entity.
 * @example stopMove(ctx, player);
 */
export function stopMove(_ctx: GameContext, pawn: number): void {
  const state = actors.of(pawn)?.state.commandMove as Move | undefined;
  if (!state) return;
  state.status = 'idle';
  state.moving = false;
  stopMovementImmediately(pawn);
}

/**
 * Read the current pawn's order; unknown or destroyed pawns are idle.
 *
 * @param pawn Character actor root entity.
 * @returns Current walking request status.
 * @example const arrived = moveState(player) === 'arrived';
 */
export function moveState(pawn: number): 'idle' | 'moving' | 'arrived' | 'failed' {
  return (actors.of(pawn)?.state.commandMove as Move | undefined)?.status ?? 'idle';
}

/**
 * Advance walking orders once per tick, using addMovementInput for the next actor step.
 * Add to defineGame systems; avoid simultaneously submitting manual or AI walking input.
 *
 * @param ctx Current frame context.
 * @example defineGame({ systems: [stepMoves] });
 */
export function stepMoves(ctx: GameContext): void {
  const list = actors.all();
  for (let i = 0; i < list.length; i++) {
    const pawn = list[i];
    const state = pawn.state.commandMove as Move | undefined;
    if (!state?.moving) continue;
    const movement = characterMovementState(pawn.entity);
    if (!movement) {
      state.status = 'failed';
      state.moving = false;
      continue;
    }
    if (navigationOf() && !navigationReady()) {
      stopMovementImmediately(pawn.entity);
      continue;
    }
    if (!pathTarget(pawn, pawn, ctx, waypoint, state, 0.03, true)) {
      state.status = 'failed';
      state.moving = false;
      stopMovementImmediately(pawn.entity);
      continue;
    }
    const p = pawn.position;
    const distance = Math.hypot(state.target.x - p.x, state.target.z - p.z);
    if (distance <= state.radius + 1e-6) {
      state.status = 'arrived';
      state.moving = false;
      stopMovementImmediately(pawn.entity);
      continue;
    }
    const dx = waypoint.x - p.x,
      dz = waypoint.z - p.z;
    const remaining = Math.hypot(dx, dz);
    const speed = Math.min(
      movement.baseSpeed * state.speedScale,
      remaining / ctx.dt,
      Math.max(0, distance - state.radius) / ctx.dt,
    );
    movement.speed = speed;
    // Cap momentum to the shortened final step, so small acceptance radii cannot oscillate.
    const velocity = movement.cm.velocity;
    const currentSpeed = Math.hypot(velocity.x, velocity.z);
    if (currentSpeed > speed) {
      velocity.x *= speed / currentSpeed;
      velocity.z *= speed / currentSpeed;
    }
    direction.x = remaining ? dx / remaining : 0;
    direction.z = remaining ? dz / remaining : 0;
    addMovementInput(pawn.entity, direction);
  }
}

registerGameplayPart('commandMoves', {
  reset() {},
  snapshot() {
    return null;
  }, // Requests already belong to the serialized actor state.
  restore() {
    const list = actors.all();
    for (let i = 0; i < list.length; i++) if (list[i].state.commandMove) preparePath(list[i], true);
  },
});
