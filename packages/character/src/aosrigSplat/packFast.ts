// The gaussians and their bindings packed into the 44-float records the deformation reads. Each property's byte
// offset is found once rather than once per splat per field, and no field name is built per splat: a 459k-splat
// export with 45 harmonics packs in about 0.2 s of main-thread work instead of about 2 s. `packFast.test.ts` checks it
// bit for bit against a packer written field by field, by name.

import type { GaussianPly } from './format.js';

const C0 = 0.28209479177387814;
const FLOAT_MAX = 3.4028234663852886e38;

/** Levels a side of a harmonic's byte on the card: 127 is zero, 0 and 254 its step's ends (as the studio packs). */
export const SH_LEVELS = 127;

/**
 * Words a gaussian's harmonics take on the card: a byte each, four to a word, each gaussian's first on a word of its
 * own (so the deformation reads each word once and takes its four bytes).
 *
 * @param shCount Harmonics a gaussian.
 * @returns Words a gaussian.
 * @example
 * ```ts
 * const bytes = count * harmonicWords(45) * 4; // 48 bytes a gaussian
 * ```
 */
export function harmonicWords(shCount: number): number {
  return Math.ceil(shCount / 4);
}

/**
 * Each harmonic's step on the card, for {@link packGaussianSplit}: its largest magnitude over every file's gaussians,
 * over {@link SH_LEVELS} levels (`shCount` steps, channel-major, a narrower file's widened as the split layout widens
 * it; 0 for a harmonic that is zero everywhere). A package the studio packed brought each harmonic at 8 bits over
 * [-m, m] in 127 steps a side, m the export's largest (`engine_pack.py`), so its largest decoded value is m and this
 * step is the packed file's own: the byte the card keeps is the byte that came down. A plain PLY's harmonics are
 * quantised to the same 8 bits the studio's packer gives every published character.
 *
 * @param plys The character's files: its points, then its corrections' new points.
 * @param shCount Harmonics a gaussian on the card (the widest file's).
 * @param pause Awaited between slices of rows, when given.
 * @returns The steps.
 * @example
 * ```ts
 * const steps = await harmonicSteps([ply], ply.shCount);
 * ```
 */
export async function harmonicSteps(
  plys: readonly GaussianPly[],
  shCount: number,
  pause?: () => Promise<void>,
): Promise<Float32Array> {
  const largest = new Float64Array(shCount);
  const perChannel = shCount / 3;
  for (const ply of plys) {
    const K = ply.shCount;
    if (K === 0) continue;
    if (K > shCount) throw new Error('aosrig-splat: a file brings more harmonics than allocated');
    const pc = K / 3;
    const rest = Array.from({ length: K }, (_, k) => {
      const lane = ply.properties.get(`f_rest_${String(k)}`);
      if (lane === undefined) throw new Error(`missing PLY f_rest_${String(k)}`);
      return lane * 4;
    });
    const into = rest.map((_, k) =>
      K === shCount ? k : Math.floor(k / pc) * perChannel + (k % pc),
    );
    const { data, stride, count } = ply;
    for (let from = 0; from < count; from += 16384) {
      const to = Math.min(count, from + 16384);
      for (let i = from; i < to; i++) {
        const base = i * stride;
        for (let k = 0; k < K; k++) {
          const value = Math.abs(data.getFloat32(base + rest[k], true));
          if (value > largest[into[k]]) largest[into[k]] = value;
        }
      }
      if (pause && to < count) await pause();
    }
  }
  const steps = new Float32Array(shCount);
  for (let c = 0; c < shCount; c++)
    steps[c] = Number.isFinite(largest[c]) ? largest[c] / SH_LEVELS : 0;
  return steps;
}

/**
 * One harmonic as the card's byte: `127 + round(value / step)`, held to [0, 254] (`(byte - 127) * step` reads it
 * back). A zero step (a harmonic that is zero everywhere) gives 127.
 *
 * @param value The harmonic.
 * @param step Its step (`harmonicSteps`).
 * @returns The byte.
 * @example
 * ```ts
 * shBytes[i] = harmonicByte(value, steps[c]);
 * ```
 */
export function harmonicByte(value: number, step: number): number {
  if (!(step > 0)) return SH_LEVELS;
  const q = Math.round(value / step);
  return SH_LEVELS + (q < -SH_LEVELS ? -SH_LEVELS : q > SH_LEVELS ? SH_LEVELS : q);
}

