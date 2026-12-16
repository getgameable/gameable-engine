/**
 * The lip seam and the body contact shadow of a video-trained (texel) character, as its trainer
 * shades them every pose (video_skin_splat: vss.lip_seam, vss.contact_seam) and its own viewer
 * draws them (vss/web/viewer.js: the pose pass, the donors' mix in the projection). The trainer
 * saves every point's colour as its plain albedo and writes the rule into the binding as the
 * block SHD1; the studio's packer carries the block into the package's `bindings.bin`, after the
 * 112-byte records, with the vertex ids translated to the engine's head and the rest gaps
 * measured in the engine's own frame (engine_package.py, texel_shade.py). The deformation
 * (`bound_splat.wgsl`, `boundSplatNode.ts`, `webglSkinNodes.ts`) applies it every frame; a package
 * without the blocks draws as before.
 *
 * The lip band is the file's rows `[0, nSeam)`: the points that touch the other lip at rest and
 * the skin at the mouth's corners. Each row's closure is `w = 1 - smoothstep((gap - rest) / fade)`,
 * `gap` its distance now (mm) to the other lip's nearest vertex (a corner's to the farther lip),
 * `rest` the same at rest, `fade` 2.5 mm; times `1 - opening` on its half of the face (the corners'
 * crease fades as the mouth opens). Its colour is `(1 - k w) (w own + (1 - w) donors)`: the trained
 * look at rest (w = 1), the clean lip beside the band once open (w = 0), `k` the darkness the
 * trainer learned, `own` the view-dependent colour clamped to 0..1, `donors` the mean colour of the
 * lip just outside the band.
 *
 * A contact row (`[contactStart, contactStart + nContact)`: the inner arm and the torso, the inner
 * thighs, the chin and the neck) darkens by `1 - k wc`, `wc = 1 - smoothstep((gap - rest) / fade)`
 * from the gap to the nearest of its candidate cage vertices (skinned by the character's bones every
 * frame), and when its rest facing measure `s0` is at or over `s0Min`, `min(wc, (face / s0)^2)`,
 * `face = sum max(0, n . d / r) exp(-r mm / fade)` over the candidates, `n` the row's rest normal
 * turned by its skin.
 *
 * The mouth's opening per half (OPN1): over the upper lip's inner-edge vertices of that half, the 90th
 * percentile of (the nearest lower-edge vertex's distance - its rest), smoothstepped from `from` to
 * `to` mm; a per-frame number the runtime works out on the CPU from those few vertices, as the
 * viewer's server does.
 *
 * The blocks, after the records (little-endian; `NONE` is 0xFFFFFFFF):
 *
 *     "SHD1" u32 nSeam, contactStart, nContact, nLip0, nLip1, candPerRow; f32 s0Min
 *            nSeam x 9 f32: side (0 upper, 1 lower, 2 a corner), rest mm, k, fade mm, half (-1, 1), has donors, donor r g b
 *            (nLip0 + nLip1) u32: the upper lip's head vertices, then the lower lip's
 *            nContact x 4 f32: rest mm, k, fade mm, s0
 *            nContact x candPerRow u32: candidates into CAG1, NONE for none
 *     "OPN1" u32 nUp, nLow; f32 from mm, to mm; nUp u32 head vertices; nUp f32 rest mm; nUp f32 half; nLow u32   (optional)
 *     "CAG1" u32 nCage; nCage x (f32 x y z; u32 head vertex or NONE; u32 j0 j1 j2 j3; f32 w0 w1 w2 w3)      (with contact rows)
 *     "CNR1" nContact x 3 f32: the contact rows' rest normals                                               (with contact rows)
 */

import type { AosRigPack } from '../rig/gnm/gnmPack.js';

export const SHADE_MAGIC = 'SHD1';
export const OPEN_MAGIC = 'OPN1';
export const CAGE_MAGIC = 'CAG1';
export const NORMALS_MAGIC = 'CNR1';
/** No vertex, no candidate. */
export const NONE = 0xffffffff;
/** Floats a seam row holds in the file. */
export const SEAM_FLOATS = 9;
/** Floats a contact row holds in the file. */
export const CONTACT_FLOATS = 4;
/** Words a cage vertex holds. */
export const CAGE_WORDS = 12;
/** Words a seam row takes in the GPU tables (three vec4). */
export const SEAM_WORDS = 12;
/** Words a contact row takes in the GPU tables (two vec4). */
export const CONTACT_WORDS = 8;

/** The lips' inner edges for the mouth's opening (OPN1). */
export interface LipShadeOpening {
  /** The upper lip's inner-edge head vertices, their rest gap (mm) and their half of the face (-1, 1). */
  readonly up: Uint32Array;
  readonly rest: Float32Array;
  readonly half: Float32Array;
  /** The lower lip's inner-edge head vertices. */
  readonly low: Uint32Array;
  /** The opening's smoothstep, mm. */
  readonly from: number;
  readonly to: number;
}

