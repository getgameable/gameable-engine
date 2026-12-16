/**
 * `gameable/core` — the engine host.
 *
 * Owns the canvas, the `WebGPURenderer`, the fixed-step loop, the module
 * registry, the scene graph, the camera rigs and the debug overlay. Game code
 * imports `gameable` instead and never touches this package; application
 * shells — templates, examples, custom hosts — import `createEngine` from here.
 *
 * Every export carries TSDoc and a runnable `@example` at its declaration site.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 *
 * const engine = await createEngine({
 *   canvas: document.querySelector('canvas')!,
 *   manifest: 'assets/assets.json',
 *   modules: [],
 *   fixedHz: 60,
 *   renderer: { backend: 'auto' },
 * });
 * engine.start();
 * ```
 */

export {
  createEngine,
  DEFAULT_PIXEL_RATIO_CAP,
  isWebGPUBackend,
  resolveEngineConfig,
} from './engine.js';
export type { FramePost } from './render/framePost.js';
export type { CreateEngineOptions, Engine, EngineRendererOptions } from './engine.js';
export {
  SPLAT_FREE,
  SPLAT_LAYER,
  SPLAT_LAYER_FLAG,
  UNDER_LAYER,
  walkForSplats,
} from './splatLayer.js';
export type { LensBlur, SplatLayer, SplatLayerOptions } from './splatLayer.js';

export { createHeadlessEngine } from './headless.js';
export type { CreateHeadlessEngineOptions, HeadlessEngine } from './headless.js';
export { isRenderEngine } from './engine/isRenderEngine.js';

export type {
  EngineCaps,
  EngineConfig,
  EngineContext,
  HostContext,
  RendererBackend,
} from './context.js';
export { requireRenderContext } from './context.js';

export { createModuleRegistry, ModuleError } from './module.js';
export type { EngineModule, EngineServices, ModuleRegistry } from './module.js';

export { createFixedLoop, DEFAULT_FIXED_DT, DEFAULT_MAX_SUBSTEPS } from './loop.js';
export type { FixedLoop, FixedLoopOptions, FrameTiming } from './loop.js';

export { bindFeatures, FeatureError, resolveFeatures } from './features.js';
export type { FeatureLoader, FeatureOptions, FeatureTable, LoadedFeature } from './features.js';

export { createEvents } from './events.js';
export type { EngineEventMap, EventMap, Events, Listener } from './events.js';

export { createTime, pauseFor } from './time.js';
export type { MutableTime, Time, PauseOwners } from './time.js';

export { DEFAULT_TRANSFORM_CAPACITY, TransformStore } from './scene/transforms.js';
export { NO_ENTITY, SceneGraph } from './scene/graph.js';

export {
  createFirstPersonRig,
  DEFAULT_EYE_HEIGHT,
  DEFAULT_MAX_PITCH,
} from './camera/firstPerson.js';
export type { FirstPersonRig, FirstPersonRigOptions, Vector3Like } from './camera/firstPerson.js';

export {
  createThirdPersonRig,
  DEFAULT_COLLISION_PADDING,
  DEFAULT_MIN_DISTANCE,
  DEFAULT_PIVOT_HEIGHT,
} from './camera/thirdPerson.js';
export type {
  CollisionProbe,
  ThirdPersonRig,
  ThirdPersonRigOptions,
} from './camera/thirdPerson.js';

export { ChaseCamera, CORNER, VIEW_NAMES, VIEW_ORDER, VIEWS } from './camera/chaseCamera.js';
export type {
  ChaseOptions,
  ChaseProbe,
  ChaseSubject,
  ViewName,
  ViewShape,
} from './camera/chaseCamera.js';
export { START_SHOW, START_UP, StartCamera } from './camera/startCamera.js';
export type { GridMachine, ViewPose } from './camera/startCamera.js';

export {
  createDebugOverlay,
  DEFAULT_OVERLAY_HOTKEY,
  DEFAULT_OVERLAY_INTERVAL_MS,
} from './debug/overlay.js';
export type { DebugOverlay, DebugOverlayOptions } from './debug/overlay.js';

export { createFrameStats, DEFAULT_SAMPLE_COUNT } from './debug/frameStats.js';
export type { FrameStats } from './debug/frameStats.js';

/**
 * The "Made with Gameable" badge: the mint mark on black, the words in white,
 * the same on every template and game.
 *
 * @example
 * ```ts
 * import { createBadge } from 'gameable/core';
 *
 * const badge = createBadge({ corner: 'bottom-right' });
 * console.log(badge.element?.textContent); // 'Made with Gameable'
 * ```
 */
export {
  BADGE_HREF,
  BADGE_MARK_DATA_URL,
  BADGE_TEXT,
  createBadge,
  type Badge,
  type BadgeCorner,
  type BadgeOptions,
} from './badge/badge.js';

/**
 * The cutscene player: a clip drawn over the stage at a moment that matters,
 * preloaded so it starts at once, with a fade in and out, a poster until the
 * first frame, a tap or a key to skip, hooks for the host to pause the stage
 * and duck the game's sound. One helper for every template and game.
 *
 * @example
 * ```ts
 * import { createCutscenePlayer } from 'gameable/core';
 *
 * const cutscene = createCutscenePlayer();
 * void cutscene.preload('/cutscenes/kael-falls.mp4');
 * const end = await cutscene.play('/cutscenes/kael-falls.mp4', { fadeIn: 300 });
 * console.log(end.reason); // 'ended' | 'skipped' | 'failed'
 * ```
 */
