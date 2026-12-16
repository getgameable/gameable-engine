/**
 * Reading Monster in the engine: a two-legged creature rigged by hand in the studio, exported by the
 * studio's own exporter as a creature package with his drawn face (`face2d.json`), standing, walking and saying a
 * line in his own voice with his drawn mouth and eye, as a game would draw him.
 *
 * | Address | What runs |
 * | --- | --- |
 * | `?package=<character.json url>` | The character through the bridge, his drawn face hung on his head joint |
 * | `&line=<line.json url>` | A line he says: the conversation service's sentences (sound and the 52 face weights) |
 * | `&show=1` | The show: standing, a walk out and back with its turns, then the line, facing the camera |
 * | `&id=RM-E1&title=...` | The label drawn on the picture (an id and a title) |
 * | `&yaw=20&elev=8&radius=5&tx=0&ty=0.8&tz=0&fov=30&size=720&w=1280` | The camera and the canvas |
 *
 * `window.__lab`: `ready`, `info`, `error`, `step(n)` (the engine's whole frame n times at 1/60 s, then one picture),
 * `showAt` (seconds into the show), `face` (what each drawn feature shows), `talkAt` (when the line starts) and
 * `lineSeconds`.
 */
import {
  createEngine,
  initWebGPUPatches,
  type EngineContext,
  type EngineModule,
} from 'gameable/core';
import {
  arkitWeights,
  createDrawnFace,
  parseDrawnFace,
  type DrawnFace,
  type LipFrame,
  type WebglAosrigSplat,
} from 'gameable/character';
import { splat } from 'gameable/splat';
import { createCharacterBridge, type CharacterBridge } from 'gameable/host/characters';
import {
  BoxGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  HemisphereLight,
  Group,
  Mesh,
  MeshStandardMaterial,
  Vector3,
} from 'three/webgpu';

const q = new URLSearchParams(location.search);
const num = (k: string, d: number): number =>
  q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : d;
const packageUrl = q.get('package');
const lineUrl = q.get('line');
const show = q.get('show') === '1';
/** `&heading=<degrees>`: which way he faces when he stands (the camera's side by default). */
const heading = q.has('heading') ? num('heading', 0) : null;
/** `&noface=1`: the points alone, to see which marks are theirs; `&lead=<m>`: the face's depth lead. */
const noface = q.get('noface') === '1';
/** `&box=x,y,z,w,h,d`: a box standing in the room (something in front of him). */
const box = (q.get('box') ?? '').split(',').map(Number);
const side = num('size', 720);
const width = num('w', 1280);
const cam = {
  yaw: num('yaw', 20),
  elev: num('elev', 8),
  radius: num('radius', 5),
  fov: num('fov', 30),
  target: new Vector3(num('tx', 0), num('ty', 0.8), num('tz', 0)),
};

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;
const labelElement = document.getElementById('label') as HTMLElement;
const captionElement = document.getElementById('caption') as HTMLElement;
canvas.style.width = `${String(width)}px`;
canvas.style.height = `${String(side)}px`;
// the show is a picture with its id, its title and what he does: nothing else on it
if (show || q.has('id')) statsElement.style.display = 'none';
labelElement.style.width = `${String(width - 32)}px`;
captionElement.style.top = `${String(side - 52)}px`;
captionElement.style.width = `${String(width - 32)}px`;
labelElement.textContent = `${q.get('id') ?? 'RM-E'}  ${q.get('title') ?? 'Reading Monster in the engine'}`;

interface LabState {
  ready: boolean;
  frames: number;
  error?: string;
  info?: Record<string, unknown>;
  step?: (n: number) => Promise<void>;
  showAt: number;
  talkAt: number;
  lineSeconds: number;
  face?: Readonly<Record<string, string>>;
  phase?: string;
  walker?: { x: number; z: number; yaw: number };
}
const lab: LabState = { ready: false, frames: 0, showAt: 0, talkAt: 0, lineSeconds: 0 };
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

