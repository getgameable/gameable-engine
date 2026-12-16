import type { JoltInstance } from '../jolt';
import type { PhysicsWorld, Vec3 } from '../world';
import type { ShapeQueryFilter } from '../queryFilter';
import type { VehicleContact, VehicleWheel } from './handlingTypes';

/**
 * Persistent contact scratch; every ray result is copied before the next query.
 *
 * @example
 * const contact = new ArcadeContact();
 * console.log(contact.supported); // false
 */
export class ArcadeContact implements VehicleContact {
  supported = false;
  compression = 0;
  compressionVelocity = 0;
  forwardSpeed = 0;
  lateralSpeed = 0;
  forwardSlip = 0;
  support = 0;
  readonly point: [number, number, number] = [0, 0, 0];
  readonly normal: [number, number, number] = [0, 1, 0];
  readonly forward: [number, number, number] = [0, 0, 1];
  readonly lateral: [number, number, number] = [1, 0, 0];
  readonly origin: [number, number, number] = [0, 0, 0];

  /**
   * Sample suspension and relative point motion using caller-owned native scratch.
   *
   * @param world - Owning physics world.
   * @param wheel - Validated geometry and suspension tuning.
   * @param pose - World-space pose.
   * @param right - Chassis local X in world space.
   * @param up - Chassis local Y in world space.
   * @param forward - Chassis local Z in world space.
   * @param steer - Smoothed wheel steering angle in radians.
   * @param mask - Accepted support layers.
   * @param filter - Self, sensor and reciprocal-mask policy.
   * @param chassis - Dynamic chassis body.
   * @param bodyOf - Resolve a live support body.
   * @param velocity - Reused relative velocity scratch.
   * @param down - Reused chassis-down ray direction.
   */
  sample(
    world: PhysicsWorld,
    wheel: VehicleWheel,
    pose: Float32Array,
    right: Vec3,
    up: Vec3,
    forward: Vec3,
    steer: number,
    mask: number,
    filter: ShapeQueryFilter,
    chassis: JoltInstance<'Body'>,
    bodyOf: (id: number) => JoltInstance<'Body'> | null,
    velocity: [number, number, number],
    down: [number, number, number],
  ): void {
    for (let k = 0; k < 3; k++) {
      this.origin[k] =
        pose[k] + right[k] * wheel.mount[0] + up[k] * wheel.mount[1] + forward[k] * wheel.mount[2];
      down[k] = -up[k];
    }
    const reach = wheel.restLength + wheel.radius;
    const hit = world.raycast(this.origin, down, reach, mask, filter);
    this.supported = hit !== null;
    this.support = hit?.body ?? 0;
    this.compression = hit ? reach - hit.distance : 0;
    this.forwardSpeed = this.lateralSpeed = this.compressionVelocity = 0;
    this.forwardSlip = 0;
    if (!hit) return;
    this.point[0] = hit.px;
    this.point[1] = hit.py;
    this.point[2] = hit.pz;
    this.normal[0] = hit.nx;
    this.normal[1] = hit.ny;
    this.normal[2] = hit.nz;
    // Positive steering is right (local -X for a +Z-facing vehicle).
    const angle = wheel.steer ? -steer : 0;
    let projection = 0;
    for (let k = 0; k < 3; k++) {
      this.forward[k] = forward[k] * Math.cos(angle) + right[k] * Math.sin(angle);
      projection += this.forward[k] * this.normal[k];
    }
    for (let k = 0; k < 3; k++) this.forward[k] -= projection * this.normal[k];
    const length = Math.hypot(this.forward[0], this.forward[1], this.forward[2]) || 1;
    for (let k = 0; k < 3; k++) this.forward[k] /= length;
    const n = this.normal,
      f = this.forward,
      l = this.lateral;
    l[0] = n[1] * f[2] - n[2] * f[1];
    l[1] = n[2] * f[0] - n[0] * f[2];
    l[2] = n[0] * f[1] - n[1] * f[0];
    pointVelocity(chassis, this.point, velocity);
    let x = velocity[0],
      y = velocity[1],
      z = velocity[2];
    const support = bodyOf(this.support);
    if (support) {
      pointVelocity(support, this.point, velocity);
      x -= velocity[0];
      y -= velocity[1];
      z -= velocity[2];
    }
    this.forwardSpeed = x * f[0] + y * f[1] + z * f[2];
    this.lateralSpeed = x * l[0] + y * l[1] + z * l[2];
    this.compressionVelocity = -(x * up[0] + y * up[1] + z * up[2]);
  }
}

/**
 * Quaternion columns, with no temporary vectors.
 *
 * @example
 * const right = [0, 0, 0], up = [0, 0, 0], forward = [0, 0, 0];
 * chassisAxes(new Float32Array([0, 0, 0, 0, 0, 0, 1]), right, up, forward);
 *
 * @param p - Packed world pose.
 * @param r - Destination for the local X axis.
 * @param u - Destination for the local Y axis.
 * @param f - Destination for the local Z axis.
 */
export function chassisAxes(p: Float32Array, r: number[], u: number[], f: number[]): void {
  const x = p[3],
    y = p[4],
    z = p[5],
    w = p[6];
  r[0] = 1 - 2 * (y * y + z * z);
  r[1] = 2 * (x * y + w * z);
  r[2] = 2 * (x * z - w * y);
  u[0] = 2 * (x * y - w * z);
  u[1] = 1 - 2 * (x * x + z * z);
  u[2] = 2 * (y * z + w * x);
  f[0] = 2 * (x * z + w * y);
  f[1] = 2 * (y * z - w * x);
  f[2] = 1 - 2 * (x * x + y * y);
}

/**
 * Include angular motion at a world-space contact without native value returns.
 *
 * @param body - Existing dynamic body handle.
 * @param point - World-space contact in metres.
 * @param out - Caller-owned velocity destination.
 */
function pointVelocity(body: JoltInstance<'Body'>, point: Vec3, out: number[]): void {
  const p = body.GetCenterOfMassPosition();
  const x = point[0] - p.GetX(),
    y = point[1] - p.GetY(),
    z = point[2] - p.GetZ();
  const a = body.GetAngularVelocity();
  const ax = a.GetX(),
    ay = a.GetY(),
    az = a.GetZ();
  const v = body.GetLinearVelocity();
  out[0] = v.GetX() + ay * z - az * y;
  out[1] = v.GetY() + az * x - ax * z;
  out[2] = v.GetZ() + ax * y - ay * x;
}
