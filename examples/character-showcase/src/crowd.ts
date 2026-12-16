/**
 * Several characters at once under the movement system, as a new game gets it (nothing
 * said to the bridge: each character's own motion set over the engine's shared one), with
 * what it costs on screen (`crowd.html`).
 *
 * Each character has a walker of its own on a lane and is asked the same things a little
 * apart: stand, walk, stop, run, stop, turn around and walk back. The take carries the
 * walker, as a game's body is carried.
 *
 * | Address | Does |
 * | --- | --- |
 * | `?names=Lars,Vesper,Lars,Vesper` | Who stands on the lanes (folders of `public/lessons/characters/`, never committed) |
 * | `?backend=webgl` | The page without the new graphics path (the movement system is bones, not drawing) |
 * | `?motion=off` | The system off, for the comparison: today's way |
 * | `?set=shared` | Every character on the engine's shared set alone: a package's own takes are left out |
 * | `?light=1` | The light stage |
 * | `?overlay=0` | No timing overlay |
 * | `?probe=1` | A pose probe per character, for a check by numbers (`window.__CROWD__.probes`) |
 * | `?life=off` | No life layer (no breath, glances or look): the head is the take's own, for a check of what a switch of takes leaves on it |
 * | `?still=1` | Nobody is asked to move: the characters only stand (what a page of talking characters does) |
 *
 * `window.__CROWD__` holds the numbers: per frame, what the movement system took for every
 * character together and for the slowest one (the search and the pose; the feet's hold),
 * how many searches fell on the frame, and each search's own time.
 */
import { createEngine, type Engine } from 'gameable/core';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  type CharacterBridge,
  type CharacterBridgeEntry,
} from 'gameable/host/characters';
import { Color, GridHelper, Mesh, MeshBasicMaterial, Object3D, PlaneGeometry } from 'three/webgpu';

import { createPoseProbe } from './moveDemo';

const query = new URLSearchParams(location.search);
const names = (query.get('names') ?? 'Lars,Vesper,Lars,Vesper').split(',').filter(Boolean);
const backend = query.get('backend') === 'webgl' ? 'webgl' : 'webgpu';
const motionOff = query.get('motion') === 'off';
const sharedAlone = query.get('set') === 'shared';
const lightStage = query.get('light') === '1';
const overlayOn = query.get('overlay') !== '0';
const probeOn = query.get('probe') === '1';
const stillOn = query.get('still') === '1';
/** Metres between two lanes. */
const LANE = 1.6;
/** Seconds each character is asked its things after the one beside it. */
const APART = 0.7;

/** What one character is asked, in order: seconds, metres a second, the way to go (radians about +Y). */
const SCRIPT: readonly (readonly [number, number, number])[] = [
  [2, 0, 0],
  [5, 1.2, 0],
  [2.5, 0, 0],
  [4, 3.6, 0],
  [3, 0, 0],
  [5, 1.2, Math.PI],
  [2.5, 0, Math.PI],
  [4, 3.6, Math.PI],
  [3, 0, Math.PI],
];
const SCRIPT_SECONDS = SCRIPT.reduce((sum, step) => sum + step[0], 0);

interface Actor {
  name: string;
  entity: number;
  group: Object3D;
  yaw: number;
  entry: CharacterBridgeEntry | null;
  /** Whether its layers' updates are timed yet. */
  timed: boolean;
  feetTimed: boolean;
  /** This frame's milliseconds: the takes (search and pose), the feet's hold. */
  motionMs: number;
  feetMs: number;
  searches: number;
}

/** A run of numbers with its mean, its ninety-fifth percentile and its most. */
interface Spread {
  mean: number;
  p95: number;
  most: number;
}

interface Crowd {
  ready: number;
  characters: number;
  backend: string;
  seconds: number;
  frames: number;
  /** Per frame, all characters together: the takes, the feet. Milliseconds. */
  motion: Spread;
  feet: Spread;
  /** Per frame, the slowest single character (takes and feet together). */
  slowest: Spread;
  /** One search's own time, milliseconds. */
  search: Spread;
  /** Searches that fell on one frame, at most; and frames with more than one. */
  searchesMost: number;
  framesWithTwo: number;
  /** The walk and the run as played: metres a second and steps a minute, of character 1. */
  walk: { speed: number; cadence: number };
  run: { speed: number; cadence: number };
  set: string;
  takes: number;
  framesSearched: number;
  probes: { rows: number[]; more: number[]; sharpest: string[] }[];
  reset(): void;
}

