import type { CharacterMovement, Capsule, MoveQuery } from '../../../movement/types';
import type { Vec3 } from '../../../types';
import type { WorldList } from '../../../world';
import type { ActorHandle } from '../../types';
import { actorState } from '../../state';
import { getActiveRuntime } from '../../../state';

/**
 * Per-actor solver scratch, allocated during component creation.
 *
 * @example const state = characterMovementState(entity);
 */
export interface CharacterMovementState {
  /** World identity resets placement validation and the once-per-load fall diagnostic. */
  supportWorld: WorldList | null | undefined;
  planeZ?: number;
  dropSeconds: number;
  lowestFloor: number;
  fellReported: boolean;
  floorOrigin: Vec3;
  cm: CharacterMovement;
  capsule: Capsule;
  query: MoveQuery;
  position: Vec3;
  input: { acceleration: Vec3; jump: boolean };
  pending: Vec3;
  speed: number;
  baseSpeed: number;
  orient: boolean;
  desiredYaw?: number;
  rotationRate: number;
  view: {
    mode: CharacterMovement['mode'];
    velocity: Readonly<Vec3>;
    isFalling: boolean;
    isMovingOnGround: boolean;
    floor: CharacterMovement['currentFloor'];
  };
}
/**
 * Scratch follows the actor handle's lifetime and cannot leak between guests.
 *
 * @example characterMovementStates.set(actor, state);
 */
export const characterMovementStates = new WeakMap<ActorHandle, CharacterMovementState>();
/**
 * Find movement state in the current guest.
 *
 * @param entity Root entity.
 * @returns State, or undefined without the component.
 * @example const state = characterMovementState(entity);
 */
export function characterMovementState(entity: number): CharacterMovementState | undefined {
  if (!getActiveRuntime()) return undefined;
  const actor = actorState(false)?.byEntity.get(entity);
  return actor ? characterMovementStates.get(actor) : undefined;
}
