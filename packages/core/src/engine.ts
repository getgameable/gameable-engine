/**
 * `createEngine` — the host bootstrap.
 *
 * Boot order is not negotiable and is the reason this function is async:
 *
 * 1. `initWebGPUPatches()`, before anything can create a `GPUDevice`.
 * 2. `new WebGPURenderer(...)` and `await renderer.init()`, which creates the
 *    one device everything else borrows.
 * 3. Capability flags, decided from the backend three actually got.
 * 4. The asset manifest, so modules can resolve ids during `init`.
 * 5. Module `init`, in `order`.
 * 6. The loop.
 *
 * Teardown runs the same list backwards.
 */
import type {
  AssetLoaderMap,
  AssetManifest,
  AssetRegistry,
  DefaultLoaders,
} from '@gameable/assets';
import { createAssetRegistry, createDefaultLoaders } from '@gameable/assets';
import type { PerspectiveCamera, Scene } from 'three/webgpu';
import { WebGPURenderer } from 'three/webgpu';

import type {
  EngineCaps,
  EngineConfig,
  EngineContext,
  RendererBackend,
  SplatBlendMode,
} from './context.js';
import { observeGraphics } from './diagnostics/graphics.js';
import { installDiagnostics } from './diagnostics/store.js';
import type { DebugOverlay } from './debug/overlay.js';
import { Engine as EngineHost, resolveManifest } from './engine/index.js';
import type { EngineEventMap, Events } from './events.js';
import type { FixedLoop } from './loop.js';
import { DEFAULT_MAX_SUBSTEPS } from './loop.js';
import type { EngineModule, EngineServices, ModuleRegistry } from './module.js';
import type { Quality, QualityTier } from './quality.js';
import type { FramePost } from './render/framePost.js';
import type { SceneGraph } from './scene/graph.js';
import type { SplatLayer } from './splatLayer.js';
import { initWebGPUPatches } from './webgpu/patches.js';
import { fetchWorldSog } from './worldSogDownload.js';

/** Renderer options accepted by {@link createEngine}. */
export interface EngineRendererOptions {
  /**
   * Which backend to target.
   *
   * `auto` takes WebGPU when the browser has it and falls back to WebGL
   * otherwise. `webgpu` refuses to boot without it. `webgl` forces the fallback,
   * which is useful for reproducing what a WebGL player sees — exported
   * characters draw there through the character bridge; GNM-rig and decoder
   * characters are unavailable.
   */
  readonly backend?: RendererBackend;
  /** Request MSAA. Defaults to `true`. */
  readonly antialias?: boolean;
  /** Upper bound on `devicePixelRatio`. Defaults to `2`. */
  readonly pixelRatioCap?: number;
  /**
   * In a headset, draw both eyes in one pass where the browser allows it (`OVR_multiview2` on the WebGL path: the
   * headset's two views are the layers of one texture array and every vertex shader runs once for both). Defaults
   * to `false`; three decides at the session's start and `renderer.xr.useMultiview()` says what it got. A WebGPU
   * session has no multiview yet.
   */
  readonly multiview?: boolean;
  /**
   * Where the splats' points add up each frame. Splats are trained blending their stored sRGB
   * values; three blends in linear light, which reads paler and flatter where points overlap.
   *
   * - `'characters'` (the default): the engine's splat layer (`splatLayer.ts`) stands ready and
   *   takes the characters the bridge flags for it, those whose look asks for the colours as
   *   stored (the package's `look`, the manifest's `rig.look` or the bridge's `extras` say
   *   `blend: 'stored'`, which is every character's look by default):
   *   their points add up in the file's own sRGB space on a target of their own and are laid over
   *   the scene with their own depth, so see-through things pass in front of or behind them per
   *   pixel (measured +2.7 dB on a head close-up against the training renderer, the washed-out
   *   hair gone). Every other sRGB splat (a place, a character whose look says `blend: 'linear'`)
   *   stays in the scene and adds up in linear light, as the line drew it. Until a character asks,
   *   the frame is drawn exactly as without the layer. In use, the layer costs two targets at the
   *   drawing size and three full-screen passes (about 0.4 ms at 1024 x 1024 on a desk card).
   * - `'studio'`: the layer takes every sRGB splat, places included.
   * - `'pass'`: no layer; the sRGB pass (`attachSrgbPass`) is hooked into the scene instead, as
   *   the team's trunk draws: every sRGB splat blends on sRGB values in the pass, depth-tested
   *   against a depth pre-pass of the scene's opaque meshes, and is laid over the frame as one
   *   transparent object at the nearest splat.
   * - `'linear'`: neither; every sRGB splat is decoded and adds up in linear light.
   */
  readonly splatBlend?: SplatBlendMode;
}

