/**
 * getUpData — the get-ups of a motion set, read on one rig.
 *
 * A get-up is a stretch of a take: from the last frame the performer lies on the floor to
 * the frame he stands again. A set's file says which takes hold one, and where: a take of
 * the part (module) `getups` carries `getup: { lying, standing, style }`, seconds into the
 * take. Read on a rig ({@link buildGetUps}), each becomes a {@link GetUpClip}: the body's
 * points at every frame, the floor put under the body where it really touches, how the body
 * lies at its first frame, and the stretches a hand or a foot is planted on the floor.
 *
 * - **How a body lies** ({@link readGetUpLie}) is read off a handful of its points: on its
 *   back, its front, its left or its right side, and which way the head points.
 * - **The floor is where the body touches.** A read of a body on the floor is the hardest a
 *   reader makes, and its height is not to be trusted (a reader places the floor by the
 *   feet). So every frame is moved up or down until the lowest part of the body (the trunk,
 *   the head, the legs and the feet, each with the flesh round its joint) lies on the floor;
 *   a stretch the file marks as off the floor (`air`) keeps the height it was read at.
 * - **A take fits a body by its lying pose** ({@link fitGetUp}): the take is turned about
 *   the vertical and moved over the body until its points lie nearest the body's, and what
 *   is left between them is the pose distance, metres. {@link chooseGetUp} takes the nearest
 *   take that lies as the body lies, and none when no take does.
 *
 * Nothing here runs per frame but {@link readGetUpLie} and {@link fitGetUp}, which allocate
 * nothing.
 */
import type { Object3D } from 'three/webgpu';

import type { MotionData } from '../motionData';
import { qmul, qnlerp, qrotate } from '../quat';

/** The part (module) of a set its get-ups are takes of. */
export const GETUP_MODULE = 'getups';

/** How a body lies: on its back, its front, or a side (`left`: its left side is on the floor). */
export type GetUpLie = 'back' | 'front' | 'left' | 'right';

/**
 * `ordinary`: the plain get-up. `quick`: a spring straight back onto the feet. `run`: from
 * the ground straight up into a run: the take never stands, it ends on a running footfall
 * at speed, and its file states where its running steps fall ({@link GetUpRunSource}).
 */
export type GetUpStyle = 'ordinary' | 'quick' | 'run';

/**
 * The points of the body a get-up is read by, in the order of every per-point array: the
 * hips, the chest, the head and its top, then left and right of the shoulders, the elbows,
 * the hands, the hip joints, the knees, the ankles and the toes.
 */
export const GETUP_POINTS = 18;
/** The hands' and the feet's points (the order of the limb hold: left hand, right hand, left foot, right foot). */
export const GETUP_LIMB_POINTS: readonly number[] = Object.freeze([8, 9, 14, 15]);

const P_HIPS = 0;
const P_CHEST = 1;
const P_HEAD = 2;
const P_LEFT_ARM = 4;
const P_RIGHT_ARM = 5;
const P_LEFT_LEG = 10;
const P_RIGHT_LEG = 11;
const P_LEFT_FOOT = 14;
const P_RIGHT_FOOT = 15;
const P_LEFT_TOE = 16;
const P_RIGHT_TOE = 17;

/** What a rig calls the joints a get-up is read by. */
export interface GetUpRigNames {
  /** The pelvis: the joint a take's `root` path places. */
  hips: string;
  /** In the order of {@link GETUP_POINTS}. */
  points: readonly string[];
}

/** SOMA's skeleton (`aosrig-v2`). */
export const SOMA_GETUP_RIG: GetUpRigNames = Object.freeze({
  hips: 'Hips',
  points: Object.freeze([
    'Hips',
    'Chest',
    'Head',
    'HeadEnd',
    'LeftArm',
    'RightArm',
    'LeftForeArm',
    'RightForeArm',
    'LeftHand',
    'RightHand',
    'LeftLeg',
    'RightLeg',
    'LeftShin',
    'RightShin',
    'LeftFoot',
    'RightFoot',
    'LeftToeBase',
    'RightToeBase',
  ]),
});

/**
 * How far the skin is from each point's joint, metres, on a body whose hips stand 0.95 m
 * over the floor (scaled to the rig's own). The feet's are read off the rig at rest.
 */
const THICKNESS: readonly number[] = Object.freeze([
  0.1, 0.11, 0.095, 0.02, 0.05, 0.05, 0.04, 0.04, 0.03, 0.03, 0.08, 0.08, 0.055, 0.055, 0.08, 0.08,
  0.02, 0.02,
]);
/** The points the floor is put under: every one but the elbows and the hands (those are held to the floor). */
const ON_FLOOR: readonly number[] = Object.freeze([
  0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 16, 17,
]);

/** A body is still on the ground while its hips are under this share of the height they stand at when the get-up ends. */
export const GETUP_GROUND_SHARE = 0.3;
/** A body is up enough to be moved once its hips are at this share of the height they stand at when the get-up ends. */
export const GETUP_UP_SHARE = 0.85;
/** ... and both ankles are no higher than this over where they stand at rest, metres (on a body whose hips stand 0.95 m high). */
const UP_FOOT_HIGH = 0.12;

/** A take that ends in a run is handed over to the set's own run this long before its last frame, seconds. */
export const GETUP_RUN_HAND_S = 0.2;
/** A take that ends in a run is turned toward the way asked by this at most, radians (30 degrees). */
export const GETUP_RUN_TURN_MOST = (30 * Math.PI) / 180;
/** ... at this rate at most, radians a second, and only in frames no hand or foot of it is on the floor. */
export const GETUP_RUN_TURN_RADPS = 3;
/** In a take's running part the floor is under the lowest the body comes within this of a frame, seconds (a flight is not pressed down). */
const RUN_FLOOR_S = 0.2;
/** The way a running body travels is read where it goes faster than this, metres a second. */
const RUN_WAY_MPS = 1;

