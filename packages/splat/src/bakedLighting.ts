/**
 * Baked lighting: a fixed re- or de-lighting worked out once, kept beside the splat, and drawn
 * with one multiply a gaussian (fork edit 42).
 *
 * Live lighting (fork edits 13 and 37) colours each gaussian `albedo * (E * diffuse / π +
 * emission)`, where `E` is the light reaching it along its own surface direction. For a splat
 * that does not move under lights that do not move, the bracket is one RGB number a gaussian.
 * {@link bakeSplatLighting} works it out on the CPU, the way the vertex stage does;
 * {@link encodeBakedLighting} and {@link writeBakedLighting} make the `.light.bin` file;
 * {@link readBakedLighting} reads it back, and `createSplatObject` (or the splat module, from
 * an `assets.json` entry's `bakedLighting`) draws it.
 */
import {
  AmbientLight,
  DirectionalLight,
  HemisphereLight,
  Matrix3,
  Matrix4,
  PointLight,
  SpotLight,
  Vector3,
  type Object3D,
} from 'three/webgpu';
import { gunzipSync, gzipSync } from 'three/addons/libs/fflate.module.js';

import type {
  SplatBakedLightingCodes,
  SplatEnvironmentLighting,
} from './three-fork/AnimatedGaussianSplat.js';
import type { SplatAsset } from './static.js';

/** An RGB triple, linear. */
export type Rgb = readonly [number, number, number];

/** A point or a direction, `[x, y, z]`. */
export type Vec3 = readonly [number, number, number];

/** One light of a {@link SplatLightingRecipe}. Places are world space; colours linear. */
export type SplatRecipeLight =
  | {
      readonly type: 'directional';
      readonly color: Rgb;
      readonly intensity: number;
      /** Where it shines from: with `target`, the direction only. */
      readonly position: Vec3;
      readonly target: Vec3;
    }
  | {
      readonly type: 'spot';
      readonly color: Rgb;
      readonly intensity: number;
      readonly position: Vec3;
      readonly target: Vec3;
      /** 0: no cutoff. */
      readonly distance: number;
      readonly decay: number;
      /** Radians. */
      readonly angle: number;
      /** 0 to 1. */
      readonly penumbra: number;
    }
  | {
      readonly type: 'point';
      readonly color: Rgb;
      readonly intensity: number;
      readonly position: Vec3;
      readonly distance: number;
      readonly decay: number;
    }
  | {
      readonly type: 'hemisphere';
      /** The sky's colour. */
      readonly color: Rgb;
      readonly groundColor: Rgb;
      readonly intensity: number;
      /** The sky lies toward this point from the origin. */
      readonly position: Vec3;
    }
  | {
      readonly type: 'ambient';
      readonly color: Rgb;
      readonly intensity: number;
    };

/**
 * Everything a bake depends on, as plain data: the splat's place while it was lit, the mix,
 * the probe and the lights. It is the bake's source, kept inside the `.light.bin` file so an
 * editor can open it again, and it drives live lighting just as well
 * ({@link recipeToEnvironmentLighting}).
 */
export interface SplatLightingRecipe {
  readonly version: 1;
  /** The splat's `matrixWorld` while lit, column-major (three's `elements`). */
  readonly matrixWorld: readonly number[];
  /** Weight of the captured colour, as live lighting's. */
  readonly emissionWeight: number;
  /** Weight of the lights. */
  readonly diffuseWeight: number;
  /** 0 to 1: how far the far lights, lamps and spots reach past a surface's edge. */
  readonly wrap: number;
  /** Light both faces of a gaussian. */
  readonly twoSided: boolean;
  /** Near-source softening of lamps and spots, world units. */
  readonly pointLightSoftness: number;
  /** Object-space point the surface directions face away from. */
  readonly normalOrigin: Vec3;
  /** Nine RGB radiance SH coefficients (three's `SphericalHarmonics3` order), world space. */
  readonly radianceSH: readonly Rgb[];
  /** Up to four each of directional, spot, hemisphere and ambient, and sixteen points. */
  readonly lights: readonly SplatRecipeLight[];
}

/** A decoded `.light.bin`: what `createSplatObject` draws. */
export interface SplatBakedLighting extends SplatBakedLightingCodes {
  /** Gaussians it was baked for. */
  readonly count: number;
  /** {@link splatFingerprint} of the splat it was baked for. */
  readonly fingerprint: number;
  /** What it was baked from, when the file kept it. */
  readonly recipe?: SplatLightingRecipe;
}

