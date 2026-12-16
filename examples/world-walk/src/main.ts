/**
 * The host: open a world package and make it playable at once.
 *
 * It boots the engine, asks the dev server which worlds the folder holds,
 * loads the chosen one through `gameable/world` (the place, its collision,
 * every loose thing as a body, the sounds), and then starts the game, which
 * walks the sample character in it. The page's own controls: Names (each
 * thing's label over it, loose and fixed told apart), Things as points (the
 * loose things drawn as their points instead of their models, when the world
 * gives them points), Ride (get on and off a thing that can be driven, shown
 * when the world holds one: the walker sits on it, hands on the grips and feet
 * on the rests), Put things back, and the world picker when the folder holds
 * several.
 */
import { parseManifest } from 'gameable/assets';
import aosrigUrl from 'gameable/assets/aosrig_v0.glb?url';
import { audio } from 'gameable/audio';
import {
  bindFeatures,
  createBadge,
  createEngine,
  resolveFeatures,
  type EngineModule,
} from 'gameable/core';
import { input } from 'gameable/input';
import { physics } from 'gameable/physics';
import { featuresOf, type GameDefinition, type HostApi } from 'gameable';
import { splat } from 'gameable/splat';
import {
  createEngineAdapter,
  createEngineHost,
  createGameSlot,
  createHostLoop,
  createSandbox,
  type HudModel,
  type HudRenderer,
  type Sandbox,
} from 'gameable/host';
import type { CharacterBridge } from 'gameable/host/characters';
import { characterFeature } from 'gameable/character/features';
import { multiplayerFeature } from 'gameable/rooms/features';
import {
  createWorldBridge,
  world,
  WorldFormatError,
  type WorldBridge,
  type WorldLoadProgress,
} from 'gameable/world';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';

/** One world the folder holds. */
interface WorldChoice {
  id: string;
  name: string;
}

