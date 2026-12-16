/**
 * A creature's package (`kind: 'creature'` in `character.json`): a skeleton of its own (a root
 * and any number of joints up to 128, any names), its points' skin over those joints, its own
 * moves by the rig's names, and no registered head, no face, no mouth, no hands.
 *
 * The files beside `character.json` (the studio's package writer, `kind: "creature"`):
 *
 * - `character.ply`: the points, as every package has them.
 * - `skeleton.json`: `format: 'creature-v1'`, the joints (name, parent, local_position,
 *   local_rotation_xyzw, inverse_bind_matrix_row_major; Root first, parents before children),
 *   `root_joint` (the joint a clip's root track places, `Hips` when absent), `head_joint` (or
 *   null), `floor_y`.
 * - `clips.json`: `soma-clips`, the creature's own moves by the rig's names; a track on the
 *   skeleton's first joint that holds still is dropped (the studio's moves carry one).
 * - `skin.bin`: the weights (binding_version 1), read by {@link parseCreatureSkin}.
 * - `body.glb` (optional): the rigged mesh on the same joints, never drawn; it casts the shadows.
 *
 * `character.json`'s `creature` block says what the body is made of (legs, necks, tails, wings, a
 * jaw, or a typed `parts` list); {@link readCreatureBody} reads it loosely: a part type or a gait it
 * does not know plays its moves with no role, and is never the reason a creature does not load.
 */

/** `skin.bin`'s first eight bytes. */
export const CREATURE_SKIN_MAGIC = 'AOSSKN01';
/** `skin.bin`'s header: the magic and six u32 (version, points, K, joint count, 0, 0). */
export const CREATURE_SKIN_HEADER_BYTES = 32;
/** The most joints a point may name in `skin.bin`. */
export const CREATURE_SKIN_MAX_PER_POINT = 8;
/** The joints a point is played with: the deformation's one `uvec4` of joints and one `vec4` of weights. */
export const CREATURE_SKIN_PLAYED = 4;

/** `skin.bin`, read. */
export interface CreatureSkin {
  /** Points, in `character.ply`'s order. */
  readonly points: number;
  /** Joints per point in the file (K, 1 to 8). */
  readonly perPoint: number;
  /** Joint indices, K a point. */
  readonly joints: Uint16Array;
  /** Weights, K a point, each point's summing to 1. */
  readonly weights: Float32Array;
}

/**
 * Read `skin.bin`: `AOSSKN01`, then six little-endian u32 (version 1, points, K from 1 to 8, the
 * joint count, 0, 0), then points x K u16 joint indices (padded to 4 bytes), then points x K f32
 * weights, each point's summing to 1 (within 1e-3).
 *
 * @param bytes The file.
 * @param points `character.json`'s `splatCount`.
 * @param jointCount `character.json`'s joints.
 * @returns The skin.
 * @throws {Error} When the file is not a skin of those points over those joints, in words.
 * @example
 * ```ts
 * const skin = parseCreatureSkin(bytes, descriptor.splatCount, descriptor.jointNames.length);
 * console.log(skin.perPoint); // 4
 * ```
 */