/** A `.light.bin` that could not be read, or does not belong to the splat it was given to. */
export class BakedLightingError extends Error {
  /**
   * Build a baked-lighting error.
   *
   * @param message What went wrong.
   */
  constructor(message: string) {
    super(`@gameable/splat: ${message}`);
    this.name = 'BakedLightingError';
  }
}

/** `"GBLT"`, little-endian. */
const MAGIC = 0x544c4247;
const VERSION = 1;
/** Three bytes a gaussian, log2. */
const ENCODING_RGB8_LOG = 1;
const HEADER_BYTES = 28;
/** Limits, as live lighting's (fork edit 37). */
const LIMITS = { directional: 4, spot: 4, hemisphere: 4, ambient: 4, point: 16 } as const;

/** No probe light at all. */
export const DARK_RADIANCE_SH: readonly Rgb[] = Array.from({ length: 9 }, () => [0, 0, 0] as const);

/**
 * A 32-bit fingerprint of a splat: its gaussian count and every centre's bits. A bake carries
 * its splat's, and a splat that was re-exported, retrained or reordered since has another, so a
 * bake is never drawn on gaussians it was not made for.
 *
 * @param asset The decoded splat.
 * @returns The fingerprint.
 *
 * @example
 * ```ts
 * import { loadSplat, splatFingerprint } from 'gameable/splat';
 *
 * const asset = await loadSplat('assets/arena.spz');
 * console.log(splatFingerprint(asset).toString(16));
 * ```
 */
export function splatFingerprint(asset: Pick<SplatAsset, 'geometry' | 'count'>): number {
  return fingerprintPositions(positionsOf(asset), asset.count);
}

/**
 * {@link splatFingerprint} over the centres themselves. Self-contained (no imports, no helpers
 * outside it): the bake worker runs this same text.
 *
 * @param positions The centres, `count * 3` floats (or more).
 * @param count Gaussians.
 * @returns The fingerprint.
 */
