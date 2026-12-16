/**
 * `Engine` — the engine with a renderer: {@link EngineBase} plus the scene, the
 * camera, the scene graph, the splat layer or the sRGB pass (`config.splatBlend`),
 * the debug overlay, a `ResizeObserver` on the canvas, and frames scheduled on
 * `requestAnimationFrame`.
 *
 * `createEngine` builds the renderer, decides the capabilities and builds the
 * asset registry, then hands them to {@link Engine.create}.
 */
import type { DefaultLoaders } from '@gameable/assets';
import { PerspectiveCamera, Scene } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';

import { createConstrainedViewport } from '../camera/constrainedViewport.js';
import type { EngineContext } from '../context.js';
import type { DebugOverlay } from '../debug/overlay.js';
import { createDebugOverlay } from '../debug/overlay.js';
import { observeGraphics } from '../diagnostics/graphics.js';
import type { Engine as EngineApi } from '../engine.js';
import type { EngineModule } from '../module.js';
import { createQuality } from '../quality.js';
import { RenderStates } from '../render/renderStates.js';
import type { FramePost } from '../render/framePost.js';
import type { SrgbPass } from '../render/srgbPass.js';
import { attachSrgbPass } from '../render/srgbPass.js';
import { SceneGraph } from '../scene/graph.js';
import type { SplatLayer } from '../splatLayer.js';
import { createSplatLayer } from '../splatLayer.js';
import type { EngineBaseParts } from './EngineBase.js';
import { EngineBase } from './EngineBase.js';

/** What `createEngine` hands {@link Engine.create}. */
export interface EngineParts extends EngineBaseParts {
  /** The canvas the renderer draws into; observed for size changes. */
  readonly canvas: HTMLCanvasElement;
  /** The initialised renderer. */
  readonly renderer: WebGPURenderer;
  /** The default loaders behind `assets`, released on dispose; null when the caller supplied loaders. */
  readonly defaults: DefaultLoaders | null;
  /** Graphics observers installed before renderer init; the engine owns teardown after boot. */
  readonly detachGraphics?: () => void;
}

/** The engine with a renderer. Construct it through `createEngine`. */
export class Engine extends EngineBase<EngineContext> implements EngineApi {
  /** Shared rendering quality controls and the internal frame sampler. */
  readonly quality: ReturnType<typeof createQuality>;
  /** The scene being rendered. */
  readonly scene: Scene;
  /** The camera being rendered from. */
  readonly camera: PerspectiveCamera;
  /** The initialised renderer. */
  readonly renderer: WebGPURenderer;
  /** Entity-id to `Object3D` mapping, rooted in the scene. */
  readonly graph: SceneGraph;
  /**
   * The splat layer (`config.splatBlend` `'characters'` or `'studio'`), or null (`'pass'`,
   * `'linear'`). See `EngineRendererOptions.splatBlend`.
   */
  readonly splatLayer: SplatLayer | null;

  private readonly canvas: HTMLCanvasElement;
  private readonly defaults: DefaultLoaders | null;
  private debugOverlay: DebugOverlay | null = null;
  private renderStates?: RenderStates;
  private post: FramePost | null = null;
  private srgbPass: SrgbPass | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private detachGraphics: (() => void) | null = null;
  private rafId = 0;
  private lastFrameMs = 0;
  private lastWidth = 0;
  private lastHeight = 0;
  private lastPixelRatio = 0;
  private readonly drawCameraView: (draw: () => void, enabled?: boolean) => void;

  /**
   * Build the engine and init its modules.
   *
   * @param parts Renderer, canvas, config, capabilities and assets.
   * @param modules Modules in any order; `order` decides the run order.
   * @returns The booted engine. The loop is not running; call `start()`.
   */
  static async create(parts: EngineParts, modules: readonly EngineModule[]): Promise<Engine> {
    const engine = new Engine(parts);
    engine.detachGraphics = parts.detachGraphics ?? observeGraphics(parts.canvas, parts.renderer);
    try {
      await engine.boot(modules);
      engine.attach();
      return engine;
    } catch (error) {
      // Nothing was handed out, so nobody else can release what boot already set up: the modules
      // whose init ran, the layers, the assets, the default loaders and the renderer. A cleanup
      // failure must never replace the boot error the caller sees.
      try {
        await engine.dispose();
      } catch {
        // The boot error is the one the caller needs; a cleanup failure must not replace it.
      }
      throw error;
    }
  }