/** What the page tells a test, and where the numbers are read from. */
export interface WorldWalkReport {
  /** `opening`, `playable` (walk in), `complete` (the sounds too) or `failed`. */
  state: 'opening' | 'playable' | 'complete' | 'failed';
  /** The world's id. */
  world: string;
  /** Whether this device took the lighter copies. */
  lite: boolean;
  /**
   * Which copy of each thing was loaded: its lighter one, or its full one (a thing by itself on
   * a desk, or the measurement's switch).
   */
  copies: 'lite' | 'full';
  /** True in a world with no place: a thing by itself in the white world. */
  plain: boolean;
  /** Which renderer the page is on. */
  backend: string;
  /** Milliseconds from the page opening to each part arriving. */
  sincePageOpened: Record<string, number>;
  /** Milliseconds from the load starting to each part arriving. */
  timings: Readonly<Record<string, number>>;
  /** Every thing: label, loose or fixed, where it is now. */
  things(): {
    id: string;
    label: string;
    state: string;
    position: number[];
    moved: boolean;
    away: boolean;
  }[];
  /** The hero's feet. */
  hero(): number[];
  /** Frame times over the last frames, milliseconds: mean, the slowest one in twenty, and how many. */
  frames(): { mean: number; p95: number; count: number };
  /** Bytes downloaded from the world's folder, and how many files. */
  bytes(): { bytes: number; files: number };
  /** What the game last put on the HUD. */
  hud(): unknown;
  /**
   * A thing with moving parts: set one joint by its name (degrees for a hinge), and read
   * every joint's value now. A measurement's door; a game uses `things.joint`.
   */
  joint(id: string, joint: string, value: number): number;
  joints(id: string): Record<string, number>;
  /** A thing that drives: the rider's wish, and how fast it goes along its own front (m/s). */
  drive(id: string, throttle: number, right: number, brake?: number): boolean;
  speed(id: string): number;
  /**
   * The speed a thing that drives is held at here, metres a second; a number sets it. A
   * measurement's switch (how a thing turns at 20 or 30 m/s): nothing on the page calls it.
   */
  rideSpeed(speed?: number): number;
  /**
   * What a game does when its rider is knocked off: throw the walker off what it rides, moving
   * as told (metres a second, in the world), and leave a thing that drives with nobody to
   * balance it (false) or hold it again (true). A measurement's doors: nothing on the page
   * calls them.
   */
  throwOff(x: number, y: number, z: number): boolean;
  balance(id: string, on: boolean): boolean;
  /** Every thing's turn now (x, y, z, w), by id. */
  turns(): Record<string, number[]>;
  /**
   * In a world made of several places: how its collision, brought in by piece, stands (tiles and
   * pieces in, the longest build), and which things wait for their ground. Null in a world of
   * one place. A measurement's door: nothing on the page calls it.
   */
  collision(): Record<string, number | string[]> | null;
  /** Name the players' eyes for the collision by piece (`world.players`). A measurement's door. */
  players(eyes: { x: number; z: number }[] | null): void;
  /** The sounds: whether the place's loop plays, how many of the things' sounds are in, how many were played. */
  sounds(): { room: boolean; impacts: number; played: number } | null;
  /** The height of the first solid surface under a point, or null when there is none. */
  ground(x: number, y: number, z: number): number | null;
  /** Multiply the light the package gives; 1 is the package's own numbers. */
  light(gain: number): void;
  /**
   * The walker while it sits on a thing: how far its back leans, degrees, and how far each
   * hand and foot is from its spot, metres (left hand, right hand, left foot, right foot);
   * null on foot.
   */
  rider(): { lean: number; miss: number[] } | null;
  /** Where each of a thing's rider spots is now, in the world, by its name. */
  spots(id: string): Record<string, number[]>;
  /** Where one of the walker's joints is now, in the world, by the joint's name; null with none. */
  bone(name: string): number[] | null;
  /**
   * Where the view that follows a thing being ridden sits: metres behind it, over its base
   * and to its left (4.6, 1.9 and 0 on the page). A measurement's switch: nothing on the
   * page calls it.
   */
  follow(back: number, up: number, side: number): void;
  /** Whether the loose things are drawn as their points (true) or as their models. */
  asPoints(): boolean;
  /**
   * The loose things' points: how many things have them, how many points, and whether they
   * are inside the place's own points (sorted with them).
   */
  points(): { things: number; total: number; inPlace: boolean } | null;
  /** Draw the loose things as points or as models; resolves when they are. */
  drawAs(form: 'mesh' | 'splat'): Promise<void>;
  /**
   * A world made of several places: its backdrop (first, when it has one) and every place, as
   * they stand now: waiting, loading or in, its points and its file's bytes, and the
   * milliseconds from the load's start to its file being asked for and to all of it being drawn.
   * `held` is the points in or on their way, `budget` the most held at once. Empty lists for a
   * world of one place.
   */
  places(): {
    budget: number;
    held: number;
    allIn: boolean;
    layers: {
      id: string;
      state: string;
      points: number;
      bytes: number;
      askedMs: number | null;
      inMs: number | null;
    }[];
  };
  /**
   * Every frame's milliseconds, kept from `framesStart()` until `framesRead()` (which stops
   * the recording): how many frames, the middle one, the slowest in twenty, in a hundred, the
   * slowest of all, how many took over 33 ms, and the mean. A measurement's door.
   */
  framesStart(): void;
  /**
   * A world made of several places: the depth, in metres, below which its one object's depth
   * bins stay nearly even (1 on the page; some thousands is close to even bins all the way,
   * which is how a place of one object is sorted), and how far beyond the screen's edge a
   * point may be and still be drawn (2 on the page, in screen halves). A measurement's switch.
   */
  sortNear(metres: number, cullMargin?: number): boolean;
  framesRead(): {
    count: number;
    mean: number;
    p50: number;
    p95: number;
    p99: number;
    worst: number;
    over33: number;
    seconds: number;
  };
  /** Shove a loose thing, by its id: an impulse at its middle, newton-seconds (a measurement). */
  push(id: string, x: number, y: number, z: number): void;
  /**
   * Break a thing in pieces, by its id (or one piece, by `<thing>.<piece>`), and put a thing
   * back whole, as game code asks: the `break` and `reset` thing commands, through the
   * bridge. `x`, `y`, `z`: metres a second added to each piece. A measurement's door: nothing
   * on the page calls it.
   */
  breakApart(id: string, x?: number, y?: number, z?: number): boolean;
  reset(id?: string): void;
  /**
   * Hold the view at a spot, looking at another (a close picture of a thing); with no numbers,
   * give it back to the game. `alone` leaves the walker's figure out (the view from the walker's
   * own eye). A measurement's switch: nothing on the page calls it.
   */
  view(
    from?: [number, number, number],
    at?: [number, number, number],
    fov?: number,
    alone?: boolean,
  ): void;
}

declare global {
  interface Window {
    /** The page's report, for a test and for the numbers. */
    __WORLD_WALK__?: WorldWalkReport;
  }
}

