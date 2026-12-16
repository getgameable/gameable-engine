/**
 * Getting up, shown: a hero (or several, side by side) on a floor the physics knows is
 * knocked down (onto its back, its front or a side), lies a moment and gets up: by a
 * performed get-up of a motion set's `getups` part (`?mode=new`), or by the blend the engine
 * had before (`?mode=today`). The characters and the set are the lessons page's copies
 * (`public/lessons/`; never committed).
 *
 * | Address | What |
 * | --- | --- |
 * | `?name=Lars` | The hero |
 * | `?names=Lars,Vesper,Lars,Vesper` | Several at once, 2.6 m apart: all knocked down together and asked up together (in the same frame) |
 * | `?fall=back|front|side|left` | The blow, named by how Lars comes to lie after it: a blow to the head from the front (onto his back), a push of 140 newton-seconds in the back (onto his front), a blow to the head from behind (onto his right side), a blow to the head travelling to his right and a little back (onto his left side). A physics body may come to lie otherwise: the page says how it lay. With several heroes: a list, one each (`back,front,side,back`) |
 * | `?fall=none` | No blow: after its moment of standing the hero is asked what `then` says, from its own stand (what a walk, a run or a walk to a spot does with no get-up before it) |
 * | `?at=head|chest&blow=big|<newton-seconds>&from=<degrees>` | The blow in full: where it lands, how hard (a number is a push), and the way it travels over the ground, degrees from the hero's front (0 travels forward, 180 backward, 90 to its left); `from` overrides `fall`. Each may be a list too |
 * | `?mode=new|today` | The performed get-up, or the blend as before |
 * | `?style=quick` | The spring, where the set has one for how the body lies |
 * | `?set=<address>` | The get-ups' file. Default `/lessons/motion/getups.motion.bin`. `?set=shared`: the engine's shared set (the bridge's `getUps: true`) |
 * | `?takes=shared` | Every hero moves by the engine's shared set alone (the bridge's `motion: { set: 'shared' }`): a hero whose package has takes of its own (a run part, say) leaves them out |
 * | `?dts=0.1,0.25,0.5&hitch=2` | From the asking until every hero is handed back, the bridge is stepped by large and irregular times instead of the frame's own (a page that drives the bridge at a low, uneven frame rate): each frame one of the list, or the frame's own, in a fixed shuffled order; `hitch`: one frame that long, a second after the asking |
 * | `?then=walk|run` | What the hero is asked the moment it is handed back standing (`recovered`): a walk to a spot 3 m ahead of where it stands, or to run ahead (a stick held forward for 3 s) |
 * | `?then=walk&early=1` | The walk is asked in the same frame as the get-up instead (a game that does not wait for `recovered`), with `far`, `off`, `pace` and `quick` as below; refused there (`busy`: a bridge without `upAndRunning`), it is asked again at `recovered`, as a game would |
 * | `?then=walk&early=1&base=run` | With `early=1`: the spot (or the stick, with `then=run`) is laid from where the body LIES and the way the set's take that goes from the ground straight up into a run would run off (`off` degrees from it), not from where the ordinary get-up would stand; without such a take for how it lies, as without the switch |
 * | `?then=walk&to=2.5,-4` | The walk's spot as a point of the world (x, z), the same whichever get-up plays: for panels compared side by side |
 * | `?camFrom=start` | The still camera of `camAt`, `camTo`, `fov` from the first frame (the fall is seen by it too), not only from the asking |
 * | `?then=run&early=1` | The stick is held from the frame the get-up is asked (the way the hero will face when it stands), not from `recovered` |
 * | `?without=upAndRunning` | Up and running switched off (the bridge's `getUps.upAndRunning: false`): `recovered` when the take has played to its last frame, a walk asked before that refused |
 * | `?shakeOff=0.5&riseRate=1.25` | The bridge's `getUps.shakeOff` (seconds on the ground at most while a move waits; default 1) and `getUps.riseRate` (how many times as fast the rise is played while a move waits; default 1) |
 * | `?then=run&speed=1.4` | The speed the stick asks, metres a second (default 3.6; 1.4 is a walk) |
 * | `?then=walk&far=4.5&off=90&pace=4&quick=1` | The walk to a spot in full: how far the spot is, metres (default 3); the way to it, degrees off the way the hero faces when it stands (default 0: ahead); the pace asked, metres a second (default 0: the set's own walk); the shortest stops and turns |
 * | `?without=handsOverFloor` | The get-up's cures, on by default, switched off by the names of the bridge's options (a list; with all three named the get-up is drawn as before there were any): `handsOverFloor` (a hand only kept out of the floor is kept over it in height from the first frame), `feetStay` (handed back into a walk or a run, a foot that stands stays where it stands until the walk lifts it), `standOverFeet` (where the hero stands when it is up is worked out from its feet, not its hips). With nothing named the bridge is told nothing, so its own defaults are what is seen |
 * | `?with=contactFirst` | The bridge's `getUps.contactFirst: true` (off by default): a hand the take's file states on the floor is on the floor and the trunk gives: the shoulder comes down to it, and the body comes up where a stated hand or an elbow would be under the floor |
 * | `?then=walk&early=1&askAfter=0.5` | With `early=1`: the walk is asked this many seconds AFTER the get-up instead of in its frame (the spot is still fixed at the asking of the get-up): how late a move still changes the get-up for a quick stand-up or a take that ends in a run |
 * | `?with=handsOverFloor-not-just-held` | The hand's cure only for a limb no hold had just let go (the three names above are still taken here and change nothing: they are on already) |
 * | `?camAt=1.2,0.1,2&camTo=0,0,1.3&fov=20` | From the asking on, the camera stands still at a point of the world and looks at another (for a close picture of a hand or a foot); before the asking it follows as ever |
 * | `?spot=-1.5,-6&face=135` | Where the heroes first stand (x, z; several stand in a row from there) and the way they face, degrees about the vertical: away from the world's origin, to see the drawn body stay with the place the page moves |
 * | `?spot=-1.5,-6&hold=origin` | The same spot, but the object each hero is spawned under stays at the world's origin when it is spawned (the bridge then keeps the hero the spot's distance from that object for good): what a page gets that hands the bridge a place for the character and an object that is not there |
 * | `?up=1.2` | Seconds the body lies after it has come to rest before it is asked up |
 * | `?marks=1` | A ring is drawn on the floor round each foot where it stands the moment the hero stands (for a picture of a foot that slides, or stays) |
 * | `?stage=dark&hud=0` | The dark stage; no words over the picture (for a recording) |
 *
 * `window.__GETUP__` carries what the page measures for the first hero (`all` holds every
 * hero's): the events, the get-up's own measures (how the body lay, the take, the pose
 * distance at the hand-over, the blend's seconds), what the get-ups of the set are and
 * whether any of their takes is among the takes the hero moves by, what the get-up layer
 * cost each frame, and a row per frame for watching by numbers (every joint's turn in the
 * frame, the lowest part of the body against the floor, each held limb's distance from where
 * its hold began, the feet, the knees, the take that moves the body, the frame of the get-up's
 * take, where the hands and the toes are, and a fingerprint of the whole drawn pose: two runs
 * that draw the same body in a frame carry the same number in it).
 */
