import { invalidateActorEntity } from './actors/state';
import { reserveSpawn, bindSpawn, cancelSpawn, releaseSpawn } from './spawnBudget';
/**
 * Prefabs: a declarative description of "what an entity is", and the one
 * function that turns it into an entity plus the commands the host needs.
 *
 * `prefab()` is pure and safe at module scope — it resolves nothing, so the
 * Wizer snapshot captures no host state. Everything is resolved on the first
 * `spawn()`, inside `init` or a system.
 */
import { forgetVehicle } from './vehicle';
import { lowerCollision } from './collision/lower';
import type { CollisionSetup } from './collision/channels';
import type { ProfileName } from './collision/profiles';
import { entityRemoving } from './gameplay/hooks';
import { assetId } from './assets';
import { allocateBody, releaseBody } from './bodyIds';
import {
  addComponent,
  Character,
  Health,
  RigidBody,
  Renderable,
  Transform,
  Velocity,
  addEntity,
  getMaxEntities,
  hasComponent,
  removeEntity,
  BODY_KINDS,
  SHAPE_KINDS,
} from './ecs';
import { TRANSFORM_ALL, TRANSFORM_FLAGS } from './packing';
import { requireRuntime } from './state';
import type { BodyFlags, BodyKind, CollisionLayers, Quat, ShapeKind, Vec3 } from './types';

/** The physics body a prefab carries. */
export interface BodySpec {
  /** Collision shape family. */
  shape: ShapeKind;
  /** Dimensions: box half-extents; sphere [r]; capsule/cylinder [r, cylinder half-height]; plane normal. */
  dims?: readonly number[];
  /** Body kind; character uses CharacterVirtual. */
  kind: BodyKind;
  /** Mass in kg (dynamic only). Default 1. */
  mass?: number;
  /** What this body is. Default `{ defaultLayer: true }`. */
  layer?: CollisionLayers;
  /** What this body collides with. Default every layer. */
  mask?: CollisionLayers;
  /** Collision policy; excludes raw layer/mask. */
  collision?: ProfileName | CollisionSetup;
  /** Per-body switches. */
  flags?: BodyFlags;
  /** Coulomb friction. Default 0.5. */
  friction?: number;
  /** Bounciness in 0..1. Default 0. */
  restitution?: number;
  /** Shape built from the model as drawn: `true` (asset) or a model id; box, convex-hull, mesh. */
  fit?: boolean | string;
}

/** Everything a prefab can declare. */
export interface PrefabSpec {
  /** Renderable asset: a manifest string id, or a handle. */
  asset?: string | number;
  /** Debug label shown in the engine overlay. */
  name?: string;
  /** Physics body, if any. */
  body?: BodySpec;
  /** Splat character bundle: a manifest string id, or a handle. */
  character?: string | number;
  /** Uniform or per-axis scale. Default `[1, 1, 1]`. */
  scale?: readonly number[];
  /** Starting hit points; adds the `Health` component when present. */
  health?: number;
  /** Extra bitecs components and tags to add on spawn. */
  components?: readonly object[];
}

/** A prefab, ready to `spawn`. */
export interface PrefabDef extends PrefabSpec {
  /** Stable index, assigned in declaration order. */
  readonly prefabId: number;
}

/** Round to f32: every float in the WIT contract is an `f32`. */
const f = Math.fround;

/**
 * Shapes a body can be fitted to its model with (`BodySpec.fit`). The page
 * builds the shape from the model's own geometry once it has loaded, scaled
 * with the entity, and again whenever the entity's model or scale changes, so
 * the body and the physics wireframe match what is drawn: `'box'` the model's
 * bounds, `'convex-hull'` its hull, `'mesh'` its triangles (fixed bodies only).
 * `dims` is the stand-in until then, and on a host that reads no models.
 */
const FIT_SHAPES: readonly ShapeKind[] = ['box', 'convex-hull', 'mesh'];

