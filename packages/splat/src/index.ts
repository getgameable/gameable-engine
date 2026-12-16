/**
 * `gameable/splat` — gaussian splat rendering.
 *
 * Two paths that share one renderer and one sort:
 *
 * - **static**, for worlds: `loadSplat` decodes SPZ / PLY / SPLAT / KSPLAT / SOG (and glTF
 *   `KHR_gaussian_splatting`) with three's own loaders and ours, and `createSplatObject` puts an
 *   `GaussianSplat` in the scene, or the maintained fork when lighting, shadows or sRGB colours
 *   are asked for; `loadSplatPlace` streams a tiled place with levels of detail.
 * - **dynamic**, for characters: `createAnimatedSplat` allocates a fixed capacity of gaussians
 *   with no CPU mirror and hands out the four buffers a compute pass writes into: TSL storage
 *   nodes on either backend, `GPUBuffer`s on WebGPU. `createWebglSkinnedSplat` is the WebGL
 *   fallback's other way: a gaussian source in the vertex stage and the owner's own order.
 *
 * The dynamic path rests on a maintained fork of three's `GaussianSplat` in
 * `src/three-fork/`, kept as an insertion-only patch and re-diffed against the pinned three by
 * `scripts/diff-upstream.mjs` on every `npm test`.
 *
 * Every export below carries its own TSDoc and a runnable `@example` at its declaration site.
 */

export {
  AnimatedSplat,
  BYTES_PER_GAUSSIAN,
  createAnimatedSplat,
  SPLAT_RENDER_ORDER,
} from './AnimatedSplat.js';
export type {
  CreateAnimatedSplatOptions,
  SlotRange,
  SplatGPUBuffers,
  SplatSink,
  SplatStorageNodes,
  Vec3Tuple,
} from './AnimatedSplat.js';

export { createWebglSkinnedSplat, WebglSkinnedSplat } from './webglSkinnedSplat.js';
export type { CreateWebglSkinnedSplatOptions } from './webglSkinnedSplat.js';
export { attachLowResDraw, LOW_RES_LAYER } from './lowResDraw.js';
export type { LowResDraw } from './lowResDraw.js';

export {
  acquireSplatGPUBuffers,
  acquireStorageGPUBuffer,
  backendKind,
  getGPUDevice,
  isWebGPUBackend,
  releaseStorageAttribute,
  releaseStorageCopies,
  SUPPORTED_THREE_VERSION,
} from './backendBuffers.js';

export { createSplatParts, createSplatPartsIn } from './parts.js';
export type { SplatParts, SplatPartsIn } from './parts.js';

export {
  createJoinedSplat,
  createSplatLayerLoader,
  decodeSpzGaussians,
  moveNeedsSort,
  placeGaussians,
  takeSlotRuns,
} from './joined.js';
export type {
  JoinedGaussians,
  JoinedLayer,
  JoinedSplat,
  JoinedSplatOptions,
  LoadedSplatLayer,
  SplatLayerLoader,
} from './joined.js';

export { createSlotAllocator, SlotAllocationError } from './slots.js';
export type { SlotAllocator } from './slots.js';

export {
  createSplatObject,
  loadSplat,
  parseSplat,
  registerGltfSplatExtension,
  sniffSplatFormat,
  splatAssetOf,
  SplatLoadError,
} from './static.js';
export type {
  CreateSplatObjectOptions,
  GltfLoaderLike,
  LoadSplatOptions,
  ParseSplatOptions,
  SplatAsset,
  SplatFileFormat,
  SplatFormat,
  SplatFormatOption,
} from './static.js';

/**
 * A streaming place: SuperSplat's tiled bundle with levels of detail (`lod-meta.json` and SOG files, or
 * a `.ssog` zip of them), drawn as one splat whose pieces load near the camera, coarser far, within a
 * budget of gaussians, and unload one by one as the camera leaves them.
 *
 * @example
 * ```ts
 * import { loadSplatPlace } from 'gameable/splat';
 *
 * const place = await loadSplatPlace(renderer, '/places/street/lod-meta.json', { budget: 1_500_000 });
 * place.object3D.rotation.z = Math.PI; // a SuperSplat scene's up is -y
 * scene.add(place.object3D);
 * await place.firstPicture;
 * console.log(place.stats.shown, place.stats.filesHeld);
 * ```
 */
