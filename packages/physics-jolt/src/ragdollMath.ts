/**
 * The few point and turn sums the ragdoll does, without three.js.
 *
 * The physics package runs headless on a game server, where three.js is never loaded: a
 * dedicated game server imports this package's root, and
 * `wasm-host/src/server/threeFree.test.ts` and this package's `headless.test.ts` and
 * `ragdollHeadless.test.ts` count the loads of `three/webgpu` (zero). The ragdoll was written
 * against three's `Vector3` and `Quaternion`; the two classes here are those, cut down to the
 * methods the ragdoll calls, each the same arithmetic as three r186's in the same order, so a
 * ragdoll falls to the same numbers as it did on three's (`ragdollMath.test.ts` holds every
 * method to three's on random input, and a whole fall to three's, number for number). They
 * keep three's names so the ragdoll reads as the studio's, which uses three's.
 *
 * Where they read a point or a turn they take anything with `x y z` (or `x y z w`), so a
 * caller's three.js objects pass straight in.
 */

/** A point or a direction: three's `Vector3` is one, and so is this module's. */
export interface Vector3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A turn, xyzw: three's `Quaternion` is one, and so is this module's. */
export interface QuaternionLike {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

/** A turn that can be written in place: three's `Quaternion` is one, and so is this module's. */
export interface QuaternionSettable {
  /**
   * Write the turn.
   *
   * @param x The x part.
   * @param y The y part.
   * @param z The z part.
   * @param w The w part.
   */
  set(x: number, y: number, z: number, w: number): unknown;
}

/** A point or a direction, as three's `Vector3` (r186) for the methods the ragdoll uses. */
export class Vector3 implements Vector3Like {
  x: number;
  y: number;
  z: number;

  /**
   * A vector, zero when no parts are given.
   *
   * @param x The x part.
   * @param y The y part.
   * @param z The z part.
   */
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }

  /**
   * Set the parts.
   *
   * @param x The x part.
   * @param y The y part.
   * @param z The z part.
   * @returns This.
   */
  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }

  /**
   * A new vector with the same parts.
   *
   * @returns The copy.
   */
  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }

  /**
   * Take another vector's parts.
   *
   * @param v The vector.
   * @returns This.
   */
  copy(v: Vector3Like): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }

  /**
   * Add a vector.
   *
   * @param v The vector.
   * @returns This.
   */
  add(v: Vector3Like): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }

  /**
   * Add a vector times a number.
   *
   * @param v The vector.
   * @param s The number.
   * @returns This.
   */
  addScaledVector(v: Vector3Like, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }

  /**
   * Take a vector away.
   *
   * @param v The vector.
   * @returns This.
   */
  sub(v: Vector3Like): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }

  /**
   * Set to `a - b`.
   *
   * @param a The first.
   * @param b The one taken away.
   * @returns This.
   */
  subVectors(a: Vector3Like, b: Vector3Like): this {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }

  /**
   * Multiply by a number.
   *
   * @param scalar The number.
   * @returns This.
   */
  multiplyScalar(scalar: number): this {
    this.x *= scalar;
    this.y *= scalar;
    this.z *= scalar;
    return this;
  }

  /**
   * Turn by a quaternion, assumed of unit length (three's sum: `v + 2w (q x v) + 2 q x (q x v)`).
   *
   * @param q The turn.
   * @returns This.
   */
  applyQuaternion(q: QuaternionLike): this {
    const vx = this.x;
    const vy = this.y;
    const vz = this.z;
    const qx = q.x;
    const qy = q.y;
    const qz = q.z;
    const qw = q.w;
    // t = 2 * cross( q.xyz, v );
    const tx = 2 * (qy * vz - qz * vy);
    const ty = 2 * (qz * vx - qx * vz);
    const tz = 2 * (qx * vy - qy * vx);
    // v + q.w * t + cross( q.xyz, t );
    this.x = vx + qw * tx + qy * tz - qz * ty;
    this.y = vy + qw * ty + qz * tx - qx * tz;
    this.z = vz + qw * tz + qx * ty - qy * tx;
    return this;
  }

  /**
   * The dot product.
   *
   * @param v The other vector.
   * @returns The number.
   */
  dot(v: Vector3Like): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }

  /** @returns The squared length. */
  lengthSq(): number {
    return this.dot(this);
  }

  /** @returns This vector, reversed in place. */
  negate(): this {
    return this.multiplyScalar(-1);
  }

  /**
   * The length.
   *
   * @returns The number.
   */
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z);
  }

  /**
   * To unit length; a zero vector stays zero (three divides by `length() || 1`).
   *
   * @returns This.
   */
  normalize(): this {
    return this.multiplyScalar(1 / (this.length() || 1));
  }

  /**
   * Set to the cross product `a x b`.
   *
   * @param a The first.
   * @param b The second.
   * @returns This.
   */
  crossVectors(a: Vector3Like, b: Vector3Like): this {
    const ax = a.x;
    const ay = a.y;
    const az = a.z;
    const bx = b.x;
    const by = b.y;
    const bz = b.z;
    this.x = ay * bz - az * by;
    this.y = az * bx - ax * bz;
    this.z = ax * by - ay * bx;
    return this;
  }

  /**
   * The distance to a point.
   *
   * @param v The point.
   * @returns The number.
   */
  distanceTo(v: Vector3Like): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }
}