/**
 * Pack original Gaussians and their bindings into one compute-friendly chunk.
 *
 * @param ply The parsed PLY.
 * @param bindings The parsed bindings (28 lanes a splat).
 * @param translation `plyToCharacter`.
 * @param start First splat.
 * @param count How many.
 * @returns The records (44 floats a splat), the harmonics and their count per splat.
 */
export function packGaussianChunk(
  ply: GaussianPly,
  bindings: Float32Array,
  translation: number[],
  start: number,
  count: number,
): { records: Float32Array; sh: Float32Array; shCount: number } {
  const records = new Float32Array(count * 44),
    sh = new Float32Array(Math.max(1, count * ply.shCount));
  const at = (name: string): number => {
    const lane = ply.properties.get(name);
    if (lane === undefined) throw new Error(`missing PLY ${name}`);
    return lane * 4;
  };
  const X = at('x'),
    Y = at('y'),
    Z = at('z'),
    R0 = at('rot_0'),
    R1 = at('rot_1'),
    R2 = at('rot_2'),
    R3 = at('rot_3'),
    S0 = at('scale_0'),
    S1 = at('scale_1'),
    S2 = at('scale_2'),
    D0 = at('f_dc_0'),
    D1 = at('f_dc_1'),
    D2 = at('f_dc_2'),
    O = at('opacity');
  const K = ply.shCount;
  const rest = Array.from({ length: K }, (_, k) => at(`f_rest_${String(k)}`));
  const data = ply.data,
    stride = ply.stride;
  const tx = translation[3],
    ty = translation[7],
    tz = translation[11];
  const read = (base: number, lane: number, name: string): number => {
    const value = data.getFloat32(base + lane, true);
    if (!Number.isFinite(value)) throw new Error(`aosrig-splat: nonfinite PLY ${name}`);
    return value;
  };
  let hasSh = false;
  for (let n = 0; n < count; n++) {
    const i = start + n,
      o = n * 44,
      base = i * stride;
    records[o] = read(base, X, 'x') + tx;
    records[o + 1] = read(base, Y, 'y') + ty;
    records[o + 2] = read(base, Z, 'z') + tz;
    records[o + 3] = 1;
    let w = read(base, R0, 'rot_0'),
      x = read(base, R1, 'rot_1'),
      y = read(base, R2, 'rot_2'),
      z = read(base, R3, 'rot_3');
    const length = Math.hypot(w, x, y, z);
    if (length < 1e-12) throw new Error('aosrig-splat: zero PLY quaternion');
    w /= length;
    x /= length;
    y /= length;
    z /= length;
    const r0 = 1 - 2 * (y * y + z * z),
      r1 = 2 * (x * y - z * w),
      r2 = 2 * (x * z + y * w),
      r3 = 2 * (x * y + z * w),
      r4 = 1 - 2 * (x * x + z * z),
      r5 = 2 * (y * z - x * w),
      r6 = 2 * (x * z - y * w),
      r7 = 2 * (y * z + x * w),
      r8 = 1 - 2 * (x * x + y * y);
    const s0 = Math.exp(2 * read(base, S0, 'scale_0')),
      s1 = Math.exp(2 * read(base, S1, 'scale_1')),
      s2 = Math.exp(2 * read(base, S2, 'scale_2'));
    if (
      !Number.isFinite(s0) ||
      s0 <= 0 ||
      s0 > FLOAT_MAX ||
      !Number.isFinite(s1) ||
      s1 <= 0 ||
      s1 > FLOAT_MAX ||
      !Number.isFinite(s2) ||
      s2 <= 0 ||
      s2 > FLOAT_MAX
    )
      throw new Error('aosrig-splat: invalid Gaussian scale');
    records[o + 4] = r0 * s0 * r0 + r1 * s1 * r1 + r2 * s2 * r2;
    records[o + 5] = r0 * s0 * r3 + r1 * s1 * r4 + r2 * s2 * r5;
    records[o + 6] = r0 * s0 * r6 + r1 * s1 * r7 + r2 * s2 * r8;
    records[o + 7] = r3 * s0 * r3 + r4 * s1 * r4 + r5 * s2 * r5;
    records[o + 8] = r3 * s0 * r6 + r4 * s1 * r7 + r5 * s2 * r8;
    records[o + 9] = r6 * s0 * r6 + r7 * s1 * r7 + r8 * s2 * r8;
    records[o + 12] = 0.5 + C0 * read(base, D0, 'f_dc_0');
    records[o + 13] = 0.5 + C0 * read(base, D1, 'f_dc_1');
    records[o + 14] = 0.5 + C0 * read(base, D2, 'f_dc_2');
    records[o + 15] = 1 / (1 + Math.exp(-read(base, O, 'opacity')));
    records.set(bindings.subarray(i * 28, i * 28 + 28), o + 16);
    const shAt = n * K;
    for (let k = 0; k < K; k++) {
      const value = data.getFloat32(base + rest[k], true);
      if (!Number.isFinite(value))
        throw new Error(`aosrig-splat: nonfinite PLY f_rest_${String(k)}`);
      sh[shAt + k] = value;
      if (value !== 0) hasSh = true;
    }
  }
  return { records, sh: hasSh ? sh : new Float32Array(1), shCount: hasSh ? K : 0 };
}

