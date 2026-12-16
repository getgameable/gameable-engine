import { getGPUDevice } from '@gameable/splat';
import {
  applyPackageUvAttachment,
  createUvAttachmentSetter,
  trackHostUvAttachment,
  type UvAttachmentOptions,
} from './uvAttachmentSetter.js';
import { SurfaceOverrides, type EyeShear } from './surfaceOverrides.js';
import {
  Matrix4,
  Vector3,
  Vector4,
  Vector2,
  type Bone,
  type Object3D,
  type SkinnedMesh,
  type Camera,
  type WebGPURenderer,
} from 'three/webgpu';
import { FrameInputs, type DeformationFrameInputs } from './frameInputs.js';
import { SkinBounds } from './skinBounds.js';
import { prepareLiftDevice } from '../device/index.js';
import { GnmRigBackend } from '../rig/gnm/GnmRigBackend.js';
import { createBundleFaceMapper } from './faceMapper.js';
import type { SplatSink, SlotRange } from '../splatSink.js';
import {
  headJointOf,
  parseBindingShade,
  parseBindingShadeSliced,
  parseBindings,
  parseBindingsSliced,
  parseGaussianPly,
  type AosrigSplatBundle,
  type AosrigPackageUv,
  type AosrigSplatDescriptor,
  type GaussianPly,
  type FaceDecoderInfo,
} from './format.js';
import {
  lipOpeningTracker,
  lipShadeLayout,
  lipShadeTables,
  type LipShadeLayout,
  lipShadeTablesSliced,
} from './lipShade.js';
import {
  boneMaskDefault,
  boneMaskEdgeFor,
  boneMaskWeights,
  maskOpacityInPlace,
  type BoneMaskChoice,
} from './boneMask.js';
import { createSomaPoser } from './soma.js';
import { createAosrigMouth, type AosrigMouth, type AosrigMouthOptions } from './mouthRuntime.js';
import {
  MAX_CORRECTIONS_PLAYED,
  armAngleDeg,
  blendWeight,
  fadedCount,
  newLanes,
  ownLanes,
  parseFade,
  parseSide,
  type CorrectiveDrive,
} from './corrective.js';

import {
  HIDDEN_SPLIT_LANE,
  bandShapes,
  hiddenLanes,
  parseMouthHidden,
  type MouthHidden,
} from './mouthHidden.js';
import { harmonicSteps, packGaussianChunk, packGaussianSplit, packRangeOf } from './packFast.js';
import { createPackPool } from './packWorker.js';
import {
  buildLipEdges,
  buildMouthMesh,
  createVertexExpression,
  restVertices,
  type FaceSplats,
} from './mouth.js';
import {
  buildMouthOpeningSheet,
  mouthNeighbourhood,
  mouthNeighbourhoodSliced,
  updateMouthOpening,
} from './mouthOpening.js';
import { mouthSheetPlugs, mouthSheetSources } from './mouthSheetSources.js';
import { mouthMotionAux, mouthMotionAuxSliced } from './mouthMotion.js';
import { mouthRestOccludedSliced } from './mouthSurface.js';
import { gnmMouthKinds } from '../rig/gnm/mouthKinds.js';
import { createGnmNode, createSharedGnmNode } from '../rig/gnm/gnmNode.js';
import { parseAosRig } from '../rig/gnm/gnmPack.js';
import {
  createTslDeform,
  headlessHead,
  prepareTslDeform,
  type CrowdSource,
  type DeformHead,
  type TslDeform,
} from './tslDeform.js';
import {
  BOUND_CHUNK,
  BOUND_FLOAT_VEC4S,
  BOUND_SLICE,
  BOUND_UINT_VEC4S,
  MAX_BONES,
  createChunkedInputs,
  type BoundChunk,
  type BoundInputs,
  type ChunkedBoundInputs,
  type ChunkArrays,
} from './boundSplatNode.js';
import {
  evenOutPoints,
  restNormalField,
  rigSurfaceOf,
  vertexNormalsOf,
  type RestNormalField,
} from './restNormals.js';

/** Floats and integers a gaussian takes in the TSL deformation's split layout. */
const SPLIT_FLOATS = BOUND_FLOAT_VEC4S * 4;
const SPLIT_UINTS = BOUND_UINT_VEC4S * 4;
/** The most gaussians one slice of the split packing holds. */
const SPLIT_SLICE_REST = BOUND_SLICE;
import { createWgslDeform, type WgslDeform } from './wgslDeform.js';
import {
  createHairRuntime,
  hairRecordLanes,
  hairRestMismatch,
  hairSlotCount,
  hairSplitLanes,
  parseHairFiles,
  plyRestCentre,
  type AosrigHairState,
  type HairData,
  type HairRuntime,
} from '../hair/hairRuntime.js';
import {
  type AosrigClothState,
  type ClothData,
  type ClothRuntime,
  clothHiddenLanes,
  clothHiddenSplit,
  clothRestMismatch,
  createClothRuntime,
  parseClothFiles,
} from '../cloth/clothRuntime.js';
// The vertex-stage skin for a phone without WebGPU reads this module's helpers and this module
// hands `deform: 'webgl-skin'` to it: a cycle of function references only, nothing at load.
import { createWebglAosrigSplat, type WebglSkinTarget } from './webglSkin.js';
import { createSortGate } from './sortGate.js';

/**
 * The face mapping of a character without a face (a creature): no expression controls, nothing
 * mapped. The body animator's face layer then has nothing to drive.
 *
 * @returns The empty mapping.
 */
export function noFaceMapper(): ReturnType<typeof createBundleFaceMapper> {
  return {
    dim: 0,
    map: () => {
      // no face
    },
    terms: 0,
    dropped: [],
  };
}

/**
 * Whether a package has no registered head (a creature's: `headVertexCount` 0, no head pack): no
 * head pass, no face, no mouth; its points are the skin's alone.
 *
 * @param d The descriptor.
 * @returns True for a package without a head.
 */
export function isHeadless(d: Pick<AosrigSplatDescriptor, 'headVertexCount'>): boolean {
  return d.headVertexCount === 0;
}

/** The closed mouth's inside points (`mouth_hidden.bin`) while the character draws. */
export interface AosrigMouthHiddenState {
  /** Mouth-neighbourhood splats, and the file's counts of plugs and narrow-band points. */
  readonly count: number;
  readonly plugs: number;
  readonly band: number;
  /** Apply the gap fades, opening hide and dark sheet when no interior is drawn. Off, these rules do not act. */
  enabled: boolean;
  /** Cap the deformed narrow/wide-band shapes as the lips part. Off, their sizes are unchanged. */
  bandCap: boolean;
}

/** A character's pose corrections while it draws (`corrective/`, see corrective.ts). */
export interface AosrigCorrectiveState {
  /** The corrections played, in the index's order: name, new splats, own splats that fade. */
  readonly corrections: readonly { name: string; points: number; faded: number }[];
  /**
   * Each drive's arm elevation on the last frame, degrees from hanging: correction 0's left
   * and right, then correction 1's.
   */
  readonly angles: Float32Array;
  /** The weights the GPU was given on the last frame, in the same order. */
  readonly weights: Float32Array;
  /** Play the corrections. Off, every weight is 0: the character draws exactly as one without them. */
  enabled: boolean;
}

/**
 * Each packed point's rest centre and group, as a point hook reads them (`restPoints`): xyz from the record's centre
 * (the character's own space), w the joint with the largest of its four weights.
 *
 * @param records Packed records, 44 floats a point (centre at 0, joints as u32 at 16, weights at 20).
 * @param count How many.
 * @returns Four floats a point.
 */
export function restPointsOf(records: Float32Array, count: number): Float32Array {
  const out = new Float32Array(count * 4);
  const joints = new Uint32Array(records.buffer, records.byteOffset, count * 44);
  for (let n = 0; n < count; n++) {
    const o = n * 44;
    out[n * 4] = records[o];
    out[n * 4 + 1] = records[o + 1];
    out[n * 4 + 2] = records[o + 2];
    let best = 0;
    for (let k = 1; k < 4; k++) if (records[o + 20 + k] > records[o + 20 + best]) best = k;
    out[n * 4 + 3] = joints[o + 16 + best];
  }
  return out;
}

/**
 * The rest centre and group of points packed in the TSL deformation's split layout, as
 * `restPointsOf` reads them from packed records (the centre at floats 0 to 2, the weights at
 * 16 to 19, the joints at integers 0 to 3).
 *
 * @param floats The float half (36 a point).
 * @param uints The integer half (12 a point).
 * @param at The first point to read.
 * @param count How many.
 * @param out Where to write, at least `count * 4` floats.
 * @returns `out`.
 */
export function restPointsOfSplit(
  floats: Float32Array,
  uints: Uint32Array,
  at: number,
  count: number,
  out: Float32Array = new Float32Array(count * 4),
): Float32Array {
  for (let n = 0; n < count; n++) {
    const f = (at + n) * SPLIT_FLOATS,
      u = (at + n) * SPLIT_UINTS;
    out[n * 4] = floats[f];
    out[n * 4 + 1] = floats[f + 1];
    out[n * 4 + 2] = floats[f + 2];
    let best = 0;
    for (let k = 1; k < 4; k++) if (floats[f + 16 + k] > floats[f + 16 + best]) best = k;
    out[n * 4 + 3] = uints[u + best];
  }
  return out;
}

/**
 * The rest normals of points packed straight into the TSL deformation's split layout, written into
 * the three float lanes the layout leaves for them (inv1.w, inv2.w, origin.w), as
 * `createBoundInputs`' `add` puts them from packed records: read from the points' centres (36
 * floats apart), a face point (its face blend, float 23, above 0) from the head's own skin.
 *
 * @param field The character's rest normals (`restNormalField`).
 * @param floats The float half (36 a point).
 * @param at The first point to write.
 * @param count How many.
 * @param scratch At least `count * 3` floats to read into.
 * @returns Nothing; `floats` is written.
 */
export function splitNormals(
  field: Pick<RestNormalField, 'normalsOf'>,
  floats: Float32Array,
  at: number,
  count: number,
  scratch: Float32Array = new Float32Array(count * 3),
): void {
  const got = field.normalsOf(
    floats.subarray(at * SPLIT_FLOATS),
    SPLIT_FLOATS,
    count,
    (i) => (floats[(at + i) * SPLIT_FLOATS + 23] ?? 0) > 0,
    scratch.subarray(0, count * 3),
  );
  for (let i = 0; i < count; i++) {
    const f = (at + i) * SPLIT_FLOATS;
    floats[f + 27] = got[i * 3] ?? 0;
    floats[f + 31] = got[i * 3 + 1] ?? 0;
    floats[f + 35] = got[i * 3 + 2] ?? 0;
  }
}

/**
 * Even out the rest normals of rows `[from, to)` of a chunk in the TSL deformation's split layout among themselves,
 * as the packed-records path does over a piece of the character's own points (`evenOutPoints` over the piece's
 * centres and normals): read from the three lanes, evened, written back.
 *
 * @param floats The chunk's float half (36 a point).
 * @param from The first row.
 * @param to One past the last row.
 * @returns Nothing; `floats` is written.
 */