export function fingerprintPositions(positions: Float32Array, count: number): number {
  const words = new Uint32Array(
    positions.buffer,
    positions.byteOffset,
    Math.min(positions.length, count * 3),
  );
  let hash = Math.imul(count ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  for (let i = 0; i < words.length; i += 1) {
    hash = Math.imul(hash ^ words[i], 0x01000193);
    hash ^= hash >>> 15;
  }
  return hash >>> 0;
}

/**
 * Work out each gaussian's light, exactly as live lighting would give it under the recipe's
 * lights: `E * diffuseWeight / π + emissionWeight`, linear RGB, three numbers a gaussian. The
 * colour drawn is the splat's own (linear) times it. Surface directions come from each
 * gaussian's covariance and face away from `normalOrigin`, as the vertex stage's do. No
 * shadows: a key light's splat shadow is not baked.
 *
 * @param asset The decoded splat.
 * @param recipe The lights and the mix.
 * @returns `count * 3` multipliers.
 * @throws {RangeError} On a recipe live lighting would refuse.
 *
 * @example
 * ```ts
 * import { bakeSplatLighting, DARK_RADIANCE_SH, loadSplat } from 'gameable/splat';
 *
 * const asset = await loadSplat('assets/arena.spz');
 * const light = bakeSplatLighting(asset, {
 *   version: 1, matrixWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
 *   emissionWeight: 0.3, diffuseWeight: 1, wrap: 0.3, twoSided: false, pointLightSoftness: 0.25,
 *   normalOrigin: [0, 1, 0], radianceSH: DARK_RADIANCE_SH,
 *   lights: [{ type: 'directional', color: [1, 0.9, 0.8], intensity: 3, position: [5, 10, 2], target: [0, 0, 0] }],
 * });
 * ```
 */
export function bakeSplatLighting(
  asset: Pick<SplatAsset, 'geometry' | 'count'>,
  recipe: SplatLightingRecipe,
): Float32Array {
  const plan = planSplatBake(recipe);
  const positions = positionsOf(asset);
  const covariance = asset.geometry.getAttribute('covariance') as
    { array: ArrayLike<number> } | undefined;
  if (covariance === undefined) throw new RangeError('the splat has no covariance attribute');
  return bakeGaussians(positions, covariance.array, asset.count, plan);
}

/** A recipe as the bake loop reads it: plain numbers, worked out once, sent to a worker as is. */
export interface SplatBakePlan {
  /** The normal matrix's nine elements (column-major). */
  readonly normalMatrix: readonly number[];
  /** The world matrix's sixteen elements (column-major). */
  readonly matrixWorld: readonly number[];
  /** Nine RGB radiance SH coefficients. */
  readonly radianceSH: readonly Rgb[];
  /** How far light wraps past the terminator. */
  readonly wrap: number;
  /** Light both sides. */
  readonly twoSided: boolean;
  /** `pointLightSoftness` squared. */
  readonly softness2: number;
  /** `diffuseWeight / π`. */
  readonly diffuse: number;
  /** `emissionWeight`. */
  readonly emission: number;
  /** The point the surface directions face away from. */
  readonly normalOrigin: Vec3;
  /** The lights, prepared. */
  readonly lights: ReturnType<typeof prepareLights>;
}

/**
 * Check a recipe and work out what the bake loop reads.
 *
 * @param recipe The lights and the mix.
 * @returns The plan.
 * @throws {RangeError} On a recipe live lighting would refuse.
 *
 * @example
 * ```ts
 * // Inside gameable/splat (the bake worker runs the same text).
 * const plan = planSplatBake({
 *   version: 1, matrixWorld: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
 *   emissionWeight: 1, diffuseWeight: 0, wrap: 0, twoSided: false, pointLightSoftness: 0.25,
 *   normalOrigin: [0, 0, 0], radianceSH: DARK_RADIANCE_SH, lights: [],
 * });
 * console.log(plan.emission); // 1
 * ```
 */
export function planSplatBake(recipe: SplatLightingRecipe): SplatBakePlan {
  checkRecipe(recipe);
  const world = new Matrix4().fromArray(recipe.matrixWorld);
  return {
    normalMatrix: [...new Matrix3().getNormalMatrix(world).elements],
    matrixWorld: [...world.elements],
    radianceSH: recipe.radianceSH,
    wrap: recipe.wrap,
    twoSided: recipe.twoSided,
    softness2: recipe.pointLightSoftness ** 2,
    diffuse: recipe.diffuseWeight / Math.PI,
    emission: recipe.emissionWeight,
    normalOrigin: recipe.normalOrigin,
    lights: prepareLights(recipe),
  };
}

/**
 * The bake loop: each gaussian's light under a plan. Self-contained (its helpers are inside it,
 * nothing imported): the bake worker runs this same text, so the page and the worker bake by
 * one rule.
 *
 * @param positions The centres, `count * 3` floats.
 * @param cov The covariances, `count * 6` numbers.
 * @param count Gaussians.
 * @param plan From {@link planSplatBake}.
 * @returns `count * 3` multipliers.
 *
 * @example
 * ```ts
 * // Inside gameable/splat (the bake worker runs the same text).
 *
 * const light = bakeGaussians(positions, covariances, count, planSplatBake(recipe));
 * ```
 */
export function bakeGaussians(
  positions: ArrayLike<number>,
  cov: ArrayLike<number>,
  count: number,
  plan: SplatBakePlan,
): Float32Array {
  const add = (sum: number[], color: Rgb, scale: number): void => {
    sum[0] += color[0] * scale;
    sum[1] += color[1] * scale;
    sum[2] += color[2] * scale;
  };
  // three's `getDistanceAttenuation`.
  const distanceAttenuation = (distance: number, cutoff: number, decay: number): number => {
    const falloff = 1 / Math.max(distance ** decay, 0.01);
    if (!(cutoff > 0)) return falloff;
    const window = Math.min(Math.max(1 - (distance / cutoff) ** 4, 0), 1);
    return falloff * window * window;
  };
  // GLSL's smoothstep (a step when the edges meet).
  const smoothstep = (edge0: number, edge1: number, x: number): number => {
    if (edge0 === edge1) return x < edge0 ? 0 : 1;
    const t = Math.min(Math.max((x - edge0) / (edge1 - edge0), 0), 1);
    return t * t * (3 - 2 * t);
  };
  const nm = plan.normalMatrix;
  const w = plan.matrixWorld;
  const lights = plan.lights;
  const sh = plan.radianceSH;
  const wrap = plan.wrap;
  const wrapped = plan.twoSided
    ? (cosine: number) => Math.abs(cosine)
    : (cosine: number) => Math.max((cosine + wrap) / (wrap + 1), 0);
  const soft2 = plan.softness2;
  const diffuse = plan.diffuse;
  const emission = plan.emission;
  const [ox, oy, oz] = plan.normalOrigin;

  const out = new Float32Array(count * 3);
  const e = [0, 0, 0];
  for (let i = 0; i < count; i += 1) {
    const cx = positions[i * 3];
    const cy = positions[i * 3 + 1];
    const cz = positions[i * 3 + 2];

    // The covariance's shortest axis, as `environmentDiffuse`: four steps of the power method on
    // its adjugate, started from the direction away from the origin, then turned to face away.
    const k = i * 6;
    const scale = Math.max(Math.max(cov[k], cov[k + 3]), Math.max(cov[k + 5], 1e-20));
    const a = cov[k] / scale + 0.0001;
    const b = cov[k + 1] / scale;
    const c = cov[k + 2] / scale;
    const d = cov[k + 3] / scale + 0.0001;
    const ee = cov[k + 4] / scale;
    const f = cov[k + 5] / scale + 0.0001;
    const r00 = d * f - ee * ee;
    const r01 = c * ee - b * f;
    const r02 = b * ee - c * d;
    const r11 = a * f - c * c;
    const r12 = b * c - a * ee;
    const r22 = a * d - b * b;
    const rx = cx - ox;
    const ry = cy - oy;
    const rz = cz - oz;
    let nx = rx + 0.00001;
    let ny = ry + 0.00002;
    let nz = rz + 0.00003;
    let length = Math.hypot(nx, ny, nz);
    nx /= length;
    ny /= length;
    nz /= length;
    for (let step = 0; step < 4; step += 1) {
      const px = r00 * nx + r01 * ny + r02 * nz;
      const py = r01 * nx + r11 * ny + r12 * nz;
      const pz = r02 * nx + r12 * ny + r22 * nz;
      const lengthSq = px * px + py * py + pz * pz;
      if (lengthSq > 1e-20) {
        length = Math.sqrt(lengthSq);
        nx = px / length;
        ny = py / length;
        nz = pz / length;
      }
    }
    if (nx * rx + ny * ry + nz * rz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }

    // World normal and centre.
    let x = nm[0] * nx + nm[3] * ny + nm[6] * nz;
    let y = nm[1] * nx + nm[4] * ny + nm[7] * nz;
    let z = nm[2] * nx + nm[5] * ny + nm[8] * nz;
    length = Math.hypot(x, y, z) || 1;
    x /= length;
    y /= length;
    z /= length;
    const wx = w[0] * cx + w[4] * cy + w[8] * cz + w[12];
    const wy = w[1] * cx + w[5] * cy + w[9] * cz + w[13];
    const wz = w[2] * cx + w[6] * cy + w[10] * cz + w[14];

    for (let ch = 0; ch < 3; ch += 1) {
      e[ch] = Math.max(
        sh[0][ch] * 0.886227 +
          sh[1][ch] * y * 1.023328 +
          sh[2][ch] * z * 1.023328 +
          sh[3][ch] * x * 1.023328 +
          sh[4][ch] * x * y * 0.858086 +
          sh[5][ch] * y * z * 0.858086 +
          sh[6][ch] * (z * z * 0.743125 - 0.247708) +
          sh[7][ch] * x * z * 0.858086 +
          sh[8][ch] * (x * x - y * y) * 0.429043,
        0,
      );
    }

    for (const light of lights.directional) {
      const share = wrapped(
        x * light.direction[0] + y * light.direction[1] + z * light.direction[2],
      );
      add(e, light.color, share);
    }
    for (const light of lights.hemisphere) {
      const t = (x * light.up[0] + y * light.up[1] + z * light.up[2]) * 0.5 + 0.5;
      for (let ch = 0; ch < 3; ch += 1)
        e[ch] += light.ground[ch] + (light.sky[ch] - light.ground[ch]) * t;
    }
    for (const light of lights.ambient) add(e, light.color, 1);
    for (const light of lights.point) {
      const dx = light.position[0] - wx;
      const dy = light.position[1] - wy;
      const dz = light.position[2] - wz;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      const attenuation = distanceAttenuation(
        Math.sqrt(distanceSq + soft2),
        light.distance,
        light.decay,
      );
      const inv = 1 / Math.sqrt(Math.max(distanceSq, 1e-12));
      add(e, light.color, attenuation * wrapped((x * dx + y * dy + z * dz) * inv));
    }
    for (const light of lights.spot) {
      const dx = light.position[0] - wx;
      const dy = light.position[1] - wy;
      const dz = light.position[2] - wz;
      const distanceSq = dx * dx + dy * dy + dz * dz;
      const inv = 1 / Math.sqrt(Math.max(distanceSq, 1e-12));
      const tx = dx * inv;
      const ty = dy * inv;
      const tz = dz * inv;
      const attenuation = distanceAttenuation(
        Math.sqrt(distanceSq + soft2),
        light.distance,
        light.decay,
      );
      const cone = smoothstep(
        light.coneCos,
        light.penumbraCos,
        tx * light.direction[0] + ty * light.direction[1] + tz * light.direction[2],
      );
      add(e, light.color, attenuation * cone * wrapped(x * tx + y * ty + z * tz));
    }

    out[i * 3] = e[0] * diffuse + emission;
    out[i * 3 + 1] = e[1] * diffuse + emission;
    out[i * 3 + 2] = e[2] * diffuse + emission;
  }
  return out;
}

/**
 * Turn multipliers into a bake: a log2 byte a channel over the range they span (always
 * including 1, kept within 2^-16 to 2^16), about 0.5 to 3 % a step.
 *
 * @param asset The splat they were baked for.
 * @param multipliers `count * 3` linear multipliers ({@link bakeSplatLighting}).
 * @param recipe What they were baked from, kept in the file.
 * @returns The bake.
 *
 * @example
 * ```ts
 * import { bakeSplatLighting, encodeBakedLighting, writeBakedLighting } from 'gameable/splat';
 *
 * const bake = encodeBakedLighting(asset, bakeSplatLighting(asset, recipe), recipe);
 * const file = writeBakedLighting(bake); // save as arena.light.bin
 * ```
 */
export function encodeBakedLighting(
  asset: Pick<SplatAsset, 'geometry' | 'count'>,
  multipliers: Float32Array,
  recipe?: SplatLightingRecipe,
): SplatBakedLighting {
  if (multipliers.length !== asset.count * 3) {
    throw new RangeError(
      `${String(multipliers.length)} multipliers for ${String(asset.count)} gaussians: three a gaussian`,
    );
  }
  const { rgb, minStops, maxStops } = encodeStops(multipliers);
  return {
    count: asset.count,
    fingerprint: splatFingerprint(asset),
    rgb,
    minStops,
    maxStops,
    ...(recipe === undefined ? {} : { recipe }),
  };
}

/**
 * Multipliers as a bake's bytes: a log2 byte a channel over the range they span (always
 * including 1, kept within 2^-16 to 2^16). Self-contained (the bounds written in): the bake
 * worker runs this same text.
 *
 * @param multipliers `count * 3` linear multipliers.
 * @returns The bytes and their range.
 *
 * @example
 * ```ts
 * // Inside gameable/splat (the bake worker runs the same text).
 * console.log(encodeStops(new Float32Array([0.5, 1, 2])).rgb); // Uint8Array [0, 128, 255]
 * ```
 */
export function encodeStops(multipliers: Float32Array): {
  rgb: Uint8Array;
  minStops: number;
  maxStops: number;
} {
  // The darkest a bake keeps is 2^-16 (black on any screen), the brightest 2^16; written in as
  // numbers, since this runs in the worker apart from the module.
  const toStops = (multiplier: number): number =>
    multiplier > 0 ? Math.min(16, Math.max(-16, Math.log2(multiplier))) : -16;
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < multipliers.length; i += 1) {
    const stops = toStops(multipliers[i]);
    if (stops < lo) lo = stops;
    if (stops > hi) hi = stops;
  }
  const minStops = Math.fround(lo);
  const maxStops = Math.fround(hi);
  const span = maxStops - minStops;
  const rgb = new Uint8Array(multipliers.length);
  if (span > 0) {
    for (let i = 0; i < multipliers.length; i += 1) {
      rgb[i] = Math.round(((toStops(multipliers[i]) - minStops) / span) * 255);
    }
  }
  return { rgb, minStops, maxStops };
}