/** The cage vertices the contact rows measure against (CAG1). */
export interface LipShadeCage {
  readonly count: number;
  /** xyz a vertex, the character's frame at rest. */
  readonly position: Float32Array;
  /** The head vertex it is, or `NONE`: then it takes the expressed head's place before the bones. */
  readonly headVertex: Uint32Array;
  /** Four joints and four weights a vertex. */
  readonly joints: Uint32Array;
  readonly weights: Float32Array;
}

/** The blocks, parsed. */
export interface LipShade {
  readonly nSeam: number;
  readonly contactStart: number;
  readonly nContact: number;
  readonly nLip0: number;
  readonly nLip1: number;
  readonly candPerRow: number;
  readonly s0Min: number;
  /** `SEAM_FLOATS` a seam row. */
  readonly seam: Float32Array;
  /** The upper lip's head vertices, then the lower lip's. */
  readonly lips: Uint32Array;
  /** `CONTACT_FLOATS` a contact row. */
  readonly contact: Float32Array;
  /** `candPerRow` a contact row, into `cage`; `NONE` for none. */
  readonly cand: Uint32Array;
  /** xyz a contact row: its rest normal. */
  readonly normals: Float32Array;
  readonly cage: LipShadeCage;
  readonly open: LipShadeOpening | null;
  /** The rows the rule touches end before this: `max(nSeam, contactStart + nContact)`. */
  readonly rowsEnd: number;
}

/** What a parse checks the blocks against. */
export interface LipShadeBounds {
  readonly splatCount: number;
  readonly headVertexCount: number;
  readonly jointNames: readonly string[];
}

const bad = (what: string): never => {
  throw new Error(`aosrig-splat: the lip shade ${what}`);
};

const finite = (x: number): boolean => Number.isFinite(x);

/**
 * Parse the blocks after the binding records: SHD1, then OPN1, CAG1 and CNR1 as the file has them.
 *
 * @param bytes The file.
 * @param at Where the blocks start (the end of the records).
 * @param d What to check them against.
 * @returns The blocks, or null when nothing follows the records.
 * @throws {Error} On a block that is cut short, names what the character does not have, or holds a number out of
 *   its range; on bytes after the records that are not these blocks.
 */
export function parseLipShade(bytes: Uint8Array, at: number, d: LipShadeBounds): LipShade | null {
  const steps = shadeSteps(bytes, at, d);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/**
 * {@link parseLipShade}, the page given back between blocks of its rows (`pause`): a video-trained character's lip
 * shade is megabytes (Tyrone's: 8.45 MB after his records, 37 to 80 ms in one block).
 *
 * @param bytes The file.
 * @param at Where the blocks start (the end of the records).
 * @param d What to check them against.
 * @param pause Awaited between blocks.
 * @returns The blocks, or null when nothing follows the records.
 */
export async function parseLipShadeSliced(
  bytes: Uint8Array,
  at: number,
  d: LipShadeBounds,
  pause: () => Promise<void>,
): Promise<LipShade | null> {
  const steps = shadeSteps(bytes, at, d);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    await pause();
  }
}

/** Rows between pauses in the sliced reading: well under a frame. */
const SHADE_STEP = 8192;

