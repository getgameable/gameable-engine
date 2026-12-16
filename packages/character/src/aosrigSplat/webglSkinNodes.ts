/**
 * The skin in the vertex stage: the rules of `skinRules.ts` as a gaussian source for the fork's
 * edit 28, for the WebGL fallback, where no compute pass can write the sink's buffers.
 *
 * The same records the compute pass reads sit in one float texture (eleven texels a point, the
 * whole-number lanes as float values), the harmonics in a half-float texture, the head's
 * vertices in two more (now, and at rest with the lips' band shapes after them), the bones in a
 * uniform array; the source reads them for the point at hand and hands the fork its posed
 * centre, covariance and colour in the buffers' own convention (the colour and opacity rounded
 * to 8 bits, as the compute pass packs them). Everything after that is the fork's.
 */
import {
  If,
  Loop,
  abs,
  cross,
  dot,
  exp,
  float,
  floor,
  int,
  ivec2,
  length,
  mat3,
  max,
  min,
  mix,
  normalize,
  select,
  smoothstep,
  sqrt,
  textureLoad,
  transpose,
  uint,
  uniform,
  uniformArray,
  vec3,
  vec4,
} from 'three/tsl';
import {
  CAGE_WORDS,
  CONTACT_WORDS,
  LIP_DISK_R_MM,
  LIP_DISK_SLACK_MM,
  NO_LIP_SHADE,
  SEAM_WORDS,
  type LipShadeLayout,
} from './lipShade.js';
import type { Node } from 'three/webgpu';
import {
  DataTexture,
  DataUtils,
  FloatType,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  RGBAFormat,
  RedFormat,
  Vector4,
} from 'three/webgpu';
import { RECORD_FLOATS, RECORD_U32_LANES, SH_TERMS, type SkinRules } from './skinRules.js';

/** Texels a record takes: the 44 floats as eleven vec4. */
export const RECORD_TEXELS = RECORD_FLOATS / 4;

/** The textures' width in texels (a phone's smallest texture side is 4096; half of it for room). */
export const TEXTURE_WIDTH = 2048;

/**
 * A float texture of `texels` texels, `width` wide, with the rows it needs.
 *
 * @param data Four floats a texel; padded to the rows.
 * @param texels How many texels carry data.
 * @param half Whether the texture is half float (the data is then `Uint16Array` halves).
 * @returns The texture, nearest filtered, no mipmaps.
 */
