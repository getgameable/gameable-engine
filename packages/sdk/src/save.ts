import { saveCaptures, restoreCaptures, type CaptureState } from './sceneCapture/state';
import { saveSpawnBudget, restoreSpawnBudget } from './spawnBudget';
/**
 * `snapshot` and `restore`: the guest's whole state as an opaque byte string.
 *
 * Used by dev HMR, save games and the determinism test. The format is
 * versioned and little-endian (every platform gameable runs on is), and it
 * carries no `TextEncoder` dependency beyond the prelude polyfill.
 *
 * The `throw` statements here look wrong and are not: WIT `result<_, E>` is
 * lowered by jco from a thrown *record*, so `restore` must throw a
 * `game-error` rather than an `Error`.
 *
 * ```text
 * offset  size      field
 * 0       4         magic 'AOSS'
 * 4       4         u32 version
 * 8       4         u32 maxEntities
 * 12      4         u32 jsonByteLength
 * 16      json      UTF-8 header: counters, RNG state, asset cache, user state
 * ...     n*2       u16 per entity: bit i = has BUILTIN_COMPONENTS[i], bit 15 = alive
 * ...     raw       every component lane, in BUILTIN_COMPONENTS order
 * ```
 *
 * Only built-in components are covered. A game with its own components should
 * return them from `defineGame({ snapshot })` and read them back in
 * `defineGame({ restore })`; that object is JSON-encoded into the header.
 */
import { $internal, type InternalWorld } from 'bitecs';
import { resetBodyIds } from './bodyIds';
import { TRANSFORM_FLAGS } from './packing';
import { utf8Decode, utf8Encode } from './prelude';
import {
  BUILTIN_COMPONENTS,
  Character,
  Health,
  Renderable,
  RigidBody,
  Transform,
  Velocity,
  addComponent,
  addEntity,
  entityExists,
  getMaxEntities,
  hasComponent,
  removeEntity,
  resetBuiltinStores,
  resetWorld,
} from './ecs';
import type { UiModel } from './ui/model';
import type { PlayerRecord } from './net';
import type { JointKind } from './types';
import type { RuntimeState } from './state';
import type { Command } from './types';

/** Bumped whenever the byte layout changes. Mismatches refuse to restore. */
export const SNAPSHOT_VERSION = 3;

/** Version 2 lacks `players`; it still restores, every seat empty. */
const READABLE_VERSIONS: readonly number[] = [2, SNAPSHOT_VERSION];

const MAGIC = 0x41_4f_53_53; // 'AOSS'
const HEADER_BYTES = 16;
/** Bit 15 of the per-entity mask: the entity exists. */
const ALIVE_BIT = 1 << 15;

/** What the JSON header carries. */
interface SnapshotHeader {
  sceneCaptures?: CaptureState;
  /** Sparse [entity, visibility bits] rows; absent in older saves means shown. */
  hidden?: [number, number][];
  spawnBudget?: ReturnType<typeof saveSpawnBudget>;
  camera?: RuntimeState['camera'];
  frame: number;
  elapsed: number;
  nextBody: number;
  nextJoint?: number;
  jointKinds?: [number, JointKind][];
  vehicles?: import('./vehicle').VehicleRecord[];
  nextSound: number;
  /** Beat clock; absent in older snapshots. */
  music?: RuntimeState['music'];
  /** Absent before vfx; old snapshots start effect handles at 1. */
  nextEffect?: number;
  player: number;
  /** The room's taken seats (version 3). */
  players?: PlayerRecord[];
  /** The host's seat; absent in older snapshots and with nobody joined. */
  host?: number;
  maxEid: number;
  /** Exact bitecs allocator order, including recycled ids (optional in v3). */
  entityIndex?: { dense: number[]; sparse: number[]; maxId: number; aliveCount: number };
  rng: { s0: number; s1: number; s2: number; s3: number };
  look: { yaw: number; pitch: number; sensitivity: number };
  initialPitch?: number;
  frameworkHud?: boolean;
  hud: Record<string, unknown> | null;
  ui?: UiModel | null;
  uiValues?: [string, string][];
  assets: [string, number][];
  user?: unknown;
  /** Init commands and dirty rows that the host has not consumed yet. */
  pending?: { commands: Command[]; localCommands: Command[]; dirty: number[]; highWater: number };
}

/** Every component lane, in the fixed order the body section stores them. */
function lanes(): (Float32Array | Uint32Array | Uint8Array)[] {
  return [
    Transform.x,
    Transform.y,
    Transform.z,
    Transform.qx,
    Transform.qy,
    Transform.qz,
    Transform.qw,
    Transform.sx,
    Transform.sy,
    Transform.sz,
    Renderable.asset,
    Renderable.flags,
    Renderable.dirty,
    RigidBody.groundState,
    RigidBody.handle,
    RigidBody.kind,
    RigidBody.shape,
    RigidBody.dirty,
    Character.bundle,
    Character.dirty,
    Velocity.x,
    Velocity.y,
    Velocity.z,
    Velocity.ax,
    Velocity.ay,
    Velocity.az,
    Health.current,
    Health.max,
  ];
}

