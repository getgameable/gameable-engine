/**
 * The riding pose, shown: a game's own rider on a game's own machine (a made world's thing:
 * its model and its record of where a rider meets it), sat by the bridge's seat. The page
 * shows the pose as it is today beside what the seat's three optional inputs make of it:
 * knee spots on the machine's side, a hand-set reference pose, and the feel (the body
 * follows the machine's lean, bars and changes of speed by springs).
 *
 * The rider's package and the machine's are read from `/lessons/riding/` (copies; never
 * committed): `characters/<rider>/character.json`, `machines/<machine>/thing.glb` and
 * `machines/<machine>/thing.json` (the thing's own record from its world: `parts`, `joints`,
 * `rider`).
 *
 * | Address | What |
 * | --- | --- |
 * | `?rider=pink_menace` | The rider's folder |
 * | `?machine=pink_menace` | The machine's folder |
 * | `?pose=today|natural|photos` | `today`: the seat alone. `natural` (the default): knee spots and the hand-set pose. `photos`: the straight pose and the two turn poses set from reference photos, mixed by the machine's lean |
 * | `?rests=packaged|in|peg` | The foot rests where the machine's record has them, brought in and back, or on the machine's own pegs with the foot moved in (the default with `?pose=photos`); this page only |
 * | `?scale=1.25` | The rider's size |
 * | `?seatBack=0.15` | The seat spot moved back along the saddle, metres |
 * | `?feel=1` | The feel on; `?mass=58`: the rider's mass, kilograms |
 * | `?play=ride` | The machine is moved: rolled into a turn and out, braked, driven, its bars turned |
 * | `?play=turns` | The machine runs straight, brakes, tips into a left turn, drives out, and the same to the right (the camera stays where `?view` puts it); `?turnSpeed=30`: its speed in the turns, m/s (10 m/s more on the straights); its bars turn as it tips in |
 * | `?play=speed` | The machine stands still, speeds up to `?topSpeed=35` (m/s) over six seconds, holds, brakes hard to a stop |
 * | `?grips=0.30,0.08,0.08` | A TEST of this page only, not the machine's model: the two grips at this far each side of the middle (m), this far back and this far up from where the model has them; a short dark bar is drawn at each |
 * | `?speed=20` | The machine held at a speed (m/s) when it is not played |
 * | `?keepOut=0` | With `?pose=photos` the seat is given the machine's own shape (`machines/<machine>/keepout.json`: its top and its sides, made from its model) and the rider's own body (`characters/<rider>/body.json`: rounded shapes measured off its mesh), so no part of the rider goes into the machine; `0` leaves both out |
 * | `?lean=40` | The machine held leaned (degrees, to its left positive) when it is not played |
 * | `?view=side|front|chase` | Where the camera stands |
 * | `?key=1` | A flat green ground and backdrop (for cutting a silhouette) |
 * | `?hud=0` | No words over the picture; `?label=...`: a caption over it |
 *
 * `window.__RIDING__` carries the engine, the bridge, the machine's parts and what a
 * recorder reads: the frame, the time of the ride, the seat's numbers.
 */
import {
  mirrorSeatedReference,
  type SeatedBody,
  type SeatedFeel,
  type SeatedKeepOutField,
  type SeatedKeepOutMap,
  type SeatedKeepOutSides,
  type SeatedPoses,
  type SeatedReference,
} from 'gameable/animation';
import { createEngine, type Engine } from 'gameable/core';
import { splat } from 'gameable/splat';
import {
  createCharacterBridge,
  type CharacterBridge,
  type CharacterSeat,
} from 'gameable/host/characters';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  Color,
  CylinderGeometry,
  DirectionalLight,
  GridHelper,
  Group,
  HemisphereLight,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Vector3,
} from 'three/webgpu';

const query = new URLSearchParams(location.search);
const riderName = query.get('rider') ?? 'pink_menace';
const machineName = query.get('machine') ?? 'pink_menace';
const posed = query.get('pose') ?? 'natural';
const photos = posed === 'photos';
const natural = posed !== 'today' && !photos;
const restsIn = query.get('rests') === 'in';
// (with the photo poses the foot stands on the machine's own peg, moved in, unless `?rests=` says otherwise)
const restsPeg =
  query.get('rests') === 'peg' || (posed === 'photos' && query.get('rests') === null);
const riderScale = Number(query.get('scale') ?? 1) || 1;
const feelOn = query.get('feel') === '1';
const keepOn = photos && query.get('keepOut') !== '0';
const riderMass = Number(query.get('mass') ?? 70) || 70;
const turns = query.get('play') === 'turns';
const speeding = query.get('play') === 'speed';
const playing = query.get('play') === 'ride' || turns || speeding;
const keyed = query.get('key') === '1';
const hud = query.get('hud') !== '0';
const label = query.get('label') ?? '';
const BASE = '/lessons/riding';