export function evenSplitNormals(floats: Float32Array, from: number, to: number): void {
  const count = to - from;
  if (count <= 0) return;
  const normals = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const f = (from + i) * SPLIT_FLOATS;
    normals[i * 3] = floats[f + 27] ?? 0;
    normals[i * 3 + 1] = floats[f + 31] ?? 0;
    normals[i * 3 + 2] = floats[f + 35] ?? 0;
  }
  evenOutPoints(floats.subarray(from * SPLIT_FLOATS), SPLIT_FLOATS, count, normals);
  for (let i = 0; i < count; i++) {
    const f = (from + i) * SPLIT_FLOATS;
    floats[f + 27] = normals[i * 3] ?? 0;
    floats[f + 31] = normals[i * 3 + 1] ?? 0;
    floats[f + 35] = normals[i * 3 + 2] ?? 0;
  }
}

/** Splats packed between pauses when a build is given one. */
const PACK_SLICE = 16384;

/**
 * One chunk's records and harmonics, packed in slices with `pause` awaited between them (a build behind a
 * character already on screen), or in one go without it. The same arrays either way.
 *
 * @param ply The parsed PLY.
 * @param bindings The parsed bindings.
 * @param translation `plyToCharacter`.
 * @param start First splat.
 * @param count How many.
 * @param pause Awaited between slices, when given.
 * @returns What `packGaussianChunk` returns.
 */
async function packChunk(
  ply: GaussianPly,
  bindings: Float32Array,
  translation: number[],
  start: number,
  count: number,
  pause?: () => Promise<void>,
): Promise<{ records: Float32Array; sh: Float32Array; shCount: number }> {
  if (!pause) return packGaussianChunk(ply, bindings, translation, start, count);
  const records = new Float32Array(count * 44),
    sh = new Float32Array(Math.max(1, count * ply.shCount));
  let hasSh = false;
  for (let from = 0; from < count; from += PACK_SLICE) {
    const n = Math.min(PACK_SLICE, count - from);
    const part = packGaussianChunk(ply, bindings, translation, start + from, n);
    records.set(part.records, from * 44);
    if (part.shCount > 0) {
      sh.set(part.sh, from * ply.shCount);
      hasSh = true;
    }
    await pause();
  }
  return { records, sh: hasSh ? sh : new Float32Array(1), shCount: hasSh ? ply.shCount : 0 };
}

/**
 * One chunk's records and harmonics (`packChunk`), exported for the WebGL path.
 *
 * @param ply The parsed PLY.
 * @param bindings The parsed bindings.
 * @param translation `plyToCharacter`.
 * @param start First splat.
 * @param count How many.
 * @param pause Awaited between slices, when given.
 * @returns What `packGaussianChunk` returns.
 */
export function packRecords(
  ply: GaussianPly,
  bindings: Float32Array,
  translation: number[],
  start: number,
  count: number,
  pause?: () => Promise<void>,
): Promise<{ records: Float32Array; sh: Float32Array; shCount: number }> {
  return packChunk(ply, bindings, translation, start, count, pause);
}

/**
 * The face's points as the mouth's builder reads them (rest centres, opacities, bindings),
 * over the parsed PLY. A function of its own so the runtime's closures never hold the PLY's
 * view (the whole file's bytes) or the bindings' copy: the object lives only while the
 * mouth is built.
 *
 * @param ply The parsed PLY.
 * @param bindings The parsed bindings.
 * @param shift `plyToCharacter`'s translation.
 * @returns The face, for `createAosrigMouth`.
 */
export function faceSplatsOf(
  ply: GaussianPly,
  bindings: Float32Array,
  shift: number[],
): FaceSplats {
  const at = (name: string): number => (ply.properties.get(name) ?? 0) * 4;
  const xAt = at('x'),
    yAt = at('y'),
    zAt = at('z'),
    opacityAt = at('opacity');
  const scaleAt = [at('scale_0'), at('scale_1'), at('scale_2')];
  const rotAt = [0, 1, 2, 3].map((k) => at(`rot_${String(k)}`));
  const dcAt = [0, 1, 2].map((k) => at(`f_dc_${String(k)}`));
  return {
    count: bindings.length / 28,
    shape(i, rotation, sizes) {
      for (let k = 0; k < 4; k++)
        rotation[k] = ply.data.getFloat32(i * ply.stride + rotAt[k], true);
      for (let k = 0; k < 3; k++)
        sizes[k] = Math.exp(ply.data.getFloat32(i * ply.stride + scaleAt[k], true));
    },
    luma(i) {
      return (
        0.5 +
        0.28209479177387814 *
          (0.2126 * ply.data.getFloat32(i * ply.stride + dcAt[0], true) +
            0.7152 * ply.data.getFloat32(i * ply.stride + dcAt[1], true) +
            0.0722 * ply.data.getFloat32(i * ply.stride + dcAt[2], true))
      );
    },
    maxSigma(i) {
      const o = i * ply.stride;
      return Math.exp(
        Math.max(
          ply.data.getFloat32(o + scaleAt[0], true),
          ply.data.getFloat32(o + scaleAt[1], true),
          ply.data.getFloat32(o + scaleAt[2], true),
        ),
      );
    },
    position(i, out) {
      const o = i * ply.stride;
      out[0] = ply.data.getFloat32(o + xAt, true) + shift[3];
      out[1] = ply.data.getFloat32(o + yAt, true) + shift[7];
      out[2] = ply.data.getFloat32(o + zAt, true) + shift[11];
    },
    opacity(i) {
      return 1 / (1 + Math.exp(-ply.data.getFloat32(i * ply.stride + opacityAt, true)));
    },
    bindings,
  };
}

/**
 * The lips' band splats' own shapes, read from the PLY (see `bandShapes`); a function of its
 * own for the same reason as `faceSplatsOf`.
 *
 * @param hidden The list.
 * @param ply The parsed PLY.
 * @returns Two vec4 per band splat.
 */
function bandShapesOf(hidden: MouthHidden, ply: GaussianPly): Float32Array {
  const lane = (name: string): number => (ply.properties.get(name) ?? 0) * 4;
  const rotAt = [0, 1, 2, 3].map((k) => lane(`rot_${String(k)}`));
  const scaleAt = [0, 1, 2].map((k) => lane(`scale_${String(k)}`));
  return bandShapes(
    hidden,
    (row, out) => {
      for (let k = 0; k < 4; k++) out[k] = ply.data.getFloat32(row * ply.stride + rotAt[k], true);
    },
    (row, out) => {
      for (let k = 0; k < 3; k++)
        out[k] = Math.exp(ply.data.getFloat32(row * ply.stride + scaleAt[k], true));
    },
  );
}

/**
 * The lips' band splats' own shapes for a list and a PLY (`bandShapesOf`), exported for the
 * WebGL path.
 *
 * @param hidden The list, or null.
 * @param ply The parsed PLY.
 * @returns Two vec4 per band splat, or one row of zeros.
 */
export function bandShapesFor(hidden: MouthHidden | null, ply: GaussianPly): Float32Array {
  return hidden ? bandShapesOf(hidden, ply) : new Float32Array(8);
}

/**
 * Where a character's skin matrices come from: version 1's glTF skeleton, or version 2's
 * skeleton through its poser (which also turns the twist helpers).
 */
export interface SkinSource {
  /** The bone of each of the descriptor's joints, in its order. */
  readonly bones: readonly Object3D[];
  /**
   * Write each joint's skin matrix (`inverse(rig) . world . inverse bind`, column-major).
   *
   * @param out 16 floats per joint.
   * @param inverseRig The rig's inverse world, current.
   */
  write(out: Float32Array, inverseRig: Matrix4): void;
}

/**
 * Version 1: the skinned mesh in `rig.glb`, its bones matched to the descriptor's names.
 *
 * @param d The descriptor.
 * @param rig The cloned glTF scene.
 * @returns The skin source.
 */
function glbSkin(d: AosrigSplatDescriptor, rig: Object3D): SkinSource {
  let mesh: SkinnedMesh | undefined;
  rig.traverse((node) => {
    if ((node as Partial<SkinnedMesh>).isSkinnedMesh && !mesh) mesh = node as SkinnedMesh;
  });
  if (!mesh) throw new Error('aosrig-splat: GLB has no skeleton');
  const skeleton = mesh.skeleton;
  const boneIndices = d.jointNames.map((name) => skeleton.bones.findIndex((b) => b.name === name));
  if (boneIndices.some((i) => i < 0))
    throw new Error('aosrig-splat: GLB joint names disagree with bindings');
  const skin = new Matrix4();
  return {
    bones: boneIndices.map((i) => skeleton.bones[i]),
    write(out, inverseRig) {
      for (let j = 0; j < boneIndices.length; j++) {
        const i = boneIndices[j];
        skin
          .multiplyMatrices(inverseRig, skeleton.bones[i].matrixWorld)
          .multiply(skeleton.boneInverses[i]);
        skin.toArray(out, j * 16);
      }
    },
  };
}

/**
 * Version 2: the skeleton's bones under `rig` (`createSomaRig`'s), posed by the package's
 * rule. The poser reads the bones' own rotations and places, so the rig's world is not used.
 *
 * @param bundle The loaded package.
 * @param rig The rig the animator drives.
 * @returns The skin source.
 */
function somaSkin(bundle: AosrigSplatBundle, rig: Object3D): SkinSource {
  const soma = bundle.soma;
  if (!soma) throw new Error('aosrig-splat: a version 2 package without its skeleton');
  const byName = new Map<string, Object3D>();
  rig.traverse((node) => {
    if ((node as Partial<Bone>).isBone && !byName.has(node.name)) byName.set(node.name, node);
  });
  const bones = soma.skeleton.names.map((name) => {
    const bone = byName.get(name);
    if (!bone) throw new Error(`aosrig-splat: the rig has no joint ${name}`);
    return bone;
  });
  const poser = createSomaPoser(soma.skeleton, bones);
  return {
    bones,
    write(out) {
      poser.pose(out);
    },
  };
}

const _carried = new Matrix4();

/**
 * Carry a character's skin into the frame of a sink it shares with other characters (`frame`): each joint's
 * matrix premultiplied by where the rig stands in that frame, so its points land where the rig stands and not
 * at the sink's origin. The head's two directions (`axes`) are not turned: the closed mouth reads them on the
 * head's points before they are skinned, in the character's own frame.
 *
 * @param matrices The skin, 16 floats a joint, in the rig's frame; written over in the sink's.
 * @param joints How many joints it holds.
 * @param place The rig's frame in the sink's: `inverse(frame.matrixWorld) * rig.matrixWorld`.
 * @returns Nothing.
 * @example
 * ```ts
 * place.copy(frame.matrixWorld).invert().multiply(rig.matrixWorld);
 * carrySkin(matrices, bones.length, place);
 * ```
 */