/**
 * Serialise the whole guest state.
 *
 * @param rt The runtime to serialise.
 * @param userState Extra state from `defineGame({ snapshot })`.
 * @returns A freshly allocated byte string. Opaque to the host.
 */
export function writeSnapshot(rt: RuntimeState, userState?: unknown): Uint8Array {
  const maxEntities = getMaxEntities();
  const world = rt.world as never;

  let maxEid = 0;
  for (let e = 1; e < maxEntities; e += 1) if (entityExists(world, e)) maxEid = e;

  const masks = new Uint16Array(maxEntities);
  for (let e = 1; e <= maxEid; e += 1) {
    if (!entityExists(world, e)) continue;
    let m = ALIVE_BIT;
    for (let i = 0; i < BUILTIN_COMPONENTS.length; i += 1) {
      if (hasComponent(world, e, BUILTIN_COMPONENTS[i])) m |= 1 << i;
    }
    masks[e] = m;
  }

  // Despawns reorder bitecs' recycled ids and can remove the highest allocated id.
  // Save the allocator because live masks alone cannot reproduce future spawn ids or frame hashes.
  const index = (rt.world as InternalWorld)[$internal].entityIndex;
  const header: SnapshotHeader = {
    camera: rt.camera,
    hidden: Array.from(rt.packer.hidden.entries()).filter(
      ([entity, bits]) => bits !== 0 && entityExists(world, entity),
    ),
    sceneCaptures: saveCaptures(),
    spawnBudget: saveSpawnBudget(),
    frame: rt.frame,
    elapsed: rt.elapsed,
    nextBody: rt.nextBody,
    nextJoint: rt.nextJoint,
    jointKinds: [...rt.jointKinds],
    vehicles: [...rt.vehicles.values()],
    nextSound: rt.nextSound,
    music: rt.music,
    nextEffect: rt.nextEffect,
    player: rt.player,
    players: rt.players.save(),
    host: rt.players.hostSeat,
    maxEid,
    entityIndex: {
      dense: [...index.dense],
      sparse: [...index.sparse],
      maxId: index.maxId,
      aliveCount: index.aliveCount,
    },
    rng: rt.rng.save(),
    look: { yaw: rt.look.yaw, pitch: rt.look.pitch, sensitivity: rt.look.sensitivity },
    initialPitch: rt.initialPitch,
    frameworkHud: rt.frameworkHud,
    hud: rt.hud.last,
    ui: rt.ui.last,
    uiValues: [...rt.ui.values.entries()],
    assets: [...rt.assetIds.entries()],
    user: userState,
    // A snapshot taken after init can precede the host consuming commands and transform rows.
    // Carry both buffers and dirty rows so the restored first tick emits the same frame output.
    pending: rt.carryCommands
      ? {
          commands: rt.commands.list,
          localCommands: rt.localCommands.list,
          dirty: Array.from(rt.packer.dirty),
          highWater: rt.packer.highWater,
        }
      : undefined,
  };

  const json = utf8Encode(JSON.stringify(header));
  const maskBytes = masks.byteLength;
  const laneList = lanes();
  let bodyBytes = 0;
  for (const lane of laneList) bodyBytes += lane.byteLength;

  const total = HEADER_BYTES + json.length + maskBytes + bodyBytes;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint32(0, MAGIC, false);
  view.setUint32(4, SNAPSHOT_VERSION, true);
  view.setUint32(8, maxEntities, true);
  view.setUint32(12, json.length, true);

  let off = HEADER_BYTES;
  out.set(json, off);
  off += json.length;
  out.set(new Uint8Array(masks.buffer, masks.byteOffset, maskBytes), off);
  off += maskBytes;
  for (const lane of laneList) {
    out.set(new Uint8Array(lane.buffer, lane.byteOffset, lane.byteLength), off);
    off += lane.byteLength;
  }
  return out;
}

/**
 * Copy `state` into a fresh `Uint8Array`.
 *
 * jco hands the guest a `Uint8Array` for `list<u8>`, but direct mode and tests
 * may pass any `ArrayLike<number>`; normalising once keeps the reader simple.
 *
 * @param state The incoming bytes.
 * @returns A contiguous copy.
 */
function normalise(state: ArrayLike<number>): Uint8Array {
  if (state instanceof Uint8Array) return state;
  const out = new Uint8Array(state.length);
  for (let i = 0; i < state.length; i += 1) out[i] = state[i] ?? 0;
  return out;
}

