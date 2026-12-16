/**
 * Strand hair in the engine (`vendor/`: the hair runtime as it is). A package that carries
 * `hair/hair.json` and `hair/hair.bind.bin` (the hair builder's output, re-indexed to the package's rows
 * by the studio's packer) gets its hair's guide curves simulated on the CPU each frame; every curve
 * point is an EXTRA BONE SLOT after the rig's joints, and the hair's rows are skinned to those
 * slots by the deformation exactly as the body's rows are skinned to the rig. At rest every slot
 * equals the row's own skinning, so the character is identical to the capture until the hair
 * moves. With no hair files nothing here runs.
 *
 * Three jobs, each a plain function the runtime calls at its own step:
 *
 * 1. {@link parseHairFiles}: the two files into the runtime's `HairData` (its loader's reading, from
 *    bytes the loader already hash-checked), and {@link hairRestMismatch}: its rule that the files belong
 *    to this splat (the point count, 16 check rows within 0.1 mm).
 * 2. {@link hairRecordLanes} / {@link hairSplitLanes}: as a chunk of the character is packed, the
 *    hair's rows get the runtime's four slots (offset past the rig's joints) and weights in place of their
 *    own, and their face blend set to 0 (a scalp row rides the strands, not the head mesh).
 * 3. {@link createHairRuntime}: the runtime's `HairSim`, fed the rig's skin matrices as the 12-float
 *    rows it reads, its slot matrices written back after the rig's joints as the 16-float columns the bone
 *    table holds. The sim is made on the first frame the matrices are real (the recording is taken
 *    against them, as the hair runtime's page does at load).
 *
 * Body collision stays off (the runtime's default; its README: the package body does not match the
 * splat until the clean body lands). Never a leash, a map or a setting the hair runtime does not have.
 */
import { HAIR_DEFAULTS, HairSim, type HairParams } from './vendor/hairSim';
import type { HairData, HairStrand } from './vendor/hairData';

export type { HairData, HairStrand } from './vendor/hairData';
export type { HairParams } from './vendor/hairSim';

/** The lanes of a 44-float packed record the hair rewrites (`packGaussianChunk`). */
const RECORD_FLOATS = 44;
const RECORD_JOINT = 16;
const RECORD_WEIGHT = 20;
const RECORD_FACE_BLEND = 27;
/** The same lanes in the split layout (`splitBoundRecords`): 36 floats and 12 uints a gaussian. */
const SPLIT_FLOATS = 36;
const SPLIT_UINTS = 12;
const SPLIT_WEIGHT = 16;
const SPLIT_FACE_BLEND = 23;
const SPLIT_JOINT = 0;

/** A rest centre moved by more than this since the hair was built: the files are not for this splat. */
const REST_TOLERANCE_M = 1e-4;

/**
 * Read `hair.json` and `hair.bind.bin` (the hair runtime's format, FORMAT.md) into its `HairData`.
 *
 * @param json The bytes of `hair.json`.
 * @param bind The bytes of `hair.bind.bin` (`HBND0001`).
 * @returns The data, or null when either file is not in that format.
 * @example
 * ```ts
 * const data = parseHairFiles(files.get('hair/hair.json'), files.get('hair/hair.bind.bin'));
 * if (data) console.log(data.strands.length, 'strands on', data.idx.length, 'rows');
 * ```
 */
