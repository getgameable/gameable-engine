/**
 * Quaternion and rotation-vector arithmetic on packed arrays (x y z w), for the motion
 * system's hot paths: nothing here allocates.
 */

/**
 * `out[o..] = a[i..] * b[j..]` (apply `b`, then `a`).
 *
 * @param a Left quaternions.
 * @param i Offset into `a`.
 * @param b Right quaternions.
 * @param j Offset into `b`.
 * @param out Result.
 * @param o Offset into `out`.
 */
export function qmul(
  a: ArrayLike<number>,
  i: number,
  b: ArrayLike<number>,
  j: number,
  out: Float32Array | number[],
  o: number,
): void {
  const ax = a[i];
  const ay = a[i + 1];
  const az = a[i + 2];
  const aw = a[i + 3];
  const bx = b[j];
  const by = b[j + 1];
  const bz = b[j + 2];
  const bw = b[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/**
 * The rotation vector (axis times angle, radians) of `a * inverse(b)`: what turns `b` into
 * `a`, the short way round.
 *
 * @param a The rotation arrived at.
 * @param i Offset into `a`.
 * @param b The rotation come from.
 * @param j Offset into `b`.
 * @param out Three numbers.
 * @param o Offset into `out`.
 */
export function qdiff(
  a: ArrayLike<number>,
  i: number,
  b: ArrayLike<number>,
  j: number,
  out: Float32Array,
  o: number,
): void {
  // a * conj(b)
  const ax = a[i];
  const ay = a[i + 1];
  const az = a[i + 2];
  const aw = a[i + 3];
  const bx = -b[j];
  const by = -b[j + 1];
  const bz = -b[j + 2];
  const bw = b[j + 3];
  let x = aw * bx + ax * bw + ay * bz - az * by;
  let y = aw * by - ax * bz + ay * bw + az * bx;
  let z = aw * bz + ax * by - ay * bx + az * bw;
  let w = aw * bw - ax * bx - ay * by - az * bz;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  const s = Math.hypot(x, y, z);
  if (s < 1e-8) {
    out[o] = 2 * x;
    out[o + 1] = 2 * y;
    out[o + 2] = 2 * z;
    return;
  }
  const k = (2 * Math.atan2(s, w)) / s;
  out[o] = x * k;
  out[o + 1] = y * k;
  out[o + 2] = z * k;
}

/**
 * `out = exp(v) * q`: the rotation `q` turned further by the rotation vector `v`.
 *
 * @param v Rotation vectors.
 * @param i Offset into `v`.
 * @param q Quaternions.
 * @param j Offset into `q`.
 * @param out Result.
 * @param o Offset into `out`.
 */
export function qturn(
  v: ArrayLike<number>,
  i: number,
  q: ArrayLike<number>,
  j: number,
  out: Float32Array,
  o: number,
): void {
  const vx = v[i];
  const vy = v[i + 1];
  const vz = v[i + 2];
  const angle = Math.hypot(vx, vy, vz);
  if (angle < 1e-8) {
    out[o] = q[j];
    out[o + 1] = q[j + 1];
    out[o + 2] = q[j + 2];
    out[o + 3] = q[j + 3];
    return;
  }
  const k = Math.sin(angle / 2) / angle;
  const ax = vx * k;
  const ay = vy * k;
  const az = vz * k;
  const aw = Math.cos(angle / 2);
  const bx = q[j];
  const by = q[j + 1];
  const bz = q[j + 2];
  const bw = q[j + 3];
  out[o] = aw * bx + ax * bw + ay * bz - az * by;
  out[o + 1] = aw * by - ax * bz + ay * bw + az * bx;
  out[o + 2] = aw * bz + ax * by - ay * bx + az * bw;
  out[o + 3] = aw * bw - ax * bx - ay * by - az * bz;
}

/**
 * `out = normalise(lerp(a, b, t))`, the short way round: between two neighbouring frames
 * this is as good as a slerp.
 *
 * @param a From.
 * @param i Offset into `a`.
 * @param b To.
 * @param j Offset into `b`.
 * @param t 0 to 1.
 * @param out Result.
 * @param o Offset into `out`.
 */
export function qnlerp(
  a: ArrayLike<number>,
  i: number,
  b: ArrayLike<number>,
  j: number,
  t: number,
  out: Float32Array,
  o: number,
): void {
  const dot = a[i] * b[j] + a[i + 1] * b[j + 1] + a[i + 2] * b[j + 2] + a[i + 3] * b[j + 3];
  const s = dot < 0 ? -t : t;
  const u = 1 - t;
  const x = a[i] * u + b[j] * s;
  const y = a[i + 1] * u + b[j + 1] * s;
  const z = a[i + 2] * u + b[j + 2] * s;
  const w = a[i + 3] * u + b[j + 3] * s;
  const l = Math.hypot(x, y, z, w) || 1;
  out[o] = x / l;
  out[o + 1] = y / l;
  out[o + 2] = z / l;
  out[o + 3] = w / l;
}

/**
 * Rotate the vector `(x, y, z)` by a quaternion.
 *
 * @param q Quaternions.
 * @param i Offset into `q`.
 * @param x The vector's x.
 * @param y The vector's y.
 * @param z The vector's z.
 * @param out Three numbers.
 * @param o Offset into `out`.
 */
export function qrotate(
  q: ArrayLike<number>,
  i: number,
  x: number,
  y: number,
  z: number,
  out: Float32Array | number[],
  o: number,
): void {
  const qx = q[i];
  const qy = q[i + 1];
  const qz = q[i + 2];
  const qw = q[i + 3];
  const tx = 2 * (qy * z - qz * y);
  const ty = 2 * (qz * x - qx * z);
  const tz = 2 * (qx * y - qy * x);
  out[o] = x + qw * tx + (qy * tz - qz * ty);
  out[o + 1] = y + qw * ty + (qz * tx - qx * tz);
  out[o + 2] = z + qw * tz + (qx * ty - qy * tx);
}

/**
 * An angle brought into `(-pi, pi]`.
 *
 * @param a Radians.
 * @returns The same turn, the short way round.
 */
export function wrapAngle(a: number): number {
  let r = a % (2 * Math.PI);
  if (r > Math.PI) r -= 2 * Math.PI;
  else if (r <= -Math.PI) r += 2 * Math.PI;
  return r;
}

/**
 * The damping of a critically damped spring that halves its offset every `halflife`
 * seconds.
 *
 * @param halflife Seconds.
 * @returns Half the damping: the `y` of the exact decay.
 */
export function halflifeToY(halflife: number): number {
  return (4 * Math.LN2) / (halflife + 1e-5) / 2;
}