/** A limb's end counts as planted under this height over the floor, metres, and this speed over it, metres a second. */
const PLANT_HEIGHT = 0.09;
const PLANT_SPEED = 0.3;
/** A plant shorter than this is none; two plants this close together are one. Seconds. */
const PLANT_LEAST_S = 0.2;
const PLANT_JOIN_S = 0.1;

/** A body is lying while its trunk is under this share of upright (the sine of 40 degrees). */
const LYING_UNDER = 0.64;
/** On its back or its front while the chest faces up or down by more than this (the sine of 30 degrees). */
const FLAT_OVER = 0.5;

/**
 * What the file states of a take that ends in a run (the take's `run` block): seconds into
 * the take.
 */
export interface GetUpRunSource {
  /** The moment the hips are up (`hipsUp85`): from here he runs. */
  up: number;
  /**
   * The running touch-downs from there on, in order: when, which foot (0 left, 1 right), and
   * how fast he travels at it when the file says (`speedMps`), metres a second.
   */
  footfalls: readonly { t: number; foot: number; speed?: number }[];
  /** How fast he travels at the take's last frame, metres a second. */
  endSpeed: number;
}

/** A get-up as a motion set file states it. Times are seconds into its take. */
export interface GetUpSource {
  /** The take it is a stretch of. */
  take: string;
  style: GetUpStyle;
  /** The last moment the body lies on the floor: where a fallen body comes in. */
  lying: number;
  /** The moment it stands again: where the body is handed back. */
  standing: number;
  /** A stretch the body is off the floor (a spring's flight): its height is kept as read. */
  air?: readonly [number, number];
  /** Of a take whose style is `run`: where its running steps fall. */
  run?: GetUpRunSource;
  /**
   * The stretches the CLIP shows a hand on the floor bearing weight (`getup.hands`; 0 the
   * left hand, 1 the right): stated where the read of a pushing hand floats over the floor.
   */
  hands?: readonly { hand: number; from: number; to: number }[];
}

/** A hand or a foot planted on the floor, in frames from the clip's first. */
export interface GetUpContact {
  /** 0 left hand, 1 right hand, 2 left foot, 3 right foot. */
  readonly limb: number;
  readonly first: number;
  readonly last: number;
  /**
   * True for a plant the file states (`getup.hands`): the limb is on the floor there
   * whatever height the read has it at.
   */
  readonly stated?: boolean;
}

/** What a take that ends in a run carries besides, read on one rig: see {@link GetUpClip.run}. */
export interface GetUpRun {
  /**
   * Per frame from `first`: the body's own place in the take's own world (x, z: under its
   * hips, less where the hips stand over the character's place at rest) and the way it
   * travels (radians about +Y, 0 is +Z; while it still lies: the way it runs off).
   */
  readonly path: Float32Array;
  /** The frame (from `first`) the hips are up: from here it runs. */
  readonly up: number;
  /**
   * The running touch-downs: the frame from `first`, which foot (0 left, 1 right), how fast
   * the body travels at it (metres a second: the file's, else the take's end speed) and how
   * far over the ground it has come by it from where it lies (metres). The body can be
   * handed over to the set's own run at any of them.
   */
  readonly footfalls: readonly {
    readonly frame: number;
    readonly foot: number;
    readonly speed: number;
    readonly travel: number;
    /** How far the take can be turned toward a way asked before it is handed over at this step, radians (see `free`). */
    readonly turn: number;
  }[];
  /**
   * Per frame from `first`: 1 where the take may be turned about the vertical toward the way
   * asked: from where its hips leave the ground, in frames in which the file's foot contacts
   * have neither foot on the floor and no hand or foot is planted (a body turned while a
   * limb is on the floor drags that limb over it, or bends it against its hold). A take
   * whose file states no foot contacts: every such frame without a plant.
   */
  readonly free: Uint8Array;
  /** The frame (from `first`) the body is handed over at when nothing says sooner: {@link GETUP_RUN_HAND_S} before the last. */
  readonly hand: number;
  /** The foot that comes down at the last frame (0 left, 1 right). */
  readonly endFoot: number;
  /** Metres a second it travels at the last frame, as its file states. */
  readonly endSpeed: number;
  /** The way it runs off at its last frame, in the take's own world (radians about +Y, 0 is +Z). */
  readonly way: number;
  /** Metres over the ground from where it lies to where its last frame has it. */
  readonly travel: number;
}

