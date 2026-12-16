/**
 * The hair lab: one exported character drawn on one of the two doors, strand hair on or
 * off, playing a clip; the frame time and the hair runtime's time measured each frame; a 60 fps recording of the
 * canvas on request. The proof clips HE-1 (the three.js door), HE-2 (the bridge) and HE-3 come from it.
 *
 *   ?character=<character.json URL>   the package
 *   &door=three|bridge                 gameable/three's loadGameableCharacter, or the bridge a game uses
 *   &hair=1|0                          the strands on (default) or the hair as captured
 *   &cloth=1|0                         the cloth on (default) or the clothes as captured
 *   &shape=size-aware|studio|full-opacity|engine   the bridge door's point shape (the engine's look by default)
 *   &substeps=6&iterations=2           the cloth solver's own settings (its defaults), through cloth.setParams
 *   &clip=ual_jog_fwd                  the clip, looped, started by record() (the character idles until then)
 *   &w=960&h=1080                      the canvas
 *
 * window.__lab: ready, error, frames, frameMs[] and hairMs[] (the last 600 frames), slots, rows, strands,
 * play(clip), record(seconds) -> base64 webm of the canvas at 60 fps.
 */
import { createEngine, type EngineContext, type EngineModule } from 'gameable/core';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import { splat } from 'gameable/splat';
import { loadGameableCharacter, type GameableCharacter } from 'gameable/three';
import {
  Color,
  HemisphereLight,
  PerspectiveCamera,
  Scene,
  Timer,
  Vector3,
  WebGPURenderer,
} from 'three/webgpu';

const q = new URLSearchParams(location.search);
const characterUrl = q.get('character');
const door = q.get('door') === 'bridge' ? 'bridge' : 'three';
const hairOn = q.get('hair') !== '0';
const clothOn = q.get('cloth') !== '0';
const substeps = q.get('substeps') === null ? null : Number(q.get('substeps'));
const iterations = q.get('iterations') === null ? null : Number(q.get('iterations'));
const shapeWord = q.get('shape');
const pointShape =
  shapeWord === 'studio' ||
  shapeWord === 'full-opacity' ||
  shapeWord === 'engine' ||
  shapeWord === 'size-aware'
    ? shapeWord
    : undefined;
const clipName = q.get('clip') ?? 'ual_jog_fwd';
const width = Number(q.get('w') ?? 960);
const height = Number(q.get('h') ?? 1080);
const KEEP = 600;

interface LabState {
  ready: boolean;
  error?: string;
  door: string;
  hair: boolean;
  cloth: boolean;
  backend: string;
  frames: number;
  frameMs: number[];
  hairMs: number[];
  clothMs: number[];
  clothPoints: number;
  clothVertices: number;
  clothTriangles: number;
  clothHidden: number;
  clothFill: number;
  clothThreaded: boolean;
  clothPageMs: number[];
  clothParts: { body: number; grid: number; solver: number };
  clothStretch: { p50: number; p95: number; p99: number; max: number; over110: number } | null;
  slots: number;
  rows: number;
  strands: number;
  play(clip: string): void;
  record(seconds: number): Promise<string>;
}

const status = document.getElementById('status')!;
const canvas = document.createElement('canvas');
canvas.width = width;
canvas.height = height;
document.body.prepend(canvas);

const lab: LabState = {
  ready: false,
  door,
  hair: hairOn,
  cloth: clothOn,
  backend: '',
  frames: 0,
  frameMs: [],
  hairMs: [],
  clothMs: [],
  clothPoints: 0,
  clothVertices: 0,
  clothTriangles: 0,
  clothHidden: 0,
  clothFill: 0,
  clothThreaded: false,
  clothPageMs: [],
  clothParts: { body: 0, grid: 0, solver: 0 },
  clothStretch: null,
  slots: 0,
  rows: 0,
  strands: 0,
  play: () => undefined,
  record,
};
(window as unknown as { __lab: LabState }).__lab = lab;