export function carrySkin(matrices: Float32Array, joints: number, place: Matrix4): void {
  for (let j = 0; j < joints; j++)
    _carried
      .fromArray(matrices, j * 16)
      .premultiply(place)
      .toArray(matrices, j * 16);
}

/**
 * Where a character's skin matrices come from, by the package's version.
 *
 * @param bundle The loaded package.
 * @param rig The rig the animator drives.
 * @returns The skin source.
 */
export function skinSourceOf(bundle: AosrigSplatBundle, rig: Object3D): SkinSource {
  return bundle.descriptor.version === 2 ? somaSkin(bundle, rig) : glbSkin(bundle.descriptor, rig);
}

/** A pose correction as the package carries it, parsed. */
export interface ParsedCorrection {
  name: string;
  drives: CorrectiveDrive[];
  fade: Float32Array;
  side: Uint8Array;
  pointsSide: Uint8Array;
  ply: GaussianPly | null;
  bindings: Float32Array | null;
  points: number;
}

/**
 * The pose corrections, read up front so a bad folder is refused before anything is
 * allocated, and never the reason a character does not load (a bad one is warned and dropped).
 *
 * @param bundle The loaded package.
 * @returns The corrections played, in the index's order.
 */
export function parseCorrections(bundle: AosrigSplatBundle): ParsedCorrection[] {
  const d = bundle.descriptor;
  const corrections: ParsedCorrection[] = [];
  try {
    const listed = bundle.corrective ?? [];
    if (listed.length > MAX_CORRECTIONS_PLAYED)
      console.warn(
        `aosrig-splat: ${String(listed.length)} pose corrections; the engine plays the first ${String(MAX_CORRECTIONS_PLAYED)}`,
      );
    for (const c of listed.slice(0, MAX_CORRECTIONS_PLAYED)) {
      const points = c.info.points;
      corrections.push({
        name: c.info.name,
        drives: c.info.drives,
        fade: parseFade(c.fade, d.splatCount),
        side: parseSide(c.side, d.splatCount),
        pointsSide: parseSide(c.pointsSide, points),
        ply: points > 0 ? parseGaussianPly(c.points, points) : null,
        bindings: points > 0 ? parseBindings(c.bindings, { ...d, splatCount: points }) : null,
        points,
      });
    }
  } catch (error) {
    console.warn('aosrig-splat: the pose corrections are not used:', error);
    corrections.length = 0;
  }
  return corrections;
}

/**
 * The closed mouth's inside points, the same way: optional and never fatal.
 *
 * @param bundle The loaded package.
 * @returns The list, or null.
 */
export function parseHiddenPoints(bundle: AosrigSplatBundle): MouthHidden | null {
  const d = bundle.descriptor;
  if (!bundle.mouthHidden) return null;
  try {
    return parseMouthHidden(bundle.mouthHidden, d.splatCount, d.headVertexCount);
  } catch (error) {
    console.warn("aosrig-splat: the closed mouth's inside points are not used:", error);
    return null;
  }
}

/** A GPU character driven by the engine body animator and GNM expression controls. */
export interface AosrigSplatRuntime {
  /** Install GUV2/GUVZ head expression attachments, or clear with null. TSL on WebGPU only. */
  setUvAttachment(bytes: ArrayBuffer | null, options?: UvAttachmentOptions): Promise<void>;
  /** Install the package's deferred UV binding with its decoder and provenance. */
  setPackageUvAttachment?(uv: AosrigPackageUv): Promise<void>;
  /**
   * DEC1: its answer on its rows for this pose (16 floats a decoder row, `FACE_DECODER_FLOATS`), or null for the rows'
   * own. Needs an attachment set with `decoderRows`; otherwise nothing happens.
   */
  setFaceDecoderFrame(frame: Float32Array | null): void;
  /**
   * DEC1's physical cage: the attachment's GNM1 head vertices moved from rest by these (x y z each, the binding's
   * frame), in place of the engine head's expression; null gives the cage back to the engine head.
   */
  setFaceCage(moves: Float32Array | null): void;
  /** The attachment's DEC1 rows (and those on no covered row), or null. */
  faceDecoder(): { rows: number; uncovered: number } | null;
  /**
   * DEC1 as the package carries it (character.json `faceDecoder`): its descriptor entry, and its block for the host's
   * decoder while applied and until taken. Null for a package without it.
   */
  facePackageDecoder?: {
    info: FaceDecoderInfo;
    block: Uint8Array | null;
    /** whether its rows are on the package's own UV attachment now */
    applied: boolean;
    /** why not (a block that did not read, rows that do not fit the binding, an attachment replaced), null if they are */
    reason: string | null;
  } | null;
  /**
   * The face's whole expression table, for a character built standing first (its head's table zero, the face at
   * rest): the whole `head.aosrig` (hash-checked), its table written into the head's buffer on the card in slices
   * (the build's `pause`), and the page's own readers of it made again from it (the lip shade's opening, the closed
   * mouth's sheet). Its layout must be the built head's. Hold the expressions at rest until it resolves: a table half
   * written moves half a face. The TSL path on WebGPU only (absent elsewhere: build the character whole there).
   */
  setExpressionTable?(head: Uint8Array): Promise<void>;
  /**
   * Where the UV attachment the character was built with came from: 'package' when its package carries one
   * (`character.json`'s `uvAttachment`) and it applied, null otherwise.
   */
  uvAttachmentFrom?: 'package' | null;
  /** Per-view point AA; off by default. */
  setAntialiased(on: boolean): void;

  /** Copy per-joint row-major [A-I | offset] surface deltas, or clear with null. */
  setJointAffines(names: readonly string[], affines: Float32Array | null): void;
  /** Copy calibrated rest-space eye volumes and shear vectors, or clear with null. */
  setEyeShear(frame: EyeShear | null): void;
  /** Native GNM expression mapping used by the body animator's face layer. */
  readonly mapper: ReturnType<typeof createBundleFaceMapper>;
  /**
   * The inside of the mouth (teeth, gums, tongue, and the teeth's own points or the
   * package's frozen meshes), when the package carries them, the head pack its mouth and the
   * host asked for it; else null.
   */
  readonly mouth: AosrigMouth | null;
  /** The pose corrections, when the package carries `corrective/`; else null. */
  readonly corrective: AosrigCorrectiveState | null;
  /** The closed mouth's inside points, when the package carries `mouth_hidden.bin`; else null. */
  readonly hiddenPoints: AosrigMouthHiddenState | null;
  /**
   * Strand hair, when the package carries `hair/` and it fits this splat (hair/hairRuntime.ts): its guide
   * strands are bone slots after the rig's joints, ticked each frame; else null.
   */
  readonly hair: AosrigHairState | null;
  /**
   * The cloth, when the package carries `cloth/` and it fits this splat (cloth/clothRuntime.ts): its garments
   * simulated in the rig frame, its refit points placed on them by the engine's pass, the fill skinned, the
   * character's replaced rows drawn at opacity 0; else null. WebGPU only.
   */
  readonly cloth: AosrigClothState | null;
  /**
   * The GPU programs built ahead of the first frame (the deformation's passes, the mouth's);
   * already awaited by `createAosrigSplat`, so a host that awaits it again (a swap, before it
   * marks the copy compiled) waits for nothing more.
   *
   * @returns Resolves once everything is built.
   */
  compile(): Promise<void>;
  /**
   * Pose face, body and splats after AnimationMixer and procedural aim have run.
   *
   * @param expression The face's controls.
   * @param gaze The eyes' turn.
   * @param camera The camera the sink is drawn for.
   * @param dt The frame's time step, s, for the strand hair (the clock's own frame when the host gives none).
   */
  render(expression: Float32Array, gaze: ArrayLike<number>, camera: Camera, dt?: number): void;
  /**
   * What a crowd draws this character from (`gameable/three`'s `createCrowd`): its records and frame values
   * (`TslDeform.crowdSource`), its points, and its skin matrices for the rig's pose now (16 floats a joint, the rig's
   * own frame). Null on any path but WebGPU's TSL chunks. The fallback skin has none.
   */
  crowdSource?(): (CrowdSource & { points: number; writeSkin(into: Float32Array): void }) | null;
  /** Free owned GPU resources and slot range. The caller owns the sink. */
  /**
   * A test lever on the fallback skin: draw this share of the points (0 to 1), an evenly spread subset. Absent on
   * the WebGPU runtime.
   */
  setPointShare?(share: number): void;
  /** A test lever on the fallback skin: when the draw order is remade. Absent on the WebGPU runtime. */
  setSortMode?(mode: 'pose' | 'turn' | 'slow' | 'frozen'): void;
  /**
   * A test lever on the fallback skin: how it spends the chip's time (`WebglSkinOptions` in `webglSkin.ts`: the skin
   * in the vertex stage or in a pass of its own, the lazy fetches, the colour bands). Absent on the WebGPU runtime.
   */
  setSkinOptions?(options: {
    skin?: 'vertex' | 'pass' | 'stream';
    lazyFetch?: boolean;
    shBands?: 0 | 1 | 2 | 3;
    extentSigma?: number;
    minContribution?: number;
    drawScale?: number;
    leanOrderUpload?: boolean;
    boneMask?: 'all' | 'arms and hands' | 'upper body' | readonly string[];
    sortMaxPerSecond?: number;
    nearCutM?: number;
    poseHz?: number;
    streamLean?: boolean;
    drawShape?: 'full' | 'disc' | 'auto';
    discBelowPx?: number;
    maxPointPx?: number;
    maskMode?: 'compact' | 'live';
  }): unknown;
  /**
   * The fallback skin only: take another level of the same character into this runtime without a new material
   * (`WebglAosrigSplat.swapLevel`); the sink's capacity bounds the levels it can take.
   */
  swapLevel?(bundle: AosrigSplatBundle, pause?: () => Promise<void>): Promise<void>;
  /** The fallback skin only: build and compile the skin variants a page will switch between, once, behind its loading screen. */
  warmSkinVariants?(
    modes: readonly ('vertex' | 'pass' | 'stream')[],
    nextFrame: () => Promise<void>,
  ): Promise<void>;
  dispose(): void;
}

/**
 * How an exported character deforms:
 * - `'tsl'` (the default): the head pass and the splat deformation as TSL compute nodes
 *   (`tslDeform.ts`), on WebGPU and, as transform feedback, on the WebGL2 fallback.
 * - `'wgsl'`: `bound_splat.wgsl` and the mouth's WGSL passes as compute pipelines on the
 *   renderer's own device (`wgslDeform.ts`); WebGPU only. The path measured on Tala Me This.
 * - `'webgl-skin'`: the vertex-stage skin for a phone without WebGPU (`webglSkin.ts`): the
 *   records in textures, the draw order from a worker; takes a `splat` instead of a `sink`.
 */
export type AosrigDeform = 'tsl' | 'wgsl' | 'webgl-skin';

