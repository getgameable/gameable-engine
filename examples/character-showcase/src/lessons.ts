/**
 * The games' lessons in the core, shown: the idle, the life layer, the holds and the
 * framing presets, on the games' own characters (copied into `public/lessons/` by
 * `scripts/copy-lessons-characters.mjs`; never committed).
 *
 * | Query | What runs |
 * | --- | --- |
 * | *(none)*, `?mode=select` | Hollow Reign's four heroes in a row on turntables, the camera on one (`?hero=0..3`), the body framing |
 * | `?before=1` | The same through the line as it was: the package's idle as made, no life (the sunk hips, the bowed head) |
 * | `?mode=play` | One hero walking forward under the play camera rule, a line drawn 15 m ahead |
 * | `?mode=meg` | Millennial's Meg under a talking clip, her arms held as captured (`?holds=0`: as exported, no holds) |
 * | `?mode=life&level=calm|natural|lively&blink=1` | One hero, the Life setting as asked, glance and blink counts over 60 s |
 * | `?mode=run&speed=4.5&path=line|circle&view=game|side|behind|three-quarter` | One hero (`?hero=`, or `?name=Max`) running under the core's walk blend: a start, the run, a stop on a line, or round a circle; the camera at the game's distance behind, or the body framing from the side, from behind or three-quarter |
 * | `?mode=run&path=route` | The same hero over one route: standing, a walk (1.4 m/s), a jog (2.8), a run (4.5), slowing to a stop, 19 s in all; the panel says only the pace |
 * | `?set=<name>` | With `mode=run`: a locomotion set (`public/lessons/locomotion/<name>.clips.json`, never committed) instead of the package's own walk and run |
 * | `?clip=sprint&rate=0.56` | With `mode=run`: one named clip on its own at that rate instead of the blend (a candidate for the eye) |
 * | `?mode=move&motion=<name>&script=starts|course&speed=3.5` | One hero asked to move from standing (`moveDemo.ts`: run ahead, stop; to the left, stop; to the right, stop; turn around and run, stop), under the motion system: the takes of `public/lessons/motion/<name>.motion.json` (never committed) matched to what is asked, the hero's walker carried by the take. Without `motion`: today's way (the walker at the speed asked at once, the walk blend). The camera keeps its direction. `?view=1` draws the path asked for (pink) and the take's (mint), and the panel says which take plays |
 * | `?stage=light` | A light floor and sky, for a dark character |
 * | `?plant=1` | With `mode=run` or `mode=move`: the feet's layer on (`locomotion.footPlant`): a foot that is down held where it landed, on the ground under it; every footstep leaves a mark |
 * | `?ground=course` | With `mode=run` on a line or the route: a 20 cm step up, a 15 degree slope and a 20 cm step down along the way (`course.ts`) |
 * | `?framing=portrait|half|body|room` | The framing the selector's camera takes |
 * | `?turn=0` | The turntable still |
 *
 * `window.__LESSONS__` carries the measures: the hips against their rest, the feet against
 * theirs, the hips' sway, the glance and blink counts, the camera's numbers; for a run, the
 * feet's sliding while planted (cm a step, m/s), the cadence, the hips' height and bob.
 */
import {
  createDirectedWalk,
  GAIT_WALK,
  readLifeSetting,
  type DirectedWalk,
  type LifeLevel,
} from 'gameable/animation';
import { createEngine, type Engine } from 'gameable/core';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  framingFor,
  playCameraFor,
  TURN_CURVE,
  turnSpeedDeg,
  type CharacterBridge,
  type CharacterBridgeEntry,
  type FramingName,
} from 'gameable/host/characters';
import {
  Color,
  GridHelper,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Vector3,
} from 'three/webgpu';

import { courseFloor, courseHeight, createCourseMesh, createStepMarks } from './course';
import {
  createMotionView,
  createPoseProbe,
  createRouteMarks,
  MOVE_SCRIPT_SECONDS,
  moveRequestAt,
  PRESENT_ROUTE,
  timeSearch,
  type MovePaces,
  type MoveRequest,
} from './moveDemo';
import { createRunMeasure, type RunMeasure } from './runMeasure';

const query = new URLSearchParams(location.search);
const mode = query.get('mode') ?? 'select';
const before = query.get('before') === '1';
const framingName = (query.get('framing') ?? 'body') as FramingName;
const turning = query.get('turn') !== '0';
const heroInFocus = Number(query.get('hero') ?? 0);
const level = (query.get('level') ?? 'natural') as LifeLevel;
const blinkOn = query.get('blink') === '1';
const holdsOn = query.get('holds') !== '0';
/** The run: its speed, its path, its view and which locomotion set plays. */
const runSpeed = Number(query.get('speed') ?? 4.5);
const runPath = query.get('path') ?? 'line';
const runView = query.get('view') ?? 'game';
const runSet = query.get('set') ?? 'package';
/** The feet's layer (`?plant=1`), and the course under the route (`?ground=course`). */
const plantOn = query.get('plant') === '1';
const onCourse = (mode === 'run' || mode === 'move') && query.get('ground') === 'course';
/** The moves from standing: the motion set (none: today's way), the script, the view for us. */
const motionSet = mode === 'move' ? query.get('motion') : null;
const moveScript = query.get('script') ?? 'starts';
const motionViewOn = query.get('view') === '1';
const lightStage = query.get('stage') === 'light';
const namedCharacter = query.get('name');
/** A candidate clip on its own (`?clip=sprint&rate=0.56`), instead of the blend. */
const runClip = query.get('clip');
const runClipRate = Number(query.get('rate') ?? 1);

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;