/**
 * What {@link peekSnapshotHeader} returns: the header's frame counter and the
 * game's folded state (`defineGame`'s parts, the actor rows among them), read
 * without a runtime.
 */
export interface SnapshotPeek {
  /** The fixed-step counter when the snapshot was taken. */
  frame: number;
  /** Simulated seconds since `init`. */
  elapsed: number;
  /** The player entity, or 0. */
  player: number;
  /** What `defineGame({ snapshot })` folded in: `{ __gameableActors: 1, actors: { rows }, ... }` or the game's own. */
  user: unknown;
}

/**
 * Read only the JSON header of a snapshot, without restoring anything: the
 * page's editor lists the guest's actors this way (`user.actors.rows`), since
 * actor names, classes and props live in the guest.
 *
 * @param state The bytes `snapshot` returned.
 * @returns The header's frame, elapsed time, player and folded game state.
 * @throws {object} A `GameError`-shaped record when the magic or version does not match.
 * @example const { user } = peekSnapshotHeader(sandbox.snapshot());
 */
export function peekSnapshotHeader(state: ArrayLike<number>): SnapshotPeek {
  const bytes = normalise(state);
  const { header } = readHeader(bytes);
  return { frame: header.frame, elapsed: header.elapsed, player: header.player, user: header.user };
}

/**
 * Check the fixed fields and parse the JSON header.
 *
 * @param bytes A whole snapshot.
 * @returns The header and the offset of the per-entity masks after it.
 * @throws {object} A `GameError`-shaped record when the magic or version does not match.
 */
function readHeader(bytes: Uint8Array): {
  header: SnapshotHeader;
  maxEntities: number;
  off: number;
} {
  if (bytes.length < HEADER_BYTES) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw { code: 'snapshot-version-mismatch', message: 'snapshot is truncated' };
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, false) !== MAGIC) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw { code: 'snapshot-version-mismatch', message: 'not an gameable snapshot' };
  }
  const version = view.getUint32(4, true);
  if (!READABLE_VERSIONS.includes(version)) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw {
      code: 'snapshot-version-mismatch',
      message: `snapshot version ${String(version)}, this build reads ${String(SNAPSHOT_VERSION)}`,
    };
  }
  const maxEntities = view.getUint32(8, true);
  const jsonLen = view.getUint32(12, true);
  if (jsonLen > bytes.length - HEADER_BYTES) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw { code: 'snapshot-version-mismatch', message: 'snapshot header is truncated' };
  }
  const header = JSON.parse(
    utf8Decode(bytes, HEADER_BYTES, HEADER_BYTES + jsonLen),
  ) as SnapshotHeader;
  return { header, maxEntities, off: HEADER_BYTES + jsonLen };
}

/**
 * Restore a state previously produced by `writeSnapshot` from the same build.
 *
 * @param rt The runtime to overwrite.
 * @returns The user state from `defineGame({ snapshot })`, if any.
 * @throws A `GameError`-shaped object when the magic or version does not match.
 * @param state The bytes.
 */