function* shadeSteps(
  bytes: Uint8Array,
  at: number,
  d: LipShadeBounds,
): Generator<void, LipShade | null> {
  if (at >= bytes.length) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let o = at;
  const magic = (): string =>
    o + 4 <= bytes.length ? String.fromCharCode(...bytes.subarray(o, o + 4)) : '';
  const u32 = (): number => {
    if (o + 4 > bytes.length) bad('is cut short');
    const v = view.getUint32(o, true);
    o += 4;
    return v;
  };
  const f32 = (): number => {
    if (o + 4 > bytes.length) bad('is cut short');
    const v = view.getFloat32(o, true);
    o += 4;
    if (!finite(v)) bad('holds a number that is not finite');
    return v;
  };
  function* floats(n: number): Generator<void, Float32Array> {
    if (o + n * 4 > bytes.length) bad('is cut short');
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (i % SHADE_STEP === 0) yield;
      out[i] = view.getFloat32(o + i * 4, true);
      if (!finite(out[i])) bad('holds a number that is not finite');
    }
    o += n * 4;
    return out;
  }
  function* uints(n: number): Generator<void, Uint32Array> {
    if (o + n * 4 > bytes.length) bad('is cut short');
    const out = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      if (i % SHADE_STEP === 0) yield;
      out[i] = view.getUint32(o + i * 4, true);
    }
    o += n * 4;
    return out;
  }
  if (magic() !== SHADE_MAGIC) bad('block is not what follows the records');
  o += 4;
  const nSeam = u32(),
    contactStart = u32(),
    nContact = u32(),
    nLip0 = u32(),
    nLip1 = u32(),
    candPerRow = u32();
  const s0Min = f32();
  const N = d.splatCount,
    V = d.headVertexCount,
    J = d.jointNames.length;
  if (nSeam > N || contactStart > N || nContact > N - contactStart)
    bad('names rows the character does not have');
  if (nContact > 0 && candPerRow === 0) bad('has contact rows without candidates');
  if (s0Min < 0) bad('has a facing floor under zero');
  const seam = yield* floats(nSeam * SEAM_FLOATS);
  for (let i = 0; i < nSeam; i++) {
    if (i % SHADE_STEP === 0) yield;
    const s = i * SEAM_FLOATS;
    const side = seam[s],
      rest = seam[s + 1],
      k = seam[s + 2],
      fade = seam[s + 3],
      half = seam[s + 4],
      donors = seam[s + 5];
    if (
      (side !== 0 && side !== 1 && side !== 2) ||
      rest < 0 ||
      k < 0 ||
      k > 1 ||
      !(fade > 0) ||
      (half !== -1 && half !== 0 && half !== 1) ||
      (donors !== 0 && donors !== 1) ||
      seam[s + 6] < 0 ||
      seam[s + 6] > 1 ||
      seam[s + 7] < 0 ||
      seam[s + 7] > 1 ||
      seam[s + 8] < 0 ||
      seam[s + 8] > 1
    )
      bad('has a seam row out of its range');
  }
  const lips = yield* uints(nLip0 + nLip1);
  for (const v of lips) if (v >= V) bad('names a lip vertex the head does not have');
  if (nSeam > 0 && (nLip0 === 0 || nLip1 === 0)) bad('has a lip band without the lips');
  const contact = yield* floats(nContact * CONTACT_FLOATS);
  for (let j = 0; j < nContact; j++) {
    if (j % SHADE_STEP === 0) yield;
    const c = j * CONTACT_FLOATS;
    if (
      contact[c] < 0 ||
      contact[c + 1] < 0 ||
      contact[c + 1] > 1 ||
      !(contact[c + 2] > 0) ||
      contact[c + 3] < 0
    )
      bad('has a contact row out of its range');
  }
  const cand = yield* uints(nContact * candPerRow);
  let open: LipShadeOpening | null = null;
  if (magic() === OPEN_MAGIC) {
    o += 4;
    const nUp = u32(),
      nLow = u32();
    const from = f32(),
      to = f32();
    if (!(to > from) || from < 0) bad('has an opening that does not grow');
    const up = yield* uints(nUp);
    const rest = yield* floats(nUp);
    const half = yield* floats(nUp);
    const low = yield* uints(nLow);
    for (const v of up) if (v >= V) bad('names an opening vertex the head does not have');
    for (const v of low) if (v >= V) bad('names an opening vertex the head does not have');
    for (let i = 0; i < nUp; i++)
      if (rest[i] < 0 || (half[i] !== -1 && half[i] !== 0 && half[i] !== 1))
        bad('has an opening row out of its range');
    open = { up, rest, half, low, from, to };
  }
  let cage: LipShadeCage = {
    count: 0,
    position: new Float32Array(0),
    headVertex: new Uint32Array(0),
    joints: new Uint32Array(0),
    weights: new Float32Array(0),
  };
  if (magic() === CAGE_MAGIC) {
    o += 4;
    const count = u32();
    const position = new Float32Array(count * 3),
      headVertex = new Uint32Array(count),
      joints = new Uint32Array(count * 4),
      weights = new Float32Array(count * 4);
    if (o + count * CAGE_WORDS * 4 > bytes.length) bad('is cut short');
    for (let v = 0; v < count; v++) {
      if (v % SHADE_STEP === 0) yield;
      const b = o + v * CAGE_WORDS * 4;
      for (let k = 0; k < 3; k++) {
        position[v * 3 + k] = view.getFloat32(b + k * 4, true);
        if (!finite(position[v * 3 + k])) bad('holds a number that is not finite');
      }
      headVertex[v] = view.getUint32(b + 12, true);
      if (headVertex[v] !== NONE && headVertex[v] >= V)
        bad('names a cage vertex on a head vertex the head does not have');
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        joints[v * 4 + k] = view.getUint32(b + 16 + k * 4, true);
        weights[v * 4 + k] = view.getFloat32(b + 32 + k * 4, true);
        if (joints[v * 4 + k] >= J || !finite(weights[v * 4 + k]) || weights[v * 4 + k] < 0)
          bad('has a cage vertex with an invalid joint or weight');
        sum += weights[v * 4 + k];
      }
      if (Math.abs(sum - 1) > 1e-4) bad('has a cage vertex whose weights do not sum to one');
    }
    o += count * CAGE_WORDS * 4;
    cage = { count, position, headVertex, joints, weights };
  }
  for (let k = 0; k < cand.length; k++) {
    if (k % (SHADE_STEP * 4) === 0) yield;
    if (cand[k] !== NONE && cand[k] >= cage.count) bad('names a candidate the cage does not have');
  }
  let normals: Float32Array = new Float32Array(0);
  if (magic() === NORMALS_MAGIC) {
    o += 4;
    normals = yield* floats(nContact * 3);
  }
  if (nContact > 0 && (cage.count === 0 || normals.length === 0))
    bad('has contact rows without their cage or their normals');
  if (o !== bytes.length) bad('is followed by bytes that are not its blocks');
  return {
    nSeam,
    contactStart,
    nContact,
    nLip0,
    nLip1,
    candPerRow,
    s0Min,
    seam,
    lips,
    contact,
    cand,
    normals,
    cage,
    open,
    rowsEnd: Math.max(nSeam, nContact > 0 ? contactStart + nContact : 0),
  };
}