/** What a measurement or a test reads off the page. */
interface Lessons {
  mode: string;
  before: boolean;
  ready: string[];
  seconds: number;
  /** Per character: the hips and the feet against their rest, the sway, all in metres. */
  idle: Record<
    string,
    {
      hipsRest: number;
      hipsFromRest: number;
      feetFromRest: number;
      footSlip: number;
      sway: number;
      samples: number;
    }
  >;
  glances: number;
  blinks: number;
  camera: Record<string, number> | null;
  /** The Life setting in force on the character in focus, and its blink gate. */
  setting: { level: string; on: boolean; blink: boolean; gate: number; hasBlink: boolean } | null;
  frame: number;
  /** The run's measures (`mode=run`): the feet's sliding, the cadence, the hips. */
  run: RunMeasure | null;
}

const lessons: Lessons = {
  mode,
  before,
  ready: [],
  seconds: 0,
  idle: {},
  glances: 0,
  blinks: 0,
  camera: null,
  setting: null,
  frame: 0,
  run: null,
};
(window as unknown as { __LESSONS__: Lessons }).__LESSONS__ = lessons;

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
/** How far apart the heroes stand in the row, metres. */
const SPACING = 1.5;
/** A hero's walking speed, the package's walk clip's own, metres a second. */
const WALK_SPEED = 1.03;

/** What the feet's layer did, for a measurement (`window.__VM__`). */
interface Feet {
  /** Footsteps the bridge said, in all and per foot. */
  steps: number;
  left: number;
  right: number;
  /** This frame: the furthest a held foot is from the pose's place, the most the ground moves a foot, the pelvis' drop; metres. */
  pull: number;
  lift: number;
  drop: number;
}

/** What the motion layer did, for a measurement (`window.__MOVE__`). */
interface Moved {
  /** The take playing and the frame in it. */
  take: string;
  frame: number;
  /** What the body does at that frame, where the take heads, how much faster than read it plays. */
  gait: string;
  toward: string;
  retime: number;
  rate: number;
  /** The speed asked for, the speed given, and whether the set does not cover the one asked. */
  asked: number;
  given: number;
  limited: boolean;
  /** The slowest search so far, milliseconds; searches and jumps so far; frames a search looks at. */
  searchMs: number;
  searches: number;
  jumps: number;
  frames: number;
  /** Milliseconds the table took to build; milliseconds a search, timed on its own (`?bench=1`). */
  buildMs: number;
  benchMs: number;
}

interface Actor {
  name: string;
  entity: number;
  group: Object3D;
  yaw: number;
  entry: CharacterBridgeEntry | null;
  rest: { hipsY: number; leftFootY: number; rightFootY: number } | null;
}

