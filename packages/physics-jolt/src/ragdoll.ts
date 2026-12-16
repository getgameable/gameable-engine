/**
 * A ragdoll on the shared physics world: a character's parts as rigid bodies joined by
 * swing-twist joints, falling onto whatever the world holds (the place's collider, its
 * floor and walls, the crates) and never through them.
 *
 * Carried over from the Gameable studio's ragdoll (`webapp/src/viewer/ragdoll/sim.ts`, the
 * same `jolt-physics` package and version), with one change: the studio ran a physics world
 * of its own with a flat floor; here the parts live in the engine's world, so a body lands
 * where the place is. Everything the studio measured about how a body falls (the soft ends
 * of a joint's range, its viscosity, the muscles sized from what a joint carries) is kept
 * as it was.
 *
 * Every part's body frame IS its rig joint's frame: what is read back is the joint's place
 * and turn, in WORLD space.
 *
 * FLESH, not a board. When no muscle drives a joint (`drive`), its own motor is its flesh,
 * solved inside the physics with everything else (stable, and a body at rest can go to
 * sleep):
 *
 * - its range is SOFT at the ends: the hard stop is `margin` past the range; past the range
 *   the motor's target is the nearest turn inside it and its spring is `SOFT` times the
 *   weight the joint carries per radian of `margin` (under its full load it comes to rest
 *   about two thirds of the way into the margin); inside the range there is no spring;
 * - it is VISCOUS: the motor's damping takes the turn of the part against its parent down
 *   at the joint's `damp` per second (a knee at 2.5, a wrist at 1.5), for all that hangs
 *   from it. The parts themselves carry hardly any damping of their own: a body falls at
 *   the speed of a body.
 *
 * The world steps every ragdoll's flesh before each of its collision steps
 * ({@link JoltRagdoll.beforeStep}), and runs three collision steps a fixed step (180 a
 * second at 60) while any ragdoll is awake: a punch lasts a few of them, a foot does not
 * tunnel through the floor.
 */
import type { JoltInstance, JoltModule, JoltShape } from './jolt.js';
// three's Vector3 and Quaternion, cut down and without three.js: the package runs headless.
import {
  Quaternion,
  Vector3,
  type QuaternionLike,
  type QuaternionSettable,
  type Vector3Like,
} from './ragdollMath.js';
import type { Quat, Vec3 } from './world.js';

/** The soft end of a range: its spring per radian of the margin, in units of the weight the joint carries. */
export const RAGDOLL_SOFT = 1.5;

/**
 * The materials of a ragdoll's parts, and the damping they carry of their own (the joints'
 * viscosity does the rest).
 */
export const RAGDOLL_MATERIAL = Object.freeze({
  /** Coulomb friction of a part on anything, 0..1. */
  friction: 0.6,
  /** Bounciness of a part, 0..1: a limb bounces a centimetre or two before it settles. */
  restitution: 0.1,
  /** A part's own linear damping per second. */
  linearDamping: 0.02,
  /** A part's own angular damping per second. */
  angularDamping: 0.05,
});

/** Collision steps per fixed step while a ragdoll is awake: 180 a second at 60. */
export const RAGDOLL_STEPS = 3;

/** A joint's twist spring over its swing spring (a hinge's fold is its twist: it keeps the whole spring). */
const TWIST_SHARE = 0.35;

/** The solver's iterations for a ragdoll's bodies and joints (Jolt's own are 10 and 2). */
const VELOCITY_STEPS = 12;
const POSITION_STEPS = 4;

/** The most a part may spin, radians a second. */
const MAX_ANGULAR_VELOCITY = 40;

/**
 * The range of one joint, in the world frame at the ragdoll's rest pose.
 *
 * `twist` is the child's bone at rest (or a hinge's axis), `plane` square to it; `centre`
 * turns the parent's axes to the middle of the joint's range (identity: the rest pose is
 * the middle). `planeHalf` limits the turn about the plane axis, which swings the bone
 * toward the normal axis (twist x plane); `normalHalf` the turn about the normal axis.
 * A hinge has both at 0 and its fold in the twist range. Angles in radians.
 */
export interface RagdollLimit {
  /** The twist axis at rest, world, unit. */
  twist: Vec3;
  /** Square to `twist`, world, unit. */
  plane: Vec3;
  /** The middle of the joint's range, as a turn of the parent's axes, xyzw. */
  centre: Quat;
  /** Radians: the turn about the normal axis (twist x plane). */
  normalHalf: number;
  /** Radians: the turn about the plane axis. */
  planeHalf: number;
  /** Radians: the twist's range, `twistMin` at most 0, `twistMax` at least 0. */
  twistMin: number;
  twistMax: number;
  /** Radians past the range where a spring takes over before the hard stop. */
  margin: number;
  /** Per second: how fast a turn in the joint dies away (its viscosity). */
  damp: number;
  /** N m of friction in the joint: a body gone limp still has some tone. */
  friction: number;
  /** How strong the joint's muscles are, N m at full effort. */
  torque: number;
}

/** A part's collision shape, in the world frame at the ragdoll's rest pose. */
export type RagdollShape =
  | { kind: 'capsule'; a: Vec3; b: Vec3; radius: number }
  | { kind: 'box'; centre: Vec3; half: Vec3; rotation: Quat; round: number };