/** A get-up read on one rig. */
export interface GetUpClip {
  /** The take's name. */
  readonly name: string;
  readonly style: GetUpStyle;
  /** The take's index in the set, and the first and last frame played (indices into the set's arrays). */
  readonly take: number;
  readonly first: number;
  readonly last: number;
  /** Seconds it lasts as performed. */
  readonly seconds: number;
  /** How the body lies at its first frame. */
  readonly lie: GetUpLie;
  /**
   * Per frame from `first`: {@link GETUP_POINTS} points in the take's own world (x, y over
   * the floor, z), the floor already under the body.
   */
  readonly points: Float32Array;
  /** Per frame from `first`: metres the take's height was moved by to put the floor under the body. */
  readonly lift: Float32Array;
  /** The stretches a hand or a foot is planted on the floor. */
  readonly contacts: readonly GetUpContact[];
  /** Where it stands at its last frame, in the take's own world: the hips over the ground, and the way it faces (radians about +Y, 0 faces +Z). */
  readonly endX: number;
  readonly endZ: number;
  readonly endYaw: number;
  /**
   * The frame (from `first`) the body leaves the ground at: the last at which its hips are
   * lower than {@link GETUP_GROUND_SHARE} of their height at the last frame. What comes
   * before is the part on the ground (lying, propping up, a shake of the head).
   */
  readonly rise: number;
  /**
   * The frame (from `first`) from which the body is up enough to be moved: from it to the
   * last frame the hips are at {@link GETUP_UP_SHARE} or more of their height at the last
   * frame and both feet are on the floor. The last frame when the take has no such stretch.
   */
  readonly up: number;
  /**
   * Whether its file marks a stretch the body is off the floor (`getup.air`): it springs,
   * both feet in the air. A take without the mark is taken to keep a foot on the floor.
   */
  readonly springs: boolean;
  /** Of a take that ends in a run (`style: 'run'`): its path and its running steps; else null. */
  readonly run: GetUpRun | null;
}

/** A set's get-ups, read on one rig. */
export interface GetUpSet {
  /** The set the get-ups are stretches of. */
  readonly data: MotionData;
  readonly clips: readonly GetUpClip[];
  /** How far the skin is from each point's joint on this rig, metres. */
  readonly thickness: Float32Array;
  /** Where the hips' parent stands on the rig at rest: x y z, then its rotation x y z w (rig space). */
  readonly hipsParent: Float32Array;
  /** Where the hips stand over the rig's own place at rest (x, z): what a body handed back stands over. */
  readonly restHips: Float32Array;
  /** Where the middle between the two ankles stands over the rig's own place at rest (x, z). */
  readonly restFeet: Float32Array;
  /** Get-ups left out, and why. */
  readonly refused: readonly { name: string; reason: string }[];
}

/** How a body lies, as {@link readGetUpLie} reads it. One object is reused by its caller. */
export interface GetUpLieRead {
  /** The side it lies on, or null when it does not lie (it sits, kneels or stands). */
  lie: GetUpLie | null;
  /** Which way the head points over the ground from the hips, radians about +Y (0 is +Z). */
  heading: number;
  /** How far the chest faces up (1: flat on its back, -1: flat on its front). */
  faceUp: number;
  /** How far the body's left points up (1: flat on its right side). */
  leftUp: number;
  /** How upright the trunk is (1: upright, 0: level). */
  upright: number;
}