/**
 * The linear multipliers a bake draws, three a gaussian: what its bytes mean.
 *
 * @param bake A bake.
 * @returns `count * 3` multipliers.
 *
 * @example
 * ```ts
 * import { decodeBakedLighting } from 'gameable/splat';
 *
 * const light = decodeBakedLighting(bake);
 * console.log(light[0], light[1], light[2]); // gaussian 0's red, green, blue
 * ```
 */
export function decodeBakedLighting(bake: SplatBakedLightingCodes): Float32Array {
  const out = new Float32Array(bake.rgb.length);
  const span = bake.maxStops - bake.minStops;
  for (let i = 0; i < out.length; i += 1)
    out[i] = 2 ** (bake.minStops + (bake.rgb[i] / 255) * span);
  return out;
}

/**
 * The `.light.bin` file of a bake: a 28-byte header (`GBLT`, version, encoding, count,
 * fingerprint, the range, the recipe's length), the recipe as JSON, then three bytes a
 * gaussian; all of it gzipped.
 *
 * @param bake The bake.
 * @returns The file's bytes.
 *
 * @example
 * ```ts
 * import { writeBakedLighting } from 'gameable/splat';
 *
 * const blob = new Blob([writeBakedLighting(bake)], { type: 'application/octet-stream' });
 * ```
 */