export function parseCreatureSkin(
  bytes: Uint8Array,
  points: number,
  jointCount: number,
): CreatureSkin {
  if (
    bytes.length < CREATURE_SKIN_HEADER_BYTES ||
    new TextDecoder().decode(bytes.subarray(0, 8)) !== CREATURE_SKIN_MAGIC
  )
    throw new Error('aosrig-splat: skin.bin is not a creature skin (AOSSKN01)');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const version = v.getUint32(8, true);
  const n = v.getUint32(12, true);
  const k = v.getUint32(16, true);
  const joints = v.getUint32(20, true);
  if (version !== 1) throw new Error(`aosrig-splat: skin.bin version ${String(version)} is not 1`);
  if (n !== points)
    throw new Error(
      `aosrig-splat: skin.bin has ${String(n)} points, character.json ${String(points)}`,
    );
  if (k < 1 || k > CREATURE_SKIN_MAX_PER_POINT)
    throw new Error(`aosrig-splat: skin.bin gives ${String(k)} joints a point (1 to 8 are read)`);
  if (joints !== jointCount)
    throw new Error(
      `aosrig-splat: skin.bin is over ${String(joints)} joints, the skeleton has ${String(jointCount)}`,
    );
  const indexBytes = Math.ceil((n * k * 2) / 4) * 4;
  if (bytes.length !== CREATURE_SKIN_HEADER_BYTES + indexBytes + n * k * 4)
    throw new Error('aosrig-splat: skin.bin is not the size its header says');
  // Copies, so alignment does not depend on where the fetch put the bytes.
  const at = CREATURE_SKIN_HEADER_BYTES;
  const index = new Uint16Array(bytes.slice(at, at + n * k * 2).buffer);
  const weights = new Float32Array(
    bytes.slice(at + indexBytes, at + indexBytes + n * k * 4).buffer,
  );
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let j = 0; j < k; j++) {
      const w = weights[i * k + j];
      if (!Number.isFinite(w) || w < 0)
        throw new Error(
          `aosrig-splat: skin.bin's point ${String(i)} has a weight that is not a share`,
        );
      if (index[i * k + j] >= jointCount)
        throw new Error(
          `aosrig-splat: skin.bin's point ${String(i)} names a joint the skeleton has not`,
        );
      sum += w;
    }
    if (Math.abs(sum - 1) > 1e-3)
      throw new Error(
        `aosrig-splat: skin.bin's point ${String(i)} weighs ${sum.toFixed(4)}, not 1`,
      );
  }
  return { points: n, perPoint: k, joints: index, weights };
}

/** A skin brought to the four joints a point is played with. */
export interface PlayedSkin {
  /** Four joint indices a point. */
  readonly joints: Uint32Array;
  /** Four weights a point, summing to 1. */
  readonly weights: Float32Array;
  /** Points that named more than four joints with weight and lost some of it. */
  readonly reduced: number;
  /** The most weight one point lost before the rest were scaled back to 1. */
  readonly mostLost: number;
}

/**
 * The skin as the deformation plays it: four joints a point. A file with more (K up to 8) keeps
 * each point's four largest weights and scales them back to a sum of 1; the points that lost
 * weight are counted. A file with fewer pads with weight 0 on joint 0.
 *
 * @param skin The file's skin.
 * @returns Four joints and four weights a point.
 * @example
 * ```ts
 * const played = playedSkin(skin);
 * if (played.reduced > 0) console.info(`${played.reduced} points kept their four largest weights`);
 * ```
 */
export function playedSkin(skin: CreatureSkin): PlayedSkin {
  const { points, perPoint: k } = skin;
  const joints = new Uint32Array(points * CREATURE_SKIN_PLAYED);
  const weights = new Float32Array(points * CREATURE_SKIN_PLAYED);
  const order = new Uint8Array(k);
  let reduced = 0;
  let mostLost = 0;
  for (let i = 0; i < points; i++) {
    const o = i * k;
    for (let j = 0; j < k; j++) order[j] = j;
    // The largest first (a stable insertion sort over at most eight).
    for (let a = 1; a < k; a++) {
      const x = order[a];
      let b = a - 1;
      while (b >= 0 && skin.weights[o + order[b]] < skin.weights[o + x]) {
        order[b + 1] = order[b];
        b--;
      }
      order[b + 1] = x;
    }
    const keep = Math.min(k, CREATURE_SKIN_PLAYED);
    let kept = 0;
    let all = 0;
    for (let j = 0; j < k; j++) all += skin.weights[o + j];
    for (let j = 0; j < keep; j++) kept += skin.weights[o + order[j]];
    if (kept <= 0) throw new Error(`aosrig-splat: skin.bin's point ${String(i)} has no weight`);
    const lost = all - kept;
    if (lost > 1e-6) {
      reduced++;
      if (lost > mostLost) mostLost = lost;
    }
    const scale = 1 / kept;
    for (let j = 0; j < keep; j++) {
      joints[i * 4 + j] = skin.joints[o + order[j]];
      weights[i * 4 + j] = skin.weights[o + order[j]] * scale;
    }
  }
  return { joints, weights, reduced, mostLost };
}