/** What every path takes. */
interface AosrigSplatCommonOptions {
  bundle: AosrigSplatBundle;
  rig: Object3D;
  /** The renderer that owns the sink; runs the passes. */
  renderer: WebGPURenderer;
  /**
   * Awaited between slices of the build's main-thread work, so frames keep drawing while a character is
   * built behind one already on screen. Omit to build in one go.
   */
  pause?: () => Promise<void>;
  /** The bone mask this character is made with; the shared default (`setBoneMaskDefault`) when omitted. */
  boneMask?: BoneMaskChoice;
  /**
   * Keep every point's rest centre and group on the sink (its `restPoints()` buffer), for a game's point hook
   * (`AnimatedGaussianSplat.setPointHook`, fork edit 23): xyz the rest centre in the character's own space, w the
   * joint that carries most of the point. 16 bytes a point. Omit and nothing is kept. WebGPU only.
   */
  restPoints?: boolean;
  /**
   * Give every point a surface direction, for the splat's lighting (`setEnvironmentLighting`): read at load from
   * the meshes the points ride on (`restNormals.ts`), turned with the joints every frame, carried in lanes the
   * buffers already have. Without it a lit character's directions are guessed from each point's own shape, which
   * is noise on a studio character. It costs loading time (about 2.5 s for 336,000 points on a desk, in slices
   * between frames when `pause` is given), so it is asked for: omit it for a character nobody lights. The TSL
   * paths only.
   */
  surfaceNormals?: boolean;
}

/** The options of {@link createAosrigSplat}: the compute paths over a sink, or the vertex-stage skin over a splat. */
export type AosrigSplatOptions = AosrigSplatCommonOptions &
  (
    | {
        /** The deformation: the TSL passes by default, or the WGSL pipeline. */
        deform?: 'tsl' | 'wgsl';
        /**
         * Mouth-neighbourhood expression motion: triangle frame (`frame`, default), or the studio's
         * four weighted vertex displacements (`studio`), without expression rotation/stretch.
         * Body skinning, plugs, caps and visibility rules are retained. Selected at load.
         */
        mouthMotion?: 'frame' | 'studio';
        /** The sink. On WebGL2 it holds this character alone (its every slot is written each frame). */
        sink: SplatSink;
        /**
         * The object the sink draws its points in, when that is not where the rig stands: a sink several
         * characters share, so their points are sorted together (`createSharedCharacterSplat`). Each frame the
         * skin is carried from the rig's frame into this one, so the points land where the rig stands in the
         * world. Omit it for a sink of the character's own, drawn under the rig's parent as the loaders put it.
         * WebGPU only; the mouth's inside is not drawn with it (its render has the character's own frame).
         */
        frame?: Object3D;
        /** The renderer is on the WebGL2 fallback: transform-feedback compute, PBO reads (TSL only). */
        webgl?: boolean;
        /** The WGSL path's device; the renderer's own (`prepareLiftDevice`) when omitted. */
        device?: GPUDevice;
        /** Free a storage attribute's GPU buffers (`@gameable/splat`'s `releaseStorageAttribute`). */
        releaseBuffer?: (attribute: object) => void;
        /** The WGSL mouth's `GPUBuffer` behind a storage attribute (`@gameable/splat`'s `acquireStorageGPUBuffer`). */
        acquireBuffer?: (attribute: object) => GPUBuffer;
        /**
         * Drop the copy here of a storage attribute the card already holds (`gameable/splat`'s
         * `releaseStorageCopies`), for the inputs nothing on this side reads again once they are on the
         * card: the head's and the deformation's (with `acquireBuffer`, sent there at the build).
         * WebGPU only; omit it to keep every copy.
         */
        releaseCopy?: (attribute: object) => void;
        /**
         * Draw the inside of the mouth when the package carries it: a second sink for the teeth's
         * points, or the frozen mouth's mode and look. Omit to draw the character without it.
         */
        mouth?: AosrigMouthOptions;
      }
    | {
        deform: 'webgl-skin';
        /** The fallback's splat (`@gameable/splat`'s `createWebglSkinnedSplat`), which holds this character alone. */
        splat: WebglSkinTarget;
      }
  );

/**
 * The WebGL2 node's whole inputs from the one chunk the character was packed into (the chunk is
 * the character's size there): the same arrays, the layout `createBoundInputs` gives.
 *
 * @param chunked The inputs, filled, as one chunk.
 * @returns The whole inputs.
 */
export function wholeInputs(chunked: ChunkedBoundInputs): BoundInputs {
  const attributes = chunked.chunks.length === 1 ? chunked.chunks[0].attributes : [];
  if (attributes.length !== 3) throw new Error('aosrig-splat: the WebGL inputs are one full chunk');
  const [floats, uints, extra] = attributes.map((a) => a.array);
  return {
    floats: floats as Float32Array,
    uints: uints as Uint32Array,
    extra: extra as Uint32Array,
    count: chunked.count,
    shCount: chunked.shCount,
    shAt: chunked.shAt,
    shadeAt: chunked.chunks[0].shadeAt,
    shSteps: chunked.shSteps,
    sh: new Uint8Array((extra as Uint32Array).buffer, (chunked.shAt + chunked.shCount) * 4),
    add() {
      throw new Error('aosrig-splat: the WebGL inputs are packed straight into their chunk');
    },
  };
}

/**
 * Bind an animated skeleton to the exported Gaussian cloud: version 2's aosrig-v2 skeleton
 * (`createSomaRig` of the bundle's) or version 1's aosrig_v0 glTF rig.
 *
 * By default the face and the splats deform in two TSL compute passes (`tslDeform.ts`) that
 * the renderer runs once a frame, on WebGPU or, as transform feedback, on the WebGL2 fallback.
 * `deform: 'wgsl'` keeps the WGSL compute pipeline (`bound_splat.wgsl`) on the renderer's own
 * device, and `deform: 'webgl-skin'` the vertex-stage skin for a phone without WebGPU
 * ({@link AosrigDeform}). Every path plays the same package the same way: the pose corrections,
 * the closed mouth's inside points and their band cap, and (on the compute paths) the mouth.
 *
 * @param options Verified export, its rig, the renderer and the splat sink (or splat).
 * @returns A deformation runtime; call render after the body animator updates.
 * @example
 * ```ts
 * const character = await createAosrigSplat({ bundle, rig, sink, renderer });
 * character.render(expression, [0, 0, 0, 0], camera);
 * ```
 */
export async function createAosrigSplat(options: AosrigSplatOptions): Promise<AosrigSplatRuntime> {
  const runtime = await buildAosrigSplat(options);
  // The package's own UV attachment, applied here so every player of the package draws the face as the studio does
  // (the published page, a phone, a headset, a game): Nia's lips were right in the studio and wrong on her
  // page, which never set the file the studio set on its own.
  const drawable =
    options.deform !== 'webgl-skin' && options.deform !== 'wgsl' && options.webgl !== true;
  const attach = runtime.setUvAttachment.bind(runtime);
  runtime.setPackageUvAttachment = async (uv) => {
    const fd = uv.faceDecoder;
    const refused = uv.faceDecoderRefused;
    const target = {
      setUvAttachment: attach,
      uvAttachmentFrom: null as 'package' | null,
      facePackageDecoder: fd
        ? { info: fd.info, block: fd.block, applied: false, reason: null }
        : refused
          ? { info: refused.info, block: null, applied: false, reason: refused.reason }
          : null,
    };
    await applyPackageUvAttachment(target, uv.uvAttachment, drawable, fd?.rows);
    runtime.uvAttachmentFrom = target.uvAttachmentFrom;
    runtime.facePackageDecoder = target.facePackageDecoder;
  };
  await runtime.setPackageUvAttachment(options.bundle);
  // the host's own attachment after this one is no longer the package's (nor its decoder's rows)
  return trackHostUvAttachment(runtime);
}