/** Where each table starts in the words (`lipShadeTables`), relative to the tables' first word. */
export interface LipShadeTableOffsets {
  readonly seamAt: number;
  readonly lipsAt: number;
  readonly contactAt: number;
  readonly candAt: number;
  readonly cageAt: number;
  readonly words: number;
}

/**
 * The tables as the deformation reads them, in words: a seam row as three vec4 (side, rest, k, fade | half, has
 * donors, donor r, donor g | donor b, 0, 0, 0), the lips' vertices, a contact row as two vec4 (rest, k, fade, s0 |
 * normal x y z, 0), the candidates, then the cage vertices (`CAGE_WORDS` each). Whole numbers are u32 bits
 * (`'bits'`: the storage buffers) or float values (`'floats'`: the WebGL skin's float texture, `NONE` as -1).
 *
 * @param shade The blocks.
 * @param mode How whole numbers are kept.
 * @returns The words and the offsets.
 */
export function lipShadeTables(
  shade: LipShade,
  mode: 'bits' | 'floats',
): { words: Uint32Array; floats: Float32Array; offsets: LipShadeTableOffsets } {
  const steps = tableSteps(shade, mode);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
  }
}

/**
 * {@link lipShadeTables}, the page given back between blocks of its rows (`pause`).
 *
 * @param shade The lip shade.
 * @param mode Whole numbers as u32 bits or as float values.
 * @param pause Awaited between blocks.
 * @returns The tables, as `lipShadeTables` makes them.
 */
export async function lipShadeTablesSliced(
  shade: LipShade,
  mode: 'bits' | 'floats',
  pause: () => Promise<void>,
): Promise<{ words: Uint32Array; floats: Float32Array; offsets: LipShadeTableOffsets }> {
  const steps = tableSteps(shade, mode);
  for (;;) {
    const next = steps.next();
    if (next.done) return next.value;
    await pause();
  }
}

function* tableSteps(
  shade: LipShade,
  mode: 'bits' | 'floats',
): Generator<void, { words: Uint32Array; floats: Float32Array; offsets: LipShadeTableOffsets }> {
  // each table starts on a vec4 (four words), so a texture reads a row as whole texels
  const align = (n: number): number => Math.ceil(n / 4) * 4;
  const seamAt = 0;
  const lipsAt = seamAt + shade.nSeam * SEAM_WORDS;
  const contactAt = align(lipsAt + shade.lips.length);
  const candAt = contactAt + shade.nContact * CONTACT_WORDS;
  const cageAt = align(candAt + shade.cand.length);
  const words = cageAt + shade.cage.count * CAGE_WORDS;
  const out = new Uint32Array(Math.max(1, words));
  const f = new Float32Array(out.buffer);
  const whole = (at: number, value: number): void => {
    if (mode === 'bits') out[at] = value;
    else f[at] = value === NONE ? -1 : value;
  };
  for (let i = 0; i < shade.nSeam; i++) {
    if (i % SHADE_STEP === 0) yield;
    const s = i * SEAM_FLOATS,
      t = seamAt + i * SEAM_WORDS;
    for (let k = 0; k < SEAM_FLOATS; k++) f[t + k] = shade.seam[s + k];
  }
  for (let k = 0; k < shade.lips.length; k++) whole(lipsAt + k, shade.lips[k]);
  for (let j = 0; j < shade.nContact; j++) {
    if (j % SHADE_STEP === 0) yield;
    const c = j * CONTACT_FLOATS,
      t = contactAt + j * CONTACT_WORDS;
    for (let k = 0; k < CONTACT_FLOATS; k++) f[t + k] = shade.contact[c + k];
    for (let k = 0; k < 3; k++) f[t + 4 + k] = shade.normals[j * 3 + k];
  }
  for (let k = 0; k < shade.cand.length; k++) {
    if (k % (SHADE_STEP * 4) === 0) yield;
    whole(candAt + k, shade.cand[k]);
  }
  for (let v = 0; v < shade.cage.count; v++) {
    if (v % SHADE_STEP === 0) yield;
    const t = cageAt + v * CAGE_WORDS;
    for (let k = 0; k < 3; k++) f[t + k] = shade.cage.position[v * 3 + k];
    whole(t + 3, shade.cage.headVertex[v]);
    for (let k = 0; k < 4; k++) whole(t + 4 + k, shade.cage.joints[v * 4 + k]);
    for (let k = 0; k < 4; k++) f[t + 8 + k] = shade.cage.weights[v * 4 + k];
  }
  return { words: out, floats: f, offsets: { seamAt, lipsAt, contactAt, candAt, cageAt, words } };
}

/** The per-frame numbers the deformation reads besides the tables. */
export interface LipShadeFrame {
  /** The mouth's opening on the left and the right half of the face, 0 shut to 1 open. */
  readonly open: Float32Array;
}