/** Options accepted by {@link createEngine}. */
export interface CreateEngineOptions {
  /** Rendering tier; auto starts from device class and only lowers. */
  readonly quality?: QualityTier | 'auto';
  /** The canvas to render into. The engine observes it for size changes. */
  readonly canvas: HTMLCanvasElement;
  /**
   * The asset manifest: a URL to fetch, or an already-parsed document.
   *
   * Omit for an engine with an empty registry, which is what the unit tests and
   * the splat viewer use.
   */
  readonly manifest?: string | AssetManifest | object;
  /** Modules to register, in any order; `order` decides the run order. */
  readonly modules?: readonly EngineModule[];
  /** Simulation rate. Defaults to `60`. */
  readonly fixedHz?: number;
  /** Most fixed steps one frame may run. Defaults to `5`. */
  readonly maxSubsteps?: number;
  /** Renderer options. */
  readonly renderer?: EngineRendererOptions;
  /** Create the F3 debug overlay. Defaults to `false`. */
  readonly debug?: boolean;
  /**
   * Make the engine ready for a headset or a phone's camera view (the `gameable/xr` module). Defaults to `false`.
   *
   * With it, the loop runs on the renderer's own frame clock instead of the window's: a headset takes that clock
   * over while it shows the scene (the window's clock stops or slows on a headset), and gives it back after. While
   * a headset or a phone's camera view is showing, the frame is drawn once per eye straight to the device and the
   * studio characters' layer (`renderer.splatBlend`) steps aside for those frames: its full-screen passes are built
   * for one picture, not two.
   */
  readonly xr?: boolean;
  /**
   * Asset loaders, replacing the built-in `gltf` and `audio` pair.
   *
   * Adding a type is `engine.ctx.assets.registerLoader(...)`, not this.
   */
  readonly loaders?: AssetLoaderMap;
  /** Draco decoder directory handed to the default `gltf` loader. */
  readonly dracoDecoderPath?: string;
  /** Basis transcoder directory handed to the default `gltf` loader. */
  readonly ktx2TranscoderPath?: string;
}

/** A booted engine. */
export interface Engine {
  /** Shared rendering quality controls. */
  readonly quality: Quality;
  /** The scene being rendered. */
  readonly scene: Scene;
  /** The camera being rendered from. */
  readonly camera: PerspectiveCamera;
  /** The initialised renderer. */
  readonly renderer: WebGPURenderer;
  /** The module context, for code that is not a module. */
  readonly ctx: EngineContext;
  /** The asset registry. */
  readonly assets: AssetRegistry;
  /** Entity-id to `Object3D` mapping, rooted in the scene. */
  readonly graph: SceneGraph;
  /** The engine event bus. */
  readonly events: Events<EngineEventMap>;
  /** The module registry. */
  readonly modules: ModuleRegistry;
  /** The debug overlay, when `debug` was set. */
  readonly overlay: DebugOverlay | null;
  /** The fixed-step loop. */
  readonly loop: FixedLoop;
  /** Whether the loop is running. */
  readonly running: boolean;
  /**
   * The splat layer, when `renderer.splatBlend` is `'characters'` (the default) or `'studio'`;
   * null with `'pass'` or `'linear'`. A game sets its lens blur of the scene behind the
   * characters here.
   *
   * @example
   * ```ts
   * const engine = await createEngine({ canvas, manifest });
   * engine.splatLayer?.setLensBlur({ focus: 2.0, fStop: 1.4 });
   * ```
   */
  readonly splatLayer: SplatLayer | null;
  /**
   * Last frame's time split, milliseconds, mutated in place every frame: the modules' update (input, physics, the
   * characters' skinning on the processor), the draw submission (`render`), and the whole frame including the
   * engine's own bookkeeping. For a test readout or a device log; never retained. Measured on an engine made with
   * `xr: true` only; absent otherwise.
   *
   * @example
   * ```ts
   * const engine = await createEngine({ canvas, xr: true });
   * console.log(engine.frameTiming?.renderMs); // 0 until the first frame
   * ```
   */
  readonly frameTiming?: { updateMs: number; renderMs: number; totalMs: number };