export function parseHairFiles(json: Uint8Array, bind: Uint8Array): HairData | null {
  let doc: {
    format?: string;
    character?: string;
    bodyCount?: number;
    proxies?: number[];
    check?: number[][];
    strands?: {
      root: number;
      pinned: number;
      points: number[][];
      s: number[];
      refJ?: number[];
      refW?: number[];
      stiff?: number[];
      parent?: [number, number];
      kind?: string;
      inertia?: number;
    }[];
  } | null;
  try {
    doc = JSON.parse(new TextDecoder().decode(json)) as typeof doc;
  } catch {
    return null;
  }
  const numbers = (value: unknown): value is number[] =>
    Array.isArray(value) && value.every((v) => typeof v === 'number' && Number.isFinite(v));
  if (
    !doc ||
    doc.format !== 'garmentTesting-hair' ||
    (doc.character !== undefined && typeof doc.character !== 'string') ||
    !Number.isInteger(doc.bodyCount) ||
    (doc.bodyCount ?? -1) < 0 ||
    !numbers(doc.proxies) ||
    !doc.proxies.every((v) => Number.isInteger(v) && v >= 0) ||
    (doc.check !== undefined &&
      (!Array.isArray(doc.check) || !doc.check.every((row) => numbers(row)))) ||
    !Array.isArray(doc.strands)
  )
    return null;
  for (const value of doc.strands) {
    const s = value as typeof value | null;
    if (
      !s ||
      !Number.isInteger(s.root) ||
      s.root < 0 ||
      !Number.isInteger(s.pinned) ||
      s.pinned < 0 ||
      !Array.isArray(s.points) ||
      s.points.length === 0 ||
      !s.points.every((p) => numbers(p) && p.length === 3) ||
      !numbers(s.s) ||
      s.s.length !== s.points.length ||
      s.pinned > s.s.length ||
      (s.refJ !== undefined &&
        (!numbers(s.refJ) ||
          s.refJ.length !== s.s.length * 4 ||
          !s.refJ.every((v) => Number.isInteger(v) && v >= 0 && v <= 65535))) ||
      (s.refW !== undefined && (!numbers(s.refW) || s.refW.length !== s.s.length * 4)) ||
      (s.refJ === undefined) !== (s.refW === undefined) ||
      (s.stiff !== undefined && (!numbers(s.stiff) || s.stiff.length !== s.s.length)) ||
      (s.parent !== undefined &&
        (!numbers(s.parent) ||
          (s.parent as readonly unknown[]).length !== 2 || // (read from JSON: the tuple type is not a promise)
          !s.parent.every((v) => Number.isInteger(v) && v >= 0))) ||
      (s.kind !== undefined && typeof s.kind !== 'string') ||
      (s.inertia !== undefined && (typeof s.inertia !== 'number' || !Number.isFinite(s.inertia)))
    )
      return null;
  }
  if (doc.proxies.length === 0 && doc.strands.length === 0) return null;
  if (bind.byteLength < 12) return null;
  if (new TextDecoder().decode(bind.subarray(0, 8)) !== 'HBND0001') return null;
  // The vendored runtime's reading, on bytes instead of a fetch: copies, so the lanes are aligned whatever the source
  // offset.
  const view = new DataView(bind.buffer, bind.byteOffset, bind.byteLength);
  const n = view.getUint32(8, true);
  let o = 12;
  if (bind.byteLength < o + n * 28) return null;
  const idx = new Int32Array(bind.slice(o, o + n * 4).buffer);
  o += n * 4;
  const joints = new Uint16Array(bind.slice(o, o + n * 8).buffer);
  o += n * 8;
  const weights = new Float32Array(bind.slice(o, o + n * 16).buffer);
  o += n * 16;
  let mask: Uint8Array | null = null;
  if (bind.byteLength > o) {
    if (bind.byteLength < o + 4) return null;
    const m = view.getUint32(o, true);
    if (bind.byteLength < o + 4 + m) return null;
    mask = bind.slice(o + 4, o + 4 + m);
  }
  const strands: HairStrand[] = doc.strands.map((s) => ({
    root: s.root,
    pinned: s.pinned,
    points: Float32Array.from(s.points.flat()),
    s: Float32Array.from(s.s),
    ...(s.refJ && s.refW
      ? { refJ: Uint16Array.from(s.refJ), refW: Float32Array.from(s.refW) }
      : {}),
    ...(s.stiff ? { stiff: Float32Array.from(s.stiff) } : {}),
    ...(s.parent ? { parent: [s.parent[0], s.parent[1]] as [number, number] } : {}),
    ...(s.kind ? { kind: s.kind } : {}),
    ...(s.inertia !== undefined ? { inertia: s.inertia } : {}),
  }));
  return {
    character: doc.character ?? '',
    bodyCount: doc.bodyCount ?? 0,
    proxies: doc.proxies ?? [],
    check: doc.check ?? [],
    strands,
    idx,
    joints,
    weights,
    mask,
  };
}

/**
 * The bone slots the hair adds after the rig's joints: the runtime's proxies, then every strand point.
 *
 * @param data The hair.
 * @returns The slot count.
 * @example
 * ```ts
 * const slots = hairSlotCount(data); // the bone table grows by this many
 * ```
 */
export function hairSlotCount(data: HairData): number {
  let points = 0;
  for (const s of data.strands) points += s.points.length / 3;
  return data.proxies.length + points;
}

