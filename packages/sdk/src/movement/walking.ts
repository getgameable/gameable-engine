import type { Vec3 } from '../types.js';
import type { Capsule, CharacterMovement, MoveQuery, SweepHit } from './types.js';
import { safeMove } from './safeMove.js';
import { slideAlongSurface } from './slide.js';
import { stepUp } from './stepUp.js';
import { findFloor, isWalkable } from './floor.js';
import { copy, dot } from './work.js';

/**
 * Ramp projection preserves horizontal speed by default.
 *
 * @param cm Mover state and preallocated scratch.
 * @param out Preallocated destination.
 * @param d Requested displacement in metres.
 * @param hit Blocking contact being processed.
 * @example groundDelta(cm, ramp, delta, cm.currentFloor.hit);
 */
export function groundDelta(cm: CharacterMovement, out: Vec3, d: Vec3, hit: SweepHit): void {
  copy(out, d);
  const n = hit.impactNormal ?? hit.normal;
  if (n.y > 1e-6 && n.y < 1 - 1e-6 && hit.normal.y > 1e-6 && isWalkable(cm, hit)) {
    out.y = -dot(n, d) / n.y;
    if (!cm.settings.maintainHorizontalGroundVelocity) {
      const scale = Math.hypot(d.x, d.y, d.z) / Math.hypot(out.x, out.y, out.z);
      out.x *= scale;
      out.y *= scale;
      out.z *= scale;
    }
  }
}
/**
 * MoveAlongFloor tries a second ramp, step-up, then a two-wall slide.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param dt Simulation duration in seconds.
 * @example moveAlongFloor(cm, query, capsule, position, 1 / 60);
 */
export function moveAlongFloor(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  dt: number,
): void {
  const d = cm.work.v[2],
    ramp = cm.work.v[3],
    remaining = cm.work.v[4];
  d.x = cm.velocity.x * dt;
  d.y = 0;
  d.z = cm.velocity.z * dt;
  if (!cm.currentFloor.walkableFloor || Math.hypot(d.x, d.z) < 1e-10) return;
  if (cm.currentFloor.lineTrace) copy(ramp, d);
  else groundDelta(cm, ramp, d, cm.currentFloor.hit);
  let hit = safeMove(cm, q, p, ramp, cm.work.hits[0]);
  if (!hit) return;
  if (hit.startPenetrating) {
    slideAlongSurface(cm, q, p, d, hit);
    return;
  }
  let consumed = hit.time;
  if (hit.time > 0 && hit.normal.y > 0 && isWalkable(cm, hit)) {
    remaining.x = d.x * (1 - consumed);
    remaining.y = 0;
    remaining.z = d.z * (1 - consumed);
    groundDelta(cm, ramp, remaining, hit);
    hit = safeMove(cm, q, p, ramp, cm.work.hits[1]);
    if (!hit) return;
    consumed += hit.time * (1 - consumed);
  }
  remaining.x = d.x * (1 - consumed);
  remaining.y = 0;
  remaining.z = d.z * (1 - consumed);
  if (stepUp(cm, q, capsule, p, remaining, hit)) return;
  // Slide takes its own remaining fraction; remaining already accounts for both ramps.
  const saved = hit.time;
  hit.time = 0;
  slideAlongSurface(cm, q, p, remaining, hit);
  hit.time = saved;
}
/**
 * Try a side step with supported landing when walking off ledges is disabled.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param old Position before this walking substep.
 * @param delta Requested displacement in metres.
 * @returns Whether the operation succeeded.
 * @example const keptSupport = ledgeMove(cm, query, capsule, position, oldPosition, delta);
 */
export function ledgeMove(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  old: Vec3,
  delta: Vec3,
): boolean {
  const side = cm.work.v[16];
  for (let direction = -1; direction <= 1; direction += 2) {
    copy(p, old);
    side.x = -delta.z * direction;
    side.y = 0;
    side.z = delta.x * direction;
    if (safeMove(cm, q, p, side, cm.work.hits[3])) continue;
    findFloor(cm, q, capsule, p, cm.work.floor);
    if (
      cm.work.floor.walkableFloor &&
      cm.work.floor.floorDist <= cm.settings.maxStepHeight + cm.settings.ledgeCheckThreshold
    )
      return true;
  }
  copy(p, old);
  return false;
}