/**
 * Boot the engine with the characters the mode needs.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const names: string[] =
    mode === 'meg'
      ? [holdsOn ? 'Meg' : 'Meg_asis']
      : mode === 'select'
        ? [...HEROES]
        : [namedCharacter ?? HEROES[heroInFocus] ?? 'Ari'];
  const state: {
    bridge?: CharacterBridge;
    before?: (dt: number) => void;
    update?: (dt: number) => void;
  } = {};
  // A locomotion set (`?set=<name>`: `public/lessons/locomotion/<name>.clips.json`, never
  // committed), as a clip file every character of the skeleton plays; else the package's own.
  const setUrl =
    mode === 'run' && runSet !== 'package' ? `/lessons/locomotion/${runSet}.clips.json` : 'package';
  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: names.map((name) => ({
        id: `char.${name.toLowerCase()}`,
        type: 'character' as const,
        src: `/lessons/characters/${name}/character.json`,
        rig: { backend: 'aosrig-splat' as const },
      })),
    },
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      splat(),
      {
        id: 'lessons',
        init() {},
        update(dt) {
          // (a walk to a spot is stepped, and the character's own object put where it says,
          // BEFORE the bridge's update: the order the guide gives a page that drives the
          // bridge itself. The walk sets the game's facing to the whole of a turn at once;
          // written after the update, the body was drawn turned by all of it for one frame.)
          state.before?.(dt);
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
  if (query.get('debug') === '1')
    (window as unknown as { __LESSONS_DEBUG__: unknown }).__LESSONS_DEBUG__ = {
      scene: engine.scene,
      Vector3,
    };

  // The floor: a plain grid, so the feet and the way ahead are seen.
  // (240 m across: the route's run ends 45 m from where it starts.)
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
  if (onCourse) engine.scene.add(createCourseMesh(lightStage));
  const motionView = motionSet !== null && motionViewOn ? createMotionView() : null;
  if (motionView) engine.scene.add(motionView.object);
  // A footstep's mark, where the feet's layer says a foot came down.
  const marks = plantOn ? createStepMarks() : null;
  if (marks) engine.scene.add(marks.object);
  const feet: Feet = { steps: 0, left: 0, right: 0, pull: 0, lift: 0, drop: 0 };
  (window as unknown as { __VM__: Feet }).__VM__ = feet;
  const moved: Moved = {
    take: '',
    frame: 0,
    gait: '',
    toward: '',
    retime: 1,
    rate: 1,
    asked: 0,
    given: 0,
    limited: false,
    searchMs: 0,
    searches: 0,
    jumps: 0,
    frames: 0,
    buildMs: 0,
    benchMs: 0,
  };
  (window as unknown as { __MOVE__: Moved }).__MOVE__ = moved;
  (window as unknown as { __MOVE_SECONDS__: number }).__MOVE_SECONDS__ =
    MOVE_SCRIPT_SECONDS[moveScript] ?? 26;

  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    ownIdle: !before,
    life: !before,
    // The run: the core's standard set, or the package's own clips as they come (the
    // feet on the character's floor either way unless `before=1`).
    locomotion: {
      set: setUrl,
      feetOnFloor: !before,
      // The feet's layer, when asked: the ground is the page's own (it has no physics).
      ...(plantOn
        ? { footPlant: { ground: (_x, _y, z) => (onCourse ? courseHeight(z) : 0) } }
        : {}),
    },
    // The movement system. `?motion=default`: as a new game gets it (the character's own
    // set over the engine's shared one, nothing said here); `?motion=shared`: the engine's
    // shared set alone (the bridge's `set: 'shared'`); `?motion=<name>`: that set's
    // file under `public/lessons/motion/` (`&form=bin`: its compact form); no `motion`:
    // off, today's way, for the comparison. `&standing=set`: stand on the set's own
    // standing instead of the character's own stance (`own`, the default).
    ...(motionSet === null
      ? { motion: false as const }
      : motionSet === 'default'
        ? query.get('standing') === 'set'
          ? { motion: { standing: 'set' as const } }
          : {}
        : {
            motion: {
              set:
                motionSet === 'shared'
                  ? 'shared'
                  : `/lessons/motion/${motionSet}.motion.${query.get('form') === 'bin' ? 'bin' : 'json'}`,
              // (`?modules=idle,walk`: only those parts of the set)
              ...(query.get('modules') !== null
                ? { modules: (query.get('modules') ?? '').split(',') }
                : {}),
              ...(query.get('standing') === 'set'
                ? { standing: 'set' as const }
                : query.get('standing') === 'own'
                  ? { standing: 'own' as const }
                  : {}),
            },
          }),
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;
  // (for a script that measures: the bridge itself)
  (window as unknown as { __BRIDGE__: CharacterBridge }).__BRIDGE__ = bridge;

  const actors: Actor[] = names.map((name, i) => {
    const group = new Object3D();
    group.name = `actor:${name}`;
    const x = mode === 'select' ? (i - (names.length - 1) / 2) * SPACING : 0;
    group.position.set(x, 0, 0);
    engine.scene.add(group);
    const entity = i + 1;
    const actor: Actor = { name, entity, group, yaw: 0, entry: null, rest: null };
    bridge.spawn({
      entity,
      bundle: engine.assets.resolve(`char.${name.toLowerCase()}`),
      parent: group,
      position: { x, y: 0, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      onAttached() {
        actor.entry = bridge.entryOf(entity);
        lessons.ready.push(name);
        if (!engine.running) engine.start();
      },
    });
    return actor;
  });

  const aspect = (): number => Math.max(0.2, canvas.clientWidth / Math.max(1, canvas.clientHeight));
  // The run's path: the speed at each second of it, its circle, its measure.
  const CIRCLE_RADIUS = 3;
  // The route (`path=route`): seconds and the speed there, straight lines between.
  const ROUTE: readonly (readonly [number, number])[] = [
    [0, 0],
    [1.5, 0],
    [2.5, 1.4],
    [6, 1.4],
    [7, 2.8],
    [10.5, 2.8],
    [11.5, 4.5],
    [15, 4.5],
    [17, 0],
    [19, 0],
  ];
  let runAngle = 0;
  const runVelocity = new Vector3();
  // The moves from standing: what is asked, and today's walker's own speed.
  const asked: MoveRequest = { speed: 0, heading: 0, words: 'Standing' };
  let walkerSpeed = 0;
  // The walking paces a script asks by: `?paces=stroll,normal,brisk` in metres a second, or
  // the set's own once the character is here (the same numbers go to today's way beside it).
  const paceList = (query.get('paces') ?? '0.85,0.92,1.0').split(',').map(Number);
  const paces: MovePaces = { stroll: paceList[0], normal: paceList[1], brisk: paceList[2] };
  let pacesRead = query.get('paces') !== null;
  // The presenter's route: the leg under way, the pause left, the walk, today's way's state.
  let leg = -1;
  let pauseLeft = 1.5;
  let directed: DirectedWalk | null = null;
  const walker = { x: 0, z: 0, yaw: 0 };
  let todayTurning = false;
  let plainStarted = false;
  let arrivedWords = '';
  if (mode === 'move' && moveScript === 'present') engine.scene.add(createRouteMarks(lightStage));
  let poseProbe: ReturnType<typeof createPoseProbe> | null = null;
  let runMeasure: ReturnType<typeof createRunMeasure> | null = null;
  /**
   * The run's speed over time: on a line, a stand (1 s), a start (0.4 s), the run (8 s), a
   * stop (0.4 s), a stand; round a circle, the run from the start.
   *
   * @param t Seconds since the page started.
   * @returns Metres a second.
   */
  function runSpeedAt(t: number): number {
    if (runPath === 'circle') return Math.min(1, t / 0.4) * runSpeed;
    if (runPath === 'route') {
      for (let i = 1; i < ROUTE.length; i++) {
        const [t0, s0] = ROUTE[i - 1];
        const [t1, s1] = ROUTE[i];
        if (t <= t1) return s0 + ((s1 - s0) * Math.max(0, t - t0)) / (t1 - t0);
      }
      return 0;
    }
    if (t < 1) return 0;
    if (t < 1.4) return ((t - 1) / 0.4) * runSpeed;
    if (t < 9.4) return runSpeed;
    if (t < 9.8) return (1 - (t - 9.4) / 0.4) * runSpeed;
    return 0;
  }
  let blinkWas = 0;
  const counted = new WeakSet<object>();
  let seconds = 0;
  let settingApplied = false;
  const focus =
    actors[Math.min(actors.length - 1, Math.max(0, mode === 'select' ? heroInFocus : 0))];
  const ahead = new Mesh(new PlaneGeometry(6, 0.08), new MeshBasicMaterial({ color: 0x74ecc6 }));
  ahead.rotation.x = -Math.PI / 2;
  ahead.position.y = 0.002;
  ahead.visible = mode === 'play';
  engine.scene.add(ahead);

  /**
   * The footsteps the bridge said since the last frame: a mark each, and the counts.
   *
   * @param dt Seconds since the last frame.
   */
  function readFeet(dt: number): void {
    const plant = focus.entry?.footPlant;
    for (const event of bridge.clipEnds) {
      if (event.name !== 'step') continue;
      feet.steps += 1;
      const leg = event.clip === 'left-foot' ? 0 : 1;
      if (leg === 0) feet.left += 1;
      else feet.right += 1;
      if (plant && marks) {
        const at = plant.measures.foot;
        const x = at[leg * 3];
        const z = at[leg * 3 + 2];
        marks.mark(x, onCourse ? courseHeight(z) : 0, z);
      }
    }
    bridge.clipEnds.length = 0;
    marks?.update(dt);
    if (plant) {
      feet.pull = Math.max(plant.measures.pull[0], plant.measures.pull[1]);
      feet.lift = Math.max(Math.abs(plant.measures.lift[0]), Math.abs(plant.measures.lift[1]));
      feet.drop = plant.measures.pelvisDrop;
    }
  }

  state.before = (dt) => {
    // The presenter sent to a mark: the walk carries the walker and says what to ask of the
    // character; its object is there, facing as the walk has it, when the bridge updates.
    const motion = focus.entry?.motion;
    if (mode !== 'move' || moveScript !== 'present' || !motion || directed === null) return;
    const p = focus.group.position;
    const was = directed.active;
    directed.update(dt, walker);
    p.x = walker.x;
    p.z = walker.z;
    focus.yaw = walker.yaw;
    focus.group.rotation.y = focus.yaw;
    runVelocity.set(directed.ask[0], 0, directed.ask[1]);
    asked.speed = Math.hypot(directed.ask[0], directed.ask[1]);
    bridge.setState(focus.entity, asked.speed > 0 ? 'run' : 'idle', runVelocity, true);
    if (was && !directed.active && motionViewOn)
      arrivedWords = ` (${(directed.arrival.error * 100).toFixed(0)} cm from the mark)`;
  };

  state.update = (dt) => {
    seconds += dt;
    lessons.seconds = seconds;
    lessons.frame += 1;
    const lines: string[] = [];

    // The turntables (the selector): each hero turns by the curve, slow at the front.
    if (mode === 'select' && turning) {
      for (const a of actors) {
        const offDeg = (a.yaw * 180) / Math.PI;
        a.yaw += (turnSpeedDeg(TURN_CURVE, offDeg) * dt * Math.PI) / 180;
        a.group.rotation.y = a.yaw;
      }
    }

    // The walk (the play camera): the hero moves forward at the walk clip's own speed.
    if (mode === 'play') {
      focus.group.position.z += WALK_SPEED * dt;
      bridge.setState(focus.entity, 'walk', { x: 0, y: 0, z: WALK_SPEED }, true);
      ahead.position.set(focus.group.position.x, 0.002, focus.group.position.z + 15);
    }

    // The moves from standing: the game asks (a speed and a way to go); under the motion
    // system the take carries the walker, today's way the walker has the speed at once.
    if (mode === 'move' && focus.entry) {
      const p = focus.group.position;
      const motion = focus.entry.motion;
      if (motion && !pacesRead) {
        pacesRead = true;
        for (const band of motion.table.gaits.bands)
          if (band.gait === GAIT_WALK) {
            paces.stroll = band.slowest;
            paces.brisk = band.fastest;
            paces.normal = (band.slowest + band.fastest) / 2;
          }
      }
      // (`?plain=<take>`: that take played through plainly from its first frame, no search)
      const plain = query.get('plain');
      if (motion && plain !== null && !plainStarted && seconds > 1) {
        plainStarted = true;
        const take = motion.table.data.takes.find((k) => k.name === plain);
        if (take) motion.play(take.first);
      }
      const presenting = moveScript === 'present';
      if (!presenting) moveRequestAt(moveScript, seconds, runSpeed, asked, paces);
      // The presenter's route: the next leg when the last has arrived and its pause is over.
      if (presenting && (directed === null || !directed.active) && !todayTurning) {
        if (walkerSpeed === 0) pauseLeft -= dt;
        if (leg >= 0 && asked.speed === 0 && pauseLeft > 0)
          asked.words = `At the mark, facing the room${arrivedWords}`;
        if (pauseLeft <= 0 && leg + 1 < PRESENT_ROUTE.length) {
          leg += 1;
          const to = PRESENT_ROUTE[leg];
          pauseLeft = to.pause;
          asked.words = to.words;
          arrivedWords = '';
          if (motion) {
            directed ??= createDirectedWalk({ motion });
            walker.x = p.x;
            walker.z = p.z;
            walker.yaw = focus.yaw;
            directed.go({ x: to.x, z: to.z, facing: to.facing, pace: to.pace }, walker);
          } else todayTurning = true;
        }
      }
      if (presenting && motion && directed !== null) {
        // Sent to the mark: the walk was stepped before the bridge's update (`state.before`).
      } else if (presenting) {
        // Today's way to a mark: full speed at once straight at it, stop on it, spin to face.
        const to = PRESENT_ROUTE[Math.max(0, leg)];
        const dx = to.x - p.x;
        const dz = to.z - p.z;
        const left = Math.hypot(dx, dz);
        const going = todayTurning && leg >= 0 && left > 0.03;
        const want = going ? Math.atan2(dx, dz) : to.facing;
        let turn = (want - focus.yaw) % (2 * Math.PI);
        if (turn > Math.PI) turn -= 2 * Math.PI;
        if (turn < -Math.PI) turn += 2 * Math.PI;
        const most = ((540 * Math.PI) / 180) * dt;
        if (leg >= 0) focus.yaw += Math.max(-most, Math.min(most, turn));
        const speed = going ? Math.min(paces[to.pace], left / dt) : 0;
        walkerSpeed = speed;
        asked.speed = speed;
        runVelocity.set(Math.sin(focus.yaw) * speed, 0, Math.cos(focus.yaw) * speed);
        if (going) {
          p.x += (dx / left) * speed * dt;
          p.z += (dz / left) * speed * dt;
        } else if (todayTurning && Math.abs(turn) < 0.01) todayTurning = false;
      } else if (motion) {
        runVelocity.set(
          Math.sin(asked.heading) * asked.speed,
          0,
          Math.cos(asked.heading) * asked.speed,
        );
        p.x += motion.velocity[0] * dt;
        p.z += motion.velocity[1] * dt;
        // The walker turns as the take turns the body, and the game steers too: while it
        // asks the hero to go, its walker turns toward the way asked at a quarter turn a
        // second at most, less whatever the take already turns that way.
        let steer = 0;
        // (Only once the body is under way: turned while it still stands, its planted
        // feet would be swung round under it.)
        if (asked.speed > 0 && motion.speed > 0.3) {
          let turn = (asked.heading - focus.yaw) % (2 * Math.PI);
          if (turn > Math.PI) turn -= 2 * Math.PI;
          if (turn < -Math.PI) turn += 2 * Math.PI;
          const want = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, turn * 2));
          const takes = motion.carried[2];
          steer =
            want > 0
              ? Math.max(0, want - Math.max(0, takes))
              : Math.min(0, want - Math.min(0, takes));
        }
        focus.yaw += (motion.carried[2] + steer) * dt;
      } else {
        // Today: full speed within 0.15 s, the facing turned at 540 degrees a second.
        const step = (Math.max(runSpeed, 1) / 0.15) * dt;
        walkerSpeed += Math.max(-step, Math.min(step, asked.speed - walkerSpeed));
        if (asked.speed > 0) {
          let turn = (asked.heading - focus.yaw) % (2 * Math.PI);
          if (turn > Math.PI) turn -= 2 * Math.PI;
          if (turn < -Math.PI) turn += 2 * Math.PI;
          const most = ((540 * Math.PI) / 180) * dt;
          focus.yaw += Math.max(-most, Math.min(most, turn));
        }
        runVelocity.set(Math.sin(focus.yaw) * walkerSpeed, 0, Math.cos(focus.yaw) * walkerSpeed);
        p.x += runVelocity.x * dt;
        p.z += runVelocity.z * dt;
      }
      if (motion) {
        moved.take = motion.debug.take;
        moved.frame = motion.debug.frame;
        moved.gait = motion.debug.gait;
        moved.toward = motion.debug.toward;
        moved.retime = motion.debug.retime;
        moved.rate = motion.debug.rate;
        moved.asked = motion.pace.asked;
        moved.given = motion.pace.given;
        moved.limited = motion.pace.limited;
        moved.searchMs = Math.max(moved.searchMs, motion.debug.searchMs);
        moved.searches = motion.debug.searches;
        moved.jumps = motion.debug.jumps;
        moved.frames = motion.table.matchableCount;
        moved.buildMs = motion.table.buildMs;
        if (query.get('bench') === '1' && moved.benchMs === 0)
          moved.benchMs = timeSearch(motion.table);
        motionView?.update(motion, (_x, z) => (onCourse ? courseHeight(z) : 0));
      }
      if (onCourse) p.y = courseFloor(p.z);
      focus.group.rotation.y = focus.yaw;
      bridge.setState(focus.entity, asked.speed > 0 ? 'run' : 'idle', runVelocity, true);
      readFeet(dt);
      // (`?debug=1`: the character's entry, for a tool that reads its layers step by step.)
      if (query.get('debug') === '1')
        (window as unknown as { __LESSONS_DEBUG__: { entry?: unknown } }).__LESSONS_DEBUG__.entry =
          focus.entry;
      // The probe (`?probe=1`): every frame's feet, hips and sharpest joint turn.
      if (query.get('probe') === '1') {
        poseProbe ??= createPoseProbe(focus.group);
        (window as unknown as { __POSE__: number[] }).__POSE__ = poseProbe.rows;
        (window as unknown as { __POSE_NAMES__: string[] }).__POSE_NAMES__ = poseProbe.sharpest;
        (window as unknown as { __POSE2__: number[] }).__POSE2__ = poseProbe.more;
        const held = focus.entry.footPlant?.measures.held;
        const pull = focus.entry.footPlant?.measures.pull;
        poseProbe.sample(
          seconds,
          motion?.engaged ? motion.contacts[0] : (held?.[0] ?? 0),
          motion?.engaged ? motion.contacts[1] : (held?.[1] ?? 0),
          motion?.debug.jumps ?? 0,
          pull?.[0] ?? 0,
          pull?.[1] ?? 0,
        );
      }
    }

    // The run: the hero under the core's walk blend, on a line (stand, start, run, stop,
    // stand) or round a circle, the speed ramped as a game's controller ramps it.
    if (mode === 'run' && focus.entry) {
      const s = runSpeedAt(seconds);
      const p = focus.group.position;
      if (runPath === 'circle') {
        const r = CIRCLE_RADIUS;
        // Round the circle to the left, facing along it: at yaw a the hero faces (sin a, cos a)
        // and stands at r (-cos a, sin a), whose tangent is that facing.
        runAngle += (s * dt) / r;
        p.set(-Math.cos(runAngle) * r, 0, Math.sin(runAngle) * r);
        focus.yaw = runAngle;
      } else {
        p.z += s * dt;
        // The course carries the hero as a walking capsule would.
        if (onCourse) p.y = courseFloor(p.z);
        focus.yaw = 0;
      }
      focus.group.rotation.y = focus.yaw;
      runVelocity.set(Math.sin(focus.yaw) * s, 0, Math.cos(focus.yaw) * s);
      bridge.setState(focus.entity, s > 0.05 ? 'run' : 'idle', runVelocity, true);
      // One named clip pinned at a rate (a candidate on its own), the blend left out.
      if (runClip !== null)
        bridge.setClipWeights(focus.entity, [runClip], [s > 0.05 ? 1 : 0], runClipRate);
      runMeasure ??= createRunMeasure(focus.group, focus.entry.measures?.hipsY ?? 0);
      runMeasure.sample(seconds, s);
      lessons.run = runMeasure.read();
      readFeet(dt);
      if (query.get('debug') === '1') {
        const hips = focus.group.getObjectByName('Hips');
        const dbg = (window as unknown as { __LESSONS_DEBUG__: { trace?: string[] } })
          .__LESSONS_DEBUG__;
        if (hips && dbg) {
          const w = hips.getWorldPosition(new Vector3());
          const root = focus.entry.animator?.bodyPose.rootPos;
          (dbg.trace ??= []).push(
            `${seconds.toFixed(3)} s ${s.toFixed(2)} local ${hips.position.y.toFixed(3)} world ${w.y.toFixed(3)} root ${root ? root[1].toFixed(3) : '-'} auto ${String(hips.matrixAutoUpdate)} ${String(hips.parent?.matrixAutoUpdate)} ${String(hips.parent?.parent?.matrixAutoUpdate)}`,
          );
        }
      }
    }

    // Meg: the talking clip, and the life told she speaks, with a voice of syllables.
    if (mode === 'meg' && focus.entry) {
      bridge.setClipWeights(focus.entity, ['ual_idle_talking'], [1], 1);
      const voice = seconds % 0.45 < 0.09 ? 0.9 : 0.15;
      focus.entry.life?.setState('speaking', voice);
    }

    // The Life setting as asked, once the character is here.
    if (mode === 'life' && focus.entry?.life && !settingApplied) {
      settingApplied = true;
      focus.entry.life.setSetting(readLifeSetting({ level, blink: blinkOn, blinkRate: 1 }));
    }

    // The measures: the hips against their rest, the feet against theirs, the sway.
    for (const a of actors) {
      const life = a.entry?.life;
      const m = a.entry?.measures;
      if (!m) continue;
      if (!life) {
        // The line as it was has no life to measure with: the hips from the animator's own
        // root position (the Hips in the frame of the root, which never moves).
        const root = a.entry?.animator?.bodyPose.rootPos;
        if (!root) continue;
        const rec = (lessons.idle[a.name] ??= {
          hipsRest: m.hipsY,
          hipsFromRest: 0,
          feetFromRest: NaN,
          footSlip: NaN,
          sway: 0,
          samples: 0,
        });
        if (seconds <= 20 || rec.samples === 0) {
          rec.hipsFromRest = Math.max(rec.hipsFromRest, Math.abs(root[1] - m.hipsY));
          rec.sway = Math.max(rec.sway, Math.hypot(root[0] - m.hipsX, root[2] - m.hipsZ));
          rec.samples += 1;
        }
        continue;
      }
      const now = life.measures;
      a.rest ??= { hipsY: m.hipsY, leftFootY: now.leftFootY, rightFootY: now.rightFootY };
      const rec = (lessons.idle[a.name] ??= {
        hipsRest: m.hipsY,
        hipsFromRest: 0,
        feetFromRest: 0,
        footSlip: 0,
        sway: 0,
        samples: 0,
      });
      if (seconds <= 20 || rec.samples === 0) {
        rec.hipsFromRest = Math.max(rec.hipsFromRest, Math.abs(now.hipsY - a.rest.hipsY));
        rec.feetFromRest = Math.max(
          rec.feetFromRest,
          Math.abs(now.leftFootY - a.rest.leftFootY),
          Math.abs(now.rightFootY - a.rest.rightFootY),
        );
        rec.footSlip = Math.max(rec.footSlip, now.footSlip);
        rec.sway = Math.max(rec.sway, Math.hypot(now.hipsX - m.hipsX, now.hipsZ - m.hipsZ));
        rec.samples += 1;
      }
      if (a === focus) {
        lessons.glances = life.model.glances;
        lessons.setting = {
          level: life.setting.level,
          on: life.on,
          blink: life.setting.blink,
          gate: life.blinkGate(),
          hasBlink: a.entry?.animator?.blink !== null,
        };
        countBlinks(a);
      }
    }

    // The camera.
    if (focus.entry?.measures) {
      const m = focus.entry.measures;
      if (mode === 'run' || mode === 'move') {
        const p = focus.group.position;
        if (mode === 'move' && query.get('feet') === '1') {
          // A close look at the feet, from the side they walk past.
          const side = focus.yaw + Math.PI / 2;
          engine.camera.position.set(p.x + Math.sin(side) * 2.4, 0.32, p.z + Math.cos(side) * 2.4);
          engine.camera.lookAt(p.x, 0.26, p.z);
          engine.camera.fov = 22;
        } else if (mode === 'move' && moveScript === 'present') {
          // The presenter's stage, seen from the room: a still camera on the whole route.
          engine.camera.position.set(9.5, 1.55, 0.8);
          engine.camera.lookAt(0, 0.95, 0.8);
          engine.camera.fov = 25;
        } else if (mode === 'run' && runView === 'game') {
          // The game's distance: the play camera behind the hero, facing its way.
          const cam = playCameraFor(m);
          const bx = Math.sin(focus.yaw);
          const bz = Math.cos(focus.yaw);
          engine.camera.position.set(p.x - bx * cam.back, cam.up, p.z - bz * cam.back);
          const pitch = (cam.pitchDeg * Math.PI) / 180;
          engine.camera.lookAt(
            p.x - bx * cam.back + bx * Math.cos(pitch) * 10,
            cam.up - Math.sin(pitch) * 10,
            p.z - bz * cam.back + bz * Math.cos(pitch) * 10,
          );
          engine.camera.fov = cam.fovDeg;
        } else {
          // The body framing from the side (90 degrees), from behind (180) or three-quarter (45),
          // following.
          const yawDeg =
            mode === 'move' ? 40 : runView === 'side' ? 90 : runView === 'behind' ? 180 : 45;
          // The moves from standing keep the camera's direction (the hero turns under it),
          // from further back.
          const facing = mode === 'move' ? 0 : focus.yaw;
          const back = mode === 'move' ? 1.35 : 1;
          const view = framingFor('body', m, aspect(), yawDeg);
          const c = Math.cos(facing);
          const sn = Math.sin(facing);
          const ex = view.eye[0] * c + view.eye[2] * sn;
          const ez = -view.eye[0] * sn + view.eye[2] * c;
          const tx = view.target[0] * c + view.target[2] * sn;
          const tz = -view.target[0] * sn + view.target[2] * c;
          engine.camera.position.set(
            p.x + tx + (ex - tx) * back,
            p.y + view.eye[1],
            p.z + tz + (ez - tz) * back,
          );
          engine.camera.lookAt(p.x + tx, p.y + view.target[1], p.z + tz);
          engine.camera.fov = view.fovDeg;
        }
        engine.camera.updateProjectionMatrix();
      } else if (mode === 'play') {
        const cam = playCameraFor(m);
        const p = focus.group.position;
        engine.camera.position.set(p.x, cam.up, p.z - cam.back);
        const pitch = (cam.pitchDeg * Math.PI) / 180;
        engine.camera.lookAt(
          p.x,
          cam.up - Math.sin(pitch) * 10,
          p.z - cam.back + Math.cos(pitch) * 10,
        );
        engine.camera.fov = cam.fovDeg;
        engine.camera.updateProjectionMatrix();
        lessons.camera = {
          up: cam.up,
          back: cam.back,
          pitchDeg: cam.pitchDeg,
          fovDeg: cam.fovDeg,
          aheadUp: cam.aheadUp,
          chestUp: cam.chestUp,
          horizonUp: cam.horizonUp,
        };
        lines.push(
          `<b>Play camera</b>`,
          `${cam.up.toFixed(1)} m up, ${cam.back.toFixed(1)} m behind, looking ${String(cam.pitchDeg)} degrees down, lens ${String(cam.fovDeg)} degrees`,
          `15 m ahead (the line) at ${Math.round(cam.aheadUp * 100)} % up the picture, the chest at ${Math.round(cam.chestUp * 100)} %`,
        );
      } else {
        const view = framingFor(mode === 'meg' ? 'half' : framingName, m, aspect());
        const p = focus.group.position;
        engine.camera.position.set(p.x + view.eye[0], view.eye[1], p.z + view.eye[2]);
        engine.camera.lookAt(p.x + view.target[0], view.target[1], p.z + view.target[2]);
        engine.camera.fov = view.fovDeg;
        engine.camera.updateProjectionMatrix();
        lessons.camera = {
          distance: view.distance,
          eyeY: view.eye[1],
          targetY: view.target[1],
          fovDeg: view.fovDeg,
        };
        lines.push(
          `<b>${view.name[0].toUpperCase()}${view.name.slice(1)}</b>  ${view.distance.toFixed(2)} m back at the eyes' height ${m.eyeY.toFixed(2)} m, lens ${view.fovDeg.toFixed(1)} degrees`,
        );
      }
    }

    // The words on the panel.
    if (mode === 'select') {
      lines.unshift(
        before
          ? `<b>Before</b>  the package's idle as made, no life`
          : `<b>After</b>  each hero in its own stance, alive, feet planted`,
      );
      for (const a of actors) {
        const r = lessons.idle[a.name];
        if (!r) {
          lines.push(`${a.name}: loading`);
          continue;
        }
        lines.push(
          Number.isNaN(r.feetFromRest)
            ? `${a.name}: hips ${(r.hipsFromRest * 100).toFixed(1)} cm from rest, sway ${(r.sway * 100).toFixed(1)} cm`
            : `${a.name}: hips ${(r.hipsFromRest * 100).toFixed(1)} cm from rest, feet ${(r.feetFromRest * 100).toFixed(1)} cm, sway ${(r.sway * 100).toFixed(1)} cm`,
        );
      }
    } else if (mode === 'meg') {
      lines.unshift(
        holdsOn
          ? `<b>Meg</b>  arms held as captured under a talking clip`
          : `<b>Meg as exported</b>  the talking clip moves her arms`,
      );
    } else if (mode === 'life') {
      lines.unshift(
        `<b>${level[0].toUpperCase()}${level.slice(1)}</b>  ${blinkOn ? 'blinks on' : 'blinks off, as the package says'}`,
        `${Math.floor(seconds)} s: ${String(lessons.glances)} glances away, ${String(lessons.blinks)} blinks`,
      );
    } else if (mode === 'play') {
      lines.unshift(`<b>${focus.name}</b>  walking at ${WALK_SPEED.toFixed(2)} m/s`);
    } else if (mode === 'move') {
      lines.length = 0;
      lines.push(`<b>${asked.words}</b>`);
      if (motionViewOn && moved.take)
        lines.push(
          `take ${moved.take}, frame ${String(moved.frame)}: ${moved.gait}${moved.toward !== moved.gait ? `, heading to a ${moved.toward}` : ''}`,
          `${moved.retime !== 1 ? `take played ${moved.retime.toFixed(2)} times faster than read; ` : ''}strides at ${moved.rate.toFixed(2)} of their speed`,
          moved.limited
            ? `asked ${moved.asked.toFixed(1)} m/s, given ${moved.given.toFixed(2)}: no take covers the speed asked`
            : `asked ${moved.asked.toFixed(1)} m/s`,
          `${String(moved.searches)} searches of ${String(moved.frames)} frames, ${String(moved.jumps)} jumps, slowest ${moved.searchMs.toFixed(3)} ms`,
        );
    } else if (mode === 'run') {
      const r = lessons.run;
      lines.length = 0;
      if (runPath === 'route') {
        // The route's panel: the pace in plain words, nothing else.
        const s = runSpeedAt(seconds);
        const pace = s < 0.05 ? 'Standing' : s < 2.1 ? 'Walking' : s < 3.65 ? 'Jogging' : 'Running';
        lines.push(`<b>${pace}</b>  ${s.toFixed(1)} metres a second`);
      } else
        lines.push(
          `<b>${focus.name}</b>  ${runClip !== null ? `the clip "${runClip}" at ${runClipRate.toFixed(2)} of its speed` : runSet !== 'package' ? `the set "${runSet}"` : "the package's own clips"}, ${runSpeedAt(seconds).toFixed(1)} m/s ${runPath === 'circle' ? 'round a circle' : 'on a line'}`,
        );
      if (runPath !== 'route' && r && r.steps > 0)
        lines.push(
          `feet slide ${r.slideCmPerStep.toFixed(1)} cm a step (${r.slideMps.toFixed(2)} m/s while planted), ${String(r.stepsPerMin)} steps a minute, ${String(r.stepCm)} cm a step`,
          `hips ${r.hipsDropCm.toFixed(1)} cm under their rest, bobbing ${r.hipsBobCm.toFixed(1)} cm`,
        );
    }
    statsElement.innerHTML = lines.join('\n');
  };

  /**
   * Count the blinks as the animator applies them: its blink channel's `applyToArkit` is
   * wrapped once, and every rise of the weight it returns past a half is one blink (a
   * closed gate returns 0 every frame, so a character told not to blink counts none).
   *
   * @param a The actor.
   */
  function countBlinks(a: Actor): void {
    const blink = a.entry?.animator?.blink;
    if (!blink || counted.has(blink)) return;
    counted.add(blink);
    const original = blink.applyToArkit.bind(blink);
    blink.applyToArkit = (out, gate) => {
      const w = original(out, gate);
      if (w > 0.5 && blinkWas <= 0.5) lessons.blinks += 1;
      blinkWas = w;
      return w;
    };
  }
}

main().catch(fail);
