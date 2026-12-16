/**
 * The `splat` engine module.
 *
 * It does one thing: teach the asset registry what a `splat` entry is. Core cannot know —
 * `gameable/assets` deliberately ships only the `gltf` and `audio` loaders so that it stays
 * importable in Node — so the type arrives with the package that implements it.
 *
 * The module registers no update hook, but the splats it puts in the scene are not free per
 * frame: three drives each one from its own `onBeforeRender`. A static splat re-runs the GPU
 * counting sort whenever the view direction turns past `SORT_DIRECTION_THRESHOLD` (0.9995,
 * about 1.81 degrees) and skips the dispatch otherwise; a dynamic one re-sorts on *every* frame
 * in which its producer (`gameable/character`) called `markGaussiansChanged`, which is every
 * frame the avatar animates. One sort is one compute pass of four dispatches, because
 * `init` applies `initCountingSortPatch()`; unpatched, three would submit four.
 */
import { fetchGameFile, gameUrl } from '@gameable/assets';
import {
  pageAssetCache,
  pageView,
  requireRenderContext,
  type EngineModule,
  type HostContext,
} from '@gameable/core';

import {
  bakedLightingMismatch,
  readBakedLighting,
  type SplatBakedLighting,
} from './bakedLighting.js';
import { lightProbesOf, readLightProbeGrid, type LightProbeGridData } from './lightProbeGrid.js';
import { createMeshLightProbes, type MeshLightProbes } from './meshLightProbes.js';
import { readShadowSources, type SplatShadowSource } from './shadowSources.js';
import { initCountingSortPatch } from './sortPatch.js';
import {
  createSplatObject,
  loadSplat,
  parseSplat,
  type SplatAsset,
  type CreateSplatObjectOptions,
} from './static.js';

/** Options accepted by {@link splat}. */
export interface SplatModuleOptions {
  /**
   * Force a decoder for every `splat` asset instead of sniffing each one. Leave unset unless
   * your assets are served from URLs with no useful extension.
   */
  readonly format?: SplatAsset['format'];
  /**
   * Light the scene's triangle meshes from the light probe grid of each place added (its
   * `assets.json` entry's `lightProbes`): inside a grid a mesh takes the capture's light in place
   * of the scene's sky and fill. Defaults to true.
   */
  readonly meshLightProbes?: boolean;
}

/**
 * One `.splat` row (32 bytes) that draws nothing: a speck, fully transparent, a kilometre under the floor. The proxy
 * view's stand-in for every splat asset.
 *
 * @returns The row's bytes.
 */
function proxySplatRow(): ArrayBuffer {
  const row = new ArrayBuffer(32);
  const view = new DataView(row);
  view.setFloat32(4, -1000, true); // position y; x and z stay 0
  for (let i = 12; i < 24; i += 4) view.setFloat32(i, 0.001, true); // scale
  // colour RGBA at 24..27: alpha 0. Rotation at 28..31: the identity quaternion, w first, bytes centred on 128.
  view.setUint8(28, 255);
  view.setUint8(29, 128);
  view.setUint8(30, 128);
  view.setUint8(31, 128);
  return row;
}
/**
 * Fetch and read a `.light.bin`. A bake that cannot be had is not worth losing the splat over:
 * the error comes back, for a warning, and the splat is drawn unbaked.
 *
 * @param url The file.
 * @param signal Aborts the fetch.
 * @param fetchFile Retrying transport supplied by the registry.
 * @returns The bake, or why not.
 */
async function fetchBake(
  url: string,
  signal?: AbortSignal,
  fetchFile = fetchGameFile,
): Promise<SplatBakedLighting | Error> {
  try {
    const response = await fetchFile(url, { signal });
    if (!response.ok) {
      return new Error(`fetching ${url} failed: ${String(response.status)} ${response.statusText}`);
    }
    return readBakedLighting(new Uint8Array(await response.arrayBuffer()));
  } catch (cause) {
    if (signal?.aborted === true) throw cause;
    return cause instanceof Error ? cause : new Error(String(cause));
  }
}

/**
 * Fetch and read a `.shadows.json`. As with a bake, a file that cannot be had costs the shadow
 * sources, not the splat: the error comes back, for a warning.
 *
 * @param url The file.
 * @param signal Aborts the fetch.
 * @param fetchFile Retrying transport supplied by the registry.
 * @returns The sources, or why not.
 */
async function fetchShadowSources(
  url: string,
  signal?: AbortSignal,
  fetchFile = fetchGameFile,
): Promise<readonly SplatShadowSource[] | Error> {
  try {
    const response = await fetchFile(url, { signal });
    if (!response.ok) {
      return new Error(`fetching ${url} failed: ${String(response.status)} ${response.statusText}`);
    }
    return readShadowSources(await response.text()).sources;
  } catch (cause) {
    if (signal?.aborted === true) throw cause;
    return cause instanceof Error ? cause : new Error(String(cause));
  }
}

