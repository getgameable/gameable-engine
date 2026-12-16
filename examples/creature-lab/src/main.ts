/**
 * The creature lab: a creature package (`kind: "creature"`: its own skeleton, its skin, its own moves, no
 * registered head) through the character bridge, exactly as a game draws one: standing, playing one of its own moves
 * by name, walking to a spot (the game's velocity and `set-character-state`, which blend its own walk by speed),
 * looking at a point, and with `&physics=1` standing on a floor the physics knows, its ragdoll made from its own
 * skeleton, hit and down. On WebGPU (the compute skin, `&deform=wgsl` the WGSL one) or the WebGL fallback.
 *
 * | Address | What runs |
 * | --- | --- |
 * | `?package=<character.json url>` | The creature through the bridge |
 * | `&clip=<name>&weight=1` | One of its moves by name (`idle`, `walk`, `look` ...); without it the bridge's own blend |
 * | `&walk=<x>,<z>&speed=1` | Walk to the spot at that speed (metres a second), facing the way it goes; `&start=step` from the first step |
 * | `&look=<x>,<y>,<z>` | Look at the point |
 * | `&backend=webgl`, `&deform=wgsl` | The WebGL fallback; the WGSL compute skin |
 * | `&physics=1` | A floor the physics knows and the creature's ragdoll (`__lab.hit()` floors it) |
 * | `&yaw=30&elev=12&radius=4&tx=0&ty=0.8&tz=0.4&fov=30&size=768&w=1024` | The camera (an orbit about the target) and the canvas |
 * | `&frames=300` | The timing sheet's length |
 * | `&freeze=1` | Nothing moves until the first step: an exact frame, the same on every run (the before-and-after check) |
 *
 * `window.__lab`: `ready` once drawn, `info` (joints, moves, the ragdoll's parts), `timing` once measured, `error`;
 * `step(n)` stops the loop and moves the page on by `n` frames of 1/60 s, then draws one (the capture script's clip);
 * `hit(strength)` and `fall()` on the ragdoll.
 */
import {
  createEngine,
  initWebGPUPatches,
  type EngineContext,
  type EngineModule,
} from 'gameable/core';
import { loadAosrigSplatBundle, somaClipFeet, type WebglAosrigSplat } from 'gameable/character';
import { physics } from 'gameable/physics';
import { acquireSplatGPUBuffers, getGPUDevice, splat } from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import {
  Color,
  GridHelper,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Vector3,
} from 'three/webgpu';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number =>
  q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d;
const list = (k: string): number[] | null => {
  const v = q.get(k);
  if (!v) return null;
  const n = v.split(',').map(Number);
  return n.every(Number.isFinite) ? n : null;
};
const packageUrl = q.get('package');
const clipName = q.get('clip');
const backend = q.get('backend') === 'webgl' ? 'webgl' : 'webgpu';
const deform = q.get('deform') === 'wgsl' ? 'wgsl' : 'tsl';
const side = num('size', 768);
const width = num('w', side);
const walkTo = list('walk');
const lookAt = list('look');
const speed = num('speed', 1);
const withPhysics = q.get('physics') === '1';
/** `&start=step`: the walk starts at the first `__lab.step` (a clip from its first frame); else once it stands. */
const startOnStep = q.get('start') === 'step';
/** `&freeze=1`: nothing moves until the first `__lab.step` (a picture of an exact frame, the same on every run). */
const freeze = q.get('freeze') === '1';
const cam = {
  yaw: num('yaw', 30),
  elev: num('elev', 12),
  radius: num('radius', 4),
  fov: num('fov', 30),
  target: new Vector3(num('tx', 0), num('ty', 0.8), num('tz', 0.4)),
};
const timingFrames = num('frames', 300);
/** The physics' static layer, as the ragdoll page's floor has it. */
const STATIC_LAYER = 1 << 1;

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
  backend: string;
  frames: number;
  error?: string;
  info?: Record<string, unknown>;
  timing?: Record<string, number>;
  walker?: { x: number; z: number; yaw: number; arrived: boolean };
  step?: (n: number) => Promise<void>;
  hit?: (strength: 'small' | 'big' | number) => string | null;
  /** Each of the package's moves as the walk blend reads it: its stated speed, its feet's travel and lowest reach. */
  moves?: () => Promise<
    { name: string; speed: number; locomotion: boolean; travel: number; low: number }[]
  >;
  /** Where a joint is now, world metres (the bridge's `jointOf`), or null. */
  jointAt?: (name: string) => [number, number, number] | null;
  /** WebGPU: the SHA-256 of each of the character's four point buffers as last drawn (an exact pose's fingerprint). */
  sinkHash?: () => Promise<Record<string, string>>;
  fall?: () => void;
}
const lab: LabState = { ready: false, backend: '', frames: 0 };
(window as unknown as { __lab: LabState }).__lab = lab;