/**
 * A shape the host draws for a prefab with no body and no asset, such as a
 * `collision: 'none'` actor box. It makes no physics body. Kept out of
 * {@link PrefabSpec}: actors set it, script authors never need to.
 */
export interface PlaceholderSpec {
  /** Shape and dimensions to draw. */
  placeholder?: Pick<BodySpec, 'shape' | 'dims'>;
}

let nextPrefabId = 1;

/** Every prefab declared so far, indexed by `prefabId`. */
const registry: PrefabDef[] = [];

/** Identity rotation, reused so `spawn` without a rotation allocates nothing. */
const IDENTITY: Quat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

/**
 * Every WIT `collision-layers` member, in declaration order.
 *
 * Bit `i` of the physics module's numeric layer/mask is member `i` of this
 * list. It is a contract between the guest, which writes the flags record, and
 * the host, which folds it into a bitmask — so both sides import this one
 * list rather than keeping a copy each.
 *
 * @example
 * ```ts
 * import { LAYER_KEYS } from 'gameable';
 *
 * const bit = LAYER_KEYS.indexOf('enemy'); // 3
 * ```
 */
export const LAYER_KEYS = [
  'defaultLayer',
  'staticGeometry',
  'player',
  'enemy',
  'projectile',
  'pickup',
  'trigger',
  'character',
  'debris',
  'water',
  'user0',
  'user1',
  'user2',
  'user3',
  'user4',
  'user5',
] as const satisfies readonly (keyof CollisionLayers)[];

/** Every `body-flags` key, in WIT declaration order. */
const BODY_FLAG_KEYS = [
  'reportContacts',
  'sensor',
  'noSleep',
  'lockRotation',
  'ccd',
  'debugDraw',
  'queryOnly',
  'physicsOnly',
] as const;

/** A WIT `flags` record as a plain lookup. */
type FlagRecord = Record<string, boolean | undefined>;

/**
 * Expand a sparse flags object into one with every key present.
 *
 * jco hands the host a flags record with every member set, so a guest that
 * emits `{ player: true }` would look different in direct mode than in wasm
 * mode. Expanding here keeps the two byte-identical.
 *
 * @param keys Every key the flags record declares.
 * @param value The sparse object the game wrote.
 * @returns A frozen object with every key present.
 */
function completeFlags<K extends string>(
  keys: readonly K[],
  value: FlagRecord | undefined,
): Record<K, boolean> {
  const out = {} as Record<K, boolean>;
  for (const key of keys) out[key] = value?.[key] === true;
  return out;
}

/** Cache of expanded flag records, keyed by the object the game wrote. */
const flagCache = new WeakMap<object, Record<string, boolean>>();

/**
 * Expand and memoise a flags record.
 *
 * @param keys Every key the record declares.
 * @param value The sparse object, or undefined.
 * @param fallback Used when `value` is undefined.
 * @returns The expanded record.
 */
function flagsOf<K extends string>(
  keys: readonly K[],
  value: FlagRecord | undefined,
  fallback: FlagRecord,
): Record<K, boolean> {
  const source = value ?? fallback;
  const cached = flagCache.get(source);
  if (cached) return cached;
  const expanded = completeFlags(keys, source);
  flagCache.set(source, expanded);
  return expanded;
}

const DEFAULT_LAYER: CollisionLayers = Object.freeze({ defaultLayer: true });
// Legacy solid bodies (including premade walls, floors and doors) must block vehicles too.
// Overlap bodies keep their sensor flag when using this mask.
const DEFAULT_MASK: CollisionLayers = Object.freeze({
  defaultLayer: true,
  staticGeometry: true,
  player: true,
  enemy: true,
  projectile: true,
  pickup: true,
  trigger: true,
  character: true,
  debris: true,
  user4: true,
});
const NO_FLAGS: BodyFlags = Object.freeze({});