import {
  fitGetUp,
  GETUP_POINTS,
  readGetUpLie,
  SOMA_GETUP_RIG,
  type GetUpStyle,
} from 'gameable/animation';
import { createEngine, type Engine } from 'gameable/core';
import { physics } from 'gameable/physics';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  type CharacterBridge,
  type CharacterBridgeEntry,
  type JointSample,
} from 'gameable/host/characters';
import joltWasmUrl from 'jolt-physics/jolt-physics.wasm.wasm?url';
import {
  Color,
  GridHelper,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Vector3,
} from 'three/webgpu';

const query = new URLSearchParams(location.search);
/**
 * A switch that may be a list, one per hero.
 *
 * @param key The switch.
 * @returns What it says, in order (empty when absent).
 */
const listOf = (key: string): string[] => (query.get(key) ?? '').split(',').filter(Boolean);
const heroNames = listOf('names').length > 0 ? listOf('names') : [query.get('name') ?? 'Lars'];
const falls = listOf('fall').length > 0 ? listOf('fall') : ['back'];
const blowAts = listOf('at');
const blowsAsked = listOf('blow');
const blowsFrom = listOf('from');
const performed = query.get('mode') !== 'today';
const style: GetUpStyle = query.get('style') === 'quick' ? 'quick' : 'ordinary';
const setAsked = query.get('set') ?? '/lessons/motion/getups.motion.bin';
const upAfter = Number(query.get('up') ?? 1.2);
const thenAsked = query.get('then') ?? '';
const sharedAlone = query.get('takes') === 'shared';
const walkEarly = query.get('early') === '1';
/** `?base=run`: with `early=1`, the spot (or the stick) is laid from where the body lies and the way its set's take that ends in a run would run off. */
const runBase = query.get('base') === 'run';
/** `?to=x,z`: with `then=walk`, the walk's spot as a point of the world (whatever `far`, `off` and `base` say). */
const toAsked = listOf('to').map(Number);
/** `?camFrom=start`: the still camera (`camAt`, `camTo`, `fov`) from the first frame, not only from the asking. */
const camFromStart = query.get('camFrom') === 'start';
const spotAsked = listOf('spot').map(Number);
const holdAtOrigin = query.get('hold') === 'origin';
const faceAsked = (Number(query.get('face') ?? 0) * Math.PI) / 180;
const dtsAsked = listOf('dts')
  .map(Number)
  .filter((each) => each > 0);
const hitchAsked = Number(query.get('hitch') ?? 0);
const speedAsked = Number(query.get('speed') ?? 0);
const farAsked = Number(query.get('far') ?? 0);
const offAsked = (Number(query.get('off') ?? 0) * Math.PI) / 180;
const paceAsked = Number(query.get('pace') ?? 0);
const quickWalk = query.get('quick') === '1';
const camAt = listOf('camAt').map(Number);
const camTo = listOf('camTo').map(Number);
const fovAsked = Number(query.get('fov') ?? 0);
const marksAsked = query.get('marks') === '1';
/** `?askAfter=0.5`: with `then=walk&early=1`, the walk is asked this many seconds AFTER the get-up, not in its frame. */
const askAfter = Math.max(0, Number(query.get('askAfter') ?? 0) || 0);
/** The walks that wait for their moment: per hero, when, and the asking. */
const askLater = new Map<object, { at: number; ask: () => void }>();
const cures = listOf('with');
const curesOff = listOf('without');
// (only what is asked is said to the bridge: with nothing asked its own defaults are seen)
const curesAsked: {
  handsOverFloor?: boolean | 'not-just-held';
  feetStay?: boolean;
  standOverFeet?: boolean;
  contactFirst?: boolean;
  upAndRunning?: boolean;
  shakeOff?: number;
  riseRate?: number;
} = {
  ...(cures.includes('contactFirst') ? { contactFirst: true } : {}),
  ...(curesOff.includes('upAndRunning') ? { upAndRunning: false } : {}),
  ...(query.get('shakeOff') !== null ? { shakeOff: Number(query.get('shakeOff')) } : {}),
  ...(query.get('riseRate') !== null ? { riseRate: Number(query.get('riseRate')) } : {}),
  ...(curesOff.includes('handsOverFloor')
    ? { handsOverFloor: false }
    : cures.includes('handsOverFloor-not-just-held')
      ? { handsOverFloor: 'not-just-held' as const }
      : {}),
  ...(curesOff.includes('feetStay') ? { feetStay: false } : {}),
  ...(curesOff.includes('standOverFeet') ? { standOverFeet: false } : {}),
};
const lightStage = query.get('stage') !== 'dark';
const hud = query.get('hud') !== '0';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;
const subtitle = document.getElementById('subtitle') as HTMLElement;
if (!hud) document.body.classList.add('bare');

/** The SDK's layer bits: static geometry is bit 1. */
const STATIC_LAYER = 1 << 1;
/** Seconds the heroes stand before the blow. */
const BLOW_AFTER_S = 1.5;
/** Metres between two heroes. */
const APART_M = 2.6;
/** A walk to a spot goes this far ahead, metres; a run is asked at this speed, metres a second, for this long, seconds. */
const WALK_AHEAD_M = 3;
const RUN_MPS = 3.6;
const RUN_S = 3;
/**
 * The least the skin is from each of the body's points, metres, whichever way the body lies
 * (a foot's joint is 4.5 cm from the side of the ankle, further from the sole): a point
 * nearer the floor than this is under it.
 */
