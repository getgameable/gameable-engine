/**
 * A baked grid of light probes over a place: the format, the sampling, and the
 * bake from a place's own gaussians (the bake editor's, written as `<name>.probes.json`).
 *
 * Each probe is nine spherical-harmonic radiance coefficients in RGB (27 numbers, three's
 * `SphericalHarmonics3` order). The grid is one or more horizontal layers over the place's
 * bounds; a sample clamps into the bounds, blends the four nearest probes of a layer and the two
 * nearest layers.
 */
import { Matrix4 } from 'three/webgpu';

import { panoramaFromGaussians, type GaussianCloud, type Panorama } from './keyLight.js';

/** The baked grid, as its JSON file holds it. */
export interface LightProbeGridData {
  /** 1 for a file the engine wrote; absent in the proof-of-concept app's files. */
  readonly version?: 1;
  /**
   * Column-major 4x4 from the grid's frame (y up, metres) to the splat's own space. Absent: the
   * grid is in the splat's own space (the proof-of-concept app's files).
   */
  readonly frame?: readonly number[];
  /** Metres between neighbouring probes of a layer. */
  readonly spacing: number;
  /** The grid's box, in the place's frame. */
  readonly bounds: { readonly min: readonly number[]; readonly max: readonly number[] };
  /** Height of each layer, in the place's frame. */
  readonly layerYs: readonly number[];
  /** Probes across (x) and deep (z) per layer. */
  readonly dims: { readonly nx: number; readonly nz: number };
  /** Layer by layer, row by row (z), then x: `{ p: position, sh: 27 numbers }`. */
  readonly probes: readonly { readonly p?: readonly number[]; readonly sh: ArrayLike<number> }[];
}

/** Samples a {@link LightProbeGridData} anywhere inside it. */
export interface LightProbeGrid {
  /**
   * The light at a point, blended from the nearest probes.
   *
   * @param x Place-frame x.
   * @param y Place-frame y.
   * @param z Place-frame z.
   * @param out 27 numbers, written in place.
   * @returns `out`.
   */
  sample(x: number, y: number, z: number, out: Float32Array): Float32Array;
}

/**
 * Check a baked grid and build its sampler.
 *
 * @param data The parsed JSON.
 * @returns The sampler.
 * @throws {RangeError} When the grid's sizes do not match its probes.
 */
export function createLightProbeGrid(data: LightProbeGridData): LightProbeGrid {
  const { nx, nz } = data.dims;
  const layers = data.layerYs.slice().sort((a, b) => a - b);
  if (
    !(data.spacing > 0) ||
    !(nx >= 1) ||
    !(nz >= 1) ||
    layers.length < 1 ||
    data.probes.length !== nx * nz * layers.length ||
    data.probes.some((p) => p.sh.length !== 27)
  )
    throw new RangeError('The light probe grid does not match its sizes');
  const min = data.bounds.min;
  const a = new Float32Array(27);
  const b = new Float32Array(27);
  const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

  const sampleLayer = (out: Float32Array, layer: number, x: number, z: number): void => {
    const fx = clamp((x - min[0]) / data.spacing, 0, nx - 1);
    const fz = clamp((z - min[2]) / data.spacing, 0, nz - 1);
    const ix0 = Math.floor(fx),
      iz0 = Math.floor(fz);
    const ix1 = Math.min(ix0 + 1, nx - 1);
    const iz1 = Math.min(iz0 + 1, nz - 1);
    const tx = fx - ix0,
      tz = fz - iz0;
    const base = layer * nx * nz;
    const p00 = data.probes[base + iz0 * nx + ix0].sh;
    const p10 = data.probes[base + iz0 * nx + ix1].sh;
    const p01 = data.probes[base + iz1 * nx + ix0].sh;
    const p11 = data.probes[base + iz1 * nx + ix1].sh;
    for (let i = 0; i < 27; i++) {
      const near = p00[i] + (p10[i] - p00[i]) * tx;
      const far = p01[i] + (p11[i] - p01[i]) * tx;
      out[i] = near + (far - near) * tz;
    }
  };

  return {
    sample(x, y, z, out) {
      if (layers.length === 1) {
        sampleLayer(out, 0, x, z);
        return out;
      }
      const cy = clamp(y, layers[0], layers[layers.length - 1]);
      let hi = 1;
      while (hi < layers.length - 1 && layers[hi] < cy) hi++;
      const lo = hi - 1;
      const ty = (cy - layers[lo]) / (layers[hi] - layers[lo]);
      sampleLayer(a, lo, x, z);
      sampleLayer(b, hi, x, z);
      for (let i = 0; i < 27; i++) out[i] = a[i] + (b[i] - a[i]) * ty;
      return out;
    },
  };
}

