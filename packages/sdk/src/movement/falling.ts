import type { Vec3 } from '../types.js';
import type { Capsule, CharacterMovement, MoveQuery, SweepHit } from './types.js';
import { safeMove } from './safeMove.js';
import { slideVector, twoWallAdjust } from './slide.js';
import { findFloor, isWalkable, withinEdge } from './floor.js';
import { adjustFloorHeight } from './floorHeight.js';
import { copy, copyFloor, dot } from './work.js';
import { calcVelocity } from './velocity.js';
import { limitAirControl } from './airControl.js';

/**
 * Validate the lower hemisphere, edge tolerance, walkability and actual support.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param hit Blocking contact being processed.
 * @returns Whether the operation succeeded.
 * @example const landed = validLanding(cm, query, capsule, position, hit);
 */
export function validLanding(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  hit: SweepHit,
): boolean {
  if (hit.startPenetrating) {
    if (hit.normal.y < 1e-6) return false;
  } else if (
    !isWalkable(cm, hit) ||
    hit.point.y >= p.y - capsule.halfHeight ||
    !withinEdge(cm, p, hit.point, capsule.radius)
  )
    return false;
  findFloor(cm, q, capsule, p, cm.work.floor);
  return cm.work.floor.walkableFloor;
}
/**
 * Enter walking and establish the support gap after landing.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param p Mutable capsule centre in metres.
 * @example land(cm, query, position);
 */
function land(cm: CharacterMovement, q: MoveQuery, p: Vec3): void {
  cm.mode = 'walking';
  cm.velocity.y = 0;
  copyFloor(cm.currentFloor, cm.work.floor);
  adjustFloorHeight(cm, q, p);
}
/**
 * Ordinary falling: midpoint gravity, limited air acceleration, slides, crease and landing refunds.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param input Normalized world-space acceleration and optional jump.
 * @param dt Simulation duration in seconds.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example const unused = falling(cm, query, capsule, position, input.acceleration, 1 / 60);
 */
export function falling(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  input: Vec3,
  dt: number,
): number {
  const v = cm.velocity,
    s = cm.settings,
    old = cm.work.v[5],
    d = cm.work.v[6],
    normal = cm.work.v[7],
    slide = cm.work.v[8];
  const noAir = cm.work.v[9],
    zero = cm.work.v[10],
    air = cm.work.v[11],
    limited = cm.work.v[12];
  copy(old, v);
  copy(noAir, v);
  zero.x = zero.y = zero.z = 0;
  calcVelocity(cm, zero, dt, true, noAir);
  calcVelocity(cm, input, dt, true);
  air.x = (v.x - noAir.x) / dt;
  air.y = 0;
  air.z = (v.z - noAir.z) / dt;
  v.y = Math.max(-s.terminalVelocity, old.y + s.gravity * s.gravityScale * dt);
  noAir.y = v.y;
  d.x = (old.x + v.x) * 0.5 * dt;
  d.y = (old.y + v.y) * 0.5 * dt;
  d.z = (old.z + v.z) * 0.5 * dt;
  let hit = safeMove(cm, q, p, d, cm.work.hits[0]);
  if (!hit) return 0;
  let unused = dt * (1 - hit.time);
  if (validLanding(cm, q, capsule, p, hit)) {
    land(cm, q, p);
    return unused;
  }
  // A distinct upward shape normal can rescue a lower edge contact through a sweep floor.
  if (
    hit.normal.y > 1e-6 &&
    hit.impactNormal &&
    dot(hit.normal, hit.impactNormal) < 0.9999 &&
    withinEdge(cm, p, hit.point, capsule.radius)
  ) {
    findFloor(cm, q, capsule, p, cm.work.floor);
    if (
      cm.work.floor.walkableFloor &&
      !cm.work.floor.lineTrace &&
      cm.work.floor.floorDist <= s.maxFloorDist
    ) {
      land(cm, q, p);
      return unused;
    }
  }
  copy(normal, hit.normal);
  limitAirControl(cm, limited, air, hit);
  v.x = noAir.x + limited.x * dt;
  v.z = noAir.z + limited.z * dt;
  const firstRemaining = 1 - hit.time;
  d.x = v.x * dt;
  d.y = v.y * dt;
  d.z = v.z * dt;
  slideVector(cm, slide, d, 1 - hit.time, normal);
  if (unused > s.minTickTime && !cm.justTeleported) {
    v.x = slide.x / unused;
    v.y = slide.y / unused;
    v.z = slide.z / unused;
  }
  hit = safeMove(cm, q, p, slide, cm.work.hits[1]);
  if (!hit) return 0;
  unused *= 1 - hit.time;
  if (validLanding(cm, q, capsule, p, hit)) {
    land(cm, q, p);
    return unused;
  }
  const ditch =
    normal.y > 0 && hit.normal.y > 0 && dot(normal, hit.normal) < 0 && Math.abs(slide.y) < 1e-6;
  // Corner deflection uses no-air-control velocity so input cannot boost the crease.
  d.x = noAir.x * dt;
  d.y = noAir.y * dt;
  d.z = noAir.z * dt;
  slideVector(cm, slide, d, firstRemaining, normal);
  twoWallAdjust(cm, slide, normal, hit);
  limitAirControl(cm, limited, air, hit);
  slide.x += limited.x * unused * unused;
  slide.z += limited.z * unused * unused;
  if (unused > s.minTickTime && !cm.justTeleported) {
    v.x = slide.x / unused;
    v.y = slide.y / unused;
    v.z = slide.z / unused;
  }
  hit = safeMove(cm, q, p, slide, cm.work.hits[2]);
  if (hit && (ditch || validLanding(cm, q, capsule, p, hit) || hit.time === 0)) {
    if (hit.time === 0) {
      d.x = normal.x + hit.normal.x;
      d.y = 0;
      d.z = normal.z + hit.normal.z;
      let length = Math.hypot(d.x, d.z);
      if (length < 1e-6) {
        d.x = -normal.z;
        d.z = normal.x;
        length = Math.hypot(d.x, d.z);
      }
      if (length > 0) {
        d.x *= 0.01 / length;
        d.z *= 0.01 / length;
        safeMove(cm, q, p, d, cm.work.hits[3]);
      }
    }
    findFloor(cm, q, capsule, p, cm.work.floor);
    land(cm, q, p);
  }
  return 0;
}
