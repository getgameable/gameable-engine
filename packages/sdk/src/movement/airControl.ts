import type { Vec3 } from '../types.js';
import type { CharacterMovement, SweepHit } from './types.js';
import { copy, dot } from './work.js';

/**
 * Limit air acceleration at an unlandable surface, without changing gravity or inertia.
 *
 * @param cm Movement tolerances.
 * @param out Preallocated limited acceleration.
 * @param acceleration Air-control contribution, excluding no-input friction and gravity.
 * @param hit Blocking contact after landing validation failed.
 * @example limitAirControl(cm, limited, airAcceleration, hit);
 */
export function limitAirControl(
  cm: CharacterMovement,
  out: Vec3,
  acceleration: Vec3,
  hit: SweepHit,
): void {
  copy(out, acceleration);
  if (hit.startPenetrating) {
    if (dot(out, hit.normal) <= 0) out.x = out.y = out.z = 0;
    return;
  }
  if (hit.normal.y <= cm.settings.verticalSlopeNormalZ) return;
  const n = hit.normal,
    lengthSquared = n.x * n.x + n.z * n.z;
  const into = out.x * n.x + out.z * n.z;
  if (into < 0 && lengthSquared > 1e-12) {
    out.x -= (n.x * into) / lengthSquared;
    out.z -= (n.z * into) / lengthSquared;
  }
}