export {
  DESKTOP_PLACE_BUDGET,
  loadSplatPlace,
  PHONE_PLACE_BUDGET,
  SplatPlace,
  type SplatPlaceOptions,
  type SplatPlaceStats,
} from './place/place.js';
export { readPlaceIndex, type LodMetaJson, type PlaceIndex } from './place/placeIndex.js';

export {
  BakedLightingError,
  bakedLightingMismatch,
  bakeSplatLighting,
  DARK_RADIANCE_SH,
  decodeBakedLighting,
  encodeBakedLighting,
  readBakedLighting,
  recipeToEnvironmentLighting,
  splatFingerprint,
  writeBakedLighting,
} from './bakedLighting.js';
export type { SplatBakedLighting, SplatLightingRecipe, SplatRecipeLight } from './bakedLighting.js';

export { splat } from './module.js';
export { initCountingSortPatch, isCountingSortPatched } from './sortPatch.js';
export type { SplatModuleOptions, SplatService } from './module.js';

export {
  AnimatedGaussianSplat,
  padStorageCapacity,
  SplatUnsupportedError,
} from './three-fork/AnimatedGaussianSplat.js';

export {
  checkShadowSources,
  MAX_SHADOW_SOURCES,
  MAX_SHADOW_TILES,
  readShadowSources,
  shadowSourcesOf,
  shadowSourceTiles,
  writeShadowSources,
} from './shadowSources.js';
export type { ShadowVec3, SplatShadowSource, SplatShadowSources } from './shadowSources.js';
export { CasterTooLargeError, casterGeometryFromGaussians } from './splatCaster.js';
export type { CasterCloud, CasterGeometryOptions } from './splatCaster.js';
export type {
  AnimatedGaussianSplatDescriptor,
  AnimatedGaussianSplatOptions,
  SplatBakedLightingCodes,
  SplatBlendSpace,
  SplatEnvironmentLighting,
  SplatLightingWeights,
  SplatGaussianSourceBuilder,
  SplatGaussianSourceInputs,
  SplatGaussianSourceOutputs,
  SplatPointChange,
  SplatPointHook,
  SplatPointInputs,
  SplatPointShape,
  SplatShadowParams,
  SplatShadowReceiverOptions,
  SplatShadowSourceReceiver,
} from './three-fork/AnimatedGaussianSplat.js';

/**
 * Package identity marker.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/splat';
 *
 * console.log(PACKAGE); // 'gameable/splat'
 * ```
 */
export const PACKAGE = '@gameable/splat' as const;

/**
 * Shared panorama IBL and Gaussian probe lifetime management.
 *
 * @example
 * ```ts
 * import { createEnvironmentProbe } from 'gameable/splat';
 * const lighting = createEnvironmentProbe(engine.scene, engine.renderer, panorama, {
 *   radianceSH: probe.radianceSH,
 * });
 * lighting.dispose();
 * ```
 */
export { createEnvironmentProbe, type EnvironmentProbeOptions } from './environment.js';

/**
 * Shadows that show up by themselves: characters cast onto the place, the place onto the
 * characters, a contact shadow under the feet, from a key light read from the scene. The
 * character bridge (`gameable/host/characters`) starts them for you; use these to drive
 * them yourself.
 *
 * @example
 * ```ts
 * import { createSplatShadows } from 'gameable/splat';
 * const shadows = createSplatShadows(engine.renderer, engine.scene, { quality: 'auto' });
 * shadows.addPlace(placeSplat, { collider });
 * shadows.setQuality('contact');
 * console.log(shadows.info.route, shadows.info.azimuth, shadows.info.elevation);
 * ```
 */
export {
  clusterShadowCasters,
  createSplatShadows,
  defaultShadowQuality,
  parseShadowQuality,
  SHADOW_QUALITIES,
  shadowQualityPreset,
  type KeyLightRoute,
  type ShadowCasterSpot,
  type ShadowCharacter,
  type ShadowDeviceHints,
  type ShadowInfo,
  type ShadowPlace,
  type ShadowQuality,
  type ShadowQualityPreset,
  type SplatShadows,
  type SplatShadowsOptions,
} from './shadows.js';