/**
 * The vendored runtime's rule that the files belong to this splat (`hairMismatch`, on a row reader instead of a whole
 * centres array): the row count, and the 16 check rows' rest centres within 0.1 mm.
 *
 * @param data The hair.
 * @param count The splat's rows.
 * @param restCentre The rest centre of a row in the character's frame (x, y, z), or null past the end.
 * @returns Why the files do not fit, or null when they do.
 * @example
 * ```ts
 * const why = hairRestMismatch(data, descriptor.splatCount, (row) => centreOf(row));
 * if (why) console.warn('aosrig-splat: the hair is not used:', why);
 * ```
 */
export function hairRestMismatch(
  data: HairData,
  count: number,
  restCentre: (row: number) => readonly [number, number, number] | null,
): string | null {
  if (data.bodyCount !== count)
    return `hair.json is for ${String(data.bodyCount)} rows, the splat has ${String(count)}`;
  if (!Array.isArray(data.check) || data.check.length === 0) return 'hair.json has no check rows';
  for (const row of data.check) {
    if (!Array.isArray(row) || row.length !== 4 || !row.every(Number.isFinite))
      return 'hair.json has an invalid check row';
    const [g, x, y, z] = row as [number, number, number, number];
    if (!Number.isInteger(g) || g < 0 || g >= count)
      return `check row ${String(g)} is not in the splat`;
    const c = restCentre(g);
    if (!c) return `check row ${String(g)} is not in the splat`;
    if (!(Math.hypot(c[0] - x, c[1] - y, c[2] - z) <= REST_TOLERANCE_M))
      return `row ${String(g)} moved since the hair was built: rebuild hair_strands.py`;
  }
  const slots = hairSlotCount(data);
  for (let k = 0; k < data.joints.length; k++) {
    const slot = data.joints[k] ?? 0;
    if (slot >= slots) return `row binding names slot ${String(slot)} of ${String(slots)}`;
  }
  return null;
}

/**
 * Where a run of rows meets the hair's rows (ascending): the hair indices `k` with `start <= idx[k] < start + count`.
 *
 * @param idx The hair's rows, ascending.
 * @param start The run's first row.
 * @param count The run's rows.
 * @returns The first and one-past-last hair index in the run.
 */
function hairRange(idx: Int32Array, start: number, count: number): [number, number] {
  // binary search for the first idx >= start, then walk
  let lo = 0;
  let hi = idx.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((idx[mid] ?? 0) < start) lo = mid + 1;
    else hi = mid;
  }
  let end = lo;
  while (end < idx.length && (idx[end] ?? 0) < start + count) end++;
  return [lo, end];
}

/**
 * The hair's rows in a packed chunk (44 floats a record): the runtime's four slots, offset past the
 * rig's joints, and its weights in place of the rows' own; the face blend 0.
 *
 * @param records The chunk's records (`packGaussianChunk`).
 * @param start The chunk's first row among the character's.
 * @param count The chunk's rows.
 * @param data The hair.
 * @param jointBase The rig's joint count: slot 0 is bone `jointBase`.
 * @returns How many rows were rewritten.
 * @example
 * ```ts
 * hairRecordLanes(packed.records, start, count, hair, descriptor.jointNames.length);
 * ```
 */
export function hairRecordLanes(
  records: Float32Array,
  start: number,
  count: number,
  data: HairData,
  jointBase: number,
): number {
  const bits = new Uint32Array(records.buffer, records.byteOffset, count * RECORD_FLOATS);
  const [from, to] = hairRange(data.idx, start, count);
  for (let k = from; k < to; k++) {
    const o = ((data.idx[k] ?? 0) - start) * RECORD_FLOATS;
    for (let j = 0; j < 4; j++) {
      bits[o + RECORD_JOINT + j] = jointBase + (data.joints[k * 4 + j] ?? 0);
      records[o + RECORD_WEIGHT + j] = data.weights[k * 4 + j] ?? 0;
    }
    records[o + RECORD_FACE_BLEND] = 0;
  }
  return to - from;
}

/**
 * The same on the split layout (`packGaussianSplit`: 36 floats and 12 uints a gaussian, the chunk
 * written at `local`).
 *
 * @param out The split records.
 * @param out.floats The float lanes.
 * @param out.uints The integer lanes.
 * @param local The chunk's first gaussian in `out`.
 * @param from The chunk's first row among the character's.
 * @param count The chunk's rows.
 * @param data The hair.
 * @param jointBase The rig's joint count.
 * @returns How many rows were rewritten.
 * @example
 * ```ts
 * hairSplitLanes(out, local, from, n, hair, descriptor.jointNames.length);
 * ```
 */