export {
  createCutscenePlayer,
  type CutsceneEnd,
  type CutsceneEndReason,
  type CutsceneEvents,
  type CutscenePlayOptions,
  type CutscenePlayer,
  type CutscenePlayerOptions,
} from './cutscene/cutscene.js';

export {
  DEFAULT_MAX_STORAGE_BUFFERS_PER_SHADER_STAGE,
  initWebGPUPatches,
  isWebGPUPatched,
} from './webgpu/patches.js';
export type { PatchableAdapterPrototype, WebGPUPatchOptions } from './webgpu/patches.js';

export { attachSrgbPass, isSrgbPassMember, SRGB_PASS_LAYER } from './render/srgbPass.js';
export type { SrgbPass, SrgbPassMember, SrgbPassOptions } from './render/srgbPass.js';

/**
 * Package identity marker.
 *
 * @example
 * ```ts
 * import { PACKAGE } from 'gameable/core';
 *
 * console.log(PACKAGE); // 'gameable/core'
 * ```
 */
export const PACKAGE = '@gameable/core' as const;

/**
 * Optional candle intensity animation, independent of frame rate.
 *
 * @example
 * ```ts
 * import { candleFlicker } from 'gameable/core';
 * console.log(candleFlicker(1, 0));
 * ```
 */
export { candleFlicker } from './lighting/candleFlicker.js';
/**
 * Optional rendered-frame counter; the application supplies its styled element.
 *
 * @example
 * ```ts
 * import { createFpsCounter } from 'gameable/core';
 * const dispose = createFpsCounter(engine, document.querySelector('#fps-value')!);
 * ```
 */
export { createFpsCounter } from './debug/fpsCounter.js';
/**
 * Which device a page runs on (a headset, a phone or a computer), from the browser's own words: one
 * rule for the headset part's buttons and for a character's loader.
 *
 * @example
 * ```ts
 * import { deviceHere, deviceKind } from 'gameable/core';
 * console.log(deviceHere(), deviceKind('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'));
 * ```
 */
export { deviceHere, deviceKind } from './device.js';
export type { DeviceKind, NavigatorLike } from './device.js';
/**
 * How the page draws the game: everything, or its stand-ins (placeholder capsules and the physics shapes) for a page
 * with no GPU. The page sets `globalThis.__gameableView = 'proxy'` before the game loads.
 *
 * @example
 * import { pageView } from 'gameable/core';
 * console.log(pageView()); // 'full'
 */
export { pageView } from './view.js';
export type { PageView } from './view.js';
/**
 * The page's asset cache: big files kept in Cache Storage, least recently used out first, so a reload does not
 * download them again. A file named by its hash (`sha256`) is answered with no request; another file on the page's
 * origin is asked for again with its ETag. Off with `globalThis.__gameableAssetCache = false`.
 *
 * @example
 * import { pageAssetCache } from 'gameable/core';
 * const response = await (pageAssetCache()?.fetch ?? fetch)('worlds/bay/world.spz');
 */
export { createAssetCache, pageAssetCache, DEFAULT_ASSET_CACHE_BYTES } from './assetCache.js';
export type {
  AssetCache,
  AssetCacheOptions,
  AssetCacheUsage,
  AssetFetch,
  AssetFetchInit,
} from './assetCache.js';

/**
 * Collect page problems, show fatal failures and check nonfatal invariants.
 *
 * @example
 * import { installDiagnostics, ensure } from 'gameable/core';
 * installDiagnostics();
 * ensure(true, 'GAMEABLE_READY', 'The game is not ready.');
 */
export { installDiagnostics } from './diagnostics/store.js';
export type { DiagnosticsStore } from './diagnostics/store.js';
export { ensure } from './diagnostics/ensure.js';
export { showFailureCard } from './diagnostics/failureCard.js';
export { DIAGNOSTIC_EVENT } from './diagnostics/types.js';
export type { GameableDiagnostic, GameableDiagnosticEntry } from './diagnostics/types.js';

/**
 * Rendering tiers and engine quality controls.
 *
 * @example
 * import type { QualityTier } from 'gameable/core';
 * const tier: QualityTier = 'low';
 * console.log(tier);
 */
export type { Quality, QualityTier } from './quality.js';

/**
 * Player-facing failures with expandable details, and delayed download retry status.
 *
 * @example
 * import { installGameFailure, showGameFailure } from 'gameable/core';
 * installGameFailure();
 * showGameFailure(new Error('The saved game could not be loaded.'));
 */
export { installGameFailure, showGameFailure } from './diagnostics/gameFailure.js';
/**
 * Install engine-owned failure handling for a game page.
 *
 * @example
 * import { installGameRuntime } from 'gameable/core';
 * installGameRuntime();
 */
export { installGameRuntime } from './diagnostics/gameRuntime.js';
/**
 * Whether a failure message describes a lost connection.
 *
 * @example
 * import { isNetworkFailureText } from 'gameable/core';
 * console.log(isNetworkFailureText('TypeError: Failed to fetch')); // true
 */
export { isNetworkFailureText } from './diagnostics/gameRuntime.js';
/**
 * Clear a shown failure so the page can run again, keeping the runtime installed.
 *
 * @example
 * import { resetGameFailure } from 'gameable/core';
 * resetGameFailure();
 */
export { resetGameFailure } from './diagnostics/gameRuntime.js';