const BASE = import.meta.env.BASE_URL;
const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const canvas = $<HTMLCanvasElement>('canvas');
const about = $('about');
const loading = $('loading');
const loadingWords = $('loading-words');
const loadingBar = $('loading-bar');
const errorBox = $('error');
const hint = $('hint');
const names = $<HTMLButtonElement>('names');
const points = $<HTMLButtonElement>('points');
const back = $<HTMLButtonElement>('back');
const ride = $<HTMLButtonElement>('ride');
const legend = $('legend');
const picker = $<HTMLSelectElement>('worlds');

/** Where the picker's choice is kept across a reload. */
const CHOICE_KEY = 'world-walk.world';
/**
 * A measurement's switch, kept the same way: `full` loads every thing's full copy instead of its
 * lighter one, so the two loads can be timed side by side. Nothing on the page sets it.
 */
const COPIES_KEY = 'world-walk.copies';
/**
 * A measurement's switch, kept the same way: `on` lets every loose thing drop and settle the
 * moment the world loads (a test that each one rests on what is under it). Nothing on the page
 * sets it.
 */
const SETTLE_KEY = 'world-walk.settle';
/**
 * A measurement's switch, kept the same way: the points a world made of several places holds at
 * once (the loader's `placesBudget`), instead of the loader's own. Nothing on the page sets it.
 */
const BUDGET_KEY = 'world-walk.placesBudget';
/**
 * A measurement's switch, kept the same way: `on` takes the lighter copies whatever the device.
 * Nothing on the page sets it.
 */
const LITE_KEY = 'world-walk.lite';
/** Whether the loose things are drawn as points, kept across a reload and another world. */
const POINTS_KEY = 'world-walk.points';
/**
 * A measurement's switch, kept the same way: the name of a studio character's folder under
 * the dev server's characters folder (`GAMEABLE_CHARACTERS_DIR`); the walker is that character
 * instead of the sample one. Nothing on the page sets it.
 */
const CHARACTER_KEY = 'world-walk.character';

/**
 * Say what went wrong, in the loading card.
 *
 * @param error What went wrong.
 * @returns Nothing.
 */
function fail(error: unknown): void {
  const message =
    error instanceof WorldFormatError || error instanceof Error ? error.message : String(error);
  loading.hidden = false;
  loadingWords.textContent = 'This world did not open.';
  errorBox.hidden = false;
  errorBox.textContent = message;
  if (window.__WORLD_WALK__) window.__WORLD_WALK__.state = 'failed';
  console.error(error);
}

window.addEventListener('error', (event) => {
  fail(event.error ?? event.message);
});
window.addEventListener('unhandledrejection', (event) => {
  fail(event.reason);
});

/**
 * Should this device take the lighter copies? A phone-sized touch screen, a
 * small-memory device, or a browser without the new graphics path.
 *
 * @returns True for the lighter load.
 */
function wantsLite(): boolean {
  const coarse = matchMedia('(pointer: coarse)').matches;
  const shortSide = Math.min(screen.width, screen.height);
  const memoryGb = (navigator as { deviceMemory?: number }).deviceMemory ?? 8;
  return (coarse && shortSide < 900) || memoryGb <= 4 || !('gpu' in navigator);
}

/**
 * Which worlds the folder holds.
 *
 * @returns The list, the made worlds first and a seed last.
 */
async function listWorlds(): Promise<WorldChoice[]> {
  const response = await fetch(`${BASE}worlds/index.json`);
  if (!response.ok) throw new Error('The folder of worlds did not answer.');
  return (await response.json()) as WorldChoice[];
}

/**
 * Boot everything.
 *
 * @returns Resolves once the game is running.
 */