/**
 * `1 - smoothstep((gap - rest) / fade)`: the closure of a gap, 1 at rest, 0 once it has grown by `fade`.
 *
 * @param gapMm The gap now.
 * @param restMm The gap at rest.
 * @param fadeMm The fade.
 * @returns The closure.
 */
export function closure(gapMm: number, restMm: number, fadeMm: number): number {
  const t = Math.min(Math.max(gapMm - restMm, 0) / fadeMm, 1);
  return 1 - t * t * (3 - 2 * t);
}

/** The radius (mm) of the facing disk the other lip is taken as, for a seam row's closure. */
export const LIP_DISK_R_MM = 1.0;
/** How near its rest gap (mm) a seam row still counts as shut. */
export const LIP_DISK_SLACK_MM = 0.5;

/**
 * A seam row's closure from its gap alone: the other lip as a facing disk of radius `LIP_DISK_R_MM`, the share of the
 * row's view it blocks `F(g) = r^2 / (r^2 + g^2)`; `F(gap) / F(rest + LIP_DISK_SLACK_MM)`, at most 1. Shut, the row is as
 * trained; it lightens as far as the lips part there, at a falling rate (lip-occlusion: the smoothstep
 * over the fade, times the opening on its half, faded the line over most of speech, a dark band riding on the edges).
 *
 * @param gapMm The gap now.
 * @param restMm The gap at rest.
 * @returns The closure.
 */
export function lipDiskClosure(gapMm: number, restMm: number): number {
  const r2 = LIP_DISK_R_MM * LIP_DISK_R_MM;
  const rs = restMm + LIP_DISK_SLACK_MM;
  return Math.min(1, r2 / (r2 + gapMm * gapMm) / (r2 / (r2 + rs * rs)));
}

/**
 * The mouth's opening per half: over the upper edge's vertices of that half, the 90th percentile (torch's quantile,
 * linear between neighbours) of the nearest lower-edge distance past its rest, smoothstepped over the block's span.
 *
 * @param open The block.
 * @param up The upper edge's vertices now, xyz each in the block's order (metres).
 * @param low The lower edge's vertices now, xyz each.
 * @param out Where the two halves go (left, right).
 * @returns `out`.
 */
export function mouthOpening(
  open: LipShadeOpening,
  up: ArrayLike<number>,
  low: ArrayLike<number>,
  out: Float32Array = new Float32Array(2),
): Float32Array {
  const grow: [number[], number[]] = [[], []];
  for (let i = 0; i < open.up.length; i++) {
    let best = Infinity;
    for (let k = 0; k < open.low.length; k++) {
      const dx = low[k * 3] - up[i * 3],
        dy = low[k * 3 + 1] - up[i * 3 + 1],
        dz = low[k * 3 + 2] - up[i * 3 + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) best = d2;
    }
    grow[open.half[i] > 0 ? 1 : 0].push(Math.max(Math.sqrt(best) * 1000 - open.rest[i], 0));
  }
  for (let h = 0; h < 2; h++) {
    const g = grow[h];
    if (g.length === 0) {
      out[h] = 0;
      continue;
    }
    g.sort((p, q) => p - q);
    const at = 0.9 * (g.length - 1),
      lo = Math.floor(at);
    const q = g[lo] + (g[Math.min(lo + 1, g.length - 1)] - g[lo]) * (at - lo);
    const x = Math.min(Math.max((q - open.from) / (open.to - open.from), 0), 1);
    out[h] = x * x * (3 - 2 * x);
  }
  return out;
}

/** One seam row's closure and colour factor, the CPU reference of the shaders. */
export interface SeamShade {
  /** The closure, after the opening. */
  readonly w: number;
  /** The colour factor `1 - k w`. */
  readonly m: number;
  /** Whether the donors' colour mixes in (the row has donors and is not shut). */
  readonly mixing: boolean;
  /** The donors' colour. */
  readonly donor: readonly [number, number, number];
}

/**
 * A seam row's shade: the gap of its point to the other lip's nearest vertex, as the viewer measures it.
 *
 * @param shade The blocks.
 * @param i The seam row.
 * @param point The row's point, xyz, in the head's space (the triangle ridden, before the bones).
 * @param head The head's vertices now, xyz each, the same space.
 * @returns The shade.
 */
export function seamShade(
  shade: LipShade,
  i: number,
  point: ArrayLike<number>,
  head: ArrayLike<number>,
): SeamShade {
  const s = i * SEAM_FLOATS;
  const side = Math.round(shade.seam[s]);
  let gap = 0;
  for (let l = 0; l < 2; l++) {
    if (side < 2 && l === side) continue;
    const from = l === 0 ? 0 : shade.nLip0,
      to = l === 0 ? shade.nLip0 : shade.nLip0 + shade.nLip1;
    let best = Infinity;
    for (let k = from; k < to; k++) {
      const v = shade.lips[k] * 3;
      const dx = head[v] - point[0],
        dy = head[v + 1] - point[1],
        dz = head[v + 2] - point[2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < best) best = d2;
    }
    gap = Math.max(gap, Math.sqrt(best) * 1000);
  }
  const w = lipDiskClosure(gap, shade.seam[s + 1]);
  return {
    w,
    m: 1 - shade.seam[s + 2] * w,
    mixing: false,
    donor: [shade.seam[s + 6], shade.seam[s + 7], shade.seam[s + 8]],
  };
}