export function writeBakedLighting(bake: SplatBakedLighting): Uint8Array {
  if (bake.rgb.length !== bake.count * 3)
    throw new RangeError('a bake holds three bytes a gaussian');
  const recipe =
    bake.recipe === undefined
      ? new Uint8Array(0)
      : new TextEncoder().encode(JSON.stringify(bake.recipe));
  const bytes = new Uint8Array(HEADER_BYTES + recipe.length + bake.rgb.length);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint16(4, VERSION, true);
  view.setUint16(6, ENCODING_RGB8_LOG, true);
  view.setUint32(8, bake.count, true);
  view.setUint32(12, bake.fingerprint >>> 0, true);
  view.setFloat32(16, bake.minStops, true);
  view.setFloat32(20, bake.maxStops, true);
  view.setUint32(24, recipe.length, true);
  bytes.set(recipe, HEADER_BYTES);
  bytes.set(bake.rgb, HEADER_BYTES + recipe.length);
  return gzipSync(bytes, { level: 9 });
}

/**
 * Read a `.light.bin` file.
 *
 * @param file The file's bytes.
 * @returns The bake.
 * @throws {BakedLightingError} When the bytes are not a bake this version reads.
 *
 * @example
 * ```ts
 * import { readBakedLighting } from 'gameable/splat';
 *
 * const bytes = new Uint8Array(await (await fetch('assets/arena.light.bin')).arrayBuffer());
 * const bake = readBakedLighting(bytes);
 * ```
 */
