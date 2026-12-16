/**
 * The splat viewer.
 *
 * Four things, chosen by query string, that between them exercise everything
 * `gameable/splat` does:
 *
 * | Query | What runs |
 * | --- | --- |
 * | *(none)* or `?model=<url>` | Static path: `loadSplat` through the engine's asset registry |
 * | `?mode=dynamic&n=250000` | Dynamic path: the fork plus a WGSL producer writing every frame |
 * | `?backend=webgl` | Same, on the WebGL fallback — static only, by design |
 * | `?light=<preset>` | Static path relit live from a panel: `captured`, `day`, `sunset`, `spot`, `lamp`, `candle` |
 * | `?bench=1` | Spike S1/S2 as a measurement, into `window.__AOS_BENCH__` and `<pre id="bench">` |
 *
 * Interactive viewing and `?bench=1&vfx=0|1` boot through `createEngine` with the `splat()` module, because
 * that is the path a game takes. The timestamp benchmark builds its own renderer: it needs
 * `trackTimestamp: true`, which is a renderer construction parameter the engine does not
 * expose, and a game would never want the per-frame timestamp readback anyway.
 */
import { createEngine, type EngineContext, type EngineModule } from 'gameable/core';
import {
  AnimatedGaussianSplat,
  createAnimatedSplat,
  getGPUDevice,
  isWebGPUBackend,
  type AnimatedSplat,
} from 'gameable/splat';
import { splat } from 'gameable/splat';
import { ANIMATE_WGSL, benchDynamic, benchStatic, type BenchResult } from 'gameable/splat/bench';
import { createVfx, type EffectCommand, type Vfx } from 'gameable/vfx';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { startPlace } from './place.js';
import { Color, Vector3, WebGPURenderer } from 'three/webgpu';
import type { PerspectiveCamera } from 'three/webgpu';

import { createLightingDemo, LIGHTING_PRESETS, type LightingPresetName } from './lightingDemo.js';

const query = new URLSearchParams(location.search);
const modelUrl = query.get('model') ?? '/models/synthetic_150k.spz';
/** `?place=<lod-meta.json or .ssog>`: a streaming place (see `place.ts`). */
const placeUrl = query.get('place');
const mode = placeUrl !== null ? 'place' : query.get('mode') === 'dynamic' ? 'dynamic' : 'static';
const forceWebGL = query.get('backend') === 'webgl';
const gaussians = Number(query.get('n') ?? 250000);
const benchFrames = Number(query.get('frames') ?? 200);
const isBench = query.get('bench') === '1';
/** Explicit vfx=0 uses the same engine benchmark without effects for comparison. */
const engineBench = isBench && query.has('vfx');
const withVfx = query.get('vfx') === '1';
/** With `vfx=1`: `fx=0` runs no effects (the post stack alone). */
const withEffects = query.get('fx') !== '0';
/**
 * With `vfx=1`, the post look: `look` (default: bloom 0.5, vignette 0.2), `none` (neutral: the stack is off),
 * `bloom` (bloom 0.5 alone) or `vignette` (vignette 0.4 alone).
 */
const postLooks = {
  look: { bloom: 0.5, vignette: 0.2 },
  none: undefined,
  bloom: { bloom: 0.5 },
  vignette: { vignette: 0.4 },
} as const;
const postLook = postLooks[(query.get('post') ?? 'look') as keyof typeof postLooks];
/** Fixed degrees per *frame*, so the sort cadence does not depend on machine speed. */
const orbitDegreesPerFrame = Number(query.get('deg') ?? 2);
const autoOrbit = query.get('orbit') !== '0';
/**
 * `?up=-y`: the file's up is -y (the trained frame of most scans, and of every SuperSplat scene):
 * turn the splat 180 degrees about z, exactly as SuperSplat's viewer does, so `?cam` / `?look` are in
 * that viewer's world frame.
 */