/**
 * Fetch and read a `.probes.json`. A grid that cannot be had costs the characters' place light,
 * not the splat: the error comes back, for a warning.
 *
 * @param url The file.
 * @param signal Aborts the fetch.
 * @param fetchFile Retrying transport supplied by the registry.
 * @returns The grid, or why not.
 */
async function fetchLightProbes(
  url: string,
  signal?: AbortSignal,
  fetchFile = fetchGameFile,
): Promise<LightProbeGridData | Error> {
  try {
    const response = await fetchFile(url, { signal });
    if (!response.ok) {
      return new Error(`fetching ${url} failed: ${String(response.status)} ${response.statusText}`);
    }
    return readLightProbeGrid(await response.text());
  } catch (cause) {
    if (signal?.aborted === true) throw cause;
    return cause instanceof Error ? cause : new Error(String(cause));
  }
}

/** What `engine.get('splat')` returns. */
export interface SplatService {
  /**
   * Every splat asset loaded through the registry, by asset id.
   *
   * Assets are cached by the registry, so this is a view of it, not a second cache.
   */
  readonly loaded: ReadonlyMap<string, SplatAsset>;

  /**
   * Every object `add` has put in the scene, in order (an object removed from the scene stays
   * listed; its `parent` is null). The character bridge reads it to find the places that
   * receive shadows.
   */
  readonly added: readonly ReturnType<typeof createSplatObject>[];

  /**
   * Add a loaded asset to the scene as a `GaussianSplat`, with the right draw order.
   *
   * It receives shadows unless `receiveShadows: false` is passed: the object is then the
   * maintained fork (`AnimatedGaussianSplat`), which draws exactly as three's own until a
   * shadow is switched on.
   *
   * @param id Asset id, as declared in `assets.json`; or an asset made in code (a place grown
   *   by `createSplatParts`), which is in no manifest.
   * @returns The object that was added.
   */
  add(
    id: string | SplatAsset,
    options?: CreateSplatObjectOptions,
  ): ReturnType<typeof createSplatObject>;

  /**
   * {@link SplatService.add}, with the drawing built before the first sight: the object goes
   * in hidden, the card builds its programs off the frame (`renderer.compileAsync`), and it
   * shows once they are built, so a place never freezes the picture when it first appears.
   *
   * @param id Asset id, as declared in `assets.json`, or an asset made in code.
   * @param options As for `add`.
   * @param place Called with the object before the build, to put it where it goes.
   * @returns The object, showing.
   */
  addBuilt(
    id: string | SplatAsset,
    options?: CreateSplatObjectOptions,
    place?: (object: ReturnType<typeof createSplatObject>) => void,
  ): Promise<ReturnType<typeof createSplatObject>>;

  /**
   * List a splat made elsewhere (a world's joined places, `createJoinedSplat`) among the
   * objects `add` put in the scene, so it receives shadows as they do. The object is the
   * caller's: in the scene already, and the caller's to take out.
   *
   * @param object The splat object.
   * @returns Nothing.
   */
  adopt(object: object): void;
}

declare module '@gameable/core' {
  interface EngineServices {
    /** Splat loading and scene insertion. */
    splat: SplatService;
  }
}

/**
 * The splat `EngineModule`.
 *
 * Registers the `splat` asset type, so `{ "id": "arena", "type": "splat", "src": "arena.spz" }`
 * in `assets.json` resolves to a {@link SplatAsset}, and publishes a small service for putting
 * one in the scene.
 *
 * @param options Optional format override.
 * @returns The module, to be passed in `createEngine({ modules })`.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 * import { splat } from 'gameable/splat';
 *
 * const engine = await createEngine({ canvas, manifest: '/assets.json', modules: [splat()] });
 * engine.get('splat').add('arena');
 * engine.start();
 * ```
 */
