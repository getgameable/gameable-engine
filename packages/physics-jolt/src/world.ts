import { StepLimits } from './stepLimits.js';
import { ArcadeVehicle } from './vehicle/arcadeVehicle';
import type { VehicleSettings, VehicleState, VehicleInput } from './vehicle/handlingTypes';
import type { ShapeQueryFilter } from './queryFilter.js';
import { JoltJoint } from './joints.js';
import { QueryShapes } from './queryShapes.js';
import type { JoltInstance, JoltModule, JoltShape } from './jolt.js';
import { LayerTable, type LayerOptions } from './layers.js';
import { convexHullFromPoints, meshShapeFromGeometry } from './mesh.js';
import { JoltRagdoll, RAGDOLL_STEPS, type Ragdoll, type RagdollSpec } from './ragdoll.js';
import { JoltMonowheel, type Monowheel, type MonowheelSpec } from './monowheel.js';
import { JoltMotorcycle, type Motorcycle, type MotorcycleSpec } from './vehicle.js';

/** Floats per row in the buffer {@link PhysicsWorld.readBodies} fills. */
export const BODY_STRIDE = 15;

/** Floats per row of the input buffer {@link PhysicsWorld.raycastBatch} reads. */
export const RAY_STRIDE = 7;

/** Floats per row of the output buffer {@link PhysicsWorld.raycastBatch} fills. */
export const RAY_HIT_STRIDE = 9;

/**
 * The first body id the world mints for a ragdoll's parts. A guest mints its own ids from
 * 1 upward; a query that lands on a part reports an id at or past this, and
 * {@link PhysicsWorld.ragdollPartOf} says which part of which ragdoll it is.
 */
export const RAGDOLL_ID_BASE = 1 << 30;

/** A position or direction, in metres. */
export type Vec3 = readonly [number, number, number];

/** A unit quaternion in xyzw order, matching three.js and Jolt. */
export type Quat = readonly [number, number, number, number];

/** Collision shape family. Mirrors WIT `shape-kind`. */
export type ShapeKind = 'box' | 'sphere' | 'capsule' | 'cylinder' | 'mesh' | 'convex';

/**
 * Supported constraint family.
 *
 * @example
 * ```ts
 * import type { JointKind } from 'gameable/physics';
 * const kind: JointKind = 'hinge';
 * ```
 */
export type JointKind = 'fixed' | 'point' | 'hinge' | 'slider' | 'distance' | 'six-dof';
/**
 * Six-dof axis freedom.
 *
 * @example
 * ```ts
 * import type { JointAxisMode } from 'gameable/physics';
 * const mode: JointAxisMode = 'locked';
 * ```
 */
export type JointAxisMode = 'free' | 'locked' | 'limited';
/**
 * Motor drive mode.
 *
 * @example
 * ```ts
 * import type { MotorMode } from 'gameable/physics';
 * const mode: MotorMode = 'position';
 * ```
 */
export type MotorMode = 'off' | 'velocity' | 'position';
/**
 * Limit spring in Hz (zero is rigid) and damping ratio.
 *
 * @example
 * ```ts
 * import type { JointSpring } from 'gameable/physics';
 * const spring: JointSpring = { frequency: 2, damping: 0.5 };
 * ```
 */
export interface JointSpring {
  frequency: number;
  damping: number;
}
/**
 * Six-dof axis limits in metres or radians.
 *
 * @example
 * ```ts
 * import type { JointAxis } from 'gameable/physics';
 * const axis: JointAxis = { mode: 'limited', min: -1, max: 1 };
 * ```
 */
export interface JointAxis {
  mode: JointAxisMode;
  min: number;
  max: number;
}
/**
 * World-space constraint description. Hinge defaults to Y and slider to X.
 * Coordinates describe body A relative to body B (or the world), with right-hand
 * positive rotations. Missing limits or min > max leave hinge/slider unrestricted;
 * distance instead makes a rigid rod at its initial anchor length. The six-dof
 * axes, when supplied, are tx, ty, tz, rx, ry, rz (exactly six entries).
 *
 * @example
 * ```ts
 * import type { JointArgs } from 'gameable/physics';
 * const joint: JointArgs = {
 *   id: 1, kind: 'hinge', bodyA: 1, bodyB: null, anchor: [0, 1, 0],
 * };
 * ```
 */
export interface JointArgs {
  id: number;
  kind: JointKind;
  bodyA: number;
  bodyB: number | null;
  anchor: Vec3;
  anchorB?: Vec3;
  axis?: Vec3;
  min?: number;
  max?: number;
  spring?: JointSpring;
  maxFriction?: number;
  axes?: readonly JointAxis[];
}
/**
 * Convex query geometry, in metres; capsule/cylinder heights exclude the caps.
 *
 * @example
 * ```ts
 * import type { QueryShape } from 'gameable/physics';
 * const shape: QueryShape = { kind: 'sphere', radius: 0.5 };
 * ```
 */
export type QueryShape =
  | { kind: 'box'; halfExtents: Vec3 }
  | { kind: 'sphere'; radius: number }
  | { kind: 'capsule'; radius: number; halfHeight: number }
  | { kind: 'cylinder'; radius: number; halfHeight: number };

/**
 * Body class. Mirrors WIT `body-kind`, except that WIT spells `static` as
 * `fixed` because `static` is a WIT keyword.
 */
export type BodyKind = 'static' | 'dynamic' | 'kinematic' | 'character';

/** Which side of a contact this record describes. Mirrors WIT `contact-phase`. */
export type ContactPhase = 'begin' | 'stay' | 'end';

/** What a character controller is standing on. */
export type GroundState = 'on-ground' | 'on-steep-ground' | 'not-supported' | 'in-air';

/** Per-body switches. Mirrors WIT `body-flags`. */
export interface BodyFlags {
  /** Found by queries without simulation response. */
  queryOnly?: boolean;
  /** Simulates but is excluded from queries. */
  physicsOnly?: boolean;
  /**
   * Emit this body's contacts from {@link PhysicsWorld.drainContacts}.
   *
   * **Off by default.** A world of resting crates generates a manifold per
   * touching pair per step whether or not anyone reads it, and turning those
   * into records costs a wasm crossing each. Ask for contacts on the handful of
   * bodies whose collisions the game reacts to — the player, projectiles,
   * triggers — and the rest cost nothing at all.
   */
  reportContacts?: boolean;
  /**
   * Also emit the `stay` phase, once per step for as long as the pair touches.
   *
   * Off by default, and only meaningful together with
   * {@link BodyFlags.reportContacts}: `begin` and `end` are edges, so a game
   * that tracks "am I touching this" needs no more than those two. `stay` is
   * the expensive one — a box resting on the floor emits it sixty times a
   * second forever — so it is separately opt-in, for the rare system that
   * wants a live contact point (a grinding-sparks effect, a pressure plate
   * that weighs what is on it).
   */
  reportStay?: boolean;
  /** Trigger volume: generates contacts but no collision response. */
  sensor?: boolean;
  /** Never let the solver put this body to sleep. */
  noSleep?: boolean;
  /**
   * Start the body asleep: it stays exactly where it is put, costing nothing,
   * until something touches it or a command moves it. For things laid out by
   * hand or by a maker (a made world's loose things), which should be found as
   * they were placed rather than settle a few centimetres on the first step.
   */
  asleep?: boolean;
  /** Lock all rotation. The usual choice for a capsule. */
  lockRotation?: boolean;
  /** Use continuous collision detection (linear cast). */
  ccd?: boolean;
}

/**
 * Everything needed to create one body. Mirrors the WIT `add-body` command,
 * minus the entity handle, which the host module owns.
 */
export interface BodyArgs {
  /** Optional channels handled by a companion sensor. */
  overlapMask?: number;
  /** Guest-minted handle. Must not already exist in this world. */
  id: number;
  /** Shape family. `mesh` and `convex` additionally need {@link BodyArgs.geometry}. */
  shape: ShapeKind;
  /**
   * Shape dimensions, in metres:
   * `box` half-extents `[hx, hy, hz]`; `sphere` `[radius]`;
   * `capsule` and `cylinder` `[radius, halfHeight]`. Ignored for `mesh` and
   * `convex`.
   */
  dims: readonly number[];
  /** World-space position of the body origin. */
  position: Vec3;
  /** World-space orientation, xyzw. */
  rotation: Quat;
  /** Kilograms. Ignored for `static`, `kinematic` and `character` bodies. */
  mass: number;
  /** Body class. */
  kind: BodyKind;
  /** What this body *is*, as a bitset. */
  layer: number;
  /** What this body collides with, as a bitset of other bodies' layers. */
  mask: number;
  /** Coulomb friction, 0..1. */
  friction: number;
  /** Bounciness, 0..1. */
  restitution: number;
  /** Linear velocity damping per second. Defaults to 0.05, Jolt's own default. */
  linearDamping?: number;
  /** Angular velocity damping per second. Defaults to 0.05. */
  angularDamping?: number;
  /** Optional switches. */
  flags?: BodyFlags;
  /**
   * Prebuilt shape for `mesh` and `convex` bodies, from
   * `meshShapeFromGeometry` or `convexHullFromPoints`. The world takes its own
   * reference, so one shape can back many bodies.
   */
  geometry?: JoltShape;
  /**
   * Points in the body's own frame, stride 3, for a `convex` or `mesh` body with
   * no {@link BodyArgs.geometry}: the world builds the shape itself, the convex
   * hull round them or, with {@link BodyArgs.indices}, the triangle mesh. This is
   * how a host fits a body to a model without a Jolt module of its own.
   */
  points?: Float32Array;
  /** Triangles over {@link BodyArgs.points}, three indices each, for a `mesh` body. */
  indices?: Uint32Array;
}

/**
 * One contact event. Instances are pooled by the world and by the caller's
 * `out` array; copy anything you want to keep past the next `drainContacts`.
 */
export interface ContactRecord {
  /** Contact from a mixed-profile companion sensor. */
  overlap?: boolean;
  /** Guest body id of the first body. */
  a: number;
  /** Guest body id of the second body. */
  b: number;
  /** Whether the contact started, continued or ended. */
  phase: ContactPhase;
  /** World-space contact point, x. Zero for `end`. */
  px: number;
  /** World-space contact point, y. Zero for `end`. */
  py: number;
  /** World-space contact point, z. Zero for `end`. */
  pz: number;
  /** Contact normal pointing from `a` towards `b`, x. Zero for `end`. */
  nx: number;
  /** Contact normal, y. */
  ny: number;
  /** Contact normal, z. */
  nz: number;
  /**
   * Estimated normal impulse, newton-seconds. Jolt does not hand the solved
   * impulse to a contact listener, so this is `reduced mass * closing speed`
   * measured before the solve: right in order of magnitude, good enough to
   * scale an impact sound, not a physical measurement.
   */
  impulse: number;
}

/** One raycast result. The instance returned by `raycast` is reused. */
export interface RayHit {
  /** Guest body id that was hit. */
  body: number;
  /** Hit point, x. */
  px: number;
  /** Hit point, y. */
  py: number;
  /** Hit point, z. */
  pz: number;
  /** Surface normal at the hit, x. */
  nx: number;
  /** Surface normal, y. */
  ny: number;
  /** Surface normal, z. */
  nz: number;
  /** Distance from the ray origin, metres. */
  distance: number;
  /** Shape-cast initial overlap metadata; absent for rays. */
  startPenetrating?: boolean;
  /** Shape-cast MTD depth in metres. */
  depth?: number;
  /** Target surface normal, separate from the shape contact normal. */
  impactNx?: number;
  impactNy?: number;
  impactNz?: number;
}

/** Options for {@link createPhysicsWorld}. */
export interface PhysicsWorldOptions {
  /** Solver iterations; rounded and clamped to 1..32 / 1..16. Defaults to Jolt's 10 / 2. */
  solver?: { velocitySteps?: number; positionSteps?: number };
  /** Maximum simultaneous game joints. Defaults to 1024. */
  maxJoints?: number;
  /** Gravity in metres per second squared. Defaults to `[0, -9.81, 0]`. */
  gravity?: Vec3;
  /**
   * Constrain non-static bodies to the XY plane. Omit for 3D simulation.
   *
   * @example
   * ```ts
   * import { createPhysicsWorld, loadJolt } from 'gameable/physics';
   *
   * const world = createPhysicsWorld(await loadJolt(), { plane: 'xy' });
   * world.dispose();
   * ```
   */
  plane?: 'xy';
  /** Hard ceiling on simultaneous bodies. Defaults to 4096. */
  maxBodies?: number;
  /** Object-layer slot tuning. See {@link LayerOptions}. */
  layers?: LayerOptions;
  /**
   * The most force a walking `character` body puts on a body it walks into, in
   * newtons. Defaults to 100, Jolt's own: enough to slide a 5 kg box, and it
   * stops dead at a 20 kg trunk. A person leaning in manages a few hundred;
   * a game whose walker should shove furniture about sets 400 or so.
   */
  characterStrength?: number;
  /**
   * How high a step a walking `character` body climbs without jumping, in
   * metres. Defaults to 0.4, a tall stair. A world whose collision is rough
   * (a made place, where a chest is a lump the walker would otherwise walk
   * up like a stair) wants less: 0.2 keeps the walker on the floor.
   */
  characterStepUp?: number;
  /** Maximum body pairs the broad phase tracks. Defaults to `maxBodies * 2`. */
  maxBodyPairs?: number;
  /** Maximum contact constraints per step. Defaults to `maxBodies`. */
  maxContactConstraints?: number;
  /**
   * Contact records the world keeps for one step. Defaults to 256.
   *
   * The pool is allocated up front and never grows, because growing it would
   * allocate inside Jolt's own `Step()`. A step that produces more reportable
   * contacts than this drops the surplus and warns once — raise the ceiling if
   * the game really does want that many in a single step.
   */
  maxContactsPerStep?: number;
}

/**
 * A character's swept capsule before Jolt integrates it.
 *
 * @example
 * ```ts
 * import type { CharacterStepMotion } from 'gameable/physics';
 *
 * const lowest = (motion: CharacterStepMotion) =>
 *   motion.y + Math.min(0, motion.dy) - motion.radius - motion.halfHeight - motion.extraDown;
 * ```
 */
export interface CharacterStepMotion {
  readonly id: number;
  /** Current capsule centre, in world metres. */
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Displacement requested for this step, before collision resolution. */
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  /** Horizontal velocity requested for this step, in metres per second. */
  readonly vx: number;
  readonly vz: number;
  /** Step duration, in seconds. */
  readonly dt: number;
  /** Capsule radius. A tilted capsule or a different shape uses an enclosing sphere. */
  readonly radius: number;
  /** Half-height of the cylindrical section, zero for an enclosing sphere. */
  readonly halfHeight: number;
  /** Additional vertical reach for floor snapping, stair climbing and contact padding. */
  readonly extraDown: number;
  readonly extraUp: number;
}

/**
 * A live Jolt simulation. Everything the engine's physics command stream and
 * synchronous query imports need, and nothing else.
 */
export interface PhysicsWorld {
  /** Attach four-wheel host handling to an existing dynamic body. */
  createArcadeVehicle(
    body: number,
    settings: Readonly<VehicleSettings>,
    initialState?: Readonly<VehicleState>,
  ): ArcadeVehicle;
  /** Submit transient vehicle input for the next fixed step. */
  setVehicleInput(handle: ArcadeVehicle, input: Readonly<VehicleInput>, gripScale?: number): void;
  /** Reset a vehicle, clearing motion and interpolation history. */
  resetVehicle(handle: ArcadeVehicle, pose: { position: Vec3; rotation: Quat }): void;
  /** Borrow vehicle state, valid until the next simulation step. */
  vehicleState(handle: ArcadeVehicle): Readonly<VehicleState>;
  /** Release handling while retaining the chassis body. */
  removeVehicle(handle: ArcadeVehicle): void;