/** A grid read where its place stands in the world. */
export interface PlaceLightProbes {
  /**
   * The light at a world point, turned into world space (the place may stand turned).
   *
   * @param placeMatrixWorld The splat's `matrixWorld.elements`.
   * @param x World x.
   * @param y World y.
   * @param z World z.
   * @param out 27 numbers, written when the point is in the grid.
   * @returns False, with `out` untouched, when the point is outside the grid by more than a
   *   spacing across or a metre up or down (the grid's edge light would be a guess).
   */
  at(
    placeMatrixWorld: ArrayLike<number>,
    x: number,
    y: number,
    z: number,
    out: Float32Array,
  ): boolean;
}

/**
 * Read a grid where its place stands: a world point is taken into the grid's frame (through the
 * place's `matrixWorld` and the grid's `frame`), sampled, and the light turned back to the world.
 *
 * @param data The grid.
 * @returns The reader.
 * @throws {RangeError} When the grid's sizes do not match its probes.
 *
 * @example
 * ```ts
 * import { createPlaceLightProbes, lightProbesOf } from 'gameable/splat';
 *
 * const grid = lightProbesOf(place);
 * const probes = grid ? createPlaceLightProbes(grid) : null;
 * const sh = new Float32Array(27);
 * if (probes?.at(place.matrixWorld.elements, 0, 1.2, 0, sh)) console.log('lit from the grid');
 * ```
 */
export function createPlaceLightProbes(data: LightProbeGridData): PlaceLightProbes {
  const sampler = createLightProbeGrid(data);
  const frame = new Matrix4();
  if (data.frame) frame.fromArray([...data.frame]);
  const toWorld = new Matrix4();
  const toGrid = new Matrix4();
  const place = new Matrix4();
  const { min, max } = data.bounds;
  const across = data.spacing;
  return {
    at(placeMatrixWorld, x, y, z, out) {
      toWorld.multiplyMatrices(place.fromArray(Array.from(placeMatrixWorld)), frame);
      const e = toGrid.copy(toWorld).invert().elements;
      const gx = e[0] * x + e[4] * y + e[8] * z + e[12];
      const gy = e[1] * x + e[5] * y + e[9] * z + e[13];
      const gz = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (
        gx < min[0] - across ||
        gx > max[0] + across ||
        gz < min[2] - across ||
        gz > max[2] + across ||
        gy < min[1] - 1 ||
        gy > max[1] + 1
      )
        return false;
      sampler.sample(gx, gy, gz, out);
      rotateLightProbeSH(out, toWorld.elements, out);
      return true;
    },
  };
}

/** At most this many probes in one grid (a 64 x 64 m floor at 1 m is 4096). */
export const MAX_LIGHT_PROBES = 4096;

/** Three's `SphericalHarmonics3` basis constants. */
const Y0 = 0.282095;
const Y1 = 0.488603;
const Y2 = 1.092548;
const Y6 = 0.315392;
const Y8 = 0.546274;

/**
 * sRGB transfer to linear.
 *
 * @param c 0..1.
 * @returns Linear 0..1.
 */
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Project a panorama onto nine RGB radiance coefficients (three's `SphericalHarmonics3` order,
 * the panorama's own axes), each pixel weighted by the solid angle it covers. A constant radiance
 * `a` gives `a * sqrt(4 pi)` in band 0 alone, as `setEnvironmentLighting` reads it.
 *
 * @param panorama An equirectangular picture in three's orientation (as
 *   {@link panoramaFromGaussians} draws one).
 * @returns 27 numbers: band by band, RGB each.
 */