/** The bindings record's size (`AOSBND01`, see format.ts `parseBindings`). */
const BINDING_BYTES = 112;

/**
 * The skin written as the bindings every package's deformation reads (`AOSBND01`, 112 bytes a
 * point): its four joints and weights, no face (blend 0, no triangle), so a creature runs through
 * the same packing and the same shader programs as a person.
 *
 * @param played The skin, four joints a point.
 * @param jointCount The skeleton's joints.
 * @returns The bindings file's bytes, `headVertexCount` 0.
 * @example
 * ```ts
 * files.set('bindings.bin', creatureBindings(playedSkin(skin), jointNames.length));
 * ```
 */
export function creatureBindings(played: PlayedSkin, jointCount: number): Uint8Array {
  const points = played.joints.length / CREATURE_SKIN_PLAYED;
  const bytes = new Uint8Array(32 + points * BINDING_BYTES);
  bytes.set(new TextEncoder().encode('AOSBND01'), 0);
  const v = new DataView(bytes.buffer);
  v.setUint32(8, 1, true);
  v.setUint32(12, points, true);
  v.setUint32(16, BINDING_BYTES, true);
  v.setUint32(20, 0, true);
  v.setUint32(24, jointCount, true);
  v.setUint32(28, 0, true);
  const u = new Uint32Array(bytes.buffer, 32);
  const f = new Float32Array(bytes.buffer, 32);
  for (let i = 0; i < points; i++) {
    const b = i * 28;
    for (let k = 0; k < 4; k++) {
      u[b + k] = played.joints[i * 4 + k];
      f[b + 4 + k] = played.weights[i * 4 + k];
    }
    // the face's three vertices, its blend (0: no face) and the triangle's rest frame stay 0
  }
  return bytes;
}

/** A part's side: the character's left, its right, or neither. */
export type CreatureSide = 'l' | 'r' | null;

/**
 * A side as a block writes it (`l`, `r`, `c`), or from a joint name's `_l` / `_r` ending.
 *
 * @param side The block's word, if any.
 * @param joint A joint of the part, for its name.
 * @returns The side.
 */
function sideOf(side: unknown, joint: string | undefined): CreatureSide {
  if (side === 'l' || side === 'r') return side;
  if (side === 'c') return null;
  if (joint === undefined) return null;
  if (/(^Left|_l$|_L$)/.test(joint)) return 'l';
  if (/(^Right|_r$|_R$)/.test(joint)) return 'r';
  return null;
}

/** A creature's body as its block says it: the joints of each part, by role. */
export interface CreatureBody {
  /** Legs, each its joints from the top to the sole; `ground` when it stands on the floor. */
  readonly legs: readonly {
    readonly joints: readonly string[];
    readonly ground: boolean;
    readonly side: CreatureSide;
  }[];
  /** Necks, each from its base to the joint the head hangs from. */
  readonly necks: readonly (readonly string[])[];
  /** The head joint, or null. */
  readonly head: string | null;
  /** The jaw joint, or null. */
  readonly jaw: string | null;
  /** Tails, each from the body to the tip. */
  readonly tails: readonly (readonly string[])[];
  /** Wings, each from its root to its tip, and its side. */
  readonly wings: readonly { readonly joints: readonly string[]; readonly side: CreatureSide }[];
  /** How it travels, as the block says (`walk4`, `slither`, `roll`, `none`, or another word), or null. */
  readonly gait: string | null;
  /** The floor's height in the block's frame, when it says. */
  readonly floorY: number | null;
}

/**
 * The names of a list that are joints of the skeleton, in order; anything else left out.
 *
 * @param value A JSON value.
 * @param have The skeleton's joint names.
 * @returns The joints.
 */
function chainOf(value: unknown, have: ReadonlySet<string>): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((n): n is string => typeof n === 'string' && have.has(n));
}