/** Floats a gaussian takes in the float half of the split layout (`BOUND_FLOAT_VEC4S` vec4s). */
const SPLIT_FLOATS = 36;
/** Integers a gaussian takes in the integer half of the split layout (`BOUND_UINT_VEC4S` uvec4s). */
const SPLIT_UINTS = 12;

/**
 * Pack gaussians and their bindings straight into the TSL deformation's split layout (nine `vec4`s of floats and
 * three `uvec4`s of integers a gaussian, as `splitBoundRecords` makes from `packGaussianChunk`'s records), and their
 * harmonics into the chunk's bytes, one a harmonic on its step (`harmonicByte`): the records the same numbers bit for
 * bit, without the 44-float records in between and the second pass over them (0.29 s of the page thread over
 * Millennial's seven). The lanes the corrections and the closed mouth write (`ownLanes`, `hiddenLanes`, in their split
 * forms) are left as packed: 0 or the bindings'.
 *
 * @param ply The parsed PLY.
 * @param bindings The parsed bindings (28 lanes a splat).
 * @param translation `plyToCharacter`.
 * @param start First splat.
 * @param count How many.
 * @param out The chunk's arrays: `floats`, `uints`, `sh`, and the character's `shSteps`.
 * @param out.floats 36 floats a gaussian.
 * @param out.uints 12 integers a gaussian.
 * @param out.sh `shCount` bytes a gaussian, the harmonics on their steps.
 * @param out.shSteps Each harmonic's step (`harmonicSteps`), `shCount` of them.
 * @param at The first gaussian of `out` to write.
 * @param shCount Harmonics a gaussian (the widest file's); a narrower PLY's are widened channel by channel.
 * @returns Nothing; `out` is written.
 */
export function packGaussianSplit(
  ply: GaussianPly,
  bindings: Float32Array,
  translation: number[],
  start: number,
  count: number,
  out: { floats: Float32Array; uints: Uint32Array; sh: Uint8Array; shSteps: Float32Array },
  at: number,
  shCount: number,
): void {
  packSplitRange(packRangeOf(ply, bindings, translation, start, count, out, at, shCount));
}

/** The numbers `packSplitRange` reads from this module, handed in so a worker runs the same function. */
export const PACK_CONSTANTS = {
  C0,
  FLOAT_MAX,
  SH_LEVELS,
  SPLIT_FLOATS,
  SPLIT_UINTS,
} as const;

/** One range of gaussians to pack (`packSplitRange`): plain data and typed arrays, so a worker can be handed it. */
export interface PackRange {
  /** The PLY's rows, `stride` bytes a row, from row `rowsAt` (the whole PLY: 0). */
  readonly data: DataView;
  readonly stride: number;
  readonly rowsAt: number;
  /** Byte offsets in a row: x y z, rot 0-3, scale 0-2, f_dc 0-2, opacity, then each f_rest. */
  readonly lanes: readonly number[];
  readonly rest: readonly number[];
  /** Where harmonic k of the PLY goes among the gaussian's `shCount`. */
  readonly into: readonly number[];
  /** The bindings, 28 lanes a gaussian, from gaussian `bindingsAt`. */
  readonly bindings: Float32Array;
  readonly bindingsAt: number;
  readonly tx: number;
  readonly ty: number;
  readonly tz: number;
  /** The first gaussian among the character's, and how many. */
  readonly start: number;
  readonly count: number;
  readonly floats: Float32Array;
  readonly uints: Uint32Array;
  readonly sh: Uint8Array;
  readonly shSteps: Float32Array;
  /** The first gaussian of the arrays to write. */
  readonly at: number;
  /** Bytes of harmonics a gaussian. */
  readonly shStride: number;
  readonly c: typeof PACK_CONSTANTS;
}