const upIsMinusY = query.get('up') === '-y';
/** `?cam=x,y,z&look=x,y,z`: where the camera stands and looks, in world space. */
const fixedCamera = parseTriple(query.get('cam'));
const fixedLook = parseTriple(query.get('look'));
/** `?fov=<degrees>`: vertical field of view. */
const fieldOfView = query.has('fov') ? Number(query.get('fov')) : undefined;
/** `?blend=studio|linear|characters`: where splat points add up (`createEngine`'s `renderer.splatBlend`). */
const blendQuery = query.get('blend');
const splatBlend =
  blendQuery === 'studio' || blendQuery === 'linear' || blendQuery === 'characters'
    ? blendQuery
    : null;
/** `?motion=pan`: stand at `?cam` and turn `?deg` per frame about the vertical; `orbit` (default) circles the target. */
const motion = query.get('motion') ?? 'orbit';

/**
 * `"x,y,z"` to a vector.
 *
 * @param text The query value.
 * @returns The vector, or null when absent or malformed.
 */
function parseTriple(text: string | null): Vector3 | null {
  if (text === null) return null;
  const parts = text.split(',').map(Number);
  if (parts.length !== 3 || parts.some((v) => !Number.isFinite(v))) return null;
  return new Vector3(parts[0], parts[1], parts[2]);
}

/** `?light=<preset>` relights the static splat with the demo panel; an unknown preset is `day`. */
const lightParam = query.get('light');
const lightPreset: LightingPresetName | null =
  lightParam === null
    ? null
    : (LIGHTING_PRESETS as readonly string[]).includes(lightParam)
      ? (lightParam as LightingPresetName)
      : 'day';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
// `?hud=0`: no numbers over the picture (for screenshots).
if (query.get('hud') === '0') statsElement.style.display = 'none';
const benchElement = document.getElementById('bench') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;

/** Wall-clock measurements from the engine path (no GPU timestamp readback). */
interface EngineBenchReport {
  mode: string;
  backend: string;
  count: number;
  frames: number;
  frameMsP50: number;
  frameMsP95: number;
  sortsPerFrame: number;
  validationErrors: string[];
  timing: 'engine-wall-clock';
}

/** Everything the benchmark hands back, plus what the page did to get it. */
declare global {
  interface Window {
    /** Set by `?bench=1` once the run finishes. The e2e suite waits on it. */
    __AOS_BENCH__?: (BenchResult | EngineBenchReport) & { url: string; vfxAlive: number };
    /** Set once the viewer has rendered its first frame. The e2e suite waits on it. */
    __AOS_READY__?: {
      mode: string;
      backend: string;
      splats: number;
      /** Milliseconds from navigation to the asset being decoded (static mode). */
      loadedMs?: number;
      /** Milliseconds from navigation to the second frame drawn with it. */
      shownMs?: number;
      /** Milliseconds `add` took (the scene object built from the asset). */
      addMs?: number;
      /** A SOG's decode timings. */
      decode?: unknown;
    };
    /** Anything that went wrong, so a failure is a message and not a blank canvas. */
    __AOS_ERROR__?: string;
  }
}

/**
 * Show a failure instead of a black screen.
 *
 * @param error What went wrong.
 * @returns Nothing.
 */
function fail(error: unknown): void {
  // Walk the cause chain: `createEngine` wraps a module failure in a `ModuleError`, so the
  // reason a dynamic splat refused to boot is one level down and would otherwise be lost.
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && current !== null && depth < 5; depth += 1) {
    if (!(current instanceof Error)) {
      parts.push(typeof current === 'string' ? current : (JSON.stringify(current) ?? 'unknown'));
      break;
    }
    parts.push(
      depth === 0 ? `${current.name}: ${current.message}` : `caused by: ${current.message}`,
    );
    current = current.cause;
  }
  if (error instanceof Error && error.stack !== undefined) parts.push(error.stack);

  window.__AOS_ERROR__ = (window.__AOS_ERROR__ ?? '') + parts.join('\n') + '\n';
  errorElement.classList.add('visible');
  errorElement.textContent = window.__AOS_ERROR__;
  console.error(error);
}