const THICKNESS = [
  0.09, 0.1, 0.09, 0, 0.045, 0.045, 0.03, 0.03, 0.02, 0.02, 0.07, 0.07, 0.045, 0.045, 0.045, 0.045,
  0.015, 0.015,
];
/**
 * The clock for what a thing costs: the machine's own, also when a recorder has put the
 * page's frames on a clock of its own (it leaves the real one here).
 */
const realNow: () => number =
  (window as unknown as { __realNow?: () => number }).__realNow ??
  ((): number => performance.now());

/** One frame, for watching by numbers. */
interface Row {
  t: number;
  /** The physics body's phase and the get-up's state. */
  phase: string;
  state: string;
  /** The hips in the world. */
  hips: [number, number, number];
  /** The sharpest turn of any joint in this frame, degrees, and which. */
  turn: number;
  turnJoint: string;
  /** The furthest any point of the body moved in this frame, metres, and which. */
  step: number;
  stepJoint: string;
  /** The lowest part of the body against the floor, metres (negative: under it), and which. */
  low: number;
  lowJoint: string;
  /** Per limb (left hand, right hand, left foot, right foot): how much its hold has it, and metres from where the hold began. */
  held: number[];
  slid: number[];
  /** The hero's own place (its entity): x, z, facing (radians). */
  place: [number, number, number];
  /** The left and the right ankle in the world (x, y, z each). */
  feet: number[];
  /** How high the left and the right hand's joint, then the left and the right shoulder's, stand over the floor, metres. */
  hands: [number, number];
  shoulders: [number, number];
  /** How far each knee is bent, degrees (0: a straight leg), left then right. */
  knees: [number, number];
  /** How far the trunk leans from upright, degrees. */
  trunk: number;
  /** The take the movement system moves the body by (`''`: none has it), what it is doing, and each foot's contact as that take says it. */
  take: string;
  gait: string;
  contacts: [number, number];
  /** Seconds this frame stepped the bridge by. */
  dt: number;
  /** Where the bridge said this frame the hero's entity is to be (x, z), or null when it said nothing; and how many times it said so. */
  given: [number, number] | null;
  givenCalls: number;
  /** Every point it said this frame, in order (x, z, x, z ...), when it said more than one. */
  givenAll: number[];
  /** Milliseconds of this frame, the machine's own clock: the get-up layer (its restore, update and measure), and the bridge's whole update for every hero. */
  getUpMs: number;
  bridgeMs: number;
  /** The frame of the get-up's take the body is at (-1: no get-up has it). */
  takeFrame: number;
  /** The left and the right hand's joint in the world (x, y, z each), then the left and the right toes' the same way. */
  handsAt: number[];
  toesAt: number[];
  /** A fingerprint of the whole drawn pose: every joint's turn and place and the hero's own place, to the last bit. */
  print: number;
  /** Per limb: 1 while the get-up only keeps it out of the floor; and how high the take's own pose has its joint over the floor, metres, before any hold (negative: under it). */
  guard: number[];
  posed: number[];
  /** Per limb: 1 while the take's file states it on the floor (a pushing hand), held or not. */
  stated: number[];
}

/** A get-up of the set, as read on the hero. */
interface ClipSaid {
  name: string;
  style: string;
  lie: string;
  seconds: number;
  contacts: number;
}

/** What a measurement or a recording reads off the page, per hero. */
interface Measures {
  name: string;
  ready: boolean;
  /** Whether its takes have come and its get-ups have been read (the blend as before waits for the takes alone). */
  armed: boolean;
  seconds: number;
  frame: number;
  mode: string;
  fall: string;
  /** What happened, with the second it happened at. */
  events: { t: number; name: string }[];
  /** When the blow landed, the body came to rest, it was asked up, it stood, and all was handed back. */
  hitAt: number;
  fellAt: number;
  askedAt: number;
  stoodAt: number;
  doneAt: number;
  /**
   * Up and running, from the get-up's own measures: seconds from the asking until it was up
   * enough to be moved and until a move took it out of the rise (-1: never), seconds of the
   * take left out, and whether it was told a move waits.
   */
  upSeconds: number;
  releasedSeconds: number;
  cut: number;
  hurried: boolean;
  /**
   * A take that ends in a run, from the get-up's own measures: whether the take was changed
   * for it on the way (the `take` named below is then the one changed to), seconds from the
   * asking until it handed over to the set's run (-1: no such take), how far it was turned
   * toward the way asked while the body rose (radians), and the most a hand its file states
   * on the floor was held over it (metres).
   */
  switched: boolean;
  /** Seconds sooner the body is up by the quick stand-up the take was changed for than by the take it had, as the get-up reckoned it at the change (0: not changed for one). */
  quickGain: number;
  ranSeconds: number;
  turned: number;
  statedGap: number;
  /** How the body lay when it was asked up, and the get-up's own measures. */
  lie: string;
  take: string;
  distance: number;
  furthest: number;
  blendSeconds: number;
  handDistance: number;
  handSeconds: number;
  slidMost: number;
  letGo: number;
  /** How far the hips were from the hero's own place when it was asked up, metres. */
  away: number;
  /** Where the hips lay when it was asked up, and where the hero's own place was when it stood (x, z). */
  lay: [number, number];
  stood: [number, number, number];
  /** The set's get-ups as read on this hero, the ones left out, and the takes of the `getups` part among the takes it moves by (must be none). */
  clips: ClipSaid[];
  refused: { name: string; reason: string }[];
  movingTakes: number;
  getUpsAmongMoving: string[];
  /**
   * The body's points as it lay when it was asked up (x, y over the floor, z, in the order of
   * `GETUP_POINTS`), how the engine read that (how far its chest faces up, its left points
   * up, its trunk is upright), and how every get-up of the set fits it: the pose distance and
   * the furthest point, metres (a take is played only when it lies as the body does and its
   * distance is under half a metre).
   */
  body: number[];
  read: { faceUp: number; leftUp: number; upright: number };
  fits: { name: string; lie: string; style: string; distance: number; furthest: number }[];
  /** Milliseconds the asking took (how the body lies read, every take fitted, the physics body led), the machine's own clock. */
  askMs: number;
  /** What it was asked when it stood, and whether that was taken. */
  then: string;
  thenTaken: boolean;
  arrivedAt: number;
  rows: Row[];
}