// ------------------------------------------------------------------------------------------------- the line
interface LineFile {
  said: string;
  sentences: { text: string; audio: string; frames: { t: number; w: number[] }[] }[];
}
/** A sentence of the line on the line's own clock: where it starts, its frames, its loudness. */
interface Sentence {
  text: string;
  at: number;
  seconds: number;
  frames: { t: number; w: number[] }[];
  levels: Float32Array;
  pcm: Int16Array;
}
const GAP_S = 0.3;
const LEVEL_STEP = 1 / 50;

/**
 * A sentence's sound as samples: the conversation service sends PCM16 raw or raw-deflated, unmarked (the engine's
 * relay reads it so: conversation `decodeConvorcherAudio`); the inflated bytes are taken when they are the longer.
 */
async function pcmOf(b64: string): Promise<Int16Array> {
  const bin = atob(b64);
  let bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    const inflated = new Uint8Array(await new Response(stream).arrayBuffer());
    if (inflated.length > bytes.length + 64) bytes = inflated;
  } catch {
    // not deflated: the bytes are the samples
  }
  return new Int16Array(bytes.buffer, 0, Math.floor(bytes.length / 2));
}

/** Its loudness, fifty a second, on the level meter's scale (the conversation package's `voiceLoudness`). */
function levelsOf(pcm: Int16Array): Float32Array {
  const per = 16000 * LEVEL_STEP;
  const n = Math.ceil(pcm.length / per);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    let c = 0;
    for (let k = i * per; k < Math.min(pcm.length, (i + 1) * per); k++) {
      const v = pcm[k] / 32768;
      s += v * v;
      c++;
    }
    const rms = Math.sqrt(s / Math.max(1, c));
    const db = 20 * Math.log10(Math.max(1e-6, rms));
    out[i] = Math.max(0, Math.min(1, (db + 50) / 40));
  }
  return out;
}

async function readLine(file: LineFile): Promise<Sentence[]> {
  let at = 0;
  const out: Sentence[] = [];
  for (const s of file.sentences) {
    const pcm = await pcmOf(s.audio);
    const seconds = pcm.length / 16000;
    out.push({ text: s.text, at, seconds, frames: s.frames, levels: levelsOf(pcm), pcm });
    at += seconds + GAP_S;
  }
  return out;
}

/** The face weights at `t` seconds of the line, null between its sentences. */
function weightsAt(line: Sentence[], t: number): ReturnType<typeof arkitWeights> | null {
  for (const s of line) {
    if (t < s.at || t > s.at + s.seconds) continue;
    const local = t - s.at;
    let k = 0;
    while (k + 1 < s.frames.length && s.frames[k + 1].t <= local) k++;
    return s.frames[k] ? arkitWeights(s.frames[k].w) : null;
  }
  return null;
}

/** Every frame of the line as the drawn mouth's plan reads it: its time, its weights, its loudness. */
function lipFrames(line: Sentence[]): LipFrame[] {
  const out: LipFrame[] = [];
  for (const s of line)
    for (const f of s.frames) {
      const level = s.levels[Math.min(s.levels.length - 1, Math.floor(f.t / LEVEL_STEP))];
      out.push({ t: s.at + f.t, w: arkitWeights(f.w), loud: f.t <= s.seconds ? level : 0 });
    }
  return out;
}

// ------------------------------------------------------------------------------------------------- the show
const ENTITY = 1;
const walker = new Group();
walker.name = 'reading-monster';
/** The show: where he goes and when he talks. Seconds; metres; he faces the way he walks. */
const STAND_S = 2.5;
const WALK_SPEED = 0.55;
const ROUTE: [number, number][] = [
  [0.9, 0.2],
  [-0.9, 0.4],
  [0, 0],
];
const TURN_RATE = 2.4; // radians a second at most
let routeAt = 0;
let talkStartedAt = -1;
let faceCamera = false;

const state: {
  bridge: CharacterBridge | null;
  face: DrawnFace | null;
  line: Sentence[];
  stepping: boolean;
  showStart: number;
} = { bridge: null, face: null, line: [], stepping: false, showStart: -1 };

function turnToward(yaw: number, dt: number): void {
  let d = yaw - walker.rotation.y;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  const step = Math.max(-TURN_RATE * dt, Math.min(TURN_RATE * dt, d));
  walker.rotation.y += step;
}