  /**
   * Start the loop.
   */
  start(): void;

  /**
   * Apply temporary state around the complete main view, restoring it even on render failure.
   *
   * @example const detach = engine.addRenderState?.({ begin() {}, end() {} }); detach?.();
   */
  addRenderState?(state: { begin(): void; end(): void }): () => void;
  /**
   * Attach a finished-frame post processor. The caller owns its lifetime.
   *
   * @param post Processor, or null to detach it.
   * @example
   * ```ts
   * engine.setPost(null);
   * ```
   */
  setPost(post: FramePost | null): void;

  /**
   * Stop the loop. Modules keep their resources; `start` resumes.
   */
  stop(): void;

  /**
   * Stop, dispose every module in reverse order, then the renderer.
   *
   * @returns Resolves once the renderer has released its device.
   */
  dispose(): Promise<void>;

  /**
   * Look up a module's service.
   *
   * @param id Service id, typed through `EngineServices`.
   * @returns The service.
   */
  get<K extends keyof EngineServices>(id: K): EngineServices[K];

  /**
   * Resize the drawing buffer and the camera.
   *
   * Called automatically by the canvas `ResizeObserver`; call it yourself only
   * when you manage the canvas size some other way.
   *
   * @param width CSS width in pixels.
   * @param height CSS height in pixels.
   */
  resize(width: number, height: number): void;
}

/** Default upper bound on `devicePixelRatio`. */
export const DEFAULT_PIXEL_RATIO_CAP = 2;

/**
 * Apply the documented defaults to the engine options.
 *
 * Exported for the unit tests; `createEngine` is the real entry point.
 *
 * @param options Options as the caller wrote them.
 * @returns The resolved configuration.
 *
 * @example
 * ```ts
 * import { resolveEngineConfig } from 'gameable/core';
 *
 * const config = resolveEngineConfig({ fixedHz: 120 });
 * console.log(config.fixedDt); // 0.008333…
 * ```
 */
export function resolveEngineConfig(
  options: Omit<CreateEngineOptions, 'canvas'> = {},
): EngineConfig {
  const fixedHz = options.fixedHz ?? 60;
  if (!(fixedHz > 0)) throw new RangeError('createEngine: fixedHz must be greater than 0');
  return {
    quality: options.quality ?? 'auto',
    fixedHz,
    fixedDt: 1 / fixedHz,
    maxSubsteps: options.maxSubsteps ?? DEFAULT_MAX_SUBSTEPS,
    backend: options.renderer?.backend ?? 'auto',
    antialias: options.renderer?.antialias ?? true,
    pixelRatioCap: options.renderer?.pixelRatioCap ?? DEFAULT_PIXEL_RATIO_CAP,
    splatBlend: options.renderer?.splatBlend ?? 'characters',
    debug: options.debug ?? false,
    headless: false,
    // The headset fields only when asked: a page that asks for nothing gets the configuration it always got.
    ...(options.renderer?.multiview === true ? { multiview: true } : {}),
    ...(options.xr === true ? { xr: true } : {}),
  };
}

/**
 * Whether a renderer ended up on a real WebGPU backend.
 *
 * three sets `isWebGPUBackend` on `WebGPUBackend` and `isWebGLBackend` on the
 * fallback, but neither class is exported from `three/webgpu`, so this is a
 * duck-type check rather than an `instanceof`.
 *
 * @param renderer An initialised renderer.
 * @returns True on WebGPU, false on the WebGL fallback.
 *
 * @example
 * ```ts
 * import { isWebGPUBackend } from 'gameable/core';
 * import { WebGPURenderer } from 'three/webgpu';
 *
 * const renderer = new WebGPURenderer({ canvas: document.createElement('canvas') });
 * await renderer.init();
 * console.log(isWebGPUBackend(renderer));
 * ```
 */
export function isWebGPUBackend(renderer: WebGPURenderer): boolean {
  const backend = renderer.backend as unknown as
    { isWebGPUBackend?: boolean; isWebGLBackend?: boolean } | undefined;
  if (backend === undefined) return false;
  if (typeof backend.isWebGPUBackend === 'boolean') return backend.isWebGPUBackend;
  // Older/unknown backends: anything that is not the WebGL fallback is WebGPU.
  return backend.isWebGLBackend !== true;
}

