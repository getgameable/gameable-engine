/**
 * An exported character's splat deformation as a TSL compute node: each gaussian bound to the
 * head's triangles and the body's joints, on WebGPU and on the WebGL2 fallback from one source.
 *
 * The shape of it is about what the fallback can do. There a TSL compute runs as transform
 * feedback: every storage node it reads is a PBO texture, each invocation writes exactly its own
 * element of each output, and four outputs is the limit (the sink's four buffers). So:
 *
 * - The 44-float record (`packGaussianChunk`) is split in two: nine `vec4`s of floats and three
 *   `uvec4`s of integers. The record keeps joint and face indices as the raw bits of float lanes;
 *   small integers as float bits are denormals, and a GPU may flush those to zero on a texture
 *   read. `splitBoundRecords` does the split.
 * - On WebGL one dispatch covers the whole sink (`storageCapacity`), and invocation `i` writes
 *   slot `i`: slots outside the character's range are written invisible (colour 0). On WebGPU
 *   the dispatch covers the character's own slots and writes at `offset + i`.
 * - The Jacobian is carried as three column vectors and the covariance is built entry by entry,
 *   so nothing depends on how either shading language indexes a matrix.
 *
 * ONE PROGRAM FOR EVERY CHARACTER OF A LAYOUT. three keeps one compiled program per distinct
 * shader text (Pipelines.programs, keyed by the text), and it names an unnamed buffer by the
 * node's global id (`NodeBuffer_<id>`), so two characters' texts differed in every buffer name
 * and in the gaussian count, and each compiled its own program (Millennial's seven, seven times).
 * Every buffer here carries a fixed name, and the numbers that differ
 * between characters (the gaussian count, the first slot, where the band shapes and the harmonics
 * start) are uniforms, so the text depends only on the layout: the skeleton's joint count and the
 * harmonics' degree. The second character of a layout reuses the first one's program.
 */