export function hairSplitLanes(
  out: { floats: Float32Array; uints: Uint32Array },
  local: number,
  from: number,
  count: number,
  data: HairData,
  jointBase: number,
): number {
  const [a, b] = hairRange(data.idx, from, count);
  for (let k = a; k < b; k++) {
    const g = local + (data.idx[k] ?? 0) - from;
    const f = g * SPLIT_FLOATS;
    const u = g * SPLIT_UINTS;
    for (let j = 0; j < 4; j++) {
      out.uints[u + SPLIT_JOINT + j] = jointBase + (data.joints[k * 4 + j] ?? 0);
      out.floats[f + SPLIT_WEIGHT + j] = data.weights[k * 4 + j] ?? 0;
    }
    out.floats[f + SPLIT_FACE_BLEND] = 0;
  }
  return b - a;
}

/**
 * The rig's skin matrices (16 floats a joint, column-major, bind frame -> the sink's frame) as the
 * vendored runtime's bone matrices (12 a bone: the three rows of the 3x4).
 *
 * @param matrices The skin matrices.
 * @param joints How many to convert.
 * @param out 12 floats a joint, at least `joints` of them.
 * @returns `out`.
 * @example
 * ```ts
 * const rows = toRows12(matrices, 110, new Float32Array(110 * 12));
 * ```
 */
export function toRows12(matrices: Float32Array, joints: number, out: Float32Array): Float32Array {
  for (let b = 0; b < joints; b++) {
    const e = b * 16;
    const o = b * 12;
    out[o] = matrices[e] ?? 0;
    out[o + 1] = matrices[e + 4] ?? 0;
    out[o + 2] = matrices[e + 8] ?? 0;
    out[o + 3] = matrices[e + 12] ?? 0;
    out[o + 4] = matrices[e + 1] ?? 0;
    out[o + 5] = matrices[e + 5] ?? 0;
    out[o + 6] = matrices[e + 9] ?? 0;
    out[o + 7] = matrices[e + 13] ?? 0;
    out[o + 8] = matrices[e + 2] ?? 0;
    out[o + 9] = matrices[e + 6] ?? 0;
    out[o + 10] = matrices[e + 10] ?? 0;
    out[o + 11] = matrices[e + 14] ?? 0;
  }
  return out;
}

/**
 * The vendored runtime's slot matrices (12 a slot, the rows) written as 16-float columns into the bone table after the
 * rig's joints.
 *
 * @param mats The vendored runtime's `sim.mats`.
 * @param slots How many slots.
 * @param matrices The bone table, at least `(jointBase + slots) * 16` long.
 * @param jointBase Where the slots start (the rig's joint count).
 * @returns `matrices`.
 * @example
 * ```ts
 * fromRows12(sim.mats, slots, matrices, 110);
 * ```
 */
export function fromRows12(
  mats: Float32Array,
  slots: number,
  matrices: Float32Array,
  jointBase: number,
): Float32Array {
  for (let k = 0; k < slots; k++) {
    const o = k * 12;
    const e = (jointBase + k) * 16;
    matrices[e] = mats[o] ?? 0;
    matrices[e + 4] = mats[o + 1] ?? 0;
    matrices[e + 8] = mats[o + 2] ?? 0;
    matrices[e + 12] = mats[o + 3] ?? 0;
    matrices[e + 1] = mats[o + 4] ?? 0;
    matrices[e + 5] = mats[o + 5] ?? 0;
    matrices[e + 9] = mats[o + 6] ?? 0;
    matrices[e + 13] = mats[o + 7] ?? 0;
    matrices[e + 2] = mats[o + 8] ?? 0;
    matrices[e + 6] = mats[o + 9] ?? 0;
    matrices[e + 10] = mats[o + 10] ?? 0;
    matrices[e + 14] = mats[o + 11] ?? 0;
    matrices[e + 3] = 0;
    matrices[e + 7] = 0;
    matrices[e + 11] = 0;
    matrices[e + 15] = 1;
  }
  return matrices;
}

/**
 * A reader of a parsed ply's rest centres in the character's frame (the ply's x, y, z plus
 * `plyToCharacter`'s shift), for {@link hairRestMismatch}.
 *
 * @param ply The parsed ply (`parseGaussianPly`): its lanes, stride and bytes.
 * @param ply.count The row count.
 * @param ply.stride The bytes per row.
 * @param ply.properties The lanes in order, each with its name and byte offset.
 * @param ply.data The rows' bytes.
 * @param translation `plyToCharacter` (12 numbers, the shift at 3, 7 and 11).
 * @returns The row's centre, or null past the end.
 * @example
 * ```ts
 * const centreOf = plyRestCentre(ply, descriptor.plyToCharacter);
 * console.log(centreOf(0));
 * ```
 */