export function readBakedLighting(file: Uint8Array): SplatBakedLighting {
  let bytes: Uint8Array;
  try {
    bytes = gunzipSync(file);
  } catch (cause) {
    throw new BakedLightingError(`not a baked lighting file (not gzip: ${String(cause)})`);
  }
  if (bytes.length < HEADER_BYTES)
    throw new BakedLightingError('not a baked lighting file (too short)');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC)
    throw new BakedLightingError('not a baked lighting file (no GBLT)');
  const version = view.getUint16(4, true);
  if (version !== VERSION) {
    throw new BakedLightingError(
      `baked lighting version ${String(version)}; this engine reads ${String(VERSION)}`,
    );
  }
  const encoding = view.getUint16(6, true);
  if (encoding !== ENCODING_RGB8_LOG)
    throw new BakedLightingError(`unknown encoding ${String(encoding)}`);
  const count = view.getUint32(8, true);
  const fingerprint = view.getUint32(12, true);
  const minStops = view.getFloat32(16, true);
  const maxStops = view.getFloat32(20, true);
  const recipeBytes = view.getUint32(24, true);
  if (bytes.length !== HEADER_BYTES + recipeBytes + count * 3) {
    throw new BakedLightingError(
      `truncated: ${String(count)} gaussians need ${String(count * 3)} bytes`,
    );
  }
  // finite too: setBakedLighting refuses an infinite range, which would fail the splat's add
  // instead of drawing it unbaked
  if (!Number.isFinite(minStops) || !Number.isFinite(maxStops) || !(maxStops >= minStops))
    throw new BakedLightingError('the range is empty or not finite');
  const recipe =
    recipeBytes === 0
      ? undefined
      : (JSON.parse(
          new TextDecoder().decode(bytes.subarray(HEADER_BYTES, HEADER_BYTES + recipeBytes)),
        ) as SplatLightingRecipe);
  return {
    count,
    fingerprint,
    minStops,
    maxStops,
    rgb: bytes.slice(HEADER_BYTES + recipeBytes),
    ...(recipe === undefined ? {} : { recipe }),
  };
}

/**
 * Whether a bake was made for this splat: the same gaussian count and fingerprint.
 *
 * @param bake The bake.
 * @param asset The splat.
 * @returns Why not, or `undefined` when it matches.
 *
 * @example
 * ```ts
 * import { bakedLightingMismatch } from 'gameable/splat';
 *
 * const why = bakedLightingMismatch(bake, asset);
 * if (why !== undefined) console.warn(why);
 * ```
 */