const canvas = document.getElementById('canvas') as HTMLCanvasElement;
const statsElement = document.getElementById('stats') as HTMLElement;
const errorElement = document.getElementById('error') as HTMLElement;
const subtitle = document.getElementById('subtitle') as HTMLElement;
const caption = document.getElementById('caption') as HTMLElement;
if (!hud) document.body.classList.add('bare');
caption.textContent = label;

type Triple = [number, number, number];

/** A spot of a machine's record: where, on which part, and its frame. */
interface SpotRecord {
  part: string;
  position: Triple;
  forward?: Triple | null;
  along?: Triple | null;
  up: Triple;
}

/** A machine's keep-out shape as its file states it (a number is null where the model has nothing). */
interface ShapeFile {
  x0: number;
  z0: number;
  step: number;
  columns: number;
  rows: number;
  heights: (number | null)[];
  sides?: {
    y0: number;
    z0: number;
    step: number;
    columns: number;
    rows: number;
    left: (number | null)[];
    right: (number | null)[];
  };
  /** The same shape as distances (`packages/animation/tools/keepout_field.py`): 16-bit whole numbers of `unit` metres, base64. */
  field?: {
    x0: number;
    y0: number;
    z0: number;
    step: number;
    columns: number;
    rows: number;
    layers: number;
    unit: number;
    distances: string;
  };
}

/**
 * Read a file of numbers that may not be there.
 *
 * @param url Where it is.
 * @returns What it holds, or null when there is none.
 */
async function maybe<T>(url: string): Promise<T | null> {
  try {
    const answer = await fetch(url);
    return answer.ok ? ((await answer.json()) as T) : null;
  } catch {
    return null;
  }
}

/** A machine's own record, as its world states it. */
interface ThingRecord {
  size: Triple;
  parts: {
    id: string;
    parent: string | null;
    joint: string | null;
    forms: { mesh: { node: string } };
  }[];
  joints: { id: string; parent: string; child: string; at: Triple; axis: Triple }[];
  rider: Record<'seat' | 'gripLeft' | 'gripRight' | 'footLeft' | 'footRight', SpotRecord>;
}

/**
 * What this page adds to a machine's record, in the machine's frame (metres, +x its left,
 * +y up, +z its front): where the left knee rests on its side (the right one is its
 * mirror), where the left foot rest is when it is "brought in", and the hand-set pose of
 * its rider. The Pink Menace's numbers are measured on its model: its tank is
 * 0.24 to 0.30 m each side at 0.75 m up, 0.1 to 0.3 m ahead of the middle; behind its foot
 * pegs its body is 0.26 to 0.30 m each side, so a foot stands clear at 0.35 m.
 */
interface Extras {
  knee: Triple;
  /** Degrees the side widens toward the front at the knee (the left spot is turned so about up). */
  kneeTurn: number;
  restIn: Triple;
  /** Where the left foot stands on the machine's own foot peg, moved in from the peg's tip. */
  restPeg: Triple;
  pose: SeatedReference;
  /** The poses set from reference photos: running straight, and in a turn to each side. */
  poses: SeatedPoses;
}

/**
 * The Pink Menace's rider in a left turn, set from two reference photos: the
 * hips off the saddle's middle to the inside, the body and the head dropped to the inside,
 * the inside knee out and down, the outside knee on the tank. Knee places are in the seat's
 * frame (metres from the seat spot).
 */