async function main(): Promise<void> {
  createBadge({ corner: 'bottom-right' });
  const opened = performance.now();
  const lite = wantsLite() || sessionStorage.getItem(LITE_KEY) === 'on';
  const touch = matchMedia('(pointer: coarse)').matches;
  // Left to the loader unless a measurement says: the lighter copies, except a thing by itself
  // on a desk, which is taken in full.
  const askedCopies = sessionStorage.getItem(COPIES_KEY);
  const copies = askedCopies === 'full' || askedCopies === 'lite' ? askedCopies : undefined;

  const worlds = await listWorlds();
  if (worlds.length === 0) {
    throw new Error(
      'No world was found. Start the page with GAMEABLE_WORLDS_DIR set to a folder of world packages.',
    );
  }
  const remembered = sessionStorage.getItem(CHOICE_KEY);
  const chosen = worlds.find((w) => w.id === remembered) ?? worlds[0];
  if (worlds.length > 1) {
    for (const choice of worlds) {
      const option = document.createElement('option');
      option.value = choice.id;
      option.textContent = choice.name;
      option.selected = choice.id === chosen.id;
      picker.append(option);
    }
    picker.hidden = false;
    // Another world is a fresh page: everything the first one put on the card is let go.
    picker.addEventListener('change', () => {
      sessionStorage.setItem(CHOICE_KEY, picker.value);
      location.reload();
    });
  }

  // On a touch screen the left thumb walks and a drag turns the view; a tap is a click.
  const inputModule = input({
    pointerLock: true,
    target: canvas,
    touch: { sticks: 'left' },
    overlay: true,
  });
  const modules = [
    // The walker leans in like a person (the default is a light touch): a trunk of 20 kg moves.
    // A made place's collision is rough: a low step, so a chest is a thing to walk into and not a stair.
    physics({
      gravity: [0, -9.81, 0],
      wasmUrl: joltWasmUrl,
      characterStrength: 450,
      characterStepUp: 0.2,
    }),
    inputModule,
    audio(),
    splat(),
    world({ settle: sessionStorage.getItem(SETTLE_KEY) === 'on' }),
  ];
  const slot = createGameSlot();
  // A held view (the report's `view`): set after the game has placed the camera, each frame.
  const held = { on: false, from: [0, 0, 0], at: [0, 0, 0], fov: 0, was: 0 };
  /** The walker's meshes a held view from its own eye has hidden. */
  const hiddenForView: { visible: boolean }[] = [];
  let holdCamera: (() => void) | null = null;
  const holder: EngineModule = {
    id: 'world-walk-view',
    order: 100_000,
    init() {
      return undefined;
    },
    update() {
      if (held.on) holdCamera?.();
    },
    dispose() {
      held.on = false;
    },
  };
  // The view behind a thing being ridden: set after the game has placed the camera, each frame.
  let followView: ((dt: number) => void) | null = null;
  const follow: EngineModule = {
    id: 'world-walk-ride',
    order: 99_000,
    init() {
      return undefined;
    },
    update(dt) {
      followView?.(dt);
    },
    dispose() {
      followView = null;
    },
  };
  const definition: GameDefinition = (await import('./game')).default;
  // The walker: the sample character, or a studio character's exported package when a
  // measurement names one (a folder name of letters, digits, dashes and underscores).
  const asked = sessionStorage.getItem(CHARACTER_KEY) ?? '';
  const studio = /^[\w-]+$/.test(asked) ? asked : '';
  const features = await resolveFeatures(featuresOf(definition), {
    characters: characterFeature(),
    multiplayer: multiplayerFeature(),
  });

  const engine = await createEngine({
    canvas,
    // The page's own assets are one: the sample character. The world brings the rest.
    manifest: parseManifest({
      version: 1,
      baseUrl: '/',
      assets: [
        studio === ''
          ? {
              id: 'char.hero',
              type: 'character',
              src: aosrigUrl,
              tags: ['character'],
              rig: { backend: 'skinned' },
            }
          : {
              id: 'char.hero',
              type: 'character',
              src: `${BASE}characters/${studio}/character.json`,
              tags: ['character'],
              rig: { backend: 'aosrig-splat' },
            },
      ],
    }),
    modules: [
      ...modules,
      ...features.flatMap((feature) => feature.modules),
      slot.module,
      follow,
      holder,
    ],
    fixedHz: 60,
    renderer: { backend: 'auto' },
  });
  const made = engine.get('world');
  holdCamera = () => {
    const camera = engine.ctx.camera as typeof engine.ctx.camera & {
      fov?: number;
      updateProjectionMatrix?: () => void;
    };
    camera.position.set(held.from[0] ?? 0, held.from[1] ?? 0, held.from[2] ?? 0);
    camera.lookAt(held.at[0] ?? 0, held.at[1] ?? 0, held.at[2] ?? 0);
    if (held.fov > 0 && camera.fov !== undefined && camera.fov !== held.fov) {
      camera.fov = held.fov;
      camera.updateProjectionMatrix?.();
    }
    camera.updateMatrixWorld(true);
  };
  const bound = await bindFeatures(features, engine);
  const characters = bound.get('characters') as CharacterBridge | undefined;

  // What the game says goes on the page's own card: the nearest thing, the last one knocked.
  const near = $('near');
  const knocked = $('knocked');
  let said:
    (HudModel & { near?: string; knocked?: string; riding?: string; canRide?: boolean }) | null =
    null;
  /** The id of the thing being ridden, or '' on foot: the view goes behind it. */
  let riding = '';
  const hud: HudRenderer = {
    element: about,
    get model() {
      return said;
    },
    set(json) {
      if (json === undefined) return false;
      said = JSON.parse(json) as HudModel & {
        near?: string;
        knocked?: string;
        riding?: string;
        canRide?: boolean;
      };
      const now = said.riding ?? '';
      if (now !== riding) {
        riding = now;
        rideChanged();
      }
      ride.disabled = riding === '' && said.canRide !== true;
      near.textContent = said.near === '' || said.near === undefined ? 'Nothing' : said.near;
      knocked.textContent =
        said.knocked === '' || said.knocked === undefined ? 'Nothing yet' : said.knocked;
      return true;
    },
    clear() {
      said = null;
    },
    dispose() {
      said = null;
    },
  };

  // The world goes to the game as events and the game's wishes come back as commands.
  let bridge: WorldBridge | null = null;
  const adapter = createEngineAdapter(engine, {
    modules,
    characters,
    hud,
    thing: (command) => bridge?.handle(command),
  });
  // The character bridge goes with it: `things.getOn` sits a character on a thing's spots.
  bridge = createWorldBridge({ world: made, events: adapter.events, characters });

  // ---- riding: the view sits behind the thing ridden, level, and follows it round
  const chase = { x: 0, y: 0, z: 0, yaw: 0, set: false };
  /** Where the following view sits: behind the thing, over its base, and to its left, metres. */
  const chaseFrom = { back: 4.6, up: 1.9, side: 0 };
  /**
   * Riding began or ended: the control and the hint say so (the walker itself sits on the
   * thing, by the game's `things.getOn`).
   *
   * @returns Nothing.
   */
  const rideChanged = (): void => {
    chase.set = false;
    ride.classList.toggle('on', riding !== '');
    ride.setAttribute('aria-pressed', String(riding !== ''));
    ride.textContent = riding !== '' ? 'Get off' : 'Ride';
    hint.textContent =
      riding !== ''
        ? touch
          ? 'Left thumb: up goes, down slows and backs up, sideways steers.'
          : 'W goes, S slows and backs up, A and D steer, space brakes. F gets off.'
        : walkHint + rideHint;
  };
  const walkHint = touch
    ? 'Left thumb walks. Drag to look.'
    : 'Click to look around. WASD walk, shift run, space jump, Q and E turn. Walk into things to push them.';
  /** Said after the walking hint in a world that holds a thing to ride. */
  let rideHint = '';
  followView = (dt: number): void => {
    if (riding === '' || held.on) return;
    const thing = made.things.find((one) => one.id === riding);
    if (thing === undefined) return;
    const q = thing.rotation;
    // The thing's heading on the ground: its own front (+z) turned by where it points.
    const fx = 2 * (q.x * q.z + q.w * q.y);
    const fz = 1 - 2 * (q.x * q.x + q.y * q.y);
    const heading = Math.atan2(fx, fz);
    if (!chase.set) {
      chase.yaw = heading;
      chase.set = true;
    }
    // The view swings round behind it a little late, as a following eye does.
    let turn = heading - chase.yaw;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    chase.yaw += turn * Math.min(1, dt * 3);
    const camera = engine.ctx.camera;
    // The view was set for a thing 2.5 m long: a longer one is seen from as much further back.
    const reach = Math.max(1, thing.size.z / 2.5);
    const tx = thing.position.x;
    const ty = thing.position.y + 0.75 * reach;
    const tz = thing.position.z;
    camera.position.set(
      tx -
        Math.sin(chase.yaw) * chaseFrom.back * reach +
        Math.cos(chase.yaw) * chaseFrom.side * reach,
      thing.position.y + chaseFrom.up * reach,
      tz -
        Math.cos(chase.yaw) * chaseFrom.back * reach -
        Math.sin(chase.yaw) * chaseFrom.side * reach,
    );
    camera.lookAt(tx, ty, tz);
    camera.updateMatrixWorld(true);
  };

  // ---- the page's controls
  ride.addEventListener('click', () => {
    // The game gets on and off by the F key; the control presses it, so a touch screen can.
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF', key: 'f' }));
    window.setTimeout(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF', key: 'f' }));
    }, 60);
    ride.blur();
  });
  names.addEventListener('click', () => {
    made.labels = !made.labels;
    names.classList.toggle('on', made.labels);
    names.setAttribute('aria-pressed', String(made.labels));
    legend.hidden = !made.labels;
  });
  back.addEventListener('click', () => {
    made.reset();
  });
  /**
   * Draw the loose things as their points or as their models, and say so on the control.
   *
   * @param form The form.
   * @returns Resolves when they are drawn so.
   */
  const drawAs = async (form: 'mesh' | 'splat'): Promise<void> => {
    sessionStorage.setItem(POINTS_KEY, form === 'splat' ? 'on' : 'off');
    points.classList.toggle('on', form === 'splat');
    points.setAttribute('aria-pressed', String(form === 'splat'));
    await made.drawThingsAs(form);
  };
  points.addEventListener('click', () => {
    void drawAs(made.thingsAs === 'splat' ? 'mesh' : 'splat');
  });
  canvas.addEventListener('click', () => {
    inputModule.service?.requestPointerLock();
  });

  // ---- the numbers
  const frameTimes = new Float32Array(600);
  let frameCount = 0;
  const sincePageOpened: Record<string, number> = {};
  const report: WorldWalkReport = {
    state: 'opening',
    world: chosen.id,
    lite,
    copies: copies ?? 'lite',
    plain: false,
    backend: engine.ctx.caps.webgpu ? 'webgpu' : 'webgl',
    sincePageOpened,
    timings: {},
    things: () =>
      made.things.map((thing) => ({
        id: thing.id,
        label: thing.label,
        state: thing.state,
        position: [thing.position.x, thing.position.y, thing.position.z],
        moved: thing.moved,
        away: thing.away === true,
      })),
    hero: () => {
      const position = new Float32Array(3);
      adapter.transforms.getPosition(1, position);
      return [position[0] ?? 0, position[1] ?? 0, position[2] ?? 0];
    },
    frames: () => {
      const n = Math.min(frameCount, frameTimes.length);
      const sorted = Array.from(frameTimes.subarray(0, n)).sort((a, b) => a - b);
      const mean = sorted.reduce((sum, ms) => sum + ms, 0) / Math.max(1, n);
      return { mean, p95: sorted[Math.floor(n * 0.95)] ?? 0, count: n };
    },
    bytes: () => {
      let bytes = 0;
      let files = 0;
      for (const entry of performance.getEntriesByType('resource')) {
        if (!new URL(entry.name).pathname.startsWith(`${BASE}worlds/`)) continue;
        bytes += (entry as PerformanceResourceTiming).encodedBodySize;
        files += 1;
      }
      return { bytes, files };
    },
    hud: () => said,
    joint: (id, joint, value) => {
      const thing = made.things.find((one) => one.id === id);
      return thing === undefined ? Number.NaN : made.setJoint(thing, joint, value);
    },
    joints: (id) => {
      const out: Record<string, number> = {};
      const thing = made.things.find((one) => one.id === id);
      for (const joint of thing?.joints ?? [])
        out[joint.id] = made.jointOf(thing as never, joint.id);
      return out;
    },
    drive: (id, throttle, right, brake = 0) => {
      const thing = made.things.find((one) => one.id === id);
      return thing === undefined ? false : made.drive(thing, throttle, right, brake);
    },
    speed: (id) => {
      const thing = made.things.find((one) => one.id === id);
      return thing === undefined ? 0 : made.speedOf(thing);
    },
    rideSpeed: (speed) => {
      if (speed !== undefined) made.rideSpeed = speed;
      return made.rideSpeed;
    },
    throwOff: (x, y, z) => characters?.eject(1, { linear: [x, y, z] }) ?? false,
    balance: (id, on) => {
      const thing = made.things.find((one) => one.id === id);
      return thing === undefined ? false : made.balance(thing, on);
    },
    players: (eyes) => {
      made.players(eyes);
    },
    collision: () => {
      const state = made.collision();
      if (state === null) return null;
      return {
        ...state,
        waits: made.things.filter((thing) => made.isHeld(thing)).map((thing) => thing.id),
      };
    },
    turns: () =>
      Object.fromEntries(
        made.things.map((thing) => [
          thing.id,
          [thing.rotation.x, thing.rotation.y, thing.rotation.z, thing.rotation.w],
        ]),
      ),
    sounds: () => made.current?.sounds ?? null,
    ground: (x, y, z) =>
      engine.get('physics').raycast([x, y, z], [0, -1, 0], 20, 0xffff)?.py ?? null,
    light: (gain) => {
      made.lightGain = gain;
    },
    view: (from, at, fov = 0, alone = false) => {
      held.on = from !== undefined && at !== undefined;
      // The view from the walker's own eye leaves the walker's figure out of the picture: the
      // meshes that were showing are hidden, and those same ones shown again after (a studio
      // character's own mesh is never drawn, and stays so).
      for (const node of hiddenForView) node.visible = true;
      hiddenForView.length = 0;
      if (held.on && alone) {
        engine.scene.traverse((node) => {
          if (!(node as { isSkinnedMesh?: boolean }).isSkinnedMesh || !node.visible) return;
          node.visible = false;
          hiddenForView.push(node);
        });
      }
      if (from !== undefined && at !== undefined) {
        held.from = from;
        held.at = at;
        held.fov = fov;
      }
    },
    push: (id, x, y, z) => {
      const thing = made.things.find((one) => one.id === id);
      if (thing !== undefined) made.push(thing, { x, y, z });
    },
    breakApart: (id, x = 0, y = 0, z = 0) => {
      const thing = made.things.find((one) => one.id === id);
      if (thing === undefined || bridge === null) return false;
      bridge.handle({ action: 'break', thing: thing.index, vector: { x, y, z } });
      return true;
    },
    reset: (id) => {
      const thing = id === undefined ? undefined : made.things.find((one) => one.id === id);
      const vector = { x: 0, y: 0, z: 0 };
      if (thing !== undefined) bridge?.handle({ action: 'reset', thing: thing.index, vector });
      else if (id === undefined) bridge?.handle({ action: 'reset-all', thing: 0, vector });
    },
    rider: () => {
      const seated = characters?.entryOf(1)?.seated ?? null;
      return seated === null
        ? null
        : { lean: (seated.lean * 180) / Math.PI, miss: Array.from(seated.miss) };
    },
    spots: (id) => {
      const thing = made.things.find((one) => one.id === id);
      const ride_ = thing === undefined ? null : made.rideOf(thing);
      const out: Record<string, number[]> = {};
      for (const [name, object] of ride_?.spots ?? []) {
        object.updateWorldMatrix(true, false);
        const m = object.matrixWorld.elements;
        out[name] = [m[12] ?? 0, m[13] ?? 0, m[14] ?? 0];
      }
      return out;
    },
    bone: (name) => {
      const sample = characters?.jointOf(1, name) ?? null;
      return sample === null ? null : [sample.position.x, sample.position.y, sample.position.z];
    },
    follow: (back, up, side) => {
      chaseFrom.back = back;
      chaseFrom.up = up;
      chaseFrom.side = side;
    },
    asPoints: () => made.thingsAs === 'splat',
    points: () => made.current?.points ?? null,
    drawAs,
    places: () => {
      const current = made.current;
      const layers = [...(current?.backdrop ? [current.backdrop] : []), ...(current?.places ?? [])];
      return {
        budget: placesBudget,
        held: layers.reduce(
          (sum, layer) => sum + (layer.state === 'waiting' ? 0 : layer.points),
          0,
        ),
        allIn: placesAllIn,
        layers: layers.map((layer) => ({
          id: layer.id,
          state: layer.state,
          points: layer.points,
          bytes: layer.bytes,
          askedMs: layer.askedMs,
          inMs: layer.inMs,
        })),
      };
    },
    framesStart: () => {
      recorded = [];
    },
    sortNear: (metres, cullMargin = 2) => {
      const joined = engine.scene.getObjectByName('splat:joined') as
        { setSortDepthCurve?: (nearScale: number, cullMargin?: number) => void } | undefined;
      if (typeof joined?.setSortDepthCurve !== 'function') return false;
      joined.setSortDepthCurve(metres, cullMargin);
      return true;
    },
    framesRead: () => {
      const all = recorded ?? [];
      recorded = null;
      const sorted = [...all].sort((a, b) => a - b);
      const at = (share: number): number =>
        sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] ?? 0;
      const total = all.reduce((sum, ms) => sum + ms, 0);
      return {
        count: all.length,
        mean: total / Math.max(1, all.length),
        p50: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
        worst: sorted[sorted.length - 1] ?? 0,
        over33: all.filter((ms) => ms > 33).length,
        seconds: total / 1000,
      };
    },
  };
  /** Every frame's milliseconds while a measurement records them; null when none does. */
  let recorded: number[] | null = null;
  let lastFrameAt = performance.now();
  let placesBudget = 0;
  let placesAllIn = false;
  window.__WORLD_WALK__ = report;
  performance.setResourceTimingBufferSize(1000);

  engine.events.on('engine:frame', ({ dtReal }) => {
    frameTimes[frameCount % frameTimes.length] = dtReal * 1000;
    frameCount += 1;
    // The page's own clock, not the engine's step (which is held to a twelfth of a second).
    const at = performance.now();
    recorded?.push(at - lastFrameAt);
    lastFrameAt = at;
  });

  // The picture shows as each part arrives: the engine runs while the world loads.
  engine.start();

  const words: Record<WorldLoadProgress['stage'], string> = {
    record: 'Opening the world',
    sky: 'Bringing in the place',
    collision: 'Bringing in the place',
    backdrop: 'Bringing in the place',
    place: 'Bringing in the things',
    thing: 'Bringing in the things',
    playable: 'Bringing in the sounds',
    sounds: 'Ready',
  };
  const asPoints = sessionStorage.getItem(POINTS_KEY) === 'on';
  const askedBudget = Number(sessionStorage.getItem(BUDGET_KEY) ?? 0) || 0;
  points.classList.toggle('on', asPoints);
  points.setAttribute('aria-pressed', String(asPoints));
  const loadedWorld = await made.load(`${BASE}worlds/${chosen.id}/`, {
    lite,
    ...(copies !== undefined ? { thingCopies: copies } : {}),
    thingsAs: asPoints ? 'splat' : 'mesh',
    ...(askedBudget > 0 ? { placesBudget: askedBudget } : {}),
    // A phone cannot hold a thing's full-size textures; a lighter copy from the maker is
    // the real answer, and until a thing has one its textures are made smaller on arrival.
    maxTextureSize: lite ? 1024 : 0,
    onProgress: (progress) => {
      // A place of a world made of several comes after the world is playable too: no step then.
      if (progress.place !== undefined && sincePageOpened.playable !== undefined) return;
      sincePageOpened[progress.stage] = Math.round(performance.now() - opened);
      loadingWords.textContent =
        progress.stage === 'thing'
          ? `Bringing in the things, ${String(progress.done)} of ${String(progress.total)}`
          : words[progress.stage];
      // Real steps, never a sweep: the record, the place's two parts, each thing, the sounds.
      const steps = 4 + progress.total;
      const at =
        {
          record: 1,
          sky: 1,
          collision: 2,
          backdrop: 2,
          place: 3,
          thing: 3,
          playable: 3,
          sounds: 4,
        }[progress.stage] +
        (progress.stage === 'thing'
          ? progress.done
          : progress.stage === 'place'
            ? 0
            : progress.total);
      loadingBar.style.width = `${String(Math.min(100, Math.round((at / steps) * 100)))}%`;
    },
  });
  report.timings = loadedWorld.timings;
  placesBudget = loadedWorld.placesBudget;
  void loadedWorld.placesIn.then(() => {
    placesAllIn = true;
  });
  report.copies = loadedWorld.copies;
  report.plain = loadedWorld.plain;
  // A world with no place is white all round: the page's controls take a solid ground.
  document.documentElement.classList.toggle('plain-world', loadedWorld.plain);
  // The control shows only for a world whose loose things come as points too.
  points.hidden = loadedWorld.points.things === 0;
  // A thing by itself has a floor without end; a made world has only so much room.
  made.rideSpeed = loadedWorld.plain ? 12 : 6;
  // ... and Ride only for a world that holds a thing that can be driven.
  ride.hidden = !loadedWorld.list.things.some((thing) => thing.drives);
  ride.disabled = true;

  const { list } = loadedWorld;
  $('name').textContent = list.name;
  $('blurb').textContent = list.about;
  // The pieces of a thing in pieces are in the list too: the page counts the things themselves.
  const whole = list.things.filter((thing) => thing.pieceOf === undefined);
  const looseCount = whole.filter((thing) => thing.state === 'loose').length;
  const fixedCount = whole.length - looseCount;
  $('count').textContent =
    `${String(looseCount)} loose` +
    (fixedCount > 0 ? `, ${String(fixedCount)} part of the place` : '');
  $('kind').textContent = loadedWorld.plain ? 'One thing by itself' : 'A made world';
  near.textContent = 'Nothing';
  knocked.textContent = 'Nothing yet';
  about.hidden = false;

  // The world is in: the game starts, and hears of it on its first step.
  const host: HostApi = createEngineHost(engine, adapter, { seed: 0x5eed1234 });
  const sandbox: Sandbox = await createSandbox({ mode: 'direct', game: definition, host });
  await slot.attach(createHostLoop(engine, sandbox, adapter, { seed: 0x5eed1234 }), engine.ctx);
  report.state = 'playable';
  // The hint names the thing: a bike of any sort is "the bike", as before; anything else
  // goes by the world's own word for it (a monowheel).
  const label = list.things.find((thing) => thing.drives)?.label ?? 'bike';
  const ridden = label.includes('bike') ? 'bike' : label;
  rideHint = ride.hidden ? '' : touch ? ' Ride gets on.' : ` F gets on the ${ridden}.`;
  hint.textContent = walkHint + rideHint;
  hint.hidden = false;

  await loadedWorld.complete;
  report.state = 'complete';
  loading.hidden = true;
}

void main().catch(fail);
