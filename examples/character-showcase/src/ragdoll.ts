/**
 * Characters have physics, shown: Hollow Reign's four heroes on a floor the physics knows,
 * each with its parts as bodies on the engine's physics (the bridge's ragdoll), hit from
 * the front or the side, floored, pushed, shot, and brought back up; four down at once for
 * the frame time. The characters are the lessons page's copies (`public/lessons/`,
 * `scripts/copy-lessons-characters.mjs`; never committed).
 *
 * | Query | What |
 * | --- | --- |
 * | `?hero=0..3` | The hero in focus (Ari, Bastian, Jomo, Vesper) |
 * | `?view=front|side` | Where the camera stands |
 * | `?auto=small|big|shot|push|fall|all` | Does that to the hero in focus 2.5 s after the heroes stand (`all`: every hero, a big hit), and recovers after `?up=` seconds |
 * | `?turn=1` | The heroes turn slowly on their spot |
 * | `?framing=body|room` | The camera's framing on the hero in focus (`room` shows the row) |
 * | `?blow=front|side` | Where a blow comes from: the character's front (the default) or its side |
 *
 * `window.__RAGDOLL__` carries the measures: the chest's farthest move and the time back for
 * a small hit, the time to rest for a fall, the frame time with four heroes down, and what
 * the ragdolls cost a frame.
 */
import { createEngine, type Engine } from 'gameable/core';
import { physics } from 'gameable/physics';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  framingFor,
  type CharacterBridge,
  type CharacterBridgeEntry,
  type FramingName,
  type HitRequest,
} from 'gameable/host/characters';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import {
  GridHelper,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  type Vector3,
} from 'three/webgpu';

const query = new URLSearchParams(location.search);
const heroInFocus = Math.min(3, Math.max(0, Number(query.get('hero') ?? 0)));
const viewAsked = query.get('view') === 'side' ? 'side' : 'front';
const auto = query.get('auto');
const upAfter = Number(query.get('up') ?? 0);
const turning = query.get('turn') === '1';
/** The framing on the hero in focus: `body` (the default), or `room` for the whole row. */
const framingName = (query.get('framing') ?? 'body') as FramingName;
/** Where a blow comes from: the character's `front` (the default) or its `side`. */
const blowFrom = query.get('blow') === 'side' ? 'side' : 'front';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;
const subtitle = document.getElementById('subtitle') as HTMLElement;

/** The SDK's layer bits: static geometry is bit 1. */
const STATIC_LAYER = 1 << 1;

/** Seconds after the heroes stand that `?auto=` acts. */
const AUTO_AFTER_S = 2.5;

/** What a measurement or a test reads off the page. */
interface Measures {
  ready: string[];
  seconds: number;
  frame: number;
  /** The last thing that happened, in words. */
  words: string;
  /** The wall clock (`Date.now()`) of the last blow or fall, for a recording to find it. */
  hitWall: number;
  /** The hero in focus: its phase and the seconds in it. */
  phase: string;
  phaseSeconds: number;
  /** A small hit: the chest's farthest move from where it stood, metres, and the seconds back. */
  smallHit: { chestMoved: number; secondsBack: number } | null;
  /** A fall: the seconds until the body rested, and the hips' height then. */
  fall: { secondsToRest: number; hipsY: number; headY: number } | null;
  /** Frame times over the last second: the page's and the ragdolls' own. */
  frameMs: { p50: number; p95: number };
  ragdollMs: { p50: number; max: number };
  down: number;
  events: { entity: number; name: string; time: number }[];
}

const measures: Measures = {
  ready: [],
  seconds: 0,
  frame: 0,
  words: '',
  hitWall: 0,
  phase: 'stand',
  phaseSeconds: 0,
  smallHit: null,
  fall: null,
  frameMs: { p50: 0, p95: 0 },
  ragdollMs: { p50: 0, max: 0 },
  down: 0,
  events: [],
};
(window as unknown as { __RAGDOLL__: Measures }).__RAGDOLL__ = measures;

/**
 * Say what went wrong on the page.
 *
 * @param error The error.
 */
function fail(error: unknown): void {
  const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
  errorElement.textContent = `${errorElement.textContent ?? ''}${text}\n`;
  errorElement.classList.add('visible');
  console.error(error);
}

const HEROES = ['Ari', 'Bastian', 'Jomo', 'Vesper'] as const;
/** How far apart the heroes stand, metres. */
const SPACING = 1.4;

interface Actor {
  name: string;
  entity: number;
  group: Object3D;
  entry: CharacterBridgeEntry | null;
  /** Where the chest stood before the last hit, world. */
  chestRest: Vector3 | null;
  chestMoved: number;
  hitAt: number;
  fellAt: number;
}