window.addEventListener('error', (event) => {
  fail(event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  fail(event.reason);
});

/** Rolling frame statistics for the overlay. */
const frameTimes: number[] = [];
let sortsDispatched = 0;
let framesRendered = 0;

/**
 * Nearest-rank percentile.
 *
 * @param values Sample.
 * @param p Quantile in `[0, 1]`.
 * @returns The value, or `NaN` when empty.
 */
function percentile(values: number[], p: number): number {
  if (values.length === 0) return Number.NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? Number.NaN;
}

/**
 * Two decimals, or `--`.
 *
 * @param value A measurement.
 * @returns Text for the overlay.
 */
function f2(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '--';
}

/** Anything with three's sort entry point. */
interface Sortable {
  updateSort(renderer: never, camera: never): boolean;
}

/**
 * Count how often the splat actually re-sorts.
 *
 * The whole point of `markGaussiansChanged` is that this reads 1.00 per frame in dynamic
 * mode; without it, a still camera would show 0.00 while the gaussians moved underneath.
 *
 * @param splatObject The splat to watch.
 * @returns Nothing.
 */
function countSorts(splatObject: object): void {
  const sortable = splatObject as Sortable;
  const original = sortable.updateSort.bind(sortable);
  sortable.updateSort = (renderer, camera) => {
    const dispatched = original(renderer, camera);
    if (dispatched) sortsDispatched += 1;
    return dispatched;
  };
}

/**
 * Orbit the camera on a fixed path, or let the user drive.
 *
 * 2 degrees per frame is above three's `SORT_DIRECTION_THRESHOLD` (about 1.81 degrees), so
 * the static case re-sorts every frame: the worst case, on screen, by default.
 *
 * @param camera The engine camera.
 * @param target What to look at.
 * @param controls The user's controls, used when `?orbit=0`.
 * @returns A per-frame update.
 */
function makeCameraPath(
  camera: PerspectiveCamera,
  target: Vector3,
  controls: OrbitControls,
): () => void {
  const radius = camera.position.distanceTo(target);
  const height = camera.position.y - target.y;
  const step = (orbitDegreesPerFrame * Math.PI) / 180;
  let theta = 0;
  const stand = camera.position.clone();
  const ahead = target.clone().sub(stand);

  return () => {
    if (!autoOrbit) {
      controls.update();
      return;
    }
    if (motion === 'pan') {
      // Stand still and turn: a sway of +-30 degrees about the vertical, `step` a frame.
      theta += step;
      const yaw = Math.sin(theta / 2) * (Math.PI / 6);
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      camera.position.copy(stand);
      camera.lookAt(
        stand.x + ahead.x * cos + ahead.z * sin,
        stand.y + ahead.y,
        stand.z - ahead.x * sin + ahead.z * cos,
      );
      return;
    }
    if (motion === 'still') return;
    theta += step;
    camera.position.set(
      target.x + Math.sin(theta) * radius,
      target.y + height,
      target.z + Math.cos(theta) * radius,
    );
    camera.lookAt(target);
  };
}

/**
 * The stats overlay.
 *
 * @param lines What to show.
 * @returns Nothing.
 */
function setStats(lines: readonly string[]): void {
  statsElement.textContent = lines.join('\n');
}

/**
 * `?bench=1`: run the benchmark and publish the numbers.
 *
 * @returns Resolves when the run is over.
 */
async function runBench(): Promise<void> {
  const renderer = new WebGPURenderer({
    canvas,
    antialias: false,
    forceWebGL,
    // The only reason this path does not go through createEngine.
    trackTimestamp: true,
  });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(canvas.clientWidth || 800, canvas.clientHeight || 600);
  await renderer.init();

  const backend = isWebGPUBackend(renderer) ? 'webgpu' : 'webgl';
  setStats([`bench: ${mode}`, `backend: ${backend}`, 'running…']);

  const result =
    mode === 'dynamic'
      ? await benchDynamic(renderer, { n: gaussians, frames: benchFrames })
      : await benchStatic(renderer, { url: modelUrl, frames: benchFrames });

  const published = {
    ...result,
    url: mode === 'dynamic' ? `n=${String(gaussians)}` : modelUrl,
    vfxAlive: 0,
  };
  window.__AOS_BENCH__ = published;
  benchElement.classList.add('visible');
  benchElement.textContent = JSON.stringify(published, null, 2);
  setStats([`bench: ${mode}`, `backend: ${backend}`, 'done']);
  console.log('GAMEABLE_BENCH ' + JSON.stringify(published));
}

/**
 * A module that owns the camera path and, in dynamic mode, the producer.
 *
 * It is a real `EngineModule` rather than a lump of code in a rAF, because that is how a game
 * would attach to the loop — and because `dispose` then actually runs.
 *
 * @returns The module.
 */
function viewerModule(): EngineModule {
  let advanceCamera: (() => void) | null = null;
  let advanceLight: ((elapsedSeconds: number) => void) | null = null;
  let controls: OrbitControls | null = null;
  let sink: AnimatedSplat | null = null;
  let runProducer: ((elapsedSeconds: number) => void) | null = null;
  let disposeProducer: (() => void) | null = null;
  let splatCount = 0;
  let placeRun: Awaited<ReturnType<typeof startPlace>> | null = null;
  let shDegree = 0;
  let backendName = 'unknown';
  let lastFrameAt = performance.now();
  let elapsed = 0;
  let loadedAt: number | undefined;
  let addedMs: number | undefined;
  let decodeTimings: unknown;

  return {
    id: 'splat-viewer',
    // After the splat module, whose asset loader the static path needs.
    order: 300,

    async init(ctx: EngineContext) {
      backendName = ctx.caps.webgpu ? 'webgpu' : 'webgl (fallback)';
      ctx.scene.background = new Color(0x101014);

      controls = new OrbitControls(ctx.camera, ctx.renderer.domElement);
      controls.enableDamping = true;

      if (mode === 'place') {
        if (!ctx.caps.webgpu) throw new Error('a streaming place needs the WebGPU backend');
        placeRun = await startPlace(ctx.renderer, ctx.scene, ctx.camera, query);
        if (fixedCamera !== null) {
          ctx.camera.position.copy(fixedCamera);
          ctx.camera.near = 0.05;
          ctx.camera.far = 2000;
          if (fieldOfView !== undefined) ctx.camera.fov = fieldOfView;
          ctx.camera.updateProjectionMatrix();
          const look = fixedLook ?? new Vector3(0, 0, 0);
          ctx.camera.lookAt(look);
          controls.target.copy(look);
          advanceCamera = makeCameraPath(ctx.camera, look, controls);
        }
      } else if (mode === 'dynamic') {
        if (!ctx.caps.webgpu) {
          throw new Error(
            'dynamic mode needs the WebGPU backend: this viewer writes its gaussians with a ' +
              'WGSL compute pipeline, and the WebGL fallback has no GPUDevice to run one. ' +
              'Drop ?backend=webgl.',
          );
        }
        splatCount = gaussians;
        const boxHalf = 7;
        sink = await createAnimatedSplat(ctx.renderer, {
          capacity: gaussians,
          boundingSphere: { center: [0, 0, 0], radius: boxHalf * 1.6 },
        });
        sink.allocate(gaussians);
        ctx.scene.add(sink.object3D);
        countSorts(sink.splat);

        const producer = createProducer(ctx.renderer, sink, gaussians, boxHalf);
        runProducer = producer.run;
        disposeProducer = producer.dispose;

        ctx.camera.position.set(0, 2.5, boxHalf * 2.3);
        controls.target.set(0, 0, 0);
        advanceCamera = makeCameraPath(ctx.camera, new Vector3(0, 0, 0), controls);
      } else {
        await ctx.assets.load('model');
        const asset = ctx.get('splat').loaded.get('model');
        decodeTimings = asset?.geometry.userData.sogTimings as unknown;
        splatCount = asset?.count ?? 0;
        shDegree = asset?.shDegree ?? 0;

        const sphere = asset?.boundingSphere;
        const center = sphere?.center.clone() ?? new Vector3();
        if (upIsMinusY) center.set(-center.x, -center.y, center.z);
        const demo =
          lightPreset === null
            ? null
            : createLightingDemo(ctx.scene, center.clone(), sphere?.radius ?? 4, lightPreset);
        advanceLight =
          demo === null
            ? null
            : (elapsedSeconds) => {
                demo.advance(elapsedSeconds);
              };
        loadedAt = performance.now();
        const object = ctx
          .get('splat')
          .add('model', demo === null ? undefined : { environmentLighting: demo.lighting });
        addedMs = performance.now() - loadedAt;
        if (upIsMinusY) object.rotation.z = Math.PI;
        // Lighting always takes the fork, which owns setLightingWeights.
        if (demo !== null && object instanceof AnimatedGaussianSplat) demo.attach(object);
        countSorts(object);
        const distance = Math.max(0.5, (sphere?.radius ?? 4) * 2);
        ctx.camera.position.set(center.x, center.y + distance * 0.25, center.z + distance);
        ctx.camera.near = Math.max(0.01, distance / 500);
        ctx.camera.far = distance * 20;
        if (fixedCamera !== null) {
          ctx.camera.position.copy(fixedCamera);
          ctx.camera.near = 0.05;
          center.copy(fixedLook ?? center);
        }
        if (fieldOfView !== undefined) ctx.camera.fov = fieldOfView;
        ctx.camera.lookAt(center);
        ctx.camera.updateProjectionMatrix();
        controls.target.copy(center);
        advanceCamera = makeCameraPath(ctx.camera, center, controls);
      }
    },

    update(dt) {
      elapsed += dt;
      advanceCamera?.();
      placeRun?.update();
      if (placeRun !== null) splatCount = placeRun.place.stats.shown;
      advanceLight?.(elapsed);
      if (runProducer !== null && sink !== null) {
        runProducer(elapsed);
        // The gaussians moved: the previous depth order is stale whatever the camera did.
        sink.markGaussiansChanged();
      }

      const now = performance.now();
      frameTimes.push(now - lastFrameAt);
      if (frameTimes.length > 240) frameTimes.shift();
      lastFrameAt = now;
      framesRendered += 1;

      if (framesRendered % 10 === 0) {
        const p50 = percentile(frameTimes, 0.5);
        setStats(
          placeRun !== null
            ? [
                `backend     ${backendName}`,
                ...placeRun.lines(),
                `fps         ${f2(1000 / p50)}`,
                `frame ms    p50 ${f2(p50)}  p95 ${f2(percentile(frameTimes, 0.95))}`,
              ]
            : [
                `mode        ${mode}`,
                `backend     ${backendName}`,
                mode === 'static' ? `model       ${modelUrl}` : `capacity    ${String(gaussians)}`,
                `splats      ${splatCount.toLocaleString()}`,
                `frames      ${String(framesRendered)}`,
                `fps         ${f2(1000 / p50)}`,
                `frame ms    p50 ${f2(p50)}  p95 ${f2(percentile(frameTimes, 0.95))}`,
                `sorts/frame ${f2(sortsDispatched / Math.max(1, framesRendered))}`,
                mode === 'dynamic'
                  ? `slots       ${String(sink?.used ?? 0)} used, ${String(sink?.available ?? 0)} free`
                  : `sh degree   ${String(shDegree)}`,
                '',
                autoOrbit ? 'orbiting (?orbit=0 to drag)' : 'drag to orbit',
              ],
        );
      }

      if (framesRendered === 2) {
        window.__AOS_READY__ = {
          mode,
          backend: backendName,
          splats: splatCount,
          loadedMs: loadedAt,
          shownMs: performance.now(),
          addMs: addedMs,
          decode: decodeTimings,
        };
        console.log('GAMEABLE_READY ' + JSON.stringify(window.__AOS_READY__));
      }
    },

    dispose() {
      disposeProducer?.();
      sink?.dispose();
      controls?.dispose();
    },
  };
}

/**
 * The synthetic producer: one compute pass per frame, straight into the splat's buffers.
 *
 * The 16-byte params uniform goes through `queue.writeBuffer`, which is fine here and is the
 * one difference from `benchDynamic`: the benchmark uses a ring of mapped staging buffers so
 * that its `writeBufferPerFrame` measurement is about the *splat* path and not about its own
 * fixture. No gaussian data is ever uploaded from the CPU on either path.
 *
 * @param renderer The engine renderer.
 * @param sink The splat to write into.
 * @param count Gaussians to animate.
 * @param boxHalf Half-extent of the box they move in.
 * @returns A per-frame `run` and a `dispose`.
 */
function createProducer(
  renderer: WebGPURenderer,
  sink: AnimatedSplat,
  count: number,
  boxHalf: number,
): { run: (elapsedSeconds: number) => void; dispose: () => void } {
  const device = getGPUDevice(renderer);
  const module = device.createShaderModule({ code: ANIMATE_WGSL, label: 'viewer:animate' });
  const pipeline = device.createComputePipeline({
    layout: 'auto',
    compute: { module, entryPoint: 'main' },
  });
  const params = device.createBuffer({
    size: 16,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    label: 'viewer:animateParams',
  });
  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: sink.buffers.center } },
      { binding: 1, resource: { buffer: sink.buffers.covarianceA } },
      { binding: 2, resource: { buffer: sink.buffers.covarianceB } },
      { binding: 3, resource: { buffer: sink.buffers.color } },
      { binding: 4, resource: { buffer: params } },
    ],
  });

  // Preallocated: this runs every frame.
  const scratch = new ArrayBuffer(16);
  const asF32 = new Float32Array(scratch);
  const asU32 = new Uint32Array(scratch);
  const workgroups = Math.ceil(count / 256);

  return {
    run(elapsedSeconds) {
      asF32[0] = elapsedSeconds;
      asU32[1] = count;
      asF32[2] = boxHalf;
      asF32[3] = 0.6;
      device.queue.writeBuffer(params, 0, scratch);

      const encoder = device.createCommandEncoder({ label: 'viewer:animate' });
      const pass = encoder.beginComputePass({ label: 'viewer:animatePass' });
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, bindGroup);
      pass.dispatchWorkgroups(workgroups);
      pass.end();
      device.queue.submit([encoder.finish()]);
    },
    dispose() {
      params.destroy();
    },
  };
}