/**
 * `packGaussianSplit`'s range as plain data.
 *
 * @param ply As `packGaussianSplit`.
 * @param bindings As `packGaussianSplit`.
 * @param translation As `packGaussianSplit`.
 * @param start As `packGaussianSplit`.
 * @param count As `packGaussianSplit`.
 * @param out As `packGaussianSplit`.
 * @param at As `packGaussianSplit`.
 * @param shCount As `packGaussianSplit`.
 * @returns The range.
 */
export function packRangeOf(
  ply: GaussianPly,
  bindings: Float32Array,
  translation: number[],
  start: number,
  count: number,
  out: { floats: Float32Array; uints: Uint32Array; sh: Uint8Array; shSteps: Float32Array },
  at: number,
  shCount: number,
): PackRange {
  const lane = (name: string): number => {
    const value = ply.properties.get(name);
    if (value === undefined) throw new Error(`missing PLY ${name}`);
    return value * 4;
  };
  const lanes = [
    'x',
    'y',
    'z',
    'rot_0',
    'rot_1',
    'rot_2',
    'rot_3',
    'scale_0',
    'scale_1',
    'scale_2',
    'f_dc_0',
    'f_dc_1',
    'f_dc_2',
    'opacity',
  ].map(lane);
  const K = ply.shCount;
  if (K > shCount) throw new Error('aosrig-splat: a chunk brings more harmonics than allocated');
  const rest = Array.from({ length: K }, (_, k) => lane(`f_rest_${String(k)}`));
  // where harmonic k of the PLY goes among the gaussian's `shCount` (channel-major, widened when narrower)
  const pc = K / 3,
    perChannel = shCount / 3;
  const into = rest.map((_, k) => (K === shCount ? k : Math.floor(k / pc) * perChannel + (k % pc)));
  return {
    data: ply.data,
    stride: ply.stride,
    rowsAt: 0,
    lanes,
    rest,
    into,
    bindings,
    bindingsAt: 0,
    tx: translation[3],
    ty: translation[7],
    tz: translation[11],
    start,
    count,
    floats: out.floats,
    uints: out.uints,
    sh: out.sh,
    shSteps: out.shSteps,
    at,
    // a gaussian's harmonic bytes, from a word of their own
    shStride: harmonicWords(shCount) * 4,
    c: PACK_CONSTANTS,
  };
}

/**
 * Pack a range of gaussians and their bindings into the split layout: `packGaussianSplit`'s loop, every name it
 * reads its own or `j`'s (no name of this module or another inside it), so a worker runs this very function
 * (packWorker.ts) on its own range of a character, beside the others.
 *
 * @param j The range.
 * @returns Nothing; `j`'s arrays are written.
 */
