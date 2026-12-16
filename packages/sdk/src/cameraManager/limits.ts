import type { Quat, Vec3 } from '../types';

/**
 * Radian view limits in YXZ order.
 *
 * @example const limits = makeLimits();
 */
export function makeLimits() {
  return {
    viewPitchMin: -Math.PI / 2,
    viewPitchMax: Math.PI / 2,
    viewYawMin: -Math.PI,
    viewYawMax: Math.PI,
    viewRollMin: -Math.PI,
    viewRollMax: Math.PI,
  };
}
/**
 * Clamp angles in place.
 *
 * @param v
 * @param limits
 * @example limitRotation(angles, limits);
 */
export function limitRotation(v: Vec3, limits: ReturnType<typeof makeLimits>): void {
  v.x = Math.max(limits.viewPitchMin, Math.min(limits.viewPitchMax, v.x));
  v.y = Math.max(limits.viewYawMin, Math.min(limits.viewYawMax, v.y));
  v.z = Math.max(limits.viewRollMin, Math.min(limits.viewRollMax, v.z));
}
/**
 * Convert a quaternion to YXZ camera angles without allocations.
 *
 * @param q
 * @param out
 * @example rotationAngles(rotation, angles);
 */
export function rotationAngles(q: Quat, out: Vec3): void {
  out.x = Math.asin(Math.max(-1, Math.min(1, 2 * (q.w * q.x - q.y * q.z))));
  if (Math.abs(Math.cos(out.x)) > 0.00001) {
    out.y = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    out.z = Math.atan2(2 * (q.x * q.y + q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z));
  } else {
    out.y = Math.atan2(2 * (q.w * q.y - q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
    out.z = 0;
  }
}
/**
 * Write YXZ camera angles to a quaternion.
 *
 * @param v
 * @param q
 * @example anglesRotation(angles, rotation);
 */
export function anglesRotation(v: Vec3, q: Quat): void {
  const c1 = Math.cos(v.x / 2),
    c2 = Math.cos(v.y / 2),
    c3 = Math.cos(v.z / 2);
  const s1 = Math.sin(v.x / 2),
    s2 = Math.sin(v.y / 2),
    s3 = Math.sin(v.z / 2);
  q.x = s1 * c2 * c3 + c1 * s2 * s3;
  q.y = c1 * s2 * c3 - s1 * c2 * s3;
  q.z = c1 * c2 * s3 - s1 * s2 * c3;
  q.w = c1 * c2 * c3 + s1 * s2 * s3;
}
