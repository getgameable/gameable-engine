/**
 * The static path: a splat file on disk becomes a `GaussianSplat` in the scene.
 *
 * Four container formats, all decoded by three's own addon loaders into the same
 * `BufferGeometry`, plus the glTF `KHR_gaussian_splatting` extension, plus SOG (SuperSplat's
 * compressed format: a `.sog` zip, or a folder's `meta.json` and its images; `src/sog/`). The default uses upstream rendering; optional
 * relighting selects the maintained fork with the same loading and sort lifecycle.
 */
import { gameUrl } from '@gameable/assets';
import type { BufferGeometry, Sphere } from 'three/webgpu';
import { GaussianSplat } from 'three/addons/objects/GaussianSplat.js';
import { GaussianSplatPLYLoader } from 'three/addons/loaders/GaussianSplatPLYLoader.js';
import { GLTFGaussianSplatLoaderExtension } from 'three/addons/loaders/GLTFGaussianSplatLoaderExtension.js';
import { KSPLATLoader } from 'three/addons/loaders/KSPLATLoader.js';
import { SPLATLoader } from 'three/addons/loaders/SPLATLoader.js';
import { SPZLoader } from 'three/addons/loaders/SPZLoader.js';
import { getSphericalHarmonicsDegree } from 'three/addons/utils/GaussianSplatUtils.js';

import {
  AnimatedGaussianSplat,
  type SplatEnvironmentLighting,
} from './three-fork/AnimatedGaussianSplat.js';

import { initCountingSortPatch } from './sortPatch.js';

import {
  BakedLightingError,
  bakedLightingMismatch,
  type SplatBakedLighting,
} from './bakedLighting.js';
import { setLightProbesOf, type LightProbeGridData } from './lightProbeGrid.js';
import { setShadowSourcesOf, type SplatShadowSource } from './shadowSources.js';

import { SPLAT_RENDER_ORDER } from './AnimatedSplat.js';

import { parseFloatPly } from './floatPly.js';
import { decodeSogFolder, decodeSogZip, parseSogMeta, type SogImageDecoder } from './sog/parse.js';
import { isZip, listZip } from './sog/zip.js';

/** Container formats {@link loadSplat} understands. */
export type SplatFormat = 'spz' | 'ply' | 'splat' | 'ksplat' | 'sog';

/**
 * What {@link sniffSplatFormat} can recognise: every {@link SplatFormat}, plus `'ssog'`, a streaming
 * place (`lod-meta.json` and SOG tiles), which is not one geometry and opens with `loadSplatPlace`.
 */
export type SplatFileFormat = SplatFormat | 'ssog';

/** `SplatFormat`, or `'auto'` to sniff. */
export type SplatFormatOption = SplatFormat | 'auto';

/** A decoded splat file. */
export interface SplatAsset {
  /** Geometry with `position` (f32x3), `covariance` (f32x6), `color` (u8x4) and optional SH. */
  readonly geometry: BufferGeometry;
  /** Gaussians in the file. */
  readonly count: number;
  /** Spherical-harmonics degree, 0 to 3. Degree 0 is flat colour. */
  readonly shDegree: number;
  /** Bounds of the centres, in the file's own coordinate system. */
  readonly boundingSphere: Sphere;
  /** Which decoder ran. */
  readonly format: SplatFormat;
  /** Where it came from. */
  readonly url: string;
  /**
   * Its baked lighting, checked against it: what the splat module read from the entry's
   * `bakedLighting` file. `createSplatObject` draws it.
   */
  readonly bakedLighting?: SplatBakedLighting;
  /**
   * Where the shadows on it fall from: what the splat module read from the entry's
   * `shadowSources` file, in its object space. `createSplatObject` keeps them on the object
   * (`shadowSourcesOf`).
   */
  readonly shadowSources?: readonly SplatShadowSource[];
  /**
   * The light at each place in it: what the splat module read from the entry's `lightProbes`
   * file. `createSplatObject` keeps it on the object (`lightProbesOf`).
   */
  readonly lightProbes?: LightProbeGridData;
}

