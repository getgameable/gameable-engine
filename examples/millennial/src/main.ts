/**
 * The host: everything that is not the day. It shows the loading screen, boots the engine with the seven
 * characters in the order the day needs them (Saskia first, her phone copy, then the rest; a computer draws each
 * full copy behind its phone copy, a phone stops at the phone copy), builds the office, runs the game in its sandbox,
 * draws the screen's words from the game's HUD, plays the recorded lines with their faces, and directs the camera
 * in conversations. The badge, touch and the sound's unlock are the engine's own.
 */
import './style.css';

import { parseManifest } from 'gameable/assets';
import { audio } from 'gameable/audio';
import { createBadge, createEngine } from 'gameable/core';
import { input } from 'gameable/input';
import { physics as physicsModule, type PhysicsService } from 'gameable/physics';
import type { HostApi } from 'gameable';
import { splat } from 'gameable/splat';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
  type HudRenderer,
  type Sandbox,
} from 'gameable/host';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import { Quaternion, Vector3 } from 'three/webgpu';

import { ASSET, ENTITY, FOLDER } from './cast';
import type { DayView } from './day/day';
import { CAST, NAMES, SCRIPT, type Who } from './day/rules';
import { buildConcert } from './host/concert';
import { createDirector } from './host/director';
import { buildOffice } from './host/office';
import { createSounds } from './host/sound';
import { createUi } from './host/ui';
import { createVoices } from './host/voice';

const BASE = import.meta.env.BASE_URL;
const query = new URLSearchParams(location.search);
const testMode = query.get('test') === '1';
const touch = matchMedia('(pointer: coarse)').matches || query.get('touch') === '1';
/** A phone draws the phone copies and stops; a computer draws the full copy behind each. */
const phone = query.get('phone') === '1' || (touch && Math.min(innerWidth, innerHeight) < 700);
const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const SAVE_KEY = 'millennial-2-save-v1';

declare global {
  interface Window {
    __M2__?: Record<string, unknown>;
    __AOS_READY__?: { mode: string; backend: string };
    __AOS_ERROR__?: string;
  }
}

/** The order the day needs them in. */
const ORDER: Who[] = ['saskia', 'betsy', 'meg', 'granny', 'jimmy', 'nigel', 'boss'];