/**
 * Percentile of a list.
 *
 * @param values The values.
 * @param p 0..1.
 * @returns The percentile.
 */
function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

/**
 * Boot the engine with the four heroes and a floor the physics knows.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: HEROES.map((name) => ({
        id: `char.${name.toLowerCase()}`,
        type: 'character' as const,
        src: `/lessons/characters/${name}/character.json`,
        rig: { backend: 'aosrig-splat' as const },
      })),
    },
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      physics({ gravity: [0, -9.81, 0], wasmUrl: joltWasmUrl }),
      splat(),
      {
        id: 'ragdoll-page',
        init() {},
        update(dt) {
          state.bridge?.update(dt);
          state.update?.(dt);
        },
        dispose() {
          state.bridge?.dispose();
        },
      },
    ],
  });
  engine.camera.near = 0.05;
  engine.camera.far = 200;

  // The floor: drawn as a grid, and known to the physics as a slab whose top is at y = 0,
  // the way a game's place gives its collider.
  const grid = new GridHelper(60, 60, 0x3a3b44, 0x26272e);
  grid.position.y = 0.001;
  engine.scene.add(grid);
  const floor = new Mesh(new PlaneGeometry(60, 60), new MeshBasicMaterial({ color: 0x1a1b20 }));
  floor.rotation.x = -Math.PI / 2;
  engine.scene.add(floor);
  const world = engine.get('physics');
  world.addBody({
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

  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;

  // The heroes in a row across the camera: along x for the front view, along z for the
  // side view (the camera stands at the side, where a row along x would hide the hero
  // in focus behind its neighbour).
  const actors: Actor[] = HEROES.map((name, i) => {
    const group = new Object3D();
    group.name = `actor:${name}`;
    const along = (i - heroInFocus) * SPACING;
    const x = viewAsked === 'side' ? 0 : along;
    const z = viewAsked === 'side' ? -along : 0;
    group.position.set(x, 0, z);
    engine.scene.add(group);
    const entity = i + 1;
    const actor: Actor = {
      name,
      entity,
      group,
      entry: null,
      chestRest: null,
      chestMoved: 0,
      hitAt: -1,
      fellAt: -1,
    };
    bridge.spawn({
      entity,
      bundle: engine.assets.resolve(`char.${name.toLowerCase()}`),
      parent: group,
      position: { x, y: 0, z },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      onAttached() {
        actor.entry = bridge.entryOf(entity);
        measures.ready.push(name);
        if (!engine.running) engine.start();
      },
    });
    return actor;
  });
  let view: 'front' | 'side' = viewAsked;
  let words = 'The heroes stand on the floor the physics knows.';

  // ---- the controls
  const heroesRow = document.getElementById('heroes') as HTMLElement;
  let focused = heroInFocus;
  const heroButtons = HEROES.map((name, i) => {
    const button = document.createElement('button');
    button.textContent = name;
    if (i === heroInFocus) button.classList.add('on');
    button.addEventListener('click', () => {
      focused = i;
      heroButtons.forEach((b, k) => b.classList.toggle('on', k === i));
    });
    heroesRow.appendChild(button);
    return button;
  });

  /**
   * Where a blow lands and which way it goes on a hero: the chest from the front (the
   * hero faces +Z, so the blow travels -Z) or from the side (the blow travels across).
   *
   * @param a The hero.
   * @param where Chest or head.
   * @returns The point and the direction, world.
   */
  function blowOn(
    a: Actor,
    where: 'chest' | 'head',
  ): { at: [number, number, number]; direction: [number, number, number] } {
    const joint = bridge.jointOf(a.entity, where === 'head' ? 'head' : 'Chest');
    const neck = bridge.jointOf(a.entity, 'Neck1');
    const p = joint?.position ?? a.group.position;
    const at: [number, number, number] =
      where === 'chest' && neck
        ? [(p.x + neck.position.x) / 2, (p.y + neck.position.y) / 2, (p.z + neck.position.z) / 2]
        : [p.x, p.y + (where === 'head' ? 0.08 : 0), p.z];
    // From the character's front (travelling back, -Z) unless the blow is asked from the
    // side (across the character, -X).
    const direction: [number, number, number] = blowFrom === 'side' ? [-1, 0, 0] : [0, 0, -1];
    // The blow arrives from the camera's side: a little before the point, travelling in.
    at[0] -= direction[0] * 0.1;
    at[2] -= direction[2] * 0.1;
    return { at, direction };
  }

  /**
   * A blow on a hero, measured.
   *
   * @param a The hero.
   * @param strength How hard.
   */
  function hit(a: Actor, strength: HitRequest['strength']): void {
    const where = strength === 'big' || strength === 'big-shot' ? 'head' : 'chest';
    const blow = blowOn(a, where);
    const chestNow = bridge.jointOf(a.entity, 'Chest');
    a.chestRest = chestNow ? chestNow.position.clone() : null;
    a.chestMoved = 0;
    a.hitAt = measures.seconds;
    a.fellAt = -1;
    measures.hitWall = Date.now();
    const said = bridge.hit(a.entity, { ...blow, strength });
    words = said ? `${a.name}: ${said}` : `${a.name}: the blow landed nowhere`;
    measures.words = words;
  }

  const act = (name: string): void => {
    const a = actors[focused];
    switch (name) {
      case 'small':
        hit(a, 'small');
        break;
      case 'big':
        hit(a, 'big');
        break;
      case 'shot':
        hit(a, 'shot');
        break;
      case 'push':
        hit(a, 60);
        break;
      case 'fall':
        a.hitAt = measures.seconds;
        a.fellAt = -1;
        measures.hitWall = Date.now();
        bridge.fall(a.entity);
        words = `${a.name}: falls where it stands`;
        break;
      case 'recover':
        bridge.recover(a.entity);
        words = `${a.name}: back up`;
        break;
      case 'all':
        for (const b of actors) {
          b.hitAt = measures.seconds;
          b.fellAt = -1;
          hit(b, 'big');
        }
        words = 'All four: a big hit each';
        break;
      case 'allup':
        for (const b of actors) bridge.recover(b.entity);
        words = 'All four: back up';
        break;
      default:
        return;
    }
    measures.words = words;
  };
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-hit]')) {
    button.addEventListener('click', () => {
      act(button.dataset.hit ?? '');
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-act]')) {
    button.addEventListener('click', () => {
      act(button.dataset.act ?? '');
    });
  }
  const viewButtons = document.querySelectorAll<HTMLButtonElement>('[data-view]');
  for (const button of viewButtons) {
    button.addEventListener('click', () => {
      view = button.dataset.view === 'side' ? 'side' : 'front';
      viewButtons.forEach((b) => b.classList.toggle('on', b === button));
    });
    if (button.dataset.view === view) button.classList.add('on');
    else button.classList.remove('on');
  }
  window.addEventListener('keydown', (e) => {
    const keys: Record<string, string> = {
      '1': 'small',
      '2': 'big',
      '3': 'shot',
      '4': 'push',
      f: 'fall',
      r: 'recover',
      a: 'all',
      u: 'allup',
    };
    const name = keys[e.key];
    if (name) act(name);
    if (e.key === 'v') view = view === 'front' ? 'side' : 'front';
  });
  (window as unknown as { __act: (name: string) => void }).__act = act;
  (window as unknown as { __bridge: CharacterBridge }).__bridge = bridge;
  (window as unknown as { __actors: Actor[] }).__actors = actors;
  (window as unknown as { __view: (v: 'front' | 'side') => void }).__view = (v) => {
    view = v;
  };

  // ---- the frame
  let seconds = 0;
  let autoDone = false;
  let upDone = false;
  let standSince = -1;
  const frameTimes: number[] = [];
  const ragdollTimes: number[] = [];
  let lastFrameAt = performance.now();
  const aspect = (): number => Math.max(0.2, canvas.clientWidth / Math.max(1, canvas.clientHeight));

  state.update = (dt) => {
    seconds += dt;
    measures.seconds = seconds;
    measures.frame += 1;
    const now = performance.now();
    frameTimes.push(now - lastFrameAt);
    lastFrameAt = now;
    if (frameTimes.length > 120) frameTimes.shift();

    const allUp = measures.ready.length === HEROES.length;
    if (allUp && standSince < 0) standSince = seconds;
    if (turning) for (const a of actors) a.group.rotation.y += dt * 0.3;

    // The automatic run, for the recordings: the blow AUTO_AFTER_S seconds after the heroes
    // stand, so a recording that starts a second after shows them standing first.
    if (auto && allUp && !autoDone && seconds - standSince > AUTO_AFTER_S) {
      autoDone = true;
      act(auto);
    }
    if (
      auto &&
      autoDone &&
      !upDone &&
      upAfter > 0 &&
      seconds - standSince > AUTO_AFTER_S + upAfter
    ) {
      upDone = true;
      act(auto === 'all' ? 'allup' : 'recover');
    }

    // The measures: the chest's move for a small hit, the fall's time to rest, the events.
    let down = 0;
    let ragdollMs = 0;
    for (const a of actors) {
      const ragdoll = a.entry?.ragdoll;
      if (!ragdoll) continue;
      ragdollMs += ragdoll.cost.ms;
      if (ragdoll.phase === 'down') down += 1;
      if (a.chestRest && ragdoll.phase === 'react') {
        const c = bridge.jointOf(a.entity, 'Chest');
        if (c) a.chestMoved = Math.max(a.chestMoved, c.position.distanceTo(a.chestRest));
      }
    }
    measures.down = down;
    ragdollTimes.push(ragdollMs);
    if (ragdollTimes.length > 120) ragdollTimes.shift();
    for (const end of bridge.clipEnds) {
      if (end.clip !== 'ragdoll') continue;
      measures.events.push({ entity: end.entity, name: end.name, time: end.time });
      const a = actors[end.entity - 1];
      if (end.name === 'fell' && a.fellAt < 0) {
        a.fellAt = seconds;
        const hips = bridge.jointOf(a.entity, 'root');
        const h = bridge.jointOf(a.entity, 'head');
        if (a === actors[focused]) {
          measures.fall = {
            secondsToRest: seconds - a.hitAt,
            hipsY: hips?.position.y ?? 0,
            headY: h?.position.y ?? 0,
          };
        }
      }
      if (end.name === 'recovered' && a.chestRest && a === actors[focused]) {
        measures.smallHit = { chestMoved: a.chestMoved, secondsBack: seconds - a.hitAt };
        a.chestRest = null;
      }
    }
    bridge.clipEnds.length = 0;
    measures.frameMs = { p50: percentile(frameTimes, 0.5), p95: percentile(frameTimes, 0.95) };
    measures.ragdollMs = { p50: percentile(ragdollTimes, 0.5), max: Math.max(0, ...ragdollTimes) };
    const f = actors[focused];
    measures.phase = f.entry?.ragdoll?.phase ?? 'none';
    measures.phaseSeconds = f.entry?.ragdoll?.t ?? 0;

    // The camera: the body framing on the hero in focus, from the front or the side.
    const m = f.entry?.measures;
    if (m) {
      const framing = framingFor(framingName, m, aspect());
      const p = f.group.position;
      const yaw = view === 'side' ? Math.PI / 2 : 0;
      const ex = framing.eye[0] * Math.cos(yaw) + framing.eye[2] * Math.sin(yaw);
      const ez = -framing.eye[0] * Math.sin(yaw) + framing.eye[2] * Math.cos(yaw);
      engine.camera.position.set(p.x + ex, framing.eye[1], p.z + ez);
      engine.camera.lookAt(
        p.x + framing.target[0],
        framing.target[1] - 0.15,
        p.z + framing.target[2],
      );
      engine.camera.fov = framing.fovDeg;
      engine.camera.updateProjectionMatrix();
    }

    // The words on the panel.
    const lines: string[] = [];
    lines.push(`<b>${f.name}</b>  ${words}`);
    const phase = f.entry?.ragdoll?.phase;
    const phaseWords: Record<string, string> = {
      stand: 'standing, the parts led by the animation',
      react: 'reacting: the upper body on the physics, the muscles pulling back',
      down: 'down: every part on the physics, lying on the floor',
      rise: 'rising: the lying pose blending back into the animation',
    };
    if (phase) lines.push(phaseWords[phase] ?? phase);
    if (measures.smallHit) {
      lines.push(
        `Small hit: the chest moved ${(measures.smallHit.chestMoved * 100).toFixed(1)} cm at most, back in ${measures.smallHit.secondsBack.toFixed(2)} s`,
      );
    }
    if (measures.fall) {
      lines.push(
        `Fall: at rest after ${measures.fall.secondsToRest.toFixed(2)} s, the hips ${(measures.fall.hipsY * 100).toFixed(0)} cm and the head ${(measures.fall.headY * 100).toFixed(0)} cm over the floor`,
      );
    }
    lines.push(
      `Frame ${measures.frameMs.p50.toFixed(1)} ms (p95 ${measures.frameMs.p95.toFixed(1)}), the bodies ${measures.ragdollMs.p50.toFixed(2)} ms, ${String(down)} of 4 down`,
    );
    statsElement.innerHTML = lines.join('\n');
    subtitle.textContent = allUp
      ? 'Keys: 1 small hit, 2 big hit, 3 shot, 4 push, F fall, R recover, A all four down, U all up, V view'
      : `loading the heroes: ${String(measures.ready.length)} of 4`;
  };
}

main().catch(fail);