/**
 * A contact row's colour factor `1 - k wc`, from its posed point and normal and its candidates' places now.
 *
 * @param shade The blocks.
 * @param j The contact row (0 to `nContact`).
 * @param point The row's point, posed, xyz.
 * @param normal The row's rest normal turned by its skin, unit, xyz.
 * @param cageNow Each cage vertex's place now, xyz a vertex (the cage's order).
 * @returns The factor.
 */
export function contactFactor(
  shade: LipShade,
  j: number,
  point: ArrayLike<number>,
  normal: ArrayLike<number>,
  cageNow: ArrayLike<number>,
): number {
  const c = j * CONTACT_FLOATS;
  const fade = shade.contact[c + 2];
  let best = Infinity,
    face = 0;
  for (let t = 0; t < shade.candPerRow; t++) {
    const id = shade.cand[j * shade.candPerRow + t];
    if (id === NONE) continue;
    const dx = cageNow[id * 3] - point[0],
      dy = cageNow[id * 3 + 1] - point[1],
      dz = cageNow[id * 3 + 2] - point[2];
    const d2 = dx * dx + dy * dy + dz * dz;
    if (d2 < best) best = d2;
    const r = Math.max(Math.sqrt(d2), 1e-9);
    face +=
      Math.max((dx * normal[0] + dy * normal[1] + dz * normal[2]) / r, 0) *
      Math.exp((-r * 1000) / fade);
  }
  let wc = closure(Math.sqrt(best) * 1000, shade.contact[c], fade);
  const s0 = shade.contact[c + 3];
  if (s0 > 0 && s0 >= shade.s0Min) {
    const fr = Math.min(Math.max(face / s0, 0), 1);
    wc = Math.min(wc, fr * fr);
  }
  return 1 - shade.contact[c + 1] * wc;
}

/**
 * The colour of a shaded row: the view-dependent colour clamped, the donors mixed in by the seam's closure, then the
 * factors (the seam's, the contact's), as the viewer's projection does it.
 *
 * @param rgb The colour with its harmonics, written in place.
 * @param seam The seam's shade, or null for a row outside the lip band.
 * @param contact The contact factor, 1 for a row outside the contact band.
 * @returns `rgb`.
 */
export function shadeColor(
  rgb: Float32Array,
  seam: SeamShade | null,
  contact: number,
): Float32Array {
  for (let k = 0; k < 3; k++) rgb[k] = Math.min(1, Math.max(0, rgb[k]));
  let m = contact;
  if (seam) {
    m *= seam.m;
    if (seam.mixing)
      for (let k = 0; k < 3; k++) rgb[k] = seam.w * rgb[k] + (1 - seam.w) * seam.donor[k];
  }
  for (let k = 0; k < 3; k++) rgb[k] *= m;
  return rgb;
}

/**
 * The blocks for a set of rows kept out of the character's (a bone mask's compaction): the seam and contact rows the
 * set keeps, in its order, the bands' ranges renumbered.
 *
 * @param shade The blocks.
 * @param kept The kept rows' indices in the original set, ascending.
 * @returns The blocks for the kept set (the same object when every row is kept).
 */
export function compactLipShade(shade: LipShade, kept: Uint32Array): LipShade {
  if (kept.length >= shade.rowsEnd) {
    let identity = true;
    for (let i = 0; i < shade.rowsEnd; i++)
      if (kept[i] !== i) {
        identity = false;
        break;
      }
    if (identity) return shade;
  }
  const seamRows: number[] = [],
    contactRows: number[] = [];
  let contactStart = -1;
  for (let n = 0; n < kept.length; n++) {
    const r = kept[n];
    if (r < shade.nSeam) seamRows.push(r);
    const j = r - shade.contactStart;
    if (j >= 0 && j < shade.nContact) {
      if (contactStart < 0) contactStart = n;
      contactRows.push(j);
    }
  }
  const seam = new Float32Array(seamRows.length * SEAM_FLOATS);
  seamRows.forEach((r, n) => {
    seam.set(shade.seam.subarray(r * SEAM_FLOATS, (r + 1) * SEAM_FLOATS), n * SEAM_FLOATS);
  });
  const contact = new Float32Array(contactRows.length * CONTACT_FLOATS);
  const cand = new Uint32Array(contactRows.length * shade.candPerRow);
  const normals = new Float32Array(contactRows.length * 3);
  contactRows.forEach((j, n) => {
    contact.set(
      shade.contact.subarray(j * CONTACT_FLOATS, (j + 1) * CONTACT_FLOATS),
      n * CONTACT_FLOATS,
    );
    cand.set(
      shade.cand.subarray(j * shade.candPerRow, (j + 1) * shade.candPerRow),
      n * shade.candPerRow,
    );
    normals.set(shade.normals.subarray(j * 3, j * 3 + 3), n * 3);
  });
  const nContact = contactRows.length;
  return {
    ...shade,
    nSeam: seamRows.length,
    contactStart: nContact > 0 ? contactStart : 0,
    nContact,
    seam,
    contact,
    cand,
    normals,
    rowsEnd: Math.max(seamRows.length, nContact > 0 ? contactStart + nContact : 0),
  };
}

