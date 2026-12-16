import type { Vec3 } from '../types.js';
import type { CharacterMovement, MoveQuery } from './types.js';
import { safeMove } from './safeMove.js';
import { isWalkable } from './floor.js';
import { copyHit } from './work.js';

/**
 * Maintain the 1.9–2.4 cm support gap, without converting correction into velocity.
 *
 * @param cm Mover state and preallocated scratch.
 * @param q Blocking-world query adapter.
 * @param p Mutable capsule centre in metres.
 * @example adjustFloorHeight(cm, query, position);
 */
export function adjustFloorHeight(cm: CharacterMovement, q: MoveQuery, p: Vec3): void {
  const f = cm.currentFloor,
    s = cm.settings;
  if (!f.walkableFloor) return;
  if (f.lineTrace && f.floorDist < s.minFloorDist && f.lineDist >= s.minFloorDist) return;
  const distance = f.lineTrace ? f.lineDist : f.floorDist;
  if (distance >= s.minFloorDist && distance <= s.maxFloorDist) return;
  const d = cm.work.v[28];
  d.x = 0;
  d.z = 0;
  d.y = (s.minFloorDist + s.maxFloorDist) / 2 - distance;
  const oldY = p.y;
  const hit = safeMove(cm, q, p, d, cm.work.hits[7]);
  f.floorDist += p.y - oldY;
  if (f.lineTrace) f.lineDist += p.y - oldY;
  if (hit && d.y < 0 && isWalkable(cm, hit)) {
    copyHit(f.hit, hit);
    f.lineTrace = false;
    f.walkableFloor = true;
  }
  if (distance < 0 || !s.maintainHorizontalGroundVelocity) cm.justTeleported = true;
  cm.forceNextFloorCheck = true;
}