/** Options accepted by {@link loadSplat}. */
export interface LoadSplatOptions {
  /** Force a decoder instead of sniffing. Defaults to `'auto'`. */
  readonly format?: SplatFormatOption;
  /** Aborts the fetch. The decode itself is synchronous and is not interruptible. */
  readonly signal?: AbortSignal;
  /** Replaces `globalThis.fetch`, for tests and for an asset-manager transport. */
  readonly fetch?: typeof globalThis.fetch;
  /** Highest spherical-harmonics band a SOG keeps, 0 to 3 (default 3, all the file has). */
  readonly maxShDegree?: number;
}

/** Options accepted by {@link createSplatObject}. */
export interface CreateSplatObjectOptions {
  /** Opt into diffuse lighting; omitted keeps the native, unlit splat path. */
  readonly environmentLighting?: SplatEnvironmentLighting;
  /**
   * Re-sort in `onBeforeRender` when the camera turns far enough. Defaults to `true`. Turn it
   * off only if you drive `updateSort` yourself.
   */
  readonly autoSort?: boolean;
  /** Draw order. Defaults to {@link SPLAT_RENDER_ORDER}. */
  readonly renderOrder?: number;
  /**
   * What the file's colour bytes mean. `'srgb'` (the default) is what nearly every splat holds:
   * trained against photographs read as they are stored, blending sRGB values. It draws through
   * the fork (`AnimatedGaussianSplat`) in the sRGB pass (`gameable/core`'s `attachSrgbPass`,
   * which the engine attaches; without one it draws nothing and warns once). `'linear'` is for a
   * splat trained in linear light: three's own `GaussianSplat`, in the app's pass. The choice
   * marks the asset's geometry (`userData.colorSpace`), so every object made from it agrees; a
   * SOG asset's geometry says `'srgb'` when decoded. Inside the engine, where the splats add up
   * is `createEngine`'s `renderer.splatBlend` (the layer, the pass, or linear light).
   */
  readonly colorSpace?: 'linear' | 'srgb';
  /**
   * Make it the maintained fork, which can receive shadows (`setShadowReceiver`); it draws
   * exactly as three's own until one is switched on. Defaults to false here; the splat
   * service's `add` passes true.
   */
  readonly receiveShadows?: boolean;
  /**
   * A baked lighting to draw (`readBakedLighting`), or null for none. Defaults to the asset's
   * own (`asset.bakedLighting`). Makes it the fork. Throws `BakedLightingError` when the bake
   * was made for another splat.
   */
  readonly bakedLighting?: SplatBakedLighting | null;
}

/** A splat file that could not be decoded. */
export class SplatLoadError extends Error {
  /** The URL that failed. */
  readonly url: string;

  /**
   * Build a splat load error.
   *
   * @param url The URL that failed.
   * @param message What went wrong.
   * @param options Standard `Error` options, used to keep the cause.
   */
  constructor(url: string, message: string, options?: ErrorOptions) {
    super(`@gameable/splat: ${message} (${url})`, options);
    this.name = 'SplatLoadError';
    this.url = url;
  }
}

/** `.spz` v4 magic, `"NGSP"` read as a little-endian u32. */
const SPZ_MAGIC = 0x5053474e;

/** Bytes per row in the fixed-width `.splat` format. */
const SPLAT_ROW_BYTES = 32;

/** Extension to format, for the cheap half of the sniff. */
const BY_EXTENSION: Readonly<Record<string, SplatFileFormat>> = {
  spz: 'spz',
  ply: 'ply',
  splat: 'splat',
  ksplat: 'ksplat',
  sog: 'sog',
  ssog: 'ssog',
};

/**
 * What a zip holds: a SOG (`meta.json` at its top or in one folder) or a streaming place
 * (`lod-meta.json` at its top). Reads the central directory when the bytes are the whole file,
 * else the first entry's local header.
 *
 * @param bytes The file, or its first bytes.
 * @returns The kind, or undefined when neither.
 */