export function shFromPanorama(panorama: Panorama): Float32Array {
  const { width, height, data } = panorama;
  const channels = panorama.channels ?? 4;
  const scale = panorama.scale ?? 1;
  const srgb = panorama.colorSpace === 'srgb';
  const yaw = ((panorama.yaw ?? 0) * Math.PI) / 180;
  const cosYaw = Math.cos(yaw);
  const sinYaw = Math.sin(yaw);
  const sums = new Float64Array(27);
  const basis = new Float64Array(9);
  const rowAngle = Math.PI / height;
  const columnAngle = (2 * Math.PI) / width;
  for (let row = 0; row < height; row += 1) {
    const latitude = Math.PI / 2 - (row + 0.5) * rowAngle;
    const across = Math.cos(latitude);
    const y = Math.sin(latitude);
    const solid = across * rowAngle * columnAngle;
    for (let column = 0; column < width; column += 1) {
      const longitude = ((column + 0.5) / width - 0.5) * 2 * Math.PI;
      const px = across * Math.cos(longitude);
      const pz = across * Math.sin(longitude);
      // The picture's azimuth plus its yaw: a turn about y, from +z toward +x.
      const x = px * cosYaw + pz * sinYaw;
      const z = pz * cosYaw - px * sinYaw;
      basis[0] = Y0;
      basis[1] = Y1 * y;
      basis[2] = Y1 * z;
      basis[3] = Y1 * x;
      basis[4] = Y2 * x * y;
      basis[5] = Y2 * y * z;
      basis[6] = Y6 * (3 * z * z - 1);
      basis[7] = Y2 * x * z;
      basis[8] = Y8 * (x * x - y * y);
      const at = (row * width + column) * channels;
      let r = data[at] * scale;
      let g = channels === 1 ? r : data[at + 1] * scale;
      let b = channels === 1 ? r : data[at + 2] * scale;
      if (srgb) {
        r = srgbToLinear(Math.min(1, Math.max(0, r)));
        g = srgbToLinear(Math.min(1, Math.max(0, g)));
        b = srgbToLinear(Math.min(1, Math.max(0, b)));
      }
      for (let i = 0; i < 9; i += 1) {
        const w = basis[i] * solid;
        sums[i * 3] += r * w;
        sums[i * 3 + 1] += g * w;
        sums[i * 3 + 2] += b * w;
      }
    }
  }
  return Float32Array.from(sums);
}

/**
 * Turn a probe's light with its place: the light that came from `n` comes from `R n`. Bands 0 to
 * 2 are a quadratic form over the direction (`nᵀAn + b·n + c`), so the turn is exact:
 * `A' = R A Rᵀ`, `b' = R b`.
 *
 * @param sh 27 numbers, band by band, RGB each.
 * @param matrix A column-major 3x3 (9 numbers) or 4x4 (16, three's `Matrix4.elements`); its
 *   scale is taken out.
 * @param out 27 numbers, written (may be `sh`).
 * @returns `out`.
 */
export function rotateLightProbeSH(
  sh: ArrayLike<number>,
  matrix: ArrayLike<number>,
  out: Float32Array = new Float32Array(27),
): Float32Array {
  const stride = matrix.length === 16 ? 4 : 3;
  // R's columns, each made unit.
  const r = new Float64Array(9);
  for (let c = 0; c < 3; c += 1) {
    const x = matrix[c * stride],
      y = matrix[c * stride + 1],
      z = matrix[c * stride + 2];
    const length = Math.hypot(x, y, z) || 1;
    r[c * 3] = x / length;
    r[c * 3 + 1] = y / length;
    r[c * 3 + 2] = z / length;
  }
  // R[row][column] = r[column * 3 + row]
  const R = (row: number, column: number): number => r[column * 3 + row];
  const A = new Float64Array(9);
  const RA = new Float64Array(9);
  for (let k = 0; k < 3; k += 1) {
    const c = (i: number): number => sh[i * 3 + k];
    const p = Y6 * c(6);
    const q = Y8 * c(8);
    // A, row-major: q (x² - y²) + p (2z² - x² - y²) + the cross terms
    A[0] = q - p;
    A[4] = -q - p;
    A[8] = 2 * p;
    A[1] = A[3] = (Y2 * c(4)) / 2;
    A[5] = A[7] = (Y2 * c(5)) / 2;
    A[2] = A[6] = (Y2 * c(7)) / 2;
    const bx = Y1 * c(3),
      by = Y1 * c(1),
      bz = Y1 * c(2);
    for (let i = 0; i < 3; i += 1)
      for (let j = 0; j < 3; j += 1)
        RA[i * 3 + j] = R(i, 0) * A[j] + R(i, 1) * A[3 + j] + R(i, 2) * A[6 + j];
    // A' = (R A) Rᵀ
    const a = (i: number, j: number): number =>
      RA[i * 3] * R(j, 0) + RA[i * 3 + 1] * R(j, 1) + RA[i * 3 + 2] * R(j, 2);
    const nx = R(0, 0) * bx + R(0, 1) * by + R(0, 2) * bz;
    const ny = R(1, 0) * bx + R(1, 1) * by + R(1, 2) * bz;
    const nz = R(2, 0) * bx + R(2, 1) * by + R(2, 2) * bz;
    const p2 = a(2, 2) / 2;
    const q2 = a(0, 0) + p2;
    const c0 = c(0);
    out[k] = c0;
    out[3 + k] = ny / Y1;
    out[6 + k] = nz / Y1;
    out[9 + k] = nx / Y1;
    out[12 + k] = (2 * a(0, 1)) / Y2;
    out[15 + k] = (2 * a(1, 2)) / Y2;
    out[18 + k] = p2 / Y6;
    out[21 + k] = (2 * a(0, 2)) / Y2;
    out[24 + k] = q2 / Y8;
  }
  return out;
}