const PINK_TURN_LEFT: SeatedReference = {
  hipsSide: 7.5,
  hipsBack: 2,
  // (the hips at the seat's own height: set down, the chest lay in the tank, and the pose
  // gave most of itself up to keep out of it)
  hipsDown: 0,
  hipsTurn: 6,
  hipsTilt: 8,
  chestTurn: 8,
  chestTilt: 6,
  lean: 20,
  backRound: 22,
  elbowLeft: -40,
  headTurn: 15,
  headTilt: -16,
  headNod: -10,
  footLeft: 25,
  ballLeft: 100,
  ballRight: 100,
  heelLeft: 38,
  heelRight: 22,
  ankleLeft: 100,
  ankleRight: 100,
  kneeLeft: [0.5, -0.206, 0.153],
  kneeRight: [-0.23, -0.076, 0.273],
};
const EXTRAS: Record<string, Extras> = {
  pink_menace: {
    knee: [0.245, 0.62, -0.03],
    kneeTurn: 0,
    restIn: [0.35, 0.36, -0.55],
    restPeg: [0.4, 0.361, -0.329],
    pose: {
      hipsTurn: 6,
      hipsTilt: 6,
      chestTurn: -8,
      chestTilt: 7,
      lean: 5,
      backRound: 10,
      shoulderLeft: 12,
      shoulderRight: -4,
      elbowLeft: -25,
      elbowRight: -40,
      wristLeft: 6,
      wristRight: -3,
      headTurn: 18,
      headTilt: -8,
      headNod: -6,
      footLeft: 10,
      footRight: 3,
      heelLeft: 14,
      heelRight: 6,
    },
    poses: {
      // The straight pose, set from two reference photos: the hips back on the saddle, the
      // chest low, the head down, the elbows in, the knees closed on the tank, each foot on
      // its ball with the heel up. The two sides are a little unlike.
      straight: {
        hipsBack: 7.5,
        hipsTurn: 2,
        chestTurn: -2,
        lean: 30,
        backRound: 22,
        shoulderLeft: 3,
        elbowLeft: -45,
        elbowRight: -40,
        headTurn: 3,
        headTilt: -2,
        headNod: 2,
        footLeft: 4,
        footRight: 2,
        ballLeft: 100,
        ballRight: 100,
        heelLeft: 30,
        heelRight: 26,
        ankleLeft: 100,
        ankleRight: 100,
        kneeLeft: [0.23, -0.076, 0.273],
        kneeRight: [-0.23, -0.076, 0.273],
      },
      left: PINK_TURN_LEFT,
      // The right turn starts as the left one's mirror, with four amounts of its own.
      right: {
        ...mirrorSeatedReference(PINK_TURN_LEFT),
        headTilt: 13,
        chestTurn: -6,
        heelRight: 34,
        hipsSide: -7,
      },
      leanFull: 40,
      // Standing still and slow: as upright as this machine lets her sit with both hands on
      // its grips (they are level with the seat, 0.56 m ahead of it and 0.84 m apart; her arms
      // are 0.50 m): the arms out nearly straight, the shoulders a little forward, the hips on
      // the seat spot, each foot on its ball with the heel up, as in the tuck (the heels
      // stay up the whole time). Mixed with the tuck above by the machine's speed.
      upright: {
        armsStraight: 100,
        hipsBack: 0,
        hipsTilt: 2,
        backRound: -4,
        shoulderLeft: 8,
        shoulderRight: 10,
        elbowLeft: -10,
        elbowRight: -14,
        headTurn: -3,
        headNod: -4,
        footLeft: 3,
        footRight: 5,
        ballLeft: 100,
        ballRight: 100,
        heelLeft: 30,
        heelRight: 27,
        ankleLeft: 100,
        ankleRight: 100,
        kneeLeft: [0.23, -0.076, 0.273],
        kneeRight: [-0.23, -0.076, 0.273],
      },
      // Under braking: sitting up, slid forward against the tank, the arms braced, the head
      // up, the weight on the balls of the feet, the knees on the tank.
      brake: {
        armsStraight: 100,
        hipsBack: -3,
        hipsTurn: -1,
        backRound: -8,
        shoulderLeft: 12,
        shoulderRight: 10,
        elbowLeft: 6,
        elbowRight: 2,
        headTurn: 1,
        headNod: -6,
        footLeft: 2,
        footRight: 4,
        ballLeft: 100,
        ballRight: 100,
        heelLeft: 28,
        heelRight: 25,
        ankleLeft: 100,
        ankleRight: 100,
        kneeLeft: [0.23, -0.076, 0.273],
        kneeRight: [-0.23, -0.076, 0.273],
      },
    },
  },
  juggernaut: {
    knee: [0.4, 0.95, 0.25],
    kneeTurn: 0,
    restIn: [0.5583, 0.5195, 0.2329],
    restPeg: [0.5583, 0.5195, 0.2329],
    pose: {
      hipsTurn: -3,
      hipsTilt: -3,
      chestTurn: 5,
      chestTilt: -3,
      shoulderLeft: -3,
      shoulderRight: 6,
      elbowLeft: -6,
      elbowRight: 12,
      wristLeft: -3,
      wristRight: 5,
      headTurn: -6,
      headTilt: 4,
      headNod: 3,
      footLeft: 6,
      footRight: 14,
      heelLeft: 4,
      heelRight: -4,
    },
    poses: { straight: {} },
  },
};

/** One moment of the ride the page plays: the machine's speed, lean and bars, and what is said of it. */
interface Moment {
  speed: number;
  leanDeg: number;
  barsDeg: number;
  view: string;
  words: string;
}

/** Smooth from 0 to 1 between two times. */
const ramp = (t: number, from: number, to: number): number => {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return x * x * (3 - 2 * x);
};

/**
 * The slope of {@link ramp}, a second.
 *
 * @param t The time.
 * @param from When it begins.
 * @param to When it ends.
 * @returns How fast it rises at that time.
 */
const rampRate = (t: number, from: number, to: number): number => {
  const x = (t - from) / (to - from);
  return x <= 0 || x >= 1 ? 0 : (6 * x * (1 - x)) / (to - from);
};

/**
 * From 0 to 1 between two times at a steady rate, eased in and out (a brake squeezed on,
 * held, let off).
 *
 * @param t The time.
 * @param from When it begins.
 * @param to When it ends.
 * @param soft Seconds of easing at each end.
 * @returns The share.
 */