/**
 * Declare a prefab.
 *
 * Safe at module scope: nothing is resolved until the first `spawn`.
 *
 * @param spec What the entity is made of.
 * @returns The prefab, ready to `spawn`.
 *
 * @example
 * ```ts
 * import { prefab } from 'gameable';
 *
 * export const Crate = prefab({
 *   asset: 'crate',
 *   body: { shape: 'box', dims: [0.5, 0.5, 0.5], kind: 'dynamic', mass: 20 },
 * });
 * ```
 */
export function prefab(spec: PrefabSpec & PlaceholderSpec): PrefabDef & PlaceholderSpec {
  if (spec.body?.collision && (spec.body.layer !== undefined || spec.body.mask !== undefined))
    throw new Error('body.collision cannot be combined with raw layer or mask');
  const fit = spec.body?.fit;
  if (fit !== undefined && fit !== false) {
    if (!FIT_SHAPES.includes(spec.body?.shape as ShapeKind))
      throw new Error("body.fit needs shape 'box', 'convex-hull' or 'mesh'");
    if (fit === true && spec.asset === undefined)
      throw new Error('body.fit: true needs the prefab to have an asset');
    if (spec.body?.kind === 'character')
      throw new Error('body.fit cannot shape a character; give it a capsule');
    if (spec.body?.shape === 'mesh' && spec.body.kind !== 'fixed')
      throw new Error("body.fit with shape 'mesh' needs kind 'fixed'");
  }
  const def: PrefabDef & PlaceholderSpec = { ...spec, prefabId: nextPrefabId };
  nextPrefabId += 1;
  registry.push(def);
  return def;
}

// Profiles lower once per body declaration, before spawning mutates the world.
const collisionBodies = new WeakMap<BodySpec, BodySpec>();
const overlapMasks = new WeakMap<BodySpec, CollisionLayers>();
/**
 * Cache collision policy lowering before allocating an entity or host commands.
 *
 * @param body Declared body, possibly with a named or custom policy.
 * @returns Body with the existing layer, mask and sensor fields resolved.
 */
function resolveBody(body: BodySpec | undefined): BodySpec | undefined {
  if (!body?.collision) return body;
  if (body.layer !== undefined || body.mask !== undefined)
    throw new Error('body.collision cannot be combined with raw layer or mask');
  const cached = collisionBodies.get(body);
  if (cached) return cached;
  const fields = lowerCollision(body.collision);
  const resolved: BodySpec = {
    ...body,
    collision: undefined,
    layer: fields.layer,
    mask: fields.mask,
    flags: { ...body.flags, ...fields.flags },
  };
  if (Object.values(fields.mask).some(Boolean) && Object.values(fields.overlapMask).some(Boolean)) {
    overlapMasks.set(resolved, fields.overlapMask);
    resolved.flags = { ...resolved.flags, reportContacts: true };
  }
  if (
    body.kind === 'character' &&
    (fields.flags.sensor === true || Object.values(fields.overlapMask).some(Boolean))
  )
    console.warn(
      `GAMEABLE_COLLISION_UNSUPPORTED: ${typeof body.collision === 'string' ? body.collision : 'custom'}: character controllers do not support sensor or mixed overlap profiles`,
    );
  collisionBodies.set(body, resolved);
  return resolved;
}

/**
 * Every prefab declared so far, in declaration order.
 *
 * @returns The registry, for tooling and tests.
 */
export function prefabRegistry(): readonly PrefabDef[] {
  return registry;
}

/**
 * Instantiate a prefab.
 *
 * Mints the entity id, writes the built-in components and queues the
 * `spawn` / `add-body` / `spawn-character` commands the host needs.
 *
 * @param def A prefab from `prefab()`.
 * @param position World position.
 * @param rotation World rotation, xyzw. Defaults to identity.
 * @returns The new entity id, or zero when the spawn budget is exhausted.
 *
 * @example
 * ```ts
 * import { spawn } from 'gameable';
 *
 * const crate = spawn(Crate, { x: 0, y: 2, z: -5 });
 * ```
 */