/** One hero on the page. */
interface Hero {
  name: string;
  entity: number;
  group: Object3D;
  entry: CharacterBridgeEntry | null;
  measures: Measures;
  samples: JointSample[];
  lastQ: Quaternion[];
  lastP: Vector3[];
  haveLast: boolean;
  /** Whether the get-up layer's calls are timed yet, and this frame's milliseconds in them. */
  timed: boolean;
  getUpMs: number;
  /** This frame: where the bridge said its entity is to be, and how many times. */
  given: [number, number] | null;
  givenCalls: number;
  givenAll: number[];
  /** When its takes came, the machine's clock, milliseconds (-1: not yet). */
  takesAt: number;
  /** After it stood: the way it runs (radians), and until when. */
  runYaw: number;
  runUntil: number;
  yaw: number;
  /** Every joint under the hero, found once it stands, and their numbers for the fingerprint. */
  joints: Object3D[];
  bits: Float32Array;
}

/**
 * Empty measures for a hero.
 *
 * @param name The hero.
 * @param fall How it is knocked down.
 * @returns The measures.
 */
function measuresOf(name: string, fall: string): Measures {
  return {
    name,
    ready: false,
    armed: false,
    seconds: 0,
    frame: 0,
    mode: performed ? 'new' : 'today',
    fall,
    events: [],
    hitAt: -1,
    fellAt: -1,
    askedAt: -1,
    stoodAt: -1,
    doneAt: -1,
    upSeconds: -1,
    releasedSeconds: -1,
    cut: 0,
    hurried: false,
    switched: false,
    quickGain: 0,
    ranSeconds: -1,
    turned: 0,
    statedGap: 0,
    lie: '',
    take: '',
    distance: 0,
    furthest: 0,
    blendSeconds: 0,
    handDistance: 0,
    handSeconds: 0,
    slidMost: 0,
    letGo: 0,
    away: 0,
    lay: [0, 0],
    stood: [0, 0, 0],
    clips: [],
    refused: [],
    movingTakes: 0,
    getUpsAmongMoving: [],
    body: [],
    read: { faceUp: 0, leftUp: 0, upright: 0 },
    fits: [],
    askMs: 0,
    then: thenAsked,
    thenTaken: false,
    arrivedAt: -1,
    rows: [],
  };
}

const heroes: Hero[] = heroNames.map((name, i) => ({
  name,
  entity: i + 1,
  group: new Object3D(),
  entry: null,
  measures: measuresOf(name, falls[i % falls.length]),
  samples: SOMA_GETUP_RIG.points.map((): JointSample => ({
    position: new Vector3(),
    quaternion: new Quaternion(),
    name: '',
  })),
  lastQ: SOMA_GETUP_RIG.points.map(() => new Quaternion()),
  lastP: SOMA_GETUP_RIG.points.map(() => new Vector3()),
  haveLast: false,
  timed: false,
  getUpMs: 0,
  given: null,
  givenCalls: 0,
  givenAll: [],
  takesAt: -1,
  runYaw: 0,
  runUntil: -1,
  yaw: 0,
  joints: [],
  bits: new Float32Array(0),
}));
(window as unknown as { __GETUP__: Measures & { all: Measures[] } }).__GETUP__ = Object.assign(
  heroes[0].measures,
  { all: heroes.map((hero) => hero.measures) },
);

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

/**
 * The angle between two directions, degrees.
 *
 * @param a One.
 * @param b The other.
 * @returns Degrees, 0 to 180.
 */
function degreesBetween(a: Vector3, b: Vector3): number {
  const l = a.length() * b.length();
  return l > 0 ? (Math.acos(Math.min(1, Math.max(-1, a.dot(b) / l))) * 180) / Math.PI : 0;
}

/**
 * How many frames a get-up's take runs over.
 *
 * @param clips The set's get-ups.
 * @param name The take's name.
 * @returns Frames from its first to its last (0: no such take).
 */
function takeFrames(
  clips: readonly { name: string; first: number; last: number }[],
  name: string,
): number {
  const clip = clips.find((each) => each.name === name);
  return clip ? clip.last - clip.first : 0;
}

/**
 * A fingerprint of a hero's whole drawn pose: every joint under it (its turn and its place
 * against its parent) and the hero's own place, hashed bit for bit.
 *
 * @param hero The hero.
 * @returns The fingerprint, a whole number.
 */
function printOf(hero: Hero): number {
  if (hero.joints.length === 0) {
    hero.group.traverse((node) => {
      if (node !== hero.group) hero.joints.push(node);
    });
    hero.bits = new Float32Array(hero.joints.length * 7 + 4);
  }
  const bits = hero.bits;
  let at = 0;
  for (const joint of hero.joints) {
    bits[at++] = joint.quaternion.x;
    bits[at++] = joint.quaternion.y;
    bits[at++] = joint.quaternion.z;
    bits[at++] = joint.quaternion.w;
    bits[at++] = joint.position.x;
    bits[at++] = joint.position.y;
    bits[at++] = joint.position.z;
  }
  bits[at++] = hero.group.position.x;
  bits[at++] = hero.group.position.y;
  bits[at++] = hero.group.position.z;
  bits[at] = hero.group.rotation.y;
  const bytes = new Uint8Array(bits.buffer);
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return hash >>> 0;
}