export function plyRestCentre(
  ply: { count: number; stride: number; properties: Map<string, number>; data: DataView },
  translation: readonly number[],
): (row: number) => readonly [number, number, number] | null {
  const lane = (name: string): number => {
    const at = ply.properties.get(name);
    if (at === undefined) throw new Error(`aosrig-splat: missing PLY ${name}`);
    return at * 4;
  };
  const x = lane('x');
  const y = lane('y');
  const z = lane('z');
  const tx = translation[3] ?? 0;
  const ty = translation[7] ?? 0;
  const tz = translation[11] ?? 0;
  return (row) => {
    if (row < 0 || row >= ply.count) return null;
    const base = row * ply.stride;
    return [
      ply.data.getFloat32(base + x, true) + tx,
      ply.data.getFloat32(base + y, true) + ty,
      ply.data.getFloat32(base + z, true) + tz,
    ];
  };
}

/** The hair on a character, as a host reads it (`runtime.hair`). */
export interface AosrigHairState {
  /** The guide strands. */
  readonly strands: number;
  /** The bone slots after the rig's joints (the runtime's proxies and every strand point). */
  readonly slots: number;
  /** The rows riding the strands. */
  readonly rows: number;
  /** The sim's wall time last frame, ms (0 before the first frame). */
  readonly ms: number;
  /** The frames simulated so far. */
  readonly frames: number;
  /** After a teleport or a pose jump: the strands snap to their rest targets on the next frame. */
  reset(): void;
  /**
   * Live tuning (`HAIR_DEFAULTS` are the hair runtime's chosen settings); `bodyCollide` stays 0 until the clean
   * body lands.
   *
   * @param params The settings to change.
   */
  setParams(params: Partial<HairParams>): void;
}

/** The runtime's side of the hair: fed each frame, read by the host as {@link AosrigHairState}. */
export interface HairRuntime extends AosrigHairState {
  /**
   * One frame: the sim advanced by `dt` against the rig's fresh skin matrices, its slots written
   * into the bone table after the rig's joints. The first call records the rest against these
   * matrices (the rig at its bind pose, as the hair runtime's page does at load).
   *
   * @param dt The frame's time step, s.
   * @param matrices The bone table: the rig's `jointBase` skin matrices written, the slots to write.
   */
  update(dt: number, matrices: Float32Array): void;
  /** Let the sim go. */
  dispose(): void;
}

/**
 * The hair runtime for one character.
 *
 * @param data The hair, checked against the splat already.
 * @param jointBase The rig's joint count: the slots start there.
 * @param params Settings to change from `HAIR_DEFAULTS` (none: the defaults).
 * @returns The runtime.
 * @example
 * ```ts
 * const hair = createHairRuntime(data, descriptor.jointNames.length);
 * // each frame, after the rig's skin matrices are written and before the bone table is uploaded:
 * hair.update(dt, matrices);
 * ```
 */
export function createHairRuntime(
  data: HairData,
  jointBase: number,
  params: Partial<HairParams> = {},
): HairRuntime {
  const slots = hairSlotCount(data);
  let binding: HairData | null = data;
  let rows12 = new Float32Array(jointBase * 12);
  let sim: HairSim | null = null;
  let frames = 0;
  let disposed = false;
  const settings: Partial<HairParams> = { ...params };
  const dtMax = 0.1;
  return {
    strands: data.strands.length,
    slots,
    rows: data.idx.length,
    get ms() {
      return sim?.ms ?? 0;
    },
    get frames() {
      return frames;
    },
    reset() {
      if (disposed) return;
      sim?.reset();
    },
    setParams(p) {
      if (disposed) return;
      Object.assign(settings, p);
      sim?.setParams(p);
    },
    update(dt, matrices) {
      if (disposed || !binding) return;
      toRows12(matrices, jointBase, rows12);
      // The vendored sim keeps the array it was given and reads it on every update: the same one, refreshed.
      sim ??= new HairSim({
        data: binding,
        boneMats: rows12,
        skin: () => null,
        cloths: [],
        params: { ...HAIR_DEFAULTS, ...settings },
      });
      sim.advance(Number.isFinite(dt) ? Math.min(dtMax, Math.max(0, dt)) : 0);
      sim.update(rows12);
      fromRows12(sim.mats, slots, matrices, jointBase);
      frames++;
    },
    dispose() {
      disposed = true;
      sim = null;
      binding = null;
      rows12 = new Float32Array(0);
    },
  };
}