export function spawn(def: PrefabDef, position: Vec3, rotation: Quat = IDENTITY): number {
  if (!reserveSpawn()) return 0;
  let entity = 0;
  try {
    entity = addEntity(requireRuntime().world);
    bindSpawn(entity);
    if (entity >= getMaxEntities()) throw new Error('Entity capacity exceeded');
    return spawnReserved(def, position, rotation, entity);
  } catch (error) {
    if (entity) despawn(entity);
    else cancelSpawn();
    throw error;
  }
}

/**
 * Populate a reserved actor component entity.
 *
 * @param def Component prefab.
 * @param position World position.
 * @param rotation World quaternion.
 * @param entity Previously allocated entity.
 * @returns The populated entity id.
 * @example spawnReserved(def, position, rotation, entity);
 */
export function spawnReserved(
  def: PrefabDef,
  position: Vec3,
  rotation: Quat,
  entity: number,
): number {
  const body = resolveBody(def.body);
  const rt = requireRuntime();

  const sx = def.scale?.[0] ?? 1;
  const sy = def.scale?.[1] ?? sx;
  const sz = def.scale?.[2] ?? sx;

  addComponent(rt.world, entity, Transform);
  rt.packer.hidden[entity] = 0;
  Transform.x[entity] = position.x;
  Transform.y[entity] = position.y;
  Transform.z[entity] = position.z;
  Transform.qx[entity] = rotation.x;
  Transform.qy[entity] = rotation.y;
  Transform.qz[entity] = rotation.z;
  Transform.qw[entity] = rotation.w;
  Transform.sx[entity] = sx;
  Transform.sy[entity] = sy;
  Transform.sz[entity] = sz;

  const asset =
    def.asset === undefined ? 0 : typeof def.asset === 'string' ? assetId(def.asset) : def.asset;
  if (asset !== 0) {
    addComponent(rt.world, entity, Renderable);
    Renderable.asset[entity] = asset;
    Renderable.flags[entity] = 0;
    Renderable.dirty[entity] = 0;
  }

  rt.commands.spawn(
    entity,
    asset === 0 ? undefined : asset,
    position.x,
    position.y,
    position.z,
    rotation.x,
    rotation.y,
    rotation.z,
    rotation.w,
    sx,
    sy,
    sz,
    def.name,
  );

  const drawn = (def as PlaceholderSpec).placeholder;
  if (body) {
    const handle = allocateBody(rt); // the lowest freed id first: ids stay under the live count
    addComponent(rt.world, entity, RigidBody);
    RigidBody.handle[entity] = handle;
    RigidBody.kind[entity] = Math.max(0, BODY_KINDS.indexOf(body.kind));
    RigidBody.shape[entity] = Math.max(0, SHAPE_KINDS.indexOf(body.shape));
    RigidBody.dirty[entity] = 0;
    rt.bodyIndex.bind(handle, entity);
    addComponent(rt.world, entity, Velocity);
    const cmd = rt.commands.addBody(
      handle,
      entity,
      body.kind,
      body.shape,
      body.dims?.[0] ?? 0.5,
      body.dims?.[1] ?? 0.5,
      body.dims?.[2] ?? 0.5,
      position.x,
      position.y,
      position.z,
      body.mass ?? 1,
      flagsOf(LAYER_KEYS, body.layer as FlagRecord | undefined, DEFAULT_LAYER as FlagRecord),
      flagsOf(LAYER_KEYS, body.mask as FlagRecord | undefined, DEFAULT_MASK as FlagRecord),
      flagsOf(BODY_FLAG_KEYS, body.flags as FlagRecord | undefined, NO_FLAGS as FlagRecord),
    );
    // `addBody` wrote the rounded defaults; anything overwritten here has to
    // be rounded too, or direct mode drifts from wasm mode by an f64 tail.
    const overlapMask = overlapMasks.get(body);
    cmd.overlapMask =
      overlapMask === undefined
        ? undefined
        : flagsOf(LAYER_KEYS, overlapMask as FlagRecord, NO_FLAGS as FlagRecord);
    cmd.rotation.x = f(rotation.x);
    cmd.rotation.y = f(rotation.y);
    cmd.rotation.z = f(rotation.z);
    cmd.rotation.w = f(rotation.w);
    cmd.friction = f(body.friction ?? 0.5);
    cmd.restitution = f(body.restitution ?? 0);
    // A fitted body names its model on the shape; the page builds it from that.
    if (body.fit === true) cmd.shape.asset = asset === 0 ? undefined : asset;
    else if (typeof body.fit === 'string') cmd.shape.asset = assetId(body.fit);
  } else if (asset === 0 && drawn !== undefined) {
    // Body 0 is no body: the host draws the shape and makes nothing in physics.
    const shape = drawn;
    const cmd = rt.commands.addBody(
      0,
      entity,
      'fixed',
      shape.shape,
      shape.dims?.[0] ?? 0.5,
      shape.dims?.[1] ?? 0.5,
      shape.dims?.[2] ?? 0.5,
      position.x,
      position.y,
      position.z,
      0,
      flagsOf(LAYER_KEYS, NO_FLAGS as FlagRecord, NO_FLAGS as FlagRecord),
      flagsOf(LAYER_KEYS, NO_FLAGS as FlagRecord, NO_FLAGS as FlagRecord),
      flagsOf(BODY_FLAG_KEYS, NO_FLAGS as FlagRecord, NO_FLAGS as FlagRecord),
    );
    cmd.rotation.x = f(rotation.x);
    cmd.rotation.y = f(rotation.y);
    cmd.rotation.z = f(rotation.z);
    cmd.rotation.w = f(rotation.w);
  }

  if (def.character !== undefined) {
    const bundle = typeof def.character === 'string' ? assetId(def.character) : def.character;
    if (bundle !== 0) {
      addComponent(rt.world, entity, Character);
      Character.bundle[entity] = bundle;
      Character.dirty[entity] = 0;
      rt.commands.spawnCharacter(
        entity,
        bundle,
        position.x,
        position.y,
        position.z,
        rotation.x,
        rotation.y,
        rotation.z,
        rotation.w,
      );
    }
  }

  if (def.health !== undefined) {
    addComponent(rt.world, entity, Health);
    Health.current[entity] = def.health;
    Health.max[entity] = def.health;
  }

  if (def.components) {
    for (const component of def.components) addComponent(rt.world, entity, component);
  }

  rt.packer.mark(entity, TRANSFORM_ALL | TRANSFORM_FLAGS.VISIBLE);
  return entity;
}

