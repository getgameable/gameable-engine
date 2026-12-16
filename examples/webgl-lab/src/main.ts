/**
 * The WebGL lab: an exported studio character drawn MOVING on the WebGL fallback, or on WebGPU, at a
 * camera given in the address in the training renderer's own words (yaw, elev, radius, cy, fov: an orbit about
 * (0, cy, 0), the vertical field of view), on a canvas of a fixed size at pixel ratio 1, so the two paths' pictures
 * can be measured against each other and against the training renderer at the identical camera.
 *
 * | Address | What runs |
 * | --- | --- |
 * | `?package=<character.json url>` | The character through the bridge, as a game draws it; `&clip=<name>` plays a clip (`&weight=0` leaves the rest stance) |
 * | `&backend=webgl` | The WebGL fallback (the vertex-stage skin, the worker's order); `webgpu` (the default) the compute skin; `auto` lets three choose |
 * | `&yaw=0&elev=5&radius=5&cy=-0.45&fov=22&size=1024` | The camera and the canvas side (`&w=` a width) |
 * | `&frames=300` | How many frames the timing sheet takes after warm-up |
 * | `&copies=10` | The character drawn ten times a frame (nine plain meshes over the same geometry and material), to check the draw's time scales with it |
 * | `&pose=<steps>` | Parity: the animator stands still until the page is ready, then the loop stops, the animator is stepped `steps` times at 1/60 s (under 120: no blink can start, the animator's clock is its own), one frame is drawn, and `__lab.centers()` gives every posed centre (the sink's buffer on WebGPU, the CPU reference on WebGL) |
 *
 * `window.__lab` carries the state: `ready` once drawn, `timing` once measured, `posed` once the parity pose stands,
 * `error` when something failed.
 */
import { createEngine, initWebGPUPatches, type EngineContext, type EngineModule } from 'gameable/core';
import { SKIN_RULES, type WebglAosrigSplat } from 'gameable/character';
import { acquireSplatGPUBuffers, getGPUDevice, splat } from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import { Color, Mesh, Vector3 } from 'three/webgpu';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number => (q.has(k) ? Number(q.get(k)) : d);
const packageUrl = q.get('package');
const clipName = q.get('clip');
const backend = q.get('backend') === 'webgl' ? 'webgl' : q.get('backend') === 'auto' ? 'auto' : 'webgpu';
const side = num('size', 1024);
const width = num('w', side);
const cam = { yaw: num('yaw', 0), elev: num('elev', 5), radius: num('radius', 5), cy: num('cy', -0.45), fov: num('fov', 22) };
const timingFrames = num('frames', 300);
const poseSteps = q.has('pose') ? num('pose', 0) : null;
/** `&copies=N`: the character's draw N times a frame (N - 1 plain meshes over the same geometry and material), to check a draw time scales */
const copies = Math.max(1, num('copies', 1));
/** `&gate=0.03`: the fallback's re-sort gate in metres (a measurement of how often an idle re-sorts) */
if (q.has('gate')) (SKIN_RULES.sortGate as { positionM: number }).positionM = num('gate', SKIN_RULES.sortGate.positionM);
const bg = /^[0-9a-f]{6}$/i.test(q.get('bg') ?? '') ? parseInt(q.get('bg') ?? '141519', 16) : 0x141519;

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;
canvas.style.width = `${String(width)}px`;
canvas.style.height = `${String(side)}px`;
statsElement.style.top = `${String(side + 2)}px`;
statsElement.style.bottom = 'auto';
statsElement.style.left = '0';

interface LabState {
  ready: boolean;
  posed: boolean;
  backend: string;
  splats: number;
  shift: number;
  frames: number;
  error?: string;
  timing?: Record<string, number | Record<string, number>>;
  skin?: Record<string, unknown>;
  centers?: () => Promise<Float32Array>;
  centersBase64?: () => Promise<string>;
}
const lab: LabState = { ready: false, posed: false, backend: '', splats: 0, shift: 0, frames: 0 };
(window as unknown as { __lab: LabState }).__lab = lab;

