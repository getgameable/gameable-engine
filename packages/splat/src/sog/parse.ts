/**
 * A SOG to the engine's splat asset: the `.sog` zip, or a folder's `meta.json` and its images by URL.
 */
import { gameUrl } from '@gameable/assets';
import type { BufferGeometry } from 'three/webgpu';
import { createGaussianSplatGeometry } from 'three/addons/utils/GaussianSplatUtils.js';

import {
  decodeImageRGBA,
  decodeSogRange,
  prepareSogTables,
  type SogImage,
  type SogImages,
  type SogMeta,
  type SogTables,
} from './decode.js';
import { decodeWebpLossless } from './webp.js';
import type { SogWorkerPool } from './worker.js';
import { readZip } from './zip.js';

/** Decodes one image file to exact RGBA texels. */
export type SogImageDecoder = (bytes: Uint8Array, name: string) => Promise<SogImage>;

/** Options for {@link decodeSog}. */
export interface DecodeSogOptions {
  /** Highest spherical-harmonics band to keep, 0 to 3. Defaults to 3 (all the file has). */
  readonly maxShDegree?: number;
  /**
   * How images become texels. Defaults to a pool of workers when the platform has them (each
   * decodes through WebGL2: exact bytes), else the same decode on this thread. Tests pass their own.
   */
  readonly decodeImage?: SogImageDecoder;
}

/** Where a SOG decode spent its time, in milliseconds (on `geometry.userData.sogTimings`). */
export interface SogTimings {
  /** Opening the zip (and inflating what is deflated). */
  unzip?: number;
  /** Reading and decoding the images, in parallel. */
  images?: number;
  /** Building the codebook and centroid tables. */
  tables?: number;
  /** Decoding every gaussian. */
  decode?: number;
  /** Three's geometry: bounds over every centre. */
  geometry?: number;
}

/** The bytes of one file of a SOG, by its name in `meta.json`. */
export type SogFileReader = (name: string) => Promise<Uint8Array>;

/** Every image file a meta names, and the role it plays. */
export interface SogFileList {
  /** File names in decode order. */
  readonly names: readonly string[];
  /** Role to file name. */
  readonly roles: {
    readonly meansL: string;
    readonly meansU: string;
    readonly quats: string;
    readonly scales: string;
    readonly sh0: string;
    readonly centroids?: string;
    readonly labels?: string;
  };
}

/**
 * The image files a SOG's `meta.json` names.
 *
 * @param meta The meta.
 * @param maxShDegree Highest band wanted: 0 leaves the `shN` images out.
 * @returns The names and their roles.
 * @throws {Error} When a required file list is missing or short.
 */
export function sogFiles(meta: SogMeta, maxShDegree = 3): SogFileList {
  const pick = (files: readonly string[] | undefined, index: number, what: string): string => {
    const name = files?.[index];
    if (name === undefined) throw new Error(`@gameable/splat: SOG meta.json names no ${what} file`);
    return name;
  };
  const roles = {
    meansL: pick(meta.means.files, 0, 'means_l'),
    meansU: pick(meta.means.files, 1, 'means_u'),
    quats: pick(meta.quats.files, 0, 'quats'),
    scales: pick(meta.scales.files, 0, 'scales'),
    sh0: pick(meta.sh0.files, 0, 'sh0'),
    ...(meta.shN !== undefined && maxShDegree > 0
      ? {
          centroids: pick(meta.shN.files, 0, 'shN_centroids'),
          labels: pick(meta.shN.files, 1, 'shN_labels'),
        }
      : {}),
  };
  const names = [roles.meansL, roles.meansU, roles.quats, roles.scales, roles.sh0];
  if (roles.centroids !== undefined && roles.labels !== undefined) {
    names.push(roles.centroids, roles.labels);
  }
  return { names, roles };
}

/** The pool shared by every decode on this page, started on first use. */
let sharedPool: Promise<SogWorkerPool | null> | undefined;

/**
 * The page's decode pool, or null where workers or WebGL2 in workers are missing.
 *
 * @returns The pool, or null.
 */