/**
 * Destroy an entity, its body and its host-side representation.
 *
 * @param entity The entity id.
 * @returns Nothing.
 *
 * @example
 * ```ts
 * import { despawn } from 'gameable';
 *
 * despawn(enemy);
 * ```
 */
export function despawn(entity: number): void {
  if (!entity) return;
  const rt = requireRuntime();
  releaseSpawn(entity);
  const body = hasComponent(rt.world, entity, RigidBody) ? (RigidBody.handle[entity] ?? 0) : 0;
  if (body !== 0) {
    forgetVehicle(rt, body);
    rt.commands.removeBody(body);
    releaseBody(rt, body); // before unbind: see releaseBody
    rt.bodyIndex.unbind(body);
    RigidBody.handle[entity] = 0;
  }
  rt.commands.despawn(entity);
  rt.players.forgetEntity(entity);
  invalidateActorEntity(entity);
  for (let i = 0; i < entityRemoving.length; i++) entityRemoving[i](rt.world, entity);
  rt.packer.dirty[entity] = 0;
  removeEntity(rt.world, entity);
}

/**
 * Reset prefab numbering. Tests only — a game never calls this.
 *
 * @returns Nothing.
 */
export function resetPrefabRegistry(): void {
  registry.length = 0;
  nextPrefabId = 1;
}