/** One part of a ragdoll. */
export interface RagdollPart {
  /** A name, for messages. */
  name: string;
  /** The part it hangs from, -1 for the root (the hips). Parents come before children. */
  parent: number;
  /** Kilograms. */
  mass: number;
  /** Its collision shape at rest. */
  shape: RagdollShape;
  /** Where its joint is at rest (the body's origin), world. */
  restPosition: Vec3;
  /** Its joint's turn at rest (the body's frame), world, xyzw. */
  restRotation: Quat;
  /** Its joint's range, or null for the root. */
  limit: RagdollLimit | null;
  /** Use continuous collision (a part a hand's width across may not pass through the floor in one step). */
  linearCast?: boolean;
  /** Its own friction, 0..1, over the material's. */
  friction?: number;
  /** Parts this one never collides with, besides its parent and its siblings. */
  noCollide?: number[];
}

/** Everything needed to build one ragdoll. */
export interface RagdollSpec {
  /** Owning gameplay entity, or omitted for an unowned ragdoll. */
  ownerEntity?: number;
  /** The parts, the root first, every parent before its children. */
  parts: RagdollPart[];
  /** What the parts are, as a layer bitset. */
  layer: number;
  /** What the parts collide with, as a bitset of other bodies' layers. */
  mask: number;
}

/**
 * A live ragdoll. Poses are 7 floats (`px py pz qx qy qz qw`), velocities 6
 * (`vx vy vz wx wy wz`), all world space; `k` is a part's index in the spec.
 */
export interface Ragdoll {
  /** Owning gameplay entity, or omitted for an unowned ragdoll. */
  readonly ownerEntity?: number;
  /** How many parts. */
  readonly count: number;
  /**
   * What each joint carries at rest: the weight of everything hanging from it times its
   * lever (N m per radian of lean), and the inertia of all of it about the joint (kg m2).
   * A joint's muscles are sized from these.
   */
  readonly load: Float64Array;
  readonly inertia: Float64Array;
  /**
   * The body ids the world's queries report for the parts (`raycast`, `overlapSphere`),
   * in part order: a ray that lands on a fallen body says which part.
   */
  readonly partIds: readonly number[];
  /** True while any simulated part is still moving. */
  readonly awake: boolean;
  /** The farthest any joint is past its range now, radians (0: all inside). */
  readonly overshoot: number;
  /**
   * Every part to the pose given, moving as given. Parts that overlap there and are not
   * neighbours are kept from colliding with each other until the next place (a hand in a
   * pocket does not blow the hip away).
   *
   * @param poses 7 floats per part.
   * @param velocities 6 floats per part, of the joint; omit for still.
   */
  place(poses: Float32Array, velocities?: Float32Array): void;
  /**
   * A part led by the pose (kinematic) or by the physics (dynamic).
   *
   * @param k The part.
   * @param on True for kinematic.
   */
  kinematic(k: number, on: boolean): void;
  /**
   * Whether a part is led by the pose.
   *
   * @param k The part.
   * @returns True for kinematic.
   */
  isKinematic(k: number): boolean;
  /**
   * A led part to where the pose has it, arriving in `dt` seconds (it moves there with
   * the speed that takes, so a hit that lets it go keeps that speed).
   *
   * @param k The part.
   * @param pose 7 floats at `offset`.
   * @param offset Where the pose starts in `pose`.
   * @param dt Seconds.
   */
  moveKinematic(k: number, pose: Float32Array, offset: number, dt: number): void;
  /**
   * The joint of part `k` pulls it toward `target` (its turn against its parent's body:
   * parent^-1 . part, xyzw) with `strength` (0: no muscle, the joint only has its friction;
   * 1: a braced body). The muscle is a spring sized to what the joint carries: `stiff`
   * times its load, damped near critically for the inertia hanging from it, its torque
   * capped at the joint's own strength.
   *
   * @param k The part.
   * @param target The turn, or null to let go.
   * @param strength 0..1.
   * @param stiff The spring over the load; 6 when omitted.
   */
  drive(k: number, target: Quat | null, strength: number, stiff?: number): void;
  /**
   * How much of gravity part `k` feels (1: all of it; a body on its feet holds most of its
   * own weight with its posture muscles).
   *
   * @param k The part.
   * @param share 0..1.
   */
  gravity(k: number, share: number): void;
  /**
   * How quickly part `k`'s own spin dies away, per second (soft tissue: a limp body does not flail).
   *
   * @param k The part.
   * @param angular Per second.
   */
  damping(k: number, angular: number): void;
  /**
   * The joint's friction, N m (its tone when limp).
   *
   * @param k The part.
   * @param frictionNm Newton metres.
   */
  tone(k: number, frictionNm: number): void;
  /**
   * A push of `impulse` newton-seconds at `at` (world) on part `k`. A led part is left be.
   *
   * @param k The part.
   * @param impulse Newton-seconds.
   * @param at World point.
   */
  impulse(k: number, impulse: Vec3, at: Vec3): void;
  /**
   * Part `k`'s joint place and turn now, 7 floats at `offset`.
   *
   * @param k The part.
   * @param out Destination.
   * @param offset Where to write.
   */
  readPose(k: number, out: Float32Array, offset: number): void;
  /**
   * Part `k`'s speed now, of its joint (metres a second) and its turn (radians a second),
   * 6 floats at `offset`.
   *
   * @param k The part.
   * @param out Destination.
   * @param offset Where to write.
   */
  readVelocity(k: number, out: Float32Array, offset: number): void;
  /** Take the ragdoll out of the world. */
  dispose(): void;
}

const _q = new Quaternion();
const _q2 = new Quaternion();
const _v = new Vector3();
const _v2 = new Vector3();
const _v3 = new Vector3();