function zipKind(bytes: Uint8Array): 'sog' | 'ssog' | undefined {
  let names: string[];
  try {
    names = listZip(bytes).map((entry) => entry.name);
  } catch {
    // Only the head: the first entry's name sits at offset 30 of its local header.
    if (bytes.length < 30) return undefined;
    const length = bytes[26] | (bytes[27] << 8);
    names = [new TextDecoder().decode(bytes.subarray(30, Math.min(bytes.length, 30 + length)))];
  }
  if (names.includes('lod-meta.json')) return 'ssog';
  if (names.some((name) => name === 'meta.json' || /^[^/]+\/meta\.json$/.test(name))) return 'sog';
  return undefined;
}

/**
 * What a JSON file is: a SOG's `meta.json` or a streaming place's `lod-meta.json`.
 *
 * @param bytes The file, or its first bytes.
 * @returns The kind, or undefined.
 */
function jsonKind(bytes: Uint8Array): 'sog' | 'ssog' | undefined {
  let i = 0;
  while (
    i < bytes.length &&
    (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09)
  )
    i += 1;
  if (bytes[i] !== 0x7b) return undefined;
  const text = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 4096)));
  if (/"lodLevels"\s*:/.test(text) || /"filenames"\s*:/.test(text)) return 'ssog';
  if (/"means"\s*:/.test(text)) return 'sog';
  return undefined;
}

/**
 * Guess the container format from the URL and the first bytes.
 *
 * The extension wins when it is one we know, because `.ksplat` has no magic number and
 * `.splat` has no header at all. Content sniffing is the fallback, and it can only recognise
 * the formats that are self-describing: SPZ (gzip, or `NGSP` for v4), PLY (`ply\n`), a SOG (a
 * zip holding `meta.json`, or that `meta.json` itself) and a streaming place, `'ssog'` (a zip
 * with `lod-meta.json` at its top, or that `lod-meta.json`). A zip is told apart by its central
 * directory when `bytes` is the whole file, else by its first entry's name.
 *
 * @param url The URL the bytes came from. Query and hash are ignored.
 * @param bytes At least the first 8 bytes of the file (the whole file tells zips apart best).
 * @returns The format.
 * @throws {SplatLoadError} When neither the extension nor the content identifies it.
 *
 * @example
 * ```ts
 * import { sniffSplatFormat } from 'gameable/splat';
 *
 * sniffSplatFormat('models/arena.spz', new Uint8Array(8)); // 'spz'
 * sniffSplatFormat('/places/room.sog', new Uint8Array(8)); // 'sog'
 * ```
 */