/** How a take fits a body, as {@link fitGetUp} finds it. One object is reused by its caller. */
export interface GetUpFit {
  /** The turn about the vertical that lays the take over the body, radians, and the move after it, metres. */
  yaw: number;
  x: number;
  z: number;
  /** The pose distance: the root mean square of what is left between the points, metres. */
  distance: number;
  /** The furthest any one point is from where the take has it, metres. */
  furthest: number;
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Read the get-ups a motion set file states: every take of the part `getups` that carries
 * `getup: { lying, standing }` (seconds; `style: 'quick'` for a spring, `air: [from, to]`
 * for a stretch off the floor). A take that ends in a run says `style: 'run'` and carries,
 * beside the mark, `run: { hipsUp85, footfalls: [{ t, foot: 'left' | 'right' }], endSpeed }`;
 * `getup.hands: [{ hand: 'left' | 'right', from, to }]` states where a hand is on the floor
 * when the read floats it. One that breaks a rule is left out and said.
 *
 * @param value The file's own words (the parsed JSON, or what is kept of it once packed).
 * @returns The get-ups that can be read, and the ones refused.
 *
 * @example
 * ```ts
 * import { parseGetUpSources } from 'gameable/animation';
 *
 * const { getups, refused } = parseGetUpSources(await (await fetch(url)).json());
 * console.log(getups.map((g) => `${g.take}: ${g.style}`), refused);
 * ```
 */
export function parseGetUpSources(value: unknown): {
  getups: GetUpSource[];
  refused: { name: string; reason: string }[];
} {
  const getups: GetUpSource[] = [];
  const refused: { name: string; reason: string }[] = [];
  const takes = (value as { takes?: unknown } | null)?.takes;
  if (!Array.isArray(takes)) return { getups, refused };
  for (const [k, raw] of (takes as unknown[]).entries()) {
    const take = raw as { name?: unknown; module?: unknown; getup?: unknown } | null;
    if (!take || typeof take !== 'object' || take.module !== GETUP_MODULE) continue;
    const name = typeof take.name === 'string' && take.name ? take.name : `take ${String(k)}`;
    const mark = take.getup as Partial<GetUpSource> | null | undefined;
    if (!mark || typeof mark !== 'object') {
      refused.push({ name, reason: 'has no getup mark (lying, standing)' });
      continue;
    }
    if (!finite(mark.lying) || !finite(mark.standing) || mark.standing <= mark.lying) {
      refused.push({
        name,
        reason: 'has a getup mark without a lying and a later standing moment',
      });
      continue;
    }
    const air = mark.air as unknown;
    const flies =
      Array.isArray(air) && air.length === 2 && finite(air[0]) && finite(air[1]) && air[1] > air[0];
    // A take that ends in a run says so by its style, and states its running steps in its
    // `run` block (beside the mark): without them it cannot be handed over in step.
    let run: GetUpRunSource | null = null;
    if ((mark.style as unknown) === 'run') {
      const block = (take as { run?: unknown }).run as
        { hipsUp85?: unknown; footfalls?: unknown; endSpeed?: unknown } | null | undefined;
      const footfalls: { t: number; foot: number; speed?: number }[] = [];
      if (block && typeof block === 'object' && Array.isArray(block.footfalls))
        for (const each of block.footfalls as ({
          t?: unknown;
          foot?: unknown;
          speedMps?: unknown;
        } | null)[])
          if (each && finite(each.t) && (each.foot === 'left' || each.foot === 'right'))
            footfalls.push({
              t: each.t,
              foot: each.foot === 'left' ? 0 : 1,
              ...(finite(each.speedMps) && each.speedMps > 0 ? { speed: each.speedMps } : {}),
            });
      if (!block || footfalls.length === 0 || !finite(block.endSpeed) || block.endSpeed <= 0) {
        refused.push({
          name,
          reason: 'says it ends in a run and states no running footfall or no end speed (run)',
        });
        continue;
      }
      run = {
        up: finite(block.hipsUp85) ? block.hipsUp85 : footfalls[0].t,
        footfalls,
        endSpeed: block.endSpeed,
      };
    }
    const hands: { hand: number; from: number; to: number }[] = [];
    const statedHands = (mark as { hands?: unknown }).hands;
    if (Array.isArray(statedHands))
      for (const each of statedHands as ({ hand?: unknown; from?: unknown; to?: unknown } | null)[])
        if (
          each &&
          (each.hand === 'left' || each.hand === 'right') &&
          finite(each.from) &&
          finite(each.to) &&
          each.to > each.from
        )
          hands.push({ hand: each.hand === 'left' ? 0 : 1, from: each.from, to: each.to });
    getups.push({
      take: name,
      style: run !== null ? 'run' : mark.style === 'quick' ? 'quick' : 'ordinary',
      lying: mark.lying,
      standing: mark.standing,
      ...(flies ? { air: [air[0] as number, air[1] as number] as const } : {}),
      ...(run !== null ? { run } : {}),
      ...(hands.length > 0 ? { hands } : {}),
    });
  }
  return { getups, refused };
}

/**
 * How a body lies, from its points.
 *
 * @param points {@link GETUP_POINTS} points (x, y up, z), from `offset`.
 * @param offset Where the points start in `points`.
 * @param out Filled and returned.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { readGetUpLie, type GetUpLieRead } from 'gameable/animation';
 *
 * const read: GetUpLieRead = { lie: null, heading: 0, faceUp: 0, leftUp: 0, upright: 0 };
 * readGetUpLie(bodyPoints, 0, read);
 * console.log(read.lie ?? 'not lying', 'the head points', read.heading, 'radians from +Z');
 * ```
 */
export function readGetUpLie(
  points: ArrayLike<number>,
  offset: number,
  out: GetUpLieRead,
): GetUpLieRead {
  const at = (p: number, i: number): number => points[offset + p * 3 + i];
  // The body's left (shoulder to shoulder) and its length (hips to chest); its front is
  // square to both.
  let lx = at(P_LEFT_ARM, 0) - at(P_RIGHT_ARM, 0);
  let ly = at(P_LEFT_ARM, 1) - at(P_RIGHT_ARM, 1);
  let lz = at(P_LEFT_ARM, 2) - at(P_RIGHT_ARM, 2);
  let sx = at(P_CHEST, 0) - at(P_HIPS, 0);
  let sy = at(P_CHEST, 1) - at(P_HIPS, 1);
  let sz = at(P_CHEST, 2) - at(P_HIPS, 2);
  const l = Math.hypot(lx, ly, lz) || 1;
  const s = Math.hypot(sx, sy, sz) || 1;
  lx /= l;
  ly /= l;
  lz /= l;
  sx /= s;
  sy /= s;
  sz /= s;
  const fy = lz * sx - lx * sz;
  const f = Math.hypot(ly * sz - lz * sy, fy, lx * sy - ly * sx) || 1;
  out.faceUp = fy / f;
  out.leftUp = ly;
  out.upright = sy;
  out.heading = Math.atan2(at(P_HEAD, 0) - at(P_HIPS, 0), at(P_HEAD, 2) - at(P_HIPS, 2));
  if (Math.abs(sy) > LYING_UNDER) out.lie = null;
  else if (out.faceUp > FLAT_OVER) out.lie = 'back';
  else if (out.faceUp < -FLAT_OVER) out.lie = 'front';
  else out.lie = ly > 0 ? 'right' : 'left';
  return out;
}

/**
 * Lay a get-up's lying frame over a body: the turn about the vertical and the move over the
 * ground that bring the take's points nearest the body's, and what is left between them.
 *
 * @param clip The get-up.
 * @param body The body's {@link GETUP_POINTS} points in the world (x, y over ITS floor, z).
 * @param out Filled and returned.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { fitGetUp, type GetUpFit } from 'gameable/animation';
 *
 * const fit: GetUpFit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
 * fitGetUp(set.clips[0], bodyPoints, fit);
 * console.log('pose distance', fit.distance.toFixed(2), 'm; furthest point', fit.furthest.toFixed(2), 'm');
 * ```
 */
export function fitGetUp(clip: GetUpClip, body: ArrayLike<number>, out: GetUpFit): GetUpFit {
  const take = clip.points;
  // The middles over the ground.
  let ax = 0;
  let az = 0;
  let bx = 0;
  let bz = 0;
  for (let p = 0; p < GETUP_POINTS; p++) {
    ax += take[p * 3];
    az += take[p * 3 + 2];
    bx += body[p * 3];
    bz += body[p * 3 + 2];
  }
  ax /= GETUP_POINTS;
  az /= GETUP_POINTS;
  bx /= GETUP_POINTS;
  bz /= GETUP_POINTS;
  // The turn about the vertical that brings the take's points nearest (least squares).
  let dot = 0;
  let cross = 0;
  for (let p = 0; p < GETUP_POINTS; p++) {
    const tx = take[p * 3] - ax;
    const tz = take[p * 3 + 2] - az;
    const ux = body[p * 3] - bx;
    const uz = body[p * 3 + 2] - bz;
    dot += tx * ux + tz * uz;
    cross += tz * ux - tx * uz;
  }
  const yaw = Math.atan2(cross, dot);
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  out.yaw = yaw;
  out.x = bx - (ax * c + az * s);
  out.z = bz - (-ax * s + az * c);
  let sum = 0;
  let furthest = 0;
  for (let p = 0; p < GETUP_POINTS; p++) {
    const x = take[p * 3] * c + take[p * 3 + 2] * s + out.x;
    const z = -take[p * 3] * s + take[p * 3 + 2] * c + out.z;
    const d2 =
      (x - body[p * 3]) ** 2 +
      (take[p * 3 + 1] - body[p * 3 + 1]) ** 2 +
      (z - body[p * 3 + 2]) ** 2;
    sum += d2;
    if (d2 > furthest) furthest = d2;
  }
  out.distance = Math.sqrt(sum / GETUP_POINTS);
  out.furthest = Math.sqrt(furthest);
  return out;
}

/**
 * The get-up for a body: of the takes of the style asked that lie as the body lies, the one
 * whose lying pose is nearest; when the style asked has none, an ordinary one. None when no
 * take lies as the body does, or the nearest is further than `most`.
 *
 * @param set The set's get-ups.
 * @param body The body's {@link GETUP_POINTS} points in the world (x, y over its floor, z).
 * @param lie How the body lies ({@link readGetUpLie}).
 * @param style The style asked.
 * @param most The furthest a pose distance may be, metres.
 * @param out The chosen take's fit, filled.
 * @returns The get-up's index in `set.clips`, or -1.
 *
 * @example
 * ```ts
 * import { chooseGetUp, readGetUpLie } from 'gameable/animation';
 *
 * const read = readGetUpLie(bodyPoints, 0, { lie: null, heading: 0, faceUp: 0, leftUp: 0, upright: 0 });
 * const fit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
 * const chosen = read.lie === null ? -1 : chooseGetUp(set, bodyPoints, read.lie, 'ordinary', 0.5, fit);
 * console.log(chosen < 0 ? 'no take fits: the old rise' : set.clips[chosen].name, fit.distance);
 * ```
 */
export function chooseGetUp(
  set: GetUpSet,
  body: ArrayLike<number>,
  lie: GetUpLie,
  style: GetUpStyle,
  most: number,
  out: GetUpFit,
): number {
  let best = -1;
  let bestStyle = false;
  let bestDistance = Infinity;
  for (let k = 0; k < set.clips.length; k++) {
    const clip = set.clips[k];
    if (clip.lie !== lie) continue;
    const asked = clip.style === style;
    // (a take of another style than the one asked serves only when it is the ordinary one)
    if (!asked && clip.style !== 'ordinary') continue;
    fitGetUp(clip, body, scratchFit);
    if (scratchFit.distance > most) continue;
    if ((asked && !bestStyle) || (asked === bestStyle && scratchFit.distance < bestDistance)) {
      best = k;
      bestStyle = asked;
      bestDistance = scratchFit.distance;
      out.yaw = scratchFit.yaw;
      out.x = scratchFit.x;
      out.z = scratchFit.z;
      out.distance = scratchFit.distance;
      out.furthest = scratchFit.furthest;
    }
  }
  return best;
}
const scratchFit: GetUpFit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };

/**
 * Read a set's get-ups on one rig. Call with the rig at rest (as `buildMotionTable` is): the
 * limbs' lengths and the feet's height are read off it.
 *
 * @param data The set, read with its `getups` part.
 * @param sources The get-ups as the file states them ({@link parseGetUpSources}).
 * @param root The rig's root (the character's own frame, its origin on the floor).
 * @param names What the rig calls the joints a get-up is read by.
 * @returns The get-ups.
 * @throws {Error} When the rig lacks one of those joints.
 *
 * @example
 * ```ts
 * import { buildGetUps, parseGetUpSources, parseMotionSet } from 'gameable/animation';
 *
 * const data = parseMotionSet(json, { modules: ['getups'] });
 * const getUps = buildGetUps(data, parseGetUpSources(json).getups, rigRoot);
 * console.log(getUps.clips.map((clip) => `${clip.name}: from its ${clip.lie}, ${clip.seconds.toFixed(1)} s`));
 * ```
 */
export function buildGetUps(
  data: MotionData,
  sources: readonly GetUpSource[],
  root: Object3D,
  names: GetUpRigNames = SOMA_GETUP_RIG,
): GetUpSet {
  const refused: { name: string; reason: string }[] = [];
  const clips: GetUpClip[] = [];
  const J = data.joints.length;
  const fps = data.fps;
  root.updateWorldMatrix(true, true);

  // ---- the joints the points hang from, parents first, as the rig stands at rest
  const chain: Object3D[] = [];
  const add = (node: Object3D): number => {
    const at = chain.indexOf(node);
    if (at >= 0) return at;
    if (node.parent !== null && node.parent !== root) add(node.parent);
    chain.push(node);
    return chain.length - 1;
  };
  const pointAt: number[] = [];
  for (const name of names.points) {
    const found = root.getObjectByName(name);
    if (found === undefined || found === root)
      throw new Error(`get-up: the rig has no joint named ${name}`);
    pointAt.push(add(found));
  }
  const N = chain.length;
  const parentOf = chain.map((node) =>
    node.parent === null || node.parent === root ? -1 : chain.indexOf(node.parent),
  );
  const jointOf = chain.map((node) => data.joints.indexOf(node.name));
  const hipsAt = chain.findIndex((node) => node.name === names.hips);
  if (hipsAt < 0 || jointOf[hipsAt] < 0)
    throw new Error(`get-up: the rig or the set lacks ${names.hips}`);
  const offsets = chain.map((node) => [node.position.x, node.position.y, node.position.z]);
  const rests = chain.map((node) => [
    node.quaternion.x,
    node.quaternion.y,
    node.quaternion.z,
    node.quaternion.w,
  ]);

  // ---- the rig at rest: every point's place, the feet's height, the body's size
  const wq = new Float32Array(N * 4);
  const wp = new Float32Array(N * 3);
  const local = [0, 0, 0, 1];
  const v = [0, 0, 0];
  /**
   * Pose the chain: each joint's rotation the take's at a frame (or its rest), the hips at
   * the take's path.
   *
   * @param f The set's frame (a float), or -1 for the rig at rest.
   */
  const pose = (f: number): void => {
    const f0 = Math.floor(f);
    const f1 = Math.min(data.frames - 1, f0 + 1);
    const t = f - f0;
    for (let i = 0; i < N; i++) {
      const j = jointOf[i];
      if (f >= 0 && j >= 0)
        qnlerp(data.rotations, (f0 * J + j) * 4, data.rotations, (f1 * J + j) * 4, t, lerped, 0);
      const q = f >= 0 && j >= 0 ? lerped : rests[i];
      let px = offsets[i][0];
      let py = offsets[i][1];
      let pz = offsets[i][2];
      if (f >= 0 && i === hipsAt) {
        px = data.hips[f0 * 3] + (data.hips[f1 * 3] - data.hips[f0 * 3]) * t;
        py = data.hips[f0 * 3 + 1] + (data.hips[f1 * 3 + 1] - data.hips[f0 * 3 + 1]) * t;
        pz = data.hips[f0 * 3 + 2] + (data.hips[f1 * 3 + 2] - data.hips[f0 * 3 + 2]) * t;
      }
      const p = parentOf[i];
      if (p < 0) {
        wq[i * 4] = q[0];
        wq[i * 4 + 1] = q[1];
        wq[i * 4 + 2] = q[2];
        wq[i * 4 + 3] = q[3];
        wp[i * 3] = px;
        wp[i * 3 + 1] = py;
        wp[i * 3 + 2] = pz;
      } else {
        qmul(wq, p * 4, q, 0, local, 0);
        wq[i * 4] = local[0];
        wq[i * 4 + 1] = local[1];
        wq[i * 4 + 2] = local[2];
        wq[i * 4 + 3] = local[3];
        qrotate(wq, p * 4, px, py, pz, v, 0);
        wp[i * 3] = wp[p * 3] + v[0];
        wp[i * 3 + 1] = wp[p * 3 + 1] + v[1];
        wp[i * 3 + 2] = wp[p * 3 + 2] + v[2];
      }
    }
  };
  const lerped = new Float32Array(4);
  pose(-1);
  const restAt = (p: number, i: number): number => wp[pointAt[p] * 3 + i];
  const size = Math.max(0.2, restAt(P_HIPS, 1)) / 0.95;
  const thickness = new Float32Array(GETUP_POINTS);
  for (let p = 0; p < GETUP_POINTS; p++) thickness[p] = THICKNESS[p] * size;
  // (a foot's joints stand this high over the floor when the sole is on it)
  for (const p of [P_LEFT_FOOT, P_RIGHT_FOOT, P_LEFT_TOE, P_RIGHT_TOE])
    thickness[p] = Math.max(0.01, restAt(p, 1));
  const hipsParent = new Float32Array([0, 0, 0, 0, 0, 0, 1]);
  const hp = parentOf[hipsAt];
  if (hp >= 0) {
    hipsParent.set([wp[hp * 3], wp[hp * 3 + 1], wp[hp * 3 + 2]], 0);
    hipsParent.set([wq[hp * 4], wq[hp * 4 + 1], wq[hp * 4 + 2], wq[hp * 4 + 3]], 3);
  }
  const restHips = new Float32Array([restAt(P_HIPS, 0), restAt(P_HIPS, 2)]);
  const restFeet = new Float32Array([
    (restAt(P_LEFT_FOOT, 0) + restAt(P_RIGHT_FOOT, 0)) / 2,
    (restAt(P_LEFT_FOOT, 2) + restAt(P_RIGHT_FOOT, 2)) / 2,
  ]);

  const read: GetUpLieRead = { lie: null, heading: 0, faceUp: 0, leftUp: 0, upright: 0 };
  for (const source of sources) {
    const takeAt = data.takes.findIndex((take) => take.name === source.take);
    if (takeAt < 0) {
      refused.push({ name: source.take, reason: 'is not a take of the set as read' });
      continue;
    }
    const take = data.takes[takeAt];
    const first = Math.min(take.last, take.first + Math.max(0, Math.round(source.lying * fps)));
    const last = Math.min(take.last, take.first + Math.round(source.standing * fps));
    const n = last - first + 1;
    if (n < Math.round(0.3 * fps)) {
      refused.push({ name: source.take, reason: 'is shorter than a third of a second' });
      continue;
    }
    const points = new Float32Array(n * GETUP_POINTS * 3);
    const gap = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pose(first + i);
      let low = Infinity;
      for (let p = 0; p < GETUP_POINTS; p++) {
        const o = (i * GETUP_POINTS + p) * 3;
        points[o] = wp[pointAt[p] * 3];
        points[o + 1] = wp[pointAt[p] * 3 + 1];
        points[o + 2] = wp[pointAt[p] * 3 + 2];
      }
      for (const p of ON_FLOOR)
        low = Math.min(low, points[(i * GETUP_POINTS + p) * 3 + 1] - thickness[p]);
      gap[i] = low;
    }
    // A take that ends in a run: from where the hips are up the body is in the air between
    // its steps, and the lowest part of a body in flight is not on the floor. There the floor
    // is under the lowest the body comes within a fifth of a second (its last and its next
    // step), so a flight keeps its height.
    const runUp = source.run
      ? Math.min(n - 1, Math.max(0, Math.round(source.run.up * fps) - (first - take.first)))
      : n;
    if (runUp < n) {
      const reach = Math.max(1, Math.round(RUN_FLOOR_S * fps));
      const lowest = new Float32Array(n);
      for (let i = runUp; i < n; i++) {
        let low = Infinity;
        for (let g = Math.max(runUp, i - reach); g <= Math.min(n - 1, i + reach); g++)
          low = Math.min(low, gap[g]);
        lowest[i] = low;
      }
      for (let i = runUp; i < n; i++) gap[i] = lowest[i];
    }
    // The floor under the body: its lowest part, smoothed over a few frames; a stretch off
    // the floor keeps the height it was read at, bridged between its ends.
    const lift = new Float32Array(n);
    const airFrom = source.air
      ? Math.max(1, Math.round(source.air[0] * fps) - (first - take.first))
      : n;
    const airTo = source.air
      ? Math.min(n - 2, Math.round(source.air[1] * fps) - (first - take.first))
      : -1;
    for (let i = 0; i < n; i++) {
      let sum = 0;
      let weight = 0;
      for (let k = -2; k <= 2; k++) {
        const g = Math.min(n - 1, Math.max(0, i + k));
        // (a frame off the floor says nothing of where the floor is)
        if (g >= airFrom && g <= airTo) continue;
        const w = 3 - Math.abs(k);
        sum += gap[g] * w;
        weight += w;
      }
      lift[i] = weight > 0 ? -sum / weight : 0;
    }
    for (let i = airFrom; i <= airTo; i++)
      lift[i] =
        lift[airFrom - 1] +
        ((lift[airTo + 1] - lift[airFrom - 1]) * (i - airFrom + 1)) / (airTo - airFrom + 2);
    for (let i = 0; i < n; i++)
      for (let p = 0; p < GETUP_POINTS; p++) points[(i * GETUP_POINTS + p) * 3 + 1] += lift[i];

    readGetUpLie(points, 0, read);
    if (read.lie === null) {
      refused.push({
        name: source.take,
        reason: `does not lie at its lying moment (its trunk is ${(Math.asin(Math.min(1, Math.abs(read.upright))) * (180 / Math.PI)).toFixed(0)} degrees up)`,
      });
      continue;
    }

    // The plants: a hand or a foot low and still.
    const contacts: GetUpContact[] = [];
    const least = Math.max(2, Math.round(PLANT_LEAST_S * fps));
    const join = Math.round(PLANT_JOIN_S * fps);
    for (let limb = 0; limb < 4; limb++) {
      const p = GETUP_LIMB_POINTS[limb];
      const at = (i: number, c: number): number => points[(i * GETUP_POINTS + p) * 3 + c];
      const planted = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        const a = Math.max(0, i - 1);
        const b = Math.min(n - 1, i + 1);
        const speed =
          b > a ? (Math.hypot(at(b, 0) - at(a, 0), at(b, 2) - at(a, 2)) * fps) / (b - a) : 0;
        planted[i] = at(i, 1) - thickness[p] < PLANT_HEIGHT * size && speed < PLANT_SPEED ? 1 : 0;
      }
      let start = -1;
      const runs: number[] = [];
      for (let i = 0; i <= n; i++) {
        const on = i < n && planted[i] === 1;
        if (on && start < 0) start = i;
        else if (!on && start >= 0) {
          if (runs.length > 0 && start - runs[runs.length - 1] <= join)
            runs[runs.length - 1] = i - 1;
          else runs.push(start, i - 1);
          start = -1;
        }
      }
      for (let r = 0; r + 1 < runs.length; r += 2)
        if (runs[r + 1] - runs[r] + 1 >= least)
          contacts.push({ limb, first: runs[r], last: runs[r + 1] });
    }

    // The plants the file states (a hand the read floats where the clip has it on the floor):
    // they stand for that limb over their stretch, in place of what the read shows there.
    for (const stated of source.hands ?? []) {
      const from = Math.max(0, Math.round(stated.from * fps) - (first - take.first));
      const to = Math.min(n - 1, Math.round(stated.to * fps) - (first - take.first));
      if (to <= from) continue;
      for (let c = contacts.length - 1; c >= 0; c--)
        if (contacts[c].limb === stated.hand && contacts[c].first <= to && contacts[c].last >= from)
          contacts.splice(c, 1);
      contacts.push({ limb: stated.hand, first: from, last: to, stated: true });
    }

    // Where it stands at its end: the hips over the ground, facing square to its hip joints.
    const e = (n - 1) * GETUP_POINTS * 3;
    const hx = points[e + P_LEFT_LEG * 3] - points[e + P_RIGHT_LEG * 3];
    const hz = points[e + P_LEFT_LEG * 3 + 2] - points[e + P_RIGHT_LEG * 3 + 2];
    // Where the body leaves the ground, and from where it is up enough to be moved.
    const hipsY = (i: number): number => points[(i * GETUP_POINTS + P_HIPS) * 3 + 1];
    const hipsEnd = hipsY(n - 1);
    let rise = 0;
    for (let i = 0; i < n; i++) if (hipsY(i) < GETUP_GROUND_SHARE * hipsEnd) rise = i;
    let up = n - 1;
    for (let i = n - 1; i >= rise; i--) {
      const footHigh = Math.max(
        points[(i * GETUP_POINTS + P_LEFT_FOOT) * 3 + 1] - thickness[P_LEFT_FOOT],
        points[(i * GETUP_POINTS + P_RIGHT_FOOT) * 3 + 1] - thickness[P_RIGHT_FOOT],
      );
      if (hipsY(i) < GETUP_UP_SHARE * hipsEnd || footHigh > UP_FOOT_HIGH * size) break;
      up = i;
    }
    // A take that ends in a run: the body's own place at every frame (under its hips, facing
    // the way it travels), its running steps, and where it is handed over.
    let run: GetUpRun | null = null;
    if (source.run) {
      const hipsX = (i: number): number => points[(i * GETUP_POINTS + P_HIPS) * 3];
      const hipsZ = (i: number): number => points[(i * GETUP_POINTS + P_HIPS) * 3 + 2];
      const way = new Float32Array(n);
      let known = false;
      for (let i = n - 1; i >= 0; i--) {
        const a = Math.max(0, i - 3);
        const b = Math.min(n - 1, i + 3);
        const dx = hipsX(b) - hipsX(a);
        const dz = hipsZ(b) - hipsZ(a);
        const fast = b > a && (Math.hypot(dx, dz) * fps) / (b - a) > RUN_WAY_MPS;
        if (fast) {
          let yaw = Math.atan2(dx, dz);
          // (followed from frame to frame, never a turn right round between two)
          if (known) {
            while (yaw - way[i + 1] > Math.PI) yaw -= 2 * Math.PI;
            while (yaw - way[i + 1] < -Math.PI) yaw += 2 * Math.PI;
          }
          way[i] = yaw;
          known = true;
        } else way[i] = known ? way[i + 1] : Math.atan2(-hz, hx);
      }
      const path = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        // (the way, evened over five frames: a hip swings a little with every step)
        let yaw = 0;
        for (let k = -2; k <= 2; k++) yaw += way[Math.min(n - 1, Math.max(0, i + k))];
        yaw /= 5;
        const c = Math.cos(yaw);
        const s = Math.sin(yaw);
        path[i * 3] = hipsX(i) - (restHips[0] * c + restHips[1] * s);
        path[i * 3 + 1] = hipsZ(i) - (-restHips[0] * s + restHips[1] * c);
        path[i * 3 + 2] = yaw;
      }
      const endSpeed = source.run.endSpeed;
      // Where it may be turned: no foot on the floor by the file's contacts, no plant.
      const free = new Uint8Array(n);
      let stated = false;
      for (let i = 0; i < n && !stated; i++)
        stated = data.contacts[(first + i) * 2] > 0 || data.contacts[(first + i) * 2 + 1] > 0;
      const lead = Math.round(0.1 * fps);
      for (let i = rise; i < n; i++) {
        let on = false;
        if (stated)
          on = data.contacts[(first + i) * 2] >= 0.5 || data.contacts[(first + i) * 2 + 1] >= 0.5;
        for (const contact of contacts)
          if (i >= contact.first - lead && i <= contact.last) on = true;
        free[i] = on ? 0 : 1;
      }
      const handFrames = Math.round(GETUP_RUN_HAND_S * fps);
      const footfalls = source.run.footfalls
        .map((each) => {
          const frame = Math.round(each.t * fps) - (first - take.first);
          const at = Math.min(n - 1, Math.max(0, frame));
          let freeFrames = 0;
          for (let i = rise; i < at - handFrames; i++) freeFrames += free[i];
          return {
            frame,
            foot: each.foot,
            speed: each.speed ?? endSpeed,
            travel: Math.hypot(path[at * 3] - path[0], path[at * 3 + 1] - path[1]),
            turn: Math.min(GETUP_RUN_TURN_MOST, (freeFrames / fps) * GETUP_RUN_TURN_RADPS),
          };
        })
        .filter((each) => each.frame >= 0 && each.frame <= n - 1);
      // (none stated inside the stretch played: its last frame is its running step)
      if (footfalls.length === 0)
        footfalls.push({
          frame: n - 1,
          foot: 1,
          speed: endSpeed,
          travel: Math.hypot(path[(n - 1) * 3] - path[0], path[(n - 1) * 3 + 1] - path[1]),
          turn: 0,
        });
      const hand = Math.max(1, n - 1 - Math.round(GETUP_RUN_HAND_S * fps));
      run = {
        path,
        up: Math.min(hand - 1, Math.max(rise, runUp)),
        footfalls,
        free,
        hand,
        endFoot: footfalls.length > 0 ? footfalls[footfalls.length - 1].foot : 1,
        endSpeed: source.run.endSpeed,
        way: path[(n - 1) * 3 + 2],
        travel: Math.hypot(path[(n - 1) * 3] - path[0], path[(n - 1) * 3 + 1] - path[1]),
      };
      // (it can be moved, and its game told so, from where its hips are up)
      up = run.up;
    }
    clips.push({
      name: take.name,
      style: source.style,
      take: takeAt,
      first,
      last,
      seconds: (n - 1) / fps,
      lie: read.lie,
      points,
      lift,
      contacts,
      endX: points[e + P_HIPS * 3],
      endZ: points[e + P_HIPS * 3 + 2],
      endYaw: Math.atan2(-hz, hx),
      rise,
      up,
      springs: source.air !== undefined,
      run,
    });
  }
  return { data, clips, thickness, hipsParent, restHips, restFeet, refused };
}