function fail(error: unknown): void {
  const text = error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : String(error);
  lab.error = (lab.error ?? '') + text + '\n';
  errorElement.classList.add('visible');
  errorElement.textContent = lab.error;
  console.error(error);
}
window.addEventListener('error', (event) => fail(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => fail(event.reason));

interface CameraLike {
  position: Vector3;
  fov: number;
  near: number;
  far: number;
  lookAt(v: Vector3): void;
  updateProjectionMatrix(): void;
}

/** The training renderer's orbit: the camera at (yaw, elev, radius) about (0, cy + shift, 0), looking at it. */
function placeCamera(camera: CameraLike, shift: number): void {
  const y = (cam.yaw * Math.PI) / 180;
  const e = (cam.elev * Math.PI) / 180;
  const target = new Vector3(0, cam.cy + shift, 0);
  camera.position.set(
    target.x + cam.radius * Math.cos(e) * Math.sin(y),
    target.y + cam.radius * Math.sin(e),
    target.z + cam.radius * Math.cos(e) * Math.cos(y),
  );
  camera.lookAt(target);
  camera.fov = cam.fov;
  camera.near = 0.01;
  camera.far = 200;
  camera.updateProjectionMatrix();
}

function percentile(values: number[], p: number): number {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return Number.NaN;
  const sorted = [...finite].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? Number.NaN;
}

interface PassTimes {
  /** the compute time outside three per engine frame, the median over the frames read */
  perFrameMs: number;
  /** the same per pass label (the head's expression blend 'gnm_blend', the skin 'aosrig-splat skin', ...) */
  byLabel: Record<string, number>;
  /** how many whole engine frames the read covered */
  frames: number;
}

/**
 * The character's compute passes on WebGPU, per engine frame and per pass:
 * the runtime submits them on the raw device with no timestamps, so the page wraps `beginComputePass`, keeps each
 * pass's label and the engine frame it was encoded in, and reports per-frame medians over whole frames.
 */
function computeTimer(device: GPUDevice, frameOf: () => number): { read: () => Promise<PassTimes | null>; enabled: boolean } {
  if (!device.features.has('timestamp-query')) return { read: () => Promise.resolve(null), enabled: false };
  const MAX = 256;
  const set = device.createQuerySet({ type: 'timestamp', count: MAX * 2 });
  const resolveBuffer = device.createBuffer({ size: MAX * 2 * 8, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
  const readBuffer = device.createBuffer({ size: MAX * 2 * 8, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  let used = 0;
  let reading = false;
  const labels: string[] = [];
  const frames: number[] = [];
  // eslint-disable-next-line @typescript-eslint/unbound-method -- the prototype's own method, called back with its encoder
  const original = GPUCommandEncoder.prototype.beginComputePass;
  GPUCommandEncoder.prototype.beginComputePass = function (this: GPUCommandEncoder, descriptor?: GPUComputePassDescriptor) {
    if (reading || used >= MAX || descriptor?.timestampWrites) return original.call(this, descriptor);
    const k = used++;
    labels[k] = descriptor?.label ?? 'compute';
    frames[k] = frameOf();
    return original.call(this, { ...(descriptor ?? {}), timestampWrites: { querySet: set, beginningOfPassWriteIndex: k * 2, endOfPassWriteIndex: k * 2 + 1 } });
  };
  return {
    enabled: true,
    async read() {
      const n = used;
      if (n === 0) return null;
      reading = true;
      const encoder = device.createCommandEncoder();
      encoder.resolveQuerySet(set, 0, n * 2, resolveBuffer, 0);
      encoder.copyBufferToBuffer(resolveBuffer, 0, readBuffer, 0, n * 2 * 8);
      device.queue.submit([encoder.finish()]);
      await readBuffer.mapAsync(GPUMapMode.READ, 0, n * 2 * 8);
      const times = new BigUint64Array(readBuffer.getMappedRange(0, n * 2 * 8).slice(0));
      readBuffer.unmap();
      const perFrame = new Map<number, { total: number; byLabel: Record<string, number> }>();
      for (let k = 0; k < n; k++) {
        const ms = Number(times[k * 2 + 1] - times[k * 2]) / 1e6;
        const f = frames[k] ?? 0;
        const row = perFrame.get(f) ?? { total: 0, byLabel: {} };
        row.total += ms;
        const label = labels[k] ?? 'compute';
        row.byLabel[label] = (row.byLabel[label] ?? 0) + ms;
        perFrame.set(f, row);
      }
      used = 0;
      reading = false;
      const keys = [...perFrame.keys()].sort((a, b) => a - b);
      const whole = keys.length > 2 ? keys.slice(1, -1) : keys;
      const rows = whole.map((f) => perFrame.get(f)).filter((r) => r !== undefined);
      if (rows.length === 0) return null;
      const byLabel: Record<string, number> = {};
      for (const label of new Set(rows.flatMap((r) => Object.keys(r.byLabel)))) byLabel[label] = percentile(rows.map((r) => r.byLabel[label] ?? 0), 0.5);
      return { perFrameMs: percentile(rows.map((r) => r.total), 0.5), byLabel, frames: rows.length };
    },
  };
}

/** What the module hands the timing loop each frame, and the character's bridge once it exists. */
const frameState: { mainMs: number; frames: number; bridge: CharacterBridge | null; lastAt: number; dts: number[]; mains: number[]; measuring: boolean; stepping: boolean } = {
  mainMs: 0,
  frames: 0,
  bridge: null,
  lastAt: 0,
  dts: [],
  mains: [],
  measuring: false,
  stepping: false,
};

function labModule(): EngineModule {
  return {
    id: 'webgl-lab',
    order: 300,
    async init(ctx: EngineContext) {
      lab.backend = ctx.caps.webgpu ? 'webgpu' : 'webgl';
      ctx.scene.background = new Color(bg);
      if (!packageUrl) throw new Error('add ?package=<character.json url>');
      const descriptor = (await (await fetch(packageUrl)).json()) as { plyToCharacter?: number[]; splatCount?: number };
      lab.shift = descriptor.plyToCharacter?.[7] ?? 0;
      lab.splats = descriptor.splatCount ?? 0;
      placeCamera(ctx.camera, lab.shift);
    },
    update(dt) {
      if (frameState.stepping) return;
      const t0 = performance.now();
      // parity: the animator stands still (dt 0) until the page steps it itself, so both paths pose the same frame
      frameState.bridge?.update(poseSteps === null ? dt : 0);
      frameState.mainMs = performance.now() - t0;
      if (frameState.measuring && frameState.lastAt > 0) {
        frameState.dts.push(t0 - frameState.lastAt);
        frameState.mains.push(frameState.mainMs);
      }
      frameState.lastAt = t0;
      frameState.frames++;
      lab.frames = frameState.frames;
    },
    dispose() {
      frameState.bridge?.dispose();
    },
  };
}

async function run(): Promise<void> {
  initWebGPUPatches({ timestampQuery: true });
  const engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: packageUrl ? [{ id: 'char.exported', type: 'character', src: packageUrl, rig: { backend: 'aosrig-splat' } }] : [],
    },
    modules: [splat(), labModule()],
    renderer: { backend, antialias: false, pixelRatioCap: 1 },
  });
  engine.resize(width, side);
  const renderer = engine.renderer as unknown as {
    trackTimestamp: boolean;
    backend: { device?: GPUDevice; trackTimestamp: boolean; isWebGPUBackend?: boolean; disjoint?: unknown };
    resolveTimestampsAsync(type: string): Promise<number | undefined>;
  };
  let timer: ReturnType<typeof computeTimer> | null = null;
  if (renderer.backend.isWebGPUBackend === true && renderer.backend.device?.features.has('timestamp-query')) {
    renderer.backend.trackTimestamp = true;
    renderer.trackTimestamp = true;
    timer = computeTimer(renderer.backend.device, () => frameState.frames);
  } else if (renderer.backend.isWebGPUBackend !== true && renderer.backend.disjoint) {
    // the fallback's timer query extension, when the browser has it
    renderer.backend.trackTimestamp = true;
    renderer.trackTimestamp = true;
  }
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    capacityPerCharacter: Math.max(32768, lab.splats + 4096),
    shadows: q.get('shadows') === '1' ? 'auto' : false,
    extras: { mouthMesh: 'off', mouth: false },
    warn: (m) => {
      console.info(`[lab] ${m}`);
    },
  });
  frameState.bridge = bridge;
  const ENTITY = 1;
  bridge.spawn({
    entity: ENTITY,
    bundle: engine.assets.resolve('char.exported'),
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    onAttached() {
      if (clipName) bridge.setClipWeights(ENTITY, [clipName], [num('weight', 1)], 1);
      lab.ready = true;
    },
  });
  engine.start();

  /** Every posed centre: the sink's buffer on WebGPU, the reference on WebGL. */
  lab.centers = async () => {
    const entry = bridge.entryOf(ENTITY);
    if (!entry?.runtime) throw new Error('no runtime');
    const webgl = entry.runtime as Partial<WebglAosrigSplat>;
    if (typeof webgl.referenceCenters === 'function') return webgl.referenceCenters();
    const object = engine.scene.getObjectByName('AnimatedSplat');
    if (!object) throw new Error('no sink in the scene');
    const device = getGPUDevice(engine.renderer);
    const buffers = acquireSplatGPUBuffers(engine.renderer, object);
    const bytes = lab.splats * 16;
    const read = device.createBuffer({ size: bytes, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder();
    encoder.copyBufferToBuffer(buffers.center, 0, read, 0, bytes);
    device.queue.submit([encoder.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const centers4 = new Float32Array(read.getMappedRange().slice(0));
    read.unmap();
    read.destroy();
    const out = new Float32Array(lab.splats * 3);
    for (let i = 0; i < lab.splats; i++) {
      out[i * 3] = centers4[i * 4];
      out[i * 3 + 1] = centers4[i * 4 + 1];
      out[i * 3 + 2] = centers4[i * 4 + 2];
    }
    return out;
  };
  lab.centersBase64 = async () => {
    const centers = await (lab.centers as () => Promise<Float32Array>)();
    const bytes = new Uint8Array(centers.buffer, centers.byteOffset, centers.byteLength);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };

  // the timing loop, after the engine's own frame (its rAF callback was registered first)
  const frameMs: number[] = [];
  const mainMs: number[] = [];
  const renderGpu: number[] = [];
  const sortGpu: number[] = [];
  const skinGpu: number[] = [];
  const sortWorker: number[] = [];
  const passGpu: Record<string, number[]> = {};
  let lastAt = performance.now();
  let measuredFrames = 0;
  let readySince = -1;
  let posing = false;
  const tick = async (): Promise<void> => {
    const now = performance.now();
    const dt = now - lastAt;
    lastAt = now;
    let render = Number.NaN;
    let sort = Number.NaN;
    let skin = Number.NaN;
    if (renderer.trackTimestamp) {
      // the fallback's timer queries can stay pending (a disjoint), so a read that takes over half a second is dropped
      const within = <T>(p: Promise<T>): Promise<T | undefined> =>
        Promise.race([p, new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), 500))]);
      render = (await within(renderer.resolveTimestampsAsync('render').catch(() => Number.NaN))) ?? Number.NaN;
      sort = (await within(renderer.resolveTimestampsAsync('compute').catch(() => Number.NaN))) ?? Number.NaN;
    }
    const passes = timer ? await timer.read() : null;
    if (passes) {
      skin = passes.perFrameMs;
      for (const [label, ms] of Object.entries(passes.byLabel)) (passGpu[label] ??= []).push(ms);
    }
    const entry = bridge.entryOf(ENTITY);
    const webglStats = (entry?.runtime as Partial<WebglAosrigSplat> | undefined)?.stats;
    if (webglStats) lab.skin = { ...webglStats };
    if (lab.ready && readySince < 0) {
      readySince = frameState.frames;
      const sink = engine.scene.getObjectByName('WebglSkinnedSplat') ?? engine.scene.getObjectByName('AnimatedSplat');
      const sinkMesh = sink as Mesh | undefined;
      if (sinkMesh?.parent && copies > 1) {
        for (let k = 1; k < copies; k++) {
          const copy = new Mesh(sinkMesh.geometry, sinkMesh.material);
          copy.name = `copy${String(k)}`;
          copy.frustumCulled = false;
          copy.renderOrder = sinkMesh.renderOrder;
          // out of the picture: the vertex stage runs for every point (the skin), no fragment is drawn (`&fill=1` keeps
          // the copies over the character, fragments and all)
          if (q.get('fill') !== '1') copy.position.x = 50 * k;
          sinkMesh.parent.add(copy);
        }
      }
    }
    const warm = lab.ready && frameState.frames > readySince + 30 && (webglStats === undefined || webglStats.ready);
    // parity: the loop stopped, the animator stepped a fixed number of times, one frame drawn
    if (poseSteps !== null && warm && !posing) {
      posing = true;
      engine.stop();
      frameState.stepping = true;
      for (let s = 0; s < poseSteps; s++) bridge.update(1 / 60);
      // the fallback's order and head come from the worker: draw until both have answered for this pose
      const before = webglStats ? { sorts: webglStats.sorts, heads: webglStats.heads } : null;
      // the frame as the engine draws it: through the characters' layer when there is one (the colours as stored)
      const draw = (): void => {
        if (engine.splatLayer) engine.splatLayer.render(engine.scene, engine.camera);
        else engine.renderer.render(engine.scene, engine.camera);
      };
      draw();
      if (webglStats) {
        const runtime = entry?.runtime as WebglAosrigSplat;
        await new Promise<void>((resolve) => {
          const wait = (): void => {
            draw();
            const ok = runtime.stats.sorts > (before?.sorts ?? 0) && !(runtime.stats.sorts === 0);
            if (ok && runtime.stats.lastSortMs > 0) resolve();
            else setTimeout(wait, 50);
          };
          setTimeout(wait, 50);
        });
        draw();
      }
      lab.posed = true;
    }
    frameState.measuring = warm && !posing && frameState.dts.length < timingFrames;
    if (warm && !posing && !lab.timing) {
      measuredFrames++;
      frameMs.push(dt);
      mainMs.push(frameState.mainMs);
      renderGpu.push(render);
      sortGpu.push(sort);
      skinGpu.push(skin);
      if (webglStats) sortWorker.push(webglStats.lastSortMs);
      if (frameState.dts.length >= timingFrames && measuredFrames >= Math.min(timingFrames, 40)) {
        lab.timing = {
          frames: timingFrames,
          frameMsP50: percentile(frameState.dts, 0.5),
          frameMsP95: percentile(frameState.dts, 0.95),
          mainSkinMsP50: percentile(frameState.mains, 0.5),
          mainSkinMsP95: percentile(frameState.mains, 0.95),
          readbackLoopMsP50: percentile(frameMs, 0.5),
          gpuSamples: renderGpu.length,
          renderGpuMsP50: percentile(renderGpu, 0.5),
          renderGpuMsP95: percentile(renderGpu, 0.95),
          sortGpuMsP50: percentile(sortGpu, 0.5),
          skinGpuMsP50: percentile(skinGpu, 0.5),
          skinGpuMsP95: percentile(skinGpu, 0.95),
          gpuTotalMsP50: percentile(renderGpu.map((r, i) => (Number.isFinite(r) ? r : 0) + (Number.isFinite(sortGpu[i]) ? sortGpu[i] : 0) + (Number.isFinite(skinGpu[i]) ? skinGpu[i] : 0)), 0.5),
          passMsP50: Object.fromEntries(Object.entries(passGpu).map(([label, ms]) => [label, percentile(ms, 0.5)])),
          sortWorkerMsP50: percentile(sortWorker, 0.5),
          sortWorkerMsMax: sortWorker.length ? Math.max(...sortWorker) : Number.NaN,
          sorts: webglStats?.sorts ?? Number.NaN,
          heads: webglStats?.heads ?? Number.NaN,
        };
      }
    }
    statsElement.textContent = [
      `engine ${lab.backend} · ${lab.splats.toLocaleString()} points · ${clipName ? `clip ${clipName}` : 'rest'}${poseSteps !== null ? ` · pose ${String(poseSteps)} steps` : ''}`,
      `yaw ${String(cam.yaw)} elev ${String(cam.elev)} radius ${String(cam.radius)} cy ${String(cam.cy)} fov ${String(cam.fov)} · ${String(width)}x${String(side)}`,
      lab.timing
        ? `frame ${Number(lab.timing.frameMsP50).toFixed(2)} ms · gpu draw ${Number(lab.timing.renderGpuMsP50).toFixed(2)} sort ${Number(lab.timing.sortGpuMsP50).toFixed(2)} compute ${Number(lab.timing.skinGpuMsP50).toFixed(2)} (${Object.entries(lab.timing.passMsP50 ?? {}).map(([k, v]) => `${k} ${Number(v).toFixed(2)}`).join(', ')}) · main ${Number(lab.timing.mainSkinMsP50).toFixed(2)}${webglStats ? ` · worker sort ${Number(lab.timing.sortWorkerMsP50).toFixed(1)} ms x${String(Number(lab.timing.sorts))}` : ''}`
        : `frame ${String(frameState.frames)}${lab.ready ? (lab.posed ? ' · posed' : ' · measuring') : ' · loading'}${webglStats ? ` · sorts ${String(webglStats.sorts)} (${webglStats.lastSortMs.toFixed(1)} ms) heads ${String(webglStats.heads)}` : ''}`,
    ].join('\n');
    requestAnimationFrame(() => void tick());
  };
  requestAnimationFrame(() => void tick());
}

run().catch(fail);
