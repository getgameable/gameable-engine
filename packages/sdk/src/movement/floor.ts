import type { Vec3 } from '../types.js';
import type { Capsule, CharacterMovement, FloorResult, MoveQuery, SweepHit } from './types.js';
import { copy, copyHit } from './work.js';

/**
 * Test target surface normal and its optional walkability override.
 *
 * @param cm Mover state and preallocated scratch.
 * @param h Borrowed contact to inspect or copy.
 * @returns Whether the operation succeeded.
 * @example const walkable = isWalkable(cm, hit);
 */
export function isWalkable(cm: CharacterMovement, h: SweepHit): boolean {
  const y = (h.impactNormal ?? h.normal).y;
  return !h.startPenetrating && y > 1e-6 && y >= (h.walkableFloorZ ?? cm.settings.walkableFloorZ);
}
/**
 * Exclude the outer capsule rim with a strict edge comparison.
 *
 * @param cm Mover state and preallocated scratch.
 * @param p Mutable capsule centre in metres.
 * @param point Target surface contact point.
 * @param radius Floor probe radius in metres.
 * @returns Whether the operation succeeded.
 * @example const valid = withinEdge(cm, position, hit.point, capsule.radius);
 */
export function withinEdge(cm: CharacterMovement, p: Vec3, point: Vec3, radius: number): boolean {
  const r = Math.max(
    cm.settings.sweepEdgeRejectDistance + 1e-6,
    radius - cm.settings.sweepEdgeRejectDistance,
  );
  return (point.x - p.x) ** 2 + (point.z - p.z) ** 2 < r * r;
}
/**
 * ComputeFloorDist: shrunken sweep, reduced-radius retry, then supported line fallback.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param line Maximum line probe distance.
 * @param distance Maximum sweep distance.
 * @param radius Floor probe radius in metres.
 * @param out Preallocated destination.
 * @example computeFloorDist(cm, query, capsule, position, 0.5, 0.5, capsule.radius, floor);
 */
export function computeFloorDist(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  line: number,
  distance: number,
  radius: number,
  out: FloorResult,
): void {
  copy(out.sweepLocation, p);
  out.blockingHit = false;
  out.walkableFloor = false;
  out.lineTrace = false;
  out.floorDist = distance;
  out.lineDist = distance;
  if (distance < line) return;
  const H = capsule.radius + capsule.halfHeight,
    probe = cm.work.probe,
    delta = cm.work.v[27];
  let shrink = q.sweepCapsule ? capsule.halfHeight * 0.1 : 0;
  probe.radius = radius;
  probe.halfHeight = Math.max(0, H - shrink - radius);
  delta.x = 0;
  delta.y = -(distance + shrink);
  delta.z = 0;
  let hit: SweepHit | null = null;
  if (distance > 0 && radius > 0) {
    if (cm.settings.useFlatBaseForFloorChecks && q.sweepFloorBox) {
      hit =
        q.sweepFloorBox(p, delta, radius, H - shrink, true) ??
        q.sweepFloorBox(p, delta, radius, H - shrink, false);
    } else hit = q.sweepCapsule ? q.sweepCapsule(p, delta, probe) : q.sweep(p, delta);
  }
  if (hit && (hit.startPenetrating || !withinEdge(cm, p, hit.point, radius)) && q.sweepCapsule) {
    probe.radius = Math.max(0, radius - cm.settings.sweepEdgeRejectDistance - 1e-6);
    shrink = capsule.halfHeight * 0.9;
    probe.halfHeight = Math.max(0, H - shrink - probe.radius);
    delta.y = -(distance + shrink);
    if (probe.radius > 1e-6) hit = q.sweepCapsule(p, delta, probe);
  }
  if (!hit) return;
  copyHit(out.hit, hit);
  out.sweepLocation.y = p.y + delta.y * hit.time;
  out.blockingHit = true;
  out.floorDist = Math.max(
    -Math.max(cm.settings.maxFloorDist, capsule.radius),
    hit.time * (distance + shrink) - shrink,
  );
  if (isWalkable(cm, hit) && out.floorDist <= distance) {
    out.walkableFloor = true;
    return;
  }
  if (line <= 0 || !q.raycast) return;
  delta.y = -(line + H);
  hit = q.raycast(p, delta);
  if (!hit || hit.time <= 0) return;
  const lineDist = Math.max(
    -Math.max(cm.settings.maxFloorDist, capsule.radius),
    hit.time * (line + H) - H,
  );
  if (lineDist <= line && isWalkable(cm, hit)) {
    copyHit(out.hit, hit);
    out.walkableFloor = true;
    out.lineTrace = true;
    out.lineDist = lineDist;
  }
}
/**
 * FindFloor includes default floor range and optional reduced-radius perch validation.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param out Preallocated destination.
 * @example findFloor(cm, query, capsule, position, cm.currentFloor);
 */
export function findFloor(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  out: FloorResult,
): void {
  const s = cm.settings;
  cm.forceNextFloorCheck = false;
  const distance = Math.max(
    s.maxFloorDist,
    s.maxStepHeight + (cm.mode === 'walking' ? s.maxFloorDist + 1e-6 : -s.maxFloorDist),
  );
  computeFloorDist(cm, q, capsule, p, distance, distance, capsule.radius, out);
  if (!out.blockingHit || out.lineTrace || s.perchRadiusThreshold <= s.sweepEdgeRejectDistance)
    return;
  const radius = Math.max(
    0.0011,
    Math.min(capsule.radius, capsule.radius - s.perchRadiusThreshold),
  );
  if (withinEdge(cm, p, out.hit.point, radius)) return;
  const max = distance + (cm.mode === 'walking' ? Math.max(0, s.perchAdditionalHeight) : 0);
  const perchPosition = cm.work.floorStart;
  copy(perchPosition, s.useFlatBaseForFloorChecks ? p : out.sweepLocation);
  const aboveBase = Math.max(
    0,
    out.hit.point.y - perchPosition.y + capsule.radius + capsule.halfHeight,
  );
  const perch = cm.work.perch;
  computeFloorDist(
    cm,
    q,
    capsule,
    perchPosition,
    Math.max(0, max - aboveBase),
    max + capsule.radius,
    radius,
    perch,
  );
  if (!perch.walkableFloor || aboveBase + perch.floorDist > max) {
    out.walkableFloor = false;
    return;
  }
  if (!out.walkableFloor) {
    copyHit(out.hit, perch.hit);
    out.walkableFloor = true;
    out.lineTrace = true;
    out.lineDist = Math.max(out.floorDist, s.minFloorDist);
  }
  const preferred = (s.minFloorDist + s.maxFloorDist) / 2;
  if (preferred - out.floorDist + perch.floorDist >= max) out.floorDist = preferred;
}
