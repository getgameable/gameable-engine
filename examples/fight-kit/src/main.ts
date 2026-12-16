/**
 * The page: the engine, two character packages at their real heights, a floor, the character bridge with the fight
 * pack, and the game module behind the sandbox in direct mode. Nothing of the fight is here: the game keeps Fight
 * Lab's rules and says what each body is doing; the bridge's fight driver poses the bodies, meets the strikes,
 * throws them and stands them up, and the fight camera frames them.
 *
 * `?p1=jake&p2=logan2` picks the fighters (folders under public/characters, the engine's roster of real heights
 * below), `?level=256` their lighter copies (`<folder>_ogs256`, what a phone loads), `?mode=watch|cpu|versus`
 * who plays (the computer against itself; you on A D W S, J punch, K kick, L block, I special, ; power; two of
 * you, the second on the arrows and the numpad), `?seed=1` the fight's physics.
 */
import { FIGHT_MOTION_URL } from 'gameable/animation';
import { parseManifest } from 'gameable/assets';
import { createEngine, type EngineModule } from 'gameable/core';
import { input } from 'gameable/input';
import { splat } from 'gameable/splat';
import type { HostApi } from 'gameable';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
  type Sandbox,
} from 'gameable/host';
import {
  CanvasTexture,
  Color,
  DirectionalLight,
  Fog,
  HemisphereLight,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three/webgpu';
import type { TraceFrame } from './game';
import './style.css';

/** a recording's frame: the match's step, each fighter's state and every joint's turn, as Fight Lab's gold has it */
interface RecordFrame extends TraceFrame {
  q: number[][];
  hips: number[][];
}

declare global {
  interface Window {
    /** What a recording or a test reads: when both fighters are drawn, the fight's state, a script of inputs, a record of steps. */
    __FIGHT__?: {
      ready: boolean;
      backend: string;
      state: () => unknown;
      trace: () => unknown;
      script: (seq: [number, object, object?][]) => number;
      record: (frames: number) => Promise<RecordFrame[]>;
      error?: string;
    };
  }
}

/** The fighters a page may name, with their real heights (metres, the tape's). */
const ROSTER: Record<string, { folder: string; height: number }> = {
  jake: { folder: 'jake', height: 1.854 },
  logan2: { folder: 'logan2', height: 1.8796 },
  logan22: { folder: 'logan22', height: 1.8796 },
  bruce: { folder: 'bruce', height: 1.7145 },
  brock: { folder: 'brock', height: 1.905 },
  jake22: { folder: 'jake22', height: 1.854 },
};

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const status = document.getElementById('status') as HTMLElement;

function fail(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  status.textContent = message;
  status.classList.add('error');
  if (window.__FIGHT__) window.__FIGHT__.error = message;
  console.error(error);
}

/** a fixed sequence for the fight's physics (the rag-doll, the stagger), so a seed replays the same fight */
function seeded(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

async function makeSandbox(host: HostApi): Promise<Sandbox> {
  const loaded = await import('./game');
  return createSandbox({ mode: 'direct', game: loaded.default, host });
}

async function main(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const p1id = ROSTER[params.get('p1') ?? ''] ? (params.get('p1') ?? 'jake') : 'jake';
  const p2id = ROSTER[params.get('p2') ?? ''] ? (params.get('p2') ?? 'logan2') : 'logan2';
  // (a lab knob: `?h1=1.8542` draws a fighter at that height instead of the roster's, to set its body's scale exactly
  // against another page's measure of the same character)
  const p1 = { ...ROSTER[p1id], height: Number(params.get('h1') ?? 0) || ROSTER[p1id].height };
  const p2 = { ...ROSTER[p2id], height: Number(params.get('h2') ?? 0) || ROSTER[p2id].height };
  const level = params.get('level') ?? '';
  const mode = params.get('mode') ?? 'watch';
  const seed = Number(params.get('seed') ?? 1) || 1;
  const folder = (f: { folder: string }): string => (level === '' ? f.folder : `${f.folder}_ogs${level}`);
  const manifest = parseManifest({
    version: 1,
    assets: [
      {
        id: 'char.a',
        type: 'character',
        src: `/characters/${folder(p1)}/character.json`,
        tags: ['character'],
        rig: { backend: 'aosrig-splat', height: p1.height },
      },
      {
        id: 'char.b',
        type: 'character',
        src: `/characters/${folder(p2)}/character.json`,
        tags: ['character'],
        rig: { backend: 'aosrig-splat', height: p2.height },
      },
    ],
  });
  // a recording: every fixed step's states and joints, from the match's first step, once asked for (`?record=N`
  // asks before the match starts, so the record begins at its first step)
  const recorder = {
    frames: [] as RecordFrame[],
    want: Number(params.get('record') ?? 0) || 0,
    resolve: null as ((frames: RecordFrame[]) => void) | null,
    promise: null as Promise<RecordFrame[]> | null,
    /** the poses read at each step, by the match's frame, until the game's record of that frame is in */
    poses: new Map<number, { q: number[][]; hips: number[][] }>(),
    next: 0,
  };
  if (recorder.want > 0)
    recorder.promise = new Promise<RecordFrame[]>((resolve) => {
      recorder.resolve = resolve;
    });
  let readTrace: (() => TraceFrame[]) | null = null;
  let readFrame: (() => number) | null = null;
  let readPose: ((entity: number) => { local: readonly { x: number; y: number; z: number; w: number }[]; hips: { x: number; y: number; z: number } } | null) | null = null;
  const r6 = (v: number): number => Math.round(v * 1e6) / 1e6;
  const recordModule: EngineModule = {
    id: 'fight-record',
    order: 100,
    init() {},
    fixedUpdate() {
      if (recorder.want <= 0 || readTrace === null || readPose === null || readFrame === null) return;
      // the poses of this step, kept by the match's frame (the game records a frame's states a step later, once
      // its blows and the round's flow are in)
      const f = readFrame();
      if (f > 0 && !recorder.poses.has(f)) {
        const q: number[][] = [];
        const hips: number[][] = [];
        for (let i = 1; i <= 2; i++) {
          const pose = readPose(i);
          const out: number[] = [];
          if (pose !== null) for (const l of pose.local) out.push(r6(l.x), r6(l.y), r6(l.z), r6(l.w));
          q.push(out);
          hips.push(pose !== null ? [r6(pose.hips.x), r6(pose.hips.y), r6(pose.hips.z)] : [0, 0, 0]);
        }
        recorder.poses.set(f, { q, hips });
      }
      const tr = readTrace();
      const frames = recorder.frames;
      while (recorder.next < tr.length) {
        const t = tr[recorder.next];
        recorder.next++;
        const p = recorder.poses.get(t.f);
        if (p === undefined) continue;
        recorder.poses.delete(t.f);
        frames.push({ ...t, q: p.q, hips: p.hips });
        if (frames.length >= recorder.want) {
          recorder.want = 0;
          const done = recorder.resolve;
          recorder.resolve = null;
          done?.(frames);
          break;
        }
      }
    },
    dispose() {},
  };
  const modules = [input({ target: canvas }), splat()];
  const slot = createGameSlot();
  const engine = await createEngine({
    canvas,
    manifest,
    renderer: { backend: 'auto', antialias: true },
    modules: [...modules, slot.module, recordModule],
  });
  // a flat stage: a grey floor with a metre grid, a line, soft light from the front
  const scene = engine.scene;
  scene.background = new Color(0x4c5056);
  scene.fog = new Fog(0x4c5056, 14, 30);
  scene.add(new HemisphereLight(0xf2f4f8, 0x3a3c40, 1.9));
  const key = new DirectionalLight(0xffffff, 2.3);
  key.position.set(-3, 6, 7);
  scene.add(key);
  const rim = new DirectionalLight(0xdfe6ff, 1.1);
  rim.position.set(4, 3, -6);
  scene.add(rim);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    g.fillStyle = '#7d8187';
    g.fillRect(0, 0, 256, 256);
    g.strokeStyle = 'rgba(255,255,255,0.18)';
    g.lineWidth = 3;
    g.strokeRect(0, 0, 256, 256);
  }
  const tex = new CanvasTexture(c);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.repeat.set(30, 30);
  tex.colorSpace = SRGBColorSpace;
  const floor = new Mesh(new PlaneGeometry(30, 30), new MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const { createCharacterBridge } = await import('gameable/host/characters');
  // the fight's own random numbers (the physics'), counted for the lab's checks
  const fightRandom = seeded(seed);
  const draws = { n: 0 };
  const countedRandom = (): number => {
    draws.n++;
    return fightRandom();
  };
  const characters = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    // the pack, the fight's own random numbers, and the walls a thrown body meets (Fight Lab's plain floor)
    // (the camera's shake draws from a sequence of its own: the fight's is the physics', one draw a step)
    fight: { set: FIGHT_MOTION_URL, random: countedRandom, bounds: { half: 5, ropeGive: 0, ropeSpring: 0 }, cameraRandom: seeded(seed * 7919 + 1) },
    // the fighters lit by the stage's lights on their own surface directions, their shadows on the floor
    extras: { lighting: true },
    shadows: 'auto',
    warn: (message) => {
      console.warn(message);
    },
  });
  characters.lighting?.set({ ambient: [0.42, 0.43, 0.46], suns: [key, rim], wrap: 0.3 });
  const adapter = createEngineAdapter(engine, { modules, characters, placeholders: 'always', hud: false });
  const host = createEngineHost(engine, adapter, { seed });
  const sandbox = await makeSandbox(host);
  await slot.attach(createHostLoop(engine, sandbox, adapter, { seed, options: JSON.stringify({ p1: p1id, p2: p2id, mode }) }), engine.ctx);
  const game = await import('./game');
  readTrace = () => game.traceOf();
  readFrame = () => game.report()?.frame ?? 0;
  readPose = (entity) => characters.fightOf?.(entity)?.pose ?? null;
  const report = {
    ready: false,
    backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
    trace: () => game.traceOf(),
    state: () => ({
      game: game.report(),
      a: characters.fightOf?.(1) ?? null,
      b: characters.fightOf?.(2) ?? null,
      scales: [characters.entryOf(1)?.scale ?? 0, characters.entryOf(2)?.scale ?? 0],
    }),
    script: (seq: [number, object, object?][]) => game.script(seq),
    record: (frames: number) => {
      // armed from the address (`?record=N`): the frames gathered since the match's first step
      if (recorder.want > 0 && recorder.promise !== null) return recorder.promise;
      recorder.frames = [];
      recorder.want = frames;
      recorder.promise = new Promise<RecordFrame[]>((resolve) => {
        recorder.resolve = resolve;
      });
      return recorder.promise;
    },
  };
  window.__FIGHT__ = report;
  // the lab's hooks (a direct-mode page): the bridge and the pack's address, for checks
  (window as unknown as { __FIGHT_LAB__: unknown }).__FIGHT_LAB__ = { characters, packUrl: FIGHT_MOTION_URL, adapter, sandbox, game, draws };
  engine.events.on('engine:frame', () => {
    const r = game.report();
    if (!report.ready) {
      if (!characters.entryOf(1)?.ready || !characters.entryOf(2)?.ready) return;
      if (characters.fightOf?.(1) === null || characters.fightOf?.(2) === null) return;
      report.ready = true;
    }
    status.textContent = r ? `${r.banner} · ${String(Math.round(r.health[0]))} · ${String(Math.round(r.health[1]))}` : '';
  });
  window.addEventListener(
    'pagehide',
    () => {
      void engine.dispose();
    },
    { once: true },
  );
  engine.start();
}

void main().catch(fail);
