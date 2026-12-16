import type { Vec3 } from '../types.js';
import type { CharacterMovementSettings } from './settings.js';
import type { MovementWork } from './work.js';

/**
 * Capsule dimensions; halfHeight excludes the hemispheres.
 *
 * @example const capsule: Capsule = { radius: 0.35, halfHeight: 0.55 };
 */
export interface Capsule {
  radius: number;
  halfHeight: number;
}
/**
 * Blocking contact. Optional metadata preserves surface policy and distinct edge normals.
 *
 * @example const hit: SweepHit = { time: 1, distance: 1, normal: {x:0,y:1,z:0}, point: {x:0,y:0,z:0}, entity: 1, startPenetrating: false, depth: 0 };
 */
export interface SweepHit {
  time: number;
  distance: number;
  normal: Vec3;
  point: Vec3;
  entity: number;
  startPenetrating: boolean;
  depth: number;
  impactNormal?: Vec3;
  canStepUp?: boolean;
  isPawn?: boolean;
  walkableFloorZ?: number;
}
/**
 * Minimum translation out of an obstacle.
 *
 * @example const overlap: Penetration = { normal: {x:1,y:0,z:0}, depth: 0.1, entity: 2 };
 */
export interface Penetration {
  normal: Vec3;
  depth: number;
  entity: number;
  isPawn?: boolean;
}
/**
 * Blocking-world adapter. Returned records may be reused by the next query.
 * Probes/rays enable the exact shrunken-capsule floor algorithm; basic adapters use full sweeps.
 *
 * @example const empty: MoveQuery = { sweep: () => null, overlap: () => [] };
 */
export interface MoveQuery {
  sweep(from: Vec3, delta: Vec3): SweepHit | null;
  overlap(at: Vec3, inflation?: number): readonly Penetration[];
  sweepCapsule?(from: Vec3, delta: Vec3, capsule: Capsule): SweepHit | null;
  raycast?(from: Vec3, delta: Vec3): SweepHit | null;
  sweepFloorBox?(
    from: Vec3,
    delta: Vec3,
    radius: number,
    halfHeight: number,
    rotated: boolean,
  ): SweepHit | null;
}
/**
 * Cached support; distances are measured from the full capsule bottom.
 *
 * @example const distance = movement.currentFloor.floorDist;
 */
export interface FloorResult {
  blockingHit: boolean;
  walkableFloor: boolean;
  lineTrace: boolean;
  floorDist: number;
  lineDist: number;
  hit: SweepHit;
  /** Capsule centre at the original floor sweep contact, before pullback. */
  sweepLocation: Vec3;
}
/**
 * Mutable movement state, owned independently by each mover.
 *
 * @example const speed = Math.hypot(movement.velocity.x, movement.velocity.z);
 */
export interface CharacterMovement {
  mode: 'walking' | 'falling';
  velocity: Vec3;
  currentFloor: FloorResult;
  settings: CharacterMovementSettings;
  justTeleported: boolean;
  forceNextFloorCheck: boolean;
  /** Preallocated algorithm scratch; do not modify. */
  readonly work: MovementWork;
}