/**
 * Boot the engine and start the loop.
 *
 * @returns Resolves once the first frame has been scheduled.
 */
async function runViewer(): Promise<void> {
  let vfx: Vfx | undefined;
  // All commands and vectors are allocated once, outside the frame callback.
  const fire = makeEffect(1, 'fire');
  const magic = makeEffect(2, 'magic');
  const sparks = makeEffect(0, 'hit-sparks');
  const ahead = new Vector3();
  let started = false;
  let sinceBurst = 0.1;
  // CPU milliseconds the effects take per frame (commands, births, uploads queued): the number
  // the engine's 4 ms rule is about. GPU work shows in the frame time, not here.
  const vfxCpu = new Array<number>(benchFrames + 30).fill(0);
  let vfxFrame = 0;
  const effects: EngineModule = {
    id: 'viewer-vfx',
    order: 900,
    init: () => undefined,
    update(dt) {
      if (vfx === undefined) return;
      if (!withEffects) {
        vfx.update(dt);
        return;
      }
      const t0 = performance.now();
      // The camera path has already advanced. Keep new births three metres ahead.
      engine.camera.updateMatrixWorld();
      ahead.set(-0.6, -0.5, -3).applyMatrix4(engine.camera.matrixWorld);
      fire.position.x = ahead.x;
      fire.position.y = ahead.y;
      fire.position.z = ahead.z;
      ahead.set(0.6, -0.5, -3).applyMatrix4(engine.camera.matrixWorld);
      magic.position.x = ahead.x;
      magic.position.y = ahead.y;
      magic.position.z = ahead.z;
      vfx.effect(fire);
      vfx.effect(magic);
      if (!started) {
        fire.action = 'move';
        magic.action = 'move';
        started = true;
      }
      sinceBurst += dt;
      if (sinceBurst >= 0.1) {
        sinceBurst %= 0.1;
        ahead.set(0, 0, -3).applyMatrix4(engine.camera.matrixWorld);
        sparks.position.x = ahead.x;
        sparks.position.y = ahead.y;
        sparks.position.z = ahead.z;
        vfx.effect(sparks);
      }
      vfx.update(dt);
      if (vfxFrame < vfxCpu.length) vfxCpu[vfxFrame] = performance.now() - t0;
      vfxFrame += 1;
    },
    dispose: () => vfx?.dispose(),
  };
  const engine = await createEngine({
    canvas,
    // An inline manifest: the viewer has exactly one asset and no `assets.json` to ship.
    // Game code never sees the URL — `?model=` is the *host's* configuration, and the id
    // `model` is what the rest of this file uses.
    manifest: {
      version: 1,
      assets: mode === 'static' ? [{ id: 'model', type: 'splat', src: modelUrl }] : [],
    },
    modules: [splat(), viewerModule(), ...(withVfx ? [effects] : [])],
    renderer: {
      backend: forceWebGL ? 'webgl' : 'auto',
      antialias: false,
      // `?blend=studio`: every sRGB splat's points add up in the file's own space on the core's splat layer, as the
      // studio and the reference viewer add them (`linear`: in linear light; default: characters only)
      ...(splatBlend !== null ? { splatBlend } : {}),
    },
  });

  if (withVfx) vfx = createVfx(engine, postLook === undefined ? {} : { post: postLook });
  if (engineBench) {
    // Compare vfx=0 and vfx=1 here: the old timestamp bench owns a separate scene
    // and cannot compose an engine post stack. These samples include the full frame.
    const samples = new Array<number>(benchFrames).fill(0);
    const validationErrors: string[] = [];
    const device = engine.ctx.caps.webgpu ? getGPUDevice(engine.renderer) : null;
    const onError = (event: Event): void => {
      validationErrors.push((event as GPUUncapturedErrorEvent).error.message);
    };
    device?.addEventListener('uncapturederror', onError);
    let frame = 0;
    let sortsAtStart = 0;
    let last = performance.now();
    const off = engine.events.on('engine:frame', () => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      if (frame === 29) sortsAtStart = sortsDispatched;
      if (frame >= 30) samples[frame - 30] = dt;
      frame += 1;
      if (frame < 30 + benchFrames) return;
      off();
      engine.stop();
      device?.removeEventListener('uncapturederror', onError);
      const published = {
        mode,
        backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
        count: window.__AOS_READY__?.splats ?? 0,
        frames: benchFrames,
        frameMsP50: percentile(samples, 0.5),
        frameMsP95: percentile(samples, 0.95),
        sortsPerFrame: (sortsDispatched - sortsAtStart) / benchFrames,
        validationErrors,
        timing: 'engine-wall-clock' as const,
        url: mode === 'dynamic' ? `n=${String(gaussians)}` : modelUrl,
        vfxAlive: vfx?.particles.stats.alive ?? 0,
        post: withVfx ? (query.get('post') ?? 'look') : 'off',
        effects: withVfx && withEffects,
        vfxCpuMsP50: withVfx ? percentile(vfxCpu.slice(30, vfxFrame), 0.5) : 0,
        vfxCpuMsP95: withVfx ? percentile(vfxCpu.slice(30, vfxFrame), 0.95) : 0,
      };
      window.__AOS_BENCH__ = published;
      benchElement.classList.add('visible');
      benchElement.textContent = JSON.stringify(published, null, 2);
      setStats([`bench: ${mode}`, `vfx: ${withVfx ? 'on' : 'off'}`, 'done']);
      console.log('GAMEABLE_BENCH ' + JSON.stringify(published));
    });
  }
  engine.start();
}

/**
 * Build a reusable host effect command.
 *
 * @param effect Zero for a burst, a stable nonzero id for an emitter.
 * @param preset The built-in particle style.
 * @returns Caller-owned command storage.
 */
function makeEffect(effect: number, preset: string): EffectCommand {
  return {
    action: 'play',
    effect,
    preset,
    position: { x: 0, y: 0, z: 0 },
    direction: { x: 0, y: 1, z: 0 },
    scale: 1,
    intensity: 1,
  };
}

if (isBench && !engineBench) {
  runBench().catch(fail);
} else {
  runViewer().catch(fail);
}