/**
 * The nearest turn to `q` (a joint's turn in its own frame: x the twist axis, y the plane
 * axis, z the normal) inside the joint's range, into `out`; true when `q` was past it. The
 * twist is clamped to its range, the swing to the ellipse of its two half angles, as the
 * physics' own joint measures them.
 *
 * @param q The turn (three's Quaternion, or anything with its x y z w).
 * @param limit The joint's range.
 * @param out The nearest turn inside the range (written with `set(x, y, z, w)`).
 * @returns True when `q` was past the range.
 */
export function clampToRange(
  q: QuaternionLike,
  limit: RagdollLimit,
  out: QuaternionSettable,
): boolean {
  let { x, y, z, w } = q;
  if (w < 0) {
    x = -x;
    y = -y;
    z = -z;
    w = -w;
  }
  // twist about x, then the swing that is left (q = swing * twist)
  const tl = Math.hypot(x, w);
  const tx = tl > 1e-9 ? x / tl : 0;
  const tw = tl > 1e-9 ? w / tl : 1;
  const sw = w * tw + x * tx;
  const sy = y * tw - z * tx;
  const sz = z * tw + y * tx;
  let past = false;
  let twist = 2 * Math.atan2(tx, tw);
  if (twist > limit.twistMax) {
    twist = limit.twistMax;
    past = true;
  } else if (twist < limit.twistMin) {
    twist = limit.twistMin;
    past = true;
  }
  let cy = sy;
  let cz = sz;
  if (limit.normalHalf === 0 && limit.planeHalf === 0) {
    // a hinge: no swing at all (the joint itself locks it; the soft end pulls the same way)
    if (Math.abs(sy) > 1e-4 || Math.abs(sz) > 1e-4) past = true;
    cy = 0;
    cz = 0;
  } else {
    const ay = Math.sin(limit.planeHalf / 2);
    const az = Math.sin(limit.normalHalf / 2);
    const e =
      (ay > 1e-6 ? (sy / ay) ** 2 : sy !== 0 ? Infinity : 0) +
      (az > 1e-6 ? (sz / az) ** 2 : sz !== 0 ? Infinity : 0);
    if (e > 1) {
      past = true;
      const f = Number.isFinite(e) ? 1 / Math.sqrt(e) : 0;
      cy = ay > 1e-6 ? sy * f : 0;
      cz = az > 1e-6 ? sz * f : 0;
    }
  }
  const cw = Math.sqrt(Math.max(0, 1 - cy * cy - cz * cz)) * (sw < 0 ? -1 : 1);
  // swing' * twist'
  const hx = Math.sin(twist / 2);
  const hw = Math.cos(twist / 2);
  out.set(cw * hx, cy * hw + cz * hx, cz * hw - cy * hx, cw * hw);
  return past;
}

/**
 * The shortest distance between two segments (their ends three's Vector3, or anything with
 * its x y z).
 *
 * @param p1 Start of the first.
 * @param q1 End of the first.
 * @param p2 Start of the second.
 * @param q2 End of the second.
 * @returns Metres.
 */