function fail(error: unknown): void {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  lab.error = (lab.error ?? '') + text + '\n';
  status.textContent = lab.error;
  console.error(error);
}
window.addEventListener('error', (event) => fail(event.error ?? event.message));
window.addEventListener('unhandledrejection', (event) => fail(event.reason));

/** One frame's measurements: the time since the last frame and the hair runtime's milliseconds. */
let lastAt = -1;
function measure(hairMs: number, clothMs: number, clothPageMs = 0): void {
  const now = performance.now();
  if (lastAt >= 0) {
    lab.frameMs.push(now - lastAt);
    lab.hairMs.push(hairMs);
    lab.clothMs.push(clothMs);
    lab.clothPageMs.push(clothPageMs);
    if (lab.frameMs.length > KEEP) {
      lab.frameMs.splice(0, lab.frameMs.length - KEEP);
      lab.hairMs.splice(0, lab.hairMs.length - KEEP);
      lab.clothMs.splice(0, lab.clothMs.length - KEEP);
      lab.clothPageMs.splice(0, lab.clothPageMs.length - KEEP);
    }
  }
  lastAt = now;
  lab.frames++;
  if (lab.frames % 30 === 0 && lab.frameMs.length) {
    const mean = lab.frameMs.reduce((a, b) => a + b, 0) / lab.frameMs.length;
    const hair = lab.hairMs.reduce((a, b) => a + b, 0) / lab.hairMs.length;
    const cloth = lab.clothMs.reduce((a, b) => a + b, 0) / lab.clothMs.length;
    status.textContent = `${door} door, hair ${hairOn ? 'on' : 'off'}, cloth ${clothOn ? 'on' : 'off'}: frame ${mean.toFixed(1)} ms, hair ${hair.toFixed(2)} ms, cloth ${cloth.toFixed(2)} ms, ${String(lab.clothPoints)} cloth points`;
  }
}