/**
 * A few of the head's vertices on the CPU each frame (the lips' inner edges, for the mouth's opening): the head
 * pass's own math for those vertices alone, `neutral + the expression + the gaze + the seam`, then the bind
 * transform, as `webglSkinWorker.ts`'s `blendHead` has it for the whole head. Made before the pack's blobs are
 * released; keeps only its vertices' rows of the basis.
 */
export interface HeadVerticesEvaluator {
  /** The vertices, in the order `evaluate` writes them. */
  readonly vertices: Uint32Array;
  /**
   * Their places for a rig vector.
   *
   * @param headExt The rig vector: `exprDim` coefficients then the four gaze angles.
   * @param out xyz a vertex, written.
   * @returns `out`.
   */
  evaluate(headExt: ArrayLike<number>, out: Float32Array): Float32Array;
}

/**
 * The evaluator for a set of head vertices.
 *
 * @param pack The parsed head pack, its blobs still there.
 * @param vertices The vertices.
 * @returns The evaluator.
 */
export function headVerticesEvaluator(
  pack: AosRigPack,
  vertices: Uint32Array,
): HeadVerticesEvaluator {
  const n = vertices.length;
  const V = pack.vertexCount,
    E = pack.coeffCount,
    exprDim = pack.header.headExt.exprDim;
  const neutral = new Float32Array(n * 3),
    stitch = pack.stitchLocal ? new Float32Array(n * 3) : null,
    eyeWeight = new Float32Array(n * 2),
    weightSum = new Float32Array(n),
    basis = new Float32Array(n * E * 3);
  const half = (lane: number): number => {
    const word = pack.basis[lane >>> 1];
    const h = (lane & 1) === 1 ? word >>> 16 : word & 0xffff;
    const s = h & 0x8000 ? -1 : 1;
    const e = (h >> 10) & 0x1f;
    const m = h & 0x3ff;
    if (e === 0) return s * m * 2 ** -24;
    if (e === 31) return m === 0 ? s * Infinity : NaN;
    return s * (1 + m / 1024) * 2 ** (e - 15);
  };
  for (let i = 0; i < n; i++) {
    const v = vertices[i];
    if (v >= V) throw new Error('aosrig-splat: an evaluated vertex the head does not have');
    for (let k = 0; k < 3; k++) {
      neutral[i * 3 + k] = pack.neutral[v * 3 + k];
      if (stitch && pack.stitchLocal) stitch[i * 3 + k] = pack.stitchLocal[v * 3 + k];
    }
    eyeWeight[i * 2] = pack.eyeWeights[v];
    eyeWeight[i * 2 + 1] = pack.eyeWeights[V + v];
    let s = 0;
    for (let k = 0; k < pack.maxInfluence; k++) s += pack.skinWeight[v * pack.maxInfluence + k];
    weightSum[i] = s;
    const row = v * E * 3;
    for (let c = 0; c < E; c++) {
      const scale = pack.basisScale[c];
      for (let k = 0; k < 3; k++) basis[(i * E + c) * 3 + k] = half(row + c * 3 + k) * scale;
    }
  }
  const eye = new Float32Array(pack.eyePositions);
  const bind = new Float32Array(pack.bindTransform);
  return {
    vertices,
    evaluate(headExt, out) {
      out.set(neutral);
      for (let c = 0; c < E; c++) {
        const w = c < headExt.length ? headExt[c] : 0;
        if (w === 0) continue;
        for (let i = 0; i < n; i++) {
          const b = (i * E + c) * 3;
          out[i * 3] += w * basis[b];
          out[i * 3 + 1] += w * basis[b + 1];
          out[i * 3 + 2] += w * basis[b + 2];
        }
      }
      for (let e = 0; e < 2; e++) {
        const pitch = headExt[exprDim + e * 2] ?? 0;
        const yaw = headExt[exprDim + e * 2 + 1] ?? 0;
        if (pitch === 0 && yaw === 0) continue;
        const hp = pitch * 0.5,
          hy = yaw * 0.5;
        const cp = Math.cos(hp),
          sp = Math.sin(hp),
          cy = Math.cos(hy),
          sy = Math.sin(hy);
        const qw = cp * cy,
          qx = sp * cy,
          qy = cp * sy,
          qz = sp * sy;
        const px = eye[e * 3],
          py = eye[e * 3 + 1],
          pz = eye[e * 3 + 2];
        for (let i = 0; i < n; i++) {
          const w = eyeWeight[i * 2 + e];
          if (w === 0) continue;
          const o = i * 3;
          const rx = out[o] - px,
            ry = out[o + 1] - py,
            rz = out[o + 2] - pz;
          const cx = 2 * (qy * rz - qz * ry),
            cy2 = 2 * (qz * rx - qx * rz),
            cz = 2 * (qx * ry - qy * rx);
          const mx = rx + qw * cx + (qy * cz - qz * cy2);
          const my = ry + qw * cy2 + (qz * cx - qx * cz);
          const mz = rz + qw * cz + (qx * cy2 - qy * cx);
          out[o] += w * (mx - rx);
          out[o + 1] += w * (my - ry);
          out[o + 2] += w * (mz - rz);
        }
      }
      if (stitch) for (let i = 0; i < n * 3; i++) out[i] += stitch[i];
      for (let i = 0; i < n; i++) {
        const o = i * 3;
        const x = out[o],
          y = out[o + 1],
          z = out[o + 2];
        const s = weightSum[i];
        out[o] = s * (bind[0] * x + bind[1] * y + bind[2] * z + bind[3]);
        out[o + 1] = s * (bind[4] * x + bind[5] * y + bind[6] * z + bind[7]);
        out[o + 2] = s * (bind[8] * x + bind[9] * y + bind[10] * z + bind[11]);
      }
      return out;
    },
  };
}