  /** @param parts Renderer, canvas, config, capabilities and assets. */
  private constructor(parts: EngineParts) {
    const scene = new Scene();
    const camera = new PerspectiveCamera(70, 1, 0.1, 1000);
    super(parts, { scene, camera, renderer: parts.renderer });
    this.quality = createQuality(parts.config.quality);
    this.quality.subscribe(() => {
      this.resize(this.canvas.clientWidth || 1, this.canvas.clientHeight || 1);
    });
    this.events.on('engine:frame', ({ dtReal }) => {
      this.quality.frame(dtReal);
    });
    this.scene = scene;
    this.camera = camera;
    this.renderer = parts.renderer;
    this.graph = new SceneGraph(scene);
    this.canvas = parts.canvas;
    this.renderScene = this.renderScene.bind(this);
    this.drawCameraView = createConstrainedViewport(parts.renderer, parts.canvas, camera);
    this.defaults = parts.defaults;
    // Where the splats add up: the layer takes the flagged characters ('characters', the
    // default) or every sRGB splat ('studio'), and leaves the rest in the scene in linear light;
    // 'linear' is the layer with nothing taken (so every sRGB splat still draws); 'pass' hooks
    // the sRGB pass instead (attach()).
    const mode = parts.config.splatBlend;
    this.splatLayer =
      mode === 'pass'
        ? null
        : createSplatLayer(parts.renderer, {
            take: mode === 'studio' ? 'all' : mode === 'linear' ? 'none' : 'flagged',
          });
  }

  /**
   * The debug overlay.
   *
   * @returns The overlay when `debug` was set, otherwise null.
   */
  get overlay(): DebugOverlay | null {
    return this.debugOverlay;
  }

  /**
   * Stop, dispose every module in reverse order, then the renderer.
   *
   * @returns Resolves once the renderer has released its device.
   */
  override async dispose(): Promise<void> {
    // Deliberately not super.dispose(): renderer teardown interleaves with the base's.
    this.stop();
    this.detachGraphics?.();
    this.detachGraphics = null;
    this.resizeObserver?.disconnect();
    this.debugOverlay?.dispose();
    // A module whose dispose throws must not strand the renderer: release the rest, then rethrow.
    let moduleFailure: unknown;
    let moduleFailed = false;
    try {
      this.modules.disposeAll();
    } catch (error) {
      moduleFailure = error;
      moduleFailed = true;
    }
    this.srgbPass?.dispose();
    this.splatLayer?.dispose();
    this.graph.dispose();
    this.assets.dispose();
    this.defaults?.dispose();
    this.events.clear();
    await this.renderer.dispose();
    if (moduleFailed) throw moduleFailure;
  }

  /**
   * Resize the drawing buffer and the camera.
   *
   * Called automatically by the canvas `ResizeObserver`; call it yourself only
   * when you manage the canvas size some other way.
   *
   * @param width CSS width in pixels.
   * @param height CSS height in pixels.
   */
  resize(width: number, height: number): void {
    // A headset owns the drawing size and the camera while it shows the scene (an engine made for one only).
    if (this.ctx.config.xr === true && this.renderer.xr.isPresenting) return;
    const w = Math.max(1, Math.floor(width));
    const h = Math.max(1, Math.floor(height));
    const dpr = Math.min(
      typeof devicePixelRatio === 'number' ? devicePixelRatio : 1,
      this.ctx.config.pixelRatioCap,
      this.quality.pixelRatioCap,
    );
    // The observer fires for layout passes that did not change the size.
    if (w === this.lastWidth && h === this.lastHeight && dpr === this.lastPixelRatio) return;
    this.lastWidth = w;
    this.lastHeight = h;
    this.lastPixelRatio = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.events.emit('engine:resize', { width: w, height: h });
  }

  /**
   * Draw one frame.
   *
   * `renderer.render()` is the synchronous path and is safe here because
   * `renderer.init()` has already been awaited during boot; `renderAsync` is
   * deprecated in three r186.
   */
  protected override render(): void {
    const presenting = this.ctx.config.xr === true && this.renderer.xr.isPresenting;
    try {
      this.renderStates?.begin();
      this.drawCameraView(() => {
        this.renderScene();
      }, !presenting);
    } finally {
      this.renderStates?.end();
    }
  }