import { CROWD_ENTRY_WORDS, CROWD_LEVEL_HEADER_WORDS } from './crowdLevels.js';
import { applyUvAttachment } from './uvAttachmentNode.js';
import {
  Fn,
  If,
  Loop,
  atomicAdd,
  clamp,
  cross,
  dot,
  exp,
  float,
  floatBitsToUint,
  floor,
  instanceIndex,
  length,
  log,
  mat4,
  max,
  min,
  mix,
  normalize,
  pow,
  select,
  smoothstep,
  sqrt,
  storage,
  uint,
  uniform,
  uniformArray,
  uintBitsToFloat,
  uvec4,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import {
  FOOTPRINT_HIDE_FROM_M,
  FOOTPRINT_HIDE_TO_M,
  OPENING_FOOTPRINT_SIGMAS,
  FOOTPRINT_OVERLAP_M,
  FOOTPRINT_DEPTH_FADE_M,
} from './mouthOpening.js';
import { primeTextureReads } from '../rig/gnm/gnmNode.js';
import {
  CAGE_WORDS,
  CONTACT_WORDS,
  LIP_DISK_R_MM,
  LIP_DISK_SLACK_MM,
  NONE,
  NO_LIP_SHADE,
  SEAM_WORDS,
  type LipShadeLayout,
} from './lipShade.js';
import { SH_LEVELS, harmonicByte, harmonicWords } from './packFast.js';
import {
  Matrix4,
  StorageInstancedBufferAttribute,
  Vector4,
  type ComputeNode,
  type Node,
  type StorageBufferNode,
} from 'three/webgpu';

/** Floats per gaussian in the float half of a split record. */
export const BOUND_FLOAT_VEC4S = 9;
/** `uvec4`s per gaussian in the integer half of a split record. */
export const BOUND_UINT_VEC4S = 3;
/** Floats in one record as `packGaussianChunk` writes it. */
const RECORD_FLOATS = 44;
/** Joints the bone uniform holds. */
export const MAX_BONES = 1024;
/** A face splat's stretch with its triangle is kept within this of its rest size (each axis). */
const STRETCH_MAX = 1.5;
const STRETCH_MIN = 1 / 1.5;

/** Real-SH basis constants. */
const SH_C = [
  0.4886025119, 1.0925484306, 0.3153915653, 0.5462742153, 0.5900435899, 2.8906114426, 0.4570457995,
  0.3731763326, 1.4453057213,
];

/**
 * A character's `aux` as the deformation reads it, one `uint` buffer (the eighth storage buffer it binds, the most a
 * WebGPU device allows a page that asks for no limits): the head at rest and the band shapes (`aux`, each float as its
 * bits, so the WebGL fallback's texture reads keep them exact), each harmonic's step (the same), then the harmonics,
 * a byte each on its step (127 is zero), {@link harmonicWords} words a gaussian. The harmonics held at 32 bits were
 * 180 bytes a gaussian (45 of them) on the card; their bytes are 48: 8 bits, the precision the studio's packed files
 * bring them at.
 *
 * @param aux The head at rest (xyz per vertex), then the band splats' shapes.
 * @param shSteps Each harmonic's step (`harmonicSteps`).
 * @param count Gaussians.
 * @param shCount Harmonics a gaussian.
 * @param shade The lip shade's tables (`lipShadeTables`, as bits), after the harmonics; omit for none.
 * @returns The words, a float view of them, the harmonics' bytes, where the steps start (the harmonics follow) and
 *   where the lip shade's tables start (0 without them).
 */
function auxWords(
  aux: Float32Array,
  shSteps: Float32Array,
  count: number,
  shCount: number,
  shade?: Uint32Array,
) {
  const shAt = aux.length;
  const shadeAt = shAt + shCount + count * harmonicWords(shCount);
  const words = new Uint32Array(Math.max(1, shadeAt + (shade?.length ?? 0)));
  const asFloats = new Float32Array(words.buffer);
  asFloats.set(aux);
  asFloats.set(shSteps.subarray(0, shCount), shAt);
  const sh = new Uint8Array(words.buffer, (shAt + shCount) * 4, count * harmonicWords(shCount) * 4);
  // every harmonic a gaussian does not bring (a narrower file's, a correction's without) reads as zero
  sh.fill(SH_LEVELS);
  // the lip shade's whole numbers as their bits: set through the words, never through the float view
  if (shade) words.set(shade, shadeAt);
  return { words, sh, shAt, shadeAt: shade ? shadeAt : 0 };
}

/** The lip shade's tables for a character's inputs: the words (as bits) and the rows the rule touches. */
export interface BoundShadeWords {
  readonly words: Uint32Array;
  /** The rows the rule touches end before this: a chunk whose rows start past it carries no tables. */
  readonly rowsEnd: number;
}

/**
 * The steps a character's harmonics need: required when it has any.
 *
 * @param shCount Harmonics a gaussian.
 * @param shSteps The steps given.
 * @returns The steps.
 */
function stepsFor(shCount: number, shSteps: Float32Array | undefined): Float32Array {
  if (shCount === 0) return new Float32Array(0);
  if (shSteps === undefined || shSteps.length < shCount)
    throw new Error('aosrig-splat: the harmonics need their steps (harmonicSteps)');
  return shSteps;
}

/**
 * A chunk of harmonics (`chunkSh` a gaussian, channel-major) into a character's bytes on its steps, a narrower chunk's
 * widened channel by channel.
 *
 * @param bytes The character's (or a chunk's) harmonic bytes.
 * @param row The first gaussian of `bytes` to write.
 * @param sh The harmonics.
 * @param chunkSh Harmonics a gaussian in `sh`.
 * @param n Gaussians.
 * @param shCount Harmonics a gaussian in `bytes`.
 * @param shSteps Each harmonic's step.
 */
function writeHarmonics(
  bytes: Uint8Array,
  row: number,
  sh: Float32Array,
  chunkSh: number,
  n: number,
  shCount: number,
  shSteps: Float32Array,
): void {
  const stride = harmonicWords(shCount) * 4,
    pc = chunkSh / 3,
    perChannel = shCount / 3;
  for (let i = 0; i < n; i++)
    for (let ch = 0; ch < 3; ch++)
      for (let k = 0; k < pc; k++) {
        const c = ch * perChannel + k;
        bytes[(row + i) * stride + c] = harmonicByte(
          sh[i * chunkSh + ch * pc + k] ?? 0,
          shSteps[c],
        );
      }
}

/** A record split for the node: nine `vec4`s and three `uvec4`s per gaussian. */
export interface SplitBoundRecords {
  /**
   * Per gaussian: center, covA, covB, color, weights, inv0 (w = the face blend), inv1, inv2,
   * origin, each `xyzw` except where noted; the w lanes that held integer bits are 0.
   */
  readonly floats: Float32Array;
  /**
   * Per gaussian: the four joints; the face's three vertices and the hidden kind; the upper and
   * lower lip vertex and the band index (then 0).
   */
  readonly uints: Uint32Array;
}

/**
 * Split `packGaussianChunk` records (44 floats each, integer lanes as raw bits) into the node's
 * float and integer inputs.
 *
 * @param records The records, lanes already written (`ownLanes`, `hiddenLanes`, `newLanes`).
 * @param count Gaussians in `records`.
 * @param out Where to write, sized for at least `count`; allocated when omitted.
 * @param at First gaussian of `out` to write.
 * @returns `out`.
 * @example
 * ```ts
 * const split = splitBoundRecords(records, count);
 * ```
 */
export function splitBoundRecords(
  records: Float32Array,
  count: number,
  out: SplitBoundRecords = {
    floats: new Float32Array(count * BOUND_FLOAT_VEC4S * 4),
    uints: new Uint32Array(count * BOUND_UINT_VEC4S * 4),
  },
  at = 0,
): SplitBoundRecords {
  const bits = new Uint32Array(records.buffer, records.byteOffset, count * RECORD_FLOATS);
  const { floats, uints } = out;
  // Plain index loops: a view per lane group per record (eleven a record) cost 150 ms a
  // 262k-splat chunk on the page thread; this is a fifth of that, the same values.
  for (let n = 0; n < count; n++) {
    const r = n * RECORD_FLOATS;
    const f = (at + n) * BOUND_FLOAT_VEC4S * 4;
    const u = (at + n) * BOUND_UINT_VEC4S * 4;
    // center, covA, covB, color: floats 0..15 as they are
    for (let k = 0; k < 16; k++) floats[f + k] = records[r + k] ?? 0;
    // weights (20..23)
    for (let k = 0; k < 4; k++) floats[f + 16 + k] = records[r + 20 + k] ?? 0;
    // inv0.xyz, then the face blend (face.w, a float kept as bits)
    floats[f + 20] = records[r + 28] ?? 0;
    floats[f + 21] = records[r + 29] ?? 0;
    floats[f + 22] = records[r + 30] ?? 0;
    floats[f + 23] = records[r + 27] ?? 0;
    // inv1.xyz, inv2.xyz, origin.xyz; their w lanes are integers, moved below
    floats[f + 24] = records[r + 32] ?? 0;
    floats[f + 25] = records[r + 33] ?? 0;
    floats[f + 26] = records[r + 34] ?? 0;
    floats[f + 27] = 0;
    floats[f + 28] = records[r + 36] ?? 0;
    floats[f + 29] = records[r + 37] ?? 0;
    floats[f + 30] = records[r + 38] ?? 0;
    floats[f + 31] = 0;
    floats[f + 32] = records[r + 40] ?? 0;
    floats[f + 33] = records[r + 41] ?? 0;
    floats[f + 34] = records[r + 42] ?? 0;
    floats[f + 35] = 0;
    // joints (16..19)
    for (let k = 0; k < 4; k++) uints[u + k] = bits[r + 16 + k] ?? 0;
    // face vertices (24..26) and the hidden kind (inv0.w, 31)
    uints[u + 4] = bits[r + 24] ?? 0;
    uints[u + 5] = bits[r + 25] ?? 0;
    uints[u + 6] = bits[r + 26] ?? 0;
    uints[u + 7] = bits[r + 31] ?? 0;
    // upper lip vertex (inv1.w), lower (inv2.w), band index (origin.w)
    uints[u + 8] = bits[r + 35] ?? 0;
    uints[u + 9] = bits[r + 39] ?? 0;
    uints[u + 10] = bits[r + 43] ?? 0;
    uints[u + 11] = 0;
  }
  return out;
}

/**
 * The node's inputs for one character, filled chunk by chunk as the chunks are packed, so a
 * chunk's 44-float records can go as soon as they are added: the records split in two, and one
 * `uint` buffer holding the head at rest and the band shapes, the harmonics' steps, then the
 * harmonics, a byte each (channel-major, `shCount` a gaussian; see `auxWords`).
 */
export interface BoundInputs extends SplitBoundRecords {
  /** Gaussians. */
  readonly count: number;
  /** Harmonics per gaussian: the widest of the chunks'; a narrower chunk's are copied in. */
  readonly shCount: number;
  /**
   * The head at rest and the band shapes (the first `shAt` words, floats as their bits), the
   * harmonics' `shCount` steps (the same), then the harmonics' bytes.
   */
  readonly extra: Uint32Array;
  /** Where the harmonics' steps start in `extra`; their bytes follow the steps. */
  readonly shAt: number;
  /** Where the lip shade's tables start in `extra` (after the harmonics' bytes), 0 without them. */
  readonly shadeAt: number;
  /** Each harmonic's step (`harmonicSteps`). */
  readonly shSteps: Float32Array;
  /** The harmonics' bytes in `extra` (`harmonicWords` words a gaussian). */
  readonly sh: Uint8Array;
  /**
   * Add a packed chunk (`packGaussianChunk`, lanes written) at gaussian `at`.
   *
   * @param records Its 44-float records.
   * @param sh Its harmonics, `chunkSh` a gaussian.
   * @param chunkSh Its harmonics count (0 for none).
   * @param count Its gaussians.
   * @param at Its first gaussian among the character's.
   * @param normals Its rest normals, three floats a gaussian (`restNormals.ts`); omit for none.
   * @returns Nothing.
   */
  add(
    records: Float32Array,
    sh: Float32Array,
    chunkSh: number,
    count: number,
    at: number,
    normals?: Float32Array,
  ): void;
}

/**
 * Allocate a character's inputs for {@link createBoundSplatNode}.
 *
 * @param count The character's gaussians (its corrections' new ones included).
 * @param shCount Harmonics per gaussian, the widest any chunk will bring.
 * @param aux The head at rest (xyz per vertex), then the band splats' shapes.
 * @param shSteps Each harmonic's step (`harmonicSteps`); required when `shCount` is not 0.
 * @param shade The lip shade's tables (`lipShadeTables`, as bits), or none.
 * @returns The inputs, to `add` every chunk to.
 * @example
 * ```ts
 * const inputs = createBoundInputs(count, ply.shCount, aux, await harmonicSteps([ply], ply.shCount));
 * inputs.add(records, sh, shCount, chunkCount, 0);
 * ```
 */
export function createBoundInputs(
  count: number,
  shCount: number,
  aux: Float32Array,
  shSteps?: Float32Array,
  shade?: BoundShadeWords,
): BoundInputs {
  const floats = new Float32Array(count * BOUND_FLOAT_VEC4S * 4);
  const uints = new Uint32Array(count * BOUND_UINT_VEC4S * 4);
  const steps = stepsFor(shCount, shSteps);
  const {
    words: extra,
    sh: bytes,
    shAt,
    shadeAt,
  } = auxWords(aux, steps, count, shCount, shade?.words);
  return {
    floats,
    uints,
    count,
    shCount,
    extra,
    shAt,
    shadeAt,
    shSteps: steps,
    sh: bytes,
    add(records, sh, chunkSh, n, at, normals) {
      splitBoundRecords(records, n, { floats, uints }, at);
      // The rest normals ride the three float lanes the split left empty (inv1.w, inv2.w, origin.w).
      if (normals)
        for (let i = 0; i < n; i++) {
          const f = (at + i) * BOUND_FLOAT_VEC4S * 4;
          floats[f + 27] = normals[i * 3] ?? 0;
          floats[f + 31] = normals[i * 3 + 1] ?? 0;
          floats[f + 35] = normals[i * 3 + 2] ?? 0;
        }
      if (chunkSh === 0) return;
      if (chunkSh > shCount)
        throw new Error('aosrig-splat: a chunk brings more harmonics than allocated');
      writeHarmonics(bytes, at, sh, chunkSh, n, shCount, steps);
    },
  };
}

/** The storage nodes a producer writes, as `@gameable/splat`'s `SplatStorageNodes`. */
export interface BoundSplatOutputs {
  readonly center: StorageBufferNode<'vec4'>;
  readonly covarianceA: StorageBufferNode<'vec4'>;
  readonly covarianceB: StorageBufferNode<'vec4'>;
  readonly color: StorageBufferNode<'uint'>;
}

/** Everything the node reads that is fixed once the character is built. */
export interface BoundSplatNodeOptions {
  /** Opening columns, rebuilt from the package at load. */
  readonly mouthData?: readonly Vector4[];
  /** Every gaussian the character draws, in slot order (`createBoundInputs`, every chunk added). */
  readonly inputs: BoundInputs;
  /** First slot of the character in the sink. */
  readonly offset: number;
  /**
   * The skeleton's joints (at most `MAX_BONES`): the bone uniform holds this many matrices, no
   * more (a WebGL2 vertex stage is only sure of 256 uniform vectors, four a matrix).
   */
  readonly joints: number;
  /** Where the band shapes start in `inputs.extra`, in floats. */
  readonly bandAt: number;
  /** The posed head, one `vec4` per vertex (xyz, w = 1), written by the head pass (`gnmNode.ts`). */
  readonly head: StorageBufferNode<'vec4'>;
  /** The sink's four buffers. */
  readonly outputs: BoundSplatOutputs;
  /** The sink's padded element count: the dispatch on WebGL. */
  readonly storageCapacity: number;
  /** True on the WebGL2 fallback: PBO inputs and one dispatch over the whole sink. */
  readonly webgl: boolean;
  /**
   * The lip shade's layout (`lipShade.ts`), its offsets relative to the tables' start in `inputs.extra`
   * (`inputs.shadeAt`); omit for a character without it.
   */
  readonly shade?: LipShadeLayout;
}

/** The node and the per-frame values it reads. */
export interface BoundSplatNode {
  /** Reused opening column uniforms. */
  readonly mouthData: readonly Vector4[];
  /** Dispatch with `renderer.compute(node.compute)` once per frame, after the head pass. */
  readonly compute: ComputeNode;
  /** Camera position in the sink's local space (w unused). */
  readonly camera: Vector4;
  /** The four pose-correction weights. */
  readonly weights: Vector4;
  /** The head's up; w is 1 while the closed mouth's inside points play. */
  readonly up: Vector4;
  /** The head's forward; w is 1 while the lips' band's size cap is on. */
  readonly forward: Vector4;
  /** Lip-shade opening (x half -1, y half +1); z is the studio displacement table offset, 0 for frame motion. */
  readonly open: Vector4;
  /**
   * Copy the skin matrices (16 floats per joint, column-major) into the bone uniform.
   *
   * @param matrices 16 floats per joint, at least `joints` of them.
   * @returns Nothing.
   */
  setBones(matrices: Float32Array): void;
  /** Copy optional studio surface uniforms; null restores the original deformation. */
  setSurface(data: Float32Array | null): void;
  /** The input attributes, for the owner to release. */
  readonly attributes: readonly StorageInstancedBufferAttribute[];
}

/**
 * The uniforms the deformation reads: the frame's values and what differs between characters.
 *
 * @param joints The skeleton's joints (the bone uniform holds this many, at most `MAX_BONES`).
 * @param mouthSize The opening uniform's vec4 count (header plus columns).
 * @returns The uniforms and the values behind them.
 */
function deformUniforms(joints: number, mouthSize = 1) {
  const cameraValue = new Vector4(),
    weightsValue = new Vector4(),
    upValue = new Vector4(),
    forwardValue = new Vector4(),
    openValue = new Vector4();
  const boneValues = Array.from(
    { length: Math.max(1, Math.min(MAX_BONES, joints)) },
    () => new Matrix4(),
  );
  const surfaceValues = Array.from({ length: 5 + boneValues.length * 3 }, () => new Vector4());
  const surface = uniformArray<'vec4'>(surfaceValues, 'vec4');
  surface.setName('aosrigSurface');
  const mouthValues = Array.from({ length: mouthSize }, () => new Vector4());
  const mouth = uniformArray<'vec4'>(mouthValues, 'vec4');
  mouth.setName('aosrigMouthOpening');
  const bones = uniformArray<'mat4'>(boneValues, 'mat4');
  bones.setName('aosrigBones');
  return {
    mouthValues,
    mouth,
    surfaceValues,
    surface,
    cameraValue,
    weightsValue,
    upValue,
    forwardValue,
    openValue,
    boneValues,
    camera: uniform(cameraValue),
    weights: uniform(weightsValue),
    up: uniform(upValue),
    forward: uniform(forwardValue),
    open: uniform(openValue),
    bones,
    // What differs between characters of one layout, as uniforms, so the text does not: the
    // gaussian count, the first slot, where the band shapes start and where the harmonics' steps
    // start (their bytes follow; how many a gaussian brings is the layout's).
    countU: uniform(0, 'uint'),
    offsetU: uniform(0, 'uint'),
    bandAtU: uniform(0, 'uint'),
    shAtU: uniform(0, 'uint'),
    uvAtU: uniform(0, 'uint'),
    // The lip shade (lipShade.ts): the chunk's first row among the character's, the bands' rows,
    // where its tables start in `aux`, the lips' and the candidates' counts, the facing floor.
    rowAtU: uniform(0, 'uint'),
    nSeamU: uniform(0, 'uint'),
    contactStartU: uniform(0, 'uint'),
    nContactU: uniform(0, 'uint'),
    seamAtU: uniform(0, 'uint'),
    lipsAtU: uniform(0, 'uint'),
    nLip0U: uniform(0, 'uint'),
    nLip1U: uniform(0, 'uint'),
    contactAtU: uniform(0, 'uint'),
    candAtU: uniform(0, 'uint'),
    candPerRowU: uniform(0, 'uint'),
    cageAtU: uniform(0, 'uint'),
    s0MinU: uniform(0, 'float'),
  };
}

/**
 * Point the lip shade's uniforms at a character's tables.
 *
 * @param u The uniforms.
 * @param shade The layout, its offsets relative to the tables' start.
 * @param shadeAt Where the tables start in the chunk's `aux` (0 for a chunk without them).
 * @param rowAt The chunk's first row among the character's.
 * @returns Nothing.
 */
function pointShade(
  u: DeformUniforms,
  shade: LipShadeLayout,
  shadeAt: number,
  rowAt: number,
): void {
  u.rowAtU.value = rowAt;
  u.nSeamU.value = shade.nSeam;
  u.contactStartU.value = shade.contactStart;
  u.nContactU.value = shade.nContact;
  u.seamAtU.value = shadeAt + shade.seamAt;
  u.lipsAtU.value = shadeAt + shade.lipsAt;
  u.nLip0U.value = shade.nLip0;
  u.nLip1U.value = shade.nLip1;
  u.contactAtU.value = shadeAt + shade.contactAt;
  u.candAtU.value = shadeAt + shade.candAt;
  u.candPerRowU.value = shade.candPerRow;
  u.cageAtU.value = shadeAt + shade.cageAt;
  u.s0MinU.value = shade.s0Min;
}

type DeformUniforms = ReturnType<typeof deformUniforms>;

/** The storage buffers the deformation reads and writes. */
interface DeformBuffers {
  readonly floats: StorageBufferNode<'vec4'>;
  readonly uints: StorageBufferNode<'uvec4'>;
  /** The head at rest and the band shapes, the harmonics' steps, then their bytes (`auxWords`). */
  readonly aux: StorageBufferNode<'uint'>;
  readonly head: StorageBufferNode<'vec4'>;
  readonly outputs: BoundSplatOutputs;
}

/**
 * The crowd's detail levels: a copy at level L draws every 2^L-th point of its character (the points are in no
 * spatial order in a package, so every 2^L-th is an even thinning of the whole figure), each drawn point grown to
 * cover the ones left out. Level 0 is the whole character.
 */
export const CROWD_LEVELS = 10;

/** Vec4s a crowd member's row holds in the crowd's buffer (`crowdBoundProgram`). */
export const CROWD_ROW_VEC4S = 6;

/**
 * What the crowd's program reads besides a character's chunk, in ONE buffer so the program binds eight storage
 * buffers like the character's own (the records' two, `aux`, this one, the cloud's four): the members' rows, the
 * poses and the characters' heads (each copied in once, from its head pass).
 */
interface CrowdNodes {
  /** The crowd's buffer, vec4s: rows, then poses (four vec4s a joint, a skin matrix's columns), then heads. */
  readonly data: StorageBufferNode<'vec4'>;
  /** This dispatch's character: its first row, and where its head starts (vec4s). */
  readonly rowBaseU: Node<'uint'>;
  readonly headBaseU: Node<'uint'>;
  /** The chunk's first point among the character's. */
  readonly chunkAtU: Node<'uint'>;
  /**
   * Where the chunk's even levels start in its `aux` (`crowdLevels.ts`: the header, the order, each level's entries), 0
   * for a chunk without them (its copies thinned by every 2^L-th point, whatever their row asks).
   */
  readonly levelsAtU: Node<'uint'>;
  /** Per level: its first row among the character's (rows are in level order) and how many. */
  readonly levelFirstU: readonly Node<'uint'>[];
  readonly levelCountU: readonly Node<'uint'>[];
}

/**
 * One crowd invocation's member and point: invocations run through the levels in order, each level's members
 * one after the other, each member over every 2^L-th point of the chunk.
 *
 * @param crowd The crowd's nodes.
 * @param i The invocation.
 * @param countU The chunk's points.
 * @returns Whether the invocation has a point, its member's row, level and place among the member's points of
 *   the chunk, and the point's record in the chunk.
 */
function crowdMember(crowd: CrowdNodes, i: Node<'uint'>, countU: Node<'uint'>) {
  const rem = i.toVar('crowdRem');
  const level = uint(CROWD_LEVELS).toVar('crowdLevel');
  const row = uint(0).toVar('crowdRow');
  const at = uint(0).toVar('crowdAt');
  for (let L = 0; L < CROWD_LEVELS; L++) {
    const per = countU.add(uint((1 << L) - 1)).shiftRight(uint(L));
    const span = crowd.levelCountU[L].mul(per);
    If(level.equal(uint(CROWD_LEVELS)), () => {
      If(rem.lessThan(span), () => {
        const k = rem.div(per);
        level.assign(uint(L));
        at.assign(rem.sub(k.mul(per)));
        row.assign(crowd.rowBaseU.add(crowd.levelFirstU[L]).add(k));
      }).Else(() => {
        rem.subAssign(span);
      });
    });
  }
  const inRange = level.lessThan(uint(CROWD_LEVELS)).toVar('crowdIn');
  const shift = select(inRange, level, uint(0)).toVar('crowdShift');
  const local = select(inRange, at.shiftLeft(shift), uint(0)).toVar('crowdLocal');
  return {
    inRange,
    level: shift,
    row: select(inRange, row, uint(0)).toVar('crowdRowIn'),
    at,
    local,
  };
}

/**
 * Copy skin matrices (16 floats per joint, column-major) into a bone uniform's matrices.
 *
 * @param boneValues The uniform's matrices.
 * @param matrices 16 floats per joint.
 * @returns Nothing.
 */
function copyBones(boneValues: readonly Matrix4[], matrices: Float32Array): void {
  const joints = Math.min(boneValues.length, Math.floor(matrices.length / 16));
  for (let j = 0; j < joints; j++) boneValues[j]?.fromArray(matrices, j * 16);
}

/**
 * The deformation's function: one invocation per gaussian, its record read at `local`, written
 * at `offset + local` (WebGPU) or at its own slot (WebGL, every slot written).
 *
 * @param u The uniforms.
 * @param b The buffers.
 * @param perChannel Harmonics per colour channel (the layout's degree).
 * @param webgl True on the WebGL2 fallback.
 * @param compact The program of a chunk whose every row a UV attachment covers (`compactBoundChunk`): its records in
 *   the compact layout, and the paths only an uncovered row takes (the legacy expression's: the closed mouth's plugs,
 *   the face blend, the mouth's motion and sheets, the band's caps, the fills, the body contact) left out.
 * @param crowd The crowd's program (`crowdBoundProgram`): each invocation a point of one of many copies of the
 *   character, posed from the copy's pose in the crowd's buffer, placed by its row, thinned by its level; the head
 *   read there too. Omit for one character.
 * @returns The TSL function, to `.compute()`.
 */
function deformFunction(
  u: DeformUniforms,
  b: DeformBuffers,
  perChannel: number,
  webgl: boolean,
  compact = false,
  crowd: CrowdNodes | null = null,
) {
  const { camera, weights, up, forward, open, countU, offsetU, bandAtU, shAtU } = u;
  const { floats, uints, aux, outputs } = b;
  const head = crowd ? crowd.data : b.head;
  // a float of `aux`, kept there as its bits
  const auxFloat = (at: Node<'uint'>): Node<'float'> =>
    uintBitsToFloat(aux.element(at)) as unknown as Node<'float'>;
  // a whole number of `aux`
  const auxU = (at: Node<'uint'>): Node<'uint'> => aux.element(at);
  const shCount = perChannel * 3;
  const shWords = harmonicWords(shCount);
  // 1 - smoothstep((gap - rest) / fade): a gap's closure, 1 at rest, 0 once it has grown by fade (vss.lip_seam)
  const closure = (gap: Node<'float'>, rest: Node<'float'>, fade: Node<'float'>): Node<'float'> => {
    const t = clamp(gap.sub(rest).div(fade), 0, 1);
    return float(1).sub(t.mul(t).mul(float(3).sub(t.mul(2))));
  };
  // lipShade.ts lipDiskClosure: the other lip as a facing disk, F(gap) / F(rest + slack), at most 1
  const lipDiskClosure = (gap: Node<'float'>, rest: Node<'float'>): Node<'float'> => {
    const r2 = float(LIP_DISK_R_MM * LIP_DISK_R_MM);
    const rs = rest.add(LIP_DISK_SLACK_MM);
    return min(float(1), r2.div(r2.add(gap.mul(gap))).div(r2.div(r2.add(rs.mul(rs)))));
  };
  return Fn(() => {
    // head and aux are first read inside branches (the closed mouth's, a face splat's).
    primeTextureReads(webgl, head, aux);
    const i = instanceIndex;
    // A crowd's invocation: its member and its point (crowdMember)
    const member = crowd ? crowdMember(crowd, i, countU) : null;
    // WebGL: invocation i is slot i, and the character's own slots are [offset, offset+count).
    const inRange = member
      ? member.inRange
      : webgl
        ? i.greaterThanEqual(offsetU).and(i.lessThan(offsetU.add(countU)))
        : i.lessThan(countU);
    // The member's row: its place (three rows of [A | t], A its turn times its scale), its level's fade and growth (or
    // the even levels' reach), then as bits its pose's first vec4, its first slot, its blur (a float) and its cover
    const rowAt = member ? member.row.mul(uint(CROWD_ROW_VEC4S)).toVar('memberAt') : null;
    const placeRow = (k: number): Node<'vec4'> =>
      vec4((crowd as CrowdNodes).data.element((rowAt as Node<'uint'>).add(uint(k))));
    const a0 = member ? placeRow(0).toVar('memberA0') : null;
    const a1 = member ? placeRow(1).toVar('memberA1') : null;
    const a2 = member ? placeRow(2).toVar('memberA2') : null;
    const lod = member ? placeRow(3).toVar('memberLevel') : null;
    const memberBits = member
      ? (floatBitsToUint(placeRow(4)) as unknown as Node<'uvec4'>).toVar('memberBits')
      : null;
    // its arrival (the row's sixth vec4, x): how far its one even fade has come, 1 when it is simply there
    const appear = member ? placeRow(5).x.toVar('memberAppear') : null;
    // A member's cover (its row's w; `crowdLevels.ts`): 0 every 2^L-th point, each grown by the level's one factor; 1 the
    // even order's first points, each grown to its own patch; 2 the even order's first points, each drawn as its patch.
    // A chunk without the even levels draws every member the first way.
    const cover =
      crowd && memberBits
        ? select(crowd.levelsAtU.greaterThan(uint(0)), memberBits.w, uint(0)).toVar('crowdCover')
        : null;
    // The point: a member's row of the chunk (by the even order, or every 2^L-th), or the invocation's own.
    const local = (
      member && crowd && cover
        ? select(
            cover.greaterThan(uint(0)),
            auxU(crowd.levelsAtU.add(uint(CROWD_LEVEL_HEADER_WORDS)).add(member.at)),
            member.local,
          )
        : webgl
          ? select(inRange, i.sub(offsetU), uint(0))
          : i
    ).toVar('local');
    // A crowd's skin matrices are its pose's (four vec4s a joint); one character's are its uniform's.
    const boneAt = (joint: Node<'uint'>): Node<'mat4'> => {
      if (!crowd || !memberBits) return u.bones.element(joint);
      const at = memberBits.x.add(joint.mul(uint(4)));
      return mat4(
        crowd.data.element(at),
        crowd.data.element(at.add(uint(1))),
        crowd.data.element(at.add(uint(2))),
        crowd.data.element(at.add(uint(3))),
      );
    };
    // The camera in the member's own frame (for the harmonics): A^-1 (c - t), A^-1 = A^T / s^2
    const viewFrom = (() => {
      if (!a0 || !a1 || !a2) return camera.xyz;
      const c = camera.xyz.sub(vec3(a0.w, a1.w, a2.w));
      const s2 = max(dot(a0.xyz, a0.xyz), 1e-12);
      return a0.xyz
        .mul(c.x)
        .add(a1.xyz.mul(c.y))
        .add(a2.xyz.mul(c.z))
        .div(s2)
        .toVar('memberCamera');
    })();

    // A compact chunk's rows are all UV-covered or on no legacy expression path (`classifyBoundChunk`): those paths'
    // blocks are left out of its program (the closed mouth's plugs and sheets, the face blend, the mouth's motion, the
    // band's caps, the fills, the body contact).
    const IfLegacy = compact ? ((() => undefined) as unknown as typeof If) : If;
    const floatStride = compact ? COMPACT_FLOAT_VEC4S : BOUND_FLOAT_VEC4S;
    const uintStride = compact ? COMPACT_UINT_VEC4S : BOUND_UINT_VEC4S;
    const F = (k: number): Node<'vec4'> => floats.element(local.mul(floatStride).add(k));
    const U = (k: number): Node<'uvec4'> => uints.element(local.mul(uintStride).add(k));
    const center = vec4(F(0)).toVar('center');
    const covA = vec4(F(1)).toVar('covA');
    const covB = vec4(F(2)).toVar('covB');
    const color = vec4(F(3)).toVar('color');
    const bw = vec4(F(4)).toVar('boneWeights');
    // A compact chunk keeps none of the face frame (inv0..inv2, origin) nor the face's and the lips' lanes: only the
    // legacy expression's paths read them. Its rest normal is its record's sixth vec4.
    const inv0 = (compact ? vec4(0) : vec4(F(5))).toVar('inv0');
    const inv1 = (compact ? vec4(0) : vec4(F(6))).toVar('inv1');
    const inv2 = (compact ? vec4(0) : vec4(F(7))).toVar('inv2');
    const origin = (compact ? vec4(0) : vec4(F(8))).toVar('origin');
    const joints = U(0).toVar('joints');
    const faceU = (compact ? uvec4(0) : U(1)).toVar('faceU');
    const lanes = (compact ? uvec4(0) : U(2)).toVar('lanes');

    // A member drawn by the even levels (`crowdLevels.ts`), before anything reads its point: its spread its own (cover 1)
    // or its patch's (cover 2), grown by its gaps to its level's nearest seen neighbours times the row's reach (the d d^T
    // mean: it grows towards its neighbours only, so a strap stays as narrow as it is); its centre and colour its own or
    // its patch's; its opacity what its patch lets through, spread over its drawn size (1 - exp(-depth / area)), never
    // under its own for cover 1. At level 0 that is the point itself. Between two levels a point the next level keeps
    // goes from this level's entry to the next's over the first half of the fade, and a point it leaves fades out over
    // the second half: the kept points have grown before the others go, so no gap opens on the way.
    const leaving = float(1).toVar('crowdLeaving');
    if (crowd && member && cover && lod) {
      const L = member.level;
      const fade = lod.x;
      If(cover.greaterThan(uint(0)).and(L.greaterThan(uint(0)).or(fade.greaterThan(0))), () => {
        const rank = member.at;
        const entryAt = (level: Node<'uint'>): Node<'uint'> =>
          auxU(crowd.levelsAtU.add(uint(2)).add(level)).add(rank.mul(uint(CROWD_ENTRY_WORDS)));
        const f = (e: Node<'uint'>, k: number): Node<'float'> => auxFloat(e.add(uint(k)));
        // a covariance's footprint: the square root of its second invariant (for a flat point, its two sizes' product)
        const footprint = (a: Node<'vec4'>, b: Node<'vec2'>): Node<'float'> =>
          sqrt(
            max(
              a.x.mul(a.w).sub(a.y.mul(a.y)).add(a.x.mul(b.y)).sub(a.z.mul(a.z)).add(a.w.mul(b.y)).sub(b.x.mul(b.x)),
              1e-24,
            ),
          );
        const ownA = vec4(covA).toVar('lvOwnA');
        const ownB = vec2(covB.x, covB.y).toVar('lvOwnB');
        const ownDepth = float(0)
          .sub(log(float(1).sub(clamp(color.w, 0, 0.995))))
          .mul(footprint(ownA, ownB))
          .toVar('lvOwnDepth');
        const here = L.greaterThan(uint(0));
        const e0 = select(here, entryAt(L), uint(0)).toVar('lvAt');
        const now = {
          off: select(here, vec3(f(e0, 0), f(e0, 1), f(e0, 2)), vec3(0)).toVar('lvOff'),
          sA: select(here, vec4(f(e0, 3), f(e0, 4), f(e0, 5), f(e0, 6)), ownA).toVar('lvSA'),
          sB: select(here, vec2(f(e0, 7), f(e0, 8)), ownB).toVar('lvSB'),
          gA: select(here, vec4(f(e0, 9), f(e0, 10), f(e0, 11), f(e0, 12)), vec4(0)).toVar('lvGA'),
          gB: select(here, vec2(f(e0, 13), f(e0, 14)), vec2(0)).toVar('lvGB'),
          col: select(here, vec3(f(e0, 15), f(e0, 16), f(e0, 17)), color.xyz).toVar('lvCol'),
          depth: select(here, f(e0, 18), ownDepth).toVar('lvDepth'),
        };
        const nextLevel = L.add(uint(1));
        const keptNext = countU.add(uint(1).shiftLeft(nextLevel).sub(uint(1))).shiftRight(nextLevel);
        const stays = rank.lessThan(keptNext).and(nextLevel.lessThan(uint(CROWD_LEVELS)));
        If(fade.greaterThan(0), () => {
          If(stays, () => {
            const g = clamp(fade.mul(2), 0, 1);
            const e1 = entryAt(nextLevel).toVar('lvNextAt');
            now.off.assign(mix(now.off, vec3(f(e1, 0), f(e1, 1), f(e1, 2)), g));
            now.sA.assign(mix(now.sA, vec4(f(e1, 3), f(e1, 4), f(e1, 5), f(e1, 6)), g));
            now.sB.assign(mix(now.sB, vec2(f(e1, 7), f(e1, 8)), g));
            now.gA.assign(mix(now.gA, vec4(f(e1, 9), f(e1, 10), f(e1, 11), f(e1, 12)), g));
            now.gB.assign(mix(now.gB, vec2(f(e1, 13), f(e1, 14)), g));
            now.col.assign(mix(now.col, vec3(f(e1, 15), f(e1, 16), f(e1, 17)), g));
            now.depth.assign(mix(now.depth, f(e1, 18), g));
          }).Else(() => {
            leaving.assign(float(1).sub(clamp(fade.mul(2).sub(1), 0, 1)));
          });
        });
        const reach = lod.y;
        const own = cover.equal(uint(1));
        const drawnA = select(own, ownA, now.sA).add(now.gA.mul(reach)).toVar('lvDrawnA');
        const drawnB = select(own, ownB, now.sB).add(now.gB.mul(reach)).toVar('lvDrawnB');
        const through = float(1).sub(exp(now.depth.negate().div(footprint(drawnA, drawnB))));
        covA.assign(drawnA);
        covB.assign(vec4(drawnB.x, drawnB.y, covB.z, covB.w));
        If(own, () => {
          color.assign(vec4(color.xyz, max(color.w, through)));
        }).Else(() => {
          center.assign(vec4(center.xyz.add(now.off), center.w));
          color.assign(vec4(now.col, through));
        });
      });
    }

    const vertex = (v: Node<'uint'>): Node<'vec3'> =>
      vec4(head.element(crowd ? crowd.headBaseU.add(v) : v)).xyz;
    const vertexRest = (v: Node<'uint'>): Node<'vec3'> =>
      vec3(auxFloat(v.mul(3)), auxFloat(v.mul(3).add(1)), auxFloat(v.mul(3).add(2)));
    const bandShape = (k: Node<'uint'>): Node<'vec4'> => {
      const at = bandAtU.add(k.mul(4));
      return vec4(auxFloat(at), auxFloat(at.add(1)), auxFloat(at.add(2)), auxFloat(at.add(3)));
    };

    // The Jacobian's columns, identity to start.
    const j0 = vec3(1, 0, 0).toVar('j0');
    const j1 = vec3(0, 1, 0).toVar('j1');
    const j2 = vec3(0, 0, 1).toVar('j2');
    const p = center.xyz.toVar('p');
    // Studio gazeShader.ts gmGazeCenter: rest-space radial shear before expression and tune.
    const gazeNormal = vec3(0).toVar('gazeNormal');
    const gazeShear = vec3(0).toVar('gazeShear');
    const gazeWent = vec3(0).toVar('gazeWent');
    const gazeAlong = vec3(0).toVar('gazeAlong');
    const gazeAlpha = float(1).toVar('gazeAlpha');
    If(u.surface.element(uint(0)).y.greaterThan(0.5), () => {
      Loop(2, ({ i: k }) => {
        const eye = u.surface.element(uint(k).add(uint(1)));
        const rel = p.sub(eye.xyz).toVar('eyeRel');
        const dist = length(rel).toVar('eyeDistance');
        If(gazeWent.z.equal(0).and(dist.lessThan(eye.w)), () => {
          const s = u.surface.element(uint(k).add(uint(3))).xyz;
          const ls = length(s).toVar('shearLength');
          p.addAssign(s.mul(eye.w.sub(dist)));
          gazeNormal.assign(rel.negate().div(max(dist, 1e-5)));
          gazeShear.assign(s);
          gazeAlong.assign(s.div(max(ls, 1e-6)));
          gazeWent.assign(
            vec3(length(p.sub(eye.xyz)).div(eye.w), eye.w.sub(dist).mul(ls).div(eye.w), eye.w),
          );
        });
      });
    });
    const blend = inv0.w;
    const uvCovered = uint(0).toVar('uvCovered');
    If(u.uvAtU.greaterThan(0), () => {
      uvCovered.assign(auxU(auxU(u.uvAtU.add(3)).add(local)));
    });
    const legacyExpression = uvCovered.equal(0);

    // UV-covered rows keep the file's mouth appearance, including plugs. The zero kind
    // disables hide, sheet placement and opening tests; band/fill ramps stay zero.
    // Uncovered rows (and clearing the attachment) retain the legacy rules.
    const hiddenKind = select(up.w.greaterThan(0.5).and(legacyExpression), faceU.w, uint(0)).toVar(
      'hiddenKind',
    );
    // Studio pcFace.ts only flags band/wide caps while an interior is drawn. With the
    // dark sheet, shrinking the front cloud exposes deeper points as skin specks.
    // Keep frame mode's existing caps; the studio motion option follows the studio.
    const capOn = forward.w
      .greaterThan(0.5)
      .and(open.z.lessThanEqual(0).or(u.mouth.element(uint(0)).z.lessThan(0.5)));
    const hide = float(0).toVar('hide');
    const band = float(0).toVar('band');
    const fillGap = float(0).toVar('fillGap');
    const fillRamp = float(0).toVar('fillRamp');
    const fillStep = float(0).toVar('fillStep');
    IfLegacy(hiddenKind.greaterThan(uint(0)), () => {
      const du = vertex(lanes.x).sub(vertexRest(lanes.x)).toVar('du');
      const dl = vertex(lanes.y).sub(vertexRest(lanes.y)).toVar('dl');
      const gap = max(0, dot(du.sub(dl), up.xyz)).toVar('gap');
      const ramp = smoothstep(0.0005, 0.002, gap).toVar('ramp');
      hide.assign(select(hiddenKind.greaterThanEqual(uint(3)), float(0), ramp));
      band.assign(select(hiddenKind.greaterThanEqual(uint(3)).and(capOn), ramp, float(0)));
      If(hiddenKind.equal(uint(1)), () => {
        const skinSheet = u.mouth.element(uint(0));
        // Header w points to the fill-only table; the skin always reads table zero.
        const sheetAt = select(skinSheet.z.greaterThan(0.5), uint(skinSheet.w), uint(0));
        const sheet = u.mouth.element(sheetAt);
        const hasSheet = sheet.y.greaterThan(0).and(lanes.z.greaterThan(uint(0)));
        const placement = bandShape(
          select(lanes.z.greaterThan(uint(0)), lanes.z, uint(1))
            .sub(1)
            .mul(2),
        );
        const edge = u.mouth.element(
          select(hasSheet, sheetAt.add(uint(placement.x)).add(1), uint(0)),
        );
        const localGap = max(0, edge.x.sub(edge.y));
        // The sheet's local opening is shared by the fade and the no-interior fill.
        const opening = select(hasSheet, max(gap, localGap), gap);
        hide.assign(smoothstep(0.0005, 0.002, opening));
        const middle = p.add(du.add(dl).mul(0.5)).toVar('plugMiddle');
        const push = float(0.003)
          .mul(smoothstep(0, 0.002, gap))
          .add(float(0.25).mul(min(gap, 0.03)));
        p.assign(middle.sub(forward.xyz.mul(push)));
        If(hasSheet.and(sheet.z.greaterThan(0.5)), () => {
          const mouthUp = normalize(up.xyz.sub(forward.xyz.mul(dot(up.xyz, forward.xyz))));
          const across = cross(mouthUp, forward.xyz);
          fillGap.assign(localGap);
          fillStep.assign(
            select(placement.z.greaterThan(0), localGap.div(max(placement.z, 1)), float(0)),
          );
          fillRamp.assign(smoothstep(0.0005, 0.002, localGap));
          const target = across
            .mul(sheet.x.add(placement.x.add(0.5).mul(0.001)))
            .add(mouthUp.mul(mix(edge.x, edge.y, placement.y)))
            .add(
              forward.xyz.mul(
                mix(edge.z, edge.w, placement.y).sub(
                  float(0.001).mul(smoothstep(0, 0.002, localGap)),
                ),
              ),
            );
          p.assign(mix(middle, target, fillRamp));
          hide.assign(0);
        });
      });
    });

    IfLegacy(
      blend
        .greaterThan(0)
        .and(hiddenKind.notEqual(uint(1)))
        .and(legacyExpression),
      () => {
        const a = vertex(faceU.x).toVar('a');
        const e1 = vertex(faceU.y).sub(a).toVar('e1');
        const e2 = vertex(faceU.z).sub(a).toVar('e2');
        const n = cross(e1, e2).toVar('n');
        const area = length(n).toVar('area');
        If(area.greaterThan(1e-10), () => {
          const nn = n.div(area).toVar('nn');
          // f = mat3(e1, e2, nn) * transpose(mat3(inv0, inv1, inv2)); column k is
          // e1 * inv0[k] + e2 * inv1[k] + nn * inv2[k].
          const fc = (k: 'x' | 'y' | 'z'): Node<'vec3'> =>
            e1.mul(inv0[k]).add(e2.mul(inv1[k])).add(nn.mul(inv2[k]));
          const f0 = fc('x').toVar('f0');
          const f1 = fc('y').toVar('f1');
          const f2 = fc('z').toVar('f2');
          const d = p.sub(origin.xyz).toVar('d');
          const moved = a.add(f0.mul(d.x)).add(f1.mul(d.y)).add(f2.mul(d.z));
          p.assign(mix(p, moved, blend));
          // the turn and a capped stretch, never the shear
          const s0 = length(f0).toVar('s0');
          const r0 = f0.div(max(s0, 1e-9)).toVar('r0');
          const u1 = f1.sub(r0.mul(dot(f1, r0))).toVar('u1');
          const s1 = length(u1).toVar('s1');
          const r1 = u1.div(max(s1, 1e-9)).toVar('r1');
          const r2 = cross(r0, r1).toVar('r2');
          const s2 = dot(f2, r2).abs();
          const oneMinus = float(1).sub(blend);
          j0.assign(
            vec3(1, 0, 0)
              .mul(oneMinus)
              .add(r0.mul(clamp(s0, STRETCH_MIN, STRETCH_MAX).mul(blend))),
          );
          j1.assign(
            vec3(0, 1, 0)
              .mul(oneMinus)
              .add(r1.mul(clamp(s1, STRETCH_MIN, STRETCH_MAX).mul(blend))),
          );
          j2.assign(
            vec3(0, 0, 1)
              .mul(oneMinus)
              .add(r2.mul(clamp(s2, STRETCH_MIN, STRETCH_MAX).mul(blend))),
          );
        });
      },
    );

    IfLegacy(
      up.w
        .greaterThan(0.5)
        .and(lanes.z.greaterThan(uint(0)))
        .and(hiddenKind.notEqual(uint(1)))
        .and(legacyExpression),
      () => {
        const shape = bandShape(lanes.z.sub(1).mul(2).add(1));
        const pair = bandShape(uint(shape.w));
        const ui = select(shape.w.greaterThan(0), uint(pair.x), lanes.x);
        const li = select(shape.w.greaterThan(0), uint(pair.y), lanes.y);
        const du = vertex(ui).sub(vertexRest(ui));
        const dl = vertex(li).sub(vertexRest(li));
        If(shape.w.greaterThan(0).and(pair.z.greaterThan(0)), () => {
          const ids = bandShape(uint(pair.z));
          const weights = bandShape(uint(pair.z).add(1));
          const move = vec3(0).toVar('mouthMove');
          for (const lane of ['x', 'y', 'z', 'w'] as const) {
            const id = uint(ids[lane]);
            move.addAssign(vertex(id).sub(vertexRest(id)).mul(weights[lane]));
          }
          p.assign(center.xyz.add(move));
          j0.assign(vec3(1, 0, 0));
          j1.assign(vec3(0, 1, 0));
          j2.assign(vec3(0, 0, 1));
        });
        // Studio faceShader.ts:173,181: the cap pair's gap, smoothstep 0.5..2 mm.
        band.assign(
          select(capOn, smoothstep(0.0005, 0.002, max(0, dot(du.sub(dl), up.xyz))), float(0)),
        );
      },
    );

    // open.z is the studio displacement table offset (0 retains round-6 frame motion).
    // Replace only expression motion, including uncapped mouth surface rows, before bones.
    IfLegacy(open.z.greaterThan(0).and(legacyExpression), () => {
      const at = uint(open.z).toVar('mouthMotionAt');
      const row = u.rowAtU.add(local).toVar('mouthMotionRow');
      If(row.lessThan(uint(auxFloat(at))), () => {
        const relative = uint(auxFloat(at.add(1).add(row))).toVar('mouthMotionRelative');
        If(relative.greaterThan(uint(0)), () => {
          const donorAt = at.add(relative).toVar('mouthDonorAt');
          const displacement = vec3(0).toVar('studioMouthDisplacement');
          for (let k = 0; k < 4; k++) {
            const id = uint(auxFloat(donorAt.add(k)));
            displacement.addAssign(
              vertex(id)
                .sub(vertexRest(id))
                .mul(auxFloat(donorAt.add(4 + k))),
            );
          }
          p.assign(center.xyz.add(displacement));
          j0.assign(vec3(1, 0, 0));
          j1.assign(vec3(0, 1, 0));
          j2.assign(vec3(0, 0, 1));
        });
      });
    });

    // Opt-in UV attachments win over both legacy expression paths on their covered rows.
    const uvExpression = applyUvAttachment({
      aux,
      at: u.uvAtU,
      local,
      center: center.xyz,
      position: p,
      j: [j0, j1, j2],
      covA,
      covB,
      band,
    });

    IfLegacy(hiddenKind.equal(uint(2)), () => {
      const sheet = u.mouth.element(uint(0));
      const mouthUp = normalize(up.xyz.sub(forward.xyz.mul(dot(up.xyz, forward.xyz))));
      const col = floor(dot(center.xyz, cross(mouthUp, forward.xyz)).sub(sheet.x).div(0.001));
      If(col.greaterThanEqual(0).and(col.lessThan(sheet.y)), () => {
        const edge = u.mouth.element(uint(col).add(1));
        hide.assign(max(hide, smoothstep(0.0005, 0.002, max(0, edge.x.sub(edge.y)))));
      });
    });

    // Studio mouthFill.ts:380-400: test the deformed centre against the local opening BEFORE bones.
    IfLegacy(hiddenKind.greaterThanEqual(uint(2)).and(up.w.greaterThan(0.5)), () => {
      const sheet = u.mouth.element(uint(0));
      const mouthUp = normalize(up.xyz.sub(forward.xyz.mul(dot(up.xyz, forward.xyz))));
      const across = cross(mouthUp, forward.xyz);
      const column = floor(dot(p, across).sub(sheet.x).div(0.001)).toVar('mouthColumn'); // mouthFill.ts:51 STEP_M
      If(column.greaterThanEqual(0).and(column.lessThan(sheet.y)), () => {
        const edge = u.mouth.element(uint(column).add(1)).toVar('mouthEdge');
        const height = dot(p, mouthUp);
        const gap = edge.x.sub(edge.y);
        // mouthFill.ts:70-73: HIDE_GAP_M, HIDE_IN_M, KEEP_FRONT_M (strict inset, inclusive front).
        If(
          gap
            .greaterThanEqual(0.001)
            .and(height.greaterThan(edge.y.add(0.0005)))
            .and(height.lessThan(edge.x.sub(0.0005))),
          () => {
            const t = edge.x.sub(height).div(gap);
            const front = mix(edge.z, edge.w, t).add(0.005);
            If(dot(p, forward.xyz).lessThanEqual(front), () => {
              hide.assign(1);
            });
          },
        );
        // Keep the centre-only studio rule above. Extend only capped band/wide
        // footprints, after their existing motion and before bones; no kind changes.
        const place = dot(p, across).sub(sheet.x).div(0.001).sub(0.5);
        const left = clamp(floor(place), 0, max(0, sheet.y.sub(1)));
        const right = min(left.add(1), max(0, sheet.y.sub(1)));
        const footprintEdge = mix(
          u.mouth.element(uint(left).add(1)),
          u.mouth.element(uint(right).add(1)),
          clamp(place.sub(left), 0, 1),
        ).toVar('footprintEdge');
        const footprintGap = footprintEdge.x.sub(footprintEdge.y);
        If(
          lanes.z.greaterThan(uint(0)).and(footprintGap.greaterThan(FOOTPRINT_HIDE_FROM_M)),
          () => {
            const k = lanes.z.sub(1).mul(2);
            const q = bandShape(k);
            const sizes = bandShape(k.add(1));
            const w = q.x,
              x = q.y,
              y = q.z,
              z = q.w;
            const axes = [
              vec3(
                float(1).sub(y.mul(y).add(z.mul(z)).mul(2)),
                x.mul(y).add(z.mul(w)).mul(2),
                x.mul(z).sub(y.mul(w)).mul(2),
              ),
              vec3(
                x.mul(y).sub(z.mul(w)).mul(2),
                float(1).sub(x.mul(x).add(z.mul(z)).mul(2)),
                y.mul(z).add(x.mul(w)).mul(2),
              ),
              vec3(
                x.mul(z).add(y.mul(w)).mul(2),
                y.mul(z).sub(x.mul(w)).mul(2),
                float(1).sub(x.mul(x).add(y.mul(y)).mul(2)),
              ),
            ];
            const variance = float(0).toVar('openingVariance');
            for (const [i, restAxis] of axes.entries()) {
              const axis = j0.mul(restAxis.x).add(j1.mul(restAxis.y)).add(j2.mul(restAxis.z));
              const len = max(length(axis), 1e-9);
              const unit = axis.div(len);
              const size = len
                .mul(i === 0 ? sizes.x : i === 1 ? sizes.y : sizes.z)
                .toVar(`openingSize${String(i)}`);
              If(hiddenKind.equal(uint(3)), () => {
                size.assign(mix(size, min(size, 0.0025), band));
              });
              size.assign(
                mix(size, min(size, float(0.001).div(max(dot(unit, up.xyz).abs(), 0.05))), band),
              );
              const projected = size.mul(dot(unit, mouthUp));
              variance.addAssign(projected.mul(projected));
            }
            const radius = sqrt(max(0, variance)).mul(OPENING_FOOTPRINT_SIGMAS);
            const overlap = min(
              height.add(radius).sub(footprintEdge.y).sub(0.0005),
              footprintEdge.x.sub(0.0005).sub(height).add(radius),
            );
            const t = clamp(footprintEdge.x.sub(height).div(footprintGap), 0, 1);
            const front = mix(footprintEdge.z, footprintEdge.w, t).add(0.005);
            const footprintHide = smoothstep(
              FOOTPRINT_HIDE_FROM_M,
              FOOTPRINT_HIDE_TO_M,
              footprintGap,
            )
              .mul(smoothstep(0, FOOTPRINT_OVERLAP_M, overlap))
              .mul(smoothstep(0, FOOTPRINT_DEPTH_FADE_M, front.sub(dot(p, forward.xyz))));
            hide.assign(max(hide, footprintHide));
          },
        );
      });
    });

    // The lip seam (lipShade.ts seamShade): a band row's closure w from its gap to the other lip's
    // nearest vertex (a corner's, side 2, to the farther lip), in the head's space before the bones,
    // by the lip as a facing disk (lipDiskClosure); its colour factor 1 - k w with its own trained k,
    // no donors' mix.
    const row = u.rowAtU.add(local).toVar('row');
    const seam = float(1).toVar('seam');
    const wseam = float(-1).toVar('wseam');
    const donor = vec3(0).toVar('donor');
    If(row.lessThan(u.nSeamU), () => {
      const s = u.seamAtU.add(row.mul(uint(SEAM_WORDS))).toVar('seamAt');
      const side = uint(auxFloat(s).add(0.5)).toVar('seamSide');
      donor.assign(
        vec3(auxFloat(s.add(uint(6))), auxFloat(s.add(uint(7))), auxFloat(s.add(uint(8)))),
      );
      const gap = float(0).toVar('seamGap');
      for (const l of [0, 1]) {
        // a lip's own rows skip their own lip
        If(side.notEqual(uint(l)), () => {
          const from = l === 0 ? uint(0) : u.nLip0U;
          const to = l === 0 ? u.nLip0U : u.nLip0U.add(u.nLip1U);
          const best = float(1e30).toVar(`seamBest${String(l)}`);
          Loop(
            { start: from, end: to, type: 'uint', condition: '<' },
            ({ i: q }: { i: Node<'uint'> }) => {
              const d = vertex(auxU(u.lipsAtU.add(q))).sub(p);
              best.assign(min(best, dot(d, d)));
            },
          );
          gap.assign(max(gap, sqrt(best).mul(1000)));
        });
      }
      const w = lipDiskClosure(gap, auxFloat(s.add(uint(1)))).toVar('seamW');
      seam.assign(float(1).sub(auxFloat(s.add(uint(2))).mul(w)));
    });

    // Linear blend skinning.
    const skin = boneAt(joints.x)
      .mul(bw.x)
      .add(boneAt(joints.y).mul(bw.y))
      .add(boneAt(joints.z).mul(bw.z))
      .add(boneAt(joints.w).mul(bw.w))
      .toVar('skin');
    // pcSkin's gmRot/SH basis is unchanged by surface tune and gaze shear.
    const sh0 = skin
      .mul(vec4(select(uvExpression.covered, uvExpression.turn0, j0), 0))
      .xyz.toVar('surfaceSh0');
    const sh1 = skin
      .mul(vec4(select(uvExpression.covered, uvExpression.turn1, j1), 0))
      .xyz.toVar('surfaceSh1');
    // gmGazeCov acts on the expressed covariance before gmTuneCov: Jg * Jface.
    If(gazeWent.z.greaterThan(0), () => {
      for (const col of [j0, j1, j2]) col.addAssign(gazeShear.mul(dot(gazeNormal, col)));
      const along = skin.mul(vec4(gazeAlong, 0)).xyz.toVar('gazePosedAlong');
      const v = vec3(
        dot(along, skin.mul(vec4(j0, 0)).xyz),
        dot(along, skin.mul(vec4(j1, 0)).xyz),
        dot(along, skin.mul(vec4(j2, 0)).xyz),
      ).toVar('gazeCovDirection');
      const sigmaV = vec3(
        dot(vec3(covA.x, covA.y, covA.z), v),
        dot(vec3(covA.y, covA.w, covB.x), v),
        dot(vec3(covA.z, covB.x, covB.y), v),
      );
      const reach = gazeWent.x.add(
        sqrt(max(dot(v, sigmaV), 0))
          .mul(1.5)
          .div(gazeWent.z),
      );
      const header = u.surface.element(uint(0));
      gazeAlpha.assign(
        float(1).sub(smoothstep(header.z, header.w, reach).mul(smoothstep(0.1, 0.3, gazeWent.y))),
      );
    });

    // Studio pcSkin.ts modifySplatCenter / gmTuneCov: normalized weighted [A-I | offset].
    // p' = p + D * vec4(p,1); Sigma' = A Sigma A^T, A = I + D.xyz.
    If(u.surface.element(uint(0)).x.greaterThan(0.5), () => {
      const ws = bw.x.add(bw.y).add(bw.z).add(bw.w).toVar('surfaceWeight');
      const r0 = vec4(0).toVar('surfaceRow0');
      const r1 = vec4(0).toVar('surfaceRow1');
      const r2 = vec4(0).toVar('surfaceRow2');
      // Unbound rows use Root (slot 0), as pcSkin's gmTuneRoot does.
      If(ws.lessThanEqual(0), () => {
        r0.assign(u.surface.element(uint(5)));
        r1.assign(u.surface.element(uint(6)));
        r2.assign(u.surface.element(uint(7)));
      }).Else(() => {
        for (const k of ['x', 'y', 'z', 'w'] as const) {
          const w = bw[k].div(ws);
          If(w.greaterThan(0), () => {
            const at = joints[k].mul(uint(3)).add(uint(5));
            r0.addAssign(u.surface.element(at).mul(w));
            r1.addAssign(u.surface.element(at.add(uint(1))).mul(w));
            r2.addAssign(u.surface.element(at.add(uint(2))).mul(w));
          });
        }
      });
      const c4 = vec4(p, 1).toVar('surfaceCenter');
      p.addAssign(vec3(dot(r0, c4), dot(r1, c4), dot(r2, c4)));
      for (const col of [j0, j1, j2]) {
        col.addAssign(vec3(dot(r0.xyz, col), dot(r1.xyz, col), dot(r2.xyz, col)));
      }
    });

    p.assign(skin.mul(vec4(p, 1)).xyz);
    j0.assign(skin.mul(vec4(j0, 0)).xyz);
    j1.assign(skin.mul(vec4(j1, 0)).xyz);
    j2.assign(skin.mul(vec4(j2, 0)).xyz);

    // The body contact shadow (lipShade.ts, vss.contact_seam): a contact row's closure from the gap to
    // the nearest of its candidate cage vertices, posed (each its rest place, or the expressed head's
    // where it is a head vertex, skinned by its own joints); the facing ratio squared where it fades
    // more (its rest facing s0 at or over s0Min); the factor 1 - k wc on top of the seam's.
    IfLegacy(
      row
        .greaterThanEqual(u.contactStartU)
        .and(row.lessThan(u.contactStartU.add(u.nContactU)))
        .and(legacyExpression),
      () => {
        const jc = row.sub(u.contactStartU).toVar('contactRow');
        const c = u.contactAtU.add(jc.mul(uint(CONTACT_WORDS))).toVar('contactAt');
        const fade = auxFloat(c.add(uint(2))).toVar('contactFade');
        const s0 = auxFloat(c.add(uint(3))).toVar('contactS0');
        const nRest = vec3(
          auxFloat(c.add(uint(4))),
          auxFloat(c.add(uint(5))),
          auxFloat(c.add(uint(6))),
        );
        const nNow = skin.mul(vec4(nRest, 0)).xyz.toVar('contactNormal');
        const tn = nNow.div(max(length(nNow), 1e-12)).toVar('contactUnit');
        const best = float(1e30).toVar('contactBest');
        const face = float(0).toVar('contactFace');
        const candAt = u.candAtU.add(jc.mul(u.candPerRowU)).toVar('contactCand');
        Loop(
          { start: uint(0), end: u.candPerRowU, type: 'uint', condition: '<' },
          ({ i: t }: { i: Node<'uint'> }) => {
            const id = auxU(candAt.add(t)).toVar('candId');
            If(id.notEqual(uint(NONE)), () => {
              const o = u.cageAtU.add(id.mul(uint(CAGE_WORDS))).toVar('cageAt');
              const x = vec3(auxFloat(o), auxFloat(o.add(uint(1))), auxFloat(o.add(uint(2)))).toVar(
                'cageRest',
              );
              const hv = auxU(o.add(uint(3))).toVar('cageHead');
              If(hv.notEqual(uint(NONE)), () => {
                x.assign(vertex(hv));
              });
              const m = boneAt(auxU(o.add(uint(4))))
                .mul(auxFloat(o.add(uint(8))))
                .add(boneAt(auxU(o.add(uint(5)))).mul(auxFloat(o.add(uint(9)))))
                .add(boneAt(auxU(o.add(uint(6)))).mul(auxFloat(o.add(uint(10)))))
                .add(boneAt(auxU(o.add(uint(7)))).mul(auxFloat(o.add(uint(11)))))
                .toVar('cageSkin');
              const d = m.mul(vec4(x, 1)).xyz.sub(p).toVar('cageD');
              best.assign(min(best, dot(d, d)));
              const r = max(length(d), 1e-9).toVar('cageR');
              face.addAssign(max(dot(d.div(r), tn), 0).mul(exp(r.mul(-1000).div(fade))));
            });
          },
        );
        const wc = closure(sqrt(best).mul(1000), auxFloat(c), fade).toVar('contactW');
        If(s0.greaterThan(0).and(s0.greaterThanEqual(u.s0MinU)), () => {
          const fr = clamp(face.div(s0), 0, 1);
          wc.assign(min(wc, fr.mul(fr)));
        });
        seam.mulAssign(float(1).sub(auxFloat(c.add(uint(1))).mul(wc)));
      },
    );

    // The rest covariance as three rows (symmetric), or a band splat's own turn and sizes.
    const c0 = vec3(covA.x, covA.y, covA.z).toVar('sigma0');
    const c1 = vec3(covA.y, covA.w, covB.x).toVar('sigma1');
    const c2 = vec3(covA.z, covB.x, covB.y).toVar('sigma2');
    // c = J Sigma J^T, from J's rows.
    const jr0 = vec3(j0.x, j1.x, j2.x).toVar('jr0');
    const jr1 = vec3(j0.y, j1.y, j2.y).toVar('jr1');
    const jr2 = vec3(j0.z, j1.z, j2.z).toVar('jr2');
    const sigma = (v: Node<'vec3'>): Node<'vec3'> => vec3(dot(c0, v), dot(c1, v), dot(c2, v));
    const t0 = sigma(jr0).toVar('t0');
    const t1 = sigma(jr1).toVar('t1');
    const t2 = sigma(jr2).toVar('t2');
    const final0 = vec3(dot(jr0, t0), dot(jr0, t1), dot(jr0, t2)).toVar('final0');
    const final1 = vec3(dot(jr1, t0), dot(jr1, t1), dot(jr1, t2)).toVar('final1');
    const final2 = vec3(dot(jr2, t0), dot(jr2, t1), dot(jr2, t2)).toVar('final2');
    IfLegacy(band.greaterThan(0).and(lanes.z.greaterThan(uint(0))), () => {
      const k = lanes.z.sub(uint(1)).mul(2);
      const q = bandShape(k).toVar('bandQ');
      const sizes = bandShape(k.add(1)).xyz;
      const w = q.x,
        x = q.y,
        y = q.z,
        z = q.w;
      const restAxes = [
        vec3(
          float(1).sub(y.mul(y).add(z.mul(z)).mul(2)),
          x.mul(y).add(z.mul(w)).mul(2),
          x.mul(z).sub(y.mul(w)).mul(2),
        ),
        vec3(
          x.mul(y).sub(z.mul(w)).mul(2),
          float(1).sub(x.mul(x).add(z.mul(z)).mul(2)),
          y.mul(z).add(x.mul(w)).mul(2),
        ),
        vec3(
          x.mul(z).add(y.mul(w)).mul(2),
          y.mul(z).sub(x.mul(w)).mul(2),
          float(1).sub(x.mul(x).add(y.mul(y)).mul(2)),
        ),
      ];
      const headUp = normalize(skin.mul(vec4(up.xyz, 0)).xyz).toVar('bandUp');
      final0.assign(vec3(0));
      final1.assign(vec3(0));
      final2.assign(vec3(0));
      for (const [i, restAxis] of restAxes.entries()) {
        const axis = j0
          .mul(restAxis.x)
          .add(j1.mul(restAxis.y))
          .add(j2.mul(restAxis.z))
          .toVar(`bandAxis${String(i)}`);
        const len = max(length(axis), 1e-9);
        const unit = axis.div(len);
        const size = len
          .mul(i === 0 ? sizes.x : i === 1 ? sizes.y : sizes.z)
          .toVar(`bandSize${String(i)}`);
        // Studio faceShader.ts:64,173: 2.5 mm band cap on the DEFORMED size, 0.5..2 mm smoothstep.
        If(hiddenKind.equal(uint(3)), () => {
          size.assign(mix(size, min(size, 0.0025), band));
        });
        // Studio faceShader.ts:65,179-181: 1 mm projected head-up per axis, share floor 0.05, same ramp.
        const share = max(dot(unit, headUp).abs(), 0.05);
        size.assign(mix(size, min(size, float(0.001).div(share)), band));
        const a = unit.mul(size);
        final0.addAssign(a.mul(a.x));
        final1.addAssign(a.mul(a.y));
        final2.addAssign(a.mul(a.z));
      }
    });
    IfLegacy(fillRamp.greaterThan(0), () => {
      const fw = normalize(skin.mul(vec4(forward.xyz, 0)).xyz);
      const rawUp = skin.mul(vec4(up.xyz, 0)).xyz;
      const vertical = normalize(rawUp.sub(fw.mul(dot(rawUp, fw))));
      const horizontal = cross(vertical, fw);
      // The studio radius alone undersamples sparse exports: five plugs cannot cover a 16 mm column.
      // Overlap neighbouring rows by their actual spacing, including columns with five versus six plugs.
      const sizes = [
        float(0.0008),
        max(clamp(fillGap.mul(0.04), 0.0003, 0.0012), fillStep.mul(0.75)),
        float(0.0004),
      ];
      const disc = [vec3(0).toVar('fillC0'), vec3(0).toVar('fillC1'), vec3(0).toVar('fillC2')];
      [horizontal, vertical, fw].forEach((axis, i) => {
        const a = axis.mul(sizes[i]);
        disc[0].addAssign(a.mul(a.x));
        disc[1].addAssign(a.mul(a.y));
        disc[2].addAssign(a.mul(a.z));
      });
      final0.assign(mix(final0, disc[0], fillRamp));
      final1.assign(mix(final1, disc[1], fillRamp));
      final2.assign(mix(final2, disc[2], fillRamp));
    });

    // Colour: the view direction in the joint frame, orthonormalised.
    const rgb = color.xyz.toVar('rgb');
    if (perChannel > 0) {
      const rx = normalize(sh0).toVar('rx');
      const rz = normalize(cross(rx, sh1)).toVar('rz');
      const ry = cross(rz, rx).toVar('ry');
      const v = p.sub(viewFrom).toVar('toSplat');
      const dir = normalize(vec3(dot(rx, v), dot(ry, v), dot(rz, v))).toVar('dir');
      const { x, y, z } = { x: dir.x, y: dir.y, z: dir.z };
      const basis: Node<'float'>[] = [
        y.mul(-SH_C[0]),
        z.mul(SH_C[0]),
        x.mul(-SH_C[0]),
        x.mul(y).mul(SH_C[1]),
        y.mul(z).mul(-SH_C[1]),
        z.mul(z).mul(2).sub(x.mul(x)).sub(y.mul(y)).mul(SH_C[2]),
        x.mul(z).mul(-SH_C[1]),
        x.mul(x).sub(y.mul(y)).mul(SH_C[3]),
        y.mul(x.mul(x).mul(3).sub(y.mul(y))).mul(-SH_C[4]),
        x.mul(y).mul(z).mul(SH_C[5]),
        y.mul(z.mul(z).mul(4).sub(x.mul(x)).sub(y.mul(y))).mul(-SH_C[6]),
        z.mul(z.mul(z).mul(2).sub(x.mul(x).mul(3)).sub(y.mul(y).mul(3))).mul(SH_C[7]),
        x.mul(z.mul(z).mul(4).sub(x.mul(x)).sub(y.mul(y))).mul(-SH_C[6]),
        z.mul(x.mul(x).sub(y.mul(y))).mul(SH_C[8]),
        x.mul(x.mul(x).sub(y.mul(y).mul(3))).mul(-SH_C[4]),
      ];
      // The gaussian's harmonic bytes: each word read once, its four bytes taken, each byte
      // read back on its harmonic's step, `(byte - 127) * step`, as the packed file's own decode.
      const base = shAtU.add(shCount).add(local.mul(shWords)).toVar('shBase');
      const words = Array.from({ length: shWords }, (_, w) =>
        aux.element(base.add(w)).toVar(`shWord${String(w)}`),
      );
      const harmonic = (c: number): Node<'float'> =>
        float(words[c >> 2].shiftRight(uint((c & 3) * 8)).bitAnd(uint(255)))
          .sub(SH_LEVELS)
          .mul(auxFloat(shAtU.add(c)));
      for (let k = 0; k < perChannel; k++) {
        const b = basis[k];
        rgb.addAssign(
          vec3(harmonic(k), harmonic(perChannel + k), harmonic(2 * perChannel + k)).mul(b),
        );
      }
    }
    // DEC1's change of colour (its rows' answer, the file's colour units; 0 elsewhere), before the clamp as the studio
    // folds it into the shade's rule (uvBind.ts putDecodeFrame)
    rgb.addAssign(uvExpression.decoderColor);
    // The lip shade's colour (vss.lip_seam.shade, the viewer's projection): the colour clamped, the
    // donors mixed in by the seam's closure, then the factors.
    rgb.assign(clamp(rgb, 0, 1));
    If(wseam.greaterThanEqual(0).and(wseam.lessThan(1)), () => {
      rgb.assign(rgb.mul(wseam).add(donor.mul(float(1).sub(wseam))));
    });
    rgb.mulAssign(seam);

    // A pose correction (corrective.ts LANE) and the hidden points' fade.
    const slot = uint(clamp(covB.z, 0, 3)).toVar('slot');
    const cw = select(
      slot.greaterThanEqual(uint(2)),
      select(slot.equal(uint(3)), weights.w, weights.z),
      select(slot.equal(uint(1)), weights.y, weights.x),
    ).toVar('correction');
    const alpha = select(
      covB.w.greaterThan(0.5),
      color.w.mul(cw),
      color.w.mul(mix(float(1), center.w, cw)),
    )
      .mul(float(1).sub(hide))
      .mul(uvExpression.decoderOpacity)
      .toVar('alpha');

    IfLegacy(fillGap.greaterThan(0), () => {
      // faceShader.ts gmFaceColor: dark warm red, opacity approaches one as the hole opens.
      const dark = smoothstep(0.0005, 0.004, fillGap);
      rgb.assign(mix(rgb, vec3(0.17, 0.06, 0.06), dark.mul(0.9)));
      alpha.assign(mix(alpha, float(1), dark));
    });

    If(gazeWent.z.greaterThan(0), () => {
      alpha.mulAssign(gazeAlpha);
    });

    // A crowd member's level: the points the next level up keeps (every 2^(L+1)-th) grow as the level rises toward
    // it, the others fade out, so a copy thins and thickens without a step (the row's x the fade, y and z the growth
    // of the points kept and of the points fading, w how much of it goes to opacity). The covariance is scaled below,
    // with the place.
    const lodGrow = float(1).toVar('lodGrow');
    if (member && lod && crowd && cover) {
      If(cover.equal(uint(0)), () => {
        const kept = crowd.chunkAtU
          .add(local)
          .bitAnd(uint(2).shiftLeft(member.level).sub(uint(1)))
          .equal(uint(0));
        alpha.mulAssign(select(kept, float(1), float(1).sub(lod.x)));
        lodGrow.assign(select(kept, lod.y, lod.z));
        // part of the cover is taken by opacity rather than size, so the outline does not swell (w: its share)
        alpha.mulAssign(pow(lodGrow, lod.w));
      }).Else(() => {
        alpha.mulAssign(leaving);
      });
    }

    // The depth of field (the row's last vec4's z, a float's bits: the blur's square, metres^2, in the crowd's frame; 0
    // for none): the copy's points widened by it, each blurred as a lens blurs it, and their opacity lowered so each
    // keeps what it covers as seen from the camera (the square root of the determinant of its spread seen from there,
    // v^T adj(S) v, before over after; adj(S + t I) = adj(S) + t (tr S I - S) + t^2 I).
    if (a0 && memberBits) {
      const blurSquare = uintBitsToFloat(memberBits.z) as unknown as Node<'float'>;
      If(blurSquare.greaterThan(0), () => {
        const t = blurSquare.div(max(dot(a0.xyz, a0.xyz), 1e-12)).toVar('blurT');
        const v = normalize(p.sub(viewFrom)).toVar('blurView');
        const c00 = final0.x,
          c01 = final0.y,
          c02 = final0.z,
          c11 = final1.y,
          c12 = final1.z,
          c22 = final2.z;
        const seen = v.x
          .mul(v.x)
          .mul(c11.mul(c22).sub(c12.mul(c12)))
          .add(v.y.mul(v.y).mul(c00.mul(c22).sub(c02.mul(c02))))
          .add(v.z.mul(v.z).mul(c00.mul(c11).sub(c01.mul(c01))))
          .add(v.x.mul(v.y).mul(2).mul(c02.mul(c12).sub(c01.mul(c22))))
          .add(v.x.mul(v.z).mul(2).mul(c01.mul(c12).sub(c02.mul(c11))))
          .add(v.y.mul(v.z).mul(2).mul(c01.mul(c02).sub(c00.mul(c12))))
          .toVar('blurSeen');
        const along = dot(v, vec3(dot(final0, v), dot(final1, v), dot(final2, v)));
        const blurred = seen.add(t.mul(c00.add(c11).add(c22).sub(along))).add(t.mul(t));
        alpha.mulAssign(sqrt(max(seen, 0).div(max(blurred, 1e-30))));
        final0.assign(final0.add(vec3(t, 0, 0)));
        final1.assign(final1.add(vec3(0, t, 0)));
        final2.assign(final2.add(vec3(0, 0, t)));
      });
    }

    // A member arriving (the studio's materialise, a character drawn only whole): all its points thicken together as a
    // mist does, each one's opacity 1 - (1 - a)^k at the arrival's share k, so the surface in front is near opaque early
    // and what lies behind it barely shows through on the way in (the studio's glsl.ts even fade).
    if (appear) {
      If(appear.lessThan(1), () => {
        alpha.assign(float(1).sub(pow(max(float(1).sub(alpha), 1e-4), max(appear, 0))));
      });
    }

    // pack4x8unorm by hand: GLSL ES 3.00 has no packUnorm4x8.
    const byte = (v: Node<'float'>): Node<'uint'> => uint(floor(clamp(v, 0, 1).mul(255).add(0.5)));
    const packed = byte(rgb.x)
      .bitOr(byte(rgb.y).shiftLeft(uint(8)))
      .bitOr(byte(rgb.z).shiftLeft(uint(16)))
      .bitOr(byte(alpha).shiftLeft(uint(24)));

    // A crowd member's place: the centre A p + t, the covariance A S A^T (times its level's growth).
    if (a0 && a1 && a2) {
      const s0 = final0.mul(a0.x).add(final1.mul(a0.y)).add(final2.mul(a0.z)).toVar('placedS0');
      const s1 = final0.mul(a1.x).add(final1.mul(a1.y)).add(final2.mul(a1.z)).toVar('placedS1');
      const s2 = final0.mul(a2.x).add(final1.mul(a2.y)).add(final2.mul(a2.z)).toVar('placedS2');
      const c00 = dot(a0.xyz, s0).mul(lodGrow),
        c01 = dot(a1.xyz, s0).mul(lodGrow),
        c02 = dot(a2.xyz, s0).mul(lodGrow),
        c11 = dot(a1.xyz, s1).mul(lodGrow),
        c12 = dot(a2.xyz, s1).mul(lodGrow),
        c22 = dot(a2.xyz, s2).mul(lodGrow);
      const placed = vec3(
        dot(a0.xyz, p).add(a0.w),
        dot(a1.xyz, p).add(a1.w),
        dot(a2.xyz, p).add(a2.w),
      );
      p.assign(placed);
      final0.assign(vec3(c00, c01, c02));
      final1.assign(vec3(c01, c11, c12));
      final2.assign(vec3(c02, c12, c22));
    }
    const outCenter = vec4(p, 1);
    const outCovA = vec4(final0.x, final0.y, final0.z, final1.y);
    // The surface direction the lighting reads (the fork's edit 37): the rest normal turned with
    // the body, octahedral in covarianceB's two spare lanes, each moved by 2 so that 0 says
    // "none" (a character packed without normals lights from its covariance, as before).
    // Turned by the joints alone: a face point's own triangle turns by tens of degrees from one
    // point to the next (its covariance hides it, a normal does not; seen on Ari).
    const nRest = (compact ? F(5).xyz : vec3(inv1.w, inv2.w, origin.w)).toVar('nRest');
    const nSkinned = skin.mul(vec4(nRest, 0)).xyz;
    const nNow = (
      a0 && a1 && a2
        ? vec3(dot(a0.xyz, nSkinned), dot(a1.xyz, nSkinned), dot(a2.xyz, nSkinned))
        : nSkinned
    ).toVar('nNow');
    const nLength = length(nNow).toVar('nLength');
    const nUnit = nNow.div(max(nLength, 1e-9)).toVar('nUnit');
    const octSum = nUnit.x.abs().add(nUnit.y.abs()).add(nUnit.z.abs());
    const oct = vec3(nUnit.x.div(octSum), nUnit.y.div(octSum), nUnit.z).toVar('oct');
    const fold = (a: Node<'float'>, b: Node<'float'>): Node<'float'> =>
      float(1)
        .sub(b.abs())
        .mul(select(a.greaterThanEqual(0), float(1), float(-1)));
    const octX = select(oct.z.lessThan(0), fold(oct.x, oct.y), oct.x);
    const octY = select(oct.z.lessThan(0), fold(oct.y, oct.x), oct.y);
    const hasNormal = nLength.greaterThan(1e-6);
    const outCovB = vec4(
      final1.z,
      final2.z,
      select(hasNormal, octX.add(2), float(0)),
      select(hasNormal, octY.add(2), float(0)),
    );
    if (webgl) {
      // Every output written by every invocation: slots outside the character are invisible.
      outputs.center.element(i).assign(select(inRange, outCenter, vec4(0)));
      outputs.covarianceA.element(i).assign(select(inRange, outCovA, vec4(0)));
      outputs.covarianceB.element(i).assign(select(inRange, outCovB, vec4(0)));
      outputs.color.element(i).assign(select(inRange, packed, uint(0)));
    } else {
      If(inRange, () => {
        // a crowd member's slots: its first, then its points of the chunks before this one at its level
        const out =
          member && memberBits && crowd
            ? memberBits.y.add(crowd.chunkAtU.shiftRight(member.level)).add(member.at)
            : i.add(offsetU);
        outputs.center.element(out).assign(outCenter);
        outputs.covarianceA.element(out).assign(outCovA);
        outputs.covarianceB.element(out).assign(outCovB);
        outputs.color.element(out).assign(packed);
      });
    }
  });
}

/**
 * Build the deformation node for one character.
 *
 * @param o The character's fixed inputs and the sink's outputs.
 * @returns The node and its per-frame values.
 * @example
 * ```ts
 * const bound = createBoundSplatNode({ inputs, offset: range.offset, joints, bandAt, head,
 *   outputs: sink.nodes, storageCapacity: sink.storageCapacity, webgl });
 * bound.setBones(matrices);
 * renderer.compute(bound.compute);
 * ```
 */
export function createBoundSplatNode(o: BoundSplatNodeOptions): BoundSplatNode {
  const { offset, webgl } = o;
  const { count, shCount, shAt } = o.inputs;
  const attributes: StorageInstancedBufferAttribute[] = [];
  // Every buffer under a fixed name: the text is then the same for every character of a layout.
  const input = <T extends 'vec4' | 'uvec4' | 'uint'>(
    array: Float32Array | Uint32Array,
    itemSize: number,
    type: T,
    name: string,
  ): StorageBufferNode<T> => {
    const attribute = new StorageInstancedBufferAttribute(array, itemSize);
    attributes.push(attribute);
    const node = storage(attribute, type, array.length / itemSize).toReadOnly();
    node.setName(name);
    if (webgl) node.setPBO(true);
    return node as unknown as StorageBufferNode<T>;
  };
  const floats = input(o.inputs.floats, 4, 'vec4', 'aosrigRecordsF');
  const uints = input(o.inputs.uints, 4, 'uvec4', 'aosrigRecordsU');
  // The head at rest and the band shapes, the harmonics' steps and their bytes, in one buffer
  // (`auxWords`): with the records' two, the head pass's output and the sink's four, the node binds
  // eight storage buffers, the most a WebGPU device allows a page that asks for no limits.
  const aux = input(o.inputs.extra, 1, 'uint', 'aosrigAux');

  const u = deformUniforms(o.joints, o.mouthData?.length);
  o.mouthData?.forEach((v, i) => u.mouthValues[i].copy(v));
  u.countU.value = count;
  u.offsetU.value = offset;
  u.bandAtU.value = o.bandAt;
  u.shAtU.value = shAt;
  // one node over the whole character: its rows start at 0, its tables where the inputs put them
  pointShade(u, o.shade ?? NO_LIP_SHADE, o.inputs.shadeAt, 0);
  const deform = deformFunction(
    u,
    { floats, uints, aux, head: o.head, outputs: o.outputs },
    Math.floor(shCount / 3),
    webgl,
  );

  const compute = deform().compute(webgl ? o.storageCapacity : count, [64]);

  return {
    compute,
    mouthData: u.mouthValues,
    camera: u.cameraValue,
    weights: u.weightsValue,
    up: u.upValue,
    forward: u.forwardValue,
    open: u.openValue,
    setBones(matrices) {
      copyBones(u.boneValues, matrices);
    },
    setSurface(data) {
      for (let i = 0; i < u.surfaceValues.length; i++) {
        if (data) u.surfaceValues[i].fromArray(data, i * 4);
        else u.surfaceValues[i].set(0, 0, 0, 0);
      }
    },
    attributes,
  };
}

/**
 * The compact records of a chunk every row of which a UV attachment covers (`compactBoundChunk`): six `vec4`s of
 * floats (centre, covariance A, covariance B, colour, bone weights, rest normal) and one `uvec4` (the joints), 112
 * bytes a gaussian instead of 192. The lift reads every record each frame; on an Intel Arc iGPU (1.57 M
 * gaussians) moving the records was about three quarters of its time.
 */
export const COMPACT_FLOAT_VEC4S = 6;
/** The compact records' integers: the joints alone. */
export const COMPACT_UINT_VEC4S = 1;

/** Gaussians in one chunk of the deformation's inputs on WebGPU: one dispatch, its own buffers. */
export const BOUND_CHUNK = 262144;

/** Gaussians written per slice before a pause, while a chunk's inputs are filled. */
export const BOUND_SLICE = 16384;
const SPLIT_SLICE = BOUND_SLICE;

/** One chunk of a character's inputs on WebGPU (`createChunkedInputs`). */
export interface BoundChunk {
  /** Its first gaussian among the character's. */
  readonly at: number;
  /** Its gaussians. */
  readonly count: number;
  /** Its three input attributes (the records' floats, their integers, `aux`), once it is full. */
  readonly attributes: readonly StorageInstancedBufferAttribute[];
  /** Where the lip shade's tables start in its `aux`, 0 for a chunk without them (its rows are past the bands). */
  readonly shadeAt: number;
  /** Runtime UV tables in this chunk, absent until explicitly attached. */
  readonly uvAt?: number;
  /** The attachment covers every row of this chunk (`createUvAttachmentGpu`). */
  readonly uvFull?: boolean;
  /**
   * Its first two attributes are the compact records (`compactBoundChunk`): drawn by the compact program, as every
   * row is UV-covered or takes no legacy expression path (`classifyBoundChunk`).
   */
  readonly compact?: boolean;
  /** A crowd's copy of the chunk only: where its even levels start in its `aux` (`crowdLevels.ts`). */
  readonly crowdLevelsAt?: number;
}

/**
 * The pass that repacks a chunk's records into the compact layout ({@link COMPACT_FLOAT_VEC4S}), once, on the GPU.
 *
 * @param chunk A full chunk (its records on the GPU).
 * @returns The pass and the two attributes it fills, to put in the chunk's place of its first two.
 */
export function compactBoundChunk(chunk: BoundChunk): {
  readonly node: ComputeNode;
  readonly attributes: readonly [StorageInstancedBufferAttribute, StorageInstancedBufferAttribute];
} {
  const n = chunk.count;
  const [floatsAttr, uintsAttr] = chunk.attributes;
  const floatsIn = storage(floatsAttr, 'vec4', floatsAttr.count).toReadOnly();
  const uintsIn = storage(uintsAttr, 'uvec4', uintsAttr.count).toReadOnly();
  const floats = new StorageInstancedBufferAttribute(
    new Float32Array(Math.max(1, n * COMPACT_FLOAT_VEC4S * 4)),
    4,
  );
  const uints = new StorageInstancedBufferAttribute(
    new Uint32Array(Math.max(1, n * COMPACT_UINT_VEC4S * 4)),
    4,
  );
  const floatsOut = storage(floats, 'vec4', floats.count);
  const uintsOut = storage(uints, 'uvec4', uints.count);
  const node = Fn(() => {
    const i = instanceIndex;
    If(i.lessThan(uint(n)), () => {
      const from = i.mul(BOUND_FLOAT_VEC4S).toVar('compactFrom');
      const to = i.mul(COMPACT_FLOAT_VEC4S).toVar('compactTo');
      for (let k = 0; k < 5; k++)
        floatsOut.element(to.add(k)).assign(floatsIn.element(from.add(k)));
      floatsOut
        .element(to.add(5))
        .assign(
          vec4(
            floatsIn.element(from.add(6)).w,
            floatsIn.element(from.add(7)).w,
            floatsIn.element(from.add(8)).w,
            0,
          ),
        );
      uintsOut.element(i).assign(uintsIn.element(i.mul(BOUND_UINT_VEC4S)));
    });
  })().compute(Math.max(1, n), [64]);
  return { node, attributes: [floats, uints] };
}

/**
 * The pass that counts a chunk's rows the compact program could not draw: a row the UV attachment leaves uncovered
 * that takes one of the legacy expression's paths (a face blend, the closed mouth's plugs or sheets, a lip band, the
 * body contact, the studio's mouth motion). A chunk whose count is 0 is drawn by the compact program as it is drawn
 * by the full one: its uncovered rows are skinned by their bones alone, every legacy path's test false for them.
 *
 * @param chunk A full chunk, its UV tables attached (`createUvAttachmentGpu`).
 * @param shade The lip shade's layout (its contact rows), or {@link NO_LIP_SHADE}.
 * @param motionAt Where the studio's mouth motion table starts in `aux`, 0 for none.
 * @returns The pass and the one-word result it counts into (read back after the pass ran).
 */
export function classifyBoundChunk(
  chunk: BoundChunk,
  shade: LipShadeLayout,
  motionAt: number,
): { readonly node: ComputeNode; readonly result: StorageInstancedBufferAttribute } {
  const n = chunk.count;
  const [floatsAttr, uintsAttr, auxAttr] = chunk.attributes;
  const floats = storage(floatsAttr, 'vec4', floatsAttr.count).toReadOnly();
  const uints = storage(uintsAttr, 'uvec4', uintsAttr.count).toReadOnly();
  const aux = storage(auxAttr, 'uint', auxAttr.count).toReadOnly();
  const result = new StorageInstancedBufferAttribute(new Uint32Array(4), 1);
  const count = storage(result, 'uint', 4).toAtomic();
  const auxFloat = (i: Node<'uint'>): Node<'float'> =>
    uintBitsToFloat(aux.element(i)) as unknown as Node<'float'>;
  const node = Fn(() => {
    const i = instanceIndex;
    If(i.lessThan(uint(n)), () => {
      const covered = uint(0).toVar('classifyCovered');
      if (chunk.uvAt) covered.assign(aux.element(aux.element(uint(chunk.uvAt + 3)).add(i)));
      If(covered.equal(uint(0)), () => {
        const row = uint(chunk.at).add(i).toVar('classifyRow');
        const blend = floats.element(i.mul(BOUND_FLOAT_VEC4S).add(5)).w;
        const faceU = uints.element(i.mul(BOUND_UINT_VEC4S).add(1));
        const lanes = uints.element(i.mul(BOUND_UINT_VEC4S).add(2));
        const contact = row
          .greaterThanEqual(uint(shade.contactStart))
          .and(row.lessThan(uint(shade.contactStart + shade.nContact)));
        let legacy = blend
          .greaterThan(0)
          .or(faceU.w.greaterThan(uint(0)))
          .or(lanes.z.greaterThan(uint(0)))
          .or(contact);
        if (motionAt > 0)
          legacy = legacy.or(
            row
              .lessThan(uint(auxFloat(uint(motionAt))))
              .and(uint(auxFloat(uint(motionAt + 1).add(row))).greaterThan(uint(0))),
          );
        If(legacy, () => {
          atomicAdd(count.element(uint(0)), uint(1));
        });
      });
    });
  })().compute(Math.max(1, n), [64]);
  return { node, result };
}

/** A character's inputs as chunks of {@link BOUND_CHUNK} gaussians, filled as records are packed. */
export interface ChunkedBoundInputs {
  /** Gaussians. */
  readonly count: number;
  /** Harmonics per gaussian (the widest file's). */
  readonly shCount: number;
  /**
   * Where the harmonics' steps start in each chunk's `aux` (the head at rest and the band shapes
   * first); the chunk's harmonic bytes follow the steps.
   */
  readonly shAt: number;
  /** Each harmonic's step (`harmonicSteps`). */
  readonly shSteps: Float32Array;
  /** Every chunk, in slot order. */
  readonly chunks: readonly BoundChunk[];
  /**
   * Add packed records (`packGaussianChunk`, lanes written) for gaussians `[at, at + count)`: split
   * into the chunks they fall in, a slice at a time with `pause` awaited between slices.
   *
   * @param records Their 44-float records.
   * @param sh Their harmonics, `chunkSh` a gaussian.
   * @param chunkSh Their harmonics count (0 for none).
   * @param count Their gaussians.
   * @param at Their first gaussian among the character's.
   * @param pause Awaited between slices, when given.
   * @returns The chunks this add completed (every gaussian of them written), to upload now.
   */
  add(
    records: Float32Array,
    sh: Float32Array,
    chunkSh: number,
    count: number,
    at: number,
    pause?: () => Promise<void>,
  ): Promise<BoundChunk[]>;
  /**
   * Fill gaussians `[at, at + count)` straight into the chunks they fall in: `write` is called
   * once a slice (at most 16,384 gaussians, within one chunk) with that chunk's arrays (the records'
   * halves, the chunk's harmonic bytes from its row 0, and the character's steps), with `pause`
   * awaited between slices. The packer writes the split layout itself (`packGaussianSplit`), so no
   * 44-float records are made and none are split.
   *
   * @param at The first gaussian among the character's.
   * @param count Gaussians.
   * @param write Writes gaussians `[from, from + n)` into `out` from row `local`.
   * @param pause Awaited between slices, when given.
   * @returns The chunks this fill completed, to upload now.
   */
  fill(
    at: number,
    count: number,
    write: (out: ChunkArrays, local: number, from: number, n: number) => void,
    pause?: () => Promise<void>,
  ): Promise<BoundChunk[]>;
  /**
   * Fill gaussians `[at, at + count)` a chunk at a time, every chunk at once: `write` is called once a chunk (its
   * part of the range) and may hand back the chunk's arrays anew (a worker wrote them: packWorker.ts).
   *
   * @param at The first gaussian.
   * @param count How many.
   * @param write Writes one chunk's part; resolves with its arrays when they came back as new ones. `fresh` makes the
   *   chunk's arrays again as `out` was made (its aux words included), for a writer that gave `out` away to a worker
   *   that then failed: written on the page, they are handed back.
   * @returns The chunks this fill completed, in slot order, to upload now.
   */
  fillChunks(
    at: number,
    count: number,
    write: (
      out: ChunkArrays & { words: Uint32Array },
      local: number,
      from: number,
      n: number,
      fresh: () => ChunkArrays & { words: Uint32Array },
    ) => Promise<(ChunkArrays & { words: Uint32Array }) | undefined>,
  ): Promise<BoundChunk[]>;
}

/** A chunk's arrays as a `fill` writes them: the records' halves, its harmonic bytes, the steps. */
export interface ChunkArrays extends SplitBoundRecords {
  /** The chunk's harmonic bytes from its row 0 (`harmonicWords` words a gaussian). */
  readonly sh: Uint8Array;
  /** Each harmonic's step. */
  readonly shSteps: Float32Array;
}

/**
 * A character's deformation inputs as chunks, for the WebGPU path: a chunk's arrays are made when
 * its first records arrive and its attributes once it is full, so its upload can go between frames
 * right then (the whole character in one piece was a 150 to 400 ms frame inside the build), and
 * no binding is ever larger than a chunk. Each chunk's `aux` carries the head at rest and the
 * band shapes (a few hundred kB) and the harmonics' steps, then its own harmonics, a byte each
 * (`auxWords`).
 *
 * @param count The character's gaussians (its corrections' new ones included).
 * @param shCount Harmonics per gaussian, the widest any file brings.
 * @param aux The head at rest (xyz per vertex), then the band splats' shapes.
 * @param chunk Gaussians per chunk.
 * @param shSteps Each harmonic's step (`harmonicSteps`); required when `shCount` is not 0.
 * @param shade The lip shade's tables, carried by the chunks whose rows the rule touches; or none.
 * @returns The inputs, to `add` every packed piece to.
 * @example
 * ```ts
 * const inputs = createChunkedInputs(count, ply.shCount, aux, BOUND_CHUNK, steps);
 * for (const done of await inputs.add(records, sh, shCount, n, 0, pause)) upload(done);
 * ```
 */
export function createChunkedInputs(
  count: number,
  shCount: number,
  aux: Float32Array,
  chunk = BOUND_CHUNK,
  shSteps?: Float32Array,
  shade?: BoundShadeWords,
): ChunkedBoundInputs {
  const shAt = aux.length;
  const steps = stepsFor(shCount, shSteps);
  interface Open {
    at: number;
    count: number;
    filled: number;
    arrays: (ChunkArrays & { words: Uint32Array }) | null;
    attributes: StorageInstancedBufferAttribute[];
    shadeAt: number;
  }
  const chunks: Open[] = [];
  for (let at = 0; at < count; at += chunk)
    chunks.push({
      at,
      count: Math.min(chunk, count - at),
      filled: 0,
      arrays: null,
      attributes: [],
      shadeAt: 0,
    });
  const arraysOf = (c: Open): ChunkArrays & { words: Uint32Array } => {
    if (c.arrays) return c.arrays;
    // the tables ride only the chunks whose rows the rule touches (the first, as a rule)
    const tables = shade && c.at < shade.rowsEnd ? shade.words : undefined;
    const { words, sh, shadeAt } = auxWords(aux, steps, c.count, shCount, tables);
    c.shadeAt = shadeAt;
    c.arrays = {
      floats: new Float32Array(c.count * BOUND_FLOAT_VEC4S * 4),
      uints: new Uint32Array(c.count * BOUND_UINT_VEC4S * 4),
      sh,
      shSteps: steps,
      words,
    };
    return c.arrays;
  };
  const inputs: ChunkedBoundInputs = {
    count,
    shCount,
    shAt,
    shSteps: steps,
    chunks,
    async fill(at, n, write, pause) {
      const done: BoundChunk[] = [];
      for (const c of chunks) {
        const from = Math.max(at, c.at);
        const to = Math.min(at + n, c.at + c.count);
        if (from >= to) continue;
        const out = arraysOf(c);
        for (let s = from; s < to; s += SPLIT_SLICE) {
          const m = Math.min(SPLIT_SLICE, to - s);
          write(out, s - c.at, s, m);
          c.filled += m;
          if (pause && s + m < to) await pause();
        }
        if (c.filled >= c.count && c.attributes.length === 0) {
          c.attributes.push(
            new StorageInstancedBufferAttribute(out.floats, 4),
            new StorageInstancedBufferAttribute(out.uints, 4),
            new StorageInstancedBufferAttribute(out.words, 1),
          );
          // the attributes hold the arrays from here; the chunk lets go of its own references
          c.arrays = null;
          done.push(c);
        }
      }
      return done;
    },
    async fillChunks(at, n, write) {
      const done = new Set<Open>();
      await Promise.all(
        chunks.map(async (c) => {
          const from = Math.max(at, c.at);
          const to = Math.min(at + n, c.at + c.count);
          if (from >= to) return;
          const written = await write(arraysOf(c), from - c.at, from, to - from, () => {
            c.arrays = null;
            return arraysOf(c);
          });
          if (written) c.arrays = written;
          c.filled += to - from;
          if (c.filled >= c.count && c.attributes.length === 0 && c.arrays) {
            c.attributes.push(
              new StorageInstancedBufferAttribute(c.arrays.floats, 4),
              new StorageInstancedBufferAttribute(c.arrays.uints, 4),
              new StorageInstancedBufferAttribute(c.arrays.words, 1),
            );
            c.arrays = null;
            done.add(c);
          }
        }),
      );
      return chunks.filter((c) => done.has(c));
    },
    add(records, sh, chunkSh, n, at, pause) {
      if (chunkSh > shCount)
        return Promise.reject(
          new Error('aosrig-splat: a chunk brings more harmonics than allocated'),
        );
      return inputs.fill(
        at,
        n,
        (out, local, from, m) => {
          const src = from - at;
          splitBoundRecords(records.subarray(src * RECORD_FLOATS), m, out, local);
          if (chunkSh > 0)
            writeHarmonics(
              out.sh,
              local,
              sh.subarray(src * chunkSh, (src + m) * chunkSh),
              chunkSh,
              m,
              shCount,
              steps,
            );
        },
        pause,
      );
    },
  };
  return inputs;
}

/** What one character binds to the shared program for one chunk's dispatch. */
export interface BoundTarget {
  /** Reused opening column uniforms. */
  readonly mouthData?: readonly Vector4[];
  /** The head pass's output (`vec4` per vertex). */
  readonly head: StorageInstancedBufferAttribute;
  /** The sink's four attributes (its storage nodes' values). */
  readonly outputs: {
    readonly center: object;
    readonly covarianceA: object;
    readonly covarianceB: object;
    readonly color: object;
  };
  /** The character's first slot in the sink. */
  readonly offset: number;
  /** Where the band shapes start in each chunk's `extra`. */
  readonly bandAt: number;
  /** Where the harmonics start in each chunk's `extra`. */
  readonly shAt: number;
  /** Harmonics per gaussian. */
  readonly shCount: number;
  /** Camera position in the sink's local space (w unused). */
  readonly camera: Vector4;
  /** The four pose-correction weights. */
  readonly weights: Vector4;
  /** The head's up; w is 1 while the closed mouth's inside points play. */
  readonly up: Vector4;
  /** The head's forward; w is 1 while the lips' band's size cap is on. */
  readonly forward: Vector4;
  /** The mouth's opening on the two halves of the face, for the lip shade. */
  readonly open: Vector4;
  /** The skin matrices, 16 floats a joint. */
  readonly bones: Float32Array;
  /** Optional studio surface table (copied on bind). */
  surface?: Float32Array | null;
  /** The lip shade's layout, its offsets relative to each chunk's tables (`BoundChunk.shadeAt`). */
  readonly shade: LipShadeLayout;
}

/**
 * The deformation as ONE compute node per layout and renderer, on WebGPU: every chunk of every
 * character of the layout dispatches it, its buffers and values pointed at that chunk first.
 *
 * Why one node and not one per character: three keeps a compiled program per shader text, but its
 * node build (graph, analysis, text: tens of ms on the page thread) and its GPU pipeline are per
 * compute node (Pipelines keys a compute pipeline by the node's id), so each character of a layout
 * built its node and waited for its own pipeline (50 to 500 ms on the graphics side, Millennial's
 * seven). One node is built once and its pipeline made once; a storage node pointed at
 * another attribute gets its bind group from three's cache (Bindings keys a group by the
 * attributes' ids), and each `renderer.compute` call writes the uniforms it was given before its
 * own submit, so the dispatches of one frame each read their own values. WebGL keeps one node per
 * character (transform feedback writes every slot of the sink).
 */
export interface SharedBoundProgram {
  /** The node: `renderer.compute(program.compute, chunk.count)` after `bind`. */
  readonly compute: ComputeNode;
  /** The compile ahead of the first dispatch, once (`renderer.compileComputeAsync`). */
  compiled: Promise<void> | null;
  /**
   * Point the node at one character's chunk and this frame's values.
   *
   * @param target The character.
   * @param chunk The chunk (full: its attributes made).
   * @returns Nothing.
   */
  bind(target: BoundTarget, chunk: BoundChunk): void;
  /**
   * Point the node back at its placeholders if it still points at `chunk`, before that chunk's
   * buffers are let go.
   *
   * @param chunk The chunk being freed.
   * @returns Nothing.
   */
  release(chunk: BoundChunk): void;
}

/** One program per layout per renderer. */
const programs = new WeakMap<object, Map<string, SharedBoundProgram>>();

/**
 * The shared deformation program of a layout (the skeleton's joints, the harmonics' width) on a
 * renderer, made on the first ask.
 *
 * @param renderer The renderer (programs never cross renderers).
 * @param joints The skeleton's joints.
 * @param shCount Harmonics per gaussian.
 * @param mouthSize The opening uniform's vec4 count (header plus columns).
 * @param compact The compact program (`compactBoundChunk`'s records, the legacy expression's paths left out).
 * @returns The program.
 * @example
 * ```ts
 * const program = sharedBoundProgram(renderer, joints, inputs.shCount);
 * program.bind(target, chunk);
 * renderer.compute(program.compute, chunk.count);
 * ```
 */
export function sharedBoundProgram(
  renderer: object,
  joints: number,
  shCount: number,
  mouthSize = 1,
  compact = false,
): SharedBoundProgram {
  let byLayout = programs.get(renderer);
  if (!byLayout) programs.set(renderer, (byLayout = new Map<string, SharedBoundProgram>()));
  const bonesLength = Math.max(1, Math.min(MAX_BONES, joints));
  const key = `${String(bonesLength)}:${String(shCount)}:${String(mouthSize)}${compact ? ':compact' : ''}`;
  const existing = byLayout.get(key);
  if (existing) return existing;
  // Placeholders until the first bind; every buffer under a fixed name.
  const placeholder = {
    floats: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    uints: new StorageInstancedBufferAttribute(new Uint32Array(4), 4),
    extra: new StorageInstancedBufferAttribute(new Uint32Array(4), 1),
    head: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    center: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    covarianceA: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    covarianceB: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    color: new StorageInstancedBufferAttribute(new Uint32Array(1), 1),
  };
  const named = <T extends 'vec4' | 'uvec4' | 'float' | 'uint'>(
    attribute: StorageInstancedBufferAttribute,
    type: T,
    name: string,
    readOnly: boolean,
  ): StorageBufferNode<T> => {
    const node = storage(attribute, type, attribute.count);
    if (readOnly) node.toReadOnly();
    node.setName(name);
    return node as unknown as StorageBufferNode<T>;
  };
  const buffers = {
    floats: named(placeholder.floats, 'vec4', 'aosrigRecordsF', true),
    uints: named(placeholder.uints, 'uvec4', 'aosrigRecordsU', true),
    aux: named(placeholder.extra, 'uint', 'aosrigAux', true),
    head: named(placeholder.head, 'vec4', 'aosrigHead', true),
    outputs: {
      center: named(placeholder.center, 'vec4', 'aosrigOutCenter', false),
      covarianceA: named(placeholder.covarianceA, 'vec4', 'aosrigOutCovA', false),
      covarianceB: named(placeholder.covarianceB, 'vec4', 'aosrigOutCovB', false),
      color: named(placeholder.color, 'uint', 'aosrigOutColor', false),
    },
  };
  const u = deformUniforms(joints, mouthSize);
  const compute = deformFunction(u, buffers, Math.floor(shCount / 3), false, compact)().compute(
    BOUND_CHUNK,
    [64],
  );
  const nodes = [
    buffers.floats,
    buffers.uints,
    buffers.aux,
    buffers.head,
    buffers.outputs.center,
    buffers.outputs.covarianceA,
    buffers.outputs.covarianceB,
    buffers.outputs.color,
  ] as unknown as { value: object }[];
  const point = (values: readonly object[]): void => {
    // `values` lists the eight in the same order as `nodes`
    nodes.forEach((node, k) => {
      const value = values[k];
      if (node.value !== value) node.value = value;
    });
  };
  let bound: BoundChunk | null = null;
  const program: SharedBoundProgram = {
    compute,
    compiled: null,
    bind(target, chunk) {
      if (chunk.attributes.length < 3)
        throw new Error('aosrig-splat: a chunk was bound before it was full');
      point([
        ...chunk.attributes,
        target.head,
        target.outputs.center,
        target.outputs.covarianceA,
        target.outputs.covarianceB,
        target.outputs.color,
      ]);
      u.uvAtU.value = chunk.uvAt ?? 0;
      u.countU.value = chunk.count;
      u.offsetU.value = target.offset + chunk.at;
      u.bandAtU.value = target.bandAt;
      u.shAtU.value = target.shAt;
      pointShade(u, target.shade, chunk.shadeAt, chunk.at);
      u.cameraValue.copy(target.camera);
      u.weightsValue.copy(target.weights);
      u.upValue.copy(target.up);
      u.forwardValue.copy(target.forward);
      u.openValue.copy(target.open);
      for (let i = 0; i < u.mouthValues.length; i++) {
        const value = target.mouthData?.[i];
        if (value) u.mouthValues[i].copy(value);
        else u.mouthValues[i].set(0, 0, 0, 0);
      }
      copyBones(u.boneValues, target.bones);
      for (let i = 0; i < u.surfaceValues.length; i++) {
        if (target.surface) u.surfaceValues[i].fromArray(target.surface, i * 4);
        else u.surfaceValues[i].set(0, 0, 0, 0);
      }
      (compute as unknown as { count: number }).count = chunk.count;
      bound = chunk;
    },
    release(chunk) {
      if (bound !== chunk) return;
      point(Object.values(placeholder));
      bound = null;
    },
  };
  byLayout.set(key, program);
  return program;
}

/** What a crowd's dispatch binds: one character's chunk, its members' level split, and the crowd's buffers. */
export interface CrowdBinding {
  /** The crowd's buffer (`crowdBoundProgram`'s layout: rows, poses, heads). */
  readonly data: StorageInstancedBufferAttribute;
  /** The crowd's cloud's four attributes. */
  readonly outputs: BoundTarget['outputs'];
  /** The character's first row in `data`, and where its head starts (vec4s). */
  readonly rowBase: number;
  readonly headBase: number;
  /** Per level: the first row among the character's and how many rows. */
  readonly levelFirst: ArrayLike<number>;
  readonly levelCount: ArrayLike<number>;
}

/**
 * The crowd's deformation (`gameable/three`'s `createCrowd`): ONE dispatch per chunk of a character draws every copy of
 * it on the stage, each copy its own place, pose and level, from the one set of records on the card. The program is
 * {@link sharedBoundProgram}'s text with the crowd's index, pose, place and level (`deformFunction`'s `crowd`), one per
 * layout and renderer.
 *
 * @param renderer The renderer (programs never cross renderers).
 * @param joints The skeleton's joints.
 * @param shCount Harmonics per gaussian.
 * @param mouthSize The opening uniform's vec4 count.
 * @param compact The compact program.
 * @returns The program: `bind(target, chunk, crowd)`, then `renderer.compute(program.compute)`.
 * @example
 * ```ts
 * const program = crowdBoundProgram(renderer, joints, shCount);
 * program.bind(target, chunk, binding);
 * renderer.compute(program.compute);
 * ```
 */
export function crowdBoundProgram(
  renderer: object,
  joints: number,
  shCount: number,
  mouthSize = 1,
  compact = false,
): SharedBoundProgram & {
  bind(target: BoundTarget, chunk: BoundChunk, crowd?: CrowdBinding, face?: BoundTarget): void;
} {
  let byLayout = crowdPrograms.get(renderer);
  if (!byLayout)
    crowdPrograms.set(
      renderer,
      (byLayout = new Map<string, ReturnType<typeof crowdBoundProgram>>()),
    );
  const bonesLength = Math.max(1, Math.min(MAX_BONES, joints));
  const key = `${String(bonesLength)}:${String(shCount)}:${String(mouthSize)}${compact ? ':compact' : ''}`;
  const existing = byLayout.get(key);
  if (existing) return existing;
  const placeholder = {
    floats: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    uints: new StorageInstancedBufferAttribute(new Uint32Array(4), 4),
    extra: new StorageInstancedBufferAttribute(new Uint32Array(4), 1),
    data: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    center: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    covarianceA: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    covarianceB: new StorageInstancedBufferAttribute(new Float32Array(4), 4),
    color: new StorageInstancedBufferAttribute(new Uint32Array(1), 1),
  };
  const named = <T extends 'vec4' | 'uvec4' | 'float' | 'uint'>(
    attribute: StorageInstancedBufferAttribute,
    type: T,
    name: string,
    readOnly: boolean,
  ): StorageBufferNode<T> => {
    const node = storage(attribute, type, attribute.count);
    if (readOnly) node.toReadOnly();
    node.setName(name);
    return node as unknown as StorageBufferNode<T>;
  };
  const data = named(placeholder.data, 'vec4', 'crowdData', true);
  const buffers = {
    floats: named(placeholder.floats, 'vec4', 'aosrigRecordsF', true),
    uints: named(placeholder.uints, 'uvec4', 'aosrigRecordsU', true),
    aux: named(placeholder.extra, 'uint', 'aosrigAux', true),
    head: data,
    outputs: {
      center: named(placeholder.center, 'vec4', 'aosrigOutCenter', false),
      covarianceA: named(placeholder.covarianceA, 'vec4', 'aosrigOutCovA', false),
      covarianceB: named(placeholder.covarianceB, 'vec4', 'aosrigOutCovB', false),
      color: named(placeholder.color, 'uint', 'aosrigOutColor', false),
    },
  };
  const u = deformUniforms(joints, mouthSize);
  const crowdU = {
    rowBaseU: uniform(0, 'uint'),
    headBaseU: uniform(0, 'uint'),
    chunkAtU: uniform(0, 'uint'),
    levelsAtU: uniform(0, 'uint'),
    levelFirstU: Array.from({ length: CROWD_LEVELS }, () => uniform(0, 'uint')),
    levelCountU: Array.from({ length: CROWD_LEVELS }, () => uniform(0, 'uint')),
  };
  const nodesOf: CrowdNodes = {
    data,
    rowBaseU: crowdU.rowBaseU,
    headBaseU: crowdU.headBaseU,
    chunkAtU: crowdU.chunkAtU,
    levelsAtU: crowdU.levelsAtU,
    levelFirstU: crowdU.levelFirstU,
    levelCountU: crowdU.levelCountU,
  };
  const compute = deformFunction(
    u,
    buffers,
    Math.floor(shCount / 3),
    false,
    compact,
    nodesOf,
  )().compute(BOUND_CHUNK, [64]);
  const nodes = [
    buffers.floats,
    buffers.uints,
    buffers.aux,
    data,
    buffers.outputs.center,
    buffers.outputs.covarianceA,
    buffers.outputs.covarianceB,
    buffers.outputs.color,
  ] as unknown as { value: object }[];
  const point = (values: readonly object[]): void => {
    nodes.forEach((node, k) => {
      const value = values[k];
      if (node.value !== value) node.value = value;
    });
  };
  let bound: BoundChunk | null = null;
  const program = {
    compute,
    compiled: null as Promise<void> | null,
    bind(target: BoundTarget, chunk: BoundChunk, crowd?: CrowdBinding, face = target) {
      if (chunk.attributes.length < 3)
        throw new Error('aosrig-splat: a chunk was bound before it was full');
      const outputs = crowd?.outputs ?? target.outputs;
      point([
        ...chunk.attributes,
        crowd?.data ?? placeholder.data,
        outputs.center,
        outputs.covarianceA,
        outputs.covarianceB,
        outputs.color,
      ]);
      u.uvAtU.value = chunk.uvAt ?? 0;
      u.countU.value = chunk.count;
      u.offsetU.value = 0;
      u.bandAtU.value = target.bandAt;
      u.shAtU.value = target.shAt;
      pointShade(u, target.shade, chunk.shadeAt, chunk.at);
      u.cameraValue.copy(target.camera);
      u.weightsValue.copy(face.weights);
      u.upValue.copy(face.up);
      u.forwardValue.copy(face.forward);
      u.openValue.copy(face.open);
      for (let i = 0; i < u.mouthValues.length; i++) {
        const value = face.mouthData?.[i];
        if (value) u.mouthValues[i].copy(value);
        else u.mouthValues[i].set(0, 0, 0, 0);
      }
      for (let i = 0; i < u.surfaceValues.length; i++) {
        if (face.surface) u.surfaceValues[i].fromArray(face.surface, i * 4);
        else u.surfaceValues[i].set(0, 0, 0, 0);
      }
      crowdU.chunkAtU.value = chunk.at;
      crowdU.levelsAtU.value = chunk.crowdLevelsAt ?? 0;
      crowdU.rowBaseU.value = crowd?.rowBase ?? 0;
      crowdU.headBaseU.value = crowd?.headBase ?? 0;
      // the invocations: every level's members, each over every 2^L-th point of the chunk
      let count = 0;
      for (let L = 0; L < CROWD_LEVELS; L++) {
        const n = crowd?.levelCount[L] ?? 0;
        crowdU.levelFirstU[L].value = crowd?.levelFirst[L] ?? 0;
        crowdU.levelCountU[L].value = n;
        count += n * Math.ceil(chunk.count / 2 ** L);
      }
      (compute as unknown as { count: number }).count = Math.max(1, count);
      bound = chunk;
    },
    release(chunk: BoundChunk) {
      if (bound !== chunk) return;
      point(Object.values(placeholder));
      bound = null;
    },
  };
  byLayout.set(key, program);
  return program;
}

/** One crowd program per layout per renderer. */
const crowdPrograms = new WeakMap<object, Map<string, ReturnType<typeof crowdBoundProgram>>>();