/** The mouth's opening each frame, from the lips' inner edges evaluated on the CPU. */
export interface LipOpeningTracker {
  /**
   * The opening for a rig vector.
   *
   * @param headExt The rig vector.
   * @param out The two halves, written.
   * @returns `out`.
   */
  update(headExt: ArrayLike<number>, out: Float32Array): Float32Array;
}

/**
 * The tracker: the opening's vertices evaluated from the pack each frame, the opening from them.
 *
 * @param pack The parsed head pack, its blobs still there.
 * @param open The opening block.
 * @returns The tracker, or null without a block.
 */
export function lipOpeningTracker(
  pack: AosRigPack,
  open: LipShadeOpening | null,
): LipOpeningTracker | null {
  if (!open || open.up.length === 0 || open.low.length === 0) return null;
  const vertices = new Uint32Array(open.up.length + open.low.length);
  vertices.set(open.up);
  vertices.set(open.low, open.up.length);
  const evaluator = headVerticesEvaluator(pack, vertices);
  const places = new Float32Array(vertices.length * 3);
  const nUp = open.up.length;
  return {
    update(headExt, out) {
      evaluator.evaluate(headExt, places);
      return mouthOpening(open, places.subarray(0, nUp * 3), places.subarray(nUp * 3), out);
    },
  };
}

/**
 * The mouth's opening from the whole head's vertices (the WebGL skin's worker blends the head on the CPU).
 *
 * @param open The opening block.
 * @param head The head's vertices now, xyz each.
 * @param out The two halves, written.
 * @returns `out`.
 */
export function mouthOpeningOfHead(
  open: LipShadeOpening,
  head: ArrayLike<number>,
  out: Float32Array,
): Float32Array {
  const up = new Float32Array(open.up.length * 3),
    low = new Float32Array(open.low.length * 3);
  for (let i = 0; i < open.up.length; i++)
    for (let k = 0; k < 3; k++) up[i * 3 + k] = head[open.up[i] * 3 + k];
  for (let i = 0; i < open.low.length; i++)
    for (let k = 0; k < 3; k++) low[i * 3 + k] = head[open.low[i] * 3 + k];
  return mouthOpening(open, up, low, out);
}

/**
 * What the deformation's uniforms hold for a character: the counts and where each table starts in the buffer the
 * shader reads (`aux` / `extra`), as absolute word offsets. Every count 0 for a character without the blocks.
 */
export interface LipShadeLayout {
  readonly nSeam: number;
  readonly contactStart: number;
  readonly nContact: number;
  readonly nLip0: number;
  readonly nLip1: number;
  readonly candPerRow: number;
  readonly s0Min: number;
  readonly seamAt: number;
  readonly lipsAt: number;
  readonly contactAt: number;
  readonly candAt: number;
  readonly cageAt: number;
}

/** The layout of a character without the blocks: nothing is read. */
export const NO_LIP_SHADE: LipShadeLayout = Object.freeze({
  nSeam: 0,
  contactStart: 0,
  nContact: 0,
  nLip0: 0,
  nLip1: 0,
  candPerRow: 0,
  s0Min: 0,
  seamAt: 0,
  lipsAt: 0,
  contactAt: 0,
  candAt: 0,
  cageAt: 0,
});

/**
 * The layout for a character whose tables start at word `base` of the buffer.
 *
 * @param shade The blocks.
 * @param offsets The tables' offsets (`lipShadeTables`).
 * @param base The tables' first word in the buffer.
 * @returns The layout.
 */
export function lipShadeLayout(
  shade: LipShade,
  offsets: LipShadeTableOffsets,
  base: number,
): LipShadeLayout {
  return {
    nSeam: shade.nSeam,
    contactStart: shade.contactStart,
    nContact: shade.nContact,
    nLip0: shade.nLip0,
    nLip1: shade.nLip1,
    candPerRow: shade.candPerRow,
    s0Min: shade.s0Min,
    seamAt: base + offsets.seamAt,
    lipsAt: base + offsets.lipsAt,
    contactAt: base + offsets.contactAt,
    candAt: base + offsets.candAt,
    cageAt: base + offsets.cageAt,
  };
}
