import type { Vec3 } from '../types.js';
import type { CharacterMovement, MoveQuery, SweepHit } from './types.js';
import { safeMove } from './safeMove.js';
import { isWalkable } from './floor.js';
import { copy, dot } from './work.js';

/**
 * Project onto a contact plane, with grounded steep-wall and falling slope-boost rules.
 *
 * @param cm Mover state and preallocated scratch.
 * @param out Preallocated destination.
 * @param delta Requested displacement in metres.
 * @param fraction Unconsumed movement fraction.
 * @param normal Unit contact normal pointing out of the obstacle.
 * @param walkable Effective surface policy after any slope override.
 * @example slideVector(cm, out, delta, 0.5, hit.normal);
 */
export function slideVector(
  cm: CharacterMovement,
  out: Vec3,
  delta: Vec3,
  fraction: number,
  normal: Vec3,
  walkable: boolean = normal.y >= cm.settings.walkableFloorZ,
): void {
  const originalY = delta.y;
  const n = cm.work.v[24];
  copy(n, normal);
  if (cm.mode === 'walking') {
    if (n.y > 0 && !walkable) n.y = 0;
    else if (n.y < 0 && cm.currentFloor.floorDist < cm.settings.minFloorDist) {
      const floor = cm.currentFloor.hit.normal;
      if (dot(delta, floor) < 0 && floor.y < 1 - 1e-6) copy(n, floor);
      n.y = 0;
    }
    const length = Math.hypot(n.x, n.y, n.z);
    if (length > 0) {
      n.x /= length;
      n.y /= length;
      n.z /= length;
    }
  }
  const into = dot(delta, n);
  out.x = (delta.x - n.x * into) * fraction;
  out.y = (delta.y - n.y * into) * fraction;
  out.z = (delta.z - n.z * into) * fraction;
  if (cm.mode === 'falling' && out.y > originalY * fraction) {
    const ox = out.x,
      oz = out.z,
      limit = originalY * fraction;
    const scale = limit > 0 ? limit / out.y : 0;
    out.x *= scale;
    out.y *= scale;
    out.z *= scale;
    const nx = n.x,
      nz = n.z,
      horizontal = nx * nx + nz * nz;
    const rx = ox - out.x,
      rz = oz - out.z;
    const wall = horizontal > 1e-12 ? (rx * nx + rz * nz) / horizontal : 0;
    out.x += rx - nx * wall;
    out.z += rz - nz * wall;
  }
}

/**
 * TwoWallAdjust preserves the crease and prevents reversing into the first wall.
 *
 * @param cm Mover state and preallocated scratch.
 * @param out Preallocated destination.
 * @param previous Previous blocking contact normal.
 * @param hit Blocking contact being processed.
 * @example twoWallAdjust(cm, delta, oldNormal, hit);
 */
export function twoWallAdjust(
  cm: CharacterMovement,
  out: Vec3,
  previous: Vec3,
  hit: SweepHit,
): void {
  const n = hit.normal,
    x = out.x,
    y = out.y,
    z = out.z,
    fraction = 1 - hit.time;
  if (dot(previous, n) <= 0) {
    let cx = n.y * previous.z - n.z * previous.y,
      cy = n.z * previous.x - n.x * previous.z,
      cz = n.x * previous.y - n.y * previous.x;
    const length = Math.hypot(cx, cy, cz);
    if (length > 1e-8) {
      cx /= length;
      cy /= length;
      cz /= length;
    }
    const along = (x * cx + y * cy + z * cz) * fraction;
    out.x = cx * along;
    out.y = cy * along;
    out.z = cz * along;
  } else {
    slideVector(cm, out, out, fraction, n, isWalkable(cm, hit));
    if (out.x * x + out.y * y + out.z * z <= 0) {
      out.x = 0;
      out.y = 0;
      out.z = 0;
    }
    if (dot(previous, n) > 0.9999) {
      out.x += n.x * 0.0001;
      out.y += n.y * 0.0001;
      out.z += n.z * 0.0001;
    }
  }
  if (cm.mode === 'walking') {
    if (out.y > 0) {
      if (n.y > 1e-6 && isWalkable(cm, hit)) {
        const length = Math.hypot(out.x, out.y, out.z);
        const scaledY = length > 0 ? (out.y / length) * Math.hypot(x, y, z) : 0;
        out.x = x * fraction;
        out.y = (scaledY / n.y) * fraction;
        out.z = z * fraction;
        if (out.y > cm.settings.maxStepHeight) {
          const scale = cm.settings.maxStepHeight / out.y;
          out.x *= scale;
          out.y *= scale;
          out.z *= scale;
        }
      } else out.y = 0;
    } else if (cm.currentFloor.floorDist < cm.settings.minFloorDist) out.y = 0;
  }
}

/**
 * Sweep a slide, then at most one crease adjustment; returns consumed remaining fraction.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param p Mutable capsule centre in metres.
 * @param d Requested displacement in metres.
 * @param hit Blocking contact being processed.
 * @returns Computed result; caller owns or borrows it as described above.
 * @example slideAlongSurface(cm, query, position, delta, hit);
 */
export function slideAlongSurface(
  cm: CharacterMovement,
  q: MoveQuery,
  p: Vec3,
  d: Vec3,
  hit: SweepHit,
): number {
  const slide = cm.work.v[25],
    normal = cm.work.v[26];
  copy(normal, hit.normal);
  slideVector(cm, slide, d, 1 - hit.time, normal, isWalkable(cm, hit));
  if (dot(slide, d) <= 0) return 0;
  const second = safeMove(cm, q, p, slide, cm.work.hits[8]);
  if (!second) return 1;
  const consumed = second.time;
  twoWallAdjust(cm, slide, normal, second);
  if (Math.hypot(slide.x, slide.y, slide.z) < 1e-5 || dot(slide, d) <= 0) return consumed;
  const third = safeMove(cm, q, p, slide, cm.work.hits[9]);
  return Math.min(1, consumed + (third?.time ?? 1) * (1 - consumed));
}