export function bakedLightingMismatch(
  bake: Pick<SplatBakedLighting, 'count' | 'fingerprint'>,
  asset: Pick<SplatAsset, 'geometry' | 'count'>,
): string | undefined {
  if (bake.count !== asset.count) {
    return `the bake is for ${String(bake.count)} gaussians and the splat has ${String(asset.count)}`;
  }
  if (bake.fingerprint >>> 0 !== splatFingerprint(asset)) {
    return 'the bake is for another version of this splat (its gaussians have moved): bake it again';
  }
  return undefined;
}

/**
 * Three lights and the lighting options that light a splat live as the recipe would bake it,
 * for an editor's preview and for a game that wants the recipe live. The lights are new: add
 * them to the scene (a spot or a far light's target too) and dispose them with it.
 *
 * @param recipe The recipe.
 * @returns The options for `setEnvironmentLighting` (or `createSplatObject`), and the lights.
 *
 * @example
 * ```ts
 * import { recipeToEnvironmentLighting } from 'gameable/splat';
 *
 * const { lighting, lights } = recipeToEnvironmentLighting(bake.recipe);
 * for (const light of lights) scene.add(light);
 * splat.setEnvironmentLighting(lighting);
 * ```
 */
export function recipeToEnvironmentLighting(recipe: SplatLightingRecipe): {
  lighting: SplatEnvironmentLighting & { normalOrigin: Vec3 };
  lights: Object3D[];
} {
  checkRecipe(recipe);
  const directionalLights: DirectionalLight[] = [];
  const spotLights: SpotLight[] = [];
  const pointLights: PointLight[] = [];
  const hemisphereLights: HemisphereLight[] = [];
  const ambientLights: AmbientLight[] = [];
  const lights: Object3D[] = [];
  for (const spec of recipe.lights) {
    switch (spec.type) {
      case 'directional': {
        const light = new DirectionalLight(0xffffff, spec.intensity);
        light.color.setRGB(...spec.color);
        light.position.set(...spec.position);
        light.target.position.set(...spec.target);
        directionalLights.push(light);
        lights.push(light, light.target);
        break;
      }
      case 'spot': {
        const light = new SpotLight(
          0xffffff,
          spec.intensity,
          spec.distance,
          spec.angle,
          spec.penumbra,
          spec.decay,
        );
        light.color.setRGB(...spec.color);
        light.position.set(...spec.position);
        light.target.position.set(...spec.target);
        spotLights.push(light);
        lights.push(light, light.target);
        break;
      }
      case 'point': {
        const light = new PointLight(0xffffff, spec.intensity, spec.distance, spec.decay);
        light.color.setRGB(...spec.color);
        light.position.set(...spec.position);
        pointLights.push(light);
        lights.push(light);
        break;
      }
      case 'hemisphere': {
        const light = new HemisphereLight(0xffffff, 0xffffff, spec.intensity);
        light.color.setRGB(...spec.color);
        light.groundColor.setRGB(...spec.groundColor);
        light.position.set(...spec.position);
        hemisphereLights.push(light);
        lights.push(light);
        break;
      }
      case 'ambient': {
        const light = new AmbientLight(0xffffff, spec.intensity);
        light.color.setRGB(...spec.color);
        ambientLights.push(light);
        lights.push(light);
        break;
      }
    }
  }
  for (const light of lights) light.updateMatrixWorld();
  return {
    lighting: {
      radianceSH: recipe.radianceSH,
      emissionWeight: recipe.emissionWeight,
      diffuseWeight: recipe.diffuseWeight,
      wrap: recipe.wrap,
      twoSided: recipe.twoSided,
      pointLightSoftness: recipe.pointLightSoftness,
      normalOrigin: recipe.normalOrigin,
      directionalLights,
      spotLights,
      pointLights,
      hemisphereLights,
      ambientLights,
    },
    lights,
  };
}

/**
 * The positions of a splat, as floats.
 *
 * @param asset The splat.
 * @returns Three floats a gaussian.
 */
function positionsOf(asset: Pick<SplatAsset, 'geometry' | 'count'>): Float32Array {
  const position = asset.geometry.getAttribute('position') as { array: unknown } | undefined;
  if (position === undefined || !(position.array instanceof Float32Array)) {
    throw new RangeError('the splat has no float position attribute');
  }
  return position.array;
}