/** How a grid is laid out for {@link bakeLightProbeGrid}, all in the grid's frame (y up, metres). */
export interface LightProbeBakeLayout {
  /** The box's least corner: the first probe stands here (at each layer's height). */
  readonly min: readonly [number, number, number];
  /** The box's greatest corner; x and z are rounded down to whole spacings. */
  readonly max: readonly [number, number, number];
  /** Metres between neighbouring probes of a layer. */
  readonly spacing: number;
  /** Height of each layer. */
  readonly layerYs: readonly number[];
}

/** Options for {@link bakeLightProbeGrid}. */
export interface LightProbeBakeOptions {
  /**
   * Column-major 4x4 from the grid's frame to the splat's own space, kept in the file. Defaults
   * to identity (the grid in the splat's own space).
   */
  readonly frame?: readonly number[];
  /** Each probe's panorama, pixels across. Defaults to 32. */
  readonly width?: number;
  /** Gaussians nearer than this to a probe are skipped, metres. Defaults to 0.35. */
  readonly minDistance?: number;
  /** Called after each probe. */
  readonly onProgress?: (done: number, total: number) => void;
  /** Stops the bake (it rejects with the signal's reason). */
  readonly signal?: AbortSignal;
}

/**
 * Bake a grid of light probes from a place's own gaussians: at each probe, the light arriving
 * from the nearest surface in every direction ({@link panoramaFromGaussians}, so a wall hides
 * what is behind it), projected onto nine RGB coefficients ({@link shFromPanorama}). It yields to
 * the page between probes, so an editor stays live.
 *
 * @param cloud The place's gaussians, in the splat's own space (its `matrixWorld` is ignored).
 * @param layout Where the probes stand.
 * @param options The grid's frame, and the bake's progress.
 * @returns The grid, as its file holds it.
 * @throws {RangeError} When the layout is empty, or holds more than {@link MAX_LIGHT_PROBES}.
 *
 * @example
 * ```ts
 * import { bakeLightProbeGrid, writeLightProbeGrid } from 'gameable/splat';
 *
 * const grid = await bakeLightProbeGrid(cloud, {
 *   min: [-4, 0, -4], max: [4, 0, 4], spacing: 1, layerYs: [1.2],
 * });
 * const text = writeLightProbeGrid(grid);
 * ```
 */