const ease = (t: number, from: number, to: number, soft: number): number => {
  const whole = to - from;
  const x = Math.min(whole, Math.max(0, t - from));
  const rate = 1 / (whole - soft);
  if (x < soft) return (rate * x * x) / (2 * soft);
  if (x <= whole - soft) return rate * (x - soft / 2);
  return 1 - (rate * (whole - x) * (whole - x)) / (2 * soft);
};

/** How long the ride lasts, seconds. */
const RIDE_SECONDS = turns ? 13.5 : 16;
/** The speed of the turns of `?play=turns`, m/s. */
const TURN_SPEED = Number(query.get('turnSpeed') ?? 14) || 14;
/** The top speed of `?play=speed`, m/s. */
const TOP_SPEED = Number(query.get('topSpeed') ?? 35) || 35;

/**
 * The ride of `?play=speed` at a time: standing still, up to the top speed over six
 * seconds, held, braked hard to a stop over four (10 m/s2 from 35 m/s), standing.
 *
 * @param t Seconds into the ride.
 * @returns The machine's speed (m/s); it stays upright, its bars straight.
 */
function speedAt(t: number): Moment {
  const speed = TOP_SPEED * (ramp(t, 1.5, 7.5) - ease(t, 10.5, 14.5, 0.5));
  let words = 'Standing still';
  if (t >= 1.5 && t < 7.5) words = 'Speeding up';
  else if (t >= 7.5 && t < 10.5) words = 'At top speed';
  else if (t >= 10.5 && t < 14.5) words = 'Braking hard';
  return { speed, leanDeg: 0, barsDeg: 0, view: '', words };
}
/** The lean of the turns of `?play=turns`, degrees. */
const TURN_LEAN = Number(query.get('turnLean') ?? 38) || 38;

/** How much faster than in its turns the machine runs on the straights of `?play=turns`, m/s. */
const APPROACH = 10;
/** The machine's wheelbase, metres (the bars' turn in a steady turn follows from it). */
const WHEELBASE = 1.42;

/**
 * The ride of `?play=turns` at a time: straight, braked (9 m/s2), tipped into a left turn
 * (0.9 s), held, driven out (8 m/s2) as it comes up (0.8 s); then the same to the right. The
 * bars turn a little into each turn, as the turn's own circle asks at that speed, and
 * against it for a moment while the machine is tipped in.
 *
 * @param t Seconds into the ride.
 * @returns The machine's speed (m/s), its lean and its bars (degrees, to the left positive).
 */
function turnsAt(t: number): Moment {
  const share = ramp(t, 2.1, 3.0) - ramp(t, 4.8, 5.6) - (ramp(t, 8.1, 9.0) - ramp(t, 10.8, 11.6));
  const rate =
    rampRate(t, 2.1, 3.0) -
    rampRate(t, 4.8, 5.6) -
    (rampRate(t, 8.1, 9.0) - rampRate(t, 10.8, 11.6));
  const leanDeg = TURN_LEAN * share;
  const speed =
    TURN_SPEED +
    APPROACH *
      (1 -
        ease(t, 1.0, 2.4, 0.3) +
        ease(t, 4.6, 6.2, 0.4) -
        ease(t, 7.0, 8.4, 0.3) +
        ease(t, 10.6, 12.2, 0.4));
  const steady =
    (Math.atan((WHEELBASE * 9.81 * Math.tan((leanDeg * Math.PI) / 180)) / (speed * speed)) * 180) /
    Math.PI;
  const barsDeg = steady - 0.045 * TURN_LEAN * rate;
  let words = 'Straight';
  if (t >= 1.0 && t < 2.1) words = 'Braking';
  else if (t >= 2.1 && t < 3.0) words = 'Into a left turn';
  else if (t >= 3.0 && t < 4.6) words = 'In the left turn';
  else if (t >= 4.6 && t < 6.2) words = 'Driving out';
  else if (t >= 7.0 && t < 8.1) words = 'Braking';
  else if (t >= 8.1 && t < 9.0) words = 'Into a right turn';
  else if (t >= 9.0 && t < 10.6) words = 'In the right turn';
  else if (t >= 10.6 && t < 12.2) words = 'Driving out';
  return { speed, leanDeg, barsDeg, view: '', words };
}

/**
 * The ride at a time: rolled into a left turn and out, into a right turn and out; braked,
 * then driven; the bars turned left, right and back.
 *
 * @param t Seconds into the ride.
 * @returns The machine's speed (m/s), its lean and its bars (degrees, to the left positive).
 */