function fail(error: unknown): void {
  const text =
    error instanceof Error
      ? `${error.name}: ${error.message}\n${error.stack ?? ''}`
      : String(error);
  lab.error = (lab.error ?? '') + text + '\n';
  errorElement.classList.add('visible');
  errorElement.textContent = lab.error;
  console.error(error);
}
window.addEventListener('error', (event) => fail(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => fail(event.reason));

function percentile(values: number[], p: number): number {
  const finite = values.filter((v) => Number.isFinite(v));
  if (finite.length === 0) return Number.NaN;
  const sorted = [...finite].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))] ?? Number.NaN;
}

const ENTITY = 1;
/** The entity's own object, as an engine adapter gives a spawned entity: the walk moves it. */
const walker = new Group();
walker.name = 'creature';
const state: {
  bridge: CharacterBridge | null;
  stepping: boolean;
  mainMs: number;
  dts: number[];
  mains: number[];
  lastAt: number;
} = {
  bridge: null,
  stepping: false,
  mainMs: 0,
  dts: [],
  mains: [],
  lastAt: 0,
};

/**
 * One step of the page: the walk (the game's part: move the entity toward the spot, say the velocity), then the
 * bridge (the animator, the skin).
 *
 * @param dt Seconds.
 */
function advance(dt: number): void {
  const bridge = state.bridge;
  if (!bridge) return;
  if (walkTo && lab.ready && (!startOnStep || state.stepping)) {
    const dx = (walkTo[0] ?? 0) - walker.position.x;
    const dz = (walkTo[1] ?? 0) - walker.position.z;
    const dist = Math.hypot(dx, dz);
    // slow down over the last half metre, as a game's arrival does
    const v = Math.min(speed, dist * 2);
    if (dist > 0.02) {
      const vx = (dx / dist) * v;
      const vz = (dz / dist) * v;
      walker.position.x += vx * dt;
      walker.position.z += vz * dt;
      walker.rotation.y = Math.atan2(dx, dz);
      bridge.setState(ENTITY, 'walk', { x: vx, y: 0, z: vz }, true);
    } else bridge.setState(ENTITY, 'idle', { x: 0, y: 0, z: 0 }, true);
    lab.walker = {
      x: walker.position.x,
      z: walker.position.z,
      yaw: walker.rotation.y,
      arrived: dist <= 0.02,
    };
  }
  bridge.update(dt);
}

function labModule(): EngineModule {
  return {
    id: 'creature-lab',
    order: 300,
    init(ctx: EngineContext) {
      lab.backend = ctx.caps.webgpu ? 'webgpu' : 'webgl';
      ctx.scene.background = new Color(0x141519);
      const grid = new GridHelper(20, 20, 0x3a3b44, 0x26272e);
      grid.position.y = 0.001;
      ctx.scene.add(grid);
      const floor = new Mesh(new PlaneGeometry(20, 20), new MeshBasicMaterial({ color: 0x1a1b20 }));
      floor.rotation.x = -Math.PI / 2;
      ctx.scene.add(floor);
      const y = (cam.yaw * Math.PI) / 180;
      const e = (cam.elev * Math.PI) / 180;
      ctx.camera.position.set(
        cam.target.x + cam.radius * Math.cos(e) * Math.sin(y),
        cam.target.y + cam.radius * Math.sin(e),
        cam.target.z + cam.radius * Math.cos(e) * Math.cos(y),
      );
      ctx.camera.lookAt(cam.target);
      ctx.camera.fov = cam.fov;
      ctx.camera.near = 0.02;
      ctx.camera.far = 200;
      ctx.camera.updateProjectionMatrix();
    },
    update(dt) {
      const t0 = performance.now();
      advance(freeze && !state.stepping ? 0 : dt);
      if (state.stepping) return;
      state.mainMs = performance.now() - t0;
      if (lab.ready && state.lastAt > 0 && state.dts.length < timingFrames) {
        state.dts.push(t0 - state.lastAt);
        state.mains.push(state.mainMs);
      }
      state.lastAt = t0;
      lab.frames++;
    },
    dispose() {
      state.bridge?.dispose();
    },
  };
}