/**
 * Release what `createEngine` built before a step failed and before `Engine.create` took it over.
 * Never throws: the boot error is the one the caller needs.
 *
 * @param defaults The default loaders, if they were created.
 * @param renderer The renderer, if it was created.
 */
async function releaseAfterFailedBoot(
  defaults: DefaultLoaders | null,
  renderer: WebGPURenderer | null,
): Promise<void> {
  try {
    defaults?.dispose();
  } catch {
    /* Keep the boot error. */
  }
  try {
    await renderer?.dispose();
  } catch {
    /* Keep the boot error. */
  }
}

/**
 * Boot an engine around a canvas.
 *
 * @param options Canvas, manifest, modules, loop rate and renderer settings.
 * @returns The booted engine. The loop is not running; call `start()`.
 *
 * @example
 * ```ts
 * import { createEngine } from 'gameable/core';
 *
 * const canvas = document.querySelector('canvas')!;
 * const engine = await createEngine({
 *   canvas,
 *   manifest: 'assets/assets.json',
 *   modules: [],
 *   fixedHz: 60,
 *   renderer: { backend: 'auto' },
 *   debug: import.meta.env?.DEV === true,
 * });
 * engine.start();
 * ```
 */
export async function createEngine(options: CreateEngineOptions): Promise<Engine> {
  const diagnostics = typeof window === 'undefined' ? null : installDiagnostics();
  let detachGraphics: (() => void) | undefined;
  // What this function set up and still owns: released here if a later step throws. Once
  // Engine.create has them, it releases them itself on a failed boot.
  let renderer: WebGPURenderer | null = null;
  let defaults: DefaultLoaders | null = null;
  try {
    const config = resolveEngineConfig(options);
    const { canvas } = options;

    // 1. Patch before anything can ask for a device.
    initWebGPUPatches();

    // 2. The renderer owns the device; nobody else calls requestAdapter.
    renderer = new WebGPURenderer({
      canvas,
      antialias: config.antialias,
      forceWebGL: config.backend === 'webgl',
      ...(config.multiview === true ? { multiview: true } : {}),
    });
    detachGraphics = observeGraphics(canvas, renderer);
    await renderer.init();

    // 3. Capabilities, from the backend three actually got.
    const webgpu = isWebGPUBackend(renderer);
    if (config.backend === 'webgpu' && !webgpu) {
      throw new Error(
        "createEngine: renderer.backend is 'webgl' but backend 'webgpu' was required; " +
          "use backend 'auto' to allow the fallback",
      );
    }
    const caps: EngineCaps = { webgpu, characters: webgpu };

    // 4. Assets, so modules can resolve ids during init.
    const manifest = await resolveManifest(options.manifest);
    defaults =
      options.loaders === undefined
        ? createDefaultLoaders({
            renderer,
            dracoDecoderPath: options.dracoDecoderPath,
            ktx2TranscoderPath: options.ktx2TranscoderPath,
          })
        : null;
    const assets = createAssetRegistry({
      manifest,
      loaders: options.loaders ?? defaults?.loaders ?? {},
      fetchImportedSog: (url, init) =>
        fetchWorldSog((input, request) => fetch(input, request), url, url, {
          ...init,
          cache: 'no-store',
        }),
    });

    // 5. Module init, in order; then the overlay, the splat layer or the sRGB pass, and the canvas size.
    const parts = { canvas, renderer, config, caps, assets, defaults, detachGraphics };
    renderer = null;
    defaults = null;
    return await EngineHost.create(parts, options.modules ?? []);
  } catch (error) {
    detachGraphics?.();
    await releaseAfterFailedBoot(defaults, renderer);
    let cause = 'Unknown error';
    let stack: string | undefined;
    try {
      cause = error instanceof Error ? error.message : String(error);
    } catch {
      /* Preserve original error. */
    }
    try {
      if (error instanceof Error) stack = error.stack;
    } catch {
      /* A custom error may not expose a stack. */
    }
    try {
      diagnostics?.report({
        code: 'GAMEABLE_BOOT_FAILED',
        severity: 'fatal',
        phase: 'boot',
        source: '@gameable/core',
        message: `The game could not start: ${cause}`,
        ...(stack ? { stack } : {}),
      });
    } catch {
      /* Reporting must never replace the original boot error. */
    }
    throw error;
  }
}