export function floatTexture(
  data: Float32Array | Uint16Array,
  texels: number,
  half = false,
): DataTexture {
  const width = TEXTURE_WIDTH;
  const height = Math.max(1, Math.ceil(texels / width));
  const need = width * height * 4;
  let padded = data;
  if (data.length < need) {
    padded = half ? new Uint16Array(need) : new Float32Array(need);
    padded.set(data);
  }
  const texture = new DataTexture(
    padded,
    width,
    height,
    RGBAFormat,
    half ? HalfFloatType : FloatType,
  );
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The records as the record texture holds them: the same 44 floats a point, the whole-number
 * lanes (joints, face vertices, the hidden kinds and indices) as float values instead of bits.
 *
 * @param records Packed records, 44 floats a point.
 * @param count Points.
 * @returns A copy for the texture.
 */
export function recordsForTexture(records: Float32Array, count: number): Float32Array {
  const out = new Float32Array(records.subarray(0, count * RECORD_FLOATS));
  const u = new Uint32Array(records.buffer, records.byteOffset, count * RECORD_FLOATS);
  for (let i = 0; i < count; i++) {
    const o = i * RECORD_FLOATS;
    for (const lane of RECORD_U32_LANES) out[o + lane] = u[o + lane];
  }
  return out;
}

/**
 * The harmonics as the half-float texture holds them: `ceil(shCount / 4)` texels a point, the
 * point's `shCount` values in their stored order (channel-planar), zero-padded.
 *
 * @param harmonics `shCount` floats a point.
 * @param count Points.
 * @param shCount Harmonics a point.
 * @returns Halves, four a texel.
 */
export function harmonicsForTexture(
  harmonics: Float32Array,
  count: number,
  shCount: number,
): Uint16Array {
  const texels = Math.ceil(shCount / 4);
  const out = new Uint16Array(count * texels * 4);
  for (let i = 0; i < count; i++) {
    for (let k = 0; k < shCount; k++) {
      out[i * texels * 4 + k] = DataUtils.toHalfFloat(harmonics[i * shCount + k]);
    }
  }
  return out;
}

/**
 * The head's vertices as a texture: one texel a vertex (xyz, 0), then the band shapes.
 *
 * @param vertices
 * @param vertexCount
 * @param bandShapes
 */
export function headForTexture(
  vertices: ArrayLike<number>,
  vertexCount: number,
  bandShapes: ArrayLike<number> = [],
): Float32Array {
  const out = new Float32Array((vertexCount + bandShapes.length / 4) * 4);
  for (let v = 0; v < vertexCount; v++) {
    out[v * 4] = vertices[v * 3];
    out[v * 4 + 1] = vertices[v * 3 + 1];
    out[v * 4 + 2] = vertices[v * 3 + 2];
  }
  out.set(bandShapes, vertexCount * 4);
  return out;
}

/** What the vertex-stage skin reads, and what the owner writes each frame. */
export interface WebglSkinInputs {
  /** The records, `recordsForTexture`. */
  readonly records: DataTexture;
  /** The harmonics, `harmonicsForTexture`, or null for none. */
  readonly harmonics: DataTexture | null;
  /** Harmonics a point (0, 9, 24 or 45). */
  readonly shCount: number;
  /** The head's vertices now, one texel each. The owner rewrites its data and sets `needsUpdate`. */
  readonly headNow: DataTexture;
  /** The head's vertices at rest, then the band shapes (two texels a band point). */
  readonly headRest: DataTexture;
  /** Head vertices. */
  readonly vertexCount: number;
  /** The bones' skin matrices, `maxBones` of them; the owner writes them each frame. */
  readonly bones: Matrix4[];
  /** The head's up (xyz) and whether the hidden points play (w). */
  readonly up: Vector4;
  /** The head's forward (xyz) and whether the band's size cap is on (w). */
  readonly forward: Vector4;
  /** The four correction weights. */
  readonly weights: Vector4;
  /** A point nearer the camera than this (metres, the character's space) draws nothing; 0 draws every point. */
  readonly nearCut: { value: number };
  /**
   * A live bone mask's opacity weight a point (one float a texel, `TEXTURE_WIDTH` wide), null when the mask is
   * compacted at load instead; updated in place (`needsUpdate`) when the mask changes.
   */
  readonly maskWeight: DataTexture | null;
  /**
   * Where the current level's records start in the records texture, texels (0, or a region's start when the texture
   * holds two levels for a banded swap); the harmonics' likewise. Flipped in a swap's apply frame.
   */
  readonly recordBase: { value: number };
  readonly harmonicBase: { value: number };
  /**
   * The camera in the character's space (xyz), for the view-dependent colour; the owner writes it each frame (the
   * fork's own local camera uniform is only kept current for a splat with harmonics of its own).
   */
  readonly camera: Vector4;
  /**
   * The lip shade's tables (`lipShadeTables`, as floats: whole numbers as values, none as -1), one float texture,
   * `TEXTURE_WIDTH` wide; one texel of zeros for a character without them. Refilled on a level swap.
   */
  readonly shade: DataTexture;
  /** Its layout (the counts, where each table starts in words); every count 0 without the tables. */
  readonly shadeLayout: { value: LipShadeLayout };
  /** The mouth's opening on the two halves of the face (x, y); the owner writes it when the head arrives. */
  readonly open: Vector4;
}

/**
 * The owner's side of the inputs: textures and uniforms made once for a character.
 *
 * @param o What to make them from.
 * @param o.records Packed records (44 floats a point, the compute pass's).
 * @param o.count Points.
 * @param o.harmonics `shCount` floats a point.
 * @param o.shCount Harmonics a point.
 * @param o.restHead The head at rest, xyz a vertex.
 * @param o.vertexCount Head vertices.
 * @param o.bandShapes Eight floats a band point.
 * @param o.rules The rules (for `maxBones`).
 * @returns The inputs.
 * @param o.maskWeights The live mask's weights a point (every point's opacity factor), or none.
 * @param o.recordTexels Room in the records texture, texels (a banded swap's two regions).
 * @param o.harmonicTexels Room in the harmonics texture, texels.
 * @param o.shade The lip shade's tables as floats and their layout (`lipShade.ts`), or none.
 * @param o.shade.floats The tables.
 * @param o.shade.words How many words they hold.
 * @param o.shade.layout Where each table starts and the counts.
 */
export function createWebglSkinInputs(o: {
  records: Float32Array;
  count: number;
  harmonics: Float32Array;
  shCount: number;
  restHead: ArrayLike<number>;
  vertexCount: number;
  bandShapes: Float32Array;
  rules: SkinRules;
  maskWeights?: Float32Array | null;
  /**
   * Room in the records and harmonics textures, texels (at least the records' own): a banded level swap gives two
   * row-aligned regions. Default the records' own size.
   */
  recordTexels?: number;
  harmonicTexels?: number;
  /** The lip shade's tables as floats (`lipShadeTables(shade, 'floats')`) and their layout, or none. */
  shade?: { floats: Float32Array; words: number; layout: LipShadeLayout };
}): WebglSkinInputs {
  const rest = headForTexture(o.restHead, o.vertexCount, o.bandShapes);
  const now = headForTexture(o.restHead, o.vertexCount);
  return {
    shade: floatTexture(
      o.shade ? o.shade.floats : new Float32Array(4),
      Math.max(1, Math.ceil((o.shade?.words ?? 0) / 4)),
    ),
    shadeLayout: { value: o.shade?.layout ?? NO_LIP_SHADE },
    open: new Vector4(),
    records: floatTexture(
      recordsForTexture(o.records, o.count),
      Math.max(o.count * RECORD_TEXELS, o.recordTexels ?? 0),
    ),
    harmonics:
      o.shCount > 0
        ? floatTexture(
            harmonicsForTexture(o.harmonics, o.count, o.shCount),
            Math.max(o.count * Math.ceil(o.shCount / 4), o.harmonicTexels ?? 0),
            true,
          )
        : null,
    recordBase: { value: 0 },
    harmonicBase: { value: 0 },
    shCount: o.shCount,
    headNow: floatTexture(now, o.vertexCount),
    headRest: floatTexture(rest, rest.length / 4),
    vertexCount: o.vertexCount,
    bones: Array.from({ length: o.rules.maxBones }, () => new Matrix4()),
    up: new Vector4(0, 1, 0, 0),
    forward: new Vector4(0, 0, 1, 0),
    weights: new Vector4(),
    camera: new Vector4(),
    nearCut: { value: 0 },
    maskWeight: o.maskWeights ? maskTexture(o.maskWeights, o.count) : null,
  };
}

/**
 * Refill a data texture with a new image of possibly another height: the old storage is released (the backend's
 * storage is immutable in size) and the next use allocates and uploads the new one; the texture OBJECT stays, so
 * every node that reads it, and the material built from them, stays too (no shader build, no compile).
 *
 * @param texture The texture to refill.
 * @param data The new data, padded here to whole rows.
 * @param texels How many texels the data holds (RGBA) or floats (a one-channel texture).
 * @param channels 4 for an RGBA texture, 1 for a one-channel one.
 */
export function refillTexture(
  texture: DataTexture,
  data: Float32Array | Uint16Array,
  texels: number,
  channels: 4 | 1 = 4,
): void {
  const width = TEXTURE_WIDTH;
  const height = Math.max(1, Math.ceil(texels / width));
  const need = width * height * channels;
  let padded = data;
  if (data.length < need) {
    padded = data instanceof Uint16Array ? new Uint16Array(need) : new Float32Array(need);
    padded.set(data);
  }
  const image = texture.image as { data: ArrayBufferView | null; width: number; height: number };
  if (image.width !== width || image.height !== height) texture.dispose();
  texture.image = { data: padded, width, height };
  texture.needsUpdate = true;
}

/**
 * The live mask's texture: one float a point, the records' width, nearest filtering; its data array is the mask's
 * own, padded to the rows, so a mask change writes into it and raises `needsUpdate`.
 *
 * @param weights One weight a point.
 * @param count Points.
 * @returns The texture.
 */
export function maskTexture(weights: Float32Array, count: number): DataTexture {
  const width = TEXTURE_WIDTH;
  const height = Math.max(1, Math.ceil(count / width));
  const data = new Float32Array(width * height);
  data.set(weights.subarray(0, count));
  const texture = new DataTexture(data, width, height, RedFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/** Typed views of TSL nodes, at the seams the library's types leave open (texel reads, matrix columns, array elements). */
type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type M3 = Node<'mat3'>;
type M4 = Node<'mat4'>;
const asV4 = (n: unknown): V4 => n as V4;
const asU = (n: unknown): U => n as U;
const column3 = (m: M3, k: number): V3 => (m as unknown as { element(i: number): V3 }).element(k);
const column4 = (m: M4, k: number): V4 => (m as unknown as { element(i: number): V4 }).element(k);

/** How the source spends the chip's time; the picture is the same unless `shBands` drops a band. */
export interface WebglSkinTuning {
  /**
   * Fetch the record's binding texels (the rest frame's inverse, the origin, the hidden lanes: texels 7 to 10)
   * only in the branches that read them, so a body point (no face triangle, not hidden) fetches 7 record texels
   * instead of 11. Default true; the same values either way.
   */
  readonly lazyFetch?: boolean;
  /**
   * How many bands of the view-dependent colour to evaluate: 3 (all 45 harmonics, 12 texels a point), 2 (24, 8
   * texels), 1 (9, 5 texels) or 0 (the stored colour alone, no harmonics texel). Default 3, the package's own look.
   */
  readonly shBands?: 0 | 1 | 2 | 3;
}

/**
 * Harmonics per channel a band count evaluates: band 1 is 3 terms, band 2 adds 5, band 3 adds 7 (`SH_TERMS`).
 *
 * @param bands Bands, 0 to 3.
 * @returns Terms per colour channel.
 */
export function shTermsForBands(bands: number): number {
  return [0, 3, 8, 15][Math.max(0, Math.min(3, Math.floor(bands)))];
}

/**
 * How many harmonics texels a point's colour reads for a band count, given the package's own count: the three
 * channels' lanes are planar (all red, then all green, then all blue), so fewer bands skip whole texels only where
 * the lanes line up (45 harmonics: 12 texels at 3 bands, 8 at 2, 5 at 1, 0 at 0).
 *
 * @param shCount Harmonics a point in the package (0, 9, 24 or 45).
 * @param bands Bands evaluated.
 * @returns Texels fetched per point.
 */
export function shTexelsFetched(shCount: number, bands: number): number {
  const perChannel = Math.floor(shCount / 3);
  const used = Math.min(perChannel, shTermsForBands(bands));
  const texels = new Set<number>();
  for (let k = 0; k < used; k++)
    for (const lane of [k, perChannel + k, 2 * perChannel + k]) texels.add(Math.floor(lane / 4));
  return texels.size;
}

/**
 * The gaussian source: the rules as nodes, reading the inputs for the point at `index`.
 *
 * @param inputs The textures and uniforms.
 * @param rules The rules' numbers.
 * @param tuning How the source spends the chip's time (`WebglSkinTuning`); the defaults keep the picture.
 * @returns The builder for the fork's `setGaussianSource`.
 */
export function webglSkinSource(
  inputs: WebglSkinInputs,
  rules: SkinRules,
  tuning: WebglSkinTuning = {},
): (i: { index: Node; localCameraPosition: Node }) => {
  center: Node;
  covA: Node;
  covB: Node;
  color: Node;
} {
  const lazy = tuning.lazyFetch !== false;
  const termsUsed = shTermsForBands(tuning.shBands ?? 3);
  const bones = uniformArray(inputs.bones, 'mat4');
  const bone = (index: U): M4 => (bones as unknown as { element(i: U): M4 }).element(index);
  const up = uniform(inputs.up);
  const forward = uniform(inputs.forward);
  const weights = uniform(inputs.weights);
  const cameraAt = uniform(inputs.camera);
  const nearCut = uniform(inputs.nearCut.value).onFrameUpdate(() => inputs.nearCut.value);
  // where the level's records and harmonics start in their textures (a banded swap flips these)
  const recordBase = uniform(uint(inputs.recordBase.value)).onFrameUpdate(
    () => inputs.recordBase.value,
  );
  const harmonicBase = uniform(uint(inputs.harmonicBase.value)).onFrameUpdate(
    () => inputs.harmonicBase.value,
  );
  const width = uint(TEXTURE_WIDTH);
  // a texel by its index: `%` and `/` on uints (TSL's `mod` emits `%` for integer types)
  const texelAt = (texture: DataTexture, t: U): V4 =>
    asV4(textureLoad(texture, ivec2(int(t.mod(width)), int(t.div(width))), int(0)));
  const headNow = (id: F): V3 => texelAt(inputs.headNow, uint(id)).xyz;
  const headRest = (id: F): V3 => texelAt(inputs.headRest, uint(id)).xyz;
  const identity = (): M3 => mat3(vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1));
  const shTexels = Math.ceil(inputs.shCount / 4);
  const perChannel = Math.floor(inputs.shCount / 3);
  // The lip shade (lipShade.ts): its layout as uniforms (a level swap may change them), its tables in one float
  // texture, a word by its index (four a texel), an aligned row by its texels.
  const shadeLayout = inputs.shadeLayout;
  const shadeU = (name: Exclude<keyof LipShadeLayout, 's0Min'>): U =>
    asU(uniform(uint(shadeLayout.value[name])).onFrameUpdate(() => shadeLayout.value[name]));
  const s0Min = uniform(shadeLayout.value.s0Min).onFrameUpdate(() => shadeLayout.value.s0Min);
  const nSeamU = shadeU('nSeam'),
    contactStartU = shadeU('contactStart'),
    nContactU = shadeU('nContact'),
    nLip0U = shadeU('nLip0'),
    nLip1U = shadeU('nLip1'),
    candPerRowU = shadeU('candPerRow'),
    seamAtU = shadeU('seamAt'),
    lipsAtU = shadeU('lipsAt'),
    contactAtU = shadeU('contactAt'),
    candAtU = shadeU('candAt'),
    cageAtU = shadeU('cageAt');
  const shadeTexel = (w: U): V4 => texelAt(inputs.shade, w.div(uint(4)));
  const shadeWord = (w: U): F => {
    const t = shadeTexel(w);
    const lane = w.mod(uint(4));
    return select(
      lane.equal(uint(0)),
      t.x,
      select(lane.equal(uint(1)), t.y, select(lane.equal(uint(2)), t.z, t.w)),
    );
  };
  // 1 - smoothstep((gap - rest) / fade): a gap's closure, 1 at rest, 0 once it has grown by fade (vss.lip_seam)
  const closure = (gap: F, rest: F, fade: F): F => {
    const t = gap.sub(rest).div(fade).clamp(0, 1);
    return float(1).sub(t.mul(t).mul(float(3).sub(t.mul(2))));
  };
  // lipShade.ts lipDiskClosure: the other lip as a facing disk, F(gap) / F(rest + slack), at most 1
  const lipDiskClosure = (gap: F, rest: F): F => {
    const r2 = float(LIP_DISK_R_MM * LIP_DISK_R_MM);
    const rs = rest.add(LIP_DISK_SLACK_MM);
    return min(float(1), r2.div(r2.add(gap.mul(gap))).div(r2.div(r2.add(rs.mul(rs)))));
  };

  return ({ index }) => {
    const i = asU(index);
    const base = i.mul(uint(RECORD_TEXELS)).add(recordBase).toVar('recordAt');
    const rec = (k: number): V4 => texelAt(inputs.records, base.add(uint(k)));
    const r0 = rec(0).toVar('recCenter');
    const r1 = rec(1).toVar('recCovA');
    const r2 = rec(2).toVar('recCovB');
    const r3 = rec(3).toVar('recColor');
    const r4 = rec(4).toVar('recJoints');
    const r5 = rec(5).toVar('recWeights');
    const r6 = rec(6).toVar('recFace');
    // The binding texels (7 to 10): read once here (eager), or in the branches that need them (lazy), so a body
    // point fetches none of them.
    const eager7 = lazy ? null : rec(7).toVar('recInv0');
    const eager8 = lazy ? null : rec(8).toVar('recInv1');
    const eager9 = lazy ? null : rec(9).toVar('recInv2');
    const eager10 = lazy ? null : rec(10).toVar('recOrigin');
    const r7 = (name: string): V4 => eager7 ?? rec(7).toVar(name);
    const r8 = (name: string): V4 => eager8 ?? rec(8).toVar(name);
    const r9 = (name: string): V4 => eager9 ?? rec(9).toVar(name);
    const r10 = (name: string): V4 => eager10 ?? rec(10).toVar(name);

    const p = r0.xyz.toVar('skinP');
    const j = identity().toVar('skinJ');
    const blend = r6.w.toVar('faceBlend');
    // the closed mouth's hidden points: kind 0 unless they play
    const hiddenKind = float(0).toVar('hiddenKind');
    If(up.w.greaterThan(0.5), () => {
      hiddenKind.assign(r7('recHidden').w);
    });
    const hide = float(0).toVar('hide');
    const band = float(0).toVar('band');
    If(hiddenKind.greaterThan(0.5), () => {
      const upper = r8('recUpper').w;
      const lower = r9('recLower').w;
      const du = headNow(upper).sub(headRest(upper)).toVar('du');
      const dl = headNow(lower).sub(headRest(lower)).toVar('dl');
      const gap = max(float(0), dot(du.sub(dl), up.xyz)).toVar('lipGap');
      const ramp = smoothstep(float(rules.hideGapM[0]), float(rules.hideGapM[1]), gap).toVar(
        'lipRamp',
      );
      If(hiddenKind.greaterThan(2.5), () => {
        If(forward.w.greaterThan(0.5), () => {
          band.assign(ramp);
        });
      }).Else(() => {
        hide.assign(ramp);
      });
      If(hiddenKind.lessThan(1.5), () => {
        const push = float(rules.plugPush.stepM)
          .mul(smoothstep(float(0), float(rules.plugPush.rampM), gap))
          .add(float(rules.plugPush.slope).mul(min(gap, float(rules.plugPush.capM))))
          .toVar('plugPush');
        p.assign(p.add(du.add(dl).mul(0.5)).sub(forward.xyz.mul(push)));
      });
    });
    // the face binding: the point rides its triangle's frame; its shape takes the frame's turn and a capped stretch
    If(blend.greaterThan(0).and(hiddenKind.lessThan(0.5).or(hiddenKind.greaterThan(1.5))), () => {
      const a = headNow(r6.x).toVar('triA');
      const e1 = headNow(r6.y).sub(a).toVar('triE1');
      const e2 = headNow(r6.z).sub(a).toVar('triE2');
      const n = cross(e1, e2).toVar('triN');
      const area = length(n).toVar('triArea');
      If(area.greaterThan(float(rules.minTriangleArea)), () => {
        const inv = transpose(mat3(r7('recInv0').xyz, r8('recInv1').xyz, r9('recInv2').xyz)).toVar(
          'restInv',
        );
        const f = (mat3(e1, e2, n.div(area)) as M3).mul(inv).toVar('triF');
        p.assign(mix(p, a.add((f as M3).mul(p.sub(r10('recOrigin').xyz))), blend));
        const f0 = column3(f, 0).toVar('f0');
        const f1 = column3(f, 1).toVar('f1');
        const f2 = column3(f, 2).toVar('f2');
        const s0 = length(f0).toVar('s0');
        const q0 = f0.div(max(s0, float(1e-9))).toVar('q0');
        const u1 = f1.sub(q0.mul(dot(f1, q0))).toVar('u1');
        const s1 = length(u1).toVar('s1');
        const q1 = u1.div(max(s1, float(1e-9))).toVar('q1');
        const q2 = cross(q0, q1).toVar('q2');
        const s2 = abs(dot(f2, q2)).toVar('s2');
        const lo = float(rules.stretchMin);
        const hi = float(rules.stretchMax);
        const shape = mat3(
          q0.mul(s0.clamp(lo, hi)),
          q1.mul(s1.clamp(lo, hi)),
          q2.mul(s2.clamp(lo, hi)),
        ).toVar('fShape');
        j.assign((identity().mul(float(1).sub(blend)) as M3).add(shape.mul(blend)));
      });
    });
    // The lip seam (lipShade.ts seamShade): a band row's closure w from its gap to the other lip's
    // nearest vertex (a corner's, side 2, to the farther lip), in the head's space before the bones,
    // by the lip as a facing disk (lipDiskClosure); its colour factor 1 - k w with its own trained k,
    // no donors' mix. The point's index is its row.
    const seam = float(1).toVar('seam');
    const wseam = float(-1).toVar('wseam');
    const donor = vec3(0).toVar('donor');
    If(i.lessThan(nSeamU), () => {
      const s = seamAtU.add(i.mul(uint(SEAM_WORDS))).toVar('seamAt');
      const t0 = shadeTexel(s).toVar('seam0'); // side, rest, k, fade
      const t1 = shadeTexel(s.add(uint(4))).toVar('seam1'); // half, has donors, donor r, donor g
      const t2 = shadeTexel(s.add(uint(8))).toVar('seam2'); // donor b
      const side = uint(t0.x.add(0.5)).toVar('seamSide');
      donor.assign(vec3(t1.z, t1.w, t2.x));
      const gap = float(0).toVar('seamGap');
      for (const l of [0, 1]) {
        // a lip's own rows skip their own lip
        If(side.notEqual(uint(l)), () => {
          const from = l === 0 ? uint(0) : nLip0U;
          const to = l === 0 ? nLip0U : nLip0U.add(nLip1U);
          const best = float(1e30).toVar(`seamBest${String(l)}`);
          Loop({ start: from, end: to, type: 'uint', condition: '<' }, ({ i: q }: { i: U }) => {
            // (the vertex's number as a variable first: a conversion straight off the lane select is typed as a
            // float by the GLSL builder, and a float index cannot divide the texture's width)
            const lipVertex = shadeWord(lipsAtU.add(q)).toVar('lipVertex');
            const d = headNow(lipVertex).sub(p);
            best.assign(min(best, dot(d, d)));
          });
          gap.assign(max(gap, sqrt(best).mul(1000)));
        });
      }
      const w = lipDiskClosure(gap, t0.y).toVar('seamW');
      seam.assign(float(1).sub(t0.z.mul(w)));
    });
    // the four bones
    const skin = (bone(uint(r4.x)).mul(r5.x) as M4)
      .add(bone(uint(r4.y)).mul(r5.y) as M4)
      .add(bone(uint(r4.z)).mul(r5.z) as M4)
      .add(bone(uint(r4.w)).mul(r5.w) as M4)
      .toVar('skin');
    p.assign((skin.mul(vec4(p, 1)) as V4).xyz);
    j.assign((mat3(column4(skin, 0).xyz, column4(skin, 1).xyz, column4(skin, 2).xyz) as M3).mul(j));
    // The body contact shadow (lipShade.ts, vss.contact_seam): a contact row's closure from the gap to
    // the nearest of its candidate cage vertices, posed (each its rest place, or the expressed head's
    // where it is a head vertex, skinned by its own joints); the facing ratio squared where it fades
    // more (its rest facing s0 at or over s0Min); the factor 1 - k wc on top of the seam's.
    If(i.greaterThanEqual(contactStartU).and(i.lessThan(contactStartU.add(nContactU))), () => {
      const jc = i.sub(contactStartU).toVar('contactRow');
      const c = contactAtU.add(jc.mul(uint(CONTACT_WORDS))).toVar('contactAt');
      const c0 = shadeTexel(c).toVar('contact0'); // rest, k, fade, s0
      const c1 = shadeTexel(c.add(uint(4))).toVar('contact1'); // the rest normal
      const nNow = (skin.mul(vec4(c1.xyz, 0)) as V4).xyz.toVar('contactNormal');
      const tn = nNow.div(max(length(nNow), float(1e-12))).toVar('contactUnit');
      const best = float(1e30).toVar('contactBest');
      const face = float(0).toVar('contactFace');
      const candAt = candAtU.add(jc.mul(candPerRowU)).toVar('contactCand');
      Loop(
        { start: uint(0), end: candPerRowU, type: 'uint', condition: '<' },
        ({ i: t }: { i: U }) => {
          const id = shadeWord(candAt.add(t)).toVar('candId');
          If(id.greaterThanEqual(0), () => {
            const o = cageAtU.add(uint(id).mul(uint(CAGE_WORDS))).toVar('cageAt');
            const v0 = shadeTexel(o).toVar('cage0'); // x y z, the head vertex or -1
            const v1 = shadeTexel(o.add(uint(4))).toVar('cage1'); // the four joints
            const v2 = shadeTexel(o.add(uint(8))).toVar('cage2'); // their weights
            const x = v0.xyz.toVar('cageRest');
            If(v0.w.greaterThanEqual(0), () => {
              x.assign(headNow(v0.w));
            });
            const m = (bone(uint(v1.x)).mul(v2.x) as M4)
              .add(bone(uint(v1.y)).mul(v2.y) as M4)
              .add(bone(uint(v1.z)).mul(v2.z) as M4)
              .add(bone(uint(v1.w)).mul(v2.w) as M4)
              .toVar('cageSkin');
            const d = (m.mul(vec4(x, 1)) as V4).xyz.sub(p).toVar('cageD');
            best.assign(min(best, dot(d, d)));
            const r = max(length(d), float(1e-9)).toVar('cageR');
            face.addAssign(max(dot(d.div(r), tn), float(0)).mul(exp(r.mul(-1000).div(c0.z))));
          });
        },
      );
      const wc = closure(sqrt(best).mul(1000), c0.x, c0.z).toVar('contactW');
      If(c0.w.greaterThan(0).and(c0.w.greaterThanEqual(s0Min)), () => {
        const fr = face.div(c0.w).clamp(0, 1);
        wc.assign(min(wc, fr.mul(fr)));
      });
      seam.mulAssign(float(1).sub(c0.y.mul(wc)));
    });
    // the rest covariance, or a band point's own capped shape
    const cov = mat3(vec3(r1.x, r1.y, r1.z), vec3(r1.y, r1.w, r2.x), vec3(r1.z, r2.x, r2.y)).toVar(
      'restCov',
    );
    const bandAt = float(0).toVar('bandAt');
    If(band.greaterThan(0), () => {
      bandAt.assign(r10('recBand').w);
    });
    If(bandAt.greaterThan(0.5), () => {
      const at = uint(inputs.vertexCount).add(uint(bandAt.sub(1)).mul(uint(2)));
      const q = texelAt(inputs.headRest, at).toVar('bandTurn');
      const size0 = texelAt(inputs.headRest, at.add(uint(1))).xyz.toVar('bandSize0');
      const s = mix(size0, min(size0, vec3(rules.bandCapM)), band).toVar('bandSize');
      const w = q.x;
      const x = q.y;
      const y = q.z;
      const z = q.w;
      const r = mat3(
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
      ).toVar('bandR');
      const d = mat3(vec3(s.x.mul(s.x), 0, 0), vec3(0, s.y.mul(s.y), 0), vec3(0, 0, s.z.mul(s.z)));
      cov.assign(((r as M3).mul(d) as M3).mul(transpose(r)));
    });
    const c = ((j as M3).mul(cov) as M3).mul(transpose(j)).toVar('posedCov') as M3;
    const c0 = column3(c, 0);
    const c1 = column3(c, 1);
    const c2 = column3(c, 2);
    const covA = vec4(c0.x, c1.x, c2.x, c1.y);
    const covB = vec4(c2.y, c2.z, 0, 0);
    // the colour with its view-dependent part, read in the point's own rest frame
    const rgb = r3.xyz.toVar('skinRgb');
    if (perChannel > 0 && termsUsed > 0 && inputs.harmonics !== null) {
      const harmonics = inputs.harmonics;
      const rx = normalize(column3(j, 0)).toVar('shRx');
      const rz = normalize(cross(rx, column3(j, 1))).toVar('shRz');
      const ry = cross(rz, rx).toVar('shRy');
      const camera = cameraAt.xyz;
      const direction = normalize(
        (transpose(mat3(rx, ry, rz)) as M3).mul(p.sub(camera)) as V3,
      ).toVar('shDirection');
      const dx = direction.x;
      const dy = direction.y;
      const dz = direction.z;
      const shBase = i.mul(uint(shTexels)).add(harmonicBase).toVar('shAt');
      const fetched = new Map<number, V4>();
      const lane = (q: number): F => {
        const texel = Math.floor(q / 4);
        let node = fetched.get(texel);
        if (node === undefined) {
          node = texelAt(harmonics, shBase.add(uint(texel))).toVar(`sh${String(texel)}`);
          fetched.set(texel, node);
        }
        return [node.x, node.y, node.z, node.w][q % 4];
      };
      const power = (v: F, e: number): F | null => {
        if (e === 0) return null;
        let out = v;
        for (let k = 1; k < e; k++) out = out.mul(v);
        return out;
      };
      for (let k = 0; k < Math.min(15, perChannel, termsUsed); k++) {
        const term = SH_TERMS[k];
        let sum: F | null = null;
        for (const [weight, a, b, cc] of term.monomials) {
          let m: F = float(weight);
          for (const part of [power(dx, a), power(dy, b), power(dz, cc)])
            if (part !== null) m = m.mul(part);
          sum = sum === null ? m : sum.add(m);
        }
        const basis = (sum as F).mul(term.factor).toVar(`shBasis${String(k)}`);
        rgb.addAssign(basis.mul(vec3(lane(k), lane(perChannel + k), lane(2 * perChannel + k))));
      }
    }
    // The lip shade's colour (vss.lip_seam.shade, the viewer's projection): the colour clamped, the
    // donors mixed in by the seam's closure, then the factors.
    rgb.assign(rgb.clamp(0, 1));
    If(wseam.greaterThanEqual(0).and(wseam.lessThan(1)), () => {
      rgb.assign(rgb.mul(wseam).add(donor.mul(float(1).sub(wseam))));
    });
    rgb.mulAssign(seam);
    // the opacity: a correction's fade by its slot's weight, a new point shown by it, the hidden fade
    const slot = r2.z.clamp(0, 3).toVar('slot');
    const w = float(weights.x).toVar('slotWeight');
    If(slot.greaterThanEqual(2.5), () => {
      w.assign(weights.w);
    })
      .ElseIf(slot.greaterThanEqual(1.5), () => {
        w.assign(weights.z);
      })
      .ElseIf(slot.greaterThanEqual(0.5), () => {
        w.assign(weights.y);
      });
    const alpha = float(0).toVar('skinAlpha');
    If(r2.w.greaterThan(0.5), () => {
      alpha.assign(r3.w.mul(w));
    }).Else(() => {
      alpha.assign(r3.w.mul(mix(float(1), r0.w, w)));
    });
    alpha.mulAssign(float(1).sub(hide));
    // the live bone mask: the point's weight (0 for one left out; the order puts those after the drawn ones)
    if (inputs.maskWeight !== null) alpha.mulAssign(texelAt(inputs.maskWeight, i).x);
    // The near cut: a point within `nearCut` metres of the camera draws nothing (the fork pushes an alpha-0 point
    // off screen, so it costs no fill): a first-person hero's shoulder never balloons in the face.
    If(nearCut.greaterThan(0).and(length(p.sub(cameraAt.xyz)).lessThan(nearCut)), () => {
      alpha.assign(0);
    });
    // rounded to 8 bits, as the compute pass packs the colour word
    const packed = floor(vec4(rgb.clamp(0, 1), alpha.clamp(0, 1)).mul(255).add(0.5)).div(255);
    return {
      center: p,
      covA,
      covB,
      color: packed,
    };
  };
}
