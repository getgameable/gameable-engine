import { softPlatforms } from '../actors/premade/gameplay/softPlatform';
import { Transform as T } from '../ecs';
import type { CharacterMovementState } from '../actors/premade/components/characterMovementState';
import type { MoveQuery, SweepHit } from './types';
import type { Vec3 } from '../types';

/**
 * Add analytic one-way top surfaces to host collision queries. Sensors never obscure solid hits.
 *
 * @param base Blocking geometry query.
 * @param state Character-owned solver scratch and drop timer.
 * @returns Allocation-free query wrapper.
 * @example state.query = softPlatformQuery(state.query, state);
 */
export function softPlatformQuery(base: MoveQuery, state: CharacterMovementState): MoveQuery {
  const hit: SweepHit = {
    time: 0,
    distance: 0,
    normal: { x: 0, y: 1, z: 0 },
    point: { x: 0, y: 0, z: 0 },
    entity: 0,
    startPenetrating: false,
    depth: 0,
  };
  function surface(p: Vec3, d: Vec3, radius: number, half: number, solid: SweepHit | null) {
    if (state.dropSeconds > 0 || state.cm.velocity.y > 0 || d.y >= 0) return solid;
    let best = solid?.time ?? 1;
    let found = false;
    const list = softPlatforms();
    for (let i = 0; i < list.length; i++) {
      const a = list[i],
        e = a.entity;
      const top = T.y[e] + 0.15 * Math.abs(T.sy[e]);
      const bottom = p.y - radius - half;
      if (bottom < top - 0.03) continue;
      const t = Math.max(0, (top - bottom) / d.y);
      if (t > best) continue;
      const x = p.x + d.x * t,
        z = p.z + d.z * t;
      if (
        Math.abs(x - T.x[e]) > 2 * Math.abs(T.sx[e]) + radius ||
        Math.abs(z - T.z[e]) > Math.abs(T.sz[e]) + radius
      )
        continue;
      best = t;
      found = true;
      hit.entity = e;
      hit.point.x = x;
      hit.point.y = top;
      hit.point.z = z;
    }
    if (!found) return solid;
    hit.time = best;
    hit.distance = Math.hypot(d.x, d.y, d.z) * best;
    return hit;
  }
  // Wrap only the optional queries the base has: callers test for their presence.
  const query: MoveQuery = {
    sweep(p, d) {
      return surface(p, d, state.capsule.radius, state.capsule.halfHeight, base.sweep(p, d));
    },
    overlap(at, inflation) {
      return base.overlap(at, inflation);
    },
  };
  if (base.sweepCapsule)
    query.sweepCapsule = (p, d, c) =>
      surface(p, d, c.radius, c.halfHeight, base.sweepCapsule?.(p, d, c) ?? null);
  if (base.sweepFloorBox)
    query.sweepFloorBox = (p, d, r, h, rotated) =>
      surface(p, d, 0, h, base.sweepFloorBox?.(p, d, r, h, rotated) ?? null);
  if (base.raycast) query.raycast = (p, d) => surface(p, d, 0, 0, base.raycast?.(p, d) ?? null);
  return query;
}