/**
 * A recipe's lights in the form the bake reads: world directions and colours times intensity,
 * as the fork samples them into uniforms.
 *
 * @param recipe The recipe.
 * @returns The lights, by kind.
 */
function prepareLights(recipe: SplatLightingRecipe) {
  const directional: { direction: Vec3; color: Rgb }[] = [];
  const spot: {
    position: Vec3;
    direction: Vec3;
    color: Rgb;
    distance: number;
    decay: number;
    coneCos: number;
    penumbraCos: number;
  }[] = [];
  const point: { position: Vec3; color: Rgb; distance: number; decay: number }[] = [];
  const hemisphere: { up: Vec3; sky: Rgb; ground: Rgb }[] = [];
  const ambient: { color: Rgb }[] = [];
  const scaled = (color: Rgb, intensity: number): Rgb => [
    color[0] * intensity,
    color[1] * intensity,
    color[2] * intensity,
  ];
  const towardLight = (position: Vec3, target: Vec3): Vec3 => {
    const v = new Vector3(...position).sub(new Vector3(...target));
    if (v.lengthSq() < 1e-12) v.set(0, 1, 0);
    v.normalize();
    return [v.x, v.y, v.z];
  };
  for (const light of recipe.lights) {
    switch (light.type) {
      case 'directional':
        directional.push({
          direction: towardLight(light.position, light.target),
          color: scaled(light.color, light.intensity),
        });
        break;
      case 'spot':
        spot.push({
          position: light.position,
          direction: towardLight(light.position, light.target),
          color: scaled(light.color, light.intensity),
          distance: light.distance,
          decay: light.decay,
          coneCos: Math.cos(light.angle),
          penumbraCos: Math.cos(light.angle * (1 - light.penumbra)),
        });
        break;
      case 'point':
        point.push({
          position: light.position,
          color: scaled(light.color, light.intensity),
          distance: light.distance,
          decay: light.decay,
        });
        break;
      case 'hemisphere': {
        const up = new Vector3(...light.position);
        if (up.lengthSq() < 1e-12) up.set(0, 1, 0);
        up.normalize();
        hemisphere.push({
          up: [up.x, up.y, up.z],
          sky: scaled(light.color, light.intensity),
          ground: scaled(light.groundColor, light.intensity),
        });
        break;
      }
      case 'ambient':
        ambient.push({ color: scaled(light.color, light.intensity) });
        break;
    }
  }
  return { directional, spot, point, hemisphere, ambient };
}

/**
 * Refuse a recipe live lighting would refuse, before any work.
 *
 * @param recipe The recipe.
 * @throws {RangeError} Naming what is wrong.
 */
function checkRecipe(recipe: SplatLightingRecipe): void {
  // A recipe may come out of a file: checked as the loose shape JSON can give.
  const loose = recipe as {
    version: number;
    radianceSH: readonly (readonly number[])[];
    normalOrigin: readonly number[];
  } & Omit<SplatLightingRecipe, 'version' | 'radianceSH' | 'normalOrigin'>;
  if (loose.version !== 1)
    throw new RangeError(`lighting recipe version ${String(loose.version)}; this reads 1`);
  if (loose.matrixWorld.length !== 16 || loose.matrixWorld.some((v) => !Number.isFinite(v))) {
    throw new RangeError('a lighting recipe needs a finite 16-number matrixWorld');
  }
  if (
    loose.radianceSH.length !== 9 ||
    loose.radianceSH.some((c) => c.length !== 3 || c.some((v) => !Number.isFinite(v)))
  ) {
    throw new RangeError('a lighting recipe needs nine finite RGB radiance SH coefficients');
  }
  for (const key of ['emissionWeight', 'diffuseWeight'] as const) {
    if (!Number.isFinite(loose[key]) || loose[key] < 0)
      throw new RangeError(`${key} must be finite and nonnegative`);
  }
  if (!(loose.wrap >= 0 && loose.wrap <= 1)) throw new RangeError('wrap must be between 0 and 1');
  if (!(loose.pointLightSoftness > 0)) throw new RangeError('pointLightSoftness must be positive');
  if (loose.normalOrigin.length !== 3 || loose.normalOrigin.some((v) => !Number.isFinite(v))) {
    throw new RangeError('normalOrigin must be a finite vec3');
  }
  for (const [type, limit] of Object.entries(LIMITS)) {
    const n = recipe.lights.filter((light) => light.type === type).length;
    if (n > limit)
      throw new RangeError(
        `a lighting recipe takes up to ${String(limit)} ${type} lights, not ${String(n)}`,
      );
  }
}
