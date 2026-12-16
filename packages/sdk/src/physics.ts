/**
 * Physics: synchronous queries and deferred body commands.
 *
 * Queries (`raycast`, batches, shape casts, overlaps and joint readback) are
 * synchronous host calls. Keep them rare: each crosses the canonical ABI.
 * Commands are pooled and applied after the guest returns.
 */
import { vehicle } from './vehicle';
import { characterSpeedModifiers } from './physicsModifiers';
import { RigidBody } from './ecs';
import { requireRuntime } from './state';
import type {
  CollisionLayers,
  OverlapHit,
  QueryFilter,
  RayHit,
  Vec3,
  Quat,
  QueryShape,
  AddJointCmd,
  JointId,
  JointKind,
  JointAxis,
  JointSpring,
  MotorMode,
} from './types';

/** Every layer, the default filter for a query with no mask. */
const ALL_LAYERS: CollisionLayers = Object.freeze({
  defaultLayer: true,
  staticGeometry: true,
  player: true,
  enemy: true,
  projectile: true,
  pickup: true,
  trigger: true,
  character: true,
  debris: true,
  water: true,
  user0: true,
  user1: true,
  user2: true,
  user3: true,
  user4: true,
  user5: true,
});

/** Reused filter, so a query per frame does not allocate one. */
const filterScratch: QueryFilter = {
  layers: ALL_LAYERS,
  excludeBody: undefined,
  excludeEntity: undefined,
  solidOnly: true,
};

/**
 * Prepare the shared filter.
 *
 * @param mask Layers to consider, or `undefined` for all of them.
 * @param excludeEntity Entity to ignore, usually the caster.
 * @returns The reused filter object.
 */
function filter(mask: CollisionLayers | undefined, excludeEntity: number | undefined): QueryFilter {
  filterScratch.layers = mask ?? ALL_LAYERS;
  filterScratch.excludeEntity = excludeEntity === 0 ? undefined : excludeEntity;
  filterScratch.excludeBody = undefined;
  filterScratch.solidOnly = true;
  return filterScratch;
}

const DEG = Math.PI / 180;
const ZERO: Vec3 = { x: 0, y: 0, z: 0 };
const UP: Vec3 = { x: 0, y: 1, z: 0 };
const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const NO_AXES: readonly JointAxis[] = [];
const jointAxesScratch: JointAxis[] = Array.from({ length: 6 }, () => ({
  mode: 'free',
  min: 0,
  max: 0,
}));
/** Joint creation options; angular limits are degrees. */
interface JointOptions {
  anchor?: Vec3;
  anchorB?: Vec3;
  axis?: Vec3;
  min?: number;
  max?: number;
  minDeg?: number;
  maxDeg?: number;
  spring?: JointSpring;
  friction?: number;
  axes?: readonly JointAxis[];
}
const EMPTY_JOINT_OPTIONS: JointOptions = {};
const jointScratch: AddJointCmd = {
  joint: 0,
  kind: 'fixed',
  bodyA: 0,
  bodyB: undefined,
  anchor: ZERO,
  axis: UP,
  limitMin: 1,
  limitMax: 0,
  maxFriction: 0,
  axes: NO_AXES,
};
const shapeScratch: QueryShape = { kind: 'sphere', halfExtents: { x: 0, y: 0, z: 0 } };
/**
 * Resolve entity bodies, mint a joint handle and queue its creation.
 *
 * @param kind Joint or primitive family.
 * @param a First entity, with a physics body.
 * @param b Second entity, or 0 to join to the world.
 * @param options Joint or motor settings.
 * @returns The joint id, or 0 for an entity without a body.
 */