/**
 * Where a scene's key light comes from, read once from a light probe, a panorama, a place's own
 * gaussians or a character's own colours. Pure functions; the shadows use them for you.
 *
 * @example
 * ```ts
 * import { estimateKeyLightFromPanorama } from 'gameable/splat';
 * const key = estimateKeyLightFromPanorama({ width, height, data: pixels, scale: 1 / 255, colorSpace: 'srgb' });
 * console.log(key.azimuth, key.elevation, key.shadowStrength);
 * ```
 */
export {
  anglesFromDirection,
  clampElevation,
  DEFAULT_KEY_LIGHT,
  directionFromAngles,
  estimateKeyLightFromPanorama,
  estimateKeyLightFromSH,
  estimateKeyLightFromSurfels,
  panoramaFromGaussians,
  strengthOf,
  type GaussianCloud,
  type GaussianPanoramaOptions,
  type KeyLightEstimate,
  type Panorama,
  type PanoramaKeyLightOptions,
  type SurfelKeyLightOptions,
  type SurfelSamples,
} from './keyLight.js';

/**
 * A baked light-probe grid (the team's proof-of-concept format, and the bake editor's
 * `.probes.json`): nine RGB spherical-harmonic coefficients per probe, sampled anywhere inside
 * the grid; baked from a place's own gaussians, read and written, turned with its place.
 *
 * @example
 * ```ts
 * import { createLightProbeGrid, estimateKeyLightFromSH, readLightProbeGrid } from 'gameable/splat';
 * const grid = createLightProbeGrid(readLightProbeGrid(await (await fetch('/probes.json')).text()));
 * const key = estimateKeyLightFromSH(grid.sample(0, 1.2, 0, new Float32Array(27)));
 * ```
 */
export {
  bakeLightProbeGrid,
  createLightProbeGrid,
  createPlaceLightProbes,
  lightProbesOf,
  MAX_LIGHT_PROBES,
  readLightProbeGrid,
  rotateLightProbeSH,
  setLightProbesOf,
  shFromPanorama,
  writeLightProbeGrid,
  type LightProbeBakeLayout,
  type LightProbeBakeOptions,
  type LightProbeGrid,
  type LightProbeGridData,
  type PlaceLightProbes,
} from './lightProbeGrid.js';
/**
 * A game's lighting from its settings: one sun, sky and set of lamps lighting the place, the
 * exported characters and the meshes, in a named style, at a quality chosen for the device.
 *
 * @example
 * ```ts
 * import { createSceneLighting } from 'gameable/splat';
 * const lighting = createSceneLighting({ scene: engine.scene, settings: { style: 'night' } });
 * lighting.lightPlace(place);
 * ```
 */
export {
  createSceneLighting,
  LIGHTING_COLORS,
  LIGHTING_STYLES,
  lightingColor,
  lightingQualityPlan,
  resolveLighting,
  type LightableCharacters,
  type LightingQualityPlan,
  type LightingStyleRecipe,
  type LightingThings,
  type ResolvedLighting,
  type SceneLighting,
  type SceneLightingOptions,
  type StyleFarLight,
} from './lighting.js';
/**
 * A page's lighting from a game's `lighting` block, the way the play page and the templates do
 * it: the places relit, the lamps' flicker run, `near` lamps placed again when a world loads.
 *
 * @example
 * ```ts
 * import { installSceneLighting } from 'gameable/splat';
 * const { lighting } = installSceneLighting(engine, { style: 'night' }, engine.get('world'));
 * ```
 */
/**
 * Where lighting bakes run: a worker of its own when the page can start one (a bake never stops
 * the frame), else the page's thread, with the same results either way. `createSceneLighting`
 * makes one; pass yours as its `baker` to share it.
 *
 * @example
 * ```ts
 * import { createSplatBaker } from 'gameable/splat';
 * const baker = createSplatBaker();
 * console.log(baker.where); // 'worker' in a browser
 * ```
 */
export { createSplatBaker, type SplatBaker, type SplatBakeResult } from './bakeWorker.js';
export {
  installSceneLighting,
  pageLighting,
  type InstalledSceneLighting,
  type LightingWorldNotices,
  type PageLighting,
} from './installLighting.js';
export {
  createMeshLightProbes,
  GridProbeLight,
  GridProbeLightNode,
  MAX_MESH_PROBE_GRIDS,
  MeshProbeState,
  packMeshProbeGrids,
  skyLightSH,
  type MeshLightProbes,
  type PackedGrids,
  type PackedGridSlot,
} from './meshLightProbes.js';