export function packSplitRange(j: PackRange): void {
  const { floats, uints, sh, shSteps, bindings, data, stride, rest, into, c } = j;
  const bits = new Uint32Array(bindings.buffer, bindings.byteOffset, bindings.length);
  const [X, Y, Z, R0, R1, R2, R3, S0, S1, S2, D0, D1, D2, O] = j.lanes;
  const K = rest.length;
  const read = (base: number, offset: number, name: string): number => {
    const value = data.getFloat32(base + offset, true);
    if (!Number.isFinite(value)) throw new Error(`aosrig-splat: nonfinite PLY ${name}`);
    return value;
  };
  for (let n = 0; n < j.count; n++) {
    const i = j.start + n,
      f = (j.at + n) * c.SPLIT_FLOATS,
      u = (j.at + n) * c.SPLIT_UINTS,
      b = (i - j.bindingsAt) * 28,
      base = (i - j.rowsAt) * stride;
    floats[f] = read(base, X, 'x') + j.tx;
    floats[f + 1] = read(base, Y, 'y') + j.ty;
    floats[f + 2] = read(base, Z, 'z') + j.tz;
    floats[f + 3] = 1;
    let w = read(base, R0, 'rot_0'),
      x = read(base, R1, 'rot_1'),
      y = read(base, R2, 'rot_2'),
      z = read(base, R3, 'rot_3');
    const length = Math.hypot(w, x, y, z);
    if (length < 1e-12) throw new Error('aosrig-splat: zero PLY quaternion');
    w /= length;
    x /= length;
    y /= length;
    z /= length;
    const r0 = 1 - 2 * (y * y + z * z),
      r1 = 2 * (x * y - z * w),
      r2 = 2 * (x * z + y * w),
      r3 = 2 * (x * y + z * w),
      r4 = 1 - 2 * (x * x + z * z),
      r5 = 2 * (y * z - x * w),
      r6 = 2 * (x * z - y * w),
      r7 = 2 * (y * z + x * w),
      r8 = 1 - 2 * (x * x + y * y);
    const s0 = Math.exp(2 * read(base, S0, 'scale_0')),
      s1 = Math.exp(2 * read(base, S1, 'scale_1')),
      s2 = Math.exp(2 * read(base, S2, 'scale_2'));
    if (
      !Number.isFinite(s0) ||
      s0 <= 0 ||
      s0 > c.FLOAT_MAX ||
      !Number.isFinite(s1) ||
      s1 <= 0 ||
      s1 > c.FLOAT_MAX ||
      !Number.isFinite(s2) ||
      s2 <= 0 ||
      s2 > c.FLOAT_MAX
    )
      throw new Error('aosrig-splat: invalid Gaussian scale');
    floats[f + 4] = r0 * s0 * r0 + r1 * s1 * r1 + r2 * s2 * r2;
    floats[f + 5] = r0 * s0 * r3 + r1 * s1 * r4 + r2 * s2 * r5;
    floats[f + 6] = r0 * s0 * r6 + r1 * s1 * r7 + r2 * s2 * r8;
    floats[f + 7] = r3 * s0 * r3 + r4 * s1 * r4 + r5 * s2 * r5;
    floats[f + 8] = r3 * s0 * r6 + r4 * s1 * r7 + r5 * s2 * r8;
    floats[f + 9] = r6 * s0 * r6 + r7 * s1 * r7 + r8 * s2 * r8;
    floats[f + 10] = 0;
    floats[f + 11] = 0;
    floats[f + 12] = 0.5 + c.C0 * read(base, D0, 'f_dc_0');
    floats[f + 13] = 0.5 + c.C0 * read(base, D1, 'f_dc_1');
    floats[f + 14] = 0.5 + c.C0 * read(base, D2, 'f_dc_2');
    floats[f + 15] = 1 / (1 + Math.exp(-read(base, O, 'opacity')));
    // the bindings' 28 lanes (record lanes 16 to 43), each to its place in the split layout (splitBoundRecords)
    uints[u] = bits[b];
    uints[u + 1] = bits[b + 1];
    uints[u + 2] = bits[b + 2];
    uints[u + 3] = bits[b + 3];
    floats[f + 16] = bindings[b + 4];
    floats[f + 17] = bindings[b + 5];
    floats[f + 18] = bindings[b + 6];
    floats[f + 19] = bindings[b + 7];
    uints[u + 4] = bits[b + 8];
    uints[u + 5] = bits[b + 9];
    uints[u + 6] = bits[b + 10];
    floats[f + 23] = bindings[b + 11];
    floats[f + 20] = bindings[b + 12];
    floats[f + 21] = bindings[b + 13];
    floats[f + 22] = bindings[b + 14];
    uints[u + 7] = bits[b + 15];
    floats[f + 24] = bindings[b + 16];
    floats[f + 25] = bindings[b + 17];
    floats[f + 26] = bindings[b + 18];
    floats[f + 27] = 0;
    uints[u + 8] = bits[b + 19];
    floats[f + 28] = bindings[b + 20];
    floats[f + 29] = bindings[b + 21];
    floats[f + 30] = bindings[b + 22];
    floats[f + 31] = 0;
    uints[u + 9] = bits[b + 23];
    floats[f + 32] = bindings[b + 24];
    floats[f + 33] = bindings[b + 25];
    floats[f + 34] = bindings[b + 26];
    floats[f + 35] = 0;
    uints[u + 10] = bits[b + 27];
    uints[u + 11] = 0;
    const s = (j.at + n) * j.shStride;
    for (let k = 0; k < K; k++) {
      const value = data.getFloat32(base + rest[k], true);
      if (!Number.isFinite(value))
        throw new Error(`aosrig-splat: nonfinite PLY f_rest_${String(k)}`);
      // harmonicByte, inline (no other function inside this one)
      const step = shSteps[into[k]];
      if (!(step > 0)) sh[s + into[k]] = c.SH_LEVELS;
      else {
        const q = Math.round(value / step);
        sh[s + into[k]] =
          c.SH_LEVELS + (q < -c.SH_LEVELS ? -c.SH_LEVELS : q > c.SH_LEVELS ? c.SH_LEVELS : q);
      }
    }
  }
}
