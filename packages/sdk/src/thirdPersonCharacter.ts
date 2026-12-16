import { Transform } from './ecs';
import type { GameContext } from './defineGame';
import type { input } from './input';
import {
  addMovementInput,
  jump,
  movementOf,
  stopMovementImmediately,
} from './actors/premade/components/characterMovementInput';
import { characterMovementState } from './actors/premade/components/characterMovementState';
import { canJump, type LocomotionState } from './thirdPersonDrive';
const direction = { x: 0, y: 0, z: 0 };

/**
 * Route a controller wish to a kinematic capsule and read its actual locomotion.
 *
 * @param ctx Frame context.
 * @param hero Root entity.
 * @param keys Player input.
 * @param state Controller presentation state.
 * @param frozen Whether movement is frozen.
 * @param targetX Camera-relative horizontal target.
 * @param targetZ Camera-relative depth target.
 * @param speed Legacy controller target speed.
 * @param running Whether Shift is held.
 * @param walkSpeed Controller walk rule.
 * @param runSpeed Controller run rule.
 * @returns Component state when this path handled the entity.
 * @example const cm = driveCharacterMovement(ctx, hero, keys, state, false, 0, -3.2, 3.2, false, 3.2, 6);
 */
export function driveCharacterMovement(
  ctx: GameContext,
  hero: number,
  keys: typeof input,
  state: LocomotionState,
  frozen: boolean,
  targetX: number,
  targetZ: number,
  speed: number,
  running: boolean,
  walkSpeed: number,
  runSpeed: number,
) {
  const cm = characterMovementState(hero);
  if (!cm) return undefined;
  const walk = cm.baseSpeed;
  const run = (walk * runSpeed) / Math.max(walkSpeed, Number.EPSILON);
  cm.speed = running ? run : walk;
  direction.x = speed === 0 ? 0 : targetX / speed;
  direction.z = speed === 0 ? 0 : targetZ / speed;
  if (frozen) stopMovementImmediately(hero);
  else addMovementInput(hero, direction);
  if (canJump(ctx.rules) && !frozen && (keys.pressed('Space') || keys.pressed('DoubleTap')))
    jump(hero);
  const movement = movementOf(hero);
  if (!movement) return undefined;
  state.vx = movement.velocity.x;
  state.vz = movement.velocity.z;
  state.grounded = movement.isMovingOnGround;
  state.descending = movement.isFalling && movement.velocity.y < 0;
  state.speed = Math.hypot(state.vx, state.vz);
  state.state = state.grounded
    ? state.speed < 0.05
      ? 'idle'
      : state.speed > walk + 0.25
        ? 'run'
        : 'walk'
    : state.descending
      ? 'fall'
      : 'jump';
  state.facing = 2 * Math.atan2(Transform.qy[hero], Transform.qw[hero]);
  return cm;
}