  /** Create a constraint; invalid body, duplicate id and capacity errors warn once and return false. */
  addJoint(args: JointArgs): boolean;
  /** Remove a constraint. Unknown ids return false. */
  removeJoint(id: number): boolean;
  /** Whether a joint exists. */
  hasJoint(id: number): boolean;
  /** Drive axis 0, or six-dof axis 0..5; wakes connected bodies. Zero maxForce uses 100 N or N·m. */
  setJointMotor(
    id: number,
    axis: number,
    mode: MotorMode,
    target: number,
    maxForce: number,
  ): boolean;
  /** Current coordinate in metres or radians; fixed and point joints return null. */
  jointValue(id: number, axis?: number): number | null;
  /** Live joint ids; reused until a structural change. */
  jointIds(): readonly number[];
  /** Closest convex sweep; distance is travel and the RayHit is reused. */
  castShape(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    mask: number,
    filter?: ShapeQueryFilter,
  ): RayHit | null;
  /** Overlapping body ids, nearest first; returns required capacity. */
  overlapShapeInto(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    mask: number,
    out: Uint32Array,
  ): number;
  /**
   * Packed contacts [id, nx, ny, nz, depth]; returns required row capacity.
   * Optional points stores the deepest contact on each other body as xyz triples,
   * deduplicating rows per body when supplied.
   *
   * @example world.overlapShapeContactsInto(shape, [0,0,0], [0,0,0,1], 1, new Float64Array(80));
   */
  overlapShapeContactsInto(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    mask: number,
    out: Float64Array,
    filter?: ShapeQueryFilter,
    points?: Float64Array,
  ): number;
  /** Create a body. See {@link BodyArgs}. */
  addBody(args: BodyArgs): void;
  /** Destroy a body and release its shape reference. Unknown ids are ignored. */
  removeBody(id: number): void;
  /**
   * Teleport a body. Velocities are left alone unless `teleport` says otherwise.
   *
   * @param id Guest body handle.
   * @param position New world-space position.
   * @param rotation New world-space orientation, xyzw.
   * @param teleport True for a hard cut: the body's linear and angular
   *   velocities are zeroed too, and a character forgets the velocity it was
   *   asked for. False (the default) moves the body and lets it keep moving.
   */
  setTransform(id: number, position: Vec3, rotation: Quat, teleport?: boolean): void;
  /** Set linear and angular velocity. */
  setVelocity(id: number, linear: Vec3, angular: Vec3): void;
  /** Apply an impulse, at the centre of mass unless `point` says otherwise. */
  applyImpulse(id: number, impulse: Vec3, point?: Vec3): void;
  /** Take a body out of the simulation without destroying it, or put it back. */
  setEnabled(id: number, enabled: boolean): void;
  /**
   * Put a body to sleep where it is: it stays exactly there, costing nothing,
   * until something touches it or a command moves it. Unknown ids, static
   * bodies and characters are left alone.
   */
  sleep(id: number): void;
  /**
   * Whether the physics has a body awake: moving, or not yet come to rest. Unknown ids, static
   * bodies and bodies taken out read false; a character is never asleep and reads true.
   */
  isAwake(id: number): boolean;
  /** Set the desired world-space velocity of a `character` body for the next step. */
  moveCharacter(id: number, desiredVelocity: Vec3): void;
  /**
   * Permit or defer a character's next integration. A deferred character stays
   * in the world with its pose, velocity and pending movement intact.
   * The callback sees a reused snapshot and must not mutate the physics world.
   *
   * @example
   * ```ts
   * const release = physics.addCharacterStepGuard?.((motion) => motion.id !== hero);
   * release?.();
   * ```
   */
  addCharacterStepGuard?(guard: (motion: CharacterStepMotion) => boolean): () => void;
  /** What a `character` body is standing on, as of the last step. */
  groundState(id: number): GroundState;
  /** Advance the simulation. */
  step(dt: number, substeps?: number): number;
  /** Write stride-15 body rows into `out`. See {@link PhysicsWorld.readBodies}. */
  readBodies(out: Float32Array): number;
  /**
   * A row for each awake ragdoll, its first part's, laid out as {@link PhysicsWorld.readBodies}
   * lays a body out (id, place, turn, speeds), the last float 1 as a character's: a ragdoll's
   * parts are not bodies `readBodies` lists, so what follows the bodies (a world building its
   * ground by piece round what moves) follows a thrown body with these.
   *
   * @param out Where to write, `BODY_STRIDE` floats a row.
   * @param offset The first row to write, in rows.
   * @returns How many rows were written.
   */
  readRagdollRows?(out: Float32Array, offset: number): number;
  /**
   * A row for each character taken out of the simulation ({@link PhysicsWorld.setEnabled}), laid
   * out as {@link PhysicsWorld.readBodies} lays a body out, at rest, the last float 1 as a
   * character's: `readBodies` leaves these out, so what follows the bodies (a world building
   * its ground by piece round what moves) would never build the ground a held character waits
   * for.
   *
   * @param out Where to write, `BODY_STRIDE` floats a row.
   * @param offset The first row to write, in rows.
   * @returns How many rows were written.
   */
  readHeldCharacterRows?(out: Float32Array, offset: number): number;
  /** Move queued contacts into `out`. */
  drainContacts(out: ContactRecord[]): number;
  /** Closest hit along a ray, or null. The returned object is reused. */
  raycast(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    mask: number,
    filter?: ShapeQueryFilter,
  ): RayHit | null;
  /** Many rays, one call. */
  raycastBatch(rays: Float32Array, mask: number, out: Float32Array, backFaces?: boolean): number;
  /** Guest body ids overlapping a sphere, nearest first. */
  overlapSphere(center: Vec3, radius: number, mask: number): number[];
  /** Zero-allocation form of {@link PhysicsWorld.overlapSphere}. */
  overlapSphereInto(center: Vec3, radius: number, mask: number, out: Uint32Array): number;
  /** Number of bodies currently in the world. */
  readonly bodyCount: number;
  /**
   * Rows {@link PhysicsWorld.readBodies} would write: the non-static, enabled
   * bodies. Size the destination from this and `readBodies` never has to be
   * called twice.
   */
  readonly movingBodyCount: number;
  /**
   * Bumped whenever the set of bodies changes: add, remove or enable/disable.
   * Debug views rebuild their geometry when this moves and not otherwise.
   */
  readonly revision: number;
  /** Snapshot of the live body ids, cheap and non-allocating to iterate. */
  bodyIds(): readonly number[];
  /** Local-space bounds and world transform of a body, for debug drawing. */
  readBodyBounds(id: number, out: Float32Array, offset: number): boolean;
  /**
   * Read a live body's mesh shape for debug drawing. The shape is borrowed
   * from the world and the overlap companion is excluded.
   *
   * @example world.withBodyMesh(1, (_jolt, shape) => shape.GetSubType());
   */
  withBodyMesh<T>(id: number, read: (jolt: JoltModule, shape: JoltShape) => T): T | undefined;
  /** World transform of a body alone, when its bounds are already known. */
  readBodyPose(id: number, out: Float32Array, offset: number): boolean;
  /**
   * A character's parts as bodies joined by swing-twist joints, in this world: they
   * fall onto whatever the world holds. See {@link Ragdoll}.
   *
   * While any ragdoll has a part the physics leads and awake, every step runs
   * {@link RAGDOLL_STEPS} collision steps with the ragdolls' flesh before each.
   */
  createRagdoll(spec: RagdollSpec): Ragdoll;
  /** Which ragdoll and part a query's body id names, or null for an ordinary body. */
  ragdollPartOf(id: number): { ragdoll: Ragdoll; part: number } | null;
  /**
   * Make a body that is already in the world a motorbike: two wheels on springs, an engine,
   * and Jolt's own motorcycle controller, which leans it into a turn and holds it upright
   * at rest. See {@link Motorcycle}.
   */
  createMotorcycle(spec: MotorcycleSpec): Motorcycle;
  /**
   * Make a body that is already in the world a monowheel: one wheel under its middle, an
   * engine, and a balance of its own (level front to back, leaning to steer, upright at
   * rest). It is driven and read as a motorbike is. See {@link Monowheel}.
   */
  createMonowheel(spec: MonowheelSpec): Monowheel;
  /** Free every Jolt object this world owns. */
  dispose(): void;
}

/**
 * Allocate one pooled {@link ContactRecord}.
 *
 * @returns A zeroed record.
 *
 * @example
 * ```ts
 * import { createContactRecord, type ContactRecord } from 'gameable/physics';
 *
 * const pool: ContactRecord[] = [createContactRecord(), createContactRecord()];
 * ```
 */
export function createContactRecord(): ContactRecord {
  return { a: 0, b: 0, phase: 'begin', px: 0, py: 0, pz: 0, nx: 0, ny: 0, nz: 0, impulse: 0 };
}

/** Degrees to radians. */
const DEG2RAD = Math.PI / 180;

/**
 * Max walkable slope for a character, in degrees.
 *
 * Jolt's own default is 50°, which feels slack in a shooter: it lets a player
 * walk up scenery an artist drew as a wall. 45° is the engine's choice and the
 * one `move-character`'s `max-slope-deg` field defaults to, so a guest that
 * says nothing and a guest that says 45 mean the same thing.
 */
const MAX_SLOPE_DEG = 45;
const CHARACTER_STEP_DOWN = 0.5;
/** Encloses CharacterVirtual's padding and predictive contact distance. */
const CHARACTER_GUARD_CONTACT_MARGIN = 0.15;

/**
 * Jolt broad-phase layer holding the static bodies, as {@link LayerTable} maps
 * them.
 */
const BP_STATIC = 0;

/** Jolt broad-phase layer holding the moving bodies. */
const BP_MOVING = 1;

/** Placeholder destination for `overlapSphere`, which reads the internal buffer. */
const EMPTY_IDS = new Uint32Array(0);

/**
 * A convex radius that never exceeds the shape it rounds off.
 *
 * @param smallestHalfExtent The tightest half-extent of the shape, in metres.
 * @returns A safe convex radius.
 */
function convexRadius(smallestHalfExtent: number): number {
  return Math.min(0.05, Math.max(smallestHalfExtent * 0.25, 0));
}

/**
 * The binder helpers the Jolt type declarations leave out.
 *
 * `jolt-physics` ships a WebIDL binder whose wrapper objects are **interned**:
 * `wrapPointer(ptr, Class)` caches one JS object per `(class, pointer)` pair
 * forever, and only `destroy()` evicts an entry. That is fine for the handful
 * of long-lived objects a world owns, and a slow leak for the short-lived ones
 * Jolt hands a contact listener — a `SubShapeIDPair` lives on the stack, so
 * every removed contact interns a fresh wrapper at a fresh address. The three
 * helpers below are what it takes to evict one; they exist on the module but
 * not in its `.d.ts`, so this interface names them.
 */
interface BinderApi {
  /**
   * The wrapper cache for one bound class.
   *
   * @param cls The class, or undefined for the base class.
   * @returns The live cache object, keyed by pointer.
   */
  getCache(cls: unknown): Record<number, unknown>;
  /**
   * The class a wrapper belongs to.
   *
   * @param wrapper A wrapper from `wrapPointer`.
   * @returns The class, as {@link BinderApi.getCache} wants it.
   */
  getClass(wrapper: unknown): unknown;
  /**
   * The wasm address behind a wrapper.
   *
   * @param wrapper A wrapper from `wrapPointer`.
   * @returns The pointer; `0` for a null result.
   */
  getPointer(wrapper: unknown): number;
}

/** Internal bookkeeping for one body. */
interface BodyRecord {
  physicsOnly: boolean;
  companion: BodyRecord | null;
  /** Guest handle. */
  id: number;
  /** Owned copy of the Jolt handle. `CreateAndAddBody` returns a shared temporary. */
  joltId: JoltInstance<'BodyID'>;
  /** `GetIndexAndSequenceNumber()` of `joltId`, the reverse-map key. */
  joltKey: number;
  /** Body class. */
  kind: BodyKind;
  /** Shape this body was built with; the world holds one reference. */
  shape: JoltShape;
  /** What the body is. */
  layer: number;
  /** What the body collides with. */
  mask: number;
  /** False while the body is out of the simulation. */
  enabled: boolean;
  /** True when contacts involving this body are queued. */
  reportContacts: boolean;
  /** True when `stay` manifolds involving this body are queued too. */
  reportStay: boolean;
  /**
   * The 13 floats after the id of this body's last {@link readBodies} row.
   *
   * A sleeping body has not moved since it was last read, so replaying this is
   * exactly right and costs one wasm crossing (`IsActive`) instead of fifteen.
   * Kept on the record rather than in a row-indexed mirror because rows shift
   * whenever a body is added, removed, enabled or disabled.
   */
  readonly row: Float32Array;
  /** False until {@link row} holds a real read; a fresh body must fall through. */
  rowValid: boolean;
  /** The controller, for `character` bodies. */
  character: JoltInstance<'CharacterVirtual'> | null;
  /** Capsule dimensions or a conservative sphere for another character shape. */
  characterRadius: number;
  characterHalfHeight: number;
  /** Desired velocity for the next character step. */
  desiredX: number;
  /** Desired velocity for the next character step. */
  desiredY: number;
  /** Desired velocity for the next character step. */
  desiredZ: number;
  /** Grounded jump edge waiting for a guarded step to run. */
  deferredJump: number;
  /** Creation plane for a CharacterVirtual, which has no DOF mask. */
  planeZ: number;
}

/**
 * Create a Jolt simulation.
 *
 * @param jolt The module from {@link loadJolt}.
 * @param options Gravity, capacity and layer tuning.
 * @returns A live world. Call {@link PhysicsWorld.dispose} when done.
 *
 * @example
 * ```ts
 * import { createPhysicsWorld, loadJolt } from 'gameable/physics';
 *
 * const world = createPhysicsWorld(await loadJolt(), { gravity: [0, -9.81, 0] });
 * world.addBody({
 *   id: 1,
 *   shape: 'box',
 *   dims: [10, 0.5, 10],
 *   position: [0, -0.5, 0],
 *   rotation: [0, 0, 0, 1],
 *   mass: 0,
 *   kind: 'static',
 *   layer: 0b10,
 *   mask: 0xffff,
 *   friction: 0.6,
 *   restitution: 0,
 * });
 * world.step(1 / 60);
 * world.dispose();
 * ```
 */
export function createPhysicsWorld(
  jolt: JoltModule,
  options: PhysicsWorldOptions = {},
): PhysicsWorld {
  return new JoltPhysicsWorld(jolt, options);
}

/** The one implementation of {@link PhysicsWorld}. */
class JoltPhysicsWorld implements PhysicsWorld {
  readonly #joints = new Map<number, JoltJoint>();
  readonly #jointIds: number[] = [];
  readonly #jointWarnings = new Set<string>();
  readonly #maxJoints: number;
  readonly #queryShapes: QueryShapes;
  readonly #shapeCandidates: JoltInstance<'CollideShapeBodyCollectorJS'>;
  #castFilter: ShapeQueryFilter | undefined;
  readonly #emptyOverlapIds = new Uint32Array(0);
  readonly #queryBodyId: JoltInstance<'BodyID'>;
  readonly #jolt: JoltModule;
  readonly #layers: LayerTable;
  readonly #interface: JoltInstance<'JoltInterface'>;
  readonly #system: JoltInstance<'PhysicsSystem'>;
  readonly #bodies: JoltInstance<'BodyInterface'>;
  readonly #lock: JoltInstance<'BodyLockInterfaceNoLock'>;
  readonly #tempAllocator: JoltInstance<'TempAllocator'>;

  /** The binder helpers the Jolt typings omit; see {@link BinderApi}. */
  readonly #binder: BinderApi;

