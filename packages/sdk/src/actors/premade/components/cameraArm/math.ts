import type { Quat } from '../../../../types';

/**
 * Extract YXZ pitch/yaw/roll without allocating.
 *
 * @param q Unit quaternion.
 * @param out Reusable pitch, yaw and roll buffer.
 * @returns Nothing; out is overwritten.
 *
 * @example angles(q, out);
 */
export function angles(q: Quat, out: number[]): void {
  const sinPitch = Math.max(-1, Math.min(1, 2 * (q.w * q.x - q.y * q.z)));
  out[0] = Math.asin(sinPitch);
  if (Math.abs(sinPitch) < 0.9999999) {
    out[1] = Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
    out[2] = Math.atan2(2 * (q.x * q.y + q.w * q.z), 1 - 2 * (q.x * q.x + q.z * q.z));
  } else {
    out[1] = Math.atan2(2 * (q.w * q.y - q.x * q.z), 1 - 2 * (q.y * q.y + q.z * q.z));
    out[2] = 0;
  }
}

/**
 * Write a YXZ quaternion.
 *
 * @param q Quaternion to overwrite.
 * @param pitch Pitch in radians.
 * @param yaw Yaw in radians.
 * @param roll Roll in radians.
 * @returns Nothing; q is overwritten.
 *
 * @example fromAngles(q, pitch, yaw, roll);
 */
export function fromAngles(q: Quat, pitch: number, yaw: number, roll: number): void {
  const c1 = Math.cos(pitch / 2),
    s1 = Math.sin(pitch / 2);
  const c2 = Math.cos(yaw / 2),
    s2 = Math.sin(yaw / 2);
  const c3 = Math.cos(roll / 2),
    s3 = Math.sin(roll / 2);
  q.x = s1 * c2 * c3 + c1 * s2 * s3;
  q.y = c1 * s2 * c3 - s1 * c2 * s3;
  q.z = c1 * c2 * s3 - s1 * s2 * c3;
  q.w = c1 * c2 * c3 + s1 * s2 * s3;
}

/**
 * Shortest-path spherical interpolation into shared storage.
 *
 * @param out Quaternion to overwrite; may alias either input.
 * @param a Starting quaternion.
 * @param b Target quaternion.
 * @param alpha Interpolation fraction.
 * @returns Nothing; out is overwritten.
 *
 * @example slerp(out, a, b, 0.5);
 */
export function slerp(out: Quat, a: Quat, b: Quat, alpha: number): void {
  let dot = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  const sign = dot < 0 ? -1 : 1;
  dot = Math.min(1, Math.abs(dot));
  let x = 1 - alpha,
    y = alpha;
  if (dot < 0.9995) {
    const theta = Math.acos(dot),
      sin = Math.sin(theta);
    x = Math.sin((1 - alpha) * theta) / sin;
    y = Math.sin(alpha * theta) / sin;
  }
  y *= sign;
  const qx = a.x * x + b.x * y,
    qy = a.y * x + b.y * y;
  const qz = a.z * x + b.z * y,
    qw = a.w * x + b.w * y;
  const inverse = 1 / Math.hypot(qx, qy, qz, qw);
  out.x = qx * inverse;
  out.y = qy * inverse;
  out.z = qz * inverse;
  out.w = qw * inverse;
}