async function createSharedPool(): Promise<SogWorkerPool | null> {
  if (typeof Worker === 'undefined') return null;
  try {
    const { SogWorkerPool: Pool } = await import('./worker.js');
    return new Pool();
  } catch {
    return null;
  }
}

/**
 * The default image decoder: the shared worker pool, else this thread.
 *
 * @returns A decoder.
 */
async function defaultImageDecoder(): Promise<SogImageDecoder> {
  const pool = await (sharedPool ??= createSharedPool());
  if (pool !== null) {
    return async (bytes) => {
      try {
        return await pool.decodeImage(bytes);
      } catch (workerError) {
        // Worker failures and worker-side decoder errors both allow a retry on this thread.
        try {
          return await decodeImageRGBA(bytes, mainThreadGl, decodeWebpLossless);
        } catch (fallbackError) {
          const message =
            fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
          throw new AggregateError([workerError, fallbackError], message, { cause: fallbackError });
        }
      }
    };
  }
  return async (bytes) => decodeImageRGBA(bytes, mainThreadGl, decodeWebpLossless);
}

/** This thread's WebGL2 context for image decodes, made on first use. */
const mainThreadGl: { gl?: WebGL2RenderingContext | null } = {};

/**
 * Read a SOG's images and build its decode tables.
 *
 * @param meta The parsed `meta.json`.
 * @param read Reads one file by name.
 * @param options Bands, image decoder.
 * @param timings Filled with where the time went, when given.
 * @returns The tables.
 */
export async function decodeSogTables(
  meta: SogMeta,
  read: SogFileReader,
  options: DecodeSogOptions = {},
  timings?: SogTimings,
): Promise<SogTables> {
  const started = performance.now();
  const maxShDegree = options.maxShDegree ?? 3;
  const { roles } = sogFiles(meta, maxShDegree);
  const decodeImage = options.decodeImage ?? (await defaultImageDecoder());
  const image = async (name: string | undefined): Promise<SogImage | undefined> =>
    name === undefined ? undefined : decodeImage(await read(name), name);
  const [meansL, meansU, quats, scales, sh0, centroids, labels] = await Promise.all([
    image(roles.meansL),
    image(roles.meansU),
    image(roles.quats),
    image(roles.scales),
    image(roles.sh0),
    image(roles.centroids),
    image(roles.labels),
  ]);
  const images: SogImages = {
    meansL: meansL as SogImage,
    meansU: meansU as SogImage,
    quats: quats as SogImage,
    scales: scales as SogImage,
    sh0: sh0 as SogImage,
    centroids,
    labels,
  };
  const decoded = performance.now();
  const tables = prepareSogTables(meta, images, maxShDegree);
  if (timings !== undefined) {
    timings.images = decoded - started;
    timings.tables = performance.now() - decoded;
  }
  return tables;
}

/**
 * Every gaussian of a SOG as the geometry three's `GaussianSplat` takes (what `parseSplat` returns
 * for the other formats).
 *
 * @param tables From {@link decodeSogTables}.
 * @param timings Filled with where the time went, when given; also kept on `userData.sogTimings`.
 * @returns `position`, `covariance`, `color` and `sphericalHarmonics1..3` as the file has them.
 */
export function sogGeometry(tables: SogTables, timings: SogTimings = {}): BufferGeometry {
  const started = performance.now();
  const count = tables.count;
  const centers = new Float32Array(count * 3);
  const covariances = new Float32Array(count * 6);
  const colors = new Uint8Array(count * 4);
  const sh1 = tables.shDegree >= 1 ? new Uint32Array(count * 3) : null;
  const sh2 = tables.shDegree >= 2 ? new Uint32Array(count * 4) : null;
  const sh3 = tables.shDegree >= 3 ? new Uint32Array(count * 6) : null;
  decodeSogRange(
    tables,
    0,
    count,
    {
      center: centers,
      centerStride: 3,
      covA: covariances,
      covAStride: 6,
      covB: covariances,
      covBStride: 6,
      covBOffset: 4,
      color: new Uint32Array(colors.buffer),
      sh1,
      sh2,
      sh3,
    },
    0,
  );
  const decoded = performance.now();
  const bands: Record<string, Uint32Array> = {};
  if (sh1 !== null) bands.sh1 = sh1;
  if (sh2 !== null) bands.sh2 = sh2;
  if (sh3 !== null) bands.sh3 = sh3;
  const geometry = createGaussianSplatGeometry(centers, covariances, colors, bands);
  timings.decode = decoded - started;
  timings.geometry = performance.now() - decoded;
  geometry.userData.sogTimings = timings;
  // A SOG's colours are what its trainer saw (photographs: sRGB), and its own viewer draws them
  // as they are; createSplatObject reads this and decodes them per gaussian (the fork's 'srgb').
  geometry.userData.colorSpace = 'srgb';
  return geometry;
}