  /** Guest id to record. */
  readonly #byId = new Map<number, BodyRecord>();
  /** Jolt `indexAndSequence` to guest id, for query and contact results. */
  readonly #byJolt = new Map<number, number>();
  /**
   * Jolt keys to forget once the current step has finished emitting contacts,
   * as `[key, id, key, id, ...]`.
   *
   * The id is kept because Jolt reuses an index-and-sequence number: a body
   * removed and another added in the same step can land on the same key, and
   * unmapping by key alone would then delete the *new* body's mapping.
   */
  readonly #unmapAfterStep: number[] = [];
  /** Guest ids of enabled non-static bodies, ascending. The `readBodies` order. */
  readonly #movingIds: number[] = [];
  /** Guest ids of every live body, ascending. */
  readonly #allIds: number[] = [];
  /** Character records, iterated every step. */
  readonly #characters: BodyRecord[] = [];
  #characterStepGuards: readonly { readonly permit: (motion: CharacterStepMotion) => boolean }[] =
    [];
  readonly #characterMotion: {
    -readonly [Key in keyof CharacterStepMotion]: CharacterStepMotion[Key];
  } = {
    id: 0,
    x: 0,
    y: 0,
    z: 0,
    dx: 0,
    dy: 0,
    dz: 0,
    vx: 0,
    vz: 0,
    dt: 0,
    radius: 0,
    halfHeight: 0,
    extraDown: 0,
    extraUp: 0,
  };
  /** Live ragdolls, their flesh run before each collision step while they move. */
  readonly #ragdolls: JoltRagdoll[] = [];
  readonly #cars: ArcadeVehicle[] = [];
  readonly #bikes: (JoltMotorcycle | JoltMonowheel)[] = [];
  /** Ragdoll part by the query id the world minted for it. */
  readonly #ragdollParts = new Map<number, { ragdoll: JoltRagdoll; part: number }>();
  /** The next query id for a ragdoll part. */
  #nextPartId = RAGDOLL_ID_BASE;
  /** The next collision group for a ragdoll (0 is Jolt's "no group"). */
  #nextGroup = 1;

  /** Pooled contact records, allocated once and reused forever. */
  readonly #contactPool: ContactRecord[];
  /** How many entries of {@link JoltPhysicsWorld.#contactPool} are live. */
  #contactCount = 0;
  /** True once a step has overflowed the pool, so the warning fires once. */
  #warnedOverflow = false;
  readonly #stepLimits = new StepLimits();
  readonly #companionKeys = new Set<number>();
  readonly #companions: BodyRecord[] = [];

  /** Bodies with `reportContacts`; zero means the listener can leave at once. */
  #reportingBodies = 0;
  /** Bodies with `reportStay`; zero means `OnContactPersisted` is free. */
  #stayBodies = 0;

  /**
   * `1` for every object-layer slot the current query mask accepts, so the
   * `ShouldCollide` callback Jolt invokes per broad-phase candidate is one
   * typed-array read rather than a method call and a masked lookup.
   */
  #acceptSlots: Uint8Array;
  /** Layer-table revision {@link JoltPhysicsWorld.#acceptSlots} was built for. */
  #acceptRevision = -1;
  /** Mask {@link JoltPhysicsWorld.#acceptSlots} was built for. */
  #acceptMask = -1;

  /** Bumped on every structural change. */
  #revision = 0;

  /** Gravity, kept in JS so the character integrator does not round-trip. */
  readonly #gravity: [number, number, number];
  readonly #plane: boolean;
  /** The most force a walking character puts on a body it walks into, newtons. */
  readonly #characterStrength: number;

  // --- Jolt scratch objects. Allocated once, mutated in place, never per frame.
  readonly #gravityVec: JoltInstance<'Vec3'>;
  readonly #tmpVec3: JoltInstance<'Vec3'>;
  readonly #tmpVec3b: JoltInstance<'Vec3'>;
  readonly #tmpRVec3: JoltInstance<'RVec3'>;
  readonly #tmpRVec3b: JoltInstance<'RVec3'>;
  readonly #tmpQuat: JoltInstance<'Quat'>;
  readonly #zeroOffset: JoltInstance<'RVec3'>;
  readonly #ray: JoltInstance<'RRayCast'>;
  readonly #raySettings: JoltInstance<'RayCastSettings'>;
  /** The same, but a triangle hit from behind counts too (`raycastBatch`'s `backFaces`). */
  readonly #raySettingsBack: JoltInstance<'RayCastSettings'>;
  readonly #rayCollector: JoltInstance<'CastRayClosestHitCollisionCollector'>;
  readonly #filteredRayCollector: JoltInstance<'CastRayAllHitCollisionCollector'>;
  readonly #overlapShape: JoltInstance<'SphereShape'>;
  readonly #overlapSettings: JoltInstance<'CollideShapeSettings'>;
  readonly #overlapCollector: JoltInstance<'CollideShapeAllHitCollisionCollector'>;
  readonly #broadPhaseFilter: JoltInstance<'BroadPhaseLayerFilter'>;
  /** Broad-phase filter that visits only the static tree. */
  readonly #broadPhaseStatic: JoltInstance<'SpecifiedBroadPhaseLayerFilter'>;
  /** Broad-phase filter that visits only the moving tree. */
  readonly #broadPhaseMoving: JoltInstance<'SpecifiedBroadPhaseLayerFilter'>;
  readonly #objectLayerFilter: JoltInstance<'ObjectLayerFilterJS'>;
  readonly #bodyFilter: JoltInstance<'BodyFilter'>;
  readonly #queryBodyFilter: JoltInstance<'BodyFilterJS'>;
  readonly #shapeFilter: JoltInstance<'ShapeFilter'>;
  readonly #extendedUpdate: JoltInstance<'ExtendedUpdateSettings'>;
  readonly #contactListener: JoltInstance<'ContactListenerJS'>;

  /** Reused raycast result. */
  readonly #hit: RayHit = { body: 0, px: 0, py: 0, pz: 0, nx: 0, ny: 0, nz: 0, distance: 0 };

  /** Scratch for {@link PhysicsWorld.overlapSphereInto} sorting. */
  #overlapIds = new Uint32Array(64);
  /** Scratch for {@link PhysicsWorld.overlapSphereInto} sorting. */
  #overlapDist = new Float64Array(64);
  /**
   * Epoch stamp per guest body id, so `overlapSphereInto` dedupes in O(1)
   * rather than scanning what it has already found. Indexed by body id and
   * compared against {@link JoltPhysicsWorld.#overlapEpoch}, so no clearing
   * pass is needed between queries. Sized for ids up to `maxBodies` in the
   * constructor (the guest's and a room's host-owned level ids). Higher ids
   * use a scan of the collected ids instead of growing to a host-owned index.
   */
  #overlapSeen: Uint32Array;
  /** Bumped by every `overlapSphereInto`; see {@link JoltPhysicsWorld.#overlapSeen}. */
  #overlapEpoch = 0;

  /** True once {@link PhysicsWorld.dispose} has run. */
  #disposed = false;

  /**
   * @param jolt The initialised Jolt module.
   * @param options World tuning.
   */
  constructor(jolt: JoltModule, options: PhysicsWorldOptions) {
    this.#jolt = jolt;
    this.#maxJoints = options.maxJoints ?? 1024;
    this.#queryShapes = new QueryShapes(jolt);
    this.#binder = jolt as unknown as BinderApi;
    const contacts = Math.max(1, options.maxContactsPerStep ?? 256);
    this.#contactPool = new Array<ContactRecord>(contacts);
    for (let i = 0; i < contacts; i += 1) this.#contactPool[i] = createContactRecord();
    const gravity = options.gravity ?? [0, -9.81, 0];
    this.#gravity = [gravity[0], gravity[1], gravity[2]];
    this.#plane = options.plane === 'xy';
    this.#characterStrength = Math.max(0, options.characterStrength ?? 100);
    const maxBodies = options.maxBodies ?? 4096;
    this.#overlapSeen = new Uint32Array(maxBodies + 1);

    this.#layers = new LayerTable(jolt, options.layers);
    this.#acceptSlots = new Uint8Array(this.#layers.maxObjectLayers);

    const settings = new jolt.JoltSettings();
    settings.mMaxBodies = maxBodies;
    settings.mMaxBodyPairs = options.maxBodyPairs ?? maxBodies * 2;
    settings.mMaxContactConstraints = options.maxContactConstraints ?? maxBodies;
    settings.mObjectLayerPairFilter = this.#layers.pairFilter;
    settings.mBroadPhaseLayerInterface = this.#layers.broadPhase;
    settings.mObjectVsBroadPhaseLayerFilter = this.#layers.objectVsBroadPhase;
    this.#interface = new jolt.JoltInterface(settings);
    jolt.destroy(settings);

    this.#system = this.#interface.GetPhysicsSystem();
    if (options.solver !== undefined) {
      const settings = this.#system.GetPhysicsSettings();
      const velocity = options.solver.velocitySteps;
      const position = options.solver.positionSteps;
      if (velocity !== undefined && !Number.isNaN(velocity))
        settings.mNumVelocitySteps = Math.max(1, Math.min(32, Math.round(velocity)));
      if (position !== undefined && !Number.isNaN(position))
        settings.mNumPositionSteps = Math.max(1, Math.min(16, Math.round(position)));
      this.#system.SetPhysicsSettings(settings);
    }
    this.#bodies = this.#system.GetBodyInterface();
    this.#lock = this.#system.GetBodyLockInterfaceNoLock();
    this.#queryBodyId = new jolt.BodyID();
    this.#shapeCandidates = new jolt.CollideShapeBodyCollectorJS();
    this.#shapeCandidates.Reset = (): void => {
      this.#shapeCandidates.ResetEarlyOutFraction();
    };
    this.#shapeCandidates.AddHit = (pointer: number): void => {
      // BodyID is one uint32 in the WASM ABI. Copy it to an owned handle so a
      // stack pointer never enters WebIDL's wrapper cache (or allocates a wrapper).
      const id = this.#queryBodyId;
      jolt.HEAPU32[this.#binder.getPointer(id) >>> 2] = jolt.HEAPU32[pointer >>> 2];
      const body = this.#lock.TryGetBody(id);
      if (this.#binder.getPointer(body) === 0) return;
      const guestId = this.#byJolt.get(id.GetIndexAndSequenceNumber());
      if (
        this.#companionKeys.has(id.GetIndexAndSequenceNumber()) ||
        this.#byId.get(guestId ?? -1)?.physicsOnly
      )
        return;
      const filter = this.#castFilter;
      if (
        filter &&
        (guestId === filter.ignoreBody ||
          (guestId !== undefined && filter.acceptBody?.(guestId) === false) ||
          (filter.ignoreSensors && body.IsSensor()) ||
          (filter.layer !== undefined &&
            ((this.#byId.get(guestId ?? -1)?.mask ?? 0xffff) & filter.layer) === 0))
      )
        return;
      if (this.#binder.getPointer(body) !== 0 && this.#queryShapes.activeCast !== null) {
        const target = body.GetTransformedShape();
        target.CastShape(
          this.#queryShapes.activeCast,
          this.#queryShapes.settings,
          this.#zeroOffset,
          filter ? this.#queryShapes.filteredCollector : this.#queryShapes.collector,
          this.#shapeFilter,
        );
        // The binding returns a shared TransformedShape value; drop its shape
        // reference now so the final queried body can be fully destroyed.
        target.mShape = null as unknown as JoltShape;
      }
    };
    this.#tempAllocator = this.#interface.GetTempAllocator();

    this.#gravityVec = new jolt.Vec3(gravity[0], gravity[1], gravity[2]);
    this.#system.SetGravity(this.#gravityVec);

    this.#tmpVec3 = new jolt.Vec3(0, 0, 0);
    this.#tmpVec3b = new jolt.Vec3(0, 0, 0);
    this.#tmpRVec3 = new jolt.RVec3(0, 0, 0);
    this.#tmpRVec3b = new jolt.RVec3(0, 0, 0);
    this.#tmpQuat = new jolt.Quat(0, 0, 0, 1);
    this.#zeroOffset = new jolt.RVec3(0, 0, 0);
    this.#ray = new jolt.RRayCast();
    this.#raySettings = new jolt.RayCastSettings();
    this.#raySettingsBack = new jolt.RayCastSettings();
    this.#raySettingsBack.mBackFaceModeTriangles = jolt.EBackFaceMode_CollideWithBackFaces;
    this.#rayCollector = new jolt.CastRayClosestHitCollisionCollector();
    this.#filteredRayCollector = new jolt.CastRayAllHitCollisionCollector();
    this.#overlapShape = new jolt.SphereShape(1);
    this.#overlapShape.AddRef();
    this.#overlapSettings = new jolt.CollideShapeSettings();
    this.#overlapCollector = new jolt.CollideShapeAllHitCollisionCollector();
    this.#broadPhaseFilter = new jolt.BroadPhaseLayerFilter();
    const bpStatic = new jolt.BroadPhaseLayer(BP_STATIC);
    const bpMoving = new jolt.BroadPhaseLayer(BP_MOVING);
    this.#broadPhaseStatic = new jolt.SpecifiedBroadPhaseLayerFilter(bpStatic);
    this.#broadPhaseMoving = new jolt.SpecifiedBroadPhaseLayerFilter(bpMoving);
    jolt.destroy(bpMoving);
    jolt.destroy(bpStatic);
    this.#bodyFilter = new jolt.BodyFilter();
    this.#queryBodyFilter = new jolt.BodyFilterJS();
    this.#queryBodyFilter.ShouldCollide = (pointer: number): boolean => {
      const filter = this.#castFilter;
      // BodyID is a uint32 in the WASM ABI; read it without allocating a wrapper.
      const key = jolt.HEAPU32[pointer >>> 2];
      const id = this.#byJolt.get(key);
      return (
        id !== undefined &&
        !this.#companionKeys.has(key) &&
        !this.#byId.get(id)?.physicsOnly &&
        id !== filter?.ignoreBody &&
        filter?.acceptBody?.(id) !== false
      );
    };
    this.#queryBodyFilter.ShouldCollideLocked = (): boolean => true;
    this.#shapeFilter = new jolt.ShapeFilter();

    this.#objectLayerFilter = new jolt.ObjectLayerFilterJS();
    // Jolt calls this once per broad-phase candidate, from inside wasm. An
    // array read is the cheapest thing that can happen there; the table behind
    // it is rebuilt only when the mask or the slot set changes.
    const acceptSlots = this.#acceptSlots;
    this.#objectLayerFilter.ShouldCollide = (slot: number): boolean => acceptSlots[slot] === 1;

    this.#extendedUpdate = new jolt.ExtendedUpdateSettings();
    const stepUpHeight = Math.max(0, options.characterStepUp ?? 0.4);
    const stepDown = new jolt.Vec3(0, -CHARACTER_STEP_DOWN, 0);
    const stepUp = new jolt.Vec3(0, stepUpHeight, 0);
    this.#extendedUpdate.mStickToFloorStepDown = stepDown;
    this.#extendedUpdate.mWalkStairsStepUp = stepUp;
    jolt.destroy(stepUp);
    jolt.destroy(stepDown);
    this.#characterMotion.extraDown = CHARACTER_STEP_DOWN + CHARACTER_GUARD_CONTACT_MARGIN;
    this.#characterMotion.extraUp = stepUpHeight + CHARACTER_GUARD_CONTACT_MARGIN;

    this.#contactListener = new jolt.ContactListenerJS();
    this.#installContactListener();
    this.#system.SetContactListener(this.#contactListener);
  }

  /**
   * Create a world-space game joint.
   *
   * @param args World-space joint description.
   * @returns False for an unknown body, duplicate id or full registry.
   */
  addJoint(args: JointArgs): boolean {
    this.#assertLive();
    let cause = '';
    const a = this.#byId.get(args.bodyA);
    const b = args.bodyB === null ? undefined : this.#byId.get(args.bodyB);
    if (this.#joints.has(args.id)) cause = 'duplicate id';
    else if (this.#joints.size >= this.#maxJoints) cause = 'maxJoints reached';
    else if (a === undefined || (args.bodyB !== null && b === undefined)) cause = 'unknown body';
    if (cause !== '') {
      if (!this.#jointWarnings.has(cause)) {
        this.#jointWarnings.add(cause);
        console.warn(`[physics] addJoint: ${cause}`);
      }
      return false;
    }
    if (a === undefined) return false;
    const bodyA = this.#lock.TryGetBody(a.joltId);
    const bodyB =
      b === undefined
        ? this.#jolt.JoltInterface.prototype.sGetFixedToWorldBody()
        : this.#lock.TryGetBody(b.joltId);
    const joint = new JoltJoint(this.#jolt, args, bodyA, bodyB);
    this.#system.AddConstraint(joint.constraint);
    this.#joints.set(args.id, joint);
    insertSorted(this.#jointIds, args.id);
    return true;
  }

  /**
   * Release a constraint before its bodies.
   *
   * @param id Guest joint id.
   * @returns Whether a joint was removed.
   */
  removeJoint(id: number): boolean {
    this.#assertLive();
    const joint = this.#joints.get(id);
    if (joint === undefined) {
      if (!this.#jointWarnings.has('unknown joint')) {
        this.#jointWarnings.add('unknown joint');
        console.warn('[physics] removeJoint: unknown joint');
      }
      return false;
    }
    this.#system.RemoveConstraint(joint.constraint);
    joint.dispose();
    this.#joints.delete(id);
    removeSorted(this.#jointIds, id);
    return true;
  }

  /**
   * Whether this joint id exists.
   *
   * @param id Guest joint id.
   * @returns Whether the id is registered.
   */
  hasJoint(id: number): boolean {
    return this.#joints.has(id);
  }

  /**
   * Reused, sorted joint id list.
   *
   * @returns Live ids, updated in place on add/remove.
   */
  jointIds(): readonly number[] {
    return this.#jointIds;
  }

  /**
   * Configure the motor and wake both connected bodies.
   *
   * @param id Guest joint id.
   * @param axis Axis 0 for a hinge/slider; 0..5 for six-dof.
   * @param mode Off, velocity or position drive.
   * @param target Target coordinate or velocity in metres or radians.
   * @param maxForce Force/torque ceiling in N or N·m; zero uses the finite default of 100.
   * @returns Whether this joint supports the requested motor axis.
   */
  setJointMotor(
    id: number,
    axis: number,
    mode: MotorMode,
    target: number,
    maxForce: number,
  ): boolean {
    this.#assertLive();
    const joint = this.#joints.get(id);
    if (joint === undefined || !joint.setMotor(axis, mode, target, maxForce)) return false;
    const a = this.#byId.get(joint.bodyA);
    const b = joint.bodyB === null ? undefined : this.#byId.get(joint.bodyB);
    if (a !== undefined) {
      this.#bodies.ActivateBody(a.joltId);
      a.rowValid = false;
    }
    if (b !== undefined) {
      this.#bodies.ActivateBody(b.joltId);
      b.rowValid = false;
    }
    return true;
  }

  /**
   * Read a joint coordinate without allocating a result.
   *
   * @param id Guest joint id.
   * @param axis Axis 0 for a hinge/slider; 0..5 for six-dof.
   * @returns Coordinate in metres or radians, or null for an unsupported axis or joint.
   */
  jointValue(id: number, axis = 0): number | null {
    this.#assertLive();
    return this.#joints.get(id)?.value(axis) ?? null;
  }

  // -------------------------------------------------------------------------
  // Bodies
  // -------------------------------------------------------------------------

  /**
   * Create a body.
   *
   * @param args Body description; see {@link BodyArgs}.
   * @throws {Error} When `args.id` already exists or the shape arguments are wrong.
   */
  addBody(args: BodyArgs): void {
    this.#assertLive();
    if (this.#byId.has(args.id)) {
      throw new Error(`body ${String(args.id)} already exists`);
    }
    if (
      args.geometry === undefined &&
      args.points !== undefined &&
      (args.shape === 'convex' || args.shape === 'mesh')
    ) {
      // Built here, so the one reference the builder hands back is this call's
      // to drop once the body has taken its own.
      const built =
        args.shape === 'mesh'
          ? meshShapeFromGeometry(this.#jolt, args.points, args.indices ?? new Uint32Array(0))
          : convexHullFromPoints(this.#jolt, args.points);
      try {
        this.addBody({ ...args, geometry: built });
      } finally {
        built.Release();
      }
      return;
    }
    const jolt = this.#jolt;
    const shape = this.#buildShape(args);
    shape.AddRef();

    const moving = args.kind !== 'static';
    let slot: number;
    try {
      slot = this.#layers.slotFor(args.layer, args.mask, moving);
    } catch (error) {
      // The reference above is the world's own; nothing else will ever drop it,
      // so a body that never gets built has to drop it here or the shape (and,
      // for a mesh collider, its whole BVH) leaks in the wasm heap.
      shape.Release();
      throw error;
    }
    const flags = args.flags ?? {};

    const reportContacts = flags.reportContacts === true;
    const record: BodyRecord = {
      physicsOnly: flags.physicsOnly === true,
      companion: null,
      id: args.id,
      joltId: new jolt.BodyID(0),
      joltKey: 0,
      kind: args.kind,
      shape,
      layer: args.layer >>> 0,
      mask: args.mask >>> 0,
      enabled: true,
      reportContacts,
      // `stay` without `begin` and `end` is not a thing a game wants, so the
      // flag only means anything on a body that reports contacts at all.
      reportStay: reportContacts && flags.reportStay === true,
      row: new Float32Array(BODY_STRIDE - 1),
      rowValid: false,
      character: null,
      characterRadius: 0,
      characterHalfHeight: 0,
      desiredX: 0,
      desiredY: 0,
      desiredZ: 0,
      deferredJump: 0,
      planeZ: args.position[2],
    };

    if (args.kind === 'character') {
      this.#createCharacter(record, args, shape, slot);
    } else {
      this.#createRigidBody(record, args, shape, slot, flags);
    }

    if (args.overlapMask && args.kind !== 'character') {
      const companion: BodyRecord = { ...record, companion: null, joltId: new jolt.BodyID(0) };
      const sensorSlot = this.#layers.slotFor(args.layer, args.overlapMask, true);
      this.#createRigidBody(companion, { ...args, kind: 'kinematic' }, shape, sensorSlot, {
        sensor: true,
        noSleep: true,
      });
      record.companion = companion;
      this.#companions.push(record);
      record.reportContacts = true;
      this.#byJolt.set(companion.joltKey, record.id);
      this.#companionKeys.add(companion.joltKey);
    }
    this.#byId.set(record.id, record);
    this.#byJolt.set(record.joltKey, record.id);
    insertSorted(this.#allIds, record.id);
    if (moving) insertSorted(this.#movingIds, record.id);
    if (record.character !== null) this.#characters.push(record);
    if (record.reportContacts) this.#reportingBodies += 1;
    if (record.reportStay) this.#stayBodies += 1;
    this.#revision += 1;
  }

  /**
   * Destroy a body. Unknown ids are ignored, which keeps command replay simple.
   *
   * @param id Guest body handle.
   */
  removeBody(id: number): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined) return;
    for (let i = this.#cars.length - 1; i >= 0; i--) {
      if (this.#cars[i].body === id) this.removeVehicle(this.#cars[i]);
    }
    for (const [jointId, joint] of this.#joints) {
      if (joint.bodyA === id || joint.bodyB === id) this.removeJoint(jointId);
    }
    const jolt = this.#jolt;

    if (record.character !== null) {
      const index = this.#characters.indexOf(record);
      if (index >= 0) this.#characters.splice(index, 1);
      // The controller owns its inner body and destroys it for us.
      jolt.destroy(record.character);
      record.character = null;
    } else {
      if (record.enabled) this.#bodies.RemoveBody(record.joltId);
      this.#bodies.DestroyBody(record.joltId);
    }
    this.#destroyCompanion(record);
    record.shape.Release();
    jolt.destroy(record.joltId);

    this.#byId.delete(id);
    this.#unmapAfterStep.push(record.joltKey, id);
    removeSorted(this.#allIds, id);
    removeSorted(this.#movingIds, id);
    if (record.reportContacts) this.#reportingBodies -= 1;
    if (record.reportStay) this.#stayBodies -= 1;
    this.#revision += 1;
  }

  /**
   * Move a body. It does not sweep, so it is always a jump rather than a slide.
   *
   * By default the body keeps whatever velocity it had, which is what a game
   * that nudges a moving platform wants. `teleport` makes it a hard cut: the
   * velocities are zeroed as well, so the body arrives at rest and a character
   * forgets the velocity the last `moveCharacter` asked for.
   *
   * @param id Guest body handle.
   * @param position New world-space position.
   * @param rotation New world-space orientation, xyzw.
   * @param teleport Zero the velocities too. Defaults to false.
   */
  setTransform(id: number, position: Vec3, rotation: Quat, teleport = false): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined) return;
    if (teleport) {
      for (let i = 0; i < this.#cars.length; i++) {
        if (this.#cars[i].body === id) this.#cars[i].clear();
      }
    }
    record.rowValid = false;
    this.#tmpRVec3.Set(position[0], position[1], position[2]);
    this.#tmpQuat.Set(rotation[0], rotation[1], rotation[2], rotation[3]);
    if (record.character !== null) {
      record.character.SetPosition(this.#tmpRVec3);
      record.character.SetRotation(this.#tmpQuat);
      if (teleport) {
        this.#tmpVec3.Set(0, 0, 0);
        record.character.SetLinearVelocity(this.#tmpVec3);
        record.desiredX = 0;
        record.desiredY = 0;
        record.desiredZ = 0;
        record.deferredJump = 0;
      }
      return;
    }
    this.#bodies.SetPositionAndRotation(
      record.joltId,
      this.#tmpRVec3,
      this.#tmpQuat,
      this.#jolt.EActivation_Activate,
    );
    this.#syncCompanion(record);
    if (teleport) {
      this.#tmpVec3.Set(0, 0, 0);
      this.#tmpVec3b.Set(0, 0, 0);
      this.#bodies.SetLinearAndAngularVelocity(record.joltId, this.#tmpVec3, this.#tmpVec3b);
    }
  }

  /**
   * Overwrite both velocities.
   *
   * @param id Guest body handle.
   * @param linear Metres per second.
   * @param angular Radians per second.
   */
  setVelocity(id: number, linear: Vec3, angular: Vec3): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined) return;
    record.rowValid = false;
    this.#tmpVec3.Set(linear[0], linear[1], linear[2]);
    if (record.character !== null) {
      record.character.SetLinearVelocity(this.#tmpVec3);
      return;
    }
    this.#tmpVec3b.Set(angular[0], angular[1], angular[2]);
    this.#bodies.SetLinearAndAngularVelocity(record.joltId, this.#tmpVec3, this.#tmpVec3b);
  }

  /**
   * Apply an impulse. Characters ignore it: drive them with `moveCharacter`.
   *
   * @param id Guest body handle.
   * @param impulse Newton-seconds.
   * @param point World-space application point, or the centre of mass.
   */
  applyImpulse(id: number, impulse: Vec3, point?: Vec3): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || record.character !== null) return;
    record.rowValid = false;
    this.#tmpVec3.Set(impulse[0], impulse[1], impulse[2]);
    if (point === undefined) {
      this.#bodies.AddImpulse(record.joltId, this.#tmpVec3);
    } else {
      this.#tmpRVec3.Set(point[0], point[1], point[2]);
      this.#bodies.AddImpulse(record.joltId, this.#tmpVec3, this.#tmpRVec3);
    }
  }

  /**
   * Take a body out of the simulation, or put it back. A disabled body keeps
   * its handle, its shape and its transform; it simply stops colliding, moving
   * and appearing in `readBodies` and in queries.
   *
   * **Characters are the exception.** A `character` body's collision shape is
   * the *inner* body a `CharacterVirtual` owns and destroys; taking it out of
   * the body manager behind the controller's back leaves the controller
   * pointing at a body that is no longer there. So disabling a character stops
   * it being stepped and stops it being read, and its inner body stays in the
   * broad phase — things still bump into a disabled character. Remove it
   * instead when it has to stop existing.
   *
   * @param id Guest body handle.
   * @param enabled Target state.
   */
  setEnabled(id: number, enabled: boolean): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || record.enabled === enabled) return;
    record.enabled = enabled;
    record.rowValid = false;
    // A character's own body (what other bodies meet) goes out and comes back with it: a
    // character that is out of the simulation is not an obstacle left standing where it was.
    if (record.companion !== null) {
      if (enabled) this.#bodies.AddBody(record.companion.joltId, this.#jolt.EActivation_Activate);
      else this.#bodies.RemoveBody(record.companion.joltId);
    }
    const inner = record.character === null ? record.joltId : record.character.GetInnerBodyID();
    if (enabled) {
      if (!this.#bodies.IsAdded(inner))
        this.#bodies.AddBody(inner, this.#jolt.EActivation_Activate);
      if (record.kind !== 'static') insertSorted(this.#movingIds, id);
    } else {
      if (this.#bodies.IsAdded(inner)) this.#bodies.RemoveBody(inner);
      removeSorted(this.#movingIds, id);
    }
    this.#revision += 1;
  }

  /**
   * Put a body to sleep where it is, velocities zeroed; see {@link PhysicsWorld.sleep}.
   *
   * @param id Guest body handle.
   */
  sleep(id: number): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || !record.enabled) return;
    if (record.kind === 'static' || record.character !== null) return;
    this.#tmpVec3.Set(0, 0, 0);
    this.#bodies.SetLinearAndAngularVelocity(record.joltId, this.#tmpVec3, this.#tmpVec3);
    this.#bodies.DeactivateBody(record.joltId);
    record.rowValid = false;
  }

  /**
   * Whether a body is awake; see {@link PhysicsWorld.isAwake}.
   *
   * @param id Guest body handle.
   * @returns True while the physics moves it.
   */
  isAwake(id: number): boolean {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || !record.enabled || record.kind === 'static') return false;
    if (record.character !== null) return true;
    return this.#bodies.IsActive(record.joltId);
  }

  /**
   * Ask a character controller to move at a velocity for the next step.
   *
   * The horizontal components are taken literally — a character has no inertia
   * of its own, which is what makes it feel like a game character rather than
   * a crate. The vertical component is a jump: a positive `y` while grounded
   * launches the character at that speed, and after that gravity integrates
   * until it lands again.
   *
   * @param id Guest body handle of a `character` body.
   * @param desiredVelocity Metres per second, world space.
   */
  moveCharacter(id: number, desiredVelocity: Vec3): void {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || record.character === null) return;
    record.desiredX = desiredVelocity[0];
    record.desiredY = desiredVelocity[1];
    record.desiredZ = desiredVelocity[2];
  }

  addCharacterStepGuard(permit: (motion: CharacterStepMotion) => boolean): () => void {
    this.#assertLive();
    const registration = { permit };
    this.#characterStepGuards = [...this.#characterStepGuards, registration];
    return () => {
      this.#characterStepGuards = this.#characterStepGuards.filter(
        (entry) => entry !== registration,
      );
    };
  }

  /**
   * What a character is standing on, as of the last step.
   *
   * @param id Guest body handle.
   * @returns The ground state; `in-air` for anything that is not a character.
   */
  groundState(id: number): GroundState {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || record.character === null) return 'in-air';
    const jolt = this.#jolt;
    const state = record.character.GetGroundState();
    if (state === jolt.EGroundState_OnGround) return 'on-ground';
    if (state === jolt.EGroundState_OnSteepGround) return 'on-steep-ground';
    if (state === jolt.EGroundState_NotSupported) return 'not-supported';
    return 'in-air';
  }

  // -------------------------------------------------------------------------
  // Stepping and reading
  // -------------------------------------------------------------------------

  /**
   * Advance the simulation by `dt`, then flush the contact queue for
   * `drainContacts`. Call it from `fixedUpdate` and nowhere else.
   *
   * @param dt Seconds in (0, 0.25]. Invalid values are clamped; NaN uses 1/60.
   * @param substeps Collision steps per call, rounded and clamped to 1..16.
   * @returns The number of contact events queued by this step.
   */
  step(dt: number, substeps = 1): number {
    this.#assertLive();
    this.#stepLimits.validate(dt, substeps);
    dt = this.#stepLimits.dt;
    substeps = this.#stepLimits.substeps;
    for (let i = 0; i < this.#companions.length; i++) this.#syncCompanion(this.#companions[i]);
    for (const record of this.#characters) {
      if (record.enabled) this.#stepCharacter(record, dt);
    }
    for (let i = 0; i < this.#cars.length; i++) this.#cars[i].before(dt);
    const bikes = this.#bikes;
    for (let i = 0; i < bikes.length; i += 1) bikes[i].before(dt);
    // A moving ragdoll asks for finer steps (a foot does not tunnel through the floor)
    // and its flesh before each of them. A world whose ragdolls all stand led by their
    // animation, or lie asleep, steps as it always did, the led parts moved along.
    let fleshed = false;
    const ragdolls = this.#ragdolls;
    for (let i = 0; i < ragdolls.length; i += 1) {
      if (ragdolls[i].active) {
        fleshed = true;
        break;
      }
    }
    if (ragdolls.length === 0) {
      this.#interface.Step(dt, substeps);
    } else {
      const steps = fleshed ? Math.max(substeps, RAGDOLL_STEPS) : substeps;
      const h = dt / steps;
      for (let s = 0; s < steps; s += 1) {
        for (let i = 0; i < ragdolls.length; i += 1) {
          ragdolls[i].moveLed(h);
          if (fleshed) ragdolls[i].beforeStep();
        }
        this.#interface.Step(h, 1);
      }
    }
    for (let i = 0; i < this.#companions.length; i++) this.#syncCompanion(this.#companions[i]);
    // (each vehicle looks at how the step left it: what is written on it before the next step
    // is then told from what this step's own forces did)
    for (let i = 0; i < bikes.length; i += 1) bikes[i].after();
    for (let i = 0; i < this.#cars.length; i++) this.#cars[i].after();
    const pending = this.#unmapAfterStep;
    if (pending.length > 0) {
      for (let i = 0; i < pending.length; i += 2) {
        // Only if the mapping still points at the body that was removed: an
        // add in the same step may have been handed the same Jolt key, and
        // that mapping belongs to the new body.
        if (this.#byJolt.get(pending[i]) === pending[i + 1]) {
          this.#byJolt.delete(pending[i]);
          this.#companionKeys.delete(pending[i]);
        }
      }
      pending.length = 0;
    }
    return this.#contactCount;
  }

  /**
   * Write one stride-15 row per enabled non-static body into `out`, ascending
   * by body id, exactly as the WIT `frame-input.bodies` buffer wants it:
   * `[id, px, py, pz, qx, qy, qz, qw, lvx, lvy, lvz, avx, avy, avz, groundState]`.
   *
   * Static bodies never move, so they are never written; the guest already
   * knows where it put them.
   *
   * **Grow policy.** The return value is the number of rows the world *wanted*
   * to write, which is not clamped by `out`. If `rows * 15 > out.length` only
   * the first `floor(out.length / 15)` rows landed: grow `out` to the next
   * power of two and call again. The world never allocates on your behalf, so
   * a steady-state frame does no work beyond the copy.
   * {@link PhysicsWorld.movingBodyCount} is the same number before the call, so
   * a host that sizes from it never reads twice.
   *
   * **Sleeping bodies.** Jolt puts a body that has settled to sleep, and a
   * sleeping body's row cannot have changed since the last read. Each one
   * therefore costs a single `IsActive` crossing and a 13-float copy out of the
   * record instead of fifteen crossings. The mirror is dropped whenever
   * something moves the body from outside the solver — `setTransform`,
   * `setVelocity`, `applyImpulse`, `setEnabled` — so a teleported sleeper still
   * reads true.
   *
   * @param out Destination, length a multiple of 15.
   * @returns Rows required.
   *
   * @example
   * ```ts
   * let buffer = new Float32Array(64 * 15);
   * let rows = world.readBodies(buffer);
   * if (rows * 15 > buffer.length) {
   *   buffer = new Float32Array(rows * 15);
   *   rows = world.readBodies(buffer);
   * }
   * ```
   */
  readRagdollRows(out: Float32Array, offset: number): number {
    this.#assertLive();
    let n = 0;
    for (const ragdoll of this.#ragdolls) {
      const base = (offset + n) * BODY_STRIDE;
      if (base + BODY_STRIDE > out.length) break;
      if (!ragdoll.awake || ragdoll.count === 0) continue;
      out[base] = ragdoll.partIds[0] ?? 0;
      ragdoll.readPose(0, out, base + 1);
      ragdoll.readVelocity(0, out, base + 8);
      out[base + 14] = 1;
      n += 1;
    }
    return n;
  }

  readHeldCharacterRows(out: Float32Array, offset: number): number {
    this.#assertLive();
    let n = 0;
    for (const record of this.#characters) {
      const character = record.character;
      if (record.enabled || character === null) continue;
      const base = (offset + n) * BODY_STRIDE;
      if (base + BODY_STRIDE > out.length) break;
      const p = character.GetPosition();
      const q = character.GetRotation();
      out[base] = record.id;
      out[base + 1] = p.GetX();
      out[base + 2] = p.GetY();
      out[base + 3] = p.GetZ();
      out[base + 4] = q.GetX();
      out[base + 5] = q.GetY();
      out[base + 6] = q.GetZ();
      out[base + 7] = q.GetW();
      out.fill(0, base + 8, base + 14);
      out[base + 14] = 1;
      n += 1;
    }
    return n;
  }

  readBodies(out: Float32Array): number {
    this.#assertLive();
    const ids = this.#movingIds;
    const required = ids.length;
    const capacity = Math.floor(out.length / BODY_STRIDE);
    const rows = required < capacity ? required : capacity;
    for (let i = 0; i < rows; i += 1) {
      const base = i * BODY_STRIDE;
      const record = this.#byId.get(ids[i]);
      if (record === undefined) {
        // Cannot happen while `#movingIds` and `#byId` agree, but a stale row
        // read as a live body is far worse than a zeroed one.
        out.fill(0, base, base + BODY_STRIDE);
        continue;
      }
      out[base] = record.id;
      const row = record.row;
      const character = record.character;
      if (character !== null) {
        // A `CharacterVirtual` is integrated by hand every step, so it is never
        // asleep and there is nothing to cache.
        const p = character.GetPosition();
        const q = character.GetRotation();
        const v = character.GetLinearVelocity();
        row[0] = p.GetX();
        row[1] = p.GetY();
        row[2] = p.GetZ();
        row[3] = q.GetX();
        row[4] = q.GetY();
        row[5] = q.GetZ();
        row[6] = q.GetW();
        row[7] = v.GetX();
        row[8] = v.GetY();
        row[9] = v.GetZ();
        row[10] = 0;
        row[11] = 0;
        row[12] = 0;
        const ground = character.GetGroundState();
        row[13] =
          ground === this.#jolt.EGroundState_OnGround
            ? 1
            : ground === this.#jolt.EGroundState_OnSteepGround
              ? 2
              : ground === this.#jolt.EGroundState_NotSupported
                ? 3
                : 4;
      } else if (record.rowValid && !this.#bodies.IsActive(record.joltId)) {
        out.set(row, base + 1);
        continue;
      } else {
        this.#bodies.GetPositionAndRotation(record.joltId, this.#tmpRVec3, this.#tmpQuat);
        this.#bodies.GetLinearAndAngularVelocity(record.joltId, this.#tmpVec3, this.#tmpVec3b);
        row[0] = this.#tmpRVec3.GetX();
        row[1] = this.#tmpRVec3.GetY();
        row[2] = this.#tmpRVec3.GetZ();
        row[3] = this.#tmpQuat.GetX();
        row[4] = this.#tmpQuat.GetY();
        row[5] = this.#tmpQuat.GetZ();
        row[6] = this.#tmpQuat.GetW();
        row[7] = this.#tmpVec3.GetX();
        row[8] = this.#tmpVec3.GetY();
        row[9] = this.#tmpVec3.GetZ();
        row[10] = this.#tmpVec3b.GetX();
        row[11] = this.#tmpVec3b.GetY();
        row[12] = this.#tmpVec3b.GetZ();
        row[13] = 0;
      }
      record.rowValid = true;
      out.set(row, base + 1);
    }
    return required;
  }

  /**
   * Move queued contact events into `out` and clear the queue.
   *
   * `out` is a pool you own: entries past its current length are created for
   * you once and reused on every later call, so after the first few frames
   * this allocates nothing.
   *
   * @param out Caller-owned pool of records.
   * @returns How many entries of `out` are valid.
   *
   * @example
   * ```ts
   * const pool: ContactRecord[] = [];
   * const n = world.drainContacts(pool);
   * for (let i = 0; i < n; i += 1) console.log(pool[i].phase, pool[i].a, pool[i].b);
   * ```
   */
  drainContacts(out: ContactRecord[]): number {
    this.#assertLive();
    const count = this.#contactCount;
    while (out.length < count) out.push(createContactRecord());
    for (let i = 0; i < count; i += 1) {
      const src = this.#contactPool[i];
      const dst = out[i];
      dst.a = src.a;
      dst.b = src.b;
      dst.phase = src.phase;
      dst.overlap = src.overlap;
      dst.px = src.px;
      dst.py = src.py;
      dst.pz = src.pz;
      dst.nx = src.nx;
      dst.ny = src.ny;
      dst.nz = src.nz;
      dst.impulse = src.impulse;
    }
    this.#contactCount = 0;
    return count;
  }

  // -------------------------------------------------------------------------
  // Queries
  // -------------------------------------------------------------------------

  /**
   * Closest hit along a ray.
   *
   * The returned object is a single instance owned by the world and
   * overwritten by the next query — read what you need before casting again.
   *
   * @param origin Ray start, world space.
   * @param direction Ray direction; need not be normalised.
   * @param maxDistance Metres.
   * @param mask Bitset of body `layer`s the ray may hit.
   * @param filter Optional self, sensor and reciprocal-mask exclusions.
   * @returns The hit, or null.
   *
   * @example
   * ```ts
   * const hit = world.raycast([0, 2, 0], [0, -1, 0], 10, 0xffff);
   * if (hit) console.log(hit.body, hit.distance);
   * ```
   */
  raycast(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    mask: number,
    filter?: ShapeQueryFilter,
  ): RayHit | null {
    this.#assertLive();
    return this.#castRay(
      origin[0],
      origin[1],
      origin[2],
      direction[0],
      direction[1],
      direction[2],
      maxDistance,
      mask,
      false,
      filter,
    )
      ? this.#hit
      : null;
  }

  /**
   * Cast many rays in one call, the shape the WIT `raycast-batch` import wants.
   *
   * @param rays Stride 7: `ox, oy, oz, dx, dy, dz, maxDistance`.
   * @param mask Bitset of body `layer`s the rays may hit.
   * @param out Stride 9: `hit, body, px, py, pz, nx, ny, nz, distance`.
   * @param backFaces Count a mesh triangle hit from behind too. Off by default, as for
   *   `raycast`; a character stands on either side of one, so a probe for the ground under
   *   a character wants it on.
   * @returns Number of rays processed, the lesser of what the two buffers hold.
   *
   * @example
   * ```ts
   * const rays = new Float32Array([0, 2, 0, 0, -1, 0, 10]);
   * const hits = new Float32Array(9);
   * world.raycastBatch(rays, 0xffff, hits);
   * if (hits[0] === 1) console.log('body', hits[1], 'at', hits[8]);
   * ```
   */
  raycastBatch(rays: Float32Array, mask: number, out: Float32Array, backFaces = false): number {
    this.#assertLive();
    const count = Math.min(
      Math.floor(rays.length / RAY_STRIDE),
      Math.floor(out.length / RAY_HIT_STRIDE),
    );
    for (let i = 0; i < count; i += 1) {
      const r = i * RAY_STRIDE;
      const o = i * RAY_HIT_STRIDE;
      const found = this.#castRay(
        rays[r],
        rays[r + 1],
        rays[r + 2],
        rays[r + 3],
        rays[r + 4],
        rays[r + 5],
        rays[r + 6],
        mask,
        backFaces,
      );
      if (!found) {
        out.fill(0, o, o + RAY_HIT_STRIDE);
        continue;
      }
      const hit = this.#hit;
      out[o] = 1;
      out[o + 1] = hit.body;
      out[o + 2] = hit.px;
      out[o + 3] = hit.py;
      out[o + 4] = hit.pz;
      out[o + 5] = hit.nx;
      out[o + 6] = hit.ny;
      out[o + 7] = hit.nz;
      out[o + 8] = hit.distance;
    }
    return count;
  }

  /**
   * Guest body ids overlapping a sphere, nearest first.
   *
   * This allocates the result array, so it belongs in spawn and interaction
   * code, not in a system that runs every step. Use
   * {@link PhysicsWorld.overlapSphereInto} there.
   *
   * @param center Sphere centre, world space.
   * @param radius Metres.
   * @param mask Bitset of body `layer`s to consider.
   * @returns Body ids, nearest first.
   *
   * @example
   * ```ts
   * for (const id of world.overlapSphere([0, 1, 0], 3, 0xffff)) console.log(id);
   * ```
   */
  overlapSphere(center: Vec3, radius: number, mask: number): number[] {
    const found = this.overlapSphereInto(center, radius, mask, EMPTY_IDS);
    const out = new Array<number>(found);
    for (let i = 0; i < found; i += 1) out[i] = this.#overlapIds[i];
    return out;
  }

  /**
   * {@link PhysicsWorld.overlapSphere} without the allocation.
   *
   * @param center Sphere centre, world space.
   * @param radius Metres.
   * @param mask Bitset of body `layer`s to consider.
   * @param out Destination for body ids, nearest first.
   * @returns The number of overlapping bodies found, which may exceed
   *   `out.length`; only the first `out.length` were written.
   *
   * @example
   * ```ts
   * const ids = new Uint32Array(16);
   * const n = world.overlapSphereInto([0, 1, 0], 3, 0xffff, ids);
   * ```
   */
  overlapSphereInto(center: Vec3, radius: number, mask: number, out: Uint32Array): number {
    this.#assertLive();
    const broadPhase = this.#prepareQuery(mask);
    if (broadPhase === null) return 0;
    this.#overlapCollector.Reset();
    this.#tmpRVec3.Set(center[0], center[1], center[2]);
    const transform = this.#jolt.RMat44.prototype.sTranslation(this.#tmpRVec3);
    this.#tmpVec3.Set(radius, radius, radius);
    this.#system
      .GetNarrowPhaseQuery()
      .CollideShape(
        this.#overlapShape,
        this.#tmpVec3,
        transform,
        this.#overlapSettings,
        this.#zeroOffset,
        this.#overlapCollector,
        broadPhase,
        this.#objectLayerFilter,
        this.#bodyFilter,
        this.#shapeFilter,
      );

    return this.#collectOverlaps(center, out);
  }

  /**
   * Sweep cached convex geometry with the same filters and id mapping as raycast.
   *
   * @param shape Convex query dimensions in metres.
   * @param position World-space query centre.
   * @param rotation Query orientation, xyzw.
   * @param direction Sweep direction; need not be normalized.
   * @param maxDistance Maximum travel distance in metres.
   * @param mask Bitset of accepted body layers.
   * @param filter Optional self, sensor and reciprocal-mask policy.
   * @returns Reused closest-hit record, or null when nothing is hit.
   */
  castShape(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    mask: number,
    filter?: ShapeQueryFilter,
  ): RayHit | null {
    this.#assertLive();
    const broadPhase = this.#prepareQuery(mask);
    const length = Math.hypot(direction[0], direction[1], direction[2]);
    if (broadPhase === null || !(length > 0) || !(maxDistance > 0)) return null;
    const queries = this.#queryShapes;
    const entry = queries.get(shape);
    queries.transform(position, rotation, entry.cast.mCenterOfMassStart);
    const scale = maxDistance / length;
    entry.cast.mDirection.Set(direction[0] * scale, direction[1] * scale, direction[2] * scale);
    queries.collector.Reset();
    queries.filteredCollector.Reset();
    this.#castFilter = filter;
    // RShapeCast caches immutable world bounds in its constructor, and 1.1.0 does not
    // expose them. Query the swept AABB ourselves, then cast against each candidate's
    // TransformedShape: Jolt recalculates the local cast bounds on that path.
    queries.transform(position, rotation);
    const bounds = entry.shape.GetWorldSpaceBounds(queries.matrix.ToMat44(), queries.scale);
    const min = bounds.mMin,
      max = bounds.mMax;
    const dx = direction[0] * scale,
      dy = direction[1] * scale,
      dz = direction[2] * scale;
    queries.bounds.mMin.Set(
      min.GetX() + Math.min(0, dx),
      min.GetY() + Math.min(0, dy),
      min.GetZ() + Math.min(0, dz),
    );
    queries.bounds.mMax.Set(
      max.GetX() + Math.max(0, dx),
      max.GetY() + Math.max(0, dy),
      max.GetZ() + Math.max(0, dz),
    );
    queries.activeCast = entry.cast;
    this.#shapeCandidates.Reset();
    this.#system
      .GetBroadPhaseQuery()
      .CollideAABox(queries.bounds, this.#shapeCandidates, broadPhase, this.#objectLayerFilter);
    queries.activeCast = null;
    this.#castFilter = undefined;
    let hit = queries.collector.HadHit() ? queries.collector.mHit : null;
    if (filter) {
      const hits = queries.filteredCollector.mHits;
      for (let i = 0; i < hits.size(); i += 1) {
        const candidate = hits.at(i),
          axis = candidate.mPenetrationAxis;
        if (
          filter.ignoreInitialSeparating &&
          candidate.mFraction <= 0 &&
          direction[0] * axis.GetX() + direction[1] * axis.GetY() + direction[2] * axis.GetZ() <
            -1e-8
        )
          continue;
        if (
          hit === null ||
          candidate.mFraction < hit.mFraction ||
          (candidate.mFraction === hit.mFraction &&
            candidate.mPenetrationDepth > hit.mPenetrationDepth)
        )
          hit = candidate;
      }
    }
    if (hit === null) return null;
    const id = this.#byJolt.get(hit.mBodyID2.GetIndexAndSequenceNumber());
    if (id === undefined) return null;
    const point = hit.mContactPointOn2;
    const normal = hit.mPenetrationAxis;
    const inv = -1 / Math.hypot(normal.GetX(), normal.GetY(), normal.GetZ());
    const out = this.#hit;
    out.body = id;
    out.px = point.GetX();
    out.py = point.GetY();
    out.pz = point.GetZ();
    out.nx = normal.GetX() * inv;
    out.ny = normal.GetY() * inv;
    out.nz = normal.GetZ() * inv;
    this.#tmpRVec3.Set(out.px, out.py, out.pz);
    const targetBody = this.#lock.TryGetBody(hit.mBodyID2);
    const surface = targetBody.GetWorldSpaceSurfaceNormal(hit.mSubShapeID2, this.#tmpRVec3);
    out.impactNx = surface.GetX();
    out.impactNy = surface.GetY();
    out.impactNz = surface.GetZ();
    out.distance = Math.max(0, hit.mFraction) * maxDistance;
    out.startPenetrating = hit.mFraction <= 0 && hit.mPenetrationDepth > 1e-6;
    out.depth = Math.max(0, hit.mPenetrationDepth);
    return out;
  }

  /**
   * Overlap cached geometry; body ids are deduplicated and sorted like sphere overlaps.
   *
   * @param shape Convex query dimensions in metres.
   * @param position World-space query centre.
   * @param rotation Query orientation, xyzw.
   * @param mask Bitset of accepted body layers.
   * @param out Destination for deduplicated body ids, nearest first.
   * @returns Required capacity; only out.length results are written.
   */
  overlapShapeInto(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    mask: number,
    out: Uint32Array,
  ): number {
    this.#assertLive();
    const broadPhase = this.#prepareQuery(mask);
    this.#overlapCollector.Reset();
    if (broadPhase === null) return 0;
    const queries = this.#queryShapes;
    const entry = queries.get(shape);
    queries.transform(position, rotation);
    this.#overlapCollector.Reset();
    this.#system
      .GetNarrowPhaseQuery()
      .CollideShape(
        entry.shape,
        queries.scale,
        queries.matrix,
        this.#overlapSettings,
        this.#zeroOffset,
        this.#overlapCollector,
        broadPhase,
        this.#objectLayerFilter,
        this.#bodyFilter,
        this.#shapeFilter,
      );
    return this.#collectOverlaps(position, out);
  }

  /**
   * Return real Jolt MTDs without fabricating depths from overlap ids.
   *
   * @param shape Query capsule or other convex shape.
   * @param position Centre in world space.
   * @param rotation Orientation, xyzw.
   * @param mask Accepted layers.
   * @param out Packed rows [id, nx, ny, nz, depth].
   * @param filter Optional self/sensor and reciprocal-layer exclusions.
   * @param points Optional xyz triples of contact points on the other body, matching contact rows.
   * @returns Required row capacity; only complete rows are written.
   * @example world.overlapShapeContactsInto(shape, [0,0,0], [0,0,0,1], 1, contacts);
   */
  overlapShapeContactsInto(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    mask: number,
    out: Float64Array,
    filter?: ShapeQueryFilter,
    points?: Float64Array,
  ): number {
    const bodyCount = this.overlapShapeInto(shape, position, rotation, mask, this.#emptyOverlapIds);
    const hits = this.#overlapCollector.mHits;
    let count = 0;
    const entries = points === undefined ? hits.size() : bodyCount;
    for (let i = 0; i < entries; i += 1) {
      let h = hits.at(i);
      // Point consumers get deepest contacts in the same nearest-body order as
      // overlapShapeInto, so bounded buffers cover the same bodies in both calls.
      if (points !== undefined) {
        let deepest = -1;
        let depth = -Infinity;
        for (let j = 0; j < hits.size(); j += 1) {
          const candidate = hits.at(j);
          if (
            this.#companionKeys.has(candidate.mBodyID2.GetIndexAndSequenceNumber()) ||
            this.#byJolt.get(candidate.mBodyID2.GetIndexAndSequenceNumber()) !== this.#overlapIds[i]
          )
            continue;
          if (candidate.mPenetrationDepth <= depth) continue;
          deepest = j;
          depth = candidate.mPenetrationDepth;
        }
        if (deepest < 0) continue;
        h = hits.at(deepest);
      }
      const id = this.#byJolt.get(h.mBodyID2.GetIndexAndSequenceNumber());
      if (
        id === undefined ||
        this.#byId.get(id)?.physicsOnly ||
        this.#companionKeys.has(h.mBodyID2.GetIndexAndSequenceNumber()) ||
        id === filter?.ignoreBody ||
        filter?.acceptBody?.(id) === false ||
        !(h.mPenetrationDepth > 1e-6)
      )
        continue;
      const body = this.#lock.TryGetBody(h.mBodyID2);
      if (filter?.ignoreSensors && body.IsSensor()) continue;
      if (
        filter?.layer !== undefined &&
        ((this.#byId.get(id)?.mask ?? 0xffff) & filter.layer) === 0
      )
        continue;
      const n = h.mPenetrationAxis,
        inv = -1 / Math.hypot(n.GetX(), n.GetY(), n.GetZ());
      const offset = count++ * 5;
      if (offset + 5 > out.length) continue;
      out[offset] = id;
      out[offset + 1] = n.GetX() * inv;
      out[offset + 2] = n.GetY() * inv;
      out[offset + 3] = n.GetZ() * inv;
      out[offset + 4] = h.mPenetrationDepth;
      if (points !== undefined && (offset / 5 + 1) * 3 <= points.length) {
        const point = h.mContactPointOn2;
        const pointOffset = (offset / 5) * 3;
        points[pointOffset] = point.GetX();
        points[pointOffset + 1] = point.GetY();
        points[pointOffset + 2] = point.GetZ();
      }
    }
    return count;
  }

  /**
   * Collect shared overlap results, including host-owned ragdoll ids.
   *
   * @param center World-space query centre.
   * @param out Destination for deduplicated body ids, nearest first.
   * @returns Number of unique overlapping bodies.
   */
  #collectOverlaps(center: Vec3, out: Uint32Array): number {
    const hits = this.#overlapCollector.mHits;
    const hitCount = hits.size();
    if (this.#overlapIds.length < hitCount) {
      this.#overlapIds = new Uint32Array(atLeast(hitCount));
      this.#overlapDist = new Float64Array(this.#overlapIds.length);
    }
    // One epoch per query: a stamp that matches means "already collected", so
    // nothing has to be cleared between calls and the dedupe stays O(1) rather
    // than scanning what has been found so far.
    this.#overlapEpoch += 1;
    const epoch = this.#overlapEpoch;
    const seen = this.#overlapSeen;
    let previousId = 0;
    let found = 0;
    for (let i = 0; i < hitCount; i += 1) {
      const hit = hits.at(i);
      const id = this.#byJolt.get(hit.mBodyID2.GetIndexAndSequenceNumber());
      if (
        id === undefined ||
        this.#byId.get(id)?.physicsOnly ||
        this.#companionKeys.has(hit.mBodyID2.GetIndexAndSequenceNumber())
      )
        continue;
      // A mesh collider reports one hit per triangle, so the same body arrives
      // many times in a row: the common case never touches the stamp table.
      if (id === previousId) continue;
      previousId = id;
      if (id < seen.length) {
        if (seen[id] === epoch) continue;
        seen[id] = epoch;
      } else {
        let duplicate = false;
        for (let k = 0; k < found; k += 1)
          if (this.#overlapIds[k] === id) {
            duplicate = true;
            break;
          }
        if (duplicate) continue;
      }
      const p = hit.mContactPointOn2;
      const dx = p.GetX() - center[0];
      const dy = p.GetY() - center[1];
      const dz = p.GetZ() - center[2];
      this.#overlapIds[found] = id;
      this.#overlapDist[found] = dx * dx + dy * dy + dz * dz;
      found += 1;
    }

    // Insertion sort by distance. `found` is a handful of bodies in practice.
    for (let i = 1; i < found; i += 1) {
      const id = this.#overlapIds[i];
      const d = this.#overlapDist[i];
      let j = i - 1;
      while (j >= 0 && this.#overlapDist[j] > d) {
        this.#overlapIds[j + 1] = this.#overlapIds[j];
        this.#overlapDist[j + 1] = this.#overlapDist[j];
        j -= 1;
      }
      this.#overlapIds[j + 1] = id;
      this.#overlapDist[j + 1] = d;
    }
    const written = Math.min(found, out.length);
    for (let i = 0; i < written; i += 1) out[i] = this.#overlapIds[i];
    return found;
  }

  // -------------------------------------------------------------------------
  // Introspection and teardown
  // -------------------------------------------------------------------------

  /**
   * How many bodies the world currently holds.
   *
   * @returns The live body count.
   */
  get bodyCount(): number {
    return this.#allIds.length;
  }

  /**
   * How many rows the next {@link PhysicsWorld.readBodies} will fill: the
   * enabled, non-static bodies. A host sizes its destination from this and
   * never reads twice.
   *
   * @returns The moving body count.
   */
  get movingBodyCount(): number {
    return this.#movingIds.length;
  }

  /**
   * Bumped on every add, remove, enable and disable.
   *
   * @returns The structural revision counter.
   */
  get revision(): number {
    return this.#revision;
  }

  /**
   * Every live body id, ascending. The array is the world's own; treat it as
   * read-only and do not hold it across a structural change.
   *
   * @returns Live body ids.
   */
  bodyIds(): readonly number[] {
    return this.#allIds;
  }

  /**
   * Local-space shape bounds plus world transform, for debug drawing.
   *
   * Writes 13 floats at `offset`: `minX, minY, minZ, maxX, maxY, maxZ,
   * px, py, pz, qx, qy, qz, qw`.
   *
   * @param id Guest body handle.
   * @param out Destination, at least `offset + 13` long.
   * @param offset Where to start writing.
   * @returns False when the body is unknown or `out` is too small.
   */
  readBodyBounds(id: number, out: Float32Array, offset: number): boolean {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || out.length < offset + 13) return false;
    // Jolt's local bounds are about the shape's centre of mass, but the pose is
    // the shape's origin: a hull standing on its base (a house) would be drawn
    // sunk by half its height. Shifted here into the origin's frame.
    const bounds = record.shape.GetLocalBounds();
    const centre = record.shape.GetCenterOfMass();
    const min = bounds.mMin;
    const max = bounds.mMax;
    out[offset] = min.GetX() + centre.GetX();
    out[offset + 1] = min.GetY() + centre.GetY();
    out[offset + 2] = min.GetZ() + centre.GetZ();
    out[offset + 3] = max.GetX() + centre.GetX();
    out[offset + 4] = max.GetY() + centre.GetY();
    out[offset + 5] = max.GetZ() + centre.GetZ();
    return this.readBodyPose(id, out, offset + 6);
  }

  /** @inheritDoc */
  withBodyMesh<T>(id: number, read: (jolt: JoltModule, shape: JoltShape) => T): T | undefined {
    this.#assertLive();
    const shape = this.#byId.get(id)?.shape;
    if (shape?.GetSubType() === this.#jolt.EShapeSubType_Mesh) return read(this.#jolt, shape);
    return undefined;
  }

  /**
   * The world transform of one body: `px, py, pz, qx, qy, qz, qw`.
   *
   * The pose half of {@link PhysicsWorld.readBodyBounds}. A body's *local*
   * bounds cannot change — the shape is immutable — so a debug view reads the
   * bounds once when the body set changes and only the pose thereafter, which
   * is half as many wasm crossings per body per frame.
   *
   * @param id Guest body handle.
   * @param out Destination, at least `offset + 7` long.
   * @param offset Where to start writing.
   * @returns False when the body is unknown or `out` is too small.
   *
   * @example
   * ```ts
   * const pose = new Float32Array(7);
   * if (world.readBodyPose(1, pose, 0)) console.log(pose[1]); // y
   * ```
   */
  readBodyPose(id: number, out: Float32Array, offset: number): boolean {
    this.#assertLive();
    const record = this.#byId.get(id);
    if (record === undefined || out.length < offset + 7) return false;
    if (record.character !== null) {
      const p = record.character.GetPosition();
      const q = record.character.GetRotation();
      out[offset] = p.GetX();
      out[offset + 1] = p.GetY();
      out[offset + 2] = p.GetZ();
      out[offset + 3] = q.GetX();
      out[offset + 4] = q.GetY();
      out[offset + 5] = q.GetZ();
      out[offset + 6] = q.GetW();
      return true;
    }
    this.#bodies.GetPositionAndRotation(record.joltId, this.#tmpRVec3, this.#tmpQuat);
    out[offset] = this.#tmpRVec3.GetX();
    out[offset + 1] = this.#tmpRVec3.GetY();
    out[offset + 2] = this.#tmpRVec3.GetZ();
    out[offset + 3] = this.#tmpQuat.GetX();
    out[offset + 4] = this.#tmpQuat.GetY();
    out[offset + 5] = this.#tmpQuat.GetZ();
    out[offset + 6] = this.#tmpQuat.GetW();
    return true;
  }

  /**
   * Build a ragdoll in this world. See {@link Ragdoll}.
   *
   * The first ragdoll also makes the world's sleep rule stricter (a body sleeps once it
   * has really stopped: a point speed under 8 mm/s for a second, Jolt's own 30 mm/s for
   * half a second), because a limb still easing over was otherwise frozen where it was.
   *
   * @param spec The parts, the root first, with their joints' ranges.
   * @returns The live ragdoll, every part led by its pose (kinematic) and asleep.
   *
   * @example
   * ```ts
   * const ragdoll = world.createRagdoll({ parts, layer: 0b100000000, mask: 0b11 });
   * ragdoll.kinematic(0, false); // the hips are the physics' now
   * world.step(1 / 60);
   * ```
   */
  createRagdoll(spec: RagdollSpec): Ragdoll {
    this.#assertLive();
    if (spec.parts.length === 0) throw new Error('ragdoll: no parts');
    if (this.#ragdolls.length === 0) {
      const settings = this.#system.GetPhysicsSettings();
      settings.mPointVelocitySleepThreshold = 0.008;
      settings.mTimeBeforeSleep = 1;
      this.#system.SetPhysicsSettings(settings);
    }
    const slot = this.#layers.slotFor(spec.layer >>> 0, spec.mask >>> 0, true);
    const group = this.#nextGroup;
    this.#nextGroup += 1;
    const ragdoll = new JoltRagdoll(
      {
        jolt: this.#jolt,
        system: this.#system,
        bodies: this.#bodies,
        slot,
        group,
        mapPart: (owner, part, joltKey) => {
          const id = this.#nextPartId;
          this.#nextPartId += 1;
          this.#byJolt.set(joltKey, id);
          this.#ragdollParts.set(id, { ragdoll: owner, part });
          return id;
        },
        unmapPart: (joltKey, id) => {
          this.#ragdollParts.delete(id);
          this.#unmapAfterStep.push(joltKey, id);
        },
        release: (owner) => {
          const index = this.#ragdolls.indexOf(owner);
          if (index >= 0) this.#ragdolls.splice(index, 1);
          this.#revision += 1;
        },
      },
      spec,
    );
    this.#ragdolls.push(ragdoll);
    this.#revision += 1;
    return ragdoll;
  }

  /**
   * Attach an impulse-driven car; ownership ends automatically with the body.
   *
   * @param body - Existing dynamic body handle.
   * @param settings - Validated handling tuning in SI units.
   * @param initialState - Optional saved steering, direction and wheel integration state.
   * @returns An attachment whose state storage is reused each step.
   * @example
   * const car = world.createArcadeVehicle(body, settings);
   * world.setVehicleInput(car, { throttle: 1, steer: 0, brake: 0, handbrake: 0 });
   * world.step(1 / 60);
   */
  createArcadeVehicle(
    body: number,
    settings: Readonly<VehicleSettings>,
    initialState?: Readonly<VehicleState>,
  ): ArcadeVehicle {
    this.#assertLive();
    const record = this.#byId.get(body);
    if (!record || record.kind !== 'dynamic')
      throw new Error('arcade vehicle requires a known dynamic body');
    if (this.#cars.some((car) => car.body === body))
      throw new Error('arcade vehicle already attached');
    const car = new ArcadeVehicle(
      this,
      body,
      this.#lock.TryGetBody(record.joltId),
      (id) => {
        const support = this.#byId.get(id);
        return support && support.enabled ? this.#lock.TryGetBody(support.joltId) : null;
      },
      () => record.enabled,
      record.mask,
      record.layer,
      settings,
      initialState,
    );
    this.#cars.push(car);
    return car;
  }

  /**
   * Submit a step of control intent.
   *
   * @param handle - Vehicle attachment belonging to this world.
   * @param input - Finite normalized control intent.
   * @param gripScale - Tire grip multiplier clamped to [0,1].
   */
  setVehicleInput(handle: ArcadeVehicle, input: Readonly<VehicleInput>, gripScale = 1): void {
    this.#car(handle);
    handle.setInput(input, gripScale);
  }
  /**
   * Reset motion, inputs, modifiers and interpolation history.
   *
   * @param handle - Vehicle attachment belonging to this world.
   * @param pose - World-space pose.
   * @param pose.position - World-space position in metres.
   * @param pose.rotation - Orientation in xyzw order.
   */
  resetVehicle(handle: ArcadeVehicle, pose: { position: Vec3; rotation: Quat }): void {
    this.#car(handle);
    handle.reset(pose);
  }
  /**
   * Borrow post-step telemetry.
   *
   * @returns The attachment-owned state.
   * @param handle - Vehicle attachment belonging to this world.
   */
  vehicleState(handle: ArcadeVehicle): Readonly<VehicleState> {
    this.#car(handle);
    return handle.state();
  }
  /**
   * Remove handling; safe to repeat on an already removed handle.
   *
   * @param handle - Vehicle attachment belonging to this world.
   */
  removeVehicle(handle: ArcadeVehicle): void {
    if (handle.world !== this) throw new Error('Foreign arcade vehicle');
    const index = this.#cars.indexOf(handle);
    if (index >= 0) {
      this.#cars.splice(index, 1);
      handle.live = false;
    }
  }
  #car(handle: ArcadeVehicle): void {
    this.#assertLive();
    if (handle.world !== this || !handle.live) throw new Error('Invalid arcade vehicle');
  }

  /**
   * Make a body a motorbike.
   *
   * The body must be dynamic and already in the world, and its shape must clear the ground:
   * the wheels are not part of it. They are cast from it each step, hold it up on their
   * springs and turn by the ground they cover.
   *
   * @param spec The body, its two wheels (front, then rear) and what they roll on.
   * @returns The motorbike. Dispose it before removing its body.
   * @throws {Error} When the body is unknown or is not a dynamic body.
   *
   * @example
   * ```ts
   * const bike = world.createMotorcycle({
   *   body: 7,
   *   wheels: [
   *     { axle: [0, -0.2, 0.9], radius: 0.35, width: 0.3, up: 0.04, down: 0.03, steer: 0.25, driven: false, brake: 500 },
   *     { axle: [0, -0.2, -0.9], radius: 0.35, width: 0.3, up: 0.05, down: 0.03, steer: 0, driven: true, brake: 250 },
   *   ],
   *   layer: 0b1,
   *   mask: 0b11,
   * });
   * bike.drive(1, 0, 0);
   * world.step(1 / 60);
   * ```
   */
  createMotorcycle(spec: MotorcycleSpec): Motorcycle {
    this.#assertLive();
    const record = this.#byId.get(spec.body);
    if (record === undefined) throw new Error(`motorcycle: body ${String(spec.body)} is unknown`);
    if (record.kind !== 'dynamic') throw new Error('motorcycle: the body must be a dynamic body');
    const body = this.#lock.TryGetBody(record.joltId);
    const slot = this.#layers.slotFor(spec.layer >>> 0, spec.mask >>> 0, true);
    const bike = new JoltMotorcycle(
      {
        jolt: this.#jolt,
        system: this.#system,
        bodies: this.#bodies,
        body,
        bodyId: record.joltId,
        slot,
        release: (owner) => {
          const index = this.#bikes.indexOf(owner);
          if (index >= 0) this.#bikes.splice(index, 1);
        },
      },
      spec,
    );
    this.#bikes.push(bike);
    return bike;
  }

  /**
   * Make a body a monowheel.
   *
   * The body must be dynamic and already in the world, and its shape must clear the ground:
   * the wheel is not part of it. It is cast from the body each step, holds it up and turns by
   * the ground it covers; the balance keeps the body level front to back, leans it into a
   * turn and holds it upright at rest.
   *
   * @param spec The body, its one wheel and what it rolls on.
   * @returns The monowheel. Dispose it before removing its body.
   * @throws {Error} When the body is unknown or is not a dynamic body.
   *
   * @example
   * ```ts
   * const wheel = world.createMonowheel({
   *   body: 7,
   *   wheel: { axle: [0, 0, 0], radius: 0.95, width: 0.36, up: 0.02, down: 0.02, brake: 900 },
   *   layer: 0b1,
   *   mask: 0b11,
   * });
   * wheel.drive(1, 0, 0);
   * world.step(1 / 60);
   * ```
   */
  createMonowheel(spec: MonowheelSpec): Monowheel {
    this.#assertLive();
    const record = this.#byId.get(spec.body);
    if (record === undefined) throw new Error(`monowheel: body ${String(spec.body)} is unknown`);
    if (record.kind !== 'dynamic') throw new Error('monowheel: the body must be a dynamic body');
    const body = this.#lock.TryGetBody(record.joltId);
    const slot = this.#layers.slotFor(spec.layer >>> 0, spec.mask >>> 0, true);
    const wheel = new JoltMonowheel(
      {
        jolt: this.#jolt,
        system: this.#system,
        bodies: this.#bodies,
        body,
        bodyId: record.joltId,
        slot,
        gravity: Math.hypot(this.#gravity[0], this.#gravity[1], this.#gravity[2]) || 9.81,
        release: (owner) => {
          const index = this.#bikes.indexOf(owner);
          if (index >= 0) this.#bikes.splice(index, 1);
        },
      },
      spec,
    );
    this.#bikes.push(wheel);
    return wheel;
  }

  /**
   * Which ragdoll and part a body id from a query names.
   *
   * @param id A body id a `raycast` or `overlapSphere` reported.
   * @returns The ragdoll and the part's index, or null for an ordinary body.
   */
  ragdollPartOf(id: number): { ragdoll: Ragdoll; part: number } | null {
    return this.#ragdollParts.get(id) ?? null;
  }

  /**
   * Free every Jolt object this world owns.
   *
   * Jolt is a C++ library behind emscripten: **nothing** is garbage collected.
   * Every `new jolt.X` needs a matching `jolt.destroy`, every reference-counted
   * object an `AddRef`/`Release` pair. This method is the one place that has to
   * get it right, and the order matters: bodies and characters first (they
   * hold shape references), then the scratch objects, then the
   * `JoltInterface`, and only then the layer filters the interface was
   * borrowing. Calling it twice is a no-op.
   */
  dispose(): void {
    if (this.#disposed) return;
    for (const id of this.#jointIds.slice()) this.removeJoint(id);
    this.#queryShapes.dispose();
    this.#jolt.destroy(this.#shapeCandidates);
    this.#jolt.destroy(this.#queryBodyId);
    this.#disposed = true;
    const jolt = this.#jolt;

    // Before anything else: the listener is about to be freed, and removing a
    // body fires `OnContactRemoved`.
    this.#system.SetContactListener(null as unknown as JoltInstance<'ContactListener'>);

    // Ragdolls first: their joints hold their bodies.
    while (this.#cars.length > 0) this.removeVehicle(this.#cars[0]);
    for (const bike of [...this.#bikes]) bike.dispose();
    for (const ragdoll of [...this.#ragdolls]) ragdoll.dispose();
    this.#ragdolls.length = 0;
    this.#ragdollParts.clear();

    for (const id of [...this.#allIds]) {
      const record = this.#byId.get(id);
      if (record === undefined) continue;
      if (record.character !== null) {
        // Destroying the controller destroys its inner body with it.
        jolt.destroy(record.character);
        record.character = null;
      } else {
        if (record.enabled) this.#bodies.RemoveBody(record.joltId);
        this.#bodies.DestroyBody(record.joltId);
      }
      this.#destroyCompanion(record);
      record.shape.Release();
      jolt.destroy(record.joltId);
    }
    this.#byId.clear();
    this.#byJolt.clear();
    this.#companionKeys.clear();
    this.#allIds.length = 0;
    this.#movingIds.length = 0;
    this.#characters.length = 0;
    this.#characterStepGuards = [];
    this.#unmapAfterStep.length = 0;
    this.#contactCount = 0;
    this.#reportingBodies = 0;
    this.#stayBodies = 0;

    jolt.destroy(this.#contactListener);
    jolt.destroy(this.#extendedUpdate);
    jolt.destroy(this.#objectLayerFilter);
    jolt.destroy(this.#shapeFilter);
    jolt.destroy(this.#queryBodyFilter);
    jolt.destroy(this.#bodyFilter);
    jolt.destroy(this.#broadPhaseMoving);
    jolt.destroy(this.#broadPhaseStatic);
    jolt.destroy(this.#broadPhaseFilter);
    jolt.destroy(this.#overlapCollector);
    jolt.destroy(this.#overlapSettings);
    this.#overlapShape.Release();
    jolt.destroy(this.#rayCollector);
    jolt.destroy(this.#filteredRayCollector);
    jolt.destroy(this.#raySettings);
    jolt.destroy(this.#raySettingsBack);
    jolt.destroy(this.#ray);
    jolt.destroy(this.#zeroOffset);
    jolt.destroy(this.#tmpQuat);
    jolt.destroy(this.#tmpRVec3b);
    jolt.destroy(this.#tmpRVec3);
    jolt.destroy(this.#tmpVec3b);
    jolt.destroy(this.#tmpVec3);
    jolt.destroy(this.#gravityVec);

    jolt.destroy(this.#interface);
    this.#layers.dispose();
  }

  // -------------------------------------------------------------------------
  // Internals
  // -------------------------------------------------------------------------

  /**
   * Throw if the world has been disposed.
   */
  #assertLive(): void {
    if (this.#disposed) throw new Error('this PhysicsWorld has been disposed');
  }

  /**
   * Build (or borrow) the Jolt shape for a body.
   *
   * @param args Body description.
   * @returns A shape whose reference the caller must take.
   */
  #buildShape(args: BodyArgs): JoltShape {
    const jolt = this.#jolt;
    const d = args.dims;
    switch (args.shape) {
      case 'box': {
        const hx = dim(d, 0);
        const hy = dim(d, 1);
        const hz = dim(d, 2);
        const half = new jolt.Vec3(hx, hy, hz);
        const shape = new jolt.BoxShape(half, convexRadius(Math.min(hx, hy, hz)));
        jolt.destroy(half);
        return shape;
      }
      case 'sphere':
        return new jolt.SphereShape(dim(d, 0));
      case 'capsule':
        return new jolt.CapsuleShape(dim(d, 1), dim(d, 0));
      case 'cylinder': {
        const radius = dim(d, 0);
        const halfHeight = dim(d, 1);
        return new jolt.CylinderShape(
          halfHeight,
          radius,
          convexRadius(Math.min(radius, halfHeight)),
        );
      }
      case 'mesh':
      case 'convex': {
        if (args.geometry === undefined) {
          throw new Error(
            `body ${String(args.id)} is a '${args.shape}' shape but has no geometry; ` +
              `build one with meshShapeFromGeometry() or convexHullFromPoints()`,
          );
        }
        return args.geometry;
      }
    }
  }

  /**
   * Create the rigid body half of `addBody`.
   *
   * @param record Record to fill in.
   * @param args Body description.
   * @param shape Shape to use.
   * @param slot Jolt object layer.
   * @param flags Body switches.
   */
  #createRigidBody(
    record: BodyRecord,
    args: BodyArgs,
    shape: JoltShape,
    slot: number,
    flags: BodyFlags,
  ): void {
    const jolt = this.#jolt;
    const motion =
      args.kind === 'static'
        ? jolt.EMotionType_Static
        : args.kind === 'kinematic'
          ? jolt.EMotionType_Kinematic
          : jolt.EMotionType_Dynamic;

    this.#tmpRVec3.Set(args.position[0], args.position[1], args.position[2]);
    this.#tmpQuat.Set(args.rotation[0], args.rotation[1], args.rotation[2], args.rotation[3]);
    const settings = new jolt.BodyCreationSettings(
      shape,
      this.#tmpRVec3,
      this.#tmpQuat,
      motion,
      slot,
    );
    settings.mFriction = args.friction;
    settings.mRestitution = args.restitution;
    settings.mLinearDamping = args.linearDamping ?? 0.05;
    settings.mAngularDamping = args.angularDamping ?? 0.05;
    if (flags.sensor === true || flags.queryOnly === true) {
      settings.mIsSensor = true;
      settings.mCollideKinematicVsNonDynamic = true;
    }
    if (flags.noSleep === true) settings.mAllowSleeping = false;
    if (flags.ccd === true) settings.mMotionQuality = jolt.EMotionQuality_LinearCast;
    if (this.#plane && args.kind !== 'static') {
      settings.mAllowedDOFs =
        flags.lockRotation === true
          ? jolt.EAllowedDOFs_TranslationX | jolt.EAllowedDOFs_TranslationY
          : jolt.EAllowedDOFs_Plane2D;
    } else if (flags.lockRotation === true) {
      settings.mAllowedDOFs =
        jolt.EAllowedDOFs_TranslationX |
        jolt.EAllowedDOFs_TranslationY |
        jolt.EAllowedDOFs_TranslationZ;
    }
    if (args.kind === 'dynamic' && args.mass > 0) {
      settings.mOverrideMassProperties = jolt.EOverrideMassProperties_CalculateInertia;
      settings.mMassPropertiesOverride.mMass = args.mass;
    }

    const activation =
      args.kind === 'static' || flags.asleep === true
        ? jolt.EActivation_DontActivate
        : jolt.EActivation_Activate;
    // `CreateAndAddBody` hands back a temporary. Copy the number out of it, and
    // evict its wrapper: the address is Jolt's scratch and will be a different
    // body's next time, so an interned wrapper here is a per-spawn leak.
    const created = this.#bodies.CreateAndAddBody(settings, activation);
    const key = created.GetIndexAndSequenceNumber();
    this.#evict(created);
    jolt.destroy(settings);

    // `BodyID` has no setter, so the placeholder the record was built with is
    // replaced — and has to be freed, or every spawn leaks one.
    jolt.destroy(record.joltId);
    record.joltId = new jolt.BodyID(key);
    record.joltKey = key;
  }

  /**
   * Follow the main body without creating another guest body or transform row.
   *
   * @param record Main body owning the sensor.
   */
  #syncCompanion(record: BodyRecord): void {
    if (!record.enabled || record.companion === null) return;
    const body = this.#lock.TryGetBody(record.joltId);
    this.#bodies.SetPositionAndRotation(
      record.companion.joltId,
      body.GetPosition(),
      body.GetRotation(),
      this.#jolt.EActivation_Activate,
    );
  }

  /**
   * Release the sensor together with its owning body.
   *
   * @param record Main body owning the sensor.
   */
  #destroyCompanion(record: BodyRecord): void {
    const sensor = record.companion;
    if (sensor === null) return;
    if (record.enabled) this.#bodies.RemoveBody(sensor.joltId);
    this.#bodies.DestroyBody(sensor.joltId);
    this.#unmapAfterStep.push(sensor.joltKey, record.id);
    this.#jolt.destroy(sensor.joltId);
    const index = this.#companions.indexOf(record);
    if (index >= 0) this.#companions.splice(index, 1);
    record.companion = null;
  }

  /**
   * Create the `CharacterVirtual` half of `addBody`.
   *
   * The controller is not a body, so it gets an *inner* kinematic body built
   * from the same shape. That body is what other bodies collide with, what
   * raycasts hit, and what contact events name — which is why one guest id can
   * address both halves.
   *
   * @param record Record to fill in.
   * @param args Body description.
   * @param shape Shape to use.
   * @param slot Jolt object layer.
   */
  #createCharacter(record: BodyRecord, args: BodyArgs, shape: JoltShape, slot: number): void {
    const jolt = this.#jolt;
    const settings = new jolt.CharacterVirtualSettings();
    settings.mShape = shape;
    settings.mMaxSlopeAngle = MAX_SLOPE_DEG * DEG2RAD;
    settings.mMass = args.mass > 0 ? args.mass : 70;
    settings.mMaxStrength = this.#characterStrength;
    settings.mInnerBodyShape = shape;
    settings.mInnerBodyLayer = slot;
    // Only contacts under the shape's own lower hemisphere count as ground.
    //
    // A Jolt plane is `dot(normal, x) + constant = 0` and everything *behind*
    // it may support the character, so the constant is the negated height of
    // the cut. Putting the cut at the top of the bottom sphere — the shape's
    // lowest point plus its inner radius, which is `-halfHeight` for a capsule
    // — means a wall the character brushes cannot count as floor. The old
    // `+1.05 * radius` put the cut *above* the centre, so a capsule pressed
    // against a pillar reported itself grounded in mid-air.
    const bounds = shape.GetLocalBounds();
    if (args.shape === 'capsule') {
      record.characterRadius = dim(args.dims, 0);
      record.characterHalfHeight = dim(args.dims, 1);
    } else if (args.shape === 'sphere') {
      record.characterRadius = dim(args.dims, 0);
    } else {
      record.characterRadius = Math.hypot(
        Math.max(Math.abs(bounds.mMin.GetX()), Math.abs(bounds.mMax.GetX())),
        Math.max(Math.abs(bounds.mMin.GetY()), Math.abs(bounds.mMax.GetY())),
        Math.max(Math.abs(bounds.mMin.GetZ()), Math.abs(bounds.mMax.GetZ())),
      );
    }
    const cut = bounds.mMin.GetY() + shape.GetInnerRadius();
    const up = new jolt.Vec3(0, 1, 0);
    const supporting = new jolt.Plane(up, -cut);
    settings.mSupportingVolume = supporting;
    jolt.destroy(up);

    this.#tmpRVec3.Set(args.position[0], args.position[1], args.position[2]);
    this.#tmpQuat.Set(args.rotation[0], args.rotation[1], args.rotation[2], args.rotation[3]);
    const character = new jolt.CharacterVirtual(
      settings,
      this.#tmpRVec3,
      this.#tmpQuat,
      this.#system,
    );
    jolt.destroy(supporting);
    jolt.destroy(settings);

    const innerId = character.GetInnerBodyID();
    const key = innerId.GetIndexAndSequenceNumber();
    this.#evict(innerId);
    record.character = character;
    jolt.destroy(record.joltId);
    record.joltId = new jolt.BodyID(key);
    record.joltKey = key;
    this.#bodies.SetFriction(record.joltId, args.friction);
    this.#bodies.SetRestitution(record.joltId, args.restitution);
  }

  /**
   * Integrate gravity and run one `ExtendedUpdate` for a character.
   *
   * @param record The character record.
   * @param dt Seconds.
   */
  #stepCharacter(record: BodyRecord, dt: number): void {
    const character = record.character;
    if (character === null) return;
    const grounded = character.GetGroundState() === this.#jolt.EGroundState_OnGround;
    let vy = character.GetLinearVelocity().GetY();
    if (grounded) {
      vy = record.desiredY > 0 ? record.desiredY : record.deferredJump;
    } else {
      vy += this.#gravity[1] * dt;
    }
    const vz = this.#plane ? 0 : record.desiredZ;
    if (
      this.#characterStepGuards.length !== 0 &&
      !this.#permitCharacterStep(record, character, dt, vy, vz)
    ) {
      // The next guest tick can supply walking input without a jump edge.
      if (grounded) record.deferredJump = vy;
      return;
    }
    if (grounded) {
      // A jump is an edge, not a state: consuming it here is what stops one
      // `moveCharacter([0, 5, 0])` from re-launching the character every time
      // it lands, for as long as nobody overwrites the desired velocity. A
      // step deferred above has not consumed the jump.
      record.desiredY = 0;
      record.deferredJump = 0;
    }
    this.#tmpVec3.Set(record.desiredX, vy, vz);
    character.SetLinearVelocity(this.#tmpVec3);

    const broadPhase = this.#prepareQuery(record.mask) ?? this.#broadPhaseFilter;
    character.ExtendedUpdate(
      dt,
      this.#gravityVec,
      this.#extendedUpdate,
      broadPhase,
      this.#objectLayerFilter,
      this.#bodyFilter,
      this.#shapeFilter,
      this.#tempAllocator,
    );
    if (this.#plane) {
      const position = character.GetPosition();
      this.#tmpRVec3.Set(position.GetX(), position.GetY(), record.planeZ);
      character.SetPosition(this.#tmpRVec3);
    }
  }

  /**
   * Ask host-side guards about the current shape and command before integrating.
   *
   * @param record Body shape, handle and requested horizontal motion.
   * @param character Jolt character at its current position.
   * @param dt Seconds in the upcoming step.
   * @param vy Planned vertical velocity, including gravity or a jump.
   * @param vz Planned Z velocity, zero in a planar world.
   * @returns Whether every guard permits the integration.
   */
  #permitCharacterStep(
    record: BodyRecord,
    character: JoltInstance<'CharacterVirtual'>,
    dt: number,
    vy: number,
    vz: number,
  ): boolean {
    const motion = this.#characterMotion;
    const position = character.GetPosition();
    motion.id = record.id;
    motion.x = position.GetX();
    motion.y = position.GetY();
    motion.z = position.GetZ();
    motion.vx = record.desiredX;
    motion.vz = vz;
    motion.dt = dt;
    motion.dx = motion.vx * dt;
    motion.dy = vy * dt;
    motion.dz = vz * dt;
    motion.radius = record.characterRadius;
    motion.halfHeight = record.characterHalfHeight;
    if (motion.halfHeight > 0) {
      const rotation = character.GetRotation();
      if (rotation.GetX() !== 0 || rotation.GetZ() !== 0) {
        motion.radius += motion.halfHeight;
        motion.halfHeight = 0;
      }
    }
    const guards = this.#characterStepGuards;
    for (let i = 0; i < guards.length; i += 1) {
      if (!guards[i].permit(motion)) return false;
    }
    return true;
  }

  /**
   * Core raycast, shared by `raycast` and `raycastBatch`.
   *
   * @param ox Ray origin x.
   * @param oy Ray origin y.
   * @param oz Ray origin z.
   * @param dx Direction x.
   * @param dy Direction y.
   * @param dz Direction z.
   * @param maxDistance Metres.
   * @param mask Layer bitset.
   * @param backFaces Whether triangle back faces block the ray.
   * @param filter Optional blocking-only ray policy.
   * @returns True when `this.#hit` was filled in.
   */
  #castRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDistance: number,
    mask: number,
    backFaces = false,
    filter?: ShapeQueryFilter,
  ): boolean {
    // `Math.hypot` is variadic and overflow-safe, which costs about an order of
    // magnitude over the arithmetic; a ray direction in metres cannot overflow.
    const length = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (length === 0 || maxDistance <= 0) return false;
    const scale = maxDistance / length;

    const broadPhase = this.#prepareQuery(mask);
    if (broadPhase === null) return false;
    this.#tmpRVec3.Set(ox, oy, oz);
    this.#tmpVec3.Set(dx * scale, dy * scale, dz * scale);
    this.#ray.mOrigin = this.#tmpRVec3;
    this.#ray.mDirection = this.#tmpVec3;
    this.#rayCollector.Reset();
    this.#filteredRayCollector.Reset();
    this.#castFilter = filter;
    this.#system
      .GetNarrowPhaseQuery()
      .CastRay(
        this.#ray,
        backFaces ? this.#raySettingsBack : this.#raySettings,
        filter ? this.#filteredRayCollector : this.#rayCollector,
        broadPhase,
        this.#objectLayerFilter,
        this.#queryBodyFilter,
        this.#shapeFilter,
      );
    this.#castFilter = undefined;
    let result = this.#rayCollector.HadHit() ? this.#rayCollector.mHit : null;
    if (filter) {
      const hits = this.#filteredRayCollector.mHits;
      for (let i = 0; i < hits.size(); i++) {
        const candidate = hits.at(i);
        const guestId = this.#byJolt.get(candidate.mBodyID.GetIndexAndSequenceNumber());
        if (
          guestId === undefined ||
          guestId === filter.ignoreBody ||
          filter.acceptBody?.(guestId) === false
        )
          continue;
        const candidateBody = this.#lock.TryGetBody(candidate.mBodyID);
        if (
          this.#binder.getPointer(candidateBody) === 0 ||
          (filter.ignoreSensors && candidateBody.IsSensor())
        )
          continue;
        if (
          filter.layer !== undefined &&
          ((this.#byId.get(guestId)?.mask ?? 0xffff) & filter.layer) === 0
        )
          continue;
        if (result === null || candidate.mFraction < result.mFraction) result = candidate;
      }
    }
    if (result === null) return false;
    const id = this.#byJolt.get(result.mBodyID.GetIndexAndSequenceNumber());
    if (id === undefined) return false;

    const fraction = result.mFraction;
    const point = this.#ray.GetPointOnRay(fraction);
    const px = point.GetX();
    const py = point.GetY();
    const pz = point.GetZ();
    this.#tmpRVec3b.Set(px, py, pz);
    // `TryGetBody` is allowed to fail — the id is a moment old and the body may
    // have been removed since — and it answers with a null pointer, which the
    // binder happily wraps in a JS object that traps the moment it is used.
    const body = this.#lock.TryGetBody(result.mBodyID);
    if (this.#binder.getPointer(body) === 0) return false;
    const normal = body.GetWorldSpaceSurfaceNormal(result.mSubShapeID2, this.#tmpRVec3b);

    const hit = this.#hit;
    hit.body = id;
    hit.px = px;
    hit.py = py;
    hit.pz = pz;
    hit.nx = normal.GetX();
    hit.ny = normal.GetY();
    hit.nz = normal.GetZ();
    hit.distance = fraction * maxDistance;
    hit.startPenetrating = false;
    hit.depth = 0;
    hit.impactNx = hit.nx;
    hit.impactNy = hit.ny;
    hit.impactNz = hit.nz;
    return true;
  }

  /**
   * Wire up the four `ContactListenerJS` callbacks.
   *
   * These run inside `Step()`, once per contact pair per step, so the first
   * thing each one does is ask whether anybody wants the answer. With no body
   * reporting contacts a world of resting crates never wraps a pointer, never
   * touches a map and never allocates: the whole subsystem costs one integer
   * comparison per callback.
   */
  #installContactListener(): void {
    const jolt = this.#jolt;
    const listener = this.#contactListener;

    listener.OnContactValidate = (): number => jolt.ValidateResult_AcceptAllContactsForThisBodyPair;

    listener.OnContactAdded = (body1: number, body2: number, manifold: number): void => {
      if (this.#reportingBodies === 0) return;
      this.#recordManifold(body1, body2, manifold, 'begin');
    };
    listener.OnContactPersisted = (body1: number, body2: number, manifold: number): void => {
      if (this.#stayBodies === 0) return;
      this.#recordManifold(body1, body2, manifold, 'stay');
    };
    listener.OnContactRemoved = (pairPointer: number): void => {
      if (this.#reportingBodies === 0) return;
      const pair = jolt.wrapPointer(pairPointer, jolt.SubShapeIDPair);
      const id1 = pair.GetBody1ID();
      const id2 = pair.GetBody2ID();
      const a = this.#byJolt.get(id1.GetIndexAndSequenceNumber());
      const b = this.#byJolt.get(id2.GetIndexAndSequenceNumber());
      const overlap =
        this.#companionKeys.has(id1.GetIndexAndSequenceNumber()) ||
        this.#companionKeys.has(id2.GetIndexAndSequenceNumber());
      // A `SubShapeIDPair` is a temporary: its address, and the addresses of
      // the two `BodyID`s inside it, differ from one removal to the next, so
      // every wrapper interned here would live for the rest of the session.
      this.#evict(id1);
      this.#evict(id2);
      this.#evict(pair);
      if (a === undefined || b === undefined || a === b) return;
      if (!this.#shouldReport(a, b, false)) return;
      const record = this.#nextContact();
      if (record === null) return;
      record.a = a;
      record.b = b;
      record.phase = 'end';
      record.overlap = overlap;
      record.px = 0;
      record.py = 0;
      record.pz = 0;
      record.nx = 0;
      record.ny = 0;
      record.nz = 0;
      record.impulse = 0;
    };
  }

  /**
   * Turn one Jolt manifold callback into a queued {@link ContactRecord}.
   *
   * @param body1 Pointer to the first body.
   * @param body2 Pointer to the second body.
   * @param manifold Pointer to the contact manifold.
   * @param phase Begin or stay.
   */
  #recordManifold(body1: number, body2: number, manifold: number, phase: ContactPhase): void {
    const jolt = this.#jolt;
    // `Body` wrappers are interned per body address and there is a fixed,
    // small number of those, so these two are a genuine cache hit after the
    // first step and are deliberately not evicted.
    const b1 = jolt.wrapPointer(body1, jolt.Body);
    const b2 = jolt.wrapPointer(body2, jolt.Body);
    const a = this.#byJolt.get(b1.GetID().GetIndexAndSequenceNumber());
    const b = this.#byJolt.get(b2.GetID().GetIndexAndSequenceNumber());
    if (a === undefined || b === undefined || a === b) return;
    // Before the manifold is wrapped: a pair nobody asked about costs nothing
    // beyond the two map lookups above.
    if (!this.#shouldReport(a, b, phase === 'stay')) return;
    const record = this.#nextContact();
    if (record === null) return;

    const m = jolt.wrapPointer(manifold, jolt.ContactManifold);
    const normal = m.mWorldSpaceNormal;
    const nx = normal.GetX();
    const ny = normal.GetY();
    const nz = normal.GetZ();
    // A speculative contact can carry an empty point list, and Jolt indexes
    // that list without checking.
    const hasPoint = m.mRelativeContactPointsOn1.size() > 0;
    const point = hasPoint ? m.GetWorldSpaceContactPointOn1(0) : null;
    const px = point === null ? 0 : point.GetX();
    const py = point === null ? 0 : point.GetY();
    const pz = point === null ? 0 : point.GetZ();
    this.#evict(m);

    const inv1 =
      b1.GetMotionType() === jolt.EMotionType_Dynamic
        ? b1.GetMotionProperties().GetInverseMass()
        : 0;
    const inv2 =
      b2.GetMotionType() === jolt.EMotionType_Dynamic
        ? b2.GetMotionProperties().GetInverseMass()
        : 0;
    const v1 = b1.GetLinearVelocity();
    const v2 = b2.GetLinearVelocity();
    const closing =
      (v1.GetX() - v2.GetX()) * nx + (v1.GetY() - v2.GetY()) * ny + (v1.GetZ() - v2.GetZ()) * nz;
    const invSum = inv1 + inv2;
    const impulse = invSum > 0 ? Math.abs(closing) / invSum : 0;

    record.a = a;
    record.b = b;
    record.phase = phase;
    record.overlap =
      this.#companionKeys.has(b1.GetID().GetIndexAndSequenceNumber()) ||
      this.#companionKeys.has(b2.GetID().GetIndexAndSequenceNumber());
    record.px = px;
    record.py = py;
    record.pz = pz;
    record.nx = nx;
    record.ny = ny;
    record.nz = nz;
    record.impulse = impulse;
  }

  /**
   * Whether either body asked for this phase to be reported.
   *
   * One flagged side is enough: a projectile that wants to know what it hit
   * should not need every wall in the level to agree.
   *
   * @param a First guest body id.
   * @param b Second guest body id.
   * @param stay True for the `stay` phase, which needs the stricter flag.
   * @returns True when the pair should be queued.
   */
  #shouldReport(a: number, b: number, stay: boolean): boolean {
    const ra = this.#byId.get(a);
    const rb = this.#byId.get(b);
    if (stay) return (ra?.reportStay ?? false) || (rb?.reportStay ?? false);
    return (ra?.reportContacts ?? false) || (rb?.reportContacts ?? false);
  }

  /**
   * Take the next record off the contact pool.
   *
   * The pool is a fixed `maxContactsPerStep` allocated in the constructor,
   * because this runs inside `Step()` and growing an array there is exactly the
   * per-frame allocation the engine forbids. A step that overflows it drops the
   * surplus and says so once.
   *
   * @returns A record to overwrite, or null when this step is full.
   */
  #nextContact(): ContactRecord | null {
    if (this.#contactCount === this.#contactPool.length) {
      if (!this.#warnedOverflow) {
        this.#warnedOverflow = true;
        console.warn(
          `[physics] more than ${String(this.#contactPool.length)} reportable contacts in one ` +
            `step; the rest are dropped. Raise maxContactsPerStep, or give reportContacts to ` +
            `fewer bodies.`,
        );
      }
      return null;
    }
    const record = this.#contactPool[this.#contactCount];
    this.#contactCount += 1;
    return record;
  }

  /**
   * Drop one interned wrapper, so the binder's cache cannot grow without bound.
   *
   * Safe only for a wrapper nothing retains past the call that made it; see
   * {@link BinderApi}.
   *
   * @param wrapper A wrapper from `wrapPointer`.
   */
  #evict(wrapper: object): void {
    const binder = this.#binder;
    // `Reflect.deleteProperty` rather than `delete`, because the key is a
    // pointer: it has to leave the object, not merely become undefined, or the
    // cache still grows one key per contact.
    Reflect.deleteProperty(binder.getCache(binder.getClass(wrapper)), binder.getPointer(wrapper));
  }

  /**
   * Point the shared query filters at a mask, and pick the narrowest
   * broad-phase filter that can still answer.
   *
   * Jolt's JS bindings expose no scriptable broad-phase filter, only the
   * accept-everything one and `SpecifiedBroadPhaseLayerFilter`, which visits a
   * single tree. That is enough: the static and moving trees hold disjoint
   * slot ranges, so a mask that matches no static body's layer bits can skip
   * the static tree outright — which is what a hitscan against
   * `staticGeometry` and a camera probe both want.
   *
   * @param mask Bitset of body `layer`s the query may hit.
   * @returns The broad-phase filter to pass, or null when nothing can match.
   */
  #prepareQuery(mask: number): JoltInstance<'BroadPhaseLayerFilter'> | null {
    const bits = mask >>> 0;
    const layers = this.#layers;
    // The accept table only has to be rebuilt when the question changes: the
    // mask, or the set of slots that exist.
    if (this.#acceptMask !== bits || this.#acceptRevision !== layers.revision) {
      layers.fillAccept(bits, this.#acceptSlots);
      this.#acceptMask = bits;
      this.#acceptRevision = layers.revision;
    }
    const wantsStatic = (layers.staticLayerBits & bits) !== 0;
    const wantsMoving = (layers.movingLayerBits & bits) !== 0;
    if (wantsStatic && wantsMoving) return this.#broadPhaseFilter;
    if (wantsStatic) return this.#broadPhaseStatic;
    if (wantsMoving) return this.#broadPhaseMoving;
    return null;
  }
}

/**
 * Read a shape dimension, defaulting missing entries to a sane positive value.
 *
 * @param dims The `dims` array.
 * @param index Which entry.
 * @returns The dimension in metres.
 */
function dim(dims: readonly number[], index: number): number {
  const value = dims.length > index ? dims[index] : undefined;
  return value === undefined || !Number.isFinite(value) ? 0.5 : value;
}

/**
 * Insert into a sorted ascending array of unique numbers.
 *
 * @param array Sorted array, mutated in place.
 * @param value Value to insert.
 */
function insertSorted(array: number[], value: number): void {
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (array[mid] < value) low = mid + 1;
    else high = mid;
  }
  array.splice(low, 0, value);
}

/**
 * Remove from a sorted ascending array of unique numbers.
 *
 * @param array Sorted array, mutated in place.
 * @param value Value to remove.
 */
function removeSorted(array: number[], value: number): void {
  let low = 0;
  let high = array.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (array[mid] < value) low = mid + 1;
    else high = mid;
  }
  if (low < array.length && array[low] === value) array.splice(low, 1);
}

/**
 * A capacity of at least `n`: the next power of two, never below 16.
 *
 * Not `nextPowerOfTwo`, which it never was — `nextPowerOfTwo(4)` is 16 here,
 * and the floor is the point.
 *
 * @param n Wanted capacity.
 * @returns The capacity to allocate.
 */
function atLeast(n: number): number {
  let size = 16;
  while (size < n) size *= 2;
  return size;
}