export async function bakeLightProbeGrid(
  cloud: GaussianCloud,
  layout: LightProbeBakeLayout,
  options: LightProbeBakeOptions = {},
): Promise<LightProbeGridData> {
  const { min, max, spacing } = layout;
  const layerYs = [...layout.layerYs].sort((a, b) => a - b);
  if (
    !(spacing > 0) ||
    !Number.isFinite(spacing) ||
    layerYs.length === 0 ||
    [...min, ...max, ...layerYs].some((v) => !Number.isFinite(v))
  )
    throw new RangeError('A light probe bake needs a finite box, a spacing above 0 and a layer');
  const nx = Math.max(1, Math.floor((max[0] - min[0]) / spacing + 1e-6) + 1);
  const nz = Math.max(1, Math.floor((max[2] - min[2]) / spacing + 1e-6) + 1);
  const total = nx * nz * layerYs.length;
  if (total > MAX_LIGHT_PROBES)
    throw new RangeError(
      `A light probe grid of ${String(total)} probes; at most ${String(MAX_LIGHT_PROBES)} (widen the spacing)`,
    );
  const frame = new Matrix4();
  if (options.frame) frame.fromArray([...options.frame]);
  // The gaussians in the grid's frame, once: every probe's panorama then reads them as they are.
  const toGrid = frame.clone().invert().elements;
  const count = Math.floor(cloud.positions.length / 3);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const x = cloud.positions[i * 3],
      y = cloud.positions[i * 3 + 1],
      z = cloud.positions[i * 3 + 2];
    positions[i * 3] = toGrid[0] * x + toGrid[4] * y + toGrid[8] * z + toGrid[12];
    positions[i * 3 + 1] = toGrid[1] * x + toGrid[5] * y + toGrid[9] * z + toGrid[13];
    positions[i * 3 + 2] = toGrid[2] * x + toGrid[6] * y + toGrid[10] * z + toGrid[14];
  }
  const inGrid: GaussianCloud = {
    positions,
    colors: cloud.colors,
    ...(cloud.colorScale !== undefined ? { colorScale: cloud.colorScale } : {}),
    ...(cloud.colorSpace !== undefined ? { colorSpace: cloud.colorSpace } : {}),
  };
  const probes: { p: number[]; sh: number[] }[] = [];
  let slice = performance.now();
  for (const y of layerYs)
    for (let iz = 0; iz < nz; iz += 1)
      for (let ix = 0; ix < nx; ix += 1) {
        options.signal?.throwIfAborted();
        const p = [min[0] + ix * spacing, y, min[2] + iz * spacing];
        const panorama = panoramaFromGaussians(inGrid, p, {
          width: options.width ?? 32,
          minDistance: options.minDistance ?? 0.35,
        });
        probes.push({ p, sh: Array.from(shFromPanorama(panorama)) });
        options.onProgress?.(probes.length, total);
        if (performance.now() - slice > 30) {
          await new Promise((resolve) => setTimeout(resolve, 0));
          slice = performance.now();
        }
      }
  return {
    version: 1,
    ...(options.frame ? { frame: [...options.frame] } : {}),
    spacing,
    bounds: {
      min: [min[0], layerYs[0], min[2]],
      max: [min[0] + (nx - 1) * spacing, layerYs[layerYs.length - 1], min[2] + (nz - 1) * spacing],
    },
    layerYs,
    dims: { nx, nz },
    probes,
  };
}

/**
 * Finite numbers of a set length, or a `RangeError` naming where they were.
 *
 * @param path Where they are in the file.
 * @param value The value.
 * @param length How many.
 * @returns The numbers.
 */
function finiteList(path: string, value: unknown, length: number): number[] {
  if (
    !Array.isArray(value) ||
    value.length !== length ||
    value.some((v) => typeof v !== 'number' || !Number.isFinite(v))
  )
    throw new RangeError(`${path} must be ${String(length)} finite numbers`);
  return value as number[];
}

/**
 * Check a grid as its file holds it, and return it in its plain form (unknown fields dropped).
 *
 * @param value The parsed file.
 * @returns The grid.
 * @throws {RangeError} Naming the first field out of place.
 */
function checkLightProbeGrid(value: unknown): LightProbeGridData {
  if (typeof value !== 'object' || value === null)
    throw new RangeError('a light probe grid is an object');
  const v = value as Record<string, unknown>;
  if (v.version !== undefined && v.version !== 1) throw new RangeError('version must be 1');
  const frame = v.frame === undefined ? undefined : finiteList('frame', v.frame, 16);
  if (typeof v.spacing !== 'number' || !(v.spacing > 0) || !Number.isFinite(v.spacing))
    throw new RangeError('spacing must be a finite number above 0');
  if (typeof v.bounds !== 'object' || v.bounds === null)
    throw new RangeError('bounds must be an object');
  const bounds = v.bounds as Record<string, unknown>;
  const min = finiteList('bounds.min', bounds.min, 3);
  const max = finiteList('bounds.max', bounds.max, 3);
  if (!Array.isArray(v.layerYs) || v.layerYs.length === 0)
    throw new RangeError('layerYs must hold at least one height');
  const layerYs = finiteList('layerYs', v.layerYs, v.layerYs.length);
  if (typeof v.dims !== 'object' || v.dims === null)
    throw new RangeError('dims must be whole nx and nz of 1 or more');
  const dims = v.dims as Record<string, unknown>;
  if (
    !Number.isInteger(dims.nx) ||
    !Number.isInteger(dims.nz) ||
    (dims.nx as number) < 1 ||
    (dims.nz as number) < 1
  )
    throw new RangeError('dims must be whole nx and nz of 1 or more');
  const nx = dims.nx as number;
  const nz = dims.nz as number;
  const total = nx * nz * layerYs.length;
  if (total > MAX_LIGHT_PROBES)
    throw new RangeError(`${String(total)} probes; at most ${String(MAX_LIGHT_PROBES)}`);
  if (!Array.isArray(v.probes) || v.probes.length !== total)
    throw new RangeError(
      `probes must hold ${String(total)} probes (nx x nz x layers), not ${String(Array.isArray(v.probes) ? v.probes.length : 0)}`,
    );
  const probes = v.probes.map((probe: unknown, i: number) => {
    const path = `probes[${String(i)}]`;
    if (typeof probe !== 'object' || probe === null)
      throw new RangeError(`${path} must be an object`);
    const p = probe as Record<string, unknown>;
    const sh = finiteList(`${path}.sh`, p.sh, 27);
    return p.p === undefined ? { sh } : { p: finiteList(`${path}.p`, p.p, 3), sh };
  });
  return {
    ...(v.version === 1 ? { version: 1 as const } : {}),
    ...(frame ? { frame } : {}),
    spacing: v.spacing,
    bounds: { min, max },
    layerYs,
    dims: { nx, nz },
    probes,
  };
}