  /** Draw the scene through the current composition pipeline. */
  private renderScene(): void {
    // A headset or a phone's camera view draws once per eye to the device. The
    // layer and post full-screen passes are built for one picture.
    if (this.ctx.config.xr === true && this.renderer.xr.isPresenting) {
      if (this.splatLayer !== null) this.splatLayer.renderPlain(this.scene, this.camera);
      else this.renderer.render(this.scene, this.camera);
      return;
    }
    const post = this.post;
    const target = post?.target(this.renderer) ?? null;
    if (this.splatLayer !== null) this.splatLayer.render(this.scene, this.camera, target);
    else if (target !== null) {
      this.renderer.setRenderTarget(target);
      try {
        this.renderer.render(this.scene, this.camera);
      } finally {
        this.renderer.setRenderTarget(null);
      }
    } else this.renderer.render(this.scene, this.camera);
    if (target !== null) post?.present(this.renderer);
  }

  /**
   * Scope temporary scene state around the complete main-view render, including all
   * splat and post passes. The returned function detaches the transaction.
   *
   * @example const detach = engine.addRenderState({ begin() {}, end() {} }); detach();
   */
  addRenderState(state: { begin(): void; end(): void }): () => void {
    return (this.renderStates ??= new RenderStates()).add(state);
  }
  /**
   * Route finished frames through a post pass; null restores direct screen output.
   * The caller owns the pass and must dispose it after detaching it.
   *
   * @example
   * ```ts
   * engine.setPost(post);
   * engine.setPost(null);
   * ```
   */
  setPost(post: FramePost | null): void {
    this.post = post;
  }

  protected override schedule(): void {
    // The renderer's own clock is the one a headset takes over (three's animation driver, already running since
    // `init`): with `xr` the frame hangs on it; otherwise on the window's, as before.
    if (this.ctx.config.xr === true) void this.renderer.setAnimationLoop(this.frame);
    else this.rafId = requestAnimationFrame(this.frame);
  }

  protected override unschedule(): void {
    if (this.ctx.config.xr === true) void this.renderer.setAnimationLoop(null);
    else cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  /**
   * One animation frame.
   *
   * @param nowMs Timestamp supplied by `requestAnimationFrame`, or by the renderer's own clock (`xr`).
   */
  private readonly frame = (nowMs: number): void => {
    if (!this.running) return;
    if (this.ctx.config.xr === true) {
      // On the renderer's clock the renderer asks for the next frame itself. three's animation driver calls the
      // loop once with no time when it starts (a headset session ending restarts it): a NaN here would poison
      // every clock, animator and skin that integrates it (the characters vanished for good after a headset
      // session). The frame takes the clock's own time instead.
      if (!Number.isFinite(nowMs)) nowMs = performance.now();
    } else this.rafId = requestAnimationFrame(this.frame);
    this.step(nowMs);
    if (this.debugOverlay !== null) {
      this.debugOverlay.sample(this.lastFrameMs === 0 ? 0 : nowMs - this.lastFrameMs, nowMs);
      this.lastFrameMs = nowMs;
    }
  };

  /** After module init: the overlay, the sRGB pass, and the canvas size. */
  private attach(): void {
    const { renderer, canvas } = this;
    if (this.ctx.config.debug) {
      this.debugOverlay = createDebugOverlay({
        renderer,
        backendName: this.ctx.caps.webgpu ? 'webgpu' : 'webgl',
      });
    }
    // sRGB-trained splats (characters, places) blend on sRGB values: on the engine's splat
    // layer (render()), or, with splatBlend 'pass', drawn by a pass hooked into renderer.render.
    if (this.splatLayer === null) this.srgbPass = attachSrgbPass(renderer, this.scene);

    // Track the canvas rather than the window: a canvas in a flex layout resizes
    // without the window ever firing `resize`.
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize(canvas.clientWidth, canvas.clientHeight);
      });
      this.resizeObserver.observe(canvas);
    }
    this.resize(canvas.clientWidth || 1, canvas.clientHeight || 1);
  }
}