export function sniffSplatFormat(url: string, bytes: Uint8Array): SplatFileFormat {
  const path = url.split(/[?#]/, 1)[0] ?? url;
  const extension = /\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase();
  const byExtension = extension === undefined ? undefined : BY_EXTENSION[extension];
  if (byExtension !== undefined) return byExtension;
  if (/(^|\/)lod-meta\.json$/i.test(path)) return 'ssog';
  if (/(^|\/)meta\.json$/i.test(path)) return 'sog';
  if (isZip(bytes)) {
    const kind = zipKind(bytes);
    if (kind !== undefined) return kind;
  }
  const json = jsonKind(bytes);
  if (json !== undefined) return json;

  if (bytes.length >= 4) {
    // gzip: every SPZ before v4 is a gzip stream.
    if (bytes[0] === 0x1f && bytes[1] === 0x8b) return 'spz';
    // SPZ v4 is zstd inside an uncompressed header whose first word is the magic.
    const magic = bytes[0] | (bytes[1] << 8) | (bytes[2] << 16) | (bytes[3] << 24);
    if (magic >>> 0 === SPZ_MAGIC) return 'spz';
    // PLY is ASCII-headed: "ply" then CR or LF.
    if (
      bytes[0] === 0x70 &&
      bytes[1] === 0x6c &&
      bytes[2] === 0x79 &&
      (bytes[3] === 0x0a || bytes[3] === 0x0d)
    ) {
      return 'ply';
    }
  }

  throw new SplatLoadError(
    url,
    `cannot tell what format this is. The extension ${
      extension === undefined
        ? 'is missing'
        : `".${extension}" is not one of spz, ply, splat, ksplat, sog, ssog`
    } and the first bytes match neither gzip/SPZ, PLY nor a SOG zip. Pass { format: 'splat' | 'ksplat' | … }`,
  );
}

/** Options accepted by {@link parseSplat}, beyond the format. */
export interface ParseSplatOptions {
  /** Highest spherical-harmonics band a SOG keeps, 0 to 3 (default 3). */
  readonly maxShDegree?: number;
  /** Fetches a SOG folder's images when the buffer is its `meta.json`. Defaults to `globalThis.fetch`. */
  readonly fetch?: typeof globalThis.fetch;
  /** Aborts those fetches. */
  readonly signal?: AbortSignal;
  /**
   * Turns a SOG's image files into exact RGBA texels. Defaults to a pool of workers decoding
   * through WebGL2; tests and hosts with their own image path pass one.
   */
  readonly decodeImage?: SogImageDecoder;
}

/**
 * Decode a buffer that has already been fetched.
 *
 * Separated from {@link loadSplat} so tests can drive every decoder from memory, and so an
 * asset pipeline that already holds the bytes does not fetch twice. A SOG is either its `.sog`
 * zip or a folder's `meta.json`, whose images are then fetched from beside `url`.
 *
 * @param buffer The file.
 * @param url Where it came from, for sniffing, a SOG folder's images and error messages.
 * @param format Decoder to use, or `'auto'`.
 * @param options SOG bands, and the fetch a SOG folder's images come through.
 * @returns The decoded asset.
 * @throws {SplatLoadError} When the file is a streaming place (`'ssog'`), which is not one geometry.
 *
 * @example
 * ```ts
 * import { parseSplat } from 'gameable/splat';
 *
 * const asset = await parseSplat(bytes, 'arena.spz');
 * console.log(asset.count, asset.shDegree);
 * ```
 */
export async function parseSplat(
  buffer: ArrayBuffer,
  url: string,
  format: SplatFormatOption = 'auto',
  options: ParseSplatOptions = {},
): Promise<SplatAsset> {
  const resolved = format === 'auto' ? sniffSplatFormat(url, new Uint8Array(buffer)) : format;
  if (resolved === 'ssog') {
    throw new SplatLoadError(
      url,
      'this is a streaming place (lod-meta.json and SOG tiles), not one splat: open it with ' +
        'loadSplatPlace',
    );
  }

  if (resolved === 'splat' && buffer.byteLength % SPLAT_ROW_BYTES !== 0) {
    throw new SplatLoadError(
      url,
      `a .splat file is a whole number of ${String(SPLAT_ROW_BYTES)}-byte rows, but this is ` +
        `${String(buffer.byteLength)} bytes`,
    );
  }

  let geometry: BufferGeometry | undefined;
  try {
    switch (resolved) {
      case 'spz':
        // SPZ v4 is zstd and decodes asynchronously; v1-3 returns synchronously.
        geometry = await new SPZLoader().parse(buffer);
        break;
      case 'ply':
        // a block of floats (what a trained splat is) read straight; any other PLY by three's reader
        geometry = (await parseFloatPly(buffer)) ?? new GaussianSplatPLYLoader().parse(buffer);
        break;
      case 'splat':
        geometry = new SPLATLoader().parse(buffer);
        break;
      case 'ksplat':
        geometry = new KSPLATLoader().parse(buffer);
        break;
      case 'sog': {
        const bytes = new Uint8Array(buffer);
        geometry = isZip(bytes)
          ? (
              await decodeSogZip(bytes, {
                maxShDegree: options.maxShDegree,
                decodeImage: options.decodeImage,
              })
            ).geometry
          : (
              await decodeSogFolder(url, {
                maxShDegree: options.maxShDegree,
                decodeImage: options.decodeImage,
                signal: options.signal,
                // The meta is already here; only the images are fetched.
                fetch: metaFirst(bytes, url, options.fetch ?? globalThis.fetch),
              })
            ).geometry;
        break;
      }
    }
  } catch (cause) {
    throw new SplatLoadError(url, `the ${resolved} decoder rejected this file`, { cause });
  }

  // `getAttribute` is typed as total but is not: a decoder that produced nothing returns
  // undefined here, and the count below would then be the real failure site.
  const position = geometry?.getAttribute('position') as { count: number } | undefined;
  if (geometry === undefined || position === undefined) {
    throw new SplatLoadError(url, `the ${resolved} decoder produced no splats`);
  }

  if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
  const boundingSphere = geometry.boundingSphere;
  if (boundingSphere === null) {
    throw new SplatLoadError(url, 'the decoded geometry has no computable bounding sphere');
  }

  return {
    geometry,
    count: position.count,
    shDegree: getSphericalHarmonicsDegree(geometry),
    boundingSphere,
    format: resolved,
    url,
  };
}

/**
 * Fetch and decode a splat file.
 *
 * @param url SPZ, PLY, SPLAT, KSPLAT, a `.sog` or a SOG folder's `meta.json`.
 * @param options Format override, abort signal, custom `fetch`.
 * @returns The decoded asset.
 * @throws {SplatLoadError} On a non-2xx response, an unrecognised format or a decoder failure.
 *
 * @example
 * ```ts
 * import { createSplatObject, loadSplat } from 'gameable/splat';
 *
 * const asset = await loadSplat('models/arena.spz');
 * attachSrgbPass(renderer, scene); // from gameable/core: sRGB splats draw in its pass
 * scene.add(createSplatObject(asset));
 * ```
 */
export async function loadSplat(url: string, options: LoadSplatOptions = {}): Promise<SplatAsset> {
  url = gameUrl(url);
  const doFetch = options.fetch ?? globalThis.fetch;
  const response = await doFetch(url, { signal: options.signal });
  if (!response.ok) {
    throw new SplatLoadError(
      url,
      `fetch failed: ${String(response.status)} ${response.statusText}`,
    );
  }
  const buffer = await response.arrayBuffer();
  return parseSplat(buffer, url, options.format ?? 'auto', {
    maxShDegree: options.maxShDegree,
    fetch: options.fetch,
    signal: options.signal,
  });
}

/**
 * A fetch that answers the SOG folder's own `meta.json` from bytes already in hand.
 *
 * @param meta The meta's bytes.
 * @param metaUrl Its URL.
 * @param doFetch The fetch for everything else.
 * @returns The wrapped fetch.
 */
function metaFirst(
  meta: Uint8Array,
  metaUrl: string,
  doFetch: typeof globalThis.fetch,
): typeof globalThis.fetch {
  parseSogMeta(meta);
  const base = typeof location !== 'undefined' ? location.href : 'http://localhost/';
  const own = new URL(metaUrl, base).href;
  return (input, init) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (new URL(target, base).href === own) {
      return Promise.resolve(new Response(meta as Uint8Array<ArrayBuffer>));
    }
    return doFetch(input, init);
  };
}

/**
 * Turn a decoded asset into a scene object.
 *
 * Uses three's own `GaussianSplat` unless lighting or shadows are asked for; then the maintained
 * fork, which on a real geometry takes upstream's own path (the same one-time repack) and only
 * adds the switches.
 *
 * @param asset A decoded asset.
 * @param options Sort behaviour and draw order.
 * @returns The object, with its bounds computed and its render order set.
 *
 * @example
 * ```ts
 * attachSrgbPass(renderer, scene); // from gameable/core: sRGB splats draw in its pass
 * const splat = createSplatObject(asset, { autoSort: true });
 * splat.position.y = -1;
 * scene.add(splat);
 * ```
 */
/** Each object `createSplatObject` made, and the asset it was made from. */
const ASSETS = new WeakMap<object, SplatAsset>();

/**
 * The asset a splat object was made from (its gaussians on the CPU, its bounds), or null for one
 * `createSplatObject` did not make. What a lighting bake reads.
 *
 * @param object A splat object.
 * @returns Its asset, or null.
 *
 * @example
 * ```ts
 * import { splatAssetOf } from 'gameable/splat';
 *
 * const place = engine.get('splat').add('env.arena');
 * console.log(splatAssetOf(place)?.count);
 * ```
 */
export function splatAssetOf(object: object): SplatAsset | null {
  return ASSETS.get(object) ?? null;
}

export function createSplatObject(
  asset: SplatAsset,
  options: CreateSplatObjectOptions = {},
): GaussianSplat | AnimatedGaussianSplat {
  initCountingSortPatch();
  const colorSpace =
    options.colorSpace ??
    (asset.geometry.userData.colorSpace as 'linear' | 'srgb' | undefined) ??
    'srgb';
  asset.geometry.userData.colorSpace = colorSpace;
  const bake = options.bakedLighting === undefined ? asset.bakedLighting : options.bakedLighting;
  if (options.bakedLighting) {
    const why = bakedLightingMismatch(options.bakedLighting, asset);
    if (why !== undefined) throw new BakedLightingError(`${why} (${asset.url})`);
  }
  const splat =
    options.environmentLighting === undefined &&
    colorSpace === 'linear' &&
    options.receiveShadows !== true &&
    !bake
      ? new GaussianSplat(asset.geometry, { autoSort: options.autoSort ?? true })
      : new AnimatedGaussianSplat(asset.geometry, { autoSort: options.autoSort ?? true });
  if (splat instanceof AnimatedGaussianSplat && options.environmentLighting !== undefined)
    splat.setEnvironmentLighting(options.environmentLighting);
  if (splat instanceof AnimatedGaussianSplat && bake) splat.setBakedLighting(bake);
  splat.name = `splat:${asset.format}`;
  // Splats draw after opaque geometry, and after ordinary transparent meshes: a splat cloud
  // has no single depth to sort by, so it must not be interleaved by its object centre.
  splat.renderOrder = options.renderOrder ?? SPLAT_RENDER_ORDER;
  // Expands each splat by its own extent, unlike the geometry's centre-only sphere, and the
  // sort's depth range is built from it.
  splat.computeBoundingSphere();
  ASSETS.set(splat, asset);
  // Kept on the object for whoever runs the shadows (`shadowSourcesOf`).
  if (asset.shadowSources !== undefined) setShadowSourcesOf(splat, asset.shadowSources);
  // And the light probe grid, for whoever lights characters standing in it (`lightProbesOf`).
  if (asset.lightProbes !== undefined) setLightProbesOf(splat, asset.lightProbes);
  return splat;
}

/** The subset of `GLTFLoader` this package needs, so the loader itself is not imported. */
export interface GltfLoaderLike {
  /**
   * three's plugin hook.
   *
   * @param callback Builds the plugin from the parser.
   * @returns The loader, for chaining.
   */
  register(callback: (parser: never) => unknown): unknown;
}

/**
 * Teach a `GLTFLoader` to read `KHR_gaussian_splatting`.
 *
 * Register it before the first `load`; meshes carrying the extension then come back as
 * `GaussianSplat` nodes inside the glTF scene graph. Their render order is **not** set for
 * you, because the glTF author owns that graph — walk the result and set
 * {@link SPLAT_RENDER_ORDER} if splats are interleaving with your transparent meshes.
 *
 * @param gltfLoader The loader to extend.
 * @returns Nothing.
 *
 * @example
 * ```ts
 * import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
 * import { registerGltfSplatExtension } from 'gameable/splat';
 *
 * const loader = new GLTFLoader();
 * registerGltfSplatExtension(loader);
 * const gltf = await loader.loadAsync('models/scene.glb');
 * ```
 */
export function registerGltfSplatExtension(gltfLoader: GltfLoaderLike): void {
  gltfLoader.register((parser) => new GLTFGaussianSplatLoaderExtension(parser));
}

export { GaussianSplat, SPLAT_RENDER_ORDER };