function storage(key: string, value?: string | null): string | null {
  try {
    if (value === null) localStorage.removeItem(key);
    else if (value !== undefined) localStorage.setItem(key, value);
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

async function makeSandbox(host: HostApi): Promise<Sandbox> {
  if (import.meta.env.GAMEABLE_MODE === 'wasm') {
    const base = new URL(import.meta.env.GAMEABLE_GUEST_URL, location.href);
    return createSandbox({
      mode: 'wasm',
      guestModuleUrl: base.href,
      getCoreModule: (path) => WebAssembly.compileStreaming(fetch(new URL(path, base).href)),
      getCoreBytes: (path) =>
        fetch(new URL(path, base).href).then(async (r) => new Uint8Array(await r.arrayBuffer())),
      host,
    });
  }
  const loaded = await import('./game');
  return createSandbox({ mode: 'direct', game: loaded.default, host });
}

async function main(): Promise<void> {
  const started = performance.now();
  createBadge({ corner: 'bottom-right' });
  const manifest = parseManifest({
    version: 1,
    baseUrl: '/',
    assets: CAST.map((w) => ({
      id: ASSET[w],
      type: 'character' as const,
      src: `${BASE}characters/${FOLDER[w]}_claude/character.json`,
      tags: ['character'],
      rig: {
        backend: 'aosrig-splat',
        light: `${BASE}characters/phone/${FOLDER[w]}/character.json`,
      },
    })),
  });
  // Touch is the engine's: the left thumb walks, the right thumb looks, a tap is `Tap`.
  const inputModule = input({
    pointerLock: !testMode && !touch,
    target: canvas,
    touch: { sticks: 'both' },
    overlay: true,
  });
  const modules = [
    physicsModule({ gravity: [0, -9.81, 0], wasmUrl: joltWasmUrl }),
    inputModule,
    audio(),
    splat(),
  ];
  const slot = createGameSlot();
  // The director runs after the game has placed the camera; it is built once the bridge exists.
  let directorUpdate: ((dt: number) => void) | null = null;
  const engine = await createEngine({
    canvas,
    manifest,
    modules: [
      ...modules,
      slot.module,
      {
        id: 'director-slot',
        order: 900,
        init: () => undefined,
        update: (dt: number) => directorUpdate?.(dt),
        dispose: () => undefined,
      },
    ],
    fixedHz: 60,
    renderer: { backend: 'auto', antialias: false },
  });
  const physics: PhysicsService = engine.get('physics');
  const office = buildOffice(engine, physics);
  const concert = buildConcert(engine, physics);
  const audioService = engine.get('audio');
  const sounds = createSounds(
    audioService.context,
    audioService.buses.sfx,
    audioService.buses.music,
  );

  // The day's view, as the game last sent it; the one-shot parts (sounds, saves) handled as they arrive.
  let view: DayView | null = null;
  const pendingTell: string[] = [];
  let adapterPush: ((text: string) => void) | null = null;
  const tell = (text: string): void => {
    if (adapterPush) adapterPush(text);
    else pendingTell.push(text);
  };

  const ui = createUi(touch, {
    newDay: () => {
      ending = null;
      concert.stop();
      director.hold(null);
      ui.ending(null, false);
      ui.concert(false);
      sounds.concert('off');
      storage(SAVE_KEY, null);
      tell('dance:0');
      tell('newday');
    },
    retry: () => {
      const saved = storage(`${SAVE_KEY}-checkpoint`);
      ending = null;
      concert.stop();
      director.hold(null);
      ui.ending(null, false);
      ui.concert(false);
      sounds.concert('off');
      tell('dance:0');
      if (saved) tell(`load:${saved}`);
      else tell('newday');
    },
    replayConcert: () => playConcert(),
    skipConcert: () => endConcert(),
    setVolume: (bus, value) => {
      audioService.buses[bus].gain.value = value;
    },
    pause: (on) => {
      engine.ctx.time.timeScale = on ? 0 : 1;
      if (on) void audioService.context.suspend().catch(() => undefined);
      else void audioService.context.resume().catch(() => undefined);
    },
  });
  audioService.buses.sfx.gain.value = 0.8;

  const { createCharacterBridge } = await import('gameable/host/characters');
  let saskiaUp = false;
  const characters = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    // This game was built and judged before the movement system (takes matched to what is
    // asked, on by default from October 2026): its people move exactly as they were
    // approved. Take this line out when the game is next worked on, to have it by default.
    motion: false,
    // The mouth's inside from the package; the points kept for the arrival's hook.
    extras: { mouth: true, mouthMesh: 'plain', pointHooks: true },
    // The shadows' level: the core's choice by device unless a measure asks ().
    shadows: (query.get('shadows') as 'off' | 'contact' | 'simple' | 'soft' | null) ?? 'auto',
    // The deformation path: the TSL passes by default; `?deform=wgsl` the WGSL compute path (WebGPU only).
    deform:
      (['tsl', 'wgsl', 'webgl-skin'] as const).find((d) => d === query.get('deform')) ?? 'tsl',
    loading: {
      order: ORDER.map((w) => ASSET[w]),
      fullCopies: !phone,
      onProgress: (p) => {
        const loadingNow = p.characters.find((c) => c.state === 'loading');
        const who = loadingNow ? CAST.find((w) => ASSET[w] === loadingNow.id) : null;
        const mb = (n: number): string => (n / 1e6).toFixed(0);
        const castState = ORDER.map((w) => {
          const rows = p.characters.filter((c) => c.id === ASSET[w]);
          const state = rows.some((c) => c.state === 'ready')
            ? 'ready'
            : rows.some((c) => c.state === 'loading')
              ? 'loading'
              : 'waiting';
          return { name: NAMES[w], state };
        });
        ui.loading({
          line: who
            ? `Loading ${NAMES[who]}${loadingNow?.copy === 'full' ? ' (full detail)' : ''} · ${mb(p.loaded)} of ${mb(p.total)} MB so far`
            : `${mb(p.loaded)} MB`,
          fraction: p.total > 0 ? p.loaded / p.total : 0,
          cast: castState,
        });
        report.bytes = p.loaded;
        report.progress = p.characters.map((c) => ({
          id: c.id,
          copy: c.copy,
          state: c.state,
          readyAt: Math.round(c.readyAt),
          bytes: c.loaded,
        }));
      },
    },
    // Plain words on screen; the details go to the console for whoever looks.
    onLoadFailed: ({ bundleId, message }) => {
      const who = CAST.find((w) => ASSET[w] === bundleId);
      console.warn(`[millennial] ${bundleId}: ${message}`);
      ui.error(
        `${who ? NAMES[who] : 'Someone'} could not be loaded. Check the connection and reload the page.`,
      );
    },
    warn: (m) => console.info(`[millennial] ${m}`),
  });

  const voices = createVoices(audioService.context, audioService.buses.voice, characters, BASE);
  const feetTmp = new Vector3();
  const feet = (w: Who, out: Vector3): Vector3 => {
    const arr = new Float32Array(3);
    adapter.transforms.getPosition(ENTITY[w], arr);
    // The transform is the capsule's centre; the feet are 0.86 m below it (game.ts).
    return out.set(arr[0], arr[1] - 0.86, arr[2]);
  };
  const director = createDirector(engine, characters, physics, {
    view: () => view,
    speaking: () => voices.speaking().who,
    feet,
  });
  directorUpdate = (dt) => director.module.update?.(dt, 0);

  let lineSeq = -1;
  let ending: DayView['ending'] = null;
  let saveSeq = -1;
  const report: Record<string, unknown> = { started, bytes: 0, lines: [] as string[] };

  const onView = (v: DayView): void => {
    view = v;
    for (const s of v.sounds) sounds.play(s);
    if (v.save && v.save.seq !== saveSeq) {
      saveSeq = v.save.seq;
      storage(SAVE_KEY, v.save.data);
      if (v.save.checkpoint) storage(`${SAVE_KEY}-checkpoint`, v.save.data);
    }
    // A new line: play it with its face; tell the game when it ends.
    const t = v.talk;
    if (t && t.seq !== lineSeq) {
      lineSeq = t.seq;
      const seq = t.seq;
      (report.lines as string[]).push(t.id);
      voices.play(t.who, t.id, (played) => {
        if (played) tell(`done:${String(seq)}`);
        else
          setTimeout(() => tell(`done:${String(seq)}`), Math.min(7000, 900 + t.text.length * 55));
      });
    } else if (!t && lineSeq !== -1) {
      lineSeq = -1;
      voices.stop();
    }
    office.setDoors(v.doors);
    office.setBinders(v.binders);
    if (v.ending && !ending) {
      ending = v.ending;
      if (v.ending.success) playEnding();
      else {
        if (v.ending.id === 'missed') {
          sounds.concert('muffled');
          voices.play('nigel', 'end.nigel.printer', () => undefined);
        }
        ui.ending(v.ending, false);
      }
    }
    ui.render(v);
  };

  const hud: HudRenderer = {
    element: document.createElement('div'),
    get model() {
      return view as unknown as HudRenderer['model'];
    },
    set(json) {
      if (json !== undefined) onView(JSON.parse(json) as DayView);
      return false;
    },
    clear: () => undefined,
    dispose: () => undefined,
  };
  const adapter = createEngineAdapter(engine, { modules, characters, placeholders: 'never', hud });
  adapterPush = (text) =>
    adapter.events.push({ tag: 'conversation-event', val: { entity: 1, kind: 'status', text } });
  const host = createEngineHost(engine, adapter, { seed: 1 });
  const sandbox = await makeSandbox(host);
  await slot.attach(createHostLoop(engine, sandbox, adapter, { seed: 1 }), engine.ctx);
  tell('hosted');
  for (const text of pendingTell.splice(0)) tell(text);

  // ---- endings: the pickup, the concert, the card
  const playEnding = (): void => {
    voices.play('saskia', 'end.saskia.drive', () => undefined);
    setTimeout(() => playConcert(), 2600);
  };
  let concertTimer = 0;
  const playConcert = (): void => {
    ui.ending(null, false);
    ui.concert(true);
    sounds.concert('live');
    tell(`place:saskia,${String(concert.spot.x)},${String(concert.spot.z)},180`);
    concert.start();
    tell('dance:1');
    director.hold(concert.shot(0));
    const t0 = performance.now();
    window.clearInterval(concertTimer);
    concertTimer = window.setInterval(() => {
      const s = (performance.now() - t0) / 1000;
      director.hold(concert.shot(s));
      if (s > 3 && s < 3.1) voices.play('saskia', 'end.saskia.this', () => undefined);
      if (s > 26) endConcert();
    }, 50);
  };
  const endConcert = (): void => {
    // The card comes up over the concert, which plays on quietly behind it (a new day or a retry stops it).
    window.clearInterval(concertTimer);
    director.hold(concert.shot(12));
    ui.concert(false);
    if (ending) ui.ending(ending, true);
  };

  // ---- the frame: the light follows the clock, the sounds follow the camera, Saskia standing ends the loading
  const camForward = new Vector3();
  const megAt = new Vector3();
  const megWas = new Vector3();
  let frames = 0;
  let fpsT = performance.now();
  let fps = 0;
  engine.events.on('engine:frame', ({ dtReal }) => {
    voices.update();
    frames += 1;
    const now = performance.now();
    if (now - fpsT > 1000) {
      fps = (frames * 1000) / (now - fpsT);
      frames = 0;
      fpsT = now;
    }
    if (view && !concert.on) {
      const [h, m] = view.clock.split(':').map(Number);
      office.setClock((h < 8 ? h + 12 : h) * 60 + m);
    }
    engine.camera.getWorldDirection(camForward);
    feet('meg', megAt);
    const moving = megAt.distanceTo(megWas) > 0.004;
    megWas.copy(megAt);
    const sas = feet('saskia', feetTmp);
    const inside = sas.x > -9 && sas.x < 9 && sas.z > -7 && sas.z < 7;
    sounds.update(dtReal, { pos: engine.camera.position, forward: camForward }, inside, {
      pos: megAt,
      moving,
    });
    if (!saskiaUp && characters.entryOf(ENTITY.saskia)?.ready) {
      saskiaUp = true;
      report.saskiaMs = Math.round(now - started);
      ui.ready();
      // A day left part way: offer to go on from its last save (facts, clocks, everyone's place).
      const saved = testMode ? null : storage(SAVE_KEY);
      if (saved) {
        try {
          const s = (
            JSON.parse(saved) as { state: { scene: string; clock: number; ending: string | null } }
          ).state;
          if (s.scene !== 's1' && !s.ending) {
            const b = document.createElement('button');
            b.className = 'primary';
            const h = Math.floor(s.clock / 60);
            b.textContent = `Go on with your day (${String(h > 12 ? h - 12 : h)}:${String(Math.floor(s.clock % 60)).padStart(2, '0')})`;
            b.style.cssText =
              'position:fixed;left:50%;top:40%;transform:translateX(-50%);z-index:35';
            b.onclick = () => {
              tell(`load:${saved}`);
              b.remove();
            };
            document.body.append(b);
            setTimeout(() => b.remove(), 15000);
          }
        } catch {
          // A save from another version: a new day.
        }
      }
      window.__AOS_READY__ = {
        mode: import.meta.env.GAMEABLE_MODE,
        backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
      };
      // The walk camera from the core's rule on Saskia's own measures, with the boom an office allows.
      const m = characters.entryOf(ENTITY.saskia)?.measures;
      if (m)
        void import('gameable/host/characters').then(({ playCameraFor }) => {
          // The core's rule (its pitch, where the chest sits, its lens); only the boom is the office's: 4.2 m.
          const rule = playCameraFor(m);
          const e = Math.atan2(rule.up - rule.chestY, rule.back);
          const c = { ...rule, up: rule.chestY + 4.2 * Math.sin(e), back: 4.2 * Math.cos(e) };
          const pitch = (c.pitchDeg * Math.PI) / 180;
          // The arm pivots where the line of sight crosses over her, so her chest sits where the rule puts it.
          const pivot = c.up - c.back * Math.tan(pitch);
          tell(
            `cam:${(c.back / Math.cos(pitch)).toFixed(3)},${(pivot - 0.86).toFixed(3)},${(-pitch).toFixed(3)}`,
          );
          report.playCamera = c;
        });
    }
  });

  // ---- the hidden debug panel and the test hooks
  window.__M2__ = {
    report,
    view: () => view,
    tell,
    fps: () => fps,
    lines: () => Object.keys(SCRIPT.nodes).length,
    pos: (w: Who) => feet(w, new Vector3()).toArray(),
    measures: (w: Who) => characters.entryOf(ENTITY[w])?.measures ?? null,
    ready: () => CAST.filter((w) => characters.entryOf(ENTITY[w])?.ready),
    arrived: () => director.arrived(),
    forming: () => director.forming(),
    hold: (e?: number[], a?: number[], fov = 50) =>
      director.hold(
        e && a
          ? { eye: new Vector3(e[0], e[1], e[2]), at: new Vector3(a[0], a[1], a[2]), fov }
          : null,
      ),
    project: (x: number, y: number, z: number) =>
      new Vector3(x, y, z).project(engine.camera).toArray(),
    splatOf: (w: Who) => {
      const s = characters.entryOf(ENTITY[w])?.splat;
      return s
        ? {
            visible: s.visible,
            hook: s.pointHook !== null,
            uuid: s.uuid,
            pos: s.getWorldPosition(new Vector3()).toArray(),
          }
        : null;
    },
    joint: (w: Who, name: string) =>
      characters.jointOf(ENTITY[w], name)?.position.toArray() ?? null,
    camera: () => engine.camera.position.toArray(),
    /** Where the camera looks, as the game's yaw (0: looking toward -z, the camera on the +z side). */
    camYaw: () => {
      const f = engine.camera.getWorldDirection(new Vector3());
      return Math.atan2(-f.x, -f.z);
    },
    weights: (w: Who) => {
      const out: Record<string, number> = {};
      const bw = characters.entryOf(ENTITY[w])?.animator?.bodyWeights;
      if (bw) for (const [k, v] of bw) out[k] = v;
      return out;
    },
    life: (w: Who) => {
      const l = characters.entryOf(ENTITY[w])?.life;
      return l ? { on: l.on, setting: l.setting, target: l.target } : null;
    },
    /** The feet (toes and ankles) and the hips of one person, every drawn frame for some seconds: the walk's measure. */
    sampleFeet: (w: Who, seconds: number) =>
      new Promise((done) => {
        const rows: number[][] = [];
        const t0 = performance.now();
        const off = engine.events.on('engine:frame', () => {
          const t = (performance.now() - t0) / 1000;
          const row = [t];
          for (const j of ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot', 'Hips']) {
            const p = characters.jointOf(ENTITY[w], j)?.position;
            row.push(p?.x ?? 0, p?.y ?? 0, p?.z ?? 0);
          }
          rows.push(row);
          if (t >= seconds) {
            off();
            done(rows);
          }
        });
      }),
    /** Frame one person at the studio's close framing and play one of their lines (the speakers' check). */
    speak: async (w: Who, id: string) => {
      const entry = characters.entryOf(ENTITY[w]);
      if (!entry?.measures) return false;
      const q = new Float32Array(4);
      adapter.transforms.getQuaternion(ENTITY[w], q);
      const { framingFor } = await import('gameable/host/characters');
      const f = framingFor('portrait', entry.measures, engine.camera.aspect);
      const at = feet(w, new Vector3());
      // The rig faces +Z in its own frame: turned by the entity's own rotation.
      const fwd = new Vector3(0, 0, 1)
        .applyQuaternion(new Quaternion(q[0], q[1], q[2], q[3]))
        .setY(0)
        .normalize();
      const eye = at
        .clone()
        .addScaledVector(fwd, f.distance)
        .setY(at.y + f.eye[1]);
      director.hold({ eye, at: at.clone().setY(at.y + f.target[1]), fov: f.fovDeg });
      characters.entryOf(ENTITY[w])?.life?.setState('speaking', 0.7);
      return new Promise((done) => voices.play(w, id, (played) => done(played)));
    },
    hiddenSplats: () => CAST.filter((w) => characters.entryOf(ENTITY[w])?.splat?.visible === false),
  };
  // The hidden debug panel (`?debug=1`): jump to a scene, see the day's facts. Never in ordinary play.
  if (query.get('debug') === '1') {
    const panel = document.createElement('div');
    panel.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:40;max-width:340px;max-height:45vh;overflow:auto;background:rgba(20,21,25,.92);color:#f2f2f4;font:11px/1.4 monospace;padding:8px;border-radius:10px';
    const row = document.createElement('div');
    for (const scene of ['s1', 's2', 's3', 's4', 's5', 's6']) {
      const b = document.createElement('button');
      b.textContent = scene;
      b.onclick = () => tell(`jump:${scene}`);
      row.append(b);
    }
    const facts = document.createElement('pre');
    panel.append(row, facts);
    document.body.append(panel);
    setInterval(() => {
      const saved = storage(SAVE_KEY);
      if (!saved) return;
      const s = (
        JSON.parse(saved) as {
          state: { suspicion: number; patience: number; flags: unknown; tasks: unknown };
        }
      ).state;
      facts.textContent = JSON.stringify(
        { suspicion: s.suspicion, patience: s.patience, flags: s.flags, tasks: s.tasks },
        null,
        1,
      );
    }, 1000);
  }
  void testMode;
  engine.start();
}

void main().catch((error: unknown) => {
  const message = error instanceof Error ? `${error.message}\n${error.stack ?? ''}` : String(error);
  window.__AOS_ERROR__ = message;
  const e = document.getElementById('error');
  if (e) {
    e.textContent =
      'The game could not start in this browser. Try reloading the page, or a newer browser.';
    e.classList.add('visible');
  }
  console.error(error);
});