/**
 * Boot the engine with the heroes and a floor the physics knows.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  const unique = [...new Set(heroNames)];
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
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      physics({ gravity: [0, -9.81, 0], wasmUrl: joltWasmUrl }),
      splat(),
      {
        id: 'getup-page',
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

  // The floor: drawn as a grid, and known to the physics as a slab whose top is at y = 0.
  const grid = lightStage
    ? new GridHelper(60, 60, 0x9aa1ae, 0xb9bfca)
    : new GridHelper(60, 60, 0x3a3b44, 0x26272e);
  grid.position.y = 0.001;
  engine.scene.add(grid);
  if (lightStage) engine.scene.background = new Color(0xe4e7ed);
  const floor = new Mesh(
    new PlaneGeometry(60, 60),
    new MeshBasicMaterial({ color: lightStage ? 0xcfd3db : 0x1a1b20 }),
  );
  floor.rotation.x = -Math.PI / 2;
  engine.scene.add(floor);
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

  // The one option that turns the performed get-up on: where its takes are (and the style).
  // `?set=shared`: no address, so the bridge reads them from the engine's shared set.
  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    motion: {
      ...(sharedAlone ? { set: 'shared' } : {}),
      ...(performed
        ? {
            getUps: {
              ...(setAsked === 'shared' ? {} : { set: setAsked }),
              style,
              ...curesAsked,
            },
          }
        : {}),
    },
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;

  for (const [i, hero] of heroes.entries()) {
    hero.group.name = `hero:${String(hero.entity)}`;
    const spotX = (spotAsked[0] ?? 0) + (i - (heroes.length - 1) / 2) * APART_M;
    const spotZ = spotAsked[1] ?? 0;
    if (!holdAtOrigin) {
      hero.group.position.set(spotX, 0, spotZ);
      hero.group.rotation.y = faceAsked;
    }
    engine.scene.add(hero.group);
    bridge.spawn({
      entity: hero.entity,
      bundle: engine.assets.resolve(`char.${hero.name.toLowerCase()}`),
      parent: hero.group,
      position: { x: spotX, y: 0, z: spotZ },
      rotation: { x: 0, y: Math.sin(faceAsked / 2), z: 0, w: Math.cos(faceAsked / 2) },
      onAttached() {
        hero.entry = bridge.entryOf(hero.entity);
        hero.measures.ready = true;
        if (heroes.every((each) => each.measures.ready) && !engine.running) engine.start();
      },
    });
  }

  /**
   * Note something that happened to a hero.
   *
   * @param hero The hero.
   * @param name What.
   */
  const note = (hero: Hero, name: string): void => {
    hero.measures.events.push({ t: hero.measures.seconds, name });
  };

  /**
   * Draw a ring on the floor round each foot of a hero, where it stands now (`?marks=1`).
   *
   * @param hero The hero.
   */
  const markFeet = (hero: Hero): void => {
    for (const name of ['LeftFoot', 'RightFoot']) {
      const foot = bridge.jointOf(hero.entity, name);
      if (!foot) continue;
      const ring = new Mesh(
        new RingGeometry(0.085, 0.1, 40),
        new MeshBasicMaterial({ color: 0xe0115f }),
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(foot.position.x, 0.004, foot.position.z);
      engine.scene.add(ring);
    }
  };

  /**
   * Ask a hero what it does after it stands (`?then`): a walk to a spot, or to run ahead.
   *
   * @param hero The hero.
   * @param x Where it stands, world x.
   * @param z Where it stands, world z.
   * @param yaw The way it faces, radians.
   */
  const askThen = (hero: Hero, x: number, z: number, yaw: number): void => {
    const measures = hero.measures;
    if (thenAsked === 'walk' && (!walkEarly || !measures.thenTaken)) {
      const far = farAsked > 0 ? farAsked : WALK_AHEAD_M;
      measures.thenTaken =
        bridge.walkTo?.(
          hero.entity,
          {
            x: toAsked.length === 2 ? toAsked[0] : x + Math.sin(yaw + offAsked) * far,
            y: 0,
            z: toAsked.length === 2 ? toAsked[1] : z + Math.cos(yaw + offAsked) * far,
          },
          undefined,
          paceAsked,
          quickWalk,
        ) === true;
      note(
        hero,
        `asked to walk to a spot ${String(far)} m away: ${measures.thenTaken ? 'taken' : 'refused'}`,
      );
    } else if (thenAsked === 'run') {
      hero.runYaw = yaw;
      hero.runUntil = seconds + RUN_S;
      measures.thenTaken = true;
      note(hero, 'asked to run ahead');
    }
  };

  /**
   * Time a hero's get-up layer from here on (its restore, update and measure, each wrapped
   * once), and say what its set holds.
   *
   * @param hero The hero.
   */
  function time(hero: Hero): void {
    const getUp = hero.entry?.getUp;
    if (!getUp || hero.timed) return;
    hero.timed = true;
    for (const key of ['restore', 'update', 'measure'] as const) {
      const call: (dt: number) => void = getUp[key].bind(getUp);
      (getUp as unknown as Record<string, (dt: number) => void>)[key] = (dt) => {
        const started = realNow();
        call(dt);
        hero.getUpMs += realNow() - started;
      };
    }
    hero.measures.clips = getUp.set.clips.map((clip) => ({
      name: clip.name,
      style: clip.style,
      lie: clip.lie,
      seconds: clip.seconds,
      contacts: clip.contacts.length,
    }));
    hero.measures.refused = [...getUp.set.refused];
    console.log(
      `get-ups read for ${hero.name}: ${hero.measures.clips.map((clip) => `${clip.name} (${clip.style}, from its ${clip.lie}, ${clip.seconds.toFixed(2)} s)`).join('; ')}` +
        (hero.measures.refused.length > 0
          ? `; left out: ${hero.measures.refused.map((each) => `${each.name} ${each.reason}`).join('; ')}`
          : ''),
    );
  }

  // ---- the frame
  const bootAt = realNow();
  let seconds = 0;
  let stoodSince = -1;
  let words = 'The hero stands on the floor the physics knows.';
  const eye = new Vector3(2.5, 1.55, 2.9);
  const focus = new Vector3(0, 0.75, 0);
  const q = new Quaternion();
  const a = new Vector3();
  const b = new Vector3();
  const carried: [number, number] = [0, 0];
  const velocity = { x: 0, y: 0, z: 0 };
  const byEntity = new Map(heroes.map((hero) => [hero.entity, hero]));

  let shuffle = 12345;
  let hitched = false;
  state.update = (frameDt) => {
    // Large and irregular steps, when asked: from the asking until every hero is handed back.
    let dt = frameDt;
    const askedAt = heroes[0].measures.askedAt;
    if (
      (dtsAsked.length > 0 || hitchAsked > 0) &&
      askedAt >= 0 &&
      !heroes.every((hero) => hero.measures.doneAt >= 0)
    ) {
      shuffle = (shuffle * 1103515245 + 12345) % 2147483648;
      const pick = Math.floor((shuffle / 2147483648) * (dtsAsked.length + 1));
      if (pick < dtsAsked.length) dt = dtsAsked[pick];
      if (hitchAsked > 0 && !hitched && seconds - askedAt >= 1) {
        hitched = true;
        dt = hitchAsked;
      }
    }
    seconds += dt;
    for (const hero of heroes) {
      hero.measures.seconds = seconds;
      hero.measures.frame += 1;
      hero.getUpMs = 0;
      hero.given = null;
      hero.givenCalls = 0;
      hero.givenAll = [];
      // A hero asked to run when it stood: the stick held forward, its walker carried by its take.
      if (hero.runUntil >= 0) {
        const speed = seconds < hero.runUntil ? (speedAsked > 0 ? speedAsked : RUN_MPS) : 0;
        velocity.x = Math.sin(hero.runYaw) * speed;
        velocity.z = Math.cos(hero.runYaw) * speed;
        bridge.setState(hero.entity, speed > 0 ? 'move' : 'idle', velocity, true);
        const taken = bridge.carriedVelocity?.(hero.entity, carried) === true;
        hero.group.position.x += (taken ? carried[0] : velocity.x) * dt;
        hero.group.position.z += (taken ? carried[1] : velocity.z) * dt;
      }
    }
    // A character getting up is brought to where it stands, as one walking to a spot is.
    bridge.stepWalks?.(dt, (entity, x, z, yaw) => {
      const hero = byEntity.get(entity);
      if (!hero) return;
      hero.group.position.x = x;
      hero.group.position.z = z;
      hero.group.rotation.y = yaw;
      hero.yaw = yaw;
      hero.given = [x, z];
      hero.givenCalls += 1;
      hero.givenAll.push(x, z);
    });
    const bridgeStarted = realNow();
    bridge.update(dt);
    const bridgeMs = realNow() - bridgeStarted;
    let armed = true;
    for (const hero of heroes) {
      time(hero);
      // Its takes first (the whole set, which comes behind the standing and walking parts;
      // a set that is all one part, or a hero with none, is waited on a few seconds).
      const load = hero.entry?.motionLoad ?? null;
      if (load !== null && hero.takesAt < 0) hero.takesAt = realNow();
      const takes =
        load !== null
          ? load.stages >= 2 || realNow() - hero.takesAt > 4000
          : realNow() - bootAt > 20000;
      hero.measures.armed = takes && (!performed || (hero.entry?.getUp ?? null) !== null);
      if (!hero.measures.ready || !hero.measures.armed) armed = false;
    }
    if (armed && stoodSince < 0) stoodSince = seconds;

    // ---- the script: the blow, the rest, the asking
    for (const [i, hero] of heroes.entries()) {
      const measures = hero.measures;
      if (stoodSince < 0 || measures.hitAt >= 0 || seconds - stoodSince <= BLOW_AFTER_S) continue;
      const fall = measures.fall;
      if (fall === 'none') {
        // (no blow: the hero is asked to move from its own stand, for a comparison)
        measures.hitAt = seconds;
        measures.fellAt = seconds;
        measures.askedAt = seconds;
        measures.stoodAt = seconds;
        measures.stood = [hero.group.position.x, hero.group.position.z, hero.group.rotation.y];
        if (marksAsked) markFeet(hero);
        note(hero, 'no blow: asked to move from its stand');
        askThen(hero, measures.stood[0], measures.stood[1], measures.stood[2]);
        continue;
      }
      const where =
        blowAts.length > 0 ? blowAts[i % blowAts.length] : fall === 'front' ? 'chest' : 'head';
      const blowAt = where === 'chest' ? 'Chest' : 'head';
      const blowAsked =
        blowsAsked.length > 0
          ? blowsAsked[i % blowsAsked.length]
          : fall === 'front'
            ? '140'
            : 'big';
      const head = bridge.jointOf(hero.entity, blowAt);
      if (!head) continue;
      const degrees =
        blowsFrom.length > 0
          ? Number(blowsFrom[i % blowsFrom.length])
          : fall === 'back'
            ? 180
            : fall === 'left'
              ? 250
              : 0;
      const direction: [number, number, number] = [
        Math.sin((degrees * Math.PI) / 180),
        0,
        Math.cos((degrees * Math.PI) / 180),
      ];
      const at: [number, number, number] = [
        head.position.x - direction[0] * 0.1,
        head.position.y + (blowAt === 'head' ? 0.06 : 0),
        head.position.z - direction[2] * 0.1,
      ];
      const push = Number(blowAsked);
      const strength =
        Number.isFinite(push) && push > 0 ? push : blowAsked === 'big-shot' ? 'big-shot' : 'big';
      const said = bridge.hit(hero.entity, { at, direction, strength });
      measures.hitAt = seconds;
      if (i === 0) words = said ?? 'the blow landed nowhere';
      note(hero, `hit: ${said ?? 'the blow landed nowhere'}`);
    }
    for (const end of bridge.clipEnds) {
      const hero = byEntity.get(end.entity);
      if (!hero) continue;
      const measures = hero.measures;
      if (end.clip === 'ragdoll') {
        note(hero, end.name);
        if (end.name === 'fell' && measures.fellAt < 0) measures.fellAt = seconds;
        if (end.name === 'recovered' && measures.stoodAt < 0) {
          measures.stoodAt = seconds;
          const getUp = hero.entry?.getUp ?? null;
          // Where it stands: the get-up's own word for it, else its entity's place as it is.
          const rose = getUp !== null && getUp.measures.take !== '';
          const x = rose ? getUp.place[0] : hero.group.position.x;
          const z = rose ? getUp.place[1] : hero.group.position.z;
          const yaw = rose ? getUp.place[2] : hero.group.rotation.y;
          measures.stood = [x, z, yaw];
          if (marksAsked) markFeet(hero);
          // Asked to move the moment it is handed back.
          askThen(hero, x, z, yaw);
        }
      } else if (end.clip === 'motion' && end.motion) {
        if (end.motion.name === 'get-up') note(hero, `get-up ${end.motion.kind}`);
        else {
          note(
            hero,
            `${end.motion.name} ${end.motion.kind}${end.motion.reason ? `: ${end.motion.reason}` : ''}`,
          );
          if (end.motion.name === 'walk' && end.motion.kind === 'arrived' && measures.stoodAt >= 0)
            measures.arrivedAt = seconds;
        }
      }
    }
    bridge.clipEnds.length = 0;
    // Asked up together: when every hero has lain its moment.
    let allDown = true;
    let lastFell = -1;
    for (const hero of heroes) {
      if (hero.measures.fellAt < 0) allDown = false;
      lastFell = Math.max(lastFell, hero.measures.fellAt);
    }
    if (allDown && heroes[0].measures.askedAt < 0 && seconds - lastFell >= upAfter) {
      for (const [i, hero] of heroes.entries()) {
        const measures = hero.measures;
        const getUp = hero.entry?.getUp ?? null;
        measures.askedAt = seconds;
        const hips = bridge.jointOf(hero.entity, 'Hips');
        if (hips) {
          measures.away = Math.hypot(
            hips.position.x - hero.group.position.x,
            hips.position.z - hero.group.position.z,
          );
          measures.lay = [hips.position.x, hips.position.z];
        }
        // The body as it lies, and how each get-up of the set would fit it.
        if (getUp) {
          const body = new Float32Array(GETUP_POINTS * 3);
          for (let p = 0; p < GETUP_POINTS; p++) {
            const sample = bridge.jointOf(hero.entity, SOMA_GETUP_RIG.points[p], hero.samples[p]);
            if (sample) body.set([sample.position.x, sample.position.y, sample.position.z], p * 3);
          }
          const read = readGetUpLie(body, 0, {
            lie: null,
            heading: 0,
            faceUp: 0,
            leftUp: 0,
            upright: 0,
          });
          measures.body = Array.from(body);
          measures.read = { faceUp: read.faceUp, leftUp: read.leftUp, upright: read.upright };
          const fit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
          measures.fits = getUp.set.clips.map((clip) => {
            fitGetUp(clip, body, fit);
            return {
              name: clip.name,
              lie: clip.lie,
              style: clip.style,
              distance: fit.distance,
              furthest: fit.furthest,
            };
          });
        }
        const started = realNow();
        bridge.recover(hero.entity);
        measures.askMs = realNow() - started;
        // A game that does not wait for `recovered`: the walk asked in the same frame.
        if (thenAsked === 'walk' && walkEarly) {
          const place = getUp !== null && getUp.state !== 'idle' ? getUp.place : null;
          // (`?base=run`: from where it lies, the way a take that ends in a run would run off)
          const way = runBase && getUp !== null ? getUp.runWay() : NaN;
          const based = Number.isFinite(way);
          const x = place && !based ? place[0] : hero.group.position.x;
          const z = place && !based ? place[1] : hero.group.position.z;
          const yaw = based ? way : place ? place[2] : hero.group.rotation.y;
          const far = farAsked > 0 ? farAsked : WALK_AHEAD_M;
          // (the spot is fixed in the world at the asking of the get-up, whenever the walk is asked)
          const target = {
            x: toAsked.length === 2 ? toAsked[0] : x + Math.sin(yaw + offAsked) * far,
            y: 0,
            z: toAsked.length === 2 ? toAsked[1] : z + Math.cos(yaw + offAsked) * far,
          };
          const ask = (): void => {
            measures.thenTaken =
              bridge.walkTo?.(hero.entity, target, undefined, paceAsked, quickWalk) === true;
            // (the take a walk asked later changed the get-up for)
            if (getUp) measures.take = getUp.measures.take;
            note(
              hero,
              `asked to walk to a spot ${String(far)} m away ${askAfter > 0 ? `${askAfter.toFixed(2)} s after the get-up` : 'in the same frame as the get-up'}: ${measures.thenTaken ? 'taken' : 'refused'}`,
            );
          };
          if (askAfter > 0) askLater.set(hero, { at: seconds + askAfter, ask });
          else ask();
        }
        // The stick held from the asking on: the way it will face when it stands.
        if (thenAsked === 'run' && walkEarly) {
          const rises = getUp !== null && getUp.state !== 'idle';
          hero.runYaw = rises ? getUp.place[2] : hero.group.rotation.y;
          // (`?base=run`: the way a take that ends in a run would run off, `off` degrees from it)
          const way = runBase && getUp !== null ? getUp.runWay() : NaN;
          if (Number.isFinite(way)) hero.runYaw = way + offAsked;
          hero.runUntil = Infinity;
          note(hero, 'the stick held from the asking');
        }
        if (getUp) {
          measures.lie = getUp.measures.lie ?? 'not lying';
          measures.take = getUp.measures.take;
          measures.distance = getUp.measures.distance;
          measures.furthest = getUp.measures.furthest;
          measures.blendSeconds = getUp.measures.blendSeconds;
        }
        const rises = getUp !== null && getUp.state !== 'idle';
        note(
          hero,
          rises
            ? `asked up: the performed get-up from its ${measures.lie} (${measures.take})`
            : `asked up: the blend, as before${measures.lie ? ` (lay on its ${measures.lie})` : ''}`,
        );
        if (i === 0) words = rises ? 'Getting up as the performer did' : 'Rising by the blend';
      }
    }

    // (`askAfter`: a walk that waited for its moment is asked now)
    for (const [hero, later] of askLater)
      if (seconds >= later.at - 1e-9) {
        askLater.delete(hero);
        later.ask();
      }

    // ---- the rows: every point's turn and step in this frame, the lowest part, the holds
    for (const hero of heroes) {
      const measures = hero.measures;
      if (!measures.ready) continue;
      const live = hero.entry;
      const ragdoll = live?.ragdoll ?? null;
      const getUp = live?.getUp ?? null;
      const motion = live?.motion ?? null;
      if (getUp && measures.askedAt >= 0) {
        measures.handDistance = getUp.measures.handDistance;
        measures.handSeconds = getUp.measures.handSeconds;
        measures.slidMost = getUp.measures.slidMost;
        measures.letGo = getUp.measures.letGo;
        if (getUp.state !== 'idle') {
          measures.upSeconds = getUp.measures.upSeconds;
          measures.releasedSeconds = getUp.measures.releasedSeconds;
          measures.cut = getUp.measures.cut;
          measures.hurried = getUp.measures.hurried;
          // (a move asked in the frame of the asking may have changed the take since)
          measures.take = getUp.measures.take;
          measures.switched = getUp.measures.switched;
          measures.quickGain = getUp.measures.quickGain;
          measures.ranSeconds = getUp.measures.ranSeconds;
          measures.turned = getUp.measures.turned;
          measures.statedGap = getUp.measures.statedGap;
        }
      }
      if (
        measures.stoodAt >= 0 &&
        measures.doneAt < 0 &&
        (getUp === null || getUp.state === 'idle')
      ) {
        measures.doneAt = seconds;
        note(hero, 'handed back');
      }
      if (motion && measures.movingTakes === 0) {
        // The takes it moves by: none of them may be a get-up's.
        const takes = motion.table.data.takes;
        measures.movingTakes = takes.length;
        const getUpNames = new Set(measures.clips.map((clip) => clip.name));
        measures.getUpsAmongMoving = takes
          .filter((take) => getUpNames.has(take.name) || take.name.startsWith('getup'))
          .map((take) => take.name);
      } else if (motion && motion.table.data.takes.length !== measures.movingTakes) {
        // (the whole set came behind the standing and walking parts: read again)
        measures.movingTakes = 0;
      }
      let turn = 0;
      let turnJoint = '';
      let step = 0;
      let stepJoint = '';
      let low = Infinity;
      let lowJoint = '';
      for (let p = 0; p < GETUP_POINTS; p++) {
        const name = SOMA_GETUP_RIG.points[p];
        const sample = bridge.jointOf(hero.entity, name, hero.samples[p]);
        if (!sample) continue;
        if (hero.haveLast) {
          q.copy(hero.lastQ[p]).invert().multiply(sample.quaternion);
          const angle = (2 * Math.acos(Math.min(1, Math.abs(q.w))) * 180) / Math.PI;
          if (angle > turn) {
            turn = angle;
            turnJoint = name;
          }
          const moved = sample.position.distanceTo(hero.lastP[p]);
          if (moved > step) {
            step = moved;
            stepJoint = name;
          }
        }
        hero.lastQ[p].copy(sample.quaternion);
        hero.lastP[p].copy(sample.position);
        const skin = sample.position.y - THICKNESS[p];
        if (skin < low) {
          low = skin;
          lowJoint = name;
        }
      }
      hero.haveLast = true;
      const at = hero.samples;
      const hips = at[0].position;
      const hold = getUp !== null && getUp.state !== 'idle';
      // (the points: 10, 11 the hip joints; 12, 13 the knees; 14, 15 the ankles)
      const knee = (side: number): number =>
        degreesBetween(
          a.copy(at[12 + side].position).sub(at[10 + side].position),
          b.copy(at[14 + side].position).sub(at[12 + side].position),
        );
      const kneeLeft = knee(0);
      const kneeRight = knee(1);
      measures.rows.push({
        t: seconds,
        phase: ragdoll?.phase ?? 'none',
        state: getUp?.state ?? 'none',
        hips: [hips.x, hips.y, hips.z],
        turn,
        turnJoint,
        step,
        stepJoint,
        low,
        lowJoint,
        held: hold ? Array.from(getUp.measures.holding) : [0, 0, 0, 0],
        slid: hold ? Array.from(getUp.measures.slid) : [0, 0, 0, 0],
        place: [hero.group.position.x, hero.group.position.z, hero.group.rotation.y],
        feet: [
          at[14].position.x,
          at[14].position.y,
          at[14].position.z,
          at[15].position.x,
          at[15].position.y,
          at[15].position.z,
        ],
        hands: [at[8].position.y, at[9].position.y],
        shoulders: [at[4].position.y, at[5].position.y],
        knees: [kneeLeft, kneeRight],
        trunk: degreesBetween(a.copy(at[1].position).sub(hips), b.set(0, 1, 0)),
        take: motion?.engaged ? motion.debug.take : '',
        gait: motion?.engaged ? motion.debug.gait : '',
        contacts: motion?.engaged ? [motion.contacts[0], motion.contacts[1]] : [0, 0],
        dt,
        given: hero.given,
        givenCalls: hero.givenCalls,
        givenAll: hero.givenCalls > 1 ? hero.givenAll : [],
        getUpMs: hero.getUpMs,
        bridgeMs,
        takeFrame:
          hold && getUp.state !== 'handing'
            ? getUp.progress * Math.max(1, takeFrames(getUp.set.clips, getUp.measures.take))
            : -1,
        handsAt: [
          at[8].position.x,
          at[8].position.y,
          at[8].position.z,
          at[9].position.x,
          at[9].position.y,
          at[9].position.z,
        ],
        toesAt: [
          at[16].position.x,
          at[16].position.y,
          at[16].position.z,
          at[17].position.x,
          at[17].position.y,
          at[17].position.z,
        ],
        print: printOf(hero),
        guard: hold ? Array.from(getUp.measures.guarding) : [0, 0, 0, 0],
        posed: hold ? Array.from(getUp.measures.posed) : [0, 0, 0, 0],
        stated: hold ? Array.from(getUp.measures.stated) : [0, 0, 0, 0],
      });
    }

    // ---- the camera: three-quarter from the front, following the bodies over the ground
    if (heroes[0].measures.ready) {
      let midX = 0;
      let midZ = 0;
      for (const hero of heroes) {
        midX += hero.samples[0].position.x / heroes.length;
        midZ += hero.samples[0].position.z / heroes.length;
      }
      const k = 1 - Math.exp((-dt * Math.LN2) / 0.6);
      focus.x += (midX - focus.x) * k;
      focus.z += (midZ - focus.z) * k;
      // (several heroes: the camera stands further back, to hold them all)
      const back = 1 + (heroes.length - 1) * 0.55;
      engine.camera.position.set(
        focus.x + eye.x * back,
        eye.y + (back - 1) * 0.5,
        focus.z + eye.z * back,
      );
      engine.camera.lookAt(focus.x, focus.y, focus.z);
      engine.camera.fov = 36;
      // (a still camera for a close picture, from the asking on)
      if (
        camAt.length === 3 &&
        camTo.length === 3 &&
        (camFromStart || heroes[0].measures.askedAt >= 0)
      ) {
        engine.camera.position.set(camAt[0], camAt[1], camAt[2]);
        engine.camera.lookAt(camTo[0], camTo[1], camTo[2]);
        if (fovAsked > 0) engine.camera.fov = fovAsked;
      }
      engine.camera.updateProjectionMatrix();
    }

    if (!hud) return;
    const first = heroes[0].measures;
    const lines: string[] = [];
    lines.push(`<b>${heroes.map((hero) => hero.name).join(', ')}</b>  ${words}`);
    lines.push(performed ? 'The performed get-up' : 'The blend, as before');
    if (first.take)
      lines.push(
        `Lay on its ${first.lie}; pose distance at the hand-over ${first.distance.toFixed(2)} m, eased in over ${first.blendSeconds.toFixed(2)} s`,
      );
    else if (first.lie) lines.push(`Lay on its ${first.lie}: no take lies so`);
    statsElement.innerHTML = lines.join('\n');
    subtitle.textContent = first.ready ? 'knocked down, then asked up' : 'loading the hero';
  };
}

main().catch(fail);
