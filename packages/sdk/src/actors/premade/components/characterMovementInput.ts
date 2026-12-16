import type { Vec3 } from '../../../types';
import { characterMovementState } from './characterMovementState';

/**
 * Accumulate world-space input; the component consumes and clamps it once per tick.
 *
 * @param entity Actor root entity.
 * @param worldDirection World direction.
 * @param scale Analog strength.
 * @example addMovementInput(player, { x: 1, y: 0, z: 0 });
 */
export function addMovementInput(entity: number, worldDirection: Vec3, scale = 1): void {
  const state = characterMovementState(entity);
  if (!state) return;
  const { x, y, z } = worldDirection;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(scale))
    throw new Error('Movement input must be finite');
  state.pending.x += x * scale;
  state.pending.y += y * scale;
  state.pending.z += z * scale;
}
/**
 * Request a jump on the next movement tick; airborne requests are consumed too.
 *
 * @param entity Actor root entity.
 * @example jump(player);
 */
export function jump(entity: number): void {
  const state = characterMovementState(entity);
  if (state) state.input.jump = true;
}
/**
 * Clear velocity, accumulated input and a pending jump.
 *
 * @param entity Actor root entity.
 * @example stopMovementImmediately(player);
 */
export function stopMovementImmediately(entity: number): void {
  const state = characterMovementState(entity);
  if (!state) return;
  state.cm.velocity.x = state.cm.velocity.y = state.cm.velocity.z = 0;
  state.pending.x = state.pending.y = state.pending.z = 0;
  state.input.jump = false;
}
/**
 * Launch into falling mode, adding or replacing horizontal and vertical velocity.
 *
 * @param entity Actor root entity.
 * @param velocity Launch velocity in metres per second.
 * @param xyOverride Replace horizontal (world X/Z) velocity.
 * @param zOverride Replace vertical (world Y) velocity, the option name uses a Z-up convention.
 * @example launchCharacter(player, { x: 2, y: 6, z: 0 }, true, true);
 */
export function launchCharacter(
  entity: number,
  velocity: Vec3,
  xyOverride: boolean,
  zOverride: boolean,
): void {
  const state = characterMovementState(entity);
  if (!state) return;
  const v = state.cm.velocity;
  if (!Number.isFinite(velocity.x) || !Number.isFinite(velocity.y) || !Number.isFinite(velocity.z))
    throw new Error('Launch must be finite');
  v.x = (xyOverride ? 0 : v.x) + velocity.x;
  v.z = (xyOverride ? 0 : v.z) + velocity.z;
  v.y = (zOverride ? 0 : v.y) + velocity.y;
  state.cm.mode = 'falling';
  state.cm.currentFloor.walkableFloor = false;
}
/**
 * Read borrowed solver state, or undefined for an entity without this component.
 *
 * @param entity Actor root entity.
 * @returns Current movement mode, velocity and floor.
 * @example const airborne = movementOf(player)?.isFalling;
 */
export function movementOf(entity: number) {
  const state = characterMovementState(entity);
  if (!state) return undefined;
  const view = state.view;
  view.mode = state.cm.mode;
  view.isFalling = state.cm.mode === 'falling';
  view.isMovingOnGround = state.cm.mode === 'walking';
  return view;
}

/**
 * Hold a world yaw independently of velocity when orientRotationToMovement is false.
 * The hold persists until cleared with undefined; rotationRate limits the capsule turn.
 *
 * @param entity Actor root entity.
 * @param yaw Held yaw in radians about +Y, or undefined to release it.
 * @example setDesiredRotation(player, Math.PI / 2);
 */
export function setDesiredRotation(entity: number, yaw: number | undefined): void {
  if (yaw !== undefined && !Number.isFinite(yaw)) throw new Error('Desired yaw must be finite');
  const state = characterMovementState(entity);
  if (state) state.desiredYaw = yaw;
}