async function run(): Promise<void> {
  if (!packageUrl) throw new Error('add ?package=<character.json url>');
  initWebGPUPatches();
  const engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [
        {
          id: 'char.creature',
          type: 'character',
          src: packageUrl,
          rig: { backend: 'aosrig-splat' },
        },
      ],
    },
    modules: [
      ...(withPhysics ? [physics({ gravity: [0, -9.81, 0], wasmUrl: joltWasmUrl })] : []),
      splat(),
      labModule(),
    ],
    renderer: { backend, antialias: false, pixelRatioCap: 1 },
  });
  engine.resize(width, side);
  if (withPhysics) {
    engine.get('physics').addBody({
      id: 1,
      shape: 'box',
      dims: [30, 0.5, 30],
      position: [0, -0.5, 0],
      rotation: [0, 0, 0, 1],
      mass: 0,
      kind: 'static',
      layer: STATIC_LAYER,
      mask: 0xffff,
      friction: 0.8,
      restitution: 0,
    });
  }
  const descriptor = (await (await fetch(packageUrl)).json()) as { splatCount?: number };
  const said: string[] = [];
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    capacityPerCharacter: Math.max(32768, (descriptor.splatCount ?? 0) + 4096),
    shadows: false,
    deform,
    ragdoll: withPhysics,
    warn: (m) => {
      said.push(m);
      console.info(`[lab] ${m}`);
    },
  });
  state.bridge = bridge;
  engine.scene.add(walker);
  bridge.spawn({
    entity: ENTITY,
    bundle: engine.assets.resolve('char.creature'),
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    parent: walker,
    onAttached() {
      if (clipName) bridge.setClipWeights(ENTITY, [clipName], [num('weight', 1)], 1);
      if (lookAt)
        bridge.lookAt(ENTITY, { x: lookAt[0] ?? 0, y: lookAt[1] ?? 0, z: lookAt[2] ?? 0 }, 1);
      const entry = bridge.entryOf(ENTITY);
      const ragdoll = (
        entry as unknown as {
          ragdoll?: {
            plan?: { parts: { name: string; region: string; mass: number }[]; mass: number };
          } | null;
        }
      )?.ragdoll;
      lab.info = {
        kind: entry?.kind,
        clips: entry?.clips,
        warnings: said,
        ragdoll: ragdoll?.plan
          ? {
              parts: ragdoll.plan.parts.length,
              kg: Math.round(ragdoll.plan.mass),
              parts_kg: ragdoll.plan.parts.map((p) => `${p.name} ${p.region} ${p.mass.toFixed(1)}`),
            }
          : null,
      };
      lab.ready = true;
    },
  });
  engine.start();

  const draw = (): void => {
    if (engine.splatLayer) engine.splatLayer.render(engine.scene, engine.camera);
    else engine.renderer.render(engine.scene, engine.camera);
  };
  // The page's own clock while it is stepped: the engine's whole frame (the physics' fixed steps, the walk, the
  // bridge, the drawing) at 1/60 s a frame, whatever the browser's pace.
  let virtualMs = 0;
  // the engine's whole frame (the public interface leaves it out; the running engine has it)
  const frame = (engine as unknown as { step(nowMs: number): unknown }).step.bind(engine);
  lab.step = async (n: number) => {
    if (!state.stepping) {
      engine.stop();
      state.stepping = true;
      engine.loop.reset();
      virtualMs = performance.now();
      frame(virtualMs);
    }
    for (let s = 0; s < n; s++) {
      virtualMs += 1000 / 60;
      frame(virtualMs);
    }
    // the fallback's order comes from its worker: draw until it has answered for this pose
    const runtime = bridge.entryOf(ENTITY)?.runtime as Partial<WebglAosrigSplat> | undefined;
    const stats = runtime?.stats;
    if (stats) {
      const before = stats.sorts;
      const t0 = performance.now();
      while (stats.sorts <= before && performance.now() - t0 < 1500) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        draw();
      }
      await new Promise((resolve) => setTimeout(resolve, 30));
      draw();
    }
  };
  lab.hit = (strength) => {
    const chest = bridge.jointOf(ENTITY, 'Chest') ?? bridge.jointOf(ENTITY, 'Hips');
    const at = chest ? chest.position : new Vector3(walker.position.x, 0.8, walker.position.z);
    return bridge.hit(ENTITY, { at: [at.x, at.y, at.z], direction: [1, 0, 0], strength });
  };
  lab.sinkHash = async () => {
    const object = engine.scene.getObjectByName('AnimatedSplat');
    if (!object) throw new Error('no point buffers in the scene (the WebGL fallback has none)');
    const device = getGPUDevice(engine.renderer);
    const buffers = acquireSplatGPUBuffers(engine.renderer, object) as unknown as Record<
      string,
      GPUBuffer
    >;
    const out: Record<string, string> = {};
    for (const key of ['center', 'covarianceA', 'covarianceB', 'color']) {
      const source = buffers[key];
      // each buffer whole (they hold 16 or 4 bytes a point, and room for more)
      const bytes = source.size;
      const read = device.createBuffer({
        size: bytes,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
      const encoder = device.createCommandEncoder();
      encoder.copyBufferToBuffer(source, 0, read, 0, bytes);
      device.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      const digest = await crypto.subtle.digest('SHA-256', read.getMappedRange().slice(0));
      read.unmap();
      read.destroy();
      out[key] = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    return out;
  };
  lab.moves = async () => {
    const bundle = await loadAosrigSplatBundle(new URL(packageUrl, location.href).href, undefined, {
      mouth: false,
    });
    const soma = bundle.soma;
    if (!soma) return [];
    return soma.clips.map((clip) => {
      const feet = somaClipFeet(clip, soma.skeleton);
      return {
        name: clip.name,
        speed: clip.speed,
        locomotion: clip.locomotion,
        travel: feet.travel,
        low: feet.low,
      };
    });
  };
  lab.jointAt = (name) => {
    const joint = bridge.jointOf(ENTITY, name);
    return joint ? [joint.position.x, joint.position.y, joint.position.z] : null;
  };
  lab.fall = () => {
    bridge.fall(ENTITY);
  };

  const tick = (): void => {
    if (lab.ready && !lab.timing && state.dts.length >= timingFrames) {
      lab.timing = {
        frames: state.dts.length,
        frameMsP50: percentile(state.dts, 0.5),
        frameMsP95: percentile(state.dts, 0.95),
        mainMsP50: percentile(state.mains, 0.5),
        mainMsP95: percentile(state.mains, 0.95),
      };
    }
    const t = lab.timing;
    statsElement.textContent = [
      `engine ${lab.backend} (${deform}) · ${(descriptor.splatCount ?? 0).toLocaleString()} points · ${clipName ? `move ${clipName}` : walkTo ? `walk to ${walkTo.join(', ')}` : 'standing'}`,
      t
        ? `frame ${t.frameMsP50.toFixed(2)} ms (95%: ${t.frameMsP95.toFixed(2)}) · animation and skin on the page ${t.mainMsP50.toFixed(2)} ms`
        : `frame ${String(lab.frames)}${lab.ready ? ' · measuring' : ' · loading'}`,
    ].join('\n');
    if (!state.stepping) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

run().catch(fail);