/** A turn, xyzw, as three's `Quaternion` (r186) for the methods the ragdoll uses. */
export class Quaternion implements QuaternionLike, QuaternionSettable {
  x: number;
  y: number;
  z: number;
  w: number;

  /**
   * A turn, none when no parts are given.
   *
   * @param x The x part.
   * @param y The y part.
   * @param z The z part.
   * @param w The w part.
   */
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }

  /**
   * Set the parts.
   *
   * @param x The x part.
   * @param y The y part.
   * @param z The z part.
   * @param w The w part.
   * @returns This.
   */
  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }

  /**
   * Take another turn's parts.
   *
   * @param q The turn.
   * @returns This.
   */
  copy(q: QuaternionLike): this {
    this.x = q.x;
    this.y = q.y;
    this.z = q.z;
    this.w = q.w;
    return this;
  }

  /**
   * The turn from one direction to another, both of unit length. Opposite directions
   * (`from . to + 1` under 1e-8, three's epsilon of r186) turn half way round an axis
   * square to `from`, picked as three picks it.
   *
   * @param vFrom The direction from, unit.
   * @param vTo The direction to, unit.
   * @returns This.
   */
  setFromUnitVectors(vFrom: Vector3Like, vTo: Vector3Like): this {
    let r = vFrom.x * vTo.x + vFrom.y * vTo.y + vFrom.z * vTo.z + 1;
    if (r < 1e-8) {
      // vFrom and vTo point in opposite directions
      r = 0;
      if (Math.abs(vFrom.x) > Math.abs(vFrom.z)) {
        this.x = -vFrom.y;
        this.y = vFrom.x;
        this.z = 0;
        this.w = r;
      } else {
        this.x = 0;
        this.y = -vFrom.z;
        this.z = vFrom.y;
        this.w = r;
      }
    } else {
      // crossVectors( vFrom, vTo )
      this.x = vFrom.y * vTo.z - vFrom.z * vTo.y;
      this.y = vFrom.z * vTo.x - vFrom.x * vTo.z;
      this.z = vFrom.x * vTo.y - vFrom.y * vTo.x;
      this.w = r;
    }
    return this.normalize();
  }

  /** @returns A copy of this rotation. */
  clone(): Quaternion {
    return new Quaternion(this.x, this.y, this.z, this.w);
  }

  /**
   * Set the rotation about a unit axis.
   *
   * @param axis The unit axis.
   * @param angle The angle in radians.
   * @returns This rotation.
   */
  setFromAxisAngle(axis: Vector3Like, angle: number): this {
    const half = angle / 2;
    const sin = Math.sin(half);
    return this.set(axis.x * sin, axis.y * sin, axis.z * sin, Math.cos(half));
  }

  /**
   * Set the rotation from the columns of an orthonormal basis.
   *
   * @param x First column.
   * @param y Second column.
   * @param z Third column.
   * @returns This rotation.
   */
  setFromBasis(x: Vector3Like, y: Vector3Like, z: Vector3Like): this {
    const trace = x.x + y.y + z.z;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1);
      return this.set((y.z - z.y) * s, (z.x - x.z) * s, (x.y - y.x) * s, 0.25 / s);
    }
    if (x.x > y.y && x.x > z.z) {
      const s = 2 * Math.sqrt(1 + x.x - y.y - z.z);
      return this.set(0.25 * s, (y.x + x.y) / s, (z.x + x.z) / s, (y.z - z.y) / s);
    }
    if (y.y > z.z) {
      const s = 2 * Math.sqrt(1 + y.y - x.x - z.z);
      return this.set((y.x + x.y) / s, 0.25 * s, (z.y + y.z) / s, (z.x - x.z) / s);
    }
    const s = 2 * Math.sqrt(1 + z.z - x.x - y.y);
    return this.set((z.x + x.z) / s, (z.y + y.z) / s, 0.25 * s, (x.y - y.x) / s);
  }

  /**
   * Spherically interpolate toward a rotation, following the shortest arc.
   *
   * @param q The destination.
   * @param t The interpolation fraction.
   * @returns This rotation.
   */
  slerp(q: QuaternionLike, t: number): this {
    const cosine = this.dot(q);
    const dot = Math.abs(cosine);
    const sign = cosine < 0 ? -1 : 1;
    let a = 1 - t;
    let b = t;
    if (dot < 0.9995) {
      const theta = Math.acos(dot);
      const sin = Math.sin(theta);
      a = Math.sin(a * theta) / sin;
      b = Math.sin(b * theta) / sin;
    }
    b *= sign;
    this.set(
      this.x * a + q.x * b,
      this.y * a + q.y * b,
      this.z * a + q.z * b,
      this.w * a + q.w * b,
    );
    return dot < 0.9995 ? this : this.normalize();
  }

  /**
   * The inverse of a turn of unit length: its conjugate, as three's `invert` is.
   *
   * @returns This.
   */
  invert(): this {
    this.x *= -1;
    this.y *= -1;
    this.z *= -1;
    return this;
  }

  /**
   * The dot product.
   *
   * @param q The other turn.
   * @returns The number.
   */
  dot(q: QuaternionLike): number {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }

  /**
   * The length.
   *
   * @returns The number.
   */
  length(): number {
    return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w);
  }

  /**
   * To unit length; a zero turn becomes none (0, 0, 0, 1), as three's does.
   *
   * @returns This.
   */
  normalize(): this {
    let l = this.length();
    if (l === 0) {
      this.x = 0;
      this.y = 0;
      this.z = 0;
      this.w = 1;
    } else {
      l = 1 / l;
      this.x = this.x * l;
      this.y = this.y * l;
      this.z = this.z * l;
      this.w = this.w * l;
    }
    return this;
  }

  /**
   * Set to this rotation multiplied on the right by `q`.
   *
   * @param q The turn on the right.
   * @returns This rotation.
   */
  multiply(q: QuaternionLike): this {
    return this.multiplyQuaternions(this, q);
  }

  /**
   * Set to `q . this` (this turn, then `q`).
   *
   * @param q The turn on the left.
   * @returns This.
   */
  premultiply(q: QuaternionLike): this {
    return this.multiplyQuaternions(q, this);
  }

  private multiplyQuaternions(a: QuaternionLike, b: QuaternionLike): this {
    const qax = a.x;
    const qay = a.y;
    const qaz = a.z;
    const qaw = a.w;
    const qbx = b.x;
    const qby = b.y;
    const qbz = b.z;
    const qbw = b.w;
    this.x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
    this.y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
    this.z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
    this.w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
    return this;
  }
}