async function buildAosrigSplat(options: AosrigSplatOptions): Promise<AosrigSplatRuntime> {
  if (options.deform === 'webgl-skin') {
    const { bundle, rig, renderer, splat } = options;
    return createWebglAosrigSplat({
      bundle,
      rig,
      renderer,
      splat,
      ...(options.pause ? { pause: options.pause } : {}),
    });
  }
  const { bundle, rig, sink, renderer, releaseBuffer } = options,
    d = bundle.descriptor;
  const wgslPath = options.deform === 'wgsl';
  const webgl = options.webgl === true;
  if (wgslPath && webgl) throw new Error('aosrig-splat: the WGSL deformation runs on WebGPU only');
  const requiredFile = (name: string): Uint8Array => {
    const bytes = bundle.files.get(name);
    if (!bytes) throw new Error(`aosrig-splat: missing ${name}`);
    return bytes;
  };
  // The body points file as read (16 MB a phone rider) and its bindings decoded (8 MB): the build
  // reads them, the frame never does. Let go at the end of the build: a name the runtime's own
  // functions shared would keep them for the character's life.
  // (its lip shade is read and checked once, just below, not here too)
  // (in slices when the build has a pause: a big character's bindings held the page about 60 ms in one block)
  // (read ahead by the loader while the points came, when it could: `bundle.readAhead`)
  const ahead = bundle.readAhead;
  let bindings: Float32Array | null = ahead
    ? ahead.records
    : options.pause
      ? await parseBindingsSliced(requiredFile('bindings.bin'), d, false, options.pause)
      : parseBindings(requiredFile('bindings.bin'), d, false);
  // A video-trained character's lip seam and contact shadow (lipShade.ts), after the records: its tables go to the
  // card beside the head at rest, the rule runs in the deformation every frame; a package without them draws as before.
  const shade = ahead
    ? ahead.shade
    : options.pause
      ? await parseBindingShadeSliced(requiredFile('bindings.bin'), d, options.pause)
      : parseBindingShade(requiredFile('bindings.bin'), d);
  const shadeTables = ahead
    ? ahead.shadeTables
    : !shade
      ? null
      : options.pause
        ? await lipShadeTablesSliced(shade, 'bits', options.pause)
        : lipShadeTables(shade, 'bits');
  const shadeWords =
    shade && shadeTables ? { words: shadeTables.words, rowsEnd: shade.rowsEnd } : undefined;
  // the layout the TSL node reads: offsets relative to each chunk's own tables
  const shadeLayout: LipShadeLayout | undefined =
    shade && shadeTables ? lipShadeLayout(shade, shadeTables.offsets, 0) : undefined;
  let ply: GaussianPly | null = parseGaussianPly(requiredFile('character.ply'), d.splatCount);
  await options.pause?.();
  // Strand hair, when the package carries hair/ (../hair/hairRuntime.ts): read and checked against
  // this splat now, its rows re-bound as the chunks are packed below, its guide points bone slots after the
  // rig's joints. Never on WebGL2 (its bone table holds the rig alone).
  let hair: HairData | null = null;
  if (!webgl && bundle.hair) {
    const parsed = parseHairFiles(bundle.hair.json, bundle.hair.bind);
    const why = parsed
      ? hairRestMismatch(parsed, d.splatCount, plyRestCentre(ply, d.plyToCharacter))
      : 'hair/hair.json or hair/hair.bind.bin is not a hair build';
    if (why) console.warn(`aosrig-splat: the strand hair is not used: ${why}`);
    else if (parsed && d.jointNames.length + hairSlotCount(parsed) > MAX_BONES)
      console.warn(
        `aosrig-splat: the strand hair is not used: ${String(hairSlotCount(parsed))} slots and ${String(d.jointNames.length)} joints are more than the bone table's ${String(MAX_BONES)}`,
      );
    else hair = parsed;
  }
  const hairSlots = hair ? hairSlotCount(hair) : 0;
  // Validate every replacement block before making any changes to the captured rows.
  let cloth: ClothData | null = null;
  let clothBlocks: { count: number; ply: GaussianPly; bindings: Float32Array }[] = [];
  if (!webgl && bundle.cloth) {
    try {
      const parsed = parseClothFiles(bundle.cloth.manifest, bundle.cloth.files);
      if (!parsed) throw new Error('invalid cloth manifest or missing files');
      const mismatch = clothRestMismatch(
        parsed,
        d.splatCount,
        plyRestCentre(ply, d.plyToCharacter),
      );
      if (mismatch) throw new Error(mismatch);
      clothBlocks = [...(parsed.fill ? [parsed.fill] : []), ...parsed.pieces].map((block) => ({
        count: block.count,
        ply: parseGaussianPly(block.ply, block.count),
        bindings: parseBindings(block.bind, { ...d, splatCount: block.count }),
      }));
      cloth = parsed;
    } catch (error) {
      console.warn('aosrig-splat: the cloth is not used:', error);
    }
  }
  const clothRows = clothBlocks.reduce((n, block) => n + block.count, 0);
  /** The bone table: the rig's joints and the hair's slots after them. */
  const boneCount = d.jointNames.length + hairSlots;
  // The pose corrections: read now so a bad folder is refused before anything is allocated,
  // and never the reason a character does not load. The closed mouth's inside points the same way.
  const corrections = parseCorrections(bundle);
  const extraPoints = corrections.reduce((n, c) => n + c.points, 0);
  let hidden = parseHiddenPoints(bundle);
  const skinSource = skinSourceOf(bundle, rig);
  const jointBones = skinSource.bones;
  // A package without a registered head (a creature) builds no head pack: the deformation reads
  // the skin alone, through the same programs.
  const headless = isHeadless(d);
  const backend = headless
    ? null
    : new GnmRigBackend({
        packFile: 'head.aosrig',
        log: () => undefined,
      });
  // The WGSL path runs on the renderer's own device; the TSL path reaches it only to keep a
  // game's rest points (storage buffers in the vertex stage: WebGPU only).
  const device: GPUDevice | null =
    wgslPath || (options.restPoints === true && !webgl) || (cloth !== null && !webgl)
      ? (options.device ?? prepareLiftDevice(renderer))
      : null;
  let range: SlotRange | undefined;
  let clothRuntime: ClothRuntime | null = null;
  let head: DeformHead | null = null;
  let wgsl: WgslDeform | null = null;
  // The chunks made so far, freed if the build fails.
  let madeChunks: readonly BoundChunk[] = [];
  try {
    if (!backend) {
      // no head pack to read
    } else if (wgslPath) {
      await backend.init({
        device: device as GPUDevice,
        getBytes: (n: string) => bundle.files.get(n),
        controlNames: [],
        expectVerts: d.headVertexCount,
      });
    } else {
      await backend.initWithoutDevice({
        getBytes: (n: string) => bundle.files.get(n),
        controlNames: [],
        expectVerts: d.headVertexCount,
      });
    }
    await options.pause?.();
    // The mouth's opening for the lip shade, from the lips' inner edges on the CPU each frame (made now, while the
    // pack's blobs are still here).
    let opening = shade && backend ? lipOpeningTracker(backend.assets, shade.open) : null;
    const lipOpen = new Float32Array(2);
    // The package's face table (or the stopgap); none without a head.
    const mapper = backend
      ? createBundleFaceMapper(bundle, backend.assets.header.headExt)
      : noFaceMapper();
    // The head pack's vertex count, 0 without one.
    const headVertices = backend ? backend.assets.vertexCount : 0;
    const controls = new Float32Array(mapper.dim);
    const matrices = new Float32Array(Math.max(128, boneCount) * 16);
    const capturedRows = d.splatCount + extraPoints;
    range = sink.allocate(capturedRows + clothRows);
    if (cloth && device) {
      try {
        const made = await createClothRuntime(cloth, {
          device,
          sink: sink.buffers,
          firstRow: range.offset + capturedRows + (cloth.fill?.count ?? 0),
          jointNames: d.jointNames,
        });
        clothRuntime = made.runtime;
        console.info(`aosrig-splat: the cloth: ${made.note}`);
      } catch (error) {
        console.warn('aosrig-splat: the cloth is not used:', error);
        cloth = null;
        clothBlocks = [];
        // No deformation uploads have started. Return the replacement slots before packing.
        sink.free(range);
        range = undefined;
        range = sink.allocate(capturedRows);
      }
    }
    // On WebGL2 the deformation writes every slot of the sink, the ones outside this character
    // invisible: a sink there holds one character, and one already in it would be blanked.
    if (webgl && range.offset !== 0)
      throw new Error('aosrig-splat: on WebGL2 a sink holds one character; give each its own sink');
    const allocatedRange = range;
    // The bone mask on this path: the points left out keep their slots at opacity 0 (undrawn), the rest its ramp.
    const maskChoice = options.boneMask ?? boneMaskDefault();
    const maskWeights = maskChoice === 'all' ? null : boneMaskWeights(d.jointNames, maskChoice);
    const maskEdge = boneMaskEdgeFor(maskChoice);
    sink.setBoundingSphere(d.bounds.center, d.bounds.radius);
    // The head at rest (for the plugs' moves) and the lips' band splats' own shapes, in one
    // buffer: with it the deformation binds eight storage buffers, the number every WebGPU
    // device allows a page that asks for no limits.
    // Without a head, one empty vertex where the head's rest goes (no point reads it).
    const restHead = backend ? new Float32Array(restVertices(backend.assets)) : new Float32Array(3);
    // Reconstruct the studio's neighbourhood and sheet from the shipped data, before releasing head blobs.
    const face = hidden ? faceSplatsOf(ply, bindings, d.plyToCharacter) : null;
    const mesh = hidden && backend?.assets.mouth ? buildMouthMesh(backend.assets.mouth) : null;
    // The exporter promotes inside rows to the visible band. They remain band rows
    // for skin, but the fill still needs their original lip-pair/line evidence.
    // The mouth's load-time passes take seconds on a large build (641k points: the page
    // stood still for 10 s): in slices, the page given back between them, when the build has a pause.
    const restOccluded =
      hidden && face?.shape && mesh && options.pause
        ? await mouthRestOccludedSliced(
            face,
            restHead,
            mesh,
            hidden.up,
            hidden.forward,
            mouthSheetPlugs(hidden),
            options.pause,
          )
        : undefined;
    const sheetSources =
      hidden && face
        ? mouthSheetSources(
            hidden,
            face,
            restHead,
            mesh?.ids,
            gnmMouthKinds(headVertices),
            mesh ?? undefined,
            restOccluded,
          )
        : null;
    await options.pause?.();
    const sheet = hidden && face ? buildMouthOpeningSheet(hidden, face) : null;
    const fillSheet = sheetSources && face ? buildMouthOpeningSheet(sheetSources, face) : null;
    await options.pause?.();
    if (hidden && face) {
      const edges =
        mesh && backend
          ? buildLipEdges({
              pack: backend.assets,
              mesh,
              rest: restVertices(backend.assets),
              splats: face,
            })
          : null;
      await options.pause?.();
      const region =
        mesh && edges
          ? { rim: mesh.rim, lip: edges.lip, vertices: edges.verts, interior: mesh.ids }
          : undefined;
      hidden = options.pause
        ? await mouthNeighbourhoodSliced(options.pause, hidden, face, restHead, region)
        : mouthNeighbourhood(hidden, face, restHead, region);
    }
    if (hidden && fillSheet) {
      hidden.fill = new Float32Array(hidden.count * 2);
      hidden.fillCount = new Uint32Array(hidden.count);
      for (let i = 0; i < fillSheet.plugColumn.length; i++) {
        hidden.fill[i * 2] = fillSheet.plugColumn[i];
        hidden.fill[i * 2 + 1] = fillSheet.plugFraction[i];
        hidden.fillCount[i] = fillSheet.plugCount[i];
      }
    }
    // Keep the trim's skin opening/fades byte-identical. Only plugs use the recovered
    // sheet, appended to the same uniform table (header w is its vec4 offset).
    const sheets = [sheet, fillSheet].filter((s) => s !== null);
    const pairVertices = new Uint32Array(sheets.reduce((n, s) => n + s.upper.length * 2, 0));
    const mouthData = new Float32Array(
      Math.max(
        4,
        sheets.reduce((n, s) => n + s.data.length, 0),
      ),
    );
    let vertexAt = 0,
      dataAt = 0;
    const sheetFrames = sheets.map((s) => {
      const at = vertexAt;
      pairVertices.set(s.upper, at);
      pairVertices.set(s.lower, at + s.upper.length);
      vertexAt += s.upper.length * 2;
      s.data = mouthData.subarray(dataAt, dataAt + s.data.length);
      dataAt += s.data.length;
      return {
        sheet: s,
        at,
        upperDelta: new Float32Array(s.upper.length * 3),
        lowerDelta: new Float32Array(s.lower.length * 3),
      };
    });
    const fillAt = sheet ? sheet.data.length : 0;
    let pairExpression =
      sheet && backend ? createVertexExpression(backend.assets, pairVertices) : null;
    const pairPositions = new Float32Array(pairVertices.length * 3);
    const mouthColumns = Array.from({ length: mouthData.length / 4 }, () => new Vector4());
    const bandShape = bandShapesFor(hidden, ply);
    const frameAux = new Float32Array(restHead.length + bandShape.length);
    frameAux.set(restHead);
    frameAux.set(bandShape, restHead.length);
    await options.pause?.();
    const auxArgs = [
      frameAux,
      options.mouthMotion,
      hidden,
      face,
      restHead,
      gnmMouthKinds(headVertices),
      mesh?.ids,
    ] as const;
    const { data: auxData, at: mouthMotionAt } = options.pause
      ? await mouthMotionAuxSliced(options.pause, ...auxArgs)
      : mouthMotionAux(...auxArgs);
    const bandAt = restHead.length;
    // The harmonics' width is the widest file's (a correction's points may carry fewer).
    const shCount = Math.max(ply.shCount, ...corrections.map((c) => c.ply?.shCount ?? 0));
    // Each harmonic's step on the card, over the points and the corrections' new ones: the
    // harmonics go there a byte each (`harmonicSteps`; the studio's packed files bring them so).
    const shSteps =
      !wgslPath && shCount > 0
        ? await harmonicSteps(
            [ply, ...corrections.flatMap((c) => (c.ply ? [c.ply] : []))],
            shCount,
            options.pause,
          )
        : undefined;
    // The deformation's inputs, packed straight into the split layout slice by slice (no 44-float
    // records, no second pass): on WebGPU the TSL path's chunks (each uploaded as soon as it is
    // full, between frames); on WebGL2 one chunk the size of the character, its whole inputs (the
    // transform feedback writes every slot of the sink in one dispatch); or the WGSL pipeline's
    // per-chunk buffers.
    const chunked = wgslPath
      ? null
      : createChunkedInputs(
          allocatedRange.count,
          shCount,
          auxData,
          webgl ? Math.max(1, allocatedRange.count) : undefined,
          shSteps,
          shadeWords,
        );
    // On WebGPU the head pass and the deformation ride their layout's one node each; their
    // compile starts now, beside the packing below.
    if (chunked && !webgl) {
      head = backend ? createSharedGnmNode(backend.assets, renderer) : headlessHead(false);
      // The head's five inputs (the neutral, the seam, the skin, the expression basis: 42 MB a
      // studio head) go to the card now, between frames and before its first compile, and their
      // copies here go: the expressions are blended on the card from them and nothing on this side
      // reads them again. Its output stays (the card writes it every frame; the mouth reads it).
      if (backend && options.acquireBuffer && options.releaseCopy)
        for (const attribute of head.attributes.slice(0, 5)) {
          options.acquireBuffer(attribute);
          options.releaseCopy(attribute);
          await options.pause?.();
        }
      prepareTslDeform(renderer, head, d.jointNames.length, shCount, mouthColumns.length);
    }
    madeChunks = chunked?.chunks ?? [];
    // A full chunk's buffers go to the card now, the page given back after each, so no frame
    // carries the whole character's upload (the renderer's own upload at the compile otherwise),
    // and with `releaseCopy` their copies here go (26 MB a phone rider): the card deforms the
    // points from them every frame and nothing on this side reads them again.
    const upload = async (done: readonly BoundChunk[]): Promise<void> => {
      if (!options.acquireBuffer) return;
      for (const chunk of done)
        for (const attribute of chunk.attributes) {
          options.acquireBuffer(attribute);
          options.releaseCopy?.(attribute);
          await options.pause?.();
        }
    };
    if (wgslPath) {
      // the one aux buffer of the WGSL path: the head at rest and the band shapes, then the lip shade's tables as
      // their bits (set through the words, so a whole number's bits survive)
      let aux: Float32Array | Uint32Array = auxData;
      let wgslShade: LipShadeLayout | undefined;
      if (shade && shadeTables) {
        const words = new Uint32Array(auxData.length + shadeTables.words.length);
        new Float32Array(words.buffer).set(auxData);
        words.set(shadeTables.words, auxData.length);
        aux = words;
        wgslShade = lipShadeLayout(shade, shadeTables.offsets, auxData.length);
      }
      wgsl = await createWgslDeform({
        device: device as GPUDevice,
        backend,
        sink,
        offset: allocatedRange.offset,
        aux,
        bandAt,
        mouthSize: mouthColumns.length,
        boneCount: Math.max(128, boneCount),
        ...(wgslShade ? { shade: wgslShade } : {}),
      });
    }
    // Packed in slices of this many splats, so a build behind a character on screen can pause
    // (and, on the WGSL path, within the device's storage binding limit).
    const chunkSize = Math.min(262144, wgsl?.maxChunk ?? 262144);
    // The meshes under the points, for their rest normals (the TSL path; a rig without normals
    // or a head without triangles simply gives none, and the lighting reads the covariance).
    let normalField: RestNormalField | null = null;
    if (chunked && options.surfaceNormals === true) {
      try {
        const surface = rigSurfaceOf(rig);
        const faces = backend?.assets.faces ?? [];
        const headRest = new Float32Array(restHead);
        if (surface.positions.length > 0)
          normalField = restNormalField(
            surface,
            faces.length > 0
              ? { positions: headRest, normals: vertexNormalsOf(headRest, faces) }
              : null,
            (backend?.assets.mouth?.groups ?? []).map((group) => group.vertices),
          );
      } catch (error) {
        console.warn('aosrig-splat: no rest normals; the lighting reads the covariance:', error);
      }
    }
    // A game's point hook reads each point's rest centre and group (the joint carrying most of it)
    // from the sink.
    const restBuffer =
      options.restPoints === true && sink.restPoints && device ? sink.restPoints() : null;
    const addChunk = async (
      records: Float32Array,
      sh: Float32Array,
      chunkSh: number,
      count: number,
      at: number,
    ): Promise<void> => {
      if (restBuffer !== null && device) {
        const rest = restPointsOf(records, count);
        device.queue.writeBuffer(
          restBuffer,
          (allocatedRange.offset + at) * 16,
          rest.buffer,
          rest.byteOffset,
          rest.byteLength,
        );
      }
      if (wgsl) wgsl.add(records, sh, chunkSh, count, at);
      else if (chunked)
        await upload(await chunked.add(records, sh, chunkSh, count, at, options.pause));
    };
    // On WebGPU the TSL path packs straight into its chunks' split layout, slice by slice, with
    // the lanes and the rest points written there: no 44-float records, no second pass.
    const rest4 = new Float32Array(SPLIT_SLICE_REST * 4);
    const normals3 = new Float32Array(SPLIT_SLICE_REST * 3);
    // A finished chunk's own points (not the corrections' new ones) evened out among themselves, as
    // the records path does a piece at a time, before the chunk goes to the card.
    const evenDone = (done: readonly BoundChunk[]): readonly BoundChunk[] => {
      if (normalField === null) return done;
      for (const chunk of done) {
        const floats = chunk.attributes[0]?.array;
        if (!(floats instanceof Float32Array)) continue;
        // In pieces of the records path's size: one on WebGPU (its chunks are that size), the
        // character's own pieces in the one chunk on WebGL.
        const own = Math.min(chunk.count, d.splatCount - chunk.at);
        for (let from = 0; from < own; from += BOUND_CHUNK)
          evenSplitNormals(floats, from, Math.min(own, from + BOUND_CHUNK));
      }
      return done;
    };
    const uploadEven = (done: readonly BoundChunk[]): Promise<void> => upload(evenDone(done));
    const normalsOfSplit = (out: { floats: Float32Array }, local: number, n: number): void => {
      if (normalField !== null) splitNormals(normalField, out.floats, local, n, normals3);
    };
    const restOfSplit = (
      out: { floats: Float32Array; uints: Uint32Array },
      local: number,
      from: number,
      n: number,
    ): void => {
      if (restBuffer === null || !device) return;
      const rest = restPointsOfSplit(out.floats, out.uints, local, n, rest4);
      device.queue.writeBuffer(
        restBuffer,
        (allocatedRange.offset + from) * 16,
        rest.buffer,
        0,
        n * 16,
      );
    };
    if (chunked) {
      // (names of this block's own: the packing below reads them, the runtime never does)
      const source = ply,
        bound = bindings;
      // the lanes the page adds after the pack (normals, the corrections' and hidden points', the hair's, the rest)
      const lanesOf = (out: ChunkArrays, local: number, from: number, n: number): void => {
        normalsOfSplit(out, local, n);
        ownLanes(out.floats, from, n, corrections, { stride: SPLIT_FLOATS, at: local });
        hiddenLanes(out.uints, from, n, hidden, {
          stride: SPLIT_UINTS,
          at: local,
          lanes: HIDDEN_SPLIT_LANE,
        });
        if (hair) hairSplitLanes(out, local, from, n, hair, d.jointNames.length);
        if (cloth) clothHiddenSplit(out.floats, local, from, n, cloth.hidden);
        restOfSplit(out, local, from, n);
      };
      // A character of more than one chunk is packed by workers, a chunk each, all at once (packWorker.ts): on the
      // page thread its pack was about 0.8 s of a 1.57 M-point character's load. The same function packs
      // either way; a page that cannot make workers packs here, and so does a chunk whose worker failed.
      const pool = d.splatCount > BOUND_CHUNK ? createPackPool() : null;
      const packOnPage = (
        out: Parameters<typeof lanesOf>[0],
        local: number,
        from: number,
        n: number,
      ) => {
        for (let s = 0; s < n; s += BOUND_SLICE) {
          const m = Math.min(BOUND_SLICE, n - s);
          packGaussianSplit(
            source,
            bound,
            d.plyToCharacter,
            from + s,
            m,
            out,
            local + s,
            chunked.shCount,
          );
          lanesOf(out, local + s, from + s, m);
        }
      };
      try {
        await uploadEven(
          pool
            ? await chunked.fillChunks(0, d.splatCount, async (out, local, from, n, fresh) => {
                // every chunk starts here at once, and each copies its rows for its worker: the page given back
                // between them (Tyrone: 76 ms in one block)
                await options.pause?.();
                const shByteOffset = out.sh.byteOffset,
                  shLength = out.sh.length;
                let back: Awaited<ReturnType<typeof pool.pack>>;
                try {
                  const range = packRangeOf(
                    source,
                    bound,
                    d.plyToCharacter,
                    from,
                    n,
                    out,
                    local,
                    chunked.shCount,
                  );
                  back = await pool.pack(
                    {
                      ...range,
                      data: new DataView(
                        source.data.buffer,
                        source.data.byteOffset + from * source.stride,
                        n * source.stride,
                      ),
                      rowsAt: from,
                      bindings: bound.subarray(from * 28, (from + n) * 28),
                      bindingsAt: from,
                    },
                    out.words,
                  );
                } catch (error) {
                  // the chunk's arrays may have gone to the worker: packed on the page into new ones
                  console.warn(
                    'aosrig-splat: a packing worker failed; this chunk is packed on the page:',
                    error,
                  );
                  const page = fresh();
                  packOnPage(page, local, from, n);
                  return page;
                }
                const written = {
                  floats: back.floats,
                  uints: back.uints,
                  words: back.words,
                  sh: new Uint8Array(back.words.buffer, shByteOffset, shLength),
                  shSteps: out.shSteps,
                };
                for (let s = 0; s < n; s += BOUND_SLICE)
                  lanesOf(written, local + s, from + s, Math.min(BOUND_SLICE, n - s));
                return written;
              })
            : await chunked.fill(
                0,
                d.splatCount,
                (out, local, from, n) => {
                  packGaussianSplit(
                    source,
                    bound,
                    d.plyToCharacter,
                    from,
                    n,
                    out,
                    local,
                    chunked.shCount,
                  );
                  lanesOf(out, local, from, n);
                },
                options.pause,
              ),
        );
      } finally {
        pool?.dispose();
      }
      await options.pause?.();
    }
    for (let start = 0; !chunked && start < d.splatCount; start += chunkSize) {
      const count = Math.min(chunkSize, d.splatCount - start);
      const {
        records,
        sh,
        shCount: chunkSh,
      } = await packChunk(ply, bindings, d.plyToCharacter, start, count, options.pause);
      ownLanes(records, start, count, corrections);
      hiddenLanes(records, start, count, hidden);
      if (hair) hairRecordLanes(records, start, count, hair, d.jointNames.length);
      if (cloth) clothHiddenLanes(records, start, count, cloth.hidden);
      if (maskWeights !== null) maskOpacityInPlace(records, count, maskWeights, maskEdge);
      await addChunk(records, sh, chunkSh, count, start);
      await options.pause?.();
    }
    // The corrections' own new splats, after the character's, each shown by its side's weight.
    let extraStart = d.splatCount;
    for (const [index, c] of corrections.entries()) {
      if (!c.ply || !c.bindings) continue;
      if (chunked) {
        const { ply: cp, bindings: cb } = c;
        await uploadEven(
          await chunked.fill(
            extraStart,
            c.points,
            (out, local, from, n) => {
              const row = from - extraStart;
              packGaussianSplit(cp, cb, d.plyToCharacter, row, n, out, local, chunked.shCount);
              normalsOfSplit(out, local, n);
              newLanes(out.floats, n, index, c.pointsSide.subarray(row, row + n), {
                stride: SPLIT_FLOATS,
                at: local,
              });
              restOfSplit(out, local, from, n);
            },
            options.pause,
          ),
        );
        extraStart += c.points;
        continue;
      }
      for (let start = 0; start < c.points; start += chunkSize) {
        const count = Math.min(chunkSize, c.points - start);
        const packed = packGaussianChunk(c.ply, c.bindings, d.plyToCharacter, start, count);
        newLanes(packed.records, count, index, c.pointsSide.subarray(start, start + count));
        if (maskWeights !== null) maskOpacityInPlace(packed.records, count, maskWeights, maskEdge);
        await addChunk(packed.records, packed.sh, packed.shCount, count, extraStart + start);
      }
      extraStart += c.points;
    }
    // The cloth's rows after the corrections': the fill (skinned by the deformation like any row), then each
    // piece's points, bound to the root here; the pass places them on the cloth each frame.
    if (cloth) {
      for (const block of clothBlocks) {
        const { ply: bp, bindings: bb } = block;
        const blockStart = extraStart;
        if (chunked) {
          await uploadEven(
            await chunked.fill(
              blockStart,
              block.count,
              (out, local, from, n) => {
                packGaussianSplit(
                  bp,
                  bb,
                  d.plyToCharacter,
                  from - blockStart,
                  n,
                  out,
                  local,
                  chunked.shCount,
                );
                normalsOfSplit(out, local, n);
                ownLanes(out.floats, from, n, [], { stride: SPLIT_FLOATS, at: local });
                restOfSplit(out, local, from, n);
              },
              options.pause,
            ),
          );
        } else {
          for (let start = 0; start < block.count; start += chunkSize) {
            const count = Math.min(chunkSize, block.count - start);
            const packed = packGaussianChunk(bp, bb, d.plyToCharacter, start, count);
            ownLanes(packed.records, blockStart + start, count, []);
            if (maskWeights !== null)
              maskOpacityInPlace(packed.records, count, maskWeights, maskEdge);
            await addChunk(packed.records, packed.sh, packed.shCount, count, blockStart + start);
          }
        }
        extraStart += block.count;
        await options.pause?.();
      }
    }
    let tsl: TslDeform | null = null;
    if (chunked) {
      head ??= backend ? createGnmNode(backend.assets, webgl) : headlessHead(webgl);
      tsl = createTslDeform({
        ...(webgl ? { inputs: wholeInputs(chunked) } : { chunked }),
        offset: allocatedRange.offset,
        joints: boneCount,
        bandAt,
        mouthData: mouthColumns,
        head,
        sink,
        renderer,
        webgl,
        ...(releaseBuffer ? { releaseBuffer } : {}),
        ...(shadeLayout ? { shade: shadeLayout } : {}),
        motionAt: mouthMotionAt,
      });
      // Built ahead, off the frame: three builds a compute pipeline synchronously on its first
      // dispatch otherwise (Tala's first picture a second later, a swap's frame 100 ms longer).
      await tsl.compile();
    }
    // The arms that drive the corrections: joints as indices, read each frame.
    const drives = corrections.flatMap((c, index) =>
      c.drives.map((drive) => ({
        slot: index * 2 + drive.side,
        upper: jointBones[d.jointNames.indexOf(drive.bone[0])],
        lower: jointBones[d.jointNames.indexOf(drive.bone[1])],
        frame: d.jointNames.indexOf(drive.frame),
        drive,
      })),
    );
    const angles = new Float32Array(4),
      weights = new Float32Array(4);
    const correctionStats = corrections.map((c) => ({
      name: c.name,
      points: c.points,
      faded: fadedCount(c.fade),
    }));
    // The lanes are packed and the drives read: the per-splat arrays and the parsed PLYs go.
    corrections.length = 0;
    const corrective: AosrigCorrectiveState | null = correctionStats.length
      ? {
          corrections: correctionStats,
          angles,
          weights,
          enabled: true,
        }
      : null;
    const upperAt = new Vector3(),
      lowerAt = new Vector3();
    const hiddenPoints: AosrigMouthHiddenState | null = hidden
      ? {
          count: hidden.count,
          plugs: hidden.plugs,
          band: hidden.band,
          enabled: true,
          bandCap: true,
        }
      : null;
    const axes = new Float32Array(8);
    if (hidden) {
      axes.set(hidden.up, 0);
      axes.set(hidden.forward, 4);
    }
    const inverse = new Matrix4(),
      cameraPosition = new Vector3();
    // A shared sink's frame (see `frame`): the rig's place in it, and a joint's skin carried there
    const frame = 'sink' in options ? (options.frame ?? null) : null;
    if (frame && webgl) throw new Error('aosrig-splat: a shared sink (frame) is WebGPU only');
    const place = new Matrix4();
    // A studio walk can move SOMA's Root inside the rig rather than moving the sink.
    // Its depth bins must follow too; shared sinks keep their owner-supplied cloud bounds.
    const boundsRoot = bundle.soma?.skeleton.joints.findIndex((joint) => joint.parent < 0) ?? -1;
    const skinBounds =
      !frame && boundsRoot >= 0 ? new SkinBounds(sink, d.bounds, boundsRoot) : null;
    // The mouth's inside: optional, and never the reason a character does not load.
    let mouth: AosrigMouth | null = null;
    const headJoint = backend ? d.jointNames.indexOf(headJointOf(d)) : -1;
    const headSkin =
      headJoint >= 0
        ? matrices.subarray(headJoint * 16, headJoint * 16 + 16)
        : matrices.subarray(0, 16);
    if (options.mouth && backend && (bundle.mouthMesh ?? bundle.teeth) && backend.assets.mouth) {
      try {
        const acquireBuffer = options.acquireBuffer ?? options.mouth.acquireBuffer;
        if (wgsl && !acquireBuffer)
          throw new Error(
            "aosrig-splat: the WGSL mouth needs acquireBuffer (@gameable/splat's acquireStorageGPUBuffer)",
          );
        mouth = await createAosrigMouth({
          pack: backend.assets,
          // the package's frozen meshes when they were fetched, never both
          ...(bundle.mouthMesh ? { frozen: bundle.mouthMesh } : { teeth: bundle.teeth }),
          plyShift: [d.plyToCharacter[3], d.plyToCharacter[7], d.plyToCharacter[11]],
          face: faceSplatsOf(ply, bindings, d.plyToCharacter),
          character: sink,
          options: options.mouth,
          renderer,
          webgl,
          ...(releaseBuffer ? { releaseBuffer } : {}),
          ...(wgsl && acquireBuffer
            ? { wgsl: { device: wgsl.device, headVerts: wgsl.headVerts, acquireBuffer } }
            : tsl
              ? { head: { attribute: tsl.head.outputAttribute, capacity: tsl.head.capacity } }
              : {}),
        });
        await mouth.compile();
      } catch (error) {
        if (options.mouth.onError) options.mouth.onError(error);
        else console.warn('aosrig-splat: the mouth interior was not built:', error);
      }
    }
    // The head's inputs, its rest vertices and the mouth are made: the face rig keeps what the
    // frame reads and lets the pack's file go (42 MB a studio head), and the body's points file
    // and bindings go.
    backend?.releaseBlobs();
    ply = null;
    bindings = null;
    let disposed = false;
    // The hair sim, made on the first frame (the recording is taken against real skin matrices).
    const hairRuntime: HairRuntime | null = hair
      ? createHairRuntime(hair, d.jointNames.length)
      : null;
    let hairLast = -1;
    const rigMatrices = clothRuntime && frame ? new Float32Array(matrices.length) : null;
    const frameInputs: DeformationFrameInputs = {
      controls,
      matrices,
      weights,
      axes,
      lipOpen,
      camera: new Float64Array(3),
      mouth: new Float64Array(mouth ? 60 : 0),
      hidden: false,
      bandCap: true,
      corrective: false,
    };
    // Only harmonics read the bound pass's camera. Mouth view inputs remain independent.
    const lastFrame = new FrameInputs(frameInputs, tsl?.readsCamera ?? wgsl?.readsCamera ?? false);
    const sortGate = createSortGate();
    const mouthSize = new Vector2();
    const surface = new SurfaceOverrides(d.jointNames, boneCount);
    // The face's whole table, after the stand: into the head's buffer on the card (the head pass reads it there), and
    // the lips' readers on the page made again from it (`setExpressionTable`).
    const fillTable =
      tsl && head && backend && !webgl && options.acquireBuffer
        ? async (whole: Uint8Array): Promise<void> => {
            const pack = parseAosRig(whole);
            const built = backend.assets;
            if (pack.vertexCount !== built.vertexCount || pack.coeffCount !== built.coeffCount)
              throw new Error(
                'setExpressionTable: the head is not the one the character was built with',
              );
            const target = head?.attributes[4];
            if (!target || !options.acquireBuffer)
              throw new Error('setExpressionTable: no head buffer on the card to write');
            const gpuDevice = getGPUDevice(renderer);
            const buffer = options.acquireBuffer(target);
            const words = pack.basis;
            // 4 MB a slice, the page given back between them (the queue copies each before it returns)
            const step = 1 << 20;
            for (let at = 0; at < words.length; at += step) {
              if (disposed) return;
              const n = Math.min(step, words.length - at);
              gpuDevice.queue.writeBuffer(
                buffer,
                at * 4,
                words.buffer,
                words.byteOffset + at * 4,
                n * 4,
              );
              await options.pause?.();
            }
            if (shade) opening = lipOpeningTracker(pack, shade.open);
            await options.pause?.();
            if (sheet) pairExpression = createVertexExpression(pack, pairVertices);
            lastFrame.invalidate();
          }
        : null;
    return {
      mapper,
      mouth,
      corrective,
      hiddenPoints,
      hair: hairRuntime,
      cloth: clothRuntime,
      ...(fillTable ? { setExpressionTable: fillTable } : {}),
      setAntialiased(on) {
        if (!disposed) sink.setAntialiased?.(on, allocatedRange);
      },
      setUvAttachment: createUvAttachmentSetter({
        count: d.splatCount,
        headRest: restHead,
        disposed: () => disposed,
        async install(prepared, decoderRows) {
          if (!tsl?.setUvAttachment || !options.acquireBuffer)
            throw new Error('setUvAttachment requires chunked TSL on WebGPU and acquireBuffer');
          await tsl.setUvAttachment(
            prepared,
            restHead,
            device ?? prepareLiftDevice(renderer),
            options.acquireBuffer,
            options.releaseCopy,
            decoderRows,
            options.pause,
          );
        },
        setAntialiased: (on) => sink.setAntialiased?.(on, allocatedRange),
        invalidate: () => {
          lastFrame.invalidate();
        },
        // (a binding put on at the build, or on a character already on screen: in slices, the page given back)
        ...(options.pause ? { pause: options.pause } : {}),
      }),
      setFaceDecoderFrame(frame) {
        if (disposed || !tsl?.setFaceDecoderFrame) return;
        tsl.setFaceDecoderFrame(frame);
        lastFrame.invalidate();
      },
      setFaceCage(moves) {
        if (disposed || !tsl?.setFaceCage) return;
        tsl.setFaceCage(moves);
        lastFrame.invalidate();
      },
      faceDecoder() {
        return tsl?.faceDecoder?.() ?? null;
      },
      setEyeShear(frame) {
        if (disposed) return;
        surface.setEyeShear(frame);
        lastFrame.invalidate();
      },
      setJointAffines(names, affines) {
        if (disposed) return;
        surface.setJointAffines(names, affines);
        lastFrame.invalidate();
      },
      async compile() {
        // The WGSL path built its pipelines through the device's async call already.
        await tsl?.compile();
        await mouth?.compile();
        lastFrame.invalidate();
      },
      crowdSource() {
        const deform = tsl?.crowdSource?.();
        if (!deform || disposed) return null;
        return {
          ...deform,
          points: allocatedRange.count,
          writeSkin(into: Float32Array) {
            rig.updateWorldMatrix(true, true);
            inverse.copy(rig.matrixWorld).invert();
            skinSource.write(into, inverse);
          },
        };
      },
      render(expression, gaze, camera, dt) {
        if (disposed) return;
        // A creature has no head: no expression and no gaze to set.
        if (backend) {
          controls.fill(0);
          const expressions = backend.assets.header.headExt.exprDim;
          for (let i = 0; i < Math.min(controls.length, expression.length); i++)
            controls[i] = expression[i];
          if (!surface.eyeShearSet) {
            controls[expressions] += -gaze[0];
            controls[expressions + 1] += gaze[1];
            controls[expressions + 2] += -gaze[2];
            controls[expressions + 3] += gaze[3];
          }
          backend.setControls(controls);
        }
        rig.updateWorldMatrix(true, true);
        inverse.copy(rig.matrixWorld).invert();
        skinSource.write(matrices, inverse);
        skinBounds?.update(matrices);
        // The pose corrections' weights: each arm's elevation, read in its frame joint's rest
        // orientation (the joint's turn since rest is its skin matrix), through the drive's curve.
        if (corrective) {
          weights.fill(0);
          for (const { slot, upper, lower, frame, drive } of drives) {
            upperAt.setFromMatrixPosition(upper.matrixWorld).applyMatrix4(inverse);
            lowerAt.setFromMatrixPosition(lower.matrixWorld).applyMatrix4(inverse);
            const theta = armAngleDeg(
              lowerAt.x - upperAt.x,
              lowerAt.y - upperAt.y,
              lowerAt.z - upperAt.z,
              matrices.subarray(frame * 16, frame * 16 + 16),
            );
            angles[slot] = theta;
            if (corrective.enabled) weights[slot] = blendWeight(theta, drive);
          }
        }
        // A shared sink: the skin from the rig's frame into the sink's (after the corrections, which
        // read the arms in the rig's frame), so this character's points land where its rig stands
        if (rigMatrices) rigMatrices.set(matrices);
        if (frame) {
          frame.updateWorldMatrix(true, false);
          place.copy(frame.matrixWorld).invert().multiply(rig.matrixWorld);
          carrySkin(matrices, skinSource.bones.length, place);
        }
        // The strand hair: its sim against this frame's skin matrices, its slots written after the joints. The
        // step is the host's, or the clock's own frame (the sim's run calm reads real time); the cloth takes the same.
        const now = performance.now();
        const step = dt ?? (hairLast < 0 ? 1 / 60 : (now - hairLast) / 1000);
        hairLast = now;
        if (hairRuntime) hairRuntime.update(step, matrices);
        camera.getWorldPosition(cameraPosition);
        sink.object3D.worldToLocal(cameraPosition);
        const hiddenOn = hiddenPoints?.enabled === true;
        const bandCap = hiddenPoints?.bandCap !== false;
        // the mouth's opening per half for the lip shade, from the lips' inner edges at this frame's expression
        if (opening) opening.update(controls, lipOpen);
        frameInputs.camera[0] = cameraPosition.x;
        frameInputs.camera[1] = cameraPosition.y;
        frameInputs.camera[2] = cameraPosition.z;
        frameInputs.hidden = hiddenOn;
        frameInputs.bandCap = bandCap;
        frameInputs.corrective = corrective?.enabled === true;
        if (mouth) {
          // The cached offscreen mouth also depends on view, viewport and its mutable options.
          renderer.getDrawingBufferSize(mouthSize);
          const m = frameInputs.mouth;
          m.set(camera.matrixWorld.elements, 0);
          m.set(camera.projectionMatrix.elements, 16);
          m.set(sink.object3D.matrixWorld.elements, 32);
          m[48] = mouthSize.x;
          m[49] = mouthSize.y;
          m[50] = Number(mouth.enabled);
          m[51] = Number(mouth.layers.mesh);
          m[52] = Number(mouth.layers.teeth);
          m[53] =
            mouth.mode === 'off'
              ? 0
              : mouth.mode === 'plain'
                ? 1
                : mouth.mode === 'textured'
                  ? 2
                  : 3;
          m[54] = Number(mouth.lit);
          m[55] = mouth.thresholds.start;
          m[56] = mouth.thresholds.full;
          m[57] = mouth.window === 'drawn' ? 0 : mouth.window === 'edges' ? 1 : 2;
          m[58] = mouth.setBack;
          m[59] = camera.type === 'PerspectiveCamera' ? 1 : 0;
        }
        // frameValues() depends only on controls and the backend's fixed pack/rest joints here:
        // this private backend never receives joint overrides. No extra head state can advance.
        // Hair and cloth are time-stepped simulations and need frames even at equal inputs.
        if (!hairRuntime && !clothRuntime && !lastFrame.changed(frameInputs)) {
          // WebGPU: a pose that moved under the gate's thresholds and then stood still is still sorted at its max age
          if (
            !webgl &&
            sortGate.pending &&
            sortGate.due(matrices, controls, lipOpen, performance.now())
          )
            sink.markGaussiansChanged();
          return;
        }
        if (pairExpression && hiddenOn) {
          pairExpression.evaluate(controls, pairPositions);
          for (const frame of sheetFrames) {
            const { sheet: current, at, upperDelta, lowerDelta } = frame;
            const pairs = current.upper.length;
            for (let i = 0; i < pairs; i++)
              for (let c = 0; c < 3; c++) {
                upperDelta[i * 3 + c] =
                  pairPositions[(at + i) * 3 + c] - restHead[current.upper[i] * 3 + c];
                lowerDelta[i * 3 + c] =
                  pairPositions[(at + pairs + i) * 3 + c] - restHead[current.lower[i] * 3 + c];
              }
            updateMouthOpening(current, upperDelta, lowerDelta);
          }
        }
        const mouthOpen = mouth !== null && mouth.update(controls, headSkin, camera);
        // Header z: use the plugs as a dark sheet whenever no interior layer is drawn.
        mouthData[2] =
          hiddenOn &&
          !(
            mouthOpen &&
            mouth &&
            (mouth.layers.mesh || (mouth.layers.teeth && mouth.teeth !== null))
          )
            ? 1
            : 0;
        if (fillSheet) {
          mouthData[3] = fillAt / 4;
          mouthData[fillAt + 2] = mouthData[2];
        }
        if (tsl) {
          const node = tsl.node;
          node.camera.set(cameraPosition.x, cameraPosition.y, cameraPosition.z, 0);
          node.weights.fromArray(weights);
          node.up.set(axes[0], axes[1], axes[2], hiddenOn ? 1 : 0);
          node.forward.set(axes[4], axes[5], axes[6], bandCap ? 1 : 0);
          node.open.set(lipOpen[0], lipOpen[1], mouthMotionAt, 0);
          for (let i = 0; i < node.mouthData.length; i++)
            node.mouthData[i].fromArray(mouthData, i * 4);
          node.setBones(matrices);
          node.setSurface(surface.data);
          if (backend) tsl.head.update(backend.frameValues());
          // The mouth's passes read the head pass: they ride the same call.
          tsl.dispatch(mouthOpen && mouth ? mouth.passes() : undefined);
        } else if (wgsl) {
          wgsl.setFrame({
            camera: cameraPosition,
            weights,
            axes,
            hidden: hiddenOn,
            bandCap,
            bones: matrices,
            surface: surface.data,
            open: lipOpen,
            mouthData,
            mouthMotionAt,
          });
          // The mouth's WGSL passes ride the same compute pass, after the chunks.
          const open = mouthOpen ? mouth : null;
          wgsl.dispatch(
            open
              ? (pass) => {
                  open.encode(pass);
                }
              : undefined,
          );
        }
        // The cloth after the deformation's pass (its rows' colour and harmonics come from there): its solver in
        // the rig's frame, then the pass placing the points in the sink's.
        if (clothRuntime)
          clothRuntime.update(
            step,
            rigMatrices && frame ? rigMatrices : matrices,
            frame ? place : null,
          );
        // WebGPU: a re-sort when the pose or the face moved enough for the order to change (`sortGate`), not every frame
        // the lift runs: the sort of every gaussian was 4 ms a frame at 1.57 M on an Intel Arc iGPU while an
        // idle sway moved them by millimetres. The shared cloud re-sorts by itself whenever the camera moves or turns.
        if (clothRuntime || webgl || sortGate.due(matrices, controls, lipOpen, performance.now()))
          sink.markGaussiansChanged();
        if (mouthOpen) {
          // (the mouth's TSL passes ran in the deformation's call, after the head pass)
          mouth?.teeth?.markGaussiansChanged();
          mouth?.drawOffscreen();
        }
      },
      dispose() {
        if (disposed) return;
        disposed = true;
        hairRuntime?.dispose();
        clothRuntime?.dispose();
        mouth?.dispose();
        tsl?.dispose();
        wgsl?.dispose();
        backend?.dispose();
        sink.free(allocatedRange);
      },
    };
  } catch (error) {
    clothRuntime?.dispose();
    head?.release?.();
    for (const attribute of [
      ...(head?.attributes ?? []),
      ...madeChunks.flatMap((c) => c.attributes),
    ]) {
      releaseBuffer?.(attribute);
      attribute.dispose();
    }
    wgsl?.dispose();
    backend?.dispose();
    if (range) sink.free(range);
    throw error;
  }
}