/** The canvas captured at 60 fps for `seconds`, as a base64 webm. */
async function record(seconds: number): Promise<string> {
  const stream = canvas.captureStream(60);
  const recorder = new MediaRecorder(stream, {
    mimeType: 'video/webm;codecs=vp9',
    videoBitsPerSecond: 24_000_000,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => {
      resolve();
    };
  });
  lab.frameMs.length = 0;
  lab.hairMs.length = 0;
  lab.clothMs.length = 0;
  lab.clothPageMs.length = 0;
  // the clip starts with the recording, so two recordings start it at the same phase
  lab.play(clipName);
  recorder.start(250);
  await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
  recorder.stop();
  await stopped;
  const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** The cloth's counts into the lab state. */
function noteCloth(
  cloth: {
    points: number;
    vertices: number;
    triangles: number;
    hidden: number;
    fill: number;
    threaded: boolean;
    setParams(params: { substeps?: number; iterations?: number }): void;
  } | null,
): void {
  lab.clothPoints = cloth?.points ?? 0;
  lab.clothVertices = cloth?.vertices ?? 0;
  lab.clothTriangles = cloth?.triangles ?? 0;
  lab.clothHidden = cloth?.hidden ?? 0;
  lab.clothFill = cloth?.fill ?? 0;
  lab.clothThreaded = cloth?.threaded ?? false;
  if (cloth && (substeps !== null || iterations !== null))
    cloth.setParams({
      ...(substeps !== null && substeps > 0 ? { substeps } : {}),
      ...(iterations !== null && iterations > 0 ? { iterations } : {}),
    });
}

/** The camera for a standing character: knees to crown, from the front. */
function frame(camera: PerspectiveCamera): void {
  camera.fov = 35;
  camera.aspect = width / height;
  camera.near = 0.05;
  camera.far = 100;
  camera.position.set(0, 1.15, 2.7);
  camera.lookAt(new Vector3(0, 1.05, 0));
  camera.updateProjectionMatrix();
}

async function threeDoor(url: string): Promise<void> {
  const renderer = new WebGPURenderer({ canvas, antialias: true });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  await renderer.init();
  lab.backend = 'webgpu';
  const scene = new Scene();
  scene.background = new Color(0x20232a);
  scene.add(new HemisphereLight(0xffffff, 0x404040, 1.2));
  const camera = new PerspectiveCamera();
  frame(camera);
  let character: GameableCharacter | null = null;
  const timer = new Timer();
  void renderer.setAnimationLoop((time) => {
    timer.update(time);
    const dt = timer.getDelta();
    character?.update(dt, camera);
    renderer.render(scene, camera);
    measure(character?.hair?.ms ?? 0, character?.cloth?.ms ?? 0, character?.cloth?.pageMs ?? 0);
    if (character?.cloth) {
      lab.clothParts = character.cloth.parts;
      if (lab.frames % 6 === 0) lab.clothStretch = character.cloth.stretch();
    }
  });
  const loaded = await loadGameableCharacter(renderer, url, {
    castShadow: false,
    hair: hairOn,
    cloth: clothOn,
    onProgress: (bytes, total) => {
      status.textContent = `Loading… ${(bytes / 1e6).toFixed(0)} of ${(total / 1e6).toFixed(0)} MB`;
    },
  });
  scene.add(loaded.object3D);
  character = loaded;
  lab.slots = loaded.hair?.slots ?? 0;
  lab.rows = loaded.hair?.rows ?? 0;
  lab.strands = loaded.hair?.strands ?? 0;
  noteCloth(loaded.cloth);
  lab.play = (clip) => {
    loaded.play(clip, { loop: true, fade: 0.1 });
  };
  lab.ready = true;
}

async function bridgeDoor(url: string): Promise<void> {
  let bridge: CharacterBridge | null = null;
  const module: EngineModule = {
    id: 'hair-lab',
    order: 300,
    init(ctx: EngineContext) {
      lab.backend = ctx.caps.webgpu ? 'webgpu' : 'webgl';
      if (!ctx.caps.webgpu) throw new Error('the hair lab needs WebGPU');
      ctx.scene.background = new Color(0x20232a);
      frame(ctx.camera);
    },
    update(dt) {
      bridge?.update(dt);
      const entry = bridge?.entryOf(1);
      measure(entry?.hair?.ms ?? 0, entry?.cloth?.ms ?? 0, entry?.cloth?.pageMs ?? 0);
      if (entry?.cloth) {
        lab.clothParts = entry.cloth.parts;
        if (lab.frames % 6 === 0) lab.clothStretch = entry.cloth.stretch();
      }
    },
    dispose() {
      bridge?.dispose();
    },
  };
  const engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [{ id: 'hero', type: 'character', src: url, rig: { backend: 'aosrig-splat' } }],
    },
    modules: [splat(), module],
    renderer: { backend: 'webgpu', antialias: false, pixelRatioCap: 1 },
  });
  engine.resize(width, height);
  bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    extras: { hair: hairOn, cloth: clothOn, ...(pointShape !== undefined ? { pointShape } : {}) },
    warn: (message) => {
      console.warn(message);
    },
  });
  const ready = bridge;
  lab.play = (clip) => {
    ready.setClipWeights(1, [clip], [1], 0.2);
  };
  bridge.spawn({
    entity: 1,
    bundle: engine.assets.resolve('hero'),
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    onAttached() {
      const entry = ready.entryOf(1);
      lab.slots = entry?.hair?.slots ?? 0;
      lab.rows = entry?.hair?.rows ?? 0;
      lab.strands = entry?.hair?.strands ?? 0;
      noteCloth(entry?.cloth ?? null);
      lab.ready = true;
    },
  });
  engine.start();
}

try {
  if (characterUrl === null) throw new Error('add ?character=<a character.json URL>');
  await (door === 'bridge' ? bridgeDoor(characterUrl) : threeDoor(characterUrl));
} catch (error) {
  fail(error);
}