export function segmentDistance(
  p1: Vector3Like,
  q1: Vector3Like,
  p2: Vector3Like,
  q2: Vector3Like,
): number {
  const d1 = new Vector3().subVectors(q1, p1);
  const d2 = new Vector3().subVectors(q2, p2);
  const r = new Vector3().subVectors(p1, p2);
  const a = d1.dot(d1);
  const e = d2.dot(d2);
  const f = d2.dot(r);
  let s = 0;
  let t = 0;
  if (a <= 1e-12 && e <= 1e-12) return r.length();
  if (a <= 1e-12) t = clamp01(f / e);
  else {
    const c = d1.dot(r);
    if (e <= 1e-12) s = clamp01(-c / a);
    else {
      const b = d1.dot(d2);
      const den = a * e - b * b;
      s = den > 1e-12 ? clamp01((b * f - c * e) / den) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  const c1 = new Vector3().copy(p1).addScaledVector(d1, s);
  const c2 = new Vector3().copy(p2).addScaledVector(d2, t);
  return c1.distanceTo(c2);
}

/**
 * Clamp to 0..1.
 *
 * @param x The number.
 * @returns The number, clamped.
 */
function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** What the world hands a ragdoll to build itself with. */
export interface RagdollWorld {
  readonly jolt: JoltModule;
  readonly system: JoltInstance<'PhysicsSystem'>;
  readonly bodies: JoltInstance<'BodyInterface'>;
  /** The object layer for the parts' `(layer, mask)`. */
  readonly slot: number;
  /** The collision group id, unique to this ragdoll. */
  readonly group: number;
  /** Mint a query id for a part and map the Jolt key to it. */
  readonly mapPart: (ragdoll: JoltRagdoll, k: number, joltKey: number) => number;
  /** Forget a part's mapping once the step has finished with it. */
  readonly unmapPart: (joltKey: number, id: number) => void;
  /** The ragdoll is gone: take it off the world's list. */
  readonly release: (ragdoll: JoltRagdoll) => void;
}

/** The one implementation of {@link Ragdoll}. */
export class JoltRagdoll implements Ragdoll {
  readonly ownerEntity: number | undefined;
  readonly count: number;
  readonly load: Float64Array;
  readonly inertia: Float64Array;
  readonly partIds: number[] = [];

  readonly #world: RagdollWorld;
  readonly #parts: readonly RagdollPart[];
  readonly #ids: JoltInstance<'BodyID'>[] = [];
  readonly #joltKeys: number[] = [];
  /** The bodies themselves (their centre of mass is asked of them). */
  readonly #bodies: JoltInstance<'Body'>[] = [];
  /** The joint to each part's parent, by part (null for the root). */
  readonly #joints: (JoltInstance<'SwingTwistConstraint'> | null)[] = [];
  /** Each joint's soft-end spring, N m per radian past its range, and its viscosity. */
  readonly #softK: Float64Array;
  readonly #viscC: Float64Array;
  /** 1 = a muscle drives the joint now; per joint, and whether its soft end is pushing (-1 unset). */
  readonly #driven: Uint8Array;
  readonly #softOn: Int8Array;
  readonly #filter: JoltInstance<'GroupFilterTable'>;
  /** Pairs kept apart only because they overlapped where the ragdoll was placed. */
  #overlapOff: [number, number][] = [];
  /** Pairs the spec says never collide, as a * n + b, a < b. */
  readonly #never = new Set<number>();
  readonly #kin: Uint8Array;
  /** How many parts the physics leads. */
  #dynamicCount: number;
  /** Each led part's target pose (7 floats), whether one is pending, the frame it has to arrive in and how much of it has gone. */
  readonly #target: Float32Array;
  readonly #targetSet: Uint8Array;
  readonly #window: Float32Array;
  readonly #elapsed: Float32Array;
  /** The strength each joint's muscles are at now (0..1), so drive() only touches what changed. */
  readonly #effort: Float32Array;
  /** The rest turns of the parts' joints, and the hit capsules placed from them. */
  readonly #restQ: Quaternion[];
  readonly #tv: JoltInstance<'Vec3'>;
  readonly #tv2: JoltInstance<'Vec3'>;
  readonly #tr: JoltInstance<'RVec3'>;
  readonly #tq: JoltInstance<'Quat'>;
  #disposed = false;

  /**
   * Build the bodies at the spec's rest pose (where the limits mean what they say) and
   * the joints between them, then leave them parked and asleep.
   *
   * @param world What the world lends.
   * @param spec The ragdoll.
   */
  constructor(world: RagdollWorld, spec: RagdollSpec) {
    const jolt = world.jolt;
    this.ownerEntity = spec.ownerEntity;
    this.#world = world;
    this.#parts = spec.parts;
    const n = spec.parts.length;
    this.count = n;
    this.#kin = new Uint8Array(n);
    this.#dynamicCount = n;
    this.#target = new Float32Array(n * 7);
    this.#targetSet = new Uint8Array(n);
    this.#window = new Float32Array(n);
    this.#elapsed = new Float32Array(n);
    this.#effort = new Float32Array(n).fill(-1);
    this.#restQ = spec.parts.map((p) => new Quaternion(...p.restRotation));
    this.load = new Float64Array(n);
    this.inertia = new Float64Array(n);
    for (let k = 0; k < n; k += 1) {
      const p = spec.parts[k];
      if (p.parent >= k) throw new Error(`ragdoll: part ${p.name} must come after its parent`);
    }
    const com = spec.parts.map((p) =>
      p.shape.kind === 'capsule'
        ? new Vector3(...p.shape.a).add(new Vector3(...p.shape.b)).multiplyScalar(0.5)
        : new Vector3(...p.shape.centre),
    );
    spec.parts.forEach((p, k) => {
      const pivot = new Vector3(...p.restPosition);
      for (let d = 0; d < n; d += 1) {
        let a = d;
        while (a >= 0 && a !== k) a = spec.parts[a].parent;
        if (a !== k) continue;
        const r = com[d].distanceTo(pivot);
        this.load[k] += spec.parts[d].mass * 9.81 * r;
        this.inertia[k] += spec.parts[d].mass * r * r;
      }
      this.inertia[k] = Math.max(this.inertia[k], 0.002);
    });

    this.#tv = new jolt.Vec3(0, 0, 0);
    this.#tv2 = new jolt.Vec3(0, 0, 0);
    this.#tr = new jolt.RVec3(0, 0, 0);
    this.#tq = new jolt.Quat(0, 0, 0, 1);

    // The bodies, at the rest pose: each on its joint, its shape where the spec put it.
    // The filter is reference-counted: the bodies' collision groups hold it, and this
    // reference keeps it alive until `dispose` lets it go after them.
    this.#filter = new jolt.GroupFilterTable(n);
    this.#filter.AddRef();
    const bi = world.bodies;
    spec.parts.forEach((p, k) => {
      const jp = p.restPosition;
      const jq = p.restRotation;
      const shape = this.#shapeOf(p.shape, jp, jq);
      this.#tr.Set(jp[0], jp[1], jp[2]);
      this.#tq.Set(jq[0], jq[1], jq[2], jq[3]);
      const bcs = new jolt.BodyCreationSettings(
        shape,
        this.#tr,
        this.#tq,
        jolt.EMotionType_Kinematic,
        world.slot,
      );
      bcs.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia;
      bcs.mMassPropertiesOverride.mMass = p.mass;
      bcs.mFriction = p.friction ?? RAGDOLL_MATERIAL.friction;
      bcs.mRestitution = RAGDOLL_MATERIAL.restitution;
      bcs.mLinearDamping = RAGDOLL_MATERIAL.linearDamping;
      bcs.mAngularDamping = RAGDOLL_MATERIAL.angularDamping;
      bcs.mMaxAngularVelocity = MAX_ANGULAR_VELOCITY;
      bcs.mNumVelocityStepsOverride = VELOCITY_STEPS;
      bcs.mNumPositionStepsOverride = POSITION_STEPS;
      if (p.linearCast === true) bcs.mMotionQuality = jolt.EMotionQuality_LinearCast;
      const group = new jolt.CollisionGroup(this.#filter, world.group, k);
      bcs.mCollisionGroup = group;
      const body = bi.CreateBody(bcs);
      jolt.destroy(group);
      jolt.destroy(bcs);
      // The shape's reference is the settings'; the body took its own.
      shape.Release();
      this.#bodies.push(body);
      const key = body.GetID().GetIndexAndSequenceNumber();
      this.#joltKeys.push(key);
      this.#ids.push(new jolt.BodyID(key));
      this.partIds.push(world.mapPart(this, k, key));
      bi.AddBody(this.#ids[k], jolt.EActivation_DontActivate);
      this.#kin[k] = 1;
    });
    this.#dynamicCount = 0;
    // Parts that touch at rest never collide with each other: a part and its parent, and
    // two parts that share one.
    for (let a = 0; a < n; a += 1) {
      const pa = spec.parts[a].parent;
      if (pa >= 0) this.#filter.DisableCollision(a, pa);
      for (let b = a + 1; b < n; b += 1) {
        const pb = spec.parts[b].parent;
        if (pa >= 0 && pa === pb) this.#filter.DisableCollision(a, b);
        if (pa >= 0 && spec.parts[pa].parent === b) this.#filter.DisableCollision(a, b);
        if (pb >= 0 && spec.parts[pb].parent === a) this.#filter.DisableCollision(a, b);
      }
    }
    spec.parts.forEach((p, a) => {
      for (const b of p.noCollide ?? []) {
        if (b < 0 || b >= n || b === a) continue;
        this.#filter.DisableCollision(a, b);
        this.#never.add(Math.min(a, b) * n + Math.max(a, b));
      }
    });
    // The joints: a swing-twist joint at each part's pivot, its limits laid out in the
    // world at rest.
    const made = this.#bodies;
    spec.parts.forEach((p, k) => {
      if (p.parent < 0 || p.limit === null) {
        this.#joints.push(null);
        return;
      }
      const limit = p.limit;
      const s = new jolt.SwingTwistConstraintSettings();
      s.mSpace = jolt.EConstraintSpace_WorldSpace;
      s.mNumVelocityStepsOverride = VELOCITY_STEPS;
      s.mNumPositionStepsOverride = POSITION_STEPS;
      this.#tr.Set(p.restPosition[0], p.restPosition[1], p.restPosition[2]);
      s.mPosition1 = this.#tr;
      s.mPosition2 = this.#tr;
      const centre = _q.set(...limit.centre);
      const t1 = _v.set(...limit.twist).applyQuaternion(centre);
      const p1 = _v2.set(...limit.plane).applyQuaternion(centre);
      this.#tv.Set(t1.x, t1.y, t1.z);
      s.mTwistAxis1 = this.#tv;
      this.#tv2.Set(p1.x, p1.y, p1.z);
      s.mPlaneAxis1 = this.#tv2;
      this.#tv.Set(limit.twist[0], limit.twist[1], limit.twist[2]);
      s.mTwistAxis2 = this.#tv;
      this.#tv2.Set(limit.plane[0], limit.plane[1], limit.plane[2]);
      s.mPlaneAxis2 = this.#tv2;
      // The hard stop is `margin` past the range (a hinge's swing stays locked); the soft
      // end is the spring (the flesh).
      const hinge = limit.normalHalf === 0 && limit.planeHalf === 0;
      s.mNormalHalfConeAngle = hinge ? 0 : Math.min(Math.PI * 0.95, limit.normalHalf + limit.margin);
      s.mPlaneHalfConeAngle = hinge ? 0 : Math.min(Math.PI * 0.95, limit.planeHalf + limit.margin);
      s.mTwistMinAngle = Math.max(-Math.PI * 0.95, limit.twistMin - limit.margin);
      s.mTwistMaxAngle = Math.min(Math.PI * 0.95, limit.twistMax + limit.margin);
      s.mMaxFrictionTorque = limit.friction;
      for (const m of [s.mSwingMotorSettings, s.mTwistMotorSettings]) {
        m.mSpringSettings.mFrequency = 10;
        m.mSpringSettings.mDamping = 1;
        m.mMinTorqueLimit = -limit.torque;
        m.mMaxTorqueLimit = limit.torque;
      }
      const c = s.Create(made[p.parent], made[k]);
      jolt.destroy(s);
      // The system holds one reference and this ragdoll another, so the joint outlives
      // `RemoveConstraint` until `dispose` releases it.
      c.AddRef();
      world.system.AddConstraint(c);
      const st = jolt.castObject(c, jolt.SwingTwistConstraint);
      this.#joints.push(st);
    });
    this.#softK = new Float64Array(n);
    this.#viscC = new Float64Array(n);
    this.#driven = new Uint8Array(n);
    this.#softOn = new Int8Array(n).fill(-1);
    spec.parts.forEach((p, k) => {
      if (p.limit === null) return;
      this.#softK[k] = (RAGDOLL_SOFT * Math.max(this.load[k], 0.05)) / Math.max(p.limit.margin, 0.02);
      this.#viscC[k] = p.limit.damp * this.inertia[k];
      const c = this.#joints[k];
      if (c === null) return;
      c.SetSwingMotorState(jolt.EMotorState_Position);
      c.SetTwistMotorState(jolt.EMotorState_Position);
    });
  }

  /**
   * A part's shape in its joint's frame (the body's), from where the spec put it at rest.
   *
   * @param s The shape, world, at rest.
   * @param jp The joint's rest position.
   * @param jq The joint's rest rotation.
   * @returns The shape, one reference taken.
   */
  #shapeOf(s: RagdollShape, jp: Vec3, jq: Quat): JoltShape {
    const jolt = this.#world.jolt;
    const inv = _q.set(jq[0], jq[1], jq[2], jq[3]).invert();
    let inner: JoltInstance<'ShapeSettings'>;
    const at = new Vector3();
    const turn = new Quaternion();
    if (s.kind === 'capsule') {
      const a = new Vector3(...s.a);
      const b = new Vector3(...s.b);
      const axis = b.clone().sub(a);
      const len = axis.length();
      at.copy(a).add(b).multiplyScalar(0.5);
      turn.setFromUnitVectors(
        new Vector3(0, 1, 0),
        len > 1e-6 ? axis.normalize() : new Vector3(0, 1, 0),
      );
      inner = new jolt.CapsuleShapeSettings(Math.max(0.005, len / 2), s.radius);
    } else {
      at.set(...s.centre);
      turn.set(...s.rotation);
      this.#tv.Set(s.half[0], s.half[1], s.half[2]);
      inner = new jolt.BoxShapeSettings(
        this.#tv,
        Math.min(s.round, s.half[0] * 0.9, s.half[1] * 0.9, s.half[2] * 0.9),
      );
    }
    at.sub(_v.set(jp[0], jp[1], jp[2])).applyQuaternion(inv);
    turn.premultiply(inv);
    this.#tv.Set(at.x, at.y, at.z);
    const q = new jolt.Quat(turn.x, turn.y, turn.z, turn.w);
    const rts = new jolt.RotatedTranslatedShapeSettings(this.#tv, q, inner);
    const result = rts.Create();
    if (result.HasError()) {
      const message = result.GetError().c_str();
      result.Clear();
      jolt.destroy(rts);
      jolt.destroy(q);
      throw new Error(`ragdoll: shape failed: ${message}`);
    }
    const shape = result.Get();
    shape.AddRef();
    result.Clear();
    jolt.destroy(rts);
    jolt.destroy(q);
    return shape;
  }

  place(poses: Float32Array, velocities?: Float32Array): void {
    this.#assertLive();
    const jolt = this.#world.jolt;
    const bi = this.#world.bodies;
    const n = this.count;
    for (const [a, b] of this.#overlapOff) this.#filter.EnableCollision(a, b);
    this.#overlapOff = [];
    // The parts' capsules as placed: their rest ends, carried from the rest joint to the
    // joint now, a little slimmer than the shape.
    const segs = this.#parts.map((p, k) => {
      const o = k * 7;
      const inv = _q.copy(this.#restQ[k]).invert();
      const q = _q2.set(poses[o + 3], poses[o + 4], poses[o + 5], poses[o + 6]);
      const at = new Vector3(poses[o], poses[o + 1], poses[o + 2]);
      const rest = new Vector3(...p.restPosition);
      const ends = capsuleEnds(p.shape);
      const a = ends.a.sub(rest).applyQuaternion(inv).applyQuaternion(q).add(at);
      const b = ends.b.sub(rest).applyQuaternion(inv).applyQuaternion(q).add(at);
      return { a, b, r: ends.r * 0.8 };
    });
    for (let a = 0; a < n; a += 1) {
      for (let b = a + 1; b < n; b += 1) {
        const pa = this.#parts[a].parent;
        const pb = this.#parts[b].parent;
        if (pa === b || pb === a || (pa >= 0 && pa === pb) || this.#never.has(a * n + b)) continue;
        if (segmentDistance(segs[a].a, segs[a].b, segs[b].a, segs[b].b) < segs[a].r + segs[b].r) {
          this.#filter.DisableCollision(a, b);
          this.#overlapOff.push([a, b]);
        }
      }
    }
    for (let k = 0; k < n; k += 1) {
      const o = k * 7;
      this.#tr.Set(poses[o], poses[o + 1], poses[o + 2]);
      this.#tq.Set(poses[o + 3], poses[o + 4], poses[o + 5], poses[o + 6]);
      bi.SetPositionAndRotation(this.#ids[k], this.#tr, this.#tq, jolt.EActivation_Activate);
    }
    for (let k = 0; k < n; k += 1) {
      if (velocities === undefined) {
        this.#tv.Set(0, 0, 0);
        this.#tv2.Set(0, 0, 0);
      } else {
        // The joint's velocity is the body origin's; the physics wants its centre of
        // mass's: v + w x (com - origin).
        const o = k * 6;
        const p = k * 7;
        const com = this.#bodies[k].GetCenterOfMassPosition();
        _v.set(com.GetX() - poses[p], com.GetY() - poses[p + 1], com.GetZ() - poses[p + 2]);
        _v3.set(velocities[o + 3], velocities[o + 4], velocities[o + 5]);
        _v2.crossVectors(_v3, _v).add(_v.set(velocities[o], velocities[o + 1], velocities[o + 2]));
        this.#tv.Set(_v2.x, _v2.y, _v2.z);
        this.#tv2.Set(_v3.x, _v3.y, _v3.z);
      }
      if (this.#kin[k] === 0) bi.SetLinearAndAngularVelocity(this.#ids[k], this.#tv, this.#tv2);
    }
    for (const c of this.#joints) c?.ResetWarmStart();
  }

  kinematic(k: number, on: boolean): void {
    this.#assertLive();
    if ((this.#kin[k] === 1) === on) return;
    this.#kin[k] = on ? 1 : 0;
    this.#dynamicCount += on ? -1 : 1;
    const jolt = this.#world.jolt;
    this.#world.bodies.SetMotionType(
      this.#ids[k],
      on ? jolt.EMotionType_Kinematic : jolt.EMotionType_Dynamic,
      jolt.EActivation_Activate,
    );
  }

  isKinematic(k: number): boolean {
    return this.#kin[k] === 1;
  }

  moveKinematic(k: number, pose: Float32Array, offset: number, dt: number): void {
    this.#assertLive();
    // Kept for the world's steps, not handed to Jolt here: a frame may hold two fixed
    // steps and a step three collision steps, and a velocity set once for the whole frame
    // would carry the part past its target on every step after the first. Each step takes
    // the part the rest of the way over the time the frame has left.
    this.#target.set(pose.subarray(offset, offset + 7), k * 7);
    this.#window[k] = Math.max(1e-4, dt);
    this.#elapsed[k] = 0;
    this.#targetSet[k] = 1;
  }

  /**
   * The led parts' moves for one collision step of `h` seconds: each part is sent the
   * rest of the way to its target over the time its frame has left, so it arrives when
   * the frame does and stops. Allocation-free.
   *
   * @param h The step, seconds.
   */
  moveLed(h: number): void {
    const bi = this.#world.bodies;
    for (let k = 0; k < this.count; k += 1) {
      if (this.#targetSet[k] === 0 || this.#kin[k] === 0) continue;
      const left = this.#window[k] - this.#elapsed[k];
      const o = k * 7;
      this.#tr.Set(this.#target[o], this.#target[o + 1], this.#target[o + 2]);
      this.#tq.Set(this.#target[o + 3], this.#target[o + 4], this.#target[o + 5], this.#target[o + 6]);
      bi.MoveKinematic(this.#ids[k], this.#tr, this.#tq, Math.max(h, left));
      this.#elapsed[k] += h;
      if (this.#elapsed[k] >= this.#window[k]) this.#targetSet[k] = 0;
    }
  }

  drive(k: number, target: Quat | null, strength: number, stiff = 6): void {
    this.#assertLive();
    const c = this.#joints[k];
    if (c === null) return;
    const jolt = this.#world.jolt;
    const on = strength > 0.001 && target !== null;
    if (on) {
      const e = Math.round(strength * 100) / 100;
      if (this.#effort[k] !== e || this.#driven[k] === 0) {
        this.#effort[k] = e;
        this.#driven[k] = 1;
        const K = e * Math.max(stiff * this.load[k], 5);
        const C = 2 * 0.9 * Math.sqrt(K * this.inertia[k]);
        const limit = this.#parts[k].limit;
        const T = e * Math.max(limit?.torque ?? 50, 1.5 * this.load[k]);
        // A twist is not held against gravity: its spring is a third of the swing's (a
        // trunk turns under a blow at the shoulder); a hinge's fold is its twist and keeps
        // the whole spring.
        const twist = limit !== null && limit.normalHalf === 0 ? 1 : TWIST_SHARE;
        const motors = [c.GetSwingMotorSettings(), c.GetTwistMotorSettings()];
        const shares = [1, twist];
        for (let i = 0; i < 2; i += 1) {
          const m = motors[i];
          const share = shares[i];
          m.mSpringSettings.mMode = jolt.ESpringMode_StiffnessAndDamping;
          m.mSpringSettings.mStiffness = K * share;
          m.mSpringSettings.mDamping = C * Math.sqrt(share);
          m.mMinTorqueLimit = -T;
          m.mMaxTorqueLimit = T;
        }
      }
      this.#tq.Set(target[0], target[1], target[2], target[3]);
      c.SetTargetOrientationBS(this.#tq);
    } else if (this.#driven[k] === 1) {
      // Back to its flesh (the next step sets its target and its spring).
      this.#driven[k] = 0;
      this.#effort[k] = -1;
      this.#softOn[k] = -1;
    }
  }

  gravity(k: number, share: number): void {
    this.#assertLive();
    this.#world.bodies.SetGravityFactor(this.#ids[k], share);
  }

  damping(k: number, angular: number): void {
    this.#assertLive();
    this.#bodies[k].GetMotionProperties().SetAngularDamping(angular);
  }

  tone(k: number, frictionNm: number): void {
    this.#assertLive();
    this.#joints[k]?.SetMaxFrictionTorque(frictionNm);
  }

  impulse(k: number, impulse: Vec3, at: Vec3): void {
    this.#assertLive();
    if (this.#kin[k] === 1) return;
    this.#tv.Set(impulse[0], impulse[1], impulse[2]);
    this.#tr.Set(at[0], at[1], at[2]);
    this.#world.bodies.AddImpulse(this.#ids[k], this.#tv, this.#tr);
    this.#world.bodies.ActivateBody(this.#ids[k]);
  }

  /**
   * The joints' flesh before a step: each joint no muscle drives has its motor aimed at
   * the nearest turn inside its range, with the soft end's spring only while it is past
   * the range, and its viscosity always. Allocation-free.
   */
  beforeStep(): void {
    const jolt = this.#world.jolt;
    for (let k = 0; k < this.count; k += 1) {
      const c = this.#joints[k];
      const limit = this.#parts[k].limit;
      if (c === null || limit === null || this.#driven[k] === 1) continue;
      const q = c.GetRotationInConstraintSpace();
      _q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      const past = clampToRange(_q, limit, _q2);
      const want = past ? 1 : 0;
      if (this.#softOn[k] !== want) {
        this.#softOn[k] = want;
        const T = Math.max(limit.torque, 3 * this.load[k]);
        const motors = [c.GetSwingMotorSettings(), c.GetTwistMotorSettings()];
        for (let i = 0; i < 2; i += 1) {
          const m = motors[i];
          m.mSpringSettings.mMode = jolt.ESpringMode_StiffnessAndDamping;
          m.mSpringSettings.mStiffness = past ? this.#softK[k] : 0;
          m.mSpringSettings.mDamping = this.#viscC[k];
          m.mMinTorqueLimit = -T;
          m.mMaxTorqueLimit = T;
        }
      }
      this.#tq.Set(_q2.x, _q2.y, _q2.z, _q2.w);
      c.SetTargetOrientationCS(this.#tq);
    }
  }

  /**
   * Whether the world should run the flesh and the finer steps for this ragdoll.
   *
   * @returns True while any part is the physics' and awake.
   */
  get active(): boolean {
    return !this.#disposed && this.#dynamicCount > 0 && this.awake;
  }

  get overshoot(): number {
    let most = 0;
    for (let k = 0; k < this.count; k += 1) {
      const c = this.#joints[k];
      const limit = this.#parts[k].limit;
      if (c === null || limit === null) continue;
      const q = c.GetRotationInConstraintSpace();
      _q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW());
      clampToRange(_q, limit, _q2);
      if (_q.dot(_q2) < 0) _q2.set(-_q2.x, -_q2.y, -_q2.z, -_q2.w);
      most = Math.max(most, 2 * Math.acos(Math.min(1, Math.abs(_q.dot(_q2)))));
    }
    return most;
  }

  readPose(k: number, out: Float32Array, offset: number): void {
    this.#assertLive();
    const bi = this.#world.bodies;
    const p = bi.GetPosition(this.#ids[k]);
    const q = bi.GetRotation(this.#ids[k]);
    out[offset] = p.GetX();
    out[offset + 1] = p.GetY();
    out[offset + 2] = p.GetZ();
    _q.set(q.GetX(), q.GetY(), q.GetZ(), q.GetW()).normalize();
    out[offset + 3] = _q.x;
    out[offset + 4] = _q.y;
    out[offset + 5] = _q.z;
    out[offset + 6] = _q.w;
  }

  readVelocity(k: number, out: Float32Array, offset: number): void {
    this.#assertLive();
    const bi = this.#world.bodies;
    const v = bi.GetLinearVelocity(this.#ids[k]);
    const w = bi.GetAngularVelocity(this.#ids[k]);
    _v3.set(w.GetX(), w.GetY(), w.GetZ());
    const com = this.#bodies[k].GetCenterOfMassPosition();
    const p = bi.GetPosition(this.#ids[k]);
    _v.set(p.GetX() - com.GetX(), p.GetY() - com.GetY(), p.GetZ() - com.GetZ());
    _v2.set(v.GetX(), v.GetY(), v.GetZ()).add(_v.crossVectors(_v3, _v));
    out[offset] = _v2.x;
    out[offset + 1] = _v2.y;
    out[offset + 2] = _v2.z;
    out[offset + 3] = _v3.x;
    out[offset + 4] = _v3.y;
    out[offset + 5] = _v3.z;
  }

  get awake(): boolean {
    if (this.#disposed) return false;
    const bi = this.#world.bodies;
    for (let k = 0; k < this.count; k += 1) {
      if (this.#kin[k] === 0 && bi.IsActive(this.#ids[k])) return true;
    }
    return false;
  }

  dispose(): void {
    if (this.#disposed) return;
    this.#disposed = true;
    const world = this.#world;
    const jolt = world.jolt;
    const bi = world.bodies;
    for (const c of this.#joints) {
      if (c === null) continue;
      world.system.RemoveConstraint(c);
      c.Release();
    }
    for (let k = 0; k < this.count; k += 1) {
      const id = this.#ids[k];
      bi.RemoveBody(id);
      bi.DestroyBody(id);
      jolt.destroy(id);
      world.unmapPart(this.#joltKeys[k], this.partIds[k]);
    }
    this.#filter.Release();
    jolt.destroy(this.#tv);
    jolt.destroy(this.#tv2);
    jolt.destroy(this.#tr);
    jolt.destroy(this.#tq);
    world.release(this);
  }

  /**
   * Throw once disposed.
   */
  #assertLive(): void {
    if (this.#disposed) throw new Error('this ragdoll has been disposed');
  }
}

/**
 * A shape's ends and radius as a capsule, for the overlap test at a place: a box's long
 * axis with its thinner half as the radius.
 *
 * @param s The shape.
 * @returns The ends and the radius.
 */
function capsuleEnds(s: RagdollShape): { a: Vector3; b: Vector3; r: number } {
  if (s.kind === 'capsule') return { a: new Vector3(...s.a), b: new Vector3(...s.b), r: s.radius };
  const q = new Quaternion(...s.rotation);
  const half = new Vector3(...s.half);
  const axis =
    half.y >= half.x && half.y >= half.z
      ? new Vector3(0, half.y, 0)
      : half.x >= half.z
        ? new Vector3(half.x, 0, 0)
        : new Vector3(0, 0, half.z);
  const r = Math.min(half.x, half.y, half.z);
  axis.applyQuaternion(q);
  const centre = new Vector3(...s.centre);
  return { a: centre.clone().sub(axis), b: centre.clone().add(axis), r };
}