export function readSnapshot(rt: RuntimeState, state: ArrayLike<number>): unknown {
  const bytes = normalise(state);
  const read = readHeader(bytes);
  const { header, maxEntities } = read;
  if (maxEntities !== getMaxEntities()) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw {
      code: 'snapshot-version-mismatch',
      message: `snapshot holds ${String(maxEntities)} entities, this build is configured for ${String(getMaxEntities())}`,
    };
  }

  const expectedLength =
    read.off +
    maxEntities * Uint16Array.BYTES_PER_ELEMENT +
    lanes().reduce((total, lane) => total + lane.byteLength, 0);
  if (bytes.length !== expectedLength) {
    // eslint-disable-next-line @typescript-eslint/only-throw-error
    throw { code: 'snapshot-version-mismatch', message: 'snapshot binary layout is incompatible' };
  }

  const restoredHidden = new Uint8Array(maxEntities);
  for (const [entity, bits] of header.hidden ?? []) {
    if (
      !Number.isSafeInteger(entity) ||
      entity < 1 ||
      entity >= maxEntities ||
      !Number.isInteger(bits) ||
      bits < 1 ||
      bits > 3
    )
      throw new Error('Invalid snapshot visibility');
    restoredHidden[entity] = bits;
  }
  const previousHidden = rt.packer.hidden.slice();

  let off = read.off;
  const masks = new Uint16Array(maxEntities);
  new Uint8Array(masks.buffer).set(bytes.subarray(off, off + masks.byteLength));
  off += masks.byteLength;

  resetBuiltinStores();
  for (const lane of lanes()) {
    const target = new Uint8Array(lane.buffer, lane.byteOffset, lane.byteLength);
    target.set(bytes.subarray(off, off + lane.byteLength));
    off += lane.byteLength;
  }

  // Rebuild live entities and components; older snapshots have only this mask.
  // New snapshots also restore the allocator below to preserve future spawn ids.
  const world = resetWorld(rt.world);
  rt.world = world;
  const maxEid = header.maxEid;
  for (let e = 1; e <= maxEid; e += 1) addEntity(world);
  for (let e = maxEid; e >= 1; e -= 1) {
    if (((masks[e] ?? 0) & ALIVE_BIT) === 0) removeEntity(world, e);
  }
  for (let e = 1; e <= maxEid; e += 1) {
    const m = masks[e] ?? 0;
    if ((m & ALIVE_BIT) === 0) continue;
    for (let i = 0; i < BUILTIN_COMPONENTS.length; i += 1) {
      if ((m & (1 << i)) === 0) continue;
      addComponent(world, e, BUILTIN_COMPONENTS[i]);
    }
  }

  // Entity removal swaps the dense allocator slots. The live mask cannot
  // reconstruct their order, which decides the ids of future spawns.
  if (header.entityIndex) {
    const index = (world as InternalWorld)[$internal].entityIndex;
    index.dense = [...header.entityIndex.dense];
    index.sparse = [...header.entityIndex.sparse];
    index.maxId = header.entityIndex.maxId;
    index.aliveCount = header.entityIndex.aliveCount;
  }

  if (header.camera) Object.assign(rt.camera, header.camera);
  rt.frame = header.frame;
  rt.elapsed = header.elapsed;
  rt.nextBody = header.nextBody;
  rt.nextJoint = header.nextJoint ?? 1;
  // Keep host attachments that disappear from the restored snapshot pending
  // until the first tick; restore itself has no host mutation side effects.
  for (let i = 0; i < rt.vehicleList.length; i++) rt.vehicleRemovals.push(rt.vehicleList[i].body);
  rt.vehicles.clear();
  rt.vehicleList.length = 0;
  for (const record of header.vehicles ?? []) {
    record.bound = false;
    rt.vehicles.set(record.body, record);
    rt.vehicleList.push(record);
  }
  rt.jointKinds.clear();
  for (const [id, kind] of header.jointKinds ?? []) rt.jointKinds.set(id, kind);
  rt.nextSound = header.nextSound;
  if (header.music) Object.assign(rt.music, header.music);
  else {
    Object.assign(rt.music, {
      beat: 0,
      bar: 0,
      beatInBar: 0,
      bpm: 0,
      beatsPerBar: 4,
      lateMs: 0,
      arrivedAt: 0,
      hasBeat: false,
    });
    rt.music.assets.length = 0;
    rt.music.empty.length = 0;
  }
  rt.nextEffect = header.nextEffect ?? 1;
  rt.player = header.player;
  rt.players.load(header.players, header.host);
  rt.rng.load(header.rng);
  rt.look.yaw = header.look.yaw;
  rt.look.pitch = header.look.pitch;
  rt.initialPitch = header.initialPitch ?? rt.initialPitch;
  rt.look.sensitivity = header.look.sensitivity;
  rt.frameworkHud = header.frameworkHud ?? rt.frameworkHud;
  rt.hud.last = header.hud;
  rt.hud.pending = undefined;
  rt.ui.last = header.ui ?? null;
  rt.ui.pending = undefined;
  rt.ui.events.length = 0;
  rt.ui.values.clear();
  for (const [id, value] of header.uiValues ?? []) rt.ui.values.set(id, value);
  rt.assetIds.clear();
  rt.assetDescs.clear();
  for (const [name, id] of header.assets) rt.assetIds.set(name, id);

  rt.bodyIndex.clear();
  rt.packer.clear();
  for (let e = 1; e <= maxEid; e += 1) {
    if (((masks[e] ?? 0) & ALIVE_BIT) === 0) continue;
    const body = RigidBody.handle[e] ?? 0;
    if (body !== 0) rt.bodyIndex.bind(body, e);
  }
  rt.commands.reset();
  rt.localCommands.reset();
  rt.carryCommands = header.pending !== undefined;
  if (header.pending) {
    rt.commands.list.push(...header.pending.commands);
    rt.localCommands.list.push(...header.pending.localCommands);
    rt.packer.dirty.set(header.pending.dirty);
    rt.packer.highWater = header.pending.highWater;
  }
  rt.packer.hidden.set(restoredHidden);
  for (let e = 1; e <= maxEid; e += 1) {
    if (entityExists(world, e) && previousHidden[e] !== restoredHidden[e])
      rt.packer.mark(e, TRANSFORM_FLAGS.VISIBLE);
  }
  restoreSpawnBudget(header.spawnBudget);
  restoreCaptures(header.sceneCaptures);
  rt.carryCommands = rt.commands.list.length > 0 || rt.localCommands.list.length > 0;
  resetBodyIds(rt); // the free list is rebuilt from these live bodies on the next spawn

  return header.user;
}