/**
 * One step of the show (the game's part: where he goes, which way he faces, when he talks), then the bridge, then
 * his face.
 *
 * @param dt Seconds.
 */
function advance(dt: number): void {
  const bridge = state.bridge;
  if (!bridge) return;
  if (lab.ready && state.showStart < 0) state.showStart = 0;
  if (lab.ready) lab.showAt += dt;
  if (lab.ready && show) {
    const t = lab.showAt;
    if (t >= STAND_S && routeAt < ROUTE.length) {
      lab.phase = 'walk';
      const [tx, tz] = ROUTE[routeAt];
      const dx = tx - walker.position.x;
      const dz = tz - walker.position.z;
      const dist = Math.hypot(dx, dz);
      const want = Math.atan2(dx, dz);
      turnToward(want, dt);
      let off = want - walker.rotation.y;
      while (off > Math.PI) off -= 2 * Math.PI;
      while (off < -Math.PI) off += 2 * Math.PI;
      // he slows into a turn, and to a stop at the last spot, as a game's arrival does
      const v = Math.min(WALK_SPEED, dist * 1.5) * Math.max(0, Math.cos(off));
      if (dist > 0.03) {
        const vx = Math.sin(walker.rotation.y) * v;
        const vz = Math.cos(walker.rotation.y) * v;
        walker.position.x += vx * dt;
        walker.position.z += vz * dt;
        bridge.setState(ENTITY, 'walk', { x: vx, y: 0, z: vz }, true);
      } else {
        routeAt += 1;
        if (routeAt >= ROUTE.length) {
          bridge.setState(ENTITY, 'idle', { x: 0, y: 0, z: 0 }, true);
          faceCamera = true;
        }
      }
    } else if (t < STAND_S) {
      lab.phase = 'stand';
      bridge.setState(ENTITY, 'idle', { x: 0, y: 0, z: 0 }, true);
    }
    if (faceCamera) {
      const yaw = (cam.yaw * Math.PI) / 180;
      turnToward(yaw, dt);
      let off = yaw - walker.rotation.y;
      while (off > Math.PI) off -= 2 * Math.PI;
      while (off < -Math.PI) off += 2 * Math.PI;
      if (talkStartedAt < 0 && Math.abs(off) < 0.05 && state.line.length > 0) {
        talkStartedAt = t + 0.4;
        lab.talkAt = talkStartedAt;
        const frames = lipFrames(state.line);
        state.face?.speak({ frames, clock: () => lab.showAt - talkStartedAt });
      }
      if (talkStartedAt >= 0) lab.phase = t < talkStartedAt + lab.lineSeconds ? 'talk' : 'after';
    }
    lab.walker = { x: walker.position.x, z: walker.position.z, yaw: walker.rotation.y };
  }
  bridge.update(dt);
  if (state.face) {
    const lineT = talkStartedAt >= 0 ? lab.showAt - talkStartedAt : -1;
    const weights = lineT >= 0 ? weightsAt(state.line, lineT) : null;
    state.face.update(lab.showAt, weights);
    lab.face = { ...state.face.showing };
    if (lineT > lab.lineSeconds + 0.5) state.face.speak(null);
  }
  const words =
    talkStartedAt >= 0
      ? state.line.find(
          (s) =>
            lab.showAt - talkStartedAt >= s.at &&
            lab.showAt - talkStartedAt <= s.at + s.seconds + 0.2,
        )
      : undefined;
  captionElement.textContent = words
    ? `“${words.text}”`
    : lab.phase === 'walk'
      ? 'walking'
      : lab.phase === 'stand'
        ? 'standing'
        : '';
}