/**
 * The mean, the ninety-fifth percentile and the most of a run of numbers.
 *
 * @param values The numbers.
 * @returns The three.
 */
function spreadOf(values: number[]): Spread {
  if (values.length === 0) return { mean: 0, p95: 0, most: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  let sum = 0;
  for (const v of sorted) sum += v;
  return {
    mean: sum / sorted.length,
    p95: sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))],
    most: sorted[sorted.length - 1],
  };
}

/** Boot the engine, stand the characters on their lanes and run. */
async function main(): Promise<void> {
  const canvas = document.querySelector('canvas');
  if (!canvas) throw new Error('no canvas');
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  const unique = [...new Set(names)];
  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: unique.map((name) => ({
        id: `char.${name.toLowerCase()}`,
        type: 'character' as const,
        src: `/lessons/characters/${name}/character.json`,
        rig: { backend: 'aosrig-splat' as const },
      })),
    },
    renderer: { backend, antialias: false },
    modules: [
      splat(),
      {
        id: 'crowd',
        init() {},
        update(dt) {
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
  const grid = lightStage
    ? new GridHelper(240, 240, 0x9aa0ad, 0xb4b9c4)
    : new GridHelper(240, 240, 0x3a3b44, 0x26272e);
  if (lightStage) engine.scene.background = new Color(0xe4e7ed);
  grid.position.y = 0.001;
  engine.scene.add(grid);
  const floor = new Mesh(
    new PlaneGeometry(240, 240),
    new MeshBasicMaterial({ color: lightStage ? 0xcfd3db : 0x1a1b20 }),
  );
  floor.rotation.x = -Math.PI / 2;
  engine.scene.add(floor);

  // Nothing said about the movement system: what a new game gets. (`?motion=off`: the one switch.)
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    ...(motionOff ? { motion: false as const } : sharedAlone ? { motion: { set: 'shared' } } : {}),
    ...(query.get('life') === 'off' ? { life: false } : {}),
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;
  (window as unknown as { __BRIDGE__: CharacterBridge }).__BRIDGE__ = bridge;

  const actors: Actor[] = names.map((name, i) => {
    const group = new Object3D();
    group.name = `actor:${String(i + 1)}`;
    group.position.set((i - (names.length - 1) / 2) * LANE, 0, 0);
    engine.scene.add(group);
    const entity = i + 1;
    const actor: Actor = {
      name,
      entity,
      group,
      yaw: 0,
      entry: null,
      timed: false,
      feetTimed: false,
      motionMs: 0,
      feetMs: 0,
      searches: 0,
    };
    bridge.spawn({
      entity,
      bundle: engine.assets.resolve(`char.${name.toLowerCase()}`),
      parent: group,
      // (its place in the world, as the bridge wants it: all at 0 stood them in one spot)
      position: { x: group.position.x, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      onAttached() {
        actor.entry = bridge.entryOf(entity);
        if (!engine.running) engine.start();
      },
    });
    return actor;
  });

  // ---- the numbers
  const perFrame = { motion: [] as number[], feet: [] as number[], slowest: [] as number[] };
  const searchTimes: number[] = [];
  let searchesMost = 0;
  let framesWithTwo = 0;
  let frames = 0;
  let seconds = 0;
  /** Character 1's steps and travel while it walks and while it runs. */
  const gait = { walk: [0, 0, 0], run: [0, 0, 0] };
  let lastLeft = 0;
  const crowd: Crowd = {
    ready: 0,
    characters: names.length,
    backend: engine.ctx.caps.webgpu ? 'the new graphics path' : 'without the new graphics path',
    seconds: 0,
    frames: 0,
    motion: { mean: 0, p95: 0, most: 0 },
    feet: { mean: 0, p95: 0, most: 0 },
    slowest: { mean: 0, p95: 0, most: 0 },
    search: { mean: 0, p95: 0, most: 0 },
    searchesMost: 0,
    framesWithTwo: 0,
    walk: { speed: 0, cadence: 0 },
    run: { speed: 0, cadence: 0 },
    set: '',
    takes: 0,
    framesSearched: 0,
    probes: [],
    reset() {
      perFrame.motion.length = perFrame.feet.length = perFrame.slowest.length = 0;
      searchTimes.length = 0;
      searchesMost = framesWithTwo = frames = 0;
    },
  };
  (window as unknown as { __CROWD__: Crowd }).__CROWD__ = crowd;
  const probes = probeOn ? actors.map((actor) => createPoseProbe(actor.group)) : [];
  crowd.probes = probes;

  /**
   * Time a character's layers from here on: its takes' update (the search and the pose) and
   * its feet's hold, each wrapped once.
   *
   * @param actor The character.
   */
  function time(actor: Actor): void {
    const motion = actor.entry?.motion;
    if (motion && !actor.timed) {
      actor.timed = true;
      const update = motion.update.bind(motion);
      motion.update = (frame) => {
        const before = motion.debug.searches;
        const started = performance.now();
        update(frame);
        actor.motionMs += performance.now() - started;
        if (motion.debug.searches > before) {
          actor.searches += motion.debug.searches - before;
          searchTimes.push(motion.debug.searchMs);
        }
      };
    }
    const feet = actor.entry?.footPlant;
    if (feet && !actor.feetTimed) {
      actor.feetTimed = true;
      const update = feet.update.bind(feet);
      feet.update = (context) => {
        const started = performance.now();
        update(context);
        actor.feetMs += performance.now() - started;
      };
    }
  }

  const overlay = document.getElementById('overlay');
  /** Where the camera looks and how far back it stands, eased. */
  const view = { x: 0, z: 0, back: 3.2 + names.length };
  const out: [number, number] = [0, 0];
  const velocity = { x: 0, y: 0, z: 0 };
  let shown = 0;

  state.update = (dt) => {
    seconds += dt;
    crowd.seconds = seconds;
    crowd.ready = actors.filter((actor) => actor.entry?.ready).length;
    // ---- what each character is asked, and its walker carried by its take
    for (const [i, actor] of actors.entries()) {
      if (!actor.entry?.ready) continue;
      let t = (((seconds - i * APART) % SCRIPT_SECONDS) + SCRIPT_SECONDS) % SCRIPT_SECONDS;
      let speed = 0;
      let heading = 0;
      for (const step of SCRIPT) {
        if (t < step[0]) {
          speed = stillOn || seconds < i * APART ? 0 : step[1];
          heading = step[2];
          break;
        }
        t -= step[0];
      }
      velocity.x = Math.sin(heading) * speed;
      velocity.z = Math.cos(heading) * speed;
      bridge.setState(actor.entity, speed > 0 ? 'move' : 'idle', velocity, true);
      // The walker: at the take's own speed when a take carries it, as asked otherwise.
      const carried = bridge.carriedVelocity?.(actor.entity, out) === true;
      actor.group.position.x += (carried ? out[0] : velocity.x) * dt;
      actor.group.position.z += (carried ? out[1] : velocity.z) * dt;
      // It turns to the way it is asked to go, a half turn in a second at most.
      if (speed > 0) {
        let turn = heading - actor.yaw;
        turn = ((((turn + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
        const most = Math.PI * dt;
        actor.yaw += Math.max(-most, Math.min(most, turn));
        actor.group.rotation.y = actor.yaw;
      }
      time(actor);
      actor.motionMs = actor.feetMs = 0;
      actor.searches = 0;
    }
    bridge.update(dt);
    // ---- this frame's cost
    let motionMs = 0;
    let feetMs = 0;
    let slowest = 0;
    let searches = 0;
    let moving = 0;
    for (const actor of actors) {
      if (!actor.timed) continue;
      moving += 1;
      motionMs += actor.motionMs;
      feetMs += actor.feetMs;
      slowest = Math.max(slowest, actor.motionMs + actor.feetMs);
      searches += actor.searches;
    }
    if (moving === actors.length || (motionOff && crowd.ready === actors.length)) {
      frames += 1;
      perFrame.motion.push(motionMs);
      perFrame.feet.push(feetMs);
      perFrame.slowest.push(slowest);
      searchesMost = Math.max(searchesMost, searches);
      if (searches > 1) framesWithTwo += 1;
      if (perFrame.motion.length > 6000) crowd.reset();
    }
    // Character 1's walk and run as played: its take's own speed, and its left foot's landings.
    const first = actors[0].entry?.motion;
    if (first?.engaged) {
      const which =
        first.debug.gait === 'walk' ? gait.walk : first.debug.gait === 'run' ? gait.run : null;
      if (which && first.debug.gait === first.debug.toward) {
        which[0] += dt;
        which[1] += first.speed * dt;
        if (first.contacts[0] === 1 && lastLeft === 0) which[2] += 1;
      }
      lastLeft = first.contacts[0];
    }
    if (probeOn)
      for (const [i, actor] of actors.entries()) {
        const motion = actor.entry?.motion;
        const held = actor.entry?.footPlant?.measures.held;
        const pull = actor.entry?.footPlant?.measures.pull;
        if (actor.entry?.ready)
          probes[i].sample(
            seconds,
            motion?.engaged ? motion.contacts[0] : (held?.[0] ?? 0),
            motion?.engaged ? motion.contacts[1] : (held?.[1] ?? 0),
            motion?.debug.jumps ?? 0,
            pull?.[0] ?? 0,
            pull?.[1] ?? 0,
          );
      }
    // The camera: a three-quarter view of the lanes, keeping the characters' middle in frame.
    let midX = 0;
    let midZ = 0;
    let spread = 0;
    for (const actor of actors) {
      midX += actor.group.position.x / actors.length;
      midZ += actor.group.position.z / actors.length;
    }
    for (const actor of actors)
      spread = Math.max(
        spread,
        Math.hypot(actor.group.position.x - midX, actor.group.position.z - midZ),
      );
    // (eased, so a character leaving the group does not jerk the view)
    view.x += (midX - view.x) * Math.min(1, dt * 2);
    view.z += (midZ - view.z) * Math.min(1, dt * 2);
    view.back += (3.2 + spread * 1.5 - view.back) * Math.min(1, dt * 1.5);
    engine.camera.position.set(view.x + view.back * 0.8, 1.7, view.z + view.back * 0.6);
    engine.camera.lookAt(view.x, 0.95, view.z);

    // ---- the overlay, twice a second
    if (seconds - shown < 0.5) return;
    shown = seconds;
    crowd.frames = frames;
    crowd.motion = spreadOf(perFrame.motion);
    crowd.feet = spreadOf(perFrame.feet);
    crowd.slowest = spreadOf(perFrame.slowest);
    crowd.search = spreadOf(searchTimes);
    crowd.searchesMost = searchesMost;
    crowd.framesWithTwo = framesWithTwo;
    crowd.walk = {
      speed: gait.walk[0] > 0 ? gait.walk[1] / gait.walk[0] : 0,
      cadence: gait.walk[0] > 0 ? (gait.walk[2] * 2 * 60) / gait.walk[0] : 0,
    };
    crowd.run = {
      speed: gait.run[0] > 0 ? gait.run[1] / gait.run[0] : 0,
      cadence: gait.run[0] > 0 ? (gait.run[2] * 2 * 60) / gait.run[0] : 0,
    };
    const load = actors[0].entry?.motionLoad;
    crowd.set = load?.set ?? '';
    crowd.takes = load?.takes ?? 0;
    crowd.framesSearched = load?.frames ?? 0;
    if (!overlay || !overlayOn) return;
    const n = Math.max(1, moving);
    const ms = (v: number): string => v.toFixed(2);
    overlay.innerHTML = motionOff
      ? `<b>${String(names.length)} characters</b>, the movement system off: today's way`
      : moving < actors.length
        ? `<b>${String(crowd.ready)} of ${String(names.length)} characters stand</b>; ${String(moving)} moved by their takes so far`
        : `<b>${String(names.length)} characters</b> moved by their takes, ${crowd.backend}<br>` +
          `Movement, all of them: <b>${ms(crowd.motion.mean)} ms a frame</b> (most ${ms(crowd.motion.most)}); each: ${ms(crowd.motion.mean / n)} ms<br>` +
          `Feet held, all of them: <b>${ms(crowd.feet.mean)} ms a frame</b>; each: ${ms(crowd.feet.mean / n)} ms<br>` +
          `One search: <b>${ms(crowd.search.mean)} ms</b> (most ${ms(crowd.search.most)}), among ${String(crowd.framesSearched)} frames of ${String(crowd.takes)} takes<br>` +
          `Searches on one frame, at most: ${String(crowd.searchesMost)}`;
  };
}

main().catch((cause: unknown) => {
  const overlay = document.getElementById('overlay');
  if (overlay) overlay.textContent = cause instanceof Error ? cause.message : String(cause);
  console.error(cause);
});