/**
 * Read a creature block (`character.json`'s, or `skeleton.json`'s as the studio's rig writes it)
 * loosely: a typed `parts` list when it has one (legs, necks, tails by `name`, wings, the head, the
 * jaw), else its fields (`legs`, `neck`, `tail` / `tails`, `wings`, `jaw`, `head`). A joint the
 * skeleton does not have is left out of its chain, a part type or a field it does not know is
 * ignored: never a refusal.
 *
 * @param block The block, as JSON gives it (anything).
 * @param jointNames The skeleton's joints.
 * @returns The body by role.
 * @example
 * ```ts
 * const body = readCreatureBody(descriptor.creature, descriptor.jointNames);
 * console.log(body.legs.filter((leg) => leg.ground).length); // 4 for a lion
 * ```
 */
export function readCreatureBody(block: unknown, jointNames: readonly string[]): CreatureBody {
  const have = new Set(jointNames);
  const b =
    block !== null && typeof block === 'object' && !Array.isArray(block)
      ? (block as Record<string, unknown>)
      : {};
  const legs: { joints: string[]; ground: boolean; side: CreatureSide }[] = [];
  const necks: string[][] = [];
  const tails: string[][] = [];
  const wings: { joints: string[]; side: CreatureSide }[] = [];
  let head: string | null = null;
  let jaw: string | null = null;
  const one = (value: unknown): string | null =>
    typeof value === 'string' && have.has(value) ? value : null;
  const parts = Array.isArray(b.parts) ? b.parts : null;
  if (parts !== null && parts.length > 0) {
    for (const raw of parts) {
      if (raw === null || typeof raw !== 'object') continue;
      const p = raw as Record<string, unknown>;
      const joints = chainOf(p.joints, have);
      if (joints.length === 0) continue;
      const extras =
        p.extras !== null && typeof p.extras === 'object'
          ? (p.extras as Record<string, unknown>)
          : {};
      const name = typeof p.name === 'string' ? p.name.toLowerCase() : '';
      switch (p.type) {
        case 'leg':
          legs.push({ joints, ground: extras.ground !== false, side: sideOf(p.side, joints[0]) });
          break;
        case 'neck':
          necks.push(joints);
          break;
        case 'head':
          head ??= joints[0];
          break;
        case 'jaw':
          jaw ??= joints[0];
          break;
        case 'wing':
          wings.push({ joints, side: sideOf(p.side, joints[0]) });
          break;
        case 'chain':
          if (name.includes('tail')) tails.push(joints);
          break;
        default:
          // spine, arm, eye, wheel, hinge, rigid, or a type added later: it plays its moves, no role.
          break;
      }
    }
  } else {
    if (Array.isArray(b.legs))
      for (const raw of b.legs) {
        if (raw === null || typeof raw !== 'object') continue;
        const leg = raw as Record<string, unknown>;
        const joints = chainOf(leg.joints, have);
        if (joints.length > 0)
          legs.push({ joints, ground: leg.ground !== false, side: sideOf(leg.side, joints[0]) });
      }
    const neck = chainOf(b.neck, have);
    if (neck.length > 0) necks.push(neck);
    if (Array.isArray(b.tails) && b.tails.length > 0) {
      for (const t of b.tails) {
        const tail = chainOf(t, have);
        if (tail.length > 0) tails.push(tail);
      }
    } else {
      const tail = chainOf(b.tail, have);
      if (tail.length > 0) tails.push(tail);
    }
    if (b.wings !== null && typeof b.wings === 'object' && !Array.isArray(b.wings))
      for (const [side, chain] of Object.entries(b.wings as Record<string, unknown>)) {
        const wing = chainOf(chain, have);
        if (wing.length > 0) wings.push({ joints: wing, side: sideOf(side, wing[0]) });
      }
  }
  head ??= one(b.head);
  jaw ??= one(b.jaw);
  const floorY = typeof b.floorY === 'number' && Number.isFinite(b.floorY) ? b.floorY : null;
  return {
    legs,
    necks,
    head,
    jaw,
    tails,
    wings,
    gait: typeof b.gait === 'string' && b.gait.length > 0 ? b.gait : null,
    floorY,
  };
}