export function splat(options: SplatModuleOptions = {}): EngineModule {
  const loaded = new Map<string, SplatAsset>();
  const added: ReturnType<typeof createSplatObject>[] = [];
  // The meshes' light from the places' grids: made with the first place that has one.
  let meshProbes: MeshLightProbes | null = null;
  let meshProbesRefused = false;

  return {
    id: 'splat',
    // After physics and gameplay: the world is scenery, nothing waits on it.
    order: 200,

    init(hostContext: HostContext) {
      const engineContext = requireRenderContext(hostContext, 'splat');
      initCountingSortPatch();
      engineContext.assets.registerLoader('splat', async (url, entry, loaderContext) => {
        // The proxy view (core's pageView: a page with no GPU) draws no splat: nothing is fetched, and the asset is
        // one transparent gaussian, so everything that adds and places it works unchanged.
        if (pageView() === 'proxy') {
          const asset = await parseSplat(proxySplatRow(), `${entry.id}.proxy.splat`, 'splat');
          loaded.set(entry.id, asset);
          return asset;
        }
        const cache = pageAssetCache();
        const bakeUrl =
          entry.bakedLighting === undefined
            ? undefined
            : loaderContext.registry.urlFor(entry.id, entry.bakedLighting);
        const sourcesUrl =
          entry.shadowSources === undefined
            ? undefined
            : loaderContext.registry.urlFor(entry.id, entry.shadowSources);
        const probesUrl =
          entry.lightProbes === undefined
            ? undefined
            : loaderContext.registry.urlFor(entry.id, entry.lightProbes);
        const [splatAsset, bake, sources, probes] = await Promise.all([
          // Through the page's asset cache: a world is often the biggest file a game has, and a reload keeps it.
          loadSplat(url, {
            format: options.format,
            signal: loaderContext.signal,
            fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
              const requested =
                typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
              if (loaderContext.bytes && requested === gameUrl(url))
                return new Response(loaderContext.bytes);
              return (loaderContext.fetch ?? fetchGameFile)(input, init, { fetch: cache?.fetch });
            },
          }),
          bakeUrl === undefined
            ? undefined
            : fetchBake(bakeUrl, loaderContext.signal, loaderContext.fetch),
          sourcesUrl === undefined
            ? undefined
            : fetchShadowSources(sourcesUrl, loaderContext.signal, loaderContext.fetch),
          probesUrl === undefined
            ? undefined
            : fetchLightProbes(probesUrl, loaderContext.signal, loaderContext.fetch),
        ]);
        let asset = splatAsset;
        if (probes instanceof Error) {
          console.warn(`@gameable/splat: "${entry.id}" has no light probes: ${probes.message}`);
        } else if (probes !== undefined) {
          asset = { ...asset, lightProbes: probes };
        }
        if (sources instanceof Error) {
          console.warn(`@gameable/splat: "${entry.id}" has no shadow sources: ${sources.message}`);
        } else if (sources !== undefined) {
          asset = { ...asset, shadowSources: sources };
        }
        if (bake instanceof Error) {
          console.warn(`@gameable/splat: "${entry.id}" is drawn unbaked: ${bake.message}`);
        } else if (bake !== undefined) {
          const why = bakedLightingMismatch(bake, asset);
          if (why === undefined) asset = { ...asset, bakedLighting: bake };
          else
            console.warn(
              `@gameable/splat: "${entry.id}" is drawn unbaked: ${why} (${String(bakeUrl)})`,
            );
        }
        loaded.set(entry.id, asset);
        return asset;
      });

      /**
       * Light the meshes from a place's grid, when it has one.
       *
       * @param object The place, just added.
       */
      const lightMeshesFrom = (object: object): void => {
        if (options.meshLightProbes === false || meshProbesRefused) return;
        const { userData } = object as { userData?: Record<string, unknown> };
        if (userData === undefined) return;
        const grid = lightProbesOf({ userData });
        if (grid === null) return;
        try {
          meshProbes ??= createMeshLightProbes(engineContext.renderer, engineContext.scene);
        } catch (cause) {
          // A renderer with no node library (a test's stand-in): the meshes keep the scene's light.
          meshProbesRefused = true;
          console.warn(`@gameable/splat: meshes are not lit from light probes: ${String(cause)}`);
          return;
        }
        meshProbes.addPlace(object as ReturnType<typeof createSplatObject>, grid);
      };

      const service: SplatService = {
        loaded,
        added,
        add(id, objectOptions) {
          const asset = typeof id === 'string' ? loaded.get(id) : id;
          if (asset === undefined) {
            if (typeof id !== 'string') throw new Error('@gameable/splat: no asset was given');
            throw new Error(
              `@gameable/splat: asset "${id}" is not loaded; await assets.load('${id}') or ` +
                'preload its tag first',
            );
          }
          const object = createSplatObject(asset, { receiveShadows: true, ...objectOptions });
          engineContext.scene.add(object);
          added.push(object);
          lightMeshesFrom(object);
          return object;
        },
        async addBuilt(id, objectOptions, place) {
          const object = service.add(id, objectOptions);
          object.visible = false;
          place?.(object);
          try {
            // three compiles what is visible: shown for the call, hidden for the frames the
            // build takes, shown for good once it is done.
            object.visible = true;
            const building = engineContext.renderer.compileAsync(
              object,
              engineContext.camera,
              engineContext.scene,
            );
            object.visible = false;
            await building;
          } catch {
            // The card builds them on the first draw instead, as before.
          }
          object.visible = true;
          return object;
        },
        adopt(object) {
          const splatObject = object as ReturnType<typeof createSplatObject>;
          if (!added.includes(splatObject)) {
            added.push(splatObject);
            lightMeshesFrom(splatObject);
          }
        },
      };
      return service;
    },

    dispose() {
      for (const asset of loaded.values()) asset.geometry.dispose();
      loaded.clear();
      added.length = 0;
      meshProbes?.dispose();
      meshProbes = null;
    },
  };
}
