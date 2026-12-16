import type { Vec3 } from '../types.js';
import type { Capsule, FloorResult, SweepHit } from './types.js';

/**
 * Allocate a vector during mover creation only.
 *
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const v = vector();
 */
export function vector(): Vec3 {
  return { x: 0, y: 0, z: 0 };
}
/**
 * Copy vector scalars into existing storage.
 *
 * @param out Preallocated destination.
 * @param v Source vector.
 * @example copy(target, source);
 */
export function copy(out: Vec3, v: Vec3): void {
  out.x = v.x;
  out.y = v.y;
  out.z = v.z;
}
/**
 * Scalar dot product.
 *
 * @param a First vector.
 * @param b Second vector.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const squaredLength = dot(v, v);
 */
export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}
/**
 * Allocate persistent contact storage.
 *
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const hit = makeHit();
 */
export function makeHit(): SweepHit {
  return {
    time: 1,
    distance: 0,
    normal: vector(),
    point: vector(),
    impactNormal: vector(),
    entity: 0,
    startPenetrating: false,
    depth: 0,
  };
}
/**
 * Copy a borrowed adapter contact, including optional metadata.
 *
 * @param out Preallocated destination.
 * @param h Borrowed contact to inspect or copy.
 * @example copyHit(saved, hit);
 */
export function copyHit(out: SweepHit, h: SweepHit): void {
  out.time = h.time;
  out.distance = h.distance;
  copy(out.normal, h.normal);
  copy(out.point, h.point);
  if (out.impactNormal) copy(out.impactNormal, h.impactNormal ?? h.normal);
  out.entity = h.entity;
  out.startPenetrating = h.startPenetrating;
  out.depth = h.depth;
  out.canStepUp = h.canStepUp;
  out.isPawn = h.isPawn;
  out.walkableFloorZ = h.walkableFloorZ;
}
/**
 * Allocate support storage once.
 *
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const floor = makeFloor();
 */
export function makeFloor(): FloorResult {
  return {
    blockingHit: false,
    walkableFloor: false,
    lineTrace: false,
    floorDist: 0,
    lineDist: 0,
    hit: makeHit(),
    sweepLocation: vector(),
  };
}
/**
 * Copy a floor transaction without aliasing its hit.
 *
 * @param out Preallocated destination.
 * @param f Source floor result.
 * @example copyFloor(saved, current);
 */
export function copyFloor(out: FloorResult, f: FloorResult): void {
  out.blockingHit = f.blockingHit;
  out.walkableFloor = f.walkableFloor;
  out.lineTrace = f.lineTrace;
  out.floorDist = f.floorDist;
  out.lineDist = f.lineDist;
  copyHit(out.hit, f.hit);
  copy(out.sweepLocation, f.sweepLocation);
}
/**
 * Scratch slots are disjoint across nested movement operations.
 *
 * @example const scratch = new MovementWork();
 */
export class MovementWork {
  readonly v = Array.from({ length: 32 }, vector);
  readonly hits = Array.from({ length: 12 }, makeHit);
  readonly probe: Capsule = { radius: 0, halfHeight: 0 };
  readonly floor = makeFloor();
  readonly oldFloor = makeFloor();
  readonly perch = makeFloor();
  readonly floorStart = vector();
}