/**
 * Parse `meta.json` bytes.
 *
 * @param bytes The file.
 * @returns The meta.
 * @throws {Error} When it is not JSON or not a SOG meta.
 */
export function parseSogMeta(bytes: Uint8Array): SogMeta {
  const meta = JSON.parse(new TextDecoder().decode(bytes)) as SogMeta;
  if (typeof meta.count !== 'number' || typeof meta.means !== 'object') {
    throw new Error('@gameable/splat: meta.json is not a SOG meta (no count, no means)');
  }
  return meta;
}

/**
 * Decode a `.sog` (a zip of `meta.json` and webp images) into a geometry.
 *
 * @param bytes The zip.
 * @param options Bands, image decoder.
 * @returns The geometry, its meta and its tables' degree.
 * @throws {Error} When the zip holds no `meta.json`.
 */
export async function decodeSogZip(
  bytes: Uint8Array,
  options: DecodeSogOptions = {},
): Promise<{ geometry: BufferGeometry; meta: SogMeta; shDegree: number }> {
  const started = performance.now();
  const files = await readZip(bytes);
  const timings: SogTimings = { unzip: performance.now() - started };
  // A zip may hold the SOG at its top or inside one folder.
  let prefix = '';
  if (!files.has('meta.json')) {
    const nested = [...files.keys()].find((name) => /^[^/]+\/meta\.json$/.test(name));
    if (nested === undefined) throw new Error('@gameable/splat: this zip holds no meta.json');
    prefix = nested.slice(0, nested.length - 'meta.json'.length);
  }
  const meta = parseSogMeta(files.get(`${prefix}meta.json`) as Uint8Array);
  const tables = await decodeSogTables(
    meta,
    (name) => {
      const file = files.get(prefix + name);
      return file === undefined
        ? Promise.reject(new Error(`@gameable/splat: the zip has no ${name}`))
        : Promise.resolve(file);
    },
    options,
    timings,
  );
  return { geometry: sogGeometry(tables, timings), meta, shDegree: tables.shDegree };
}

/**
 * Fetch a SOG folder (its `meta.json` by URL; the images next to it) and decode it.
 *
 * @param metaUrl The folder's `meta.json`.
 * @param options Bands, image decoder, fetch, abort signal.
 * @returns The geometry, its meta and its degree.
 */
export async function decodeSogFolder(
  metaUrl: string,
  options: DecodeSogOptions & {
    readonly fetch?: typeof globalThis.fetch;
    readonly signal?: AbortSignal;
  } = {},
): Promise<{ geometry: BufferGeometry; meta: SogMeta; shDegree: number }> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const get = async (url: string): Promise<Uint8Array> => {
    const response = await doFetch(url, { signal: options.signal });
    if (!response.ok) {
      throw new Error(`@gameable/splat: fetch ${url} failed: ${String(response.status)}`);
    }
    return new Uint8Array(await response.arrayBuffer());
  };
  const base = new URL(
    gameUrl(metaUrl),
    typeof location !== 'undefined' ? location.href : 'http://localhost/',
  );
  const meta = parseSogMeta(await get(base.href));
  const timings: SogTimings = {};
  const tables = await decodeSogTables(
    meta,
    (name) => get(new URL(name, base).href),
    options,
    timings,
  );
  return { geometry: sogGeometry(tables, timings), meta, shDegree: tables.shDegree };
}
