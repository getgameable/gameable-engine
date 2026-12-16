import type { Vec3 } from '../types.js';
import type { CharacterMovement, MoveQuery, SweepHit } from './types.js';
import { copy, copyHit, dot } from './work.js';

/**
 * Swept movement with the centimetre-source pullback converted to metres.
 *
 * @param q Blocking-world query adapter.
 * @param p Mutable capsule centre in metres.
 * @param d Requested displacement in metres.
 * @param out Preallocated destination.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example move(query, position, delta, cm.work.hits[0]);
 */
export function move(q: MoveQuery, p: Vec3, d: Vec3, out: SweepHit): SweepHit | null {
  const hit = q.sweep(p, d);
  if (!hit) {
    p.x += d.x;
    p.y += d.y;
    p.z += d.z;
    return null;
  }
  copyHit(out, hit);
  if (hit.startPenetrating) return out;
  const length = Math.hypot(d.x, d.y, d.z);
  const back = length > 0 ? Math.max(0.001, Math.min(0.01, 0.1 * length)) / length + 0.001 : 0;
  out.time = Math.max(0, hit.time - back);
  p.x += d.x * out.time;
  p.y += d.y * out.time;
  p.z += d.z * out.time;
  return out;
}

/**
 * Resolve an MTD with inflated overlap checks, combined MTDs and outward escape sweeps.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param p Mutable capsule centre in metres.
 * @param delta Requested displacement in metres.
 * @param hit Blocking contact being processed.
 * @returns Whether the operation succeeded.
 * @example const escaped = resolvePenetration(cm, query, position, delta, hit);
 */
export function resolvePenetration(
  cm: CharacterMovement,
  q: MoveQuery,
  p: Vec3,
  delta: Vec3,
  hit: SweepHit,
): boolean {
  const s = cm.settings,
    start = cm.work.v[20],
    adjustment = cm.work.v[21],
    target = cm.work.v[22];
  copy(start, p);
  const depth =
    (hit.depth > 0 ? hit.depth : s.penetrationPullbackDistance) + s.penetrationPullbackDistance;
  const distance = Math.min(
    depth,
    hit.isPawn ? s.maxDepenetrationWithPawn : s.maxDepenetrationWithGeometry,
  );
  adjustment.x = hit.normal.x * distance;
  adjustment.y = hit.normal.y * distance;
  adjustment.z = hit.normal.z * distance;
  target.x = p.x + adjustment.x;
  target.y = p.y + adjustment.y;
  target.z = p.z + adjustment.z;
  const overlaps = q.overlap(target, s.penetrationOverlapCheckInflation);
  if (!overlaps.length) copy(p, target);
  else {
    move(q, p, adjustment, cm.work.hits[10]);
    if (p.x === start.x && p.y === start.y && p.z === start.z) {
      const next = q.sweep(p, adjustment);
      if (next?.startPenetrating) {
        const amount =
          (next.depth > 0 ? next.depth : s.penetrationPullbackDistance) +
          s.penetrationPullbackDistance;
        target.x = adjustment.x + next.normal.x * amount;
        target.y = adjustment.y + next.normal.y * amount;
        target.z = adjustment.z + next.normal.z * amount;
        move(q, p, target, cm.work.hits[10]);
      }
      if (p.x === start.x && p.y === start.y && p.z === start.z) {
        target.x = adjustment.x + delta.x;
        target.y = adjustment.y + delta.y;
        target.z = adjustment.z + delta.z;
        move(q, p, target, cm.work.hits[10]);
        if (p.x === start.x && p.y === start.y && p.z === start.z && dot(delta, adjustment) > 0)
          move(q, p, delta, cm.work.hits[10]);
      }
    }
  }
  const moved = p.x !== start.x || p.y !== start.y || p.z !== start.z;
  if (moved) cm.justTeleported = true;
  return moved;
}

/**
 * SafeMove retries the original full displacement once after depenetration.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param p Mutable capsule centre in metres.
 * @param d Requested displacement in metres.
 * @param out Preallocated destination.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example safeMove(cm, query, position, delta, cm.work.hits[0]);
 */
export function safeMove(
  cm: CharacterMovement,
  q: MoveQuery,
  p: Vec3,
  d: Vec3,
  out: SweepHit,
): SweepHit | null {
  const hit = move(q, p, d, out);
  if (hit?.startPenetrating && resolvePenetration(cm, q, p, d, hit)) return move(q, p, d, out);
  return hit;
}