function rideAt(t: number): Moment {
  const leanDeg =
    32 * (ramp(t, 1, 1.45) - ramp(t, 2.9, 3.35)) - 28 * (ramp(t, 3.5, 3.95) - ramp(t, 5.1, 5.55));
  let speed = 14;
  if (t > 7) speed -= 8 * (Math.min(t, 8.2) - 7);
  if (t > 9) speed += 6 * (Math.min(t, 10.6) - 9);
  const barsDeg =
    12 * (ramp(t, 12, 12.25) - ramp(t, 13.2, 13.35)) -
    12 * (ramp(t, 13.35, 13.5) - ramp(t, 14.4, 14.65));
  const view = t < 6.3 ? 'chase' : t < 11.5 ? 'side' : 'front';
  let words = 'Steady';
  if (t >= 1 && t < 5.7)
    words = 'The machine is rolled into a turn and out, one way then the other';
  else if (t >= 7 && t < 8.6) words = 'Braked hard';
  else if (t >= 9 && t < 10.8) words = 'Driven hard';
  else if (t >= 12 && t < 15) words = 'The bars are turned, one way then the other';
  return { speed, leanDeg, barsDeg, view, words };
}

/**
 * Show a failure on the page.
 *
 * @param cause What went wrong.
 */
function fail(cause: unknown): void {
  document.title = `error: ${String(cause)}`;
  errorElement.textContent =
    cause instanceof Error ? (cause.stack ?? cause.message) : String(cause);
  errorElement.classList.add('visible');
}

/**
 * A spot's own frame, as a made world's module turns it: a grip's left runs along its bar
 * toward the machine's left; any other spot faces its `forward`.
 *
 * @param spot The spot's record.
 * @param out Written.
 * @returns `out`.
 */
function frameOf(spot: SpotRecord, out: Quaternion): Quaternion {
  const up = new Vector3(...spot.up).normalize();
  const basis = new Matrix4();
  if ((spot.forward ?? null) === null && spot.along) {
    const left = new Vector3(...spot.along).normalize();
    if (left.x < 0) left.negate();
    up.addScaledVector(left, -up.dot(left)).normalize();
    return out.setFromRotationMatrix(
      basis.makeBasis(left, up, new Vector3().crossVectors(left, up)),
    );
  }
  const forward = new Vector3(...(spot.forward ?? [0, 0, 1])).normalize();
  up.addScaledVector(forward, -up.dot(forward)).normalize();
  return out.setFromRotationMatrix(
    basis.makeBasis(new Vector3().crossVectors(up, forward), up, forward),
  );
}

/**
 * Boot the engine with the rider on its machine.
 *
 * @returns Nothing; the page runs from here.
 */