/**
 * Read a `.probes.json` file: one the bake editor wrote, or the proof-of-concept app's.
 *
 * @param json The file's text (a string), or its parsed value.
 * @returns The grid.
 * @throws {RangeError} When it is not a light probe grid, naming the first field out of place.
 *
 * @example
 * ```ts
 * import { createLightProbeGrid, readLightProbeGrid } from 'gameable/splat';
 *
 * const grid = readLightProbeGrid(await (await fetch('assets/basement.probes.json')).text());
 * const light = createLightProbeGrid(grid).sample(0, 1.2, 0, new Float32Array(27));
 * ```
 */
export function readLightProbeGrid(json: unknown): LightProbeGridData {
  let value: unknown = json;
  if (typeof json === 'string') {
    try {
      value = JSON.parse(json);
    } catch (cause) {
      throw new RangeError(`not JSON: ${String(cause)}`, { cause });
    }
  }
  return checkLightProbeGrid(value);
}

/**
 * Write a `.probes.json` file. Coefficients keep five significant digits.
 *
 * @param grid The grid, checked as {@link readLightProbeGrid} checks it.
 * @returns The file's text.
 * @throws {RangeError} When the grid is out of place.
 */
export function writeLightProbeGrid(grid: LightProbeGridData): string {
  // Plain arrays first: a typed array's JSON is an object of numbered keys.
  const checked = checkLightProbeGrid({
    ...grid,
    probes: grid.probes.map((probe) => ({
      ...(probe.p ? { p: [...probe.p] } : {}),
      sh: Array.from(probe.sh),
    })),
  });
  const short = (v: number): number => Number(v.toPrecision(5));
  return `${JSON.stringify({
    ...checked,
    version: 1,
    probes: checked.probes.map((probe) => ({
      ...(probe.p ? { p: probe.p.map(short) } : {}),
      sh: Array.from(probe.sh, short),
    })),
  })}\n`;
}

/** Where `createSplatObject` keeps an object's grid. */
const PROBES_KEY = 'gameableLightProbes';

/**
 * The light probe grid a splat object came with (its `assets.json` entry's `lightProbes`), or
 * null.
 *
 * @param object A splat object.
 * @returns The grid, or null when it has none.
 *
 * @example
 * ```ts
 * import { lightProbesOf } from 'gameable/splat';
 *
 * const place = engine.get('splat').add(engine.assets.get('basement'));
 * const probes = lightProbesOf(place);
 * ```
 */
export function lightProbesOf(object: {
  userData: Record<string, unknown>;
}): LightProbeGridData | null {
  const grid = object.userData[PROBES_KEY];
  return typeof grid === 'object' && grid !== null ? (grid as LightProbeGridData) : null;
}

/**
 * Keep a light probe grid on a splat object, for {@link lightProbesOf}.
 *
 * @param object A splat object.
 * @param grid The grid, or null for none.
 */
export function setLightProbesOf(
  object: { userData: Record<string, unknown> },
  grid: LightProbeGridData | null,
): void {
  object.userData[PROBES_KEY] = grid ?? undefined;
}