function joint(kind: JointKind, a: number, b: number, options: JointOptions): JointId {
  const rt = requireRuntime();
  const bodyA = RigidBody.handle[a] ?? 0;
  const bodyB = b === 0 ? 0 : (RigidBody.handle[b] ?? 0);
  if (bodyA === 0 || (b !== 0 && bodyB === 0)) return 0;
  const id = rt.nextJoint++;
  rt.jointKinds.set(id, kind);
  const c = jointScratch;
  c.joint = id;
  c.kind = kind;
  c.bodyA = bodyA;
  c.bodyB = bodyB === 0 ? undefined : bodyB;
  c.anchor = options.anchor ?? ZERO;
  c.anchorB = options.anchorB;
  c.axis = options.axis ?? UP;
  const scale = kind === 'hinge' ? DEG : 1;
  c.limitMin = ((kind === 'hinge' ? options.minDeg : options.min) ?? 1) * scale;
  c.limitMax = ((kind === 'hinge' ? options.maxDeg : options.max) ?? 0) * scale;
  c.spring = options.spring;
  c.maxFriction = options.friction ?? 0;
  c.axes = NO_AXES;
  if (options.axes !== undefined) {
    for (let i = 0; i < 6; i += 1) {
      const source = options.axes[i];
      const target = jointAxesScratch[i];
      const scale = i >= 3 ? DEG : 1;
      target.mode = source.mode;
      target.min = source.min * scale;
      target.max = source.max * scale;
    }
    c.axes = jointAxesScratch;
  }
  rt.commands.addJoint(c);
  return id;
}
/**
 * Whether a joint coordinate is rotational.
 *
 * @param id Guest-minted joint handle.
 * @param axis Joint axis: 0 for one-axis joints, 0 through 5 for six-dof.
 * @returns Whether to convert degrees and radians.
 */
function angular(id: JointId, axis: number): boolean {
  const kind = requireRuntime().jointKinds.get(id);
  return kind === 'hinge' || (kind === 'six-dof' && axis >= 3);
}
/**
 * Prepare the shared query shape without allocating.
 *
 * @param kind Joint or primitive family.
 * @param x First dimension in metres.
 * @param y Second dimension in metres.
 * @param z Third dimension in metres.
 * @returns The shared shape record.
 */
function primitive(kind: QueryShape['kind'], x: number, y: number, z: number): QueryShape {
  shapeScratch.kind = kind;
  shapeScratch.halfExtents.x = x;
  shapeScratch.halfExtents.y = y;
  shapeScratch.halfExtents.z = z;
  return shapeScratch;
}

/**
 * Physics queries and body commands.
 *
 * @example
 * ```ts
 * import { physics, Transform } from 'gameable';
 *
 * const hit = physics.raycast(eye, forward, 100);
 * if (hit) console.log('hit entity', hit.entity, 'at', hit.distance);
 * ```
 */