async function main(): Promise<void> {
  const state: { bridge?: CharacterBridge; update?: (dt: number) => void } = {};
  const record = (await (
    await fetch(`${BASE}/machines/${machineName}/thing.json`)
  ).json()) as ThingRecord;
  const extras = EXTRAS[machineName] ?? EXTRAS.pink_menace;
  // The machine's own shape and the rider's own body: with them no part of the rider goes
  // into the machine (the back, the head, the elbows and the knees stop where they touch it).
  const shapeFile = keepOn
    ? await maybe<ShapeFile>(`${BASE}/machines/${machineName}/keepout.json`)
    : null;
  const body = keepOn ? await maybe<SeatedBody>(`${BASE}/characters/${riderName}/body.json`) : null;
  const keepMap: SeatedKeepOutMap | null =
    shapeFile === null
      ? null
      : {
          x0: shapeFile.x0,
          z0: shapeFile.z0,
          step: shapeFile.step,
          columns: shapeFile.columns,
          rows: shapeFile.rows,
          heights: Float32Array.from(shapeFile.heights, (h) => h ?? -Infinity),
        };
  const keepSides: SeatedKeepOutSides | null = shapeFile?.sides
    ? {
        ...shapeFile.sides,
        left: Float32Array.from(shapeFile.sides.left, (x) => x ?? Number.NaN),
        right: Float32Array.from(shapeFile.sides.right, (x) => x ?? Number.NaN),
      }
    : null;
  // (the same shape as distances, where the file holds them: the pose is the same with them;
  // what it says of its gap to the machine is then a true distance)
  let keepField: SeatedKeepOutField | null = null;
  if (shapeFile?.field) {
    const { unit, distances, ...grid } = shapeFile.field;
    const bytes = Uint8Array.from(atob(distances), (letter) => letter.charCodeAt(0));
    const view = new DataView(bytes.buffer);
    const metres = new Float32Array(bytes.length >> 1);
    for (let k = 0; k < metres.length; k += 1) metres[k] = view.getInt16(2 * k, true) * unit;
    keepField = { ...grid, distances: metres };
  }

  const engine: Engine = await createEngine({
    canvas,
    manifest: {
      version: 1,
      assets: [
        {
          id: 'char.rider',
          type: 'character' as const,
          src: `${BASE}/characters/${riderName}/character.json`,
          rig: { backend: 'aosrig-splat' as const },
        },
      ],
    },
    renderer: { backend: 'webgpu', antialias: false },
    modules: [
      splat(),
      {
        id: 'riding-page',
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
  engine.camera.far = 400;

  // ---- the stage: a light backdrop, a floor with a grid that shows the machine moving, and
  // light for the machine's model (the rider is drawn by its own captured colours)
  const ground = keyed ? 0x00ff00 : 0xd3d7de;
  engine.scene.background = new Color(keyed ? 0x00ff00 : 0xe9ebef);
  const grid = new GridHelper(80, 80, 0x9aa1ae, 0xc3c8d1);
  grid.position.y = 0.002;
  grid.visible = !keyed;
  engine.scene.add(grid);
  const floor = new Mesh(new PlaneGeometry(400, 400), new MeshBasicMaterial({ color: ground }));
  floor.rotation.x = -Math.PI / 2;
  engine.scene.add(floor);
  engine.scene.add(new HemisphereLight(0xffffff, 0x9aa0ad, 2.4));
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(-3, 6, 4);
  engine.scene.add(sun);

  // ---- the machine: its model's parts hung as its record's joints say, so the bars turn
  const machine = new Group();
  machine.name = 'machine';
  engine.scene.add(machine);
  const model = await new GLTFLoader().loadAsync(
    `${BASE}/machines/${machineName}/thing${query.get('lite') === '1' ? '.lite' : ''}.glb`,
  );
  const partFrames = new Map<string, Object3D>();
  const pivots = new Map<string, { pivot: Group; axis: Vector3 }>();
  const pending = [...record.parts];
  for (let guard = 0; pending.length > 0 && guard < 100; guard += 1) {
    const part = pending.shift();
    if (part === undefined) break;
    const above = part.parent === null ? machine : partFrames.get(part.parent);
    if (above === undefined) {
      pending.push(part);
      continue;
    }
    let frame: Object3D = above;
    const joint = record.joints.find((each) => each.id === part.joint);
    if (joint !== undefined) {
      const pivot = new Group();
      pivot.position.set(...joint.at);
      above.add(pivot);
      const inner = new Group();
      inner.position.set(-joint.at[0], -joint.at[1], -joint.at[2]);
      pivot.add(inner);
      pivots.set(joint.id, { pivot, axis: new Vector3(...joint.axis).normalize() });
      frame = inner;
    }
    partFrames.set(part.id, frame);
    const node = model.scene.getObjectByName(part.forms.mesh.node);
    if (node) frame.add(node);
  }
  const spotOf = (spot: SpotRecord, position: Triple = spot.position): Object3D => {
    const object = new Object3D();
    object.position.set(...position);
    frameOf(spot, object.quaternion);
    (partFrames.get(spot.part) ?? machine).add(object);
    return object;
  };
  const { rider } = record;
  const mirror = (p: Triple): Triple => [-p[0], p[1], p[2]];
  const restAsked = restsIn ? extras.restIn : restsPeg ? extras.restPeg : null;
  const restLeft: Triple = restAsked ?? rider.footLeft.position;
  const restRight: Triple = restAsked ? mirror(restAsked) : rider.footRight.position;
  // (a small plate where a rest was brought in, so the foot is seen to stand on something)
  if (restsIn)
    for (const at of [restLeft, restRight]) {
      const plate = new Mesh(
        new PlaneGeometry(0.1, 0.16),
        new MeshBasicMaterial({ color: 0x3c4250, side: 2 }),
      );
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(at[0], at[1] - 0.004, at[2]);
      machine.add(plate);
    }
  const kneeSpot = (p: Triple, side: number): Object3D => {
    const object = new Object3D();
    object.position.set(...p);
    object.rotation.y = (side * extras.kneeTurn * Math.PI) / 180;
    (partFrames.get(rider.seat.part) ?? machine).add(object);
    return object;
  };
  const feel: SeatedFeel = { mass: riderMass };
  const kneeAsked = (query.get('knee') ?? '').split(',').map(Number);
  const kneeLeft: Triple =
    kneeAsked.length === 3 && kneeAsked.every(Number.isFinite)
      ? (kneeAsked as Triple)
      : extras.knee;
  const kneeSpots = [kneeSpot(kneeLeft, 1), kneeSpot(mirror(kneeLeft), -1)];
  // A TEST of this page only (the machine's model is not changed): the grips at another
  // place, each this far from the middle, this far back and this far up from the model's;
  // a short dark bar is drawn at each so the hands are seen to hold something.
  const gripsAsked = (query.get('grips') ?? '').split(',').map(Number);
  const gripsTest = gripsAsked.length === 3 && gripsAsked.every(Number.isFinite);
  const gripAt = (spot: SpotRecord): Triple =>
    gripsTest
      ? [
          Math.sign(spot.position[0]) * gripsAsked[0],
          spot.position[1] + gripsAsked[2],
          spot.position[2] - gripsAsked[1],
        ]
      : spot.position;
  const seatBack = Number(query.get('seatBack') ?? 0) || 0;
  const seatAt = rider.seat.position;
  const gripSpots = [
    spotOf(rider.gripLeft, gripAt(rider.gripLeft)),
    spotOf(rider.gripRight, gripAt(rider.gripRight)),
  ];
  if (gripsTest)
    for (const hand of gripSpots) {
      const bar = new Mesh(
        new CylinderGeometry(0.015, 0.015, 0.15, 12),
        new MeshBasicMaterial({ color: 0x23262d }),
      );
      // (a cylinder stands along its own +y: laid along the grip's own +x)
      bar.rotation.z = Math.PI / 2;
      hand.add(bar);
    }
  const seat: CharacterSeat = {
    seat: spotOf(rider.seat, [seatAt[0], seatAt[1], seatAt[2] - seatBack]),
    hands: [gripSpots[0], gripSpots[1]],
    feet: [spotOf(rider.footLeft, restLeft), spotOf(rider.footRight, restRight)],
    floor: machine,
    // The three optional inputs: with none of them the seat is the seat of today.
    ...(natural ? { knees: [kneeSpots[0], kneeSpots[1]], pose: extras.pose } : {}),
    ...(photos ? { poses: extras.poses } : {}),
    ...(feelOn ? { feel } : {}),
    ...(keepMap !== null
      ? {
          keepOut: {
            frame: machine,
            map: keepMap,
            sides: keepSides,
            field: keepField,
            body,
            clearance: 0.008,
          },
        }
      : {}),
  };
  const ray = new Raycaster();

  const bridge = createCharacterBridge({
    engine,
    renderer: engine.renderer,
    scene: engine.scene,
    shadows: false,
    motion: {},
    warn: (message) => {
      console.warn(message);
    },
  });
  state.bridge = bridge;

  const ENTITY = 1;
  const place = new Group();
  place.name = 'rider';
  place.scale.setScalar(riderScale);
  engine.scene.add(place);
  const shown = {
    engine,
    bridge,
    machine,
    seat,
    extras,
    record,
    frame: 0,
    /** Seconds into the ride (with `?play=ride`); a recorder may set it. */
    time: 0,
    ready: false,
    cam: { view: query.get('view') ?? 'front', fov: 30 },
    /**
     * The views: where the camera stands and what it looks at, in the machine's own frame
     * for a machine as long as the Pink Menace (2.53 m; a longer machine is seen from
     * further by as much). A recorder may change them.
     */
    views: {
      side: { eye: [-4.3, 1.05, 0], at: [0, 0.78, 0] },
      front: { eye: [-2.5, 1.95, 3.1], at: [0, 0.8, -0.1] },
      chase: { eye: [-1.2, 2.1, -4.1], at: [0, 0.85, 0.05] },
    } as Record<string, { eye: Triple; at: Triple }>,
    /** The lean and the bars the page holds the machine at when it is not playing, degrees. */
    /** The speed the page holds the machine at when it is not playing, m/s. */
    speed: Number(query.get('speed') ?? 0) || 0,
    leanDeg: Number(query.get('lean') ?? 0),
    barsDeg: Number(query.get('bars') ?? 0),
    /** The seat's numbers this frame: how far each hand, foot and knee is from its spot (metres), the back's lean (degrees), how much of the pose is in use. */
    numbers: {
      miss: [] as number[],
      kneeMiss: [] as number[],
      leanDeg: 0,
      kept: 1,
      heldUp: 0,
      keepGap: Number.NaN,
      heels: [0, 0],
    },
    /** The rider's body as the seat was given it (a recorder reads where its shapes are), or null. */
    body,
    /** The knee spots, left then right (a recorder may move them). */
    kneeSpots,
    /**
     * How far the machine's model stands out from its middle at a height and a place along
     * it, metres, on its left: a ray shot inward from outside. 0 where it meets nothing.
     *
     * @param y The height.
     * @param z The place along the machine.
     * @returns The half width there.
     */
    sideAt(y: number, z: number): number {
      machine.updateWorldMatrix(true, true);
      ray.set(machine.localToWorld(new Vector3(3, y, z)), new Vector3(-1, 0, 0));
      const hit = ray.intersectObject(machine, true)[0] as { point: Vector3 } | undefined;
      return hit === undefined ? 0 : machine.worldToLocal(hit.point.clone()).x;
    },
    /**
     * How high the machine's model stands at a place across it and along it, metres: a ray
     * shot down from above. 0 where it meets nothing.
     *
     * @param x The place across the machine (its left is positive).
     * @param z The place along it.
     * @returns The height of its top there, in its own frame.
     */
    topAt(x: number, z: number): number {
      machine.updateWorldMatrix(true, true);
      const down = new Vector3(0, -1, 0).transformDirection(machine.matrixWorld);
      ray.set(machine.localToWorld(new Vector3(x, 3, z)), down);
      const hit = ray.intersectObject(machine, true)[0] as { point: Vector3 } | undefined;
      return hit === undefined ? 0 : machine.worldToLocal(hit.point.clone()).y;
    },
    /**
     * A joint's place and turn, world: x, y, z, then the turn's x, y, z, w (a recorder carries
     * the body's shapes by them).
     *
     * @param name The joint.
     * @returns The seven numbers, or none for a joint the rig lacks.
     */
    jointFrame(name: string): number[] {
      const sample = bridge.jointOf(ENTITY, name);
      return sample
        ? [
            sample.position.x,
            sample.position.y,
            sample.position.z,
            sample.quaternion.x,
            sample.quaternion.y,
            sample.quaternion.z,
            sample.quaternion.w,
          ]
        : [];
    },
    /** Where named joints are, world (a recorder asks by name). */
    jointAt(name: string): number[] {
      const sample = bridge.jointOf(ENTITY, name);
      return sample ? [sample.position.x, sample.position.y, sample.position.z] : [];
    },
  };
  (window as unknown as { __RIDING__: typeof shown }).__RIDING__ = shown;

  bridge.spawn({
    entity: ENTITY,
    bundle: engine.assets.resolve('char.rider'),
    parent: place,
    position: { x: 0, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    onAttached() {
      bridge.seat(ENTITY, seat);
      shown.ready = true;
      if (!engine.running) engine.start();
    },
  });
  if (!engine.running) engine.start();

  // ---- every frame
  // (a longer machine, or a taller rider on it, is seen from further by as much)
  const tall = rider.seat.position[1] + 0.85 * riderScale;
  const far = Math.max(record.size[2] / 2.53, tall / 1.66);
  const at = new Vector3();
  const lean = new Quaternion();
  const Z = new Vector3(0, 0, 1);
  let along = 0;
  state.update = (dt: number): void => {
    shown.frame += 1;
    let moment: Moment | null = null;
    if (playing && shown.ready) {
      shown.time += dt;
      moment = turns
        ? turnsAt(Math.min(shown.time, RIDE_SECONDS))
        : speeding
          ? speedAt(Math.min(shown.time, RIDE_SECONDS))
          : rideAt(Math.min(shown.time, RIDE_SECONDS));
      along += moment.speed * dt;
      shown.leanDeg = moment.leanDeg;
      shown.barsDeg = moment.barsDeg;
      if (moment.view !== '') shown.cam.view = moment.view;
    } else if (shown.ready && shown.speed !== 0) {
      along += shown.speed * dt;
    }
    // The machine: along its road, leaned about its line on the ground, its bars turned.
    machine.position.set(0, 0, along);
    machine.quaternion.copy(lean.setFromAxisAngle(Z, (-shown.leanDeg * Math.PI) / 180));
    const steering = pivots.get('steering');
    if (steering)
      steering.pivot.quaternion.setFromAxisAngle(steering.axis, (shown.barsDeg * Math.PI) / 180);
    grid.position.z = Math.round(along);
    floor.position.z = along;
    bridge.update(dt);
    bridge.clipEnds.length = 0;

    const pose = bridge.entryOf(ENTITY)?.seated ?? null;
    if (pose !== null) {
      shown.numbers.miss = Array.from(pose.miss);
      shown.numbers.kneeMiss = Array.from(pose.kneeMiss);
      shown.numbers.leanDeg = (pose.lean * 180) / Math.PI;
      shown.numbers.kept = pose.kept;
      shown.numbers.heldUp = (pose.heldUp * 180) / Math.PI;
      shown.numbers.keepGap = pose.keepGap;
      shown.numbers.heels = [pose.reference?.heelLeft ?? 0, pose.reference?.heelRight ?? 0];
    }

    // ---- the camera: it goes with the machine along the road, never with its lean
    const view = shown.views[shown.cam.view] ?? shown.views.front;
    engine.camera.position.set(view.eye[0] * far, view.eye[1] * far, along + view.eye[2] * far);
    at.set(view.at[0] * far, view.at[1] * far, along + view.at[2] * far);
    engine.camera.lookAt(at);
    engine.camera.fov = shown.cam.fov;
    engine.camera.updateProjectionMatrix();

    if (moment !== null) {
      // (the speed as a plain number, kilometres an hour)
      const said =
        turns || speeding
          ? `${moment.words}, ${(moment.speed * 3.6).toFixed(0)} km/h`
          : moment.words;
      caption.textContent = label ? `${label}: ${said}` : said;
    }
    if (!hud) return;
    const n = shown.numbers;
    const mm = (x: number): string => (Number.isNaN(x) ? 'none' : `${(x * 1000).toFixed(0)} mm`);
    statsElement.innerHTML = [
      `<b>${photos ? 'The poses set from photos' : natural ? 'Knee spots and a hand-set pose' : 'The seat of today'}</b>${feelOn ? '  with the feel' : ''}`,
      `hands ${mm(n.miss[0])}, ${mm(n.miss[1])}   feet ${mm(n.miss[2])}, ${mm(n.miss[3])}   knees ${mm(n.kneeMiss[0])}, ${mm(n.kneeMiss[1])}`,
      `the back leans ${n.leanDeg.toFixed(0)} degrees`,
    ].join('\n');
    subtitle.textContent = shown.ready ? `${riderName} on ${machineName}` : 'loading the rider';
  };
}

main().catch(fail);
