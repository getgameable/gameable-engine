import type { Vec3 } from '../types.js';
import type { Capsule, CharacterMovement, MoveQuery, SweepHit } from './types.js';
import { move } from './safeMove.js';
import { slideAlongSurface } from './slide.js';
import { findFloor, isWalkable, withinEdge } from './floor.js';
import { copy, copyFloor, dot } from './work.js';

/**
 * Transactional up/forward/down stepping; a down miss may commit a ledge departure.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param capsule Full movement capsule dimensions.
 * @param p Mutable capsule centre in metres.
 * @param delta Requested displacement in metres.
 * @param obstacle Initial obstacle contact.
 * @returns Whether the operation succeeded.
 * @example const climbed = stepUp(cm, query, capsule, position, remainingDelta, hit);
 */
export function stepUp(
  cm: CharacterMovement,
  q: MoveQuery,
  capsule: Capsule,
  p: Vec3,
  delta: Vec3,
  obstacle: SweepHit,
): boolean {
  const s = cm.settings,
    H = capsule.halfHeight + capsule.radius;
  if (
    s.maxStepHeight <= 0 ||
    cm.mode === 'falling' ||
    obstacle.canStepUp === false ||
    obstacle.startPenetrating
  )
    return false;
  if (obstacle.point.y > p.y + capsule.halfHeight) return false;
  const old = cm.work.v[14],
    d = cm.work.v[15];
  copy(old, p);
  const floor = cm.currentFloor;
  const gap = floor.walkableFloor ? Math.max(0, floor.floorDist) : 0;
  const base = p.y - H - gap;
  if (obstacle.point.y <= base) return false;
  const floorY =
    floor.walkableFloor && !floor.lineTrace && withinEdge(cm, p, obstacle.point, capsule.radius)
      ? floor.hit.point.y
      : base;
  const oldTeleport = cm.justTeleported;
  let success = false;
  d.x = 0;
  d.y = Math.max(0, s.maxStepHeight - gap);
  d.z = 0;
  const up = move(q, p, d, cm.work.hits[4]);
  if (!up?.startPenetrating) {
    const forward = move(q, p, delta, cm.work.hits[5]);
    if (!forward?.startPenetrating) {
      const progress = forward ? slideAlongSurface(cm, q, p, delta, forward) : 1;
      if (!forward || forward.time > 0 || progress > 0) {
        d.y = -(floor.walkableFloor ? s.maxStepHeight + 2 * s.maxFloorDist : s.maxStepHeight);
        const down = move(q, p, d, cm.work.hits[6]);
        success = !down?.startPenetrating;
        if (down && success) {
          const rise = down.point.y - floorY;
          if (
            rise > s.maxStepHeight ||
            !withinEdge(cm, p, down.point, capsule.radius) ||
            (rise > 0 && down.canStepUp === false)
          )
            success = false;
          if (!isWalkable(cm, down) && (dot(delta, down.normal) < 0 || p.y > old.y))
            success = false;
        }
        if (success) {
          findFloor(cm, q, capsule, p, cm.work.floor);
          if (p.y > old.y && !cm.work.floor.blockingHit && obstacle.normal.y < s.maxStepSideZ)
            success = false;
          if (success) copyFloor(floor, cm.work.floor);
        }
      }
    }
  }
  if (!success) {
    copy(p, old);
    cm.justTeleported = oldTeleport;
  } else if (!s.maintainHorizontalGroundVelocity) cm.justTeleported = true;
  return success;
}