function labModule(): EngineModule {
  return {
    id: 'reading-monster',
    order: 300,
    init(ctx: EngineContext) {
      ctx.scene.background = new Color(0xf3e9da);
      const floor = new Mesh(
        new CircleGeometry(6, 64),
        new MeshStandardMaterial({ color: 0xd9c3a3, roughness: 0.95 }),
      );
      floor.rotation.x = -Math.PI / 2;
      ctx.scene.add(floor);
      ctx.scene.add(new HemisphereLight(0xfff6e8, 0x8a7560, 1.4));
      const sun = new DirectionalLight(0xffffff, 1.2);
      sun.position.set(2, 4, 3);
      ctx.scene.add(sun);
      if (box.length === 6 && box.every(Number.isFinite)) {
        const thing = new Mesh(
          new BoxGeometry(box[3], box[4], box[5]),
          new MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.8 }),
        );
        thing.position.set(box[0], box[1], box[2]);
        ctx.scene.add(thing);
      }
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
      advance(dt);
      lab.frames++;
    },
    dispose() {
      state.face?.dispose();
      state.bridge?.dispose();
    },
  };
}

async function run(): Promise<void> {
  if (!packageUrl) throw new Error('add ?package=<character.json url>');
  initWebGPUPatches();
  if (lineUrl) {
    state.line = await readLine((await (await fetch(lineUrl)).json()) as LineFile);
    const last = state.line[state.line.length - 1];
    lab.lineSeconds = last ? last.at + last.seconds : 0;
  }
  const engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [
        {
          id: 'char.monster',
          type: 'character',
          src: packageUrl,
          rig: { backend: 'aosrig-splat' },
        },
      ],
    },
    modules: [splat(), labModule()],
    renderer: { backend: 'webgpu', antialias: false, pixelRatioCap: 1 },
  });
  engine.resize(width, side);
  const descriptor = (await (await fetch(packageUrl)).json()) as { splatCount?: number };
  const said: string[] = [];
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    capacityPerCharacter: Math.max(32768, (descriptor.splatCount ?? 0) + 4096),
    shadows: false,
    ragdoll: false,
    warn: (m) => {
      said.push(m);
      console.info(`[lab] ${m}`);
    },
  });
  state.bridge = bridge;
  engine.scene.add(walker);
  // his drawn face: the file beside his package, its pictures made while he loads
  const faceUrl = new URL('face2d.json', new URL(packageUrl, location.href)).href;
  const facePromise = fetch(faceUrl)
    .then(async (r) => (r.ok ? parseDrawnFace(await r.json()) : null))
    .then((file) =>
      file
        ? createDrawnFace({
            file,
            base: faceUrl,
            ...(q.has('lead') ? { depthLead: num('lead', 0) } : {}),
          })
        : null,
    );
  bridge.spawn({
    entity: ENTITY,
    bundle: engine.assets.resolve('char.monster'),
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    parent: walker,
    onAttached() {
      void facePromise
        .then((face) => {
          if (face && !noface) {
            const off = bridge.attach(ENTITY, face.joint, face.object);
            if (!off) throw new Error(`his drawn face found no joint "${face.joint}"`);
            state.face = face;
          }
          const entry = bridge.entryOf(ENTITY);
          lab.info = {
            kind: entry?.kind,
            clips: entry?.clips,
            warnings: said,
            face: face ? Object.keys(face.showing) : null,
          };
          walker.rotation.y = ((heading ?? cam.yaw) * Math.PI) / 180;
          lab.ready = true;
        })
        .catch(fail);
    },
  });
  engine.start();

  const draw = (): void => {
    if (engine.splatLayer) engine.splatLayer.render(engine.scene, engine.camera);
    else engine.renderer.render(engine.scene, engine.camera);
  };
  let virtualMs = 0;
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
    const runtime = bridge.entryOf(ENTITY)?.runtime as Partial<WebglAosrigSplat> | undefined;
    const stats = runtime?.stats;
    if (stats) {
      const before = stats.sorts;
      const t0 = performance.now();
      while (stats.sorts <= before && performance.now() - t0 < 1500) {
        await new Promise((resolve) => setTimeout(resolve, 20));
        draw();
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
    draw();
  };

  const tick = (): void => {
    statsElement.textContent = `${(descriptor.splatCount ?? 0).toLocaleString()} points · ${lab.phase ?? (lab.ready ? 'ready' : 'loading')} · ${lab.showAt.toFixed(2)} s · face ${JSON.stringify(lab.face ?? {})}`;
    if (!state.stepping) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

run().catch(fail);