export const physics = {
  /** Host arcade handling on guest body handles. */
  vehicle,
  /**
   * Create a hinge joint. Bodyless entities return 0; b=0 anchors to the world.
   *
   * Values and targets measure how far entity a has moved relative to entity b (or the world).
   * Slider positive is along +axis; hinge positive follows the right-hand rule about +axis.
   * Rotation values and rotational position targets are degrees; angular velocity targets are degrees per second.
   *
   * @param a First entity, with a physics body.
   * @param b Second entity, or 0 to join to the world.
   * @param options Joint or motor settings.
   * @param options.anchor World-space anchor at creation.
   * @param options.axis World-space axis; positive motion follows +axis.
   * @param options.minDeg Lower angular limit in degrees.
   * @param options.maxDeg Upper angular limit in degrees.
   * @param options.spring Limit frequency in Hz and damping ratio.
   * @param options.friction Maximum friction torque in N·m.
   * @returns The joint id, or 0 when either entity has no body (b = 0 means the world).
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Door = prefab({ body: { shape: 'box', dims: [0.5, 1, 0.05], kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const door = ctx.spawn(Door, { x: 0.5, y: 1, z: 0 });
   *     physics.hinge(door, 0, {
   *       anchor: { x: 0, y: 1, z: 0 },
   *       axis: { x: 0, y: 1, z: 0 },
   *       minDeg: -90,
   *       maxDeg: 90,
   *     });
   *   },
   * });
   * ```
   */
  hinge(
    a: number,
    b: number,
    options: {
      anchor: Vec3;
      axis: Vec3;
      minDeg?: number;
      maxDeg?: number;
      spring?: JointSpring;
      friction?: number;
    },
  ): JointId {
    return joint('hinge', a, b, options);
  },
  /**
   * Create a slider joint. Bodyless entities return 0; b=0 anchors to the world.
   *
   * Values and targets measure how far entity a has moved relative to entity b (or the world).
   * Slider positive is along +axis; hinge positive follows the right-hand rule about +axis.
   * Rotation values and rotational position targets are degrees; angular velocity targets are degrees per second.
   *
   * @param a First entity, with a physics body.
   * @param b Second entity, or 0 to join to the world.
   * @param options Joint or motor settings.
   * @param options.anchor World-space anchor at creation.
   * @param options.axis World-space axis; positive motion follows +axis.
   * @param options.min Lower linear limit in metres.
   * @param options.max Upper linear limit in metres.
   * @param options.spring Limit frequency in Hz and damping ratio.
   * @param options.friction Maximum friction force in N.
   * @returns The joint id, or 0 when either entity has no body (b = 0 means the world).
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Drawer = prefab({ body: { shape: 'box', kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const drawer = ctx.spawn(Drawer, { x: 0, y: 1, z: 0 });
   *     physics.slider(drawer, 0, {
   *       anchor: { x: 0, y: 1, z: 0 },
   *       axis: { x: 0, y: 0, z: 1 },
   *       min: 0,
   *       max: 0.6,
   *     });
   *   },
   * });
   * ```
   */
  slider(
    a: number,
    b: number,
    options: {
      anchor: Vec3;
      axis: Vec3;
      min?: number;
      max?: number;
      spring?: JointSpring;
      friction?: number;
    },
  ): JointId {
    return joint('slider', a, b, options);
  },
  /**
   * Create a point joint. Bodyless entities return 0; b=0 anchors to the world.
   *
   * @param a First entity, with a physics body.
   * @param b Second entity, or 0 to join to the world.
   * @param options Joint or motor settings.
   * @param options.anchor World-space anchor at creation.
   * @returns The joint id, or 0 when either entity has no body (b = 0 means the world).
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Lamp = prefab({ body: { shape: 'sphere', kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const lamp = ctx.spawn(Lamp, { x: 0, y: 3, z: 0 });
   *     physics.point(lamp, 0, { anchor: { x: 0, y: 4, z: 0 } });
   *   },
   * });
   * ```
   */
  point(a: number, b: number, options: { anchor: Vec3 }): JointId {
    return joint('point', a, b, options);
  },
  /**
   * Create a fixed joint. Bodyless entities return 0; b=0 anchors to the world.
   *
   * @param a First entity, with a physics body.
   * @param b Second entity, or 0 to join to the world.
   * @param options Joint or motor settings.
   * @param options.anchor World-space anchor at creation.
   * @returns The joint id, or 0 when either entity has no body (b = 0 means the world).
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Crate = prefab({ body: { shape: 'box', kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const crateA = ctx.spawn(Crate, { x: 0, y: 1, z: 0 });
   *     const crateB = ctx.spawn(Crate, { x: 1.1, y: 1, z: 0 });
   *     physics.fixed(crateA, crateB); // Weld the two crates together.
   *   },
   * });
   * ```
   */
  fixed(a: number, b: number, options: { anchor?: Vec3 } = EMPTY_JOINT_OPTIONS): JointId {
    return joint('fixed', a, b, options);
  },
  /**
   * Create a distance joint. Bodyless entities return 0; b=0 anchors to the world.
   * With no limits, this is a rigid rod that keeps its initial length.
   * Set min/max in metres to constrain a rope or rod length.
   *
   * @param a First entity, with a physics body.
   * @param b Second entity, or 0 to join to the world.
   * @param options Joint or motor settings.
   * @param options.anchor World-space anchor at creation.
   * @param options.anchorB World-space second distance-joint end.
   * @param options.min Lower linear limit in metres.
   * @param options.max Upper linear limit in metres.
   * @param options.spring Limit frequency in Hz and damping ratio.
   * @returns The joint id, or 0 when either entity has no body (b = 0 means the world).
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Weight = prefab({ body: { shape: 'sphere', kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const weight = ctx.spawn(Weight, { x: 0, y: 1, z: 0 });
   *     // No limits: a rigid rod that keeps its initial 3 metre length.
   *     physics.distance(weight, 0, {
   *       anchor: { x: 0, y: 1, z: 0 },
   *       anchorB: { x: 0, y: 4, z: 0 },
   *     });
   *   },
   * });
   * ```
   */
  distance(
    a: number,
    b: number,
    options: { anchor: Vec3; anchorB?: Vec3; min?: number; max?: number; spring?: JointSpring },
  ): JointId {
    return joint('distance', a, b, options);
  },
  /**
   * Create a sixDof joint. Bodyless entities return 0; b=0 anchors to the world.
   *
   * @param a First entity, with a physics body.
   * @param b Second entity, or 0 to join to the world.
   * @param options Joint or motor settings.
   * @param options.anchor World-space anchor at creation.
   * @param options.axes Six axis settings: tx, ty, tz, rx, ry, rz; rotational limits in degrees.
   * @returns The joint id, or 0 when either entity has no body (b = 0 means the world).
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Hook = prefab({ body: { shape: 'box', kind: 'dynamic' } });
   * const locked = { mode: 'locked', min: 0, max: 0 } as const;
   * const free = { mode: 'free', min: 0, max: 0 } as const;
   * export default defineGame({
   *   init(ctx) {
   *     const hook = ctx.spawn(Hook, { x: 0, y: 3, z: 0 });
   *     physics.sixDof(hook, 0, {
   *       anchor: { x: 0, y: 3, z: 0 },
   *       axes: [locked, locked, locked, free, free, free],
   *     });
   *   },
   * });
   * ```
   */
  sixDof(
    a: number,
    b: number,
    options: {
      anchor: Vec3;
      axes: readonly [JointAxis, JointAxis, JointAxis, JointAxis, JointAxis, JointAxis];
    },
  ): JointId {
    return joint('six-dof', a, b, options);
  },
  /**
   * Set a motor; rotational targets use degrees or degrees per second.
   *
   * Values and targets measure how far entity a has moved relative to entity b (or the world).
   * Slider positive is along +axis; hinge positive follows the right-hand rule about +axis.
   * Rotation values and rotational position targets are degrees; angular velocity targets are degrees per second.
   *
   * @param id Guest-minted joint handle.
   * @param options Joint or motor settings.
   *
   * @param options.mode Off, velocity, or position control.
   * @param options.target Metres or degrees; per second for velocity mode.
   * @param options.maxForce Force limit in N or torque limit in N·m; omitted or 0 means 100, too weak to lift anything heavy (a 20 kg lift needs over 196 N).
   * @param options.axis Motor axis index: 0 for hinge/slider, 0..5 for six-dof.
   * @returns Nothing.
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Body = prefab({ body: { shape: 'box', kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const door = ctx.spawn(Body, { x: 0.5, y: 1, z: 0 });
   *     const doorJoint = physics.hinge(door, 0, {
   *       anchor: { x: 0, y: 1, z: 0 },
   *       axis: { x: 0, y: 1, z: 0 },
   *       minDeg: -90,
   *       maxDeg: 90,
   *     });
   *     physics.setMotor(doorJoint, { mode: 'position', target: 90 });
   *     const lift = ctx.spawn(Body, { x: 3, y: 1, z: 0 });
   *     const liftJoint = physics.slider(lift, 0, {
   *       anchor: { x: 3, y: 1, z: 0 },
   *       axis: { x: 0, y: 1, z: 0 },
   *       min: 0,
   *       max: 5,
   *     });
   *     physics.setMotor(liftJoint, { mode: 'velocity', target: 1 }); // 1 m/s upward.
   *   },
   * });
   * ```
   */
  setMotor(
    id: JointId,
    options: { mode: MotorMode; target: number; maxForce?: number; axis?: number },
  ): void {
    if (id === 0) return;
    const axis = options.axis ?? 0;
    requireRuntime().commands.setJointMotor(
      id,
      axis,
      options.mode,
      options.target * (angular(id, axis) ? DEG : 1),
      options.maxForce ?? 0,
    );
  },
  /**
   * Remove a joint.
   *
   * @param id Guest-minted joint handle.
   *
   * @returns Nothing.
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Crate = prefab({ body: { shape: 'box', kind: 'dynamic' } });
   * export default defineGame({
   *   init(ctx) {
   *     const crate = ctx.spawn(Crate, { x: 0, y: 1, z: 0 });
   *     const weld = physics.fixed(crate, 0);
   *     physics.removeJoint(weld);
   *   },
   * });
   * ```
   */
  removeJoint(id: JointId): void {
    if (id === 0) return;
    const rt = requireRuntime();
    rt.commands.removeJoint(id);
    rt.jointKinds.delete(id);
  },
  /**
   * Read a joint coordinate, degrees for rotation, metres for translation or distance length.
   * Distance returns the current unsigned length; unavailable coordinates return null.
   *
   * Values and targets measure how far entity a has moved relative to entity b (or the world).
   * Slider positive is along +axis; hinge positive follows the right-hand rule about +axis.
   * Rotation values and rotational position targets are degrees; angular velocity targets are degrees per second.
   *
   * @param id Guest-minted joint handle.
   * @param axis Joint axis: 0 for one-axis joints, 0 through 5 for six-dof.
   * @returns The coordinate in degrees for rotation or metres for translation/length, or null when unavailable.
   *
   * @example
   * ```ts
   * import { defineGame, physics, prefab } from 'gameable';
   *
   * const Lever = prefab({ body: { shape: 'box', kind: 'dynamic' } });
   * let leverJoint = 0;
   * export default defineGame({
   *   init(ctx) {
   *     const lever = ctx.spawn(Lever, { x: 0, y: 1, z: 0 });
   *     leverJoint = physics.hinge(lever, 0, {
   *       anchor: { x: 0, y: 1, z: 0 },
   *       axis: { x: 1, y: 0, z: 0 },
   *       minDeg: -90,
   *       maxDeg: 90,
   *     });
   *   },
   *   systems: [
   *     () => {
   *       const angle = physics.jointValue(leverJoint);
   *       const isLeverDown = angle !== null && angle < -80;
   *       if (isLeverDown) console.log('lever down');
   *     },
   *   ],
   * });
   * ```
   */
  jointValue(id: JointId, axis = 0): number | null {
    if (id === 0) return null;
    const value = requireRuntime().host.jointValue(id, axis);
    return value == null ? null : value / (angular(id, axis) ? DEG : 1);
  },
  /**
   * Cast a primitive shape along a direction.
   *
   * @param shape Primitive shape and its dimensions in metres.
   * @param position World-space query centre.
   * @param rotation Unit quaternion orientation.
   * @param direction Sweep direction; need not be normalised.
   * @param maxDistance Maximum travel in metres.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns The closest hit, or null on a miss; hit.distance is the shape travel in metres.
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const rotation = { x: 0, y: 0, z: 0, w: 1 };
   *     const forward = { x: 0, y: 0, z: 1 };
   *     const shape = { kind: 'cylinder', halfExtents: { x: 0.4, y: 0.5, z: 0 } } as const;
   *     const hit = physics.shapeCast(shape, position, rotation, forward, 2);
   *     console.log('travel before contact', hit?.distance);
   *   },
   * });
   * ```
   */
  shapeCast(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): RayHit | null {
    return (
      requireRuntime().host.shapeCast(
        shape,
        position,
        rotation,
        direction,
        maxDistance,
        filter(mask, ignoreEntity),
      ) ?? null
    );
  },
  /**
   * Cast a sphere.
   *
   * @param position World-space query centre.
   * @param radius Radius in metres.
   * @param direction Sweep direction; need not be normalised.
   * @param maxDistance Maximum travel in metres.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns The closest hit, or null on a miss; hit.distance is the shape travel in metres.
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const forward = { x: 0, y: 0, z: 1 };
   *     const hit = physics.sphereCast(position, 0.5, forward, 2);
   *     console.log('will the ball fit through this passage?', hit === null);
   *   },
   * });
   * ```
   */
  sphereCast(
    position: Vec3,
    radius: number,
    direction: Vec3,
    maxDistance: number,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): RayHit | null {
    return physics.shapeCast(
      primitive('sphere', radius, radius, radius),
      position,
      IDENTITY,
      direction,
      maxDistance,
      mask,
      ignoreEntity,
    );
  },
  /**
   * Cast a box with a quaternion orientation.
   *
   * @param position World-space query centre.
   * @param halfExtents Box half-size in metres.
   * @param rotation Unit quaternion orientation.
   * @param direction Sweep direction; need not be normalised.
   * @param maxDistance Maximum travel in metres.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns The closest hit, or null on a miss; hit.distance is the shape travel in metres.
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const rotation = { x: 0, y: 0, z: 0, w: 1 };
   *     const forward = { x: 0, y: 0, z: 1 };
   *     const halfExtents = { x: 0.5, y: 0.5, z: 0.5 };
   *     const hit = physics.boxCast(position, halfExtents, rotation, forward, 1);
   *     console.log('can the crate be pushed forward one metre?', hit === null);
   *   },
   * });
   * ```
   */
  boxCast(
    position: Vec3,
    halfExtents: Vec3,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): RayHit | null {
    return physics.shapeCast(
      primitive('box', halfExtents.x, halfExtents.y, halfExtents.z),
      position,
      rotation,
      direction,
      maxDistance,
      mask,
      ignoreEntity,
    );
  },
  /**
   * Cast a capsule; halfHeight is half its straight segment.
   *
   * @param position World-space query centre.
   * @param radius Radius in metres.
   * @param halfHeight Half the straight capsule segment in metres.
   * @param rotation Unit quaternion orientation.
   * @param direction Sweep direction; need not be normalised.
   * @param maxDistance Maximum travel in metres.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns The closest hit, or null on a miss; hit.distance is the shape travel in metres.
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const rotation = { x: 0, y: 0, z: 0, w: 1 };
   *     const forward = { x: 0, y: 0, z: 1 };
   *     const hit = physics.capsuleCast(position, 0.3, 0.6, rotation, forward, 0.4);
   *     console.log('can the character step here?', hit === null);
   *   },
   * });
   * ```
   */
  capsuleCast(
    position: Vec3,
    radius: number,
    halfHeight: number,
    rotation: Quat,
    direction: Vec3,
    maxDistance: number,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): RayHit | null {
    return physics.shapeCast(
      primitive('capsule', radius, halfHeight, radius),
      position,
      rotation,
      direction,
      maxDistance,
      mask,
      ignoreEntity,
    );
  },
  /**
   * Overlap a primitive shape.
   *
   * @param shape Primitive shape and its dimensions in metres.
   * @param position World-space query centre.
   * @param rotation Unit quaternion orientation.
   * @param maxResults Maximum number of hits.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns Hits nearest first, with the deepest contact point on each other body and real
   * penetration depth (bounds centre and zero depth if no contact is available).
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const rotation = { x: 0, y: 0, z: 0, w: 1 };
   *     const shape = { kind: 'cylinder', halfExtents: { x: 2, y: 1, z: 0 } } as const;
   *     const hits = physics.overlapShape(shape, position, rotation);
   *     console.log(
   *       'bodies in this area',
   *       hits.map((hit) => hit.entity),
   *     );
   *   },
   * });
   * ```
   */
  overlapShape(
    shape: QueryShape,
    position: Vec3,
    rotation: Quat,
    maxResults = 16,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): readonly OverlapHit[] {
    return requireRuntime().host.overlapShape(
      shape,
      position,
      rotation,
      filter(mask, ignoreEntity),
      maxResults,
    );
  },
  /**
   * Overlap a box.
   *
   * @param position World-space query centre.
   * @param halfExtents Box half-size in metres.
   * @param rotation Unit quaternion orientation.
   * @param maxResults Maximum number of hits.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns The overlapping hits, nearest first; an empty list when nothing overlaps.
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const rotation = { x: 0, y: 0, z: 0, w: 1 };
   *     const halfExtents = { x: 2, y: 1, z: 2 };
   *     const hits = physics.overlapBox(position, halfExtents, rotation);
   *     console.log(
   *       'bodies in this area',
   *       hits.map((hit) => hit.entity),
   *     );
   *   },
   * });
   * ```
   */
  overlapBox(
    position: Vec3,
    halfExtents: Vec3,
    rotation: Quat,
    maxResults = 16,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): readonly OverlapHit[] {
    return physics.overlapShape(
      primitive('box', halfExtents.x, halfExtents.y, halfExtents.z),
      position,
      rotation,
      maxResults,
      mask,
      ignoreEntity,
    );
  },
  /**
   * Overlap a capsule.
   *
   * @param position World-space query centre.
   * @param radius Radius in metres.
   * @param halfHeight Half the straight capsule segment in metres.
   * @param rotation Unit quaternion orientation.
   * @param maxResults Maximum number of hits.
   * @param mask Layers to consider, or every layer when omitted.
   * @param ignoreEntity Entity to skip.
   * @returns The overlapping hits, nearest first; an empty list when nothing overlaps.
   *
   * @example
   * ```ts
   * import { defineGame, physics } from 'gameable';
   *
   * export default defineGame({
   *   init() {
   *     const position = { x: 0, y: 1, z: 0 };
   *     const rotation = { x: 0, y: 0, z: 0, w: 1 };
   *     const hits = physics.overlapCapsule(position, 2, 1, rotation);
   *     console.log(
   *       'bodies in this area',
   *       hits.map((hit) => hit.entity),
   *     );
   *   },
   * });
   * ```
   */
  overlapCapsule(
    position: Vec3,
    radius: number,
    halfHeight: number,
    rotation: Quat,
    maxResults = 16,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): readonly OverlapHit[] {
    return physics.overlapShape(
      primitive('capsule', radius, halfHeight, radius),
      position,
      rotation,
      maxResults,
      mask,
      ignoreEntity,
    );
  },

  /**
   * Actual walkable ground contact from the last host physics step. No host call.
   * Unknown, steep and unsupported contacts return false, even at a jump apex.
   *
   * @param entity Character entity.
   * @returns Whether the character is supported by walkable ground.
   */
  isGrounded(entity: number): boolean {
    return (RigidBody.handle[entity] ?? 0) !== 0 && RigidBody.groundState[entity] === 1;
  },
  /**
   * Closest hit along a ray.
   *
   * @param origin World-space ray origin.
   * @param direction Ray direction; need not be normalised.
   * @param maxDistance Maximum distance in metres.
   * @param mask Layers to consider; defaults to every layer.
   * @param ignoreEntity Entity to skip, usually the caster.
   * @param ignoreBody Additional body to skip, such as a projectile while ignoring its owner entity.
   * @returns The hit, or `null` on a miss. The hit object comes from the host
   *   and is freshly allocated: this call is not allocation-free.
   */
  raycast(
    origin: Vec3,
    direction: Vec3,
    maxDistance: number,
    mask?: CollisionLayers,
    ignoreEntity?: number,
    ignoreBody?: number,
  ): RayHit | null {
    const rt = requireRuntime();
    const query = filter(mask, ignoreEntity);
    query.excludeBody = ignoreBody;
    const hit = rt.host.raycast(origin, direction, maxDistance, query);
    return hit ?? null;
  },

  /**
   * Many rays in one round trip. Result index `i` matches `rays[i]`.
   *
   * @param rays The rays. Build them once and mutate them in place.
   * @returns One result per ray; `undefined` or `null` entries are misses.
   */
  raycastBatch(
    rays: readonly { origin: Vec3; direction: Vec3; maxDistance: number; filter: QueryFilter }[],
  ): readonly (RayHit | undefined | null)[] {
    return requireRuntime().host.raycastBatch(rays);
  },

  /**
   * Bodies overlapping a sphere, nearest first.
   *
   * @param center Sphere centre.
   * @param radius Sphere radius in metres.
   * @param maxResults Cap on returned hits.
   * @param mask Layers to consider; defaults to every layer.
   * @param ignoreEntity Entity to skip.
   * @returns The overlapping bodies.
   */
  overlapSphere(
    center: Vec3,
    radius: number,
    maxResults = 16,
    mask?: CollisionLayers,
    ignoreEntity?: number,
  ): readonly OverlapHit[] {
    const rt = requireRuntime();
    return rt.host.overlapSphere(center, radius, filter(mask, ignoreEntity), maxResults);
  },

  /**
   * Drive a character body for this step.
   *
   * @param entity Entity whose body was created with `kind: 'character'`.
   * @param vx Desired world-space velocity x, metres per second.
   * @param vy Desired world-space velocity y.
   * @param vz Desired world-space velocity z.
   * @param jump Request a jump this step.
   * @param crouch Request a crouch this step.
   * @param maxSlopeDeg Maximum walkable slope.
   * @returns Nothing.
   */
  moveCharacter(
    entity: number,
    vx: number,
    vy: number,
    vz: number,
    jump = false,
    crouch = false,
    maxSlopeDeg = 45,
  ): void {
    const rt = requireRuntime();
    const body = RigidBody.handle[entity] ?? 0;
    if (body === 0) return;
    let speed = 1;
    for (let i = 0; i < characterSpeedModifiers.length; i++)
      speed *= characterSpeedModifiers[i](entity);
    rt.commands.moveCharacter(body, vx * speed, vy, vz * speed, jump, crouch, maxSlopeDeg);
  },

  /**
   * Apply a one-shot impulse.
   *
   * With no application point the impulse acts at the centre of mass. Give one
   * — all three coordinates — to apply it off-centre and impart spin.
   *
   * @param entity Entity with a body.
   * @param x Impulse x, newton-seconds.
   * @param y Impulse y.
   * @param z Impulse z.
   * @param atX World-space application point x, or omit for the centre of mass.
   * @param atY Application point y.
   * @param atZ Application point z.
   * @returns Nothing.
   */
  applyImpulse(
    entity: number,
    x: number,
    y: number,
    z: number,
    atX?: number,
    atY?: number,
    atZ?: number,
  ): void {
    const rt = requireRuntime();
    const body = RigidBody.handle[entity] ?? 0;
    if (body === 0) return;
    rt.commands.applyImpulse(body, x, y, z, atX, atY, atZ);
  },

  /**
   * Overwrite a body's velocity.
   *
   * Angular velocity is left alone unless all three angular components are
   * given.
   *
   * @param entity Entity with a body.
   * @param x Linear velocity x.
   * @param y Linear velocity y.
   * @param z Linear velocity z.
   * @param ax Angular velocity x, radians per second.
   * @param ay Angular velocity y.
   * @param az Angular velocity z.
   * @returns Nothing.
   */
  setVelocity(
    entity: number,
    x: number,
    y: number,
    z: number,
    ax?: number,
    ay?: number,
    az?: number,
  ): void {
    const rt = requireRuntime();
    const body = RigidBody.handle[entity] ?? 0;
    if (body === 0) return;
    rt.commands.setBodyVelocity(body, x, y, z, ax, ay, az);
  },

  /**
   * Teleport a body, clearing its velocities.
   *
   * @param entity Entity with a body.
   * @param x Position x.
   * @param y Position y.
   * @param z Position z.
   * @param rotation Optional facing; defaults to identity for existing callers.
   * @returns Nothing.
   */
  teleport(entity: number, x: number, y: number, z: number, rotation?: Quat): void {
    const rt = requireRuntime();
    const body = RigidBody.handle[entity] ?? 0;
    if (body === 0) return;
    rt.commands.setBodyTransform(
      body,
      x,
      y,
      z,
      rotation?.x ?? 0,
      rotation?.y ?? 0,
      rotation?.z ?? 0,
      rotation?.w ?? 1,
      true,
    );
  },

  /**
   * Enable or disable a body in the broad phase.
   *
   * @param entity Entity with a body.
   * @param enabled Whether the body participates.
   * @returns Nothing.
   */
  setEnabled(entity: number, enabled: boolean): void {
    const rt = requireRuntime();
    const body = RigidBody.handle[entity] ?? 0;
    if (body === 0) return;
    rt.commands.setBodyEnabled(body, enabled);
  },

  /** Every collision layer, for queries that should hit anything. */
  ALL_LAYERS,
};
