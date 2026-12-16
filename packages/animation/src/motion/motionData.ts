/**
 * motionData — whole takes of a performer, and the table a character matches them by.
 *
 * A take is a continuous recording: standing, moving off, a gait, a turn, slowing, a stop.
 * Nothing is cut into loops or transitions; the takes' own ins and outs are the transitions.
 * A **motion set** (`soma-motion`) is a named list of takes on one skeleton. Two steps turn
 * it into something a character can play:
 *
 * 1. {@link parseMotionSet} validates the file once and packs every take's rotations and
 *    hips' path into typed arrays, shared by every character that plays the set.
 * 2. {@link buildMotionTable} reads the takes on ONE rig's proportions: where the character
 *    is and which way it faces at each frame (its *root*: the hips over the ground, the sway
 *    of a stride smoothed out), the hips against that root, each foot's place and speed,
 *    which feet are on the ground and which of those are planted (a foot stepping out over
 *    the ground is on it and is not one to hold), the floor under each stance (a capture
 *    can drift off the floor: the hips are set over the floor per stance; by the middle of
 *    the planted feet in a walk and a stand, by the lowest the sole goes in a run, whose
 *    foot is pitched heel up all through its stance), and, per frame, the **features** a
 *    search compares: where the root will be and face in a third, two thirds and one
 *    second, both feet's places and speeds against the root, the hips' speed. Normalised
 *    and weighted.
 *
 * Everything is built at load; playing a set allocates nothing.
 */
import { type Object3D, Vector3 } from 'three/webgpu';

import {
  GAIT_RUN,
  GAIT_SPRINT,
  GAIT_STAND,
  GAIT_WALK,
  MOTION_SERVES,
  MOTION_SPRINT_MODULE,
  readMotionGaits,
  readMotionStarts,
  type MotionStarts,
  type MotionGaits,
} from './gait';
import { qmul, qnlerp, qrotate, wrapAngle } from './quat';

/** One take of a motion set file. */
export interface MotionTakeSource {
  /** The take's name. */
  name: string;
  /** Frames a second. */
  fps: number;
  /** How many frames. */
  frames: number;
  /** Per joint name: parent-local rotations, x y z w per frame. */
  bones: Record<string, ArrayLike<number>>;
  /** The hips' path in the take's own world, x y z per frame, metres. */
  root: ArrayLike<number>;
  /**
   * When each foot is on the ground, when the reading has it: one value per frame, 1 down
   * and 0 up, or the share of the frame it is down (a reading made at a higher frame rate
   * than the take is stored at says where between two frames a foot lands and lifts).
   */
  contacts?: { left: ArrayLike<number>; right: ArrayLike<number> } | null;
  /**
   * Where a foot the contacts say is on the ground is MOVING over it, when the reading says:
   * one value per frame, 1 where it moves (a pivot, a shuffle, a step out, a landing still
   * gliding in), 0 where it rests. With {@link MotionTakeSource.footSpeedMps} it is what
   * tells a planted foot from one that is only on the ground; a take without them is read
   * for that off its own joints.
   */
  pivot?: { left: ArrayLike<number>; right: ArrayLike<number> } | null;
  /** Each foot's speed over the ground as the reading measured it, metres a second, one value per frame. */
  footSpeedMps?: { left: ArrayLike<number>; right: ArrayLike<number> } | null;
  /** What the take holds, in plain words (`run`, `stop`, `turn`), for a debug view. */
  tags?: readonly string[];
  /**
   * Play the take's MOVING stretches this much faster than they were read (1.6: a walk
   * performed at half pace, brought to a natural cadence; between 0.25 and 4). Where the
   * take stands it is played as read (its standing second stays a second, its shift of
   * weight keeps its own time), and the factor eases in as the body gets going: none under
   * a quarter of the take's top speed, full from two thirds of it. Applied once, when the
   * set is packed: the take is resampled
   * at the set's frame rate, so its speeds, its contacts and everything read from them are
   * the retimed take's. Its step length stays what was performed. The studio writes it as
   * `{ factor, applied }`: `applied: true` says the take's frames are already at that pace,
   * and nothing more is done.
   */
  retime?: number | { factor: number; applied?: boolean };
  /**
   * The part of the set the take belongs to (`idle`, `walk`, `run`, `blend`, `actions`,
   * `sprint`), when the file says. A take of the `sprint` part is the sprint gait's: nothing
   * else says so (see `GAIT_SPRINT`).
   */
  module?: string;
  /**
   * The set's own word that this take is a fallback (slow, retimed or off its gait's pace):
   * its frames answer a request only when no other take's do about as well.
   */
  fallback?: boolean;
  /**
   * `false`: the take is NOT counted in the set's comparison numbers (each feature's mean
   * and spread, by which a search weighs one frame against another: {@link MotionTable.mean},
   * {@link MotionTable.scale}). Those numbers are measured on the character's own body over
   * every frame a search can land on, so a take added to a set moves them a little and with
   * them the choice among the takes that were already there. A take that says
   * `counted: false` is weighed by the numbers of the takes that are counted, and leaves them
   * exactly as they were: a set grows by such a take without any earlier choice changing
   * for that reason. It is chosen like any other take. Absent or `true`: counted, as ever.
   * (The takes of a `sprint` part are never counted: see `buildMotionTable`.)
   */
  counted?: boolean;
  /**
   * The style of the stop this take is: `'gradual'` (the body slows and stands upright) or
   * `'hard'` (it brakes). A take that states one is a stop of that style and NOTHING ELSE: it
   * answers only a body in motion asked to stand in that style
   * ({@link MotionLayer.stopStyle}), from the frames of its own slow-down. No walk, no run,
   * no standing and no start ever lands on it, it is left out of the set's comparison
   * numbers as a take that says `counted: false` is, and it sets no pace of any gait: with
   * no such stop asked, the set plays exactly as it does without the take. Any other word,
   * or none: an ordinary take.
   */
  stopStyle?: string;
  /**
   * The set's own word on the pace the take was performed at. `asPerformed: false` says the
   * take is never played at that pace (it serves only as retimed); `true`, or nothing, that
   * a take with a stated `retime` may be: a slow pace asked for is then answered with the
   * slow walk that was performed ({@link MotionStretch.performed}). Whatever else the
   * object holds (the performed speed, cadence and step, a band's name such as `sprint` or
   * `fast`) is for people: the engine measures those itself on the character's body, and
   * tells a sprint by the take's part alone (`module`).
   */
  performed?: { asPerformed?: boolean } | null;
  /**
   * What the studio measured of the take's travel against its feet's. With `applied: true`
   * the take's path was already brought to what its feet carry, and the engine's own guard
   * against a body that travels further than its feet step stands down for this take;
   * otherwise the path is as read, and the guard does its own measuring.
   */
  travelOverFeet?: { applied?: boolean } | null;
  /** What the take is, when the file says (`locomotion`, `turn`). */
  kind?: string;
  /** The pace the take was performed at, where a set has a move at more than one (`easy`, `quick`). */
  pace?: string;
  /**
   * The turns on the spot of a take the file calls `kind: 'turn'`: each from its last
   * standing frame before the turn to its first standing frame after it (frames into the
   * take, as stored), with the pace it was performed at (`easy` or `quick`; the take's own
   * `pace` when a turn does not say). A turn so marked is a turn on the spot and nothing
   * else: see {@link MotionTable.turns}. A list that states no pace is read as a note (an
   * older file's), and the take is read off its joints like any other.
   */
  turns?: readonly { from: number; to: number; turnDeg?: number; pace?: string }[];
  /**
   * A quick start that turns, as the studio states one: the take stands, then moves off
   * turning the body by `turnDeg` (the way it travels after against its facing in the stand,
   * degrees, his left positive); `from` is its last standing frame, `made` the frame by
   * which the turn is nearly made and `to` the first frame at nine tenths of the pace it
   * reaches (frames into the take, as stored). The engine reads every move-off off the take
   * itself ({@link MotionTable.starts}) and checks this against what it read; a start so
   * stated, and borne out, is chosen by the angle asked (a walk sent to a spot, and a
   * standing body asked a velocity). Anything else in the block is the studio's own.
   *
   * The same statement (its `turnDeg` and `from`, as {@link MotionTake.turnStart} keeps
   * them; the set's word alone, borne out or not) says of a take of the `run` part that it
   * is a start and no pace of the run: none of its level frames is counted among the speeds
   * and steps a band is read from. In any other part it does not change what is counted.
   */
  turnStart?: { turnDeg?: number; from?: number; made?: number; to?: number } | null;
  /**
   * The set says this take is a turn made UNDER WAY at a run, as performed: he runs in,
   * turns his way round over some steps without stopping and runs out. `turnDeg` is what the
   * path turns in all (degrees, his left positive) and `steps` every landing of a foot in
   * order: the `foot` (`'left'` or `'right'`), its `frame` (into the take, as stored) and how
   * far the path has turned by then (`pathTurnedSoFarDeg`). The take's first and last
   * landing are where it joins a run. A take that states it is that turn and nothing else:
   * it is in no search (no plain run ever plays its running steps), holds no steady
   * stretch, sets no pace and is weighed as a take that says `counted: false` is, so a set
   * reads the same with it. It is played only when a walk sent to a spot enters it
   * ({@link MotionLayer.turnUnderWay}). Anything else in the block is the studio's own.
   */
  turnUnderWay?: {
    turnDeg?: number;
    steps?: ({ foot?: string; frame?: number; pathTurnedSoFarDeg?: number } | null)[];
  } | null;
}

/** What {@link parseMotionSet} keeps of a file. */
export interface MotionParseOptions {
  /**
   * The parts of the set to keep, by the takes' `module`: a character that only walks keeps
   * `['idle', 'walk']`, one that only runs `['idle', 'run']`, one that does both adds
   * `'blend'` (the takes that go from one to the other), one that sprints `'sprint'`. Absent:
   * every part but `actions` (takes with an object in them are not for getting about). A
   * take that names no module is always kept.
   */
  modules?: readonly string[];
  /**
   * The most a take may have to be played faster than it was read (its stated `retime`) to
   * be kept. Default 1.6: a walk performed at under about 60 % of a natural pace is left
   * out and listed in `refused`, because playing it faster brings its cadence up but leaves
   * its steps as short as they were performed.
   */
  maxRetime?: number;
}

/** A motion set file (`soma-motion`). */
export interface MotionSetSource {
  format: 'soma-motion';
  version: 1;
  /** The set's name: what a game picks it by (`set.id` stands in when the file has no `name`). */
  name?: string;
  /** The kind of game it is for (`third-person`, `shooter` ...), when it says (else `set.template`). */
  kind?: string;
  /** The studio's own naming of the set. */
  set?: { id?: string; template?: string };
  takes: MotionTakeSource[];
}

/**
 * How a body in motion comes to a stand, where its set has stops that state a style
 * ({@link MotionTakeSource.stopStyle}): `'gradual'`, it slows and stands upright; `'hard'`,
 * it brakes.
 */
export type MotionStopStyle = 'gradual' | 'hard';

/**
 * The stop styles by their code in {@link MotionTable.stopStyle}: 0 is a take that states
 * none, 1 `'gradual'`, 2 `'hard'`.
 */
export const MOTION_STOP_STYLES: readonly ('' | MotionStopStyle)[] = Object.freeze([
  '',
  'gradual',
  'hard',
]);

/**
 * A stop that states a style is entered BEFORE ITS BRAKE: at a frame where its take still
 * goes at this share or more of the fastest it goes (its run-in). Entered later, a body is
 * dropped into the middle of a brake it did not begin: its feet are wherever its own stride
 * had them, not where the braking steps put them.
 */
export const MOTION_STOP_ENTRY = 0.85;
/**
 * A stop that states a style was performed at one pace and answers a range of them: its
 * take is played this much slower than performed at most, for a body that comes slower
 * (see `STOP_RATE_MOST` in the layer for a faster one). A run whose steady pace is under
 * this share of the style's run-in is answered by the takes that state no style
 * (`motionStopStyleAnswers`: the one place the bound is compared, for the layer and
 * for a walk sent to a spot alike).
 */
export const MOTION_STOP_RATE_LEAST = 0.75;

/** One take inside {@link MotionData}. */
export interface MotionTake {
  readonly name: string;
  /** Its first frame in the set's arrays. */
  readonly first: number;
  /** Its last frame (inclusive). */
  readonly last: number;
  readonly tags: readonly string[];
  /** Whether its file stated the feet's contacts. */
  readonly statedContacts: boolean;
  /**
   * Whether its file stated, per foot and frame, where a foot on the ground moves over it
   * and how fast (`pivot` and `footSpeedMps`, both): see {@link MotionData.pivot}.
   */
  readonly statedPivot?: boolean;
  /** Whether its file says its travel was already brought to what its feet carry. */
  readonly travelOverFeet: boolean;
  /** How much faster than it was read the take is played (1: as read). */
  readonly retime: number;
  /** The part of the set the file says it belongs to (`''` when it does not say). */
  readonly module: string;
  /** Whether the set marks the take as a fallback. */
  readonly fallback: boolean;
  /**
   * False when the set says the take is not counted in its comparison numbers
   * ({@link MotionTakeSource.counted}); absent: counted.
   */
  readonly counted?: boolean;
  /** The style of stop the set says the take is ({@link MotionTakeSource.stopStyle}); absent: an ordinary take. */
  readonly stopStyle?: MotionStopStyle;
  /**
   * The turns on the spot the file marks in it ({@link MotionTakeSource.turns}): from and
   * to as frames of the set's arrays, and whether it was performed quick. Absent or empty:
   * none.
   */
  readonly turns?: readonly {
    readonly from: number;
    readonly to: number;
    readonly quick: boolean;
  }[];
  /**
   * False when the set says the take is never played at the pace it was performed at
   * (`performed.asPerformed: false`); absent or true, a retimed take may be.
   */
  readonly asPerformed?: boolean;
  /**
   * The quick start that turns the file states in it ({@link MotionTakeSource.turnStart}):
   * the turn in radians (left positive) and its last standing frame, as a frame of the
   * set's arrays. Absent: none stated.
   */
  readonly turnStart?: { readonly turn: number; readonly from: number };
  /**
   * The turn under way at a run the file states in it ({@link MotionTakeSource.turnUnderWay}):
   * what its path turns in all (radians, left positive) and every landing in order: the
   * frame in the set's arrays, the foot (0 the left, 1 the right) and how far the path has
   * turned by then (radians). At least three landings. Absent: none stated.
   */
  readonly turnUnderWay?: {
    readonly turn: number;
    readonly steps: readonly {
      readonly frame: number;
      readonly foot: number;
      readonly turned: number;
    }[];
  };
}

/**
 * A turn on the spot a set marks: a stretch of a take that begins standing, turns the body
 * round by stepping and ends standing.
 */
export interface MotionSpotTurn {
  /** The take's index. */
  readonly take: number;
  /** Its first frame (the last standing frame before the turn) and the frame it ends on (the first standing frame after), in the set's arrays. */
  readonly from: number;
  readonly to: number;
  /** How far it turns the body in all, radians (left positive): the take's own root turn over it on this rig. */
  readonly turn: number;
  /** Whether it was performed quick (else easy). */
  readonly quick: boolean;
  /** Seconds from `from` to `to`. */
  readonly seconds: number;
}

/** A motion set, packed: shared by every character that plays it. */
export interface MotionData {
  readonly name: string;
  readonly kind: string;
  readonly fps: number;
  /** The joints the takes move, in the order of {@link MotionData.rotations}. */
  readonly joints: readonly string[];
  /** Frames in all. */
  readonly frames: number;
  readonly takes: readonly MotionTake[];
  /** Per frame, the index of its take. */
  readonly takeOf: Uint16Array;
  /** `frames x joints x 4`: parent-local rotations as the takes state them. */
  readonly rotations: Float32Array;
  /** `frames x 3`: the hips' path in each take's own world. */
  readonly hips: Float32Array;
  /** `frames x 2`: the feet's contacts the files state (left, right), 0 to 1; zeros where none is stated. */
  readonly contacts: Float32Array;
  /**
   * `frames x 2`: where the files state a foot on the ground is moving over it (left,
   * right), 0 to 1; zeros where a take does not say ({@link MotionTake.statedPivot}).
   */
  readonly pivot?: Float32Array;
  /**
   * `frames x 2`: each foot's speed over the ground as the files state it (left, right),
   * metres a second, at the pace the take is played; zeros where a take does not say.
   */
  readonly footSpeed?: Float32Array;
  /**
   * `frames`: how many frames of the take as it was PERFORMED each frame stands for: 1 where
   * it is as read, the take's stated `retime` where it moves (1.26 on the walking frames of a
   * take the set plays 1.26 times faster than it was performed), whether the factor was
   * applied here or already in the file (`applied: true`). A steady stretch played that much
   * slower goes as the performer did: its own slow walk ({@link MotionStretch.performed}).
   * Absent when no take is retimed.
   */
  readonly retimed?: Float32Array;
  /**
   * The takes the set plays faster than they were performed, AS THE FILE STORES THEM (as
   * performed), for playing one at its own pace: `rotations` is those takes' frames as read
   * (`n x joints x 4`, one take after another), and `at` says, per frame of the set, which of
   * them it stands for (a frame and a fraction; -1 for a frame of a take that was not
   * resampled, of the running part, or that the set says is never played as performed). A slow walk played from
   * these is the performance itself, frame for frame, not the sped-up copy played slowly.
   * Absent when the set has no such take.
   */
  readonly asRead?: { readonly rotations: Float32Array; readonly at: Float32Array };
  /** Takes left out, and why. */
  readonly refused: readonly { name: string; reason: string }[];
  /** The parts of the set kept (the takes' `module`s, in the order met). */
  readonly modules: readonly string[];
}

const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Validate and pack a motion set file. A take that breaks a rule is left out and said,
 * never the whole file.
 *
 * @param value The parsed JSON.
 * @param options Which parts of the set to keep.
 * @returns The packed set.
 * @throws {Error} When the file is not a `soma-motion` file, or no take can be read.
 *
 * @example
 * ```ts
 * import { parseMotionSet } from 'gameable/animation';
 *
 * const json = await (await fetch('/motion/third-person.motion.json')).json();
 * const data = parseMotionSet(json);
 * console.log(data.name, data.takes.length, data.frames, data.modules);
 * // a presenter who only walks: the standing and the walking, nothing else in memory
 * const walking = parseMotionSet(json, { modules: ['idle', 'walk'] });
 * ```
 */
export function parseMotionSet(value: unknown, options: MotionParseOptions = {}): MotionData {
  const d = value as Partial<MotionSetSource> | null;
  if (!d || typeof d !== 'object' || d.format !== 'soma-motion' || !Array.isArray(d.takes))
    throw new Error('motion: not a soma-motion file');
  const refused: { name: string; reason: string }[] = [];
  const kept: MotionTakeSource[] = [];
  let joints: string[] | null = null;
  let fps = 0;
  // The file is untrusted: a take is whatever the JSON holds until it has passed every rule.
  for (const [k, raw] of (d.takes as unknown[]).entries()) {
    const take = raw as Partial<MotionTakeSource> | null;
    const name = typeof take?.name === 'string' && take.name ? take.name : `take ${String(k)}`;
    // (a part of the set that was not asked for is not a fault: it is simply not kept)
    const part = typeof take?.module === 'string' ? take.module : '';
    if (part !== '' && (options.modules ? !options.modules.includes(part) : part === 'actions'))
      continue;
    try {
      if (!take || typeof take !== 'object') throw new Error('is not an object');
      if (!finite(take.fps) || take.fps <= 0) throw new Error('has no frame rate');
      const frames = take.frames;
      if (frames === undefined || !Number.isSafeInteger(frames) || frames < 4)
        throw new Error('has fewer than four frames');
      if (!take.bones || typeof take.bones !== 'object') throw new Error('has no bones');
      const names = Object.keys(take.bones);
      if (joints === null) {
        joints = names;
        fps = take.fps;
      } else {
        if (take.fps !== fps)
          throw new Error(`runs at ${String(take.fps)} frames a second, the set at ${String(fps)}`);
        for (const joint of joints)
          if (!(joint in take.bones))
            throw new Error(`does not move ${joint}, as the set's first take does`);
      }
      for (const joint of joints)
        if (take.bones[joint].length !== frames * 4)
          throw new Error(`has a ${joint} track that is not 4 x ${String(frames)} numbers`);
      if (!take.root || take.root.length !== frames * 3)
        throw new Error(`has a root track that is not 3 x ${String(frames)} numbers`);
      if (take.contacts)
        for (const side of ['left', 'right'] as const)
          if (take.contacts[side].length !== frames)
            throw new Error(`has ${side} contacts that are not ${String(frames)} values`);
      if (take.retime !== undefined) {
        const stated: unknown = take.retime;
        const factor =
          stated !== null && typeof stated === 'object'
            ? (stated as { factor?: unknown }).factor
            : stated;
        if (!(finite(factor) && factor >= 0.25 && factor <= 4))
          throw new Error('has a retime that is not a number between 0.25 and 4');
        const applied =
          stated !== null &&
          typeof stated === 'object' &&
          (stated as { applied?: unknown }).applied === true;
        if (!applied && factor > (options.maxRetime ?? 1.6))
          throw new Error(
            `was performed too slowly to keep (it would have to be played ${factor.toFixed(2)} times faster)`,
          );
      }
      kept.push({ ...(take as MotionTakeSource), name });
    } catch (error) {
      if (joints !== null && kept.length === 0) joints = null;
      refused.push({ name, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  if (joints === null || kept.length === 0)
    throw new Error('motion: the file has no take that can be read');
  const J = joints.length;
  // A retimed take is resampled at the set's frame rate: each of its frames is the take as
  // read a little further on than the last, by 1 where it stands (under a quarter of its
  // top speed) and by `retime` where it moves at two thirds of its top speed or more.
  const retimeOf = (take: MotionTakeSource): number =>
    take.retime === undefined
      ? 1
      : typeof take.retime === 'number'
        ? take.retime
        : take.retime.applied === true
          ? 1
          : take.retime.factor;
  const readAt: (Float32Array | null)[] = kept.map((take) => {
    const rate = retimeOf(take);
    if (rate === 1) return null;
    const n = take.frames;
    // (the body's speed over a second and a half: the pace of its walking, not the rise and
    // fall within one stride, which a retime that followed it would exaggerate)
    const reach = Math.max(1, Math.round(take.fps * 0.75));
    const speed = new Float32Array(n);
    let top = 0;
    for (let f = 0; f < n; f++) {
      const a = Math.max(0, f - reach);
      const b = Math.min(n - 1, f + reach);
      speed[f] =
        (Math.hypot(
          take.root[b * 3] - take.root[a * 3],
          take.root[b * 3 + 2] - take.root[a * 3 + 2],
        ) *
          take.fps) /
        Math.max(1, b - a);
      top = Math.max(top, speed[f]);
    }
    const at: number[] = [];
    let s = 0;
    while (s <= n - 1) {
      at.push(s);
      const f = Math.floor(s);
      const here = speed[f] + (speed[Math.min(n - 1, f + 1)] - speed[f]) * (s - f);
      const moving =
        top > 1e-6 ? Math.min(1, Math.max(0, (here - 0.25 * top) / ((2 / 3 - 0.25) * top))) : 0;
      // (eased: no sudden change of pace as the body gets going)
      s += 1 + (rate - 1) * moving * moving * (3 - 2 * moving);
    }
    while (at.length < 4) at.push(n - 1);
    return Float32Array.from(at);
  });
  const framesOf = (k: number): number => readAt[k]?.length ?? kept[k].frames;
  let total = 0;
  for (let k = 0; k < kept.length; k++) total += framesOf(k);
  // The takes resampled above, kept as read too (see `MotionData.asRead`): all but the
  // running and sprinting parts' (only a walk is played at its performed pace) and those the
  // set says are never played so.
  const twice = (k: number): boolean =>
    readAt[k] !== null &&
    kept[k].performed?.asPerformed !== false &&
    kept[k].module !== 'run' &&
    kept[k].module !== MOTION_SPRINT_MODULE;
  let asReadFrames = 0;
  for (let k = 0; k < kept.length; k++) if (twice(k)) asReadFrames += kept[k].frames;
  const asRead =
    asReadFrames === 0
      ? undefined
      : { rotations: new Float32Array(asReadFrames * J * 4), at: new Float32Array(total).fill(-1) };
  if (asRead !== undefined)
    for (let k = 0, at = 0, first = 0; k < kept.length; at += framesOf(k), k++) {
      const take = kept[k];
      const read = readAt[k];
      if (read === null || !twice(k)) continue;
      for (let f = 0; f < take.frames; f++)
        for (let j = 0; j < J; j++) {
          const track = take.bones[joints[j]];
          qnlerp(track, f * 4, track, f * 4, 0, asRead.rotations, ((first + f) * J + j) * 4);
        }
      for (let f = 0; f < read.length; f++)
        asRead.at[at + f] = first + Math.min(take.frames - 1, read[f]);
      first += take.frames;
    }
  // How much faster than performed each frame goes (see `MotionData.retimed`): the step of
  // the resampling above, or, for a take whose file says the factor is already in its
  // frames, the same easing read off those frames (none where it stands, whole where it
  // moves at two thirds of its top speed or more).
  let retimed: Float32Array | undefined;
  for (let k = 0, at = 0; k < kept.length; at += framesOf(k), k++) {
    const take = kept[k];
    const read = readAt[k];
    const F = framesOf(k);
    const stated = typeof take.retime === 'object' ? take.retime.factor : 1;
    if (read === null && stated === 1) continue;
    retimed ??= new Float32Array(total).fill(1);
    if (read !== null) {
      for (let f = 0; f < F; f++)
        retimed[at + f] = read[Math.min(F - 1, f + 1)] - read[Math.min(F - 1, f + 1) - 1];
      continue;
    }
    const reach = Math.max(1, Math.round(take.fps * 0.75));
    let top = 0;
    for (let pass = 0; pass < 2; pass++)
      for (let f = 0; f < F; f++) {
        const a = Math.max(0, f - reach);
        const b = Math.min(F - 1, f + reach);
        const speed =
          (Math.hypot(
            take.root[b * 3] - take.root[a * 3],
            take.root[b * 3 + 2] - take.root[a * 3 + 2],
          ) *
            take.fps) /
          Math.max(1, b - a);
        if (pass === 0) top = Math.max(top, speed);
        else {
          const moving =
            top > 1e-6
              ? Math.min(1, Math.max(0, (speed - 0.25 * top) / ((2 / 3 - 0.25) * top)))
              : 0;
          retimed[at + f] = 1 + (stated - 1) * moving * moving * (3 - 2 * moving);
        }
      }
  }
  const rotations = new Float32Array(total * J * 4);
  const hips = new Float32Array(total * 3);
  const contacts = new Float32Array(total * 2);
  const pivot = new Float32Array(total * 2);
  const footSpeed = new Float32Array(total * 2);
  const takeOf = new Uint16Array(total);
  const takes: MotionTake[] = [];
  let at = 0;
  for (const [t, take] of kept.entries()) {
    const F = framesOf(t);
    const rate = retimeOf(take);
    const lastRead = take.frames - 1;
    const read = readAt[t];
    // The reading's own word on the feet that move over the ground: used only when it is
    // whole (both tracks, both feet, a value per frame); else the table reads the joints.
    const sides = (
      group: { left: ArrayLike<number>; right: ArrayLike<number> } | null | undefined,
    ): boolean =>
      group !== null &&
      group !== undefined &&
      typeof group === 'object' &&
      typeof group.left === 'object' &&
      typeof group.right === 'object' &&
      group.left.length === take.frames &&
      group.right.length === take.frames;
    const statedPivot = Boolean(take.contacts) && sides(take.pivot) && sides(take.footSpeedMps);
    for (let f = 0; f < F; f++) {
      const s = read === null ? f : Math.min(lastRead, read[f]);
      const f0 = Math.floor(s);
      const f1 = Math.min(lastRead, f0 + 1);
      const u = s - f0;
      for (let j = 0; j < J; j++) {
        const track = take.bones[joints[j]];
        // (normalised: a file's rotation can be a little off unit length)
        qnlerp(track, f0 * 4, track, f1 * 4, u, rotations, ((at + f) * J + j) * 4);
      }
      for (let i = 0; i < 3; i++)
        hips[(at + f) * 3 + i] =
          take.root[f0 * 3 + i] + (take.root[f1 * 3 + i] - take.root[f0 * 3 + i]) * u;
      if (take.contacts) {
        const { left, right } = take.contacts;
        const l = (left[f0] || 0) + ((left[f1] || 0) - (left[f0] || 0)) * u;
        const r = (right[f0] || 0) + ((right[f1] || 0) - (right[f0] || 0)) * u;
        contacts[(at + f) * 2] = Math.min(1, Math.max(0, l));
        contacts[(at + f) * 2 + 1] = Math.min(1, Math.max(0, r));
      }
      if (statedPivot && take.pivot && take.footSpeedMps) {
        // (a retimed take's feet go as much faster as it is played there)
        const pace =
          read === null
            ? 1
            : Math.min(lastRead, read[Math.min(F - 1, f + 1)]) -
              Math.min(lastRead, read[Math.min(F - 1, f + 1) - 1]);
        for (const [k, side] of (['left', 'right'] as const).entries()) {
          const moves = take.pivot[side];
          const speed = take.footSpeedMps[side];
          const m = (moves[f0] || 0) + ((moves[f1] || 0) - (moves[f0] || 0)) * u;
          const v = (speed[f0] || 0) + ((speed[f1] || 0) - (speed[f0] || 0)) * u;
          pivot[(at + f) * 2 + k] = Math.min(1, Math.max(0, m));
          footSpeed[(at + f) * 2 + k] = Math.max(0, v) * Math.max(0, pace);
        }
      }
    }
    takeOf.fill(t, at, at + F);
    // The turns on the spot the file marks, when it says the pace of each (the agreed
    // form): from and to in the set's frames (a retimed take's frames have moved).
    const turns: { from: number; to: number; quick: boolean }[] = [];
    if (take.kind === 'turn' && Array.isArray(take.turns)) {
      const packed = (frame: number): number => {
        if (read === null) return frame;
        let f = 0;
        while (f < F - 1 && read[f] < frame) f += 1;
        return f;
      };
      for (const stated of take.turns as readonly unknown[]) {
        const mark = stated as { from?: unknown; to?: unknown; pace?: unknown } | null;
        if (mark === null || typeof mark !== 'object') continue;
        const pace = typeof mark.pace === 'string' ? mark.pace : take.pace;
        if (pace !== 'easy' && pace !== 'quick') continue;
        const { from, to } = mark;
        if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) continue;
        if ((from as number) < 0 || (to as number) > lastRead) continue;
        const first = packed(from as number);
        const end = packed(to as number);
        if (end - first < 2) continue;
        turns.push({ from: at + first, to: at + end, quick: pace === 'quick' });
      }
    }
    // The quick start that turns the file states, when it says the turn and where it stands
    // last (a retimed take's frames have moved).
    let turnStart: { turn: number; from: number } | undefined;
    const stated = take.turnStart;
    if (
      stated !== undefined &&
      stated !== null &&
      typeof stated === 'object' &&
      typeof stated.turnDeg === 'number' &&
      Number.isFinite(stated.turnDeg) &&
      Number.isSafeInteger(stated.from) &&
      (stated.from as number) >= 0 &&
      (stated.from as number) <= lastRead
    ) {
      let f = stated.from as number;
      if (read !== null) {
        f = 0;
        while (f < F - 1 && read[f] < (stated.from as number)) f += 1;
      }
      turnStart = { turn: (stated.turnDeg * Math.PI) / 180, from: at + f };
    }
    // The turn under way at a run the file states: its whole turn and its landings (a
    // retimed take's frames have moved). Kept only when every landing can be read and they
    // come in order.
    let turnUnderWay:
      { turn: number; steps: { frame: number; foot: number; turned: number }[] } | undefined;
    const round = take.turnUnderWay;
    if (
      round !== undefined &&
      round !== null &&
      typeof round === 'object' &&
      typeof round.turnDeg === 'number' &&
      Number.isFinite(round.turnDeg) &&
      Array.isArray(round.steps) &&
      round.steps.length >= 3
    ) {
      const steps: { frame: number; foot: number; turned: number }[] = [];
      let whole = true;
      for (const step of round.steps) {
        if (
          step === null ||
          typeof step !== 'object' ||
          (step.foot !== 'left' && step.foot !== 'right') ||
          !Number.isSafeInteger(step.frame) ||
          (step.frame as number) < 0 ||
          (step.frame as number) > lastRead ||
          typeof step.pathTurnedSoFarDeg !== 'number' ||
          !Number.isFinite(step.pathTurnedSoFarDeg)
        ) {
          whole = false;
          break;
        }
        let f = step.frame as number;
        if (read !== null) {
          f = 0;
          while (f < F - 1 && read[f] < (step.frame as number)) f += 1;
        }
        if (steps.length > 0 && at + f <= steps[steps.length - 1].frame) {
          whole = false;
          break;
        }
        steps.push({
          frame: at + f,
          foot: step.foot === 'left' ? 0 : 1,
          turned: (step.pathTurnedSoFarDeg * Math.PI) / 180,
        });
      }
      if (whole) turnUnderWay = { turn: (round.turnDeg * Math.PI) / 180, steps };
    }
    takes.push({
      name: take.name,
      first: at,
      last: at + F - 1,
      ...(turns.length > 0 ? { turns } : {}),
      ...(turnStart !== undefined ? { turnStart } : {}),
      ...(turnUnderWay !== undefined ? { turnUnderWay } : {}),
      tags: take.tags ? [...take.tags] : [],
      statedContacts: Boolean(take.contacts),
      statedPivot,
      travelOverFeet: take.travelOverFeet?.applied === true,
      retime: rate,
      module: typeof take.module === 'string' ? take.module : '',
      fallback: take.fallback === true,
      ...(take.counted === false ? { counted: false } : {}),
      ...(take.stopStyle === 'gradual' || take.stopStyle === 'hard'
        ? { stopStyle: take.stopStyle }
        : {}),
      ...(take.performed?.asPerformed === false ? { asPerformed: false } : {}),
    });
    at += F;
  }
  return {
    name:
      typeof d.name === 'string' && d.name
        ? d.name
        : typeof d.set?.id === 'string' && d.set.id
          ? d.set.id
          : 'motion',
    kind:
      typeof d.kind === 'string'
        ? d.kind
        : typeof d.set?.template === 'string'
          ? d.set.template
          : '',
    fps,
    joints,
    frames: total,
    takes,
    takeOf,
    rotations,
    hips,
    contacts,
    pivot,
    footSpeed,
    ...(retimed === undefined ? {} : { retimed }),
    ...(asRead === undefined ? {} : { asRead }),
    refused,
    modules: [...new Set(takes.map((take) => take.module).filter((part) => part !== ''))],
  };
}

/** One leg of a rig, by bone name, for {@link buildMotionTable}. */
export interface MotionLegNames {
  thigh: string;
  shin: string;
  foot: string;
  toe: string;
}

/** What a rig calls the joints the table is read by. */
export interface MotionRigNames {
  /** The pelvis: the joint a take's `root` path places. */
  hips: string;
  /** The legs, left then right. */
  legs: readonly [MotionLegNames, MotionLegNames];
}

/** SOMA's skeleton (`aosrig-v2`). */
export const SOMA_MOTION_RIG: MotionRigNames = Object.freeze({
  hips: 'Hips',
  legs: [
    Object.freeze({ thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' }),
    Object.freeze({ thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' }),
  ] as const,
});

/** Numbers in a frame's feature vector. */
export const MOTION_FEATURES = 27;
/** How far ahead the path is read, seconds. */
export const MOTION_HORIZONS: readonly number[] = Object.freeze([1 / 3, 2 / 3, 1]);

/**
 * What a frame of a fallback take costs a search (a match's own cost is 1 to 3): enough
 * that another take's frame about as good is chosen, not so much that a request only the
 * fallback serves goes unanswered.
 */
export const MOTION_FALLBACK_COST = 2;

/** Frames in a leaf of {@link MotionTable.tree}, at most. */
export const MOTION_TREE_LEAF = 16;

/** A table's matchable frames as a tree of boxes (see {@link MotionTable.tree}). */
export interface MotionTree {
  /**
   * The features turned onto their own main axes (`MOTION_FEATURES x MOTION_FEATURES`: row
   * `k` is the axis the frames differ along `k`-th most). A turn changes no distance, and
   * on these axes a frame far from the query is seen to be far within its first few
   * numbers, and the boxes are tight where it matters.
   */
  readonly axes: Float32Array;
  /** `leaf frames x MOTION_FEATURES`: every matchable frame's features on those axes, in `order`. */
  readonly turned: Float32Array;
  /** The matchable frames, each leaf's together. */
  readonly order: Uint32Array;
  /** How many nodes; node 0 is the root. */
  readonly nodes: number;
  /** Per node: `MOTION_FEATURES` lows, then as many highs. */
  readonly box: Float32Array;
  /** Per node: its two children (the left, the right), or -1 and -1 for a leaf. */
  readonly children: Int32Array;
  /** Per node: where its frames start and end (exclusive) in `order`. */
  readonly range: Uint32Array;
}

/**
 * Sort a table's matchable frames into a tree of boxes: a node is halved at the middle of
 * the feature it is widest in, until a leaf holds {@link MOTION_TREE_LEAF} frames or fewer.
 *
 * @param features `frames x MOTION_FEATURES`, as the table scales them.
 * @param matchable `frames`: 1 where a search may land.
 * @param frames How many frames.
 * @param apart `frames`: 1 on the frames of a take the set does not count in its comparison
 *   numbers (`counted: false`). The tree holds them like any frame, but its axes are read off
 *   the others alone: every frame that was in the set before such a take was added lies on
 *   the same axes as before, number for number, so a search weighs it exactly as it did.
 * @returns The tree.
 */
function treeOver(
  source: Float32Array,
  matchable: Uint8Array,
  frames: number,
  apart: Uint8Array,
): MotionTree {
  const N = MOTION_FEATURES;
  let count = 0;
  for (let f = 0; f < frames; f++) if (matchable[f] === 1) count += 1;
  const order = new Uint32Array(count);
  for (let f = 0, k = 0; f < frames; f++) if (matchable[f] === 1) order[k++] = f;
  // The axes the frames differ along, most first: the features' spread about their mean
  // (they are already centred), turned until no two axes vary together (Jacobi's method).
  const spread = new Float64Array(N * N);
  for (let k = 0; k < count; k++) {
    if (apart[order[k]] === 1) continue;
    const o = order[k] * N;
    for (let i = 0; i < N; i++) {
      const a = source[o + i];
      for (let j = i; j < N; j++) spread[i * N + j] += a * source[o + j];
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < i; j++) spread[i * N + j] = spread[j * N + i];
  const turn = new Float64Array(N * N);
  for (let i = 0; i < N; i++) turn[i * N + i] = 1;
  for (let sweep = 0; sweep < 12; sweep++) {
    let off = 0;
    for (let i = 0; i < N; i++) for (let j = i + 1; j < N; j++) off += spread[i * N + j] ** 2;
    if (off < 1e-18) break;
    for (let a = 0; a < N; a++) {
      for (let b = a + 1; b < N; b++) {
        const ab = spread[a * N + b];
        if (Math.abs(ab) < 1e-300) continue;
        const theta = (spread[b * N + b] - spread[a * N + a]) / (2 * ab);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const sn = t * c;
        for (let k = 0; k < N; k++) {
          const ka = spread[k * N + a];
          const kb = spread[k * N + b];
          spread[k * N + a] = c * ka - sn * kb;
          spread[k * N + b] = sn * ka + c * kb;
        }
        for (let k = 0; k < N; k++) {
          const ak = spread[a * N + k];
          const bk = spread[b * N + k];
          spread[a * N + k] = c * ak - sn * bk;
          spread[b * N + k] = sn * ak + c * bk;
        }
        for (let k = 0; k < N; k++) {
          const ka = turn[k * N + a];
          const kb = turn[k * N + b];
          turn[k * N + a] = c * ka - sn * kb;
          turn[k * N + b] = sn * ka + c * kb;
        }
      }
    }
  }
  const byWidth = Array.from({ length: N }, (_, i) => i).sort(
    (a, b) => spread[b * N + b] - spread[a * N + a] || a - b,
  );
  const axes = new Float32Array(N * N);
  for (let k = 0; k < N; k++)
    for (let i = 0; i < N; i++) axes[k * N + i] = turn[i * N + byWidth[k]];
  // Every matchable frame on those axes; `features` below is these, a row per frame of `order`.
  const features = new Float32Array(frames * N);
  for (let k = 0; k < count; k++) {
    const o = order[k] * N;
    for (let a = 0; a < N; a++) {
      let sum = 0;
      for (let i = 0; i < N; i++) sum += axes[a * N + i] * source[o + i];
      features[o + a] = sum;
    }
  }
  const most = Math.max(1, 2 * Math.ceil(count / Math.max(1, MOTION_TREE_LEAF >> 1)) + 1);
  const box = new Float32Array(most * N * 2);
  const children = new Int32Array(most * 2).fill(-1);
  const range = new Uint32Array(most * 2);
  let nodes = 0;
  /** One feature of every frame of a stretch, sorted with the frames. */
  const keys = new Float32Array(count);
  const sorted = new Uint32Array(count);
  const slots = new Uint32Array(count);
  // (an explicit stack: the stretches still to be made into nodes)
  const todo: number[] = [0, count, -1, 0];
  while (todo.length > 0) {
    const side = todo.pop() ?? 0;
    const parent = todo.pop() ?? -1;
    const to = todo.pop() ?? 0;
    const from = todo.pop() ?? 0;
    const node = nodes++;
    if (parent >= 0) children[parent * 2 + side] = node;
    range[node * 2] = from;
    range[node * 2 + 1] = to;
    const o = node * N * 2;
    let widest = 0;
    let width = -1;
    for (let i = 0; i < N; i++) {
      let low = Infinity;
      let high = -Infinity;
      for (let k = from; k < to; k++) {
        const v = features[order[k] * N + i];
        if (v < low) low = v;
        if (v > high) high = v;
      }
      box[o + i] = low;
      box[o + N + i] = high;
      if (high - low > width) {
        width = high - low;
        widest = i;
      }
    }
    if (to - from <= MOTION_TREE_LEAF || !(width > 0)) continue;
    // Halve it at the middle frame of its widest feature.
    const n = to - from;
    for (let k = 0; k < n; k++) {
      keys[k] = features[order[from + k] * N + widest];
      slots[k] = k;
    }
    const slice = slots.subarray(0, n);
    slice.sort((a, b) => keys[a] - keys[b] || a - b);
    for (let k = 0; k < n; k++) sorted[k] = order[from + slice[k]];
    for (let k = 0; k < n; k++) order[from + k] = sorted[k];
    const middle = from + (n >> 1);
    todo.push(middle, to, node, 1);
    todo.push(from, middle, node, 0);
  }
  // The frames' turned features in the order of the leaves: a leaf is read straight through.
  const turned = new Float32Array(count * N);
  for (let k = 0; k < count; k++)
    turned.set(features.subarray(order[k] * N, order[k] * N + N), k * N);
  return {
    axes,
    turned,
    order,
    nodes,
    box: box.subarray(0, nodes * N * 2),
    children: children.subarray(0, nodes * 2),
    range: range.subarray(0, nodes * 2),
  };
}

/** The search's own stack of nodes still to look at, and how near each one's box is. */
const searchNodes = new Int32Array(128);
const searchNear = new Float64Array(128);
/** The query on the tree's axes. */
const searchTurned = new Float32Array(MOTION_FEATURES);

/** How much each group of features counts in a match. */
export interface MotionWeights {
  /** Where the root will be (three points ahead). */
  path: number;
  /** Which way it will face. */
  facing: number;
  /** Where the feet are. */
  feet: number;
  /** How fast the feet move. */
  feetSpeed: number;
  /** How fast the hips move. */
  hipsSpeed: number;
}

/** The default weights: the path leads, the pose keeps the feet in step. */
export const MOTION_WEIGHTS: Readonly<MotionWeights> = Object.freeze({
  path: 1,
  facing: 1.5,
  feet: 0.75,
  feetSpeed: 1,
  hipsSpeed: 1,
});

/** A motion set read on one rig: what a character plays and matches. */
export interface MotionTable {
  readonly data: MotionData;
  /** The pelvis' index in the set's joints. */
  readonly hipsJoint: number;
  /** `frames x 4`: the hips' rotation against the root's facing. */
  readonly hipsRotation: Float32Array;
  /** `frames x 3`: the hips against the root (x to the character's left, y over this rig's floor, z ahead). */
  readonly hipsPosition: Float32Array;
  /** `frames x 3`: the root's step to the next frame, in its own frame (x, z) and its turn (radians). */
  readonly rootStep: Float32Array;
  /** `frames`: the root's speed over the ground, metres a second. */
  readonly rootSpeed: Float32Array;
  /**
   * Per take: the share of the body's travel as read that its feet account for (1: the
   * feet carry the body exactly as far as it travels). A read from a clip often has the
   * body travelling further than its legs step, the foot it stands on sliding forward under
   * it: the take's travel is brought down by what its time on the ground says is too long
   * (its travel in the air, a run's flight or a jump, is not counted as too long), evenly
   * over the take, so a planted foot is still in the world and the speed is the one the
   * strides really make. Takes of the `actions` part are never touched.
   */
  readonly travel: Float32Array;
  /**
   * `frames x 2`: what the take still does from the frame before it next stands: the metres
   * its body travels and the radians it turns (left positive). 0 and 0 where it stands; the
   * travel is -1 where the take ends before it stands again. What a walk sent to a spot
   * fits its last steps by, and how a turn on the spot is chosen for an angle.
   */
  readonly toStand: Float32Array;
  /**
   * `frames x 2`: 1 while the foot (left, right) is down: on the ground AND planted. A foot
   * the take has on the ground but travelling over it (the step out that opens a start to
   * the side, a shuffle, a pivot in a turn on the spot, a first step leaving late) is not
   * down while it travels, and is down again from where it comes to rest.
   */
  readonly contacts: Uint8Array;
  /**
   * `frames x 2`: how much the foot is down, 0 to 1 (down from a half). Read between two
   * frames it gives a landing and a lift between frames: a run's foot is down for only two
   * or three frames of a take. What the feet's layer holds a foot by.
   */
  readonly down: Float32Array;
  /**
   * `frames x 2`: how the foot (left, right) points over the floor against the root's
   * facing, radians (left positive): the line from its ankle to its ball, as the take has
   * it on this rig. What a stop entered on a planted foot is compared by, so that a foot on
   * the floor is not asked to turn there.
   */
  readonly footYaw: Float32Array;
  /** `frames x MOTION_FEATURES`: normalised and weighted. */
  readonly features: Float32Array;
  /** Per feature: its mean and the scale it was multiplied by (`(raw - mean) * scale`). */
  readonly mean: Float32Array;
  readonly scale: Float32Array;
  /**
   * The feet and the hips of this rig standing at rest, as a query states them (features 12
   * to 26, raw: the feet's places against the root, every speed zero): what the body is
   * doing before any take has it.
   */
  readonly standing: Float32Array;
  /** `frames x 12`: the path ahead as read (3 x (x, z), then 3 x (sin, cos) of the facing), unscaled. */
  readonly ahead: Float32Array;
  /** `frames`: 1 where a search may land (the take goes on long enough from there). */
  readonly matchable: Uint8Array;
  /**
   * `frames`: the code of the stop style ({@link MOTION_STOP_STYLES}) on every frame at
   * which a stop of that style may be ENTERED: a frame of a take that states the style, in
   * its slow-down to a stand and before its brake ({@link MOTION_STOP_ENTRY}); 0 everywhere
   * else. No frame of such a take is `matchable`: no search finds it, only a body asked to
   * stand in that style is answered with it ({@link MotionLayer.stopStyle}).
   */
  readonly stopStyle: Uint8Array;
  /**
   * Per stop style's code: the pace its stops are run into, metres a second (the slowest
   * run-in among the takes that state it; 0: the set has no stop of that style). A run
   * whose steady pace is under {@link MOTION_STOP_RATE_LEAST} of it is not answered by that
   * style (`motionStopStyleAnswers`).
   */
  readonly stopStylePace: Float32Array;
  /**
   * `frames`: what a frame costs a search before anything is compared: {@link
   * MOTION_FALLBACK_COST} on the frames of a take the set marks as a fallback, 0 elsewhere.
   */
  readonly penalty: Float32Array;
  /** How many frames a search looks at. */
  readonly matchableCount: number;
  /**
   * The matchable frames sorted into a tree of boxes, so a search need not look at every
   * frame: the features are turned onto the axes the frames differ along most, frames alike
   * sit together in a leaf, each leaf and each branch knows the lowest and highest value on
   * every axis inside it, and a branch whose box is already further from the query than the
   * best frame found is passed over whole. The answer is the one a look at every frame
   * gives (to the last digit a 32-bit number holds); only the time differs.
   */
  readonly tree: MotionTree;
  /**
   * The takes read for their gaits: standing, walking or running at every frame (sprinting,
   * in the takes of a set's `sprint` part), where each frame is heading, what it serves, the
   * stands, and the speeds the set covers.
   */
  readonly gaits: MotionGaits;
  /**
   * The turns on the spot the set marks ({@link MotionTakeSource.turns}), read on this rig.
   * Such a stretch is a turn on the spot and nothing else: no search lands inside it (it is
   * not a walk, however fast the hips travel in a quick pivot), the stand before it is no
   * move-off into a walk or a run, and a standing body asked to face another way is given
   * it whole, from `from` to `to`. Empty for a set that marks none.
   */
  readonly turns: readonly MotionSpotTurn[];
  /** `frames`: the index in {@link MotionTable.turns} of the marked turn a frame is in (`from` to before `to`), or -1. */
  readonly turnAt: Int16Array;
  /** `frames`: inside a marked turn, how far the take still turns the body before the turn's end, radians (left positive); 0 elsewhere. */
  readonly turnLeft: Float32Array;
  /**
   * Every move-off of the set (a stand a take leaves into a walk, a run or a faster gait
   * and holds it), read off the takes: how far each turns the body as it starts, how soon
   * it is moving, by which frame its turn is made, how far before it is up to its pace
   * ({@link MOTION_START}). What a walk sent to a spot and a standing body asked a velocity
   * choose a start that turns by.
   */
  readonly starts: MotionStarts;
  /**
   * With `feet: 'own'` ({@link MotionTableOptions.feet}): the fixed turns that lay a take's
   * ankle and toe turns on her own stand's sole. Absent otherwise: a take's feet are played
   * as performed.
   */
  readonly feet?: MotionTableFeet;
  /** Milliseconds the table took to build. */
  readonly buildMs: number;
}

/**
 * A weighted moving average over a take, edges clamped.
 *
 * @param values One number per frame, read and written.
 * @param first The take's first index.
 * @param last The take's last index.
 * @param radius Frames either side.
 * @param scratch At least `last - first + 1` numbers.
 */
function smooth(
  values: Float32Array | Float64Array,
  first: number,
  last: number,
  radius: number,
  scratch: Float64Array,
): void {
  if (radius < 1) return;
  const n = last - first + 1;
  for (let i = 0; i < n; i++) {
    let sum = 0;
    let weight = 0;
    for (let k = -radius; k <= radius; k++) {
      const j = Math.min(n - 1, Math.max(0, i + k));
      const w = 1 + Math.cos((Math.PI * k) / (radius + 1));
      sum += values[first + j] * w;
      weight += w;
    }
    scratch[i] = sum / weight;
  }
  for (let i = 0; i < n; i++) values[first + i] = scratch[i];
}

/**
 * The lowest value within `radius` frames either side, over a take, edges clamped: what a
 * smoothing of the same reach then never rises above.
 *
 * @param values One number per frame, read and written.
 * @param first The take's first index.
 * @param last The take's last index.
 * @param radius Frames either side.
 * @param scratch At least `last - first + 1` numbers.
 */
function lowest(
  values: Float32Array | Float64Array,
  first: number,
  last: number,
  radius: number,
  scratch: Float64Array,
): void {
  if (radius < 1) return;
  const n = last - first + 1;
  for (let i = 0; i < n; i++) {
    let low = Infinity;
    for (let j = Math.max(0, i - radius); j <= Math.min(n - 1, i + radius); j++)
      low = Math.min(low, values[first + j]);
    scratch[i] = low;
  }
  for (let i = 0; i < n; i++) values[first + i] = scratch[i];
}

/**
 * A foot in a contact has come to rest when the ball of it is slower over the ground than
 * this (metres a second) or than this share of the body's speed, whichever is more: the
 * feet's layer's own measure of a foot that has landed.
 */
const REST_MPS = 0.15;
const REST_SHARE = 0.2;
/**
 * A foot that moves on after it has come to rest is stepping (not slipping) when the ball
 * of it goes faster over the ground than the body does, and than this, metres a second.
 */
const STEP_MPS = 0.3;
/** ... and travels this far or further over the ground, metres: a third of a foot's length. */
const STEP_M = 0.08;
/** A stop shorter than this within such a stretch is not the foot coming to rest, seconds. */
const PAUSE_S = 0.1;
/**
 * The heel's tip, a point of the sole: this share of the ankle-to-ball distance over the
 * floor behind the ankle, on the floor as the rig stands at rest (the feet's layer's own
 * heel pad).
 */
const HEEL_BACK = 0.35;
/** For the performer's flat foot (`feet: 'own'`): a body stands still under this speed of its hips over the ground, m/s. */
const STAND_STILL_MPS = 0.06;
/** For the same: and with its hips at least this share of the highest the set has them. */
const STAND_TALL = 0.85;
/** For the same, read first: the part of a set whose takes walk, and the shortest stance counted, seconds. */
const FLAT_MODULE = 'walk';
const FLAT_STANCE_S = 0.25;

/** Options for {@link buildMotionTable}. */
export interface MotionTableOptions {
  /**
   * How a walk and a stand are stood on the rig's floor: which height the hips are DRAWN
   * at. Nothing else of the table is read by it: every joint is the take's own, and the
   * marks (which foot is down: what the feet's hold, the choice of a take and a stop's
   * entry read), the features a pose is matched by, the gaits and a run's floor are the
   * same numbers whatever is stated here.
   *
   * - `'middle'` (the default; absent is the same, to the last number): by the middle of
   *   the ankle and the ball joints of the feet marked down. It has the heel's tip under
   *   the floor through a heel strike.
   * - `'sole'`: on HER lowest sole point of the feet marked down (the ball of the foot or
   *   the heel's tip, on this rig's own feet), frame by frame, joined straight where no
   *   foot is marked, smoothed like the middle (a fifth of a second either side).
   * - `'bearing'`: on her lowest sole point of every foot that BEARS, and the sole has a
   *   third point, the toe's end (the joint after the toe joint, turned with the toe
   *   joint; a rig without one keeps two points). A mark is only the place to look: a foot
   *   bears from the first frame a point of its sole is down where it lands (a mark comes
   *   on once the ankle is still, often after the heel is down) until its lowest point,
   *   the toe's end once the foot has rolled onto it, is a centimetre off where it stood
   *   (a mark often ends as the heel lifts: the push-off comes after it). So the body is
   *   held down over the rear foot while it rolls from its heel's lift to its toes'
   *   leaving. Where both feet bear and do not agree about the floor (a read's two feet
   *   seldom do, to the centimetre), the floor goes from the one to the other eased over
   *   the time they bear together, a fifth of a second at most: from the rear toes to the
   *   front heel across a walk's change of feet. What they disagree by is then left on
   *   them: the rear toes under the floor or the front heel over it, by a share each.
   *   Only next to its own mark, and outside it only while its lowest point is slower
   *   over the ground than a swung foot's: a foot in the air (a run's flight, a jump, the
   *   toes swung low past the other foot) never counts, and a foot coming down or lifting
   *   never pulls the body down after it. And the hips are never drawn changing height
   *   between two frames by more than the take's own largest change (2 mm a frame at the
   *   least): what the floor's changes would add to the take's fastest frames is held
   *   back, and left on a foot for a frame or two.
   */
  stand?: 'middle' | 'sole' | 'bearing';
  /**
   * How a take's ankle and toe turns are laid on HER feet.
   *
   * - `'performed'` (the default; absent is the same, to the last number): the performer's
   *   joint turns as they stand, written onto her foot and toe joints. A character whose
   *   foot joint rests turned otherwise than the performer's flat foot (a skeleton made
   *   standing on a raised heel, a shoe) then has her sole tilted by that difference on
   *   every frame of every take: toes up, the ball off the floor, no heel-off.
   * - `'own'`: the same turns laid on HER OWN stand's sole: one fixed turn for each foot
   *   joint and each toe joint, such that where the performer's foot lies flat her sole
   *   lies as it lies in her own stand, and her toes likewise. Nothing is made flat: the
   *   roll from the heel's landing to the toes' leaving, and the toes' bend, stay the
   *   move's own, frame for frame. Only the sole's plane is matched (by the shortest
   *   turn), so where her feet point is not changed. The table's own reading of her soles
   *   (the floor under a run, the stand by her sole) is by the foot so laid, and the table
   *   carries the turns ({@link MotionTable.feet}) for the layer that plays it. Where the
   *   performer's flat foot cannot be had (`feetFlat` absent, and the set neither walks
   *   with stated marks nor stands still on both feet), the word does nothing.
   */
  feet?: 'performed' | 'own';
  /**
   * With `feet: 'own'`: HER feet as she stands, when the caller wants another stand than the
   * rig's own rest (her registered rest with her idle adjustment laid in, say): the left
   * foot, then the right. Absent: the rig's rest, as the table's builder is handed it.
   */
  feetRest?: readonly MotionFootTurns[];
  /**
   * With `feet: 'own'`: the PERFORMER's feet as he stands flat, when the caller or the set
   * knows them: the left foot, then the right, in the takes' own frame. Absent: measured
   * here: the foot at the middle of each stance the set's walking takes state, the other
   * foot in the air (it lies flat there, within the degree or two a walking foot turns in a
   * frame); in a set without such a stance, the feet where the body stands still, upright,
   * on both.
   */
  feetFlat?: readonly MotionFootTurns[];
}

/**
 * One foot as a body stands: its foot joint's turn and its toe joint's turn in the body's
 * own frame (not against their parents), x y z w. Only where "up" lies in each is read.
 */
export interface MotionFootTurns {
  /** The foot joint's turn. */
  foot: readonly number[];
  /** The toe joint's turn; absent: the toe joint as the rig (or the set) has it on that foot. */
  toe?: readonly number[];
}

/**
 * With `feet: 'own'` ({@link MotionTableOptions.feet}): the fixed turns a layer lays on a
 * take's pose so her soles lie as her own stand's. For each foot `k` (0 left, 1 right):
 * `foot = take's foot x turns[k * 2]` and `toe = inverse(turns[k * 2]) x take's toe x
 * turns[k * 2 + 1]`.
 */
export interface MotionTableFeet {
  /** The set's joints: left foot, left toe, right foot, right toe; -1 for one the set does not move. */
  readonly joints: Int16Array;
  /** Four turns, x y z w each: the left foot's, the left toe's, the right foot's, the right toe's. */
  readonly turns: Float32Array;
}

/**
 * The shortest turn that takes one unit vector to another.
 *
 * @param a From (x y z).
 * @param b To (x y z).
 * @param out The turn, x y z w.
 * @param o Where in `out`.
 */
function shortestTurn(
  a: readonly number[],
  b: readonly number[],
  out: Float32Array | number[],
  o: number,
): void {
  const x = a[1] * b[2] - a[2] * b[1];
  const y = a[2] * b[0] - a[0] * b[2];
  const z = a[0] * b[1] - a[1] * b[0];
  const w = 1 + a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const n = Math.hypot(x, y, z, w);
  // (opposite ways: no shortest turn; never so for two soles that both face the floor)
  out[o] = n < 1e-9 ? 0 : x / n;
  out[o + 1] = n < 1e-9 ? 0 : y / n;
  out[o + 2] = n < 1e-9 ? 0 : z / n;
  out[o + 3] = n < 1e-9 ? 1 : w / n;
}

/**
 * The floor under a take by the sole, frame by frame, before it is smoothed: the lowest
 * sole point of the feet that count; joined straight over the frames where no foot counts,
 * held before the first and after the last; with no foot counting anywhere, the lowest
 * either foot reaches.
 *
 * @param under One height per frame of the set, written from `first` to `last`.
 * @param low Per foot, its lowest sole point per frame, in the take's world.
 * @param counts `frames x 2`: 1 where a foot counts.
 * @param first The take's first index.
 * @param last The take's last index.
 */
function soleLevel(
  under: Float64Array,
  low: readonly Float32Array[],
  counts: Uint8Array,
  first: number,
  last: number,
): void {
  let known = -1;
  for (let f = first; f <= last; f++) {
    let level = Infinity;
    for (let k = 0; k < 2; k++) if (counts[f * 2 + k] === 1) level = Math.min(level, low[k][f]);
    if (level === Infinity) continue;
    under[f] = level;
    if (known < 0) for (let g = first; g < f; g++) under[g] = level;
    else
      for (let g = known + 1; g < f; g++)
        under[g] = under[known] + ((level - under[known]) * (g - known)) / (f - known);
    known = f;
  }
  if (known < 0) {
    let lowest = Infinity;
    for (let f = first; f <= last; f++) lowest = Math.min(lowest, low[0][f], low[1][f]);
    for (let f = first; f <= last; f++) under[f] = lowest;
  } else for (let f = known + 1; f <= last; f++) under[f] = under[known];
}

/**
 * A foot's lowest sole point may be this far over where the foot lands, or stood, and the
 * foot still bears, metres: the toes are taken to have left the floor from a centimetre.
 */
const BEAR_M = 0.01;
/**
 * And that point may travel this fast over the ground, metres a second: a planted sole that
 * slips or rolls is slower, the toes of a foot swung low past the floor are two to three
 * times faster.
 */
const BEAR_MPS = 1.5;
/**
 * The longest a foot that comes to bear beside the other, or stops bearing beside it, takes
 * to gain or give up its say in where the floor is, seconds; shorter when the two bear
 * together for less.
 */
const BEAR_EASE_S = 0.2;
/**
 * A stand by every bearing foot never draws the hips changing height faster than the take's
 * own fastest; in a take whose own hips hardly move, never held under this, metres a second
 * (2 mm a frame at 30): a still body's floor may drift, and is followed.
 */
const BEAR_SLEW_MPS = 0.06;

/**
 * Which feet BEAR, frame by frame, for a stand by the sole (`'bearing'`): each mark is only
 * the place to look. A foot bears from the first frame a point of its sole is down where it
 * lands (its lowest sole point within {@link BEAR_M} of the lowest it has in the mark's
 * first frames: before the mark begins when the heel is down sooner, after it when the
 * mark is early) until its lowest sole point (the toe's end, once the foot has rolled onto
 * it) is off where it stood in the mark's last frames. Outside its mark a foot bears only
 * while that point is slower over the ground than {@link BEAR_MPS}: the toes of a foot
 * swung low past the floor are not down.
 *
 * Outside its mark a bearing foot never says the floor is higher than where it lands (before
 * the mark) or stood (after it): `low` is written down to that there. A foot coming down or
 * lifting within reach of the floor so starts or ends the share with the other foot, and
 * never pulls the body down after it (a flight is not pulled to the floor).
 *
 * @param bears `frames x 2`: 1 where a foot bears; given as the marks, widened here.
 * @param low Per foot, its lowest sole point per frame, in the take's world; written
 *   outside the marks (see above).
 * @param point Per foot and frame, which sole point is the lowest (0 to 2).
 * @param step Per foot, `frames x 3`: how far over the ground each sole point is from where
 *   it was the frame before, metres.
 * @param fps The set's frames a second.
 * @param marks `frames x 2`: the take's marks (not written).
 * @param first The take's first index.
 * @param last The take's last index.
 */
function bearingFeet(
  bears: Uint8Array,
  low: readonly Float32Array[],
  point: readonly Uint8Array[],
  step: readonly Float32Array[],
  fps: number,
  marks: ArrayLike<number>,
  first: number,
  last: number,
): void {
  for (let k = 0; k < 2; k++) {
    // The lowest sole point's own speed over the ground: the slower of its step from the
    // frame before and its step to the next (the first frame a heel is down it has only
    // just stopped; the last frame the toes are down they have not yet gone).
    const swung = (g: number): boolean => {
      const i = point[k][g];
      const from = g > first ? step[k][g * 3 + i] : Infinity;
      const to = g < last ? step[k][(g + 1) * 3 + i] : Infinity;
      return Math.min(from, to) * fps > BEAR_MPS;
    };
    let f = first;
    while (f <= last) {
      if (marks[f * 2 + k] === 0) {
        f++;
        continue;
      }
      const m0 = f;
      let m1 = f;
      while (m1 < last && marks[(m1 + 1) * 2 + k] !== 0) m1++;
      let land = Infinity;
      for (let g = m0; g <= Math.min(m1, m0 + 3); g++) land = Math.min(land, low[k][g]);
      let stood = Infinity;
      for (let g = Math.max(m0, m1 - 3); g <= m1; g++) stood = Math.min(stood, low[k][g]);
      // (a mark that begins before the foot is down: it does not bear until it is)
      for (let g = m0; g < m1 && low[k][g] > land + BEAR_M; g++) bears[g * 2 + k] = 0;
      // (a foot that is down before its mark: it bears from the frame it is)
      for (let g = m0 - 1; g >= first && marks[g * 2 + k] === 0; g--) {
        if (low[k][g] > land + BEAR_M || swung(g)) break;
        bears[g * 2 + k] = 1;
        low[k][g] = Math.min(low[k][g], land);
      }
      // (the push-off: it bears until its lowest sole point is off where it stood)
      for (let g = m1 + 1; g <= last && marks[g * 2 + k] === 0; g++) {
        if (low[k][g] > stood + BEAR_M || swung(g)) break;
        bears[g * 2 + k] = 1;
        low[k][g] = Math.min(low[k][g], stood);
      }
      f = m1 + 1;
    }
  }
}

/**
 * The floor under a take by the feet that bear, frame by frame, before it is smoothed. One
 * foot bearing: its lowest sole point. Both: the lower of the two, but a foot that has just
 * come to bear beside the other gains its say eased over the time they bear together (at
 * most `ease` frames), and one about to stop bearing beside the other gives it up the same
 * way: where the two do not agree about the floor (a read's floor drifts between a rear
 * ball and a front heel), the floor goes from the one to the other over the double support
 * and never jumps. No foot bearing: joined straight, held before the first and after the
 * last; none anywhere: the lowest either foot reaches.
 *
 * @param under One height per frame of the set, written from `first` to `last`.
 * @param low Per foot, its lowest sole point per frame, in the take's world.
 * @param bears `frames x 2`: 1 where a foot bears.
 * @param say `frames x 2`, scratch: how much each bearing foot counts, 0 to 1.
 * @param first The take's first index.
 * @param last The take's last index.
 * @param ease The longest easing, frames.
 */
function bearingLevel(
  under: Float64Array,
  low: readonly Float32Array[],
  bears: Uint8Array,
  say: Float32Array,
  first: number,
  last: number,
  ease: number,
): void {
  const eased = (u: number): number => u * u * (3 - 2 * u);
  for (let k = 0; k < 2; k++) {
    const o = 1 - k;
    let f = first;
    while (f <= last) {
      if (bears[f * 2 + k] === 0) {
        say[f * 2 + k] = 0;
        f++;
        continue;
      }
      const b0 = f;
      let b1 = f;
      while (b1 < last && bears[(b1 + 1) * 2 + k] === 1) b1++;
      // (how long the other foot still bears from here, and how long it has borne at the end)
      let up = 0;
      if (b0 > first && bears[b0 * 2 + o] === 1)
        while (up < ease && b0 + up <= b1 && bears[(b0 + up) * 2 + o] === 1) up++;
      let down = 0;
      if (b1 < last && bears[b1 * 2 + o] === 1)
        while (down < ease && b1 - down >= b0 && bears[(b1 - down) * 2 + o] === 1) down++;
      for (let g = b0; g <= b1; g++) {
        let s = 1;
        if (g - b0 < up) s = Math.min(s, eased((g - b0 + 0.5) / up));
        if (b1 - g < down) s = Math.min(s, eased((b1 - g + 0.5) / down));
        say[g * 2 + k] = s;
      }
      f = b1 + 1;
    }
  }
  let known = -1;
  for (let f = first; f <= last; f++) {
    const left = bears[f * 2] === 1;
    const right = bears[f * 2 + 1] === 1;
    if (!left && !right) continue;
    let level: number;
    if (left && right) {
      const j = low[0][f] <= low[1][f] ? 0 : 1;
      const high = low[1 - j][f];
      level = high + (low[j][f] - high) * say[f * 2 + j];
    } else level = low[left ? 0 : 1][f];
    under[f] = level;
    if (known < 0) for (let g = first; g < f; g++) under[g] = level;
    else
      for (let g = known + 1; g < f; g++)
        under[g] = under[known] + ((level - under[known]) * (g - known)) / (f - known);
    known = f;
  }
  if (known < 0) {
    let lowest = Infinity;
    for (let f = first; f <= last; f++) lowest = Math.min(lowest, low[0][f], low[1][f]);
    for (let f = first; f <= last; f++) under[f] = lowest;
  } else for (let f = known + 1; f <= last; f++) under[f] = under[known];
}

/**
 * Read a motion set on one rig: the root, the hips against it, the feet, the floor per
 * stance, the contacts and the features of every frame. Call with the rig at rest (before
 * an animator poses it), standing on its floor (the root's origin): the legs' lengths and
 * how high the ankles and the balls of the feet stand at rest are read off it, and a
 * take's planted feet are stood on the floor by those heights.
 *
 * @param data The packed set.
 * @param root The rig's root (the character's own frame, its origin on the floor).
 * @param names What the rig calls its pelvis and legs.
 * @param weights How much each group of features counts.
 * @param options How the takes are stood on the floor ({@link MotionTableOptions.stand});
 *   absent, the table is what it always was.
 * @returns The table.
 * @throws {Error} When the rig or the set lacks the pelvis or a leg.
 *
 * @example
 * ```ts
 * import { buildMotionTable, parseMotionSet, SOMA_MOTION_RIG } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot, SOMA_MOTION_RIG);
 * console.log(table.matchableCount, 'frames to search, built in', table.buildMs, 'ms');
 * ```
 */
export function buildMotionTable(
  data: MotionData,
  root: Object3D,
  names: MotionRigNames = SOMA_MOTION_RIG,
  weights: Readonly<MotionWeights> = MOTION_WEIGHTS,
  options: Readonly<MotionTableOptions> = {},
): MotionTable {
  const started = typeof performance === 'undefined' ? 0 : performance.now();
  const J = data.joints.length;
  const F = data.frames;
  const fps = data.fps;
  /** Whether a walk and a stand are stood by her sole (`options.stand`), and not by the middle of the joints. */
  const bySole = options.stand === 'sole' || options.stand === 'bearing';
  const jointOf = (name: string): number => data.joints.indexOf(name);
  const bone = (name: string): Object3D => {
    const found = root.getObjectByName(name);
    if (found === undefined) throw new Error(`motion: the rig has no joint named ${name}`);
    return found;
  };
  const hipsJ = jointOf(names.hips);
  if (hipsJ < 0) throw new Error(`motion: the set does not move ${names.hips}`);
  // Each leg: the chain's offsets and rest rotations off the rig, and its joints in the set.
  const legs = names.legs.map((leg) => {
    const chain = [bone(leg.thigh), bone(leg.shin), bone(leg.foot), bone(leg.toe)];
    return {
      joints: [jointOf(leg.thigh), jointOf(leg.shin), jointOf(leg.foot)],
      offsets: chain.map((b) => [b.position.x, b.position.y, b.position.z]),
      rest: chain.map((b) => [b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w]),
    };
  });
  // The feet at rest, standing on the rig's floor: how high the ball of each foot is over
  // it, and its heel: the point of the sole under the ankle, kept in the foot's own frame
  // (the pelvis' rotation, then the leg's chain down to the foot, as the takes are read).
  root.updateWorldMatrix(true, true);
  let restFootY = 0;
  const restBallY = [0, 0];
  const heel = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  const tip = [
    [0, 0, 0],
    [0, 0, 0],
  ];
  /** With `'bearing'`, per foot: the toe's end against the ball joint, in the toe joint's own frame (null: the rig has none), and its height at rest. */
  const toeEnd: (number[] | null)[] = [null, null];
  const restEndY = [0, 0];
  const hipsRest = bone(names.hips).quaternion;
  for (const [k, leg] of names.legs.entries()) {
    const inRig = (name: string): number => {
      const b = bone(name);
      // rig space = inverse(root world) * bone world; only y is wanted, the rig is upright
      const m = b.matrixWorld.elements;
      const r = root.matrixWorld.elements;
      return m[13] - r[13];
    };
    restBallY[k] = inRig(leg.toe);
    restFootY += (inRig(leg.foot) + inRig(leg.toe)) / 4;
    // The foot's turn at rest, and its inverse applied to "straight down by the ankle's height".
    const turn = [hipsRest.x, hipsRest.y, hipsRest.z, hipsRest.w];
    const next = [0, 0, 0, 1];
    for (let c = 0; c < 3; c++) {
      qmul(turn, 0, legs[k].rest[c], 0, next, 0);
      for (let i = 0; i < 4; i++) turn[i] = next[i];
    }
    turn[0] = -turn[0];
    turn[1] = -turn[1];
    turn[2] = -turn[2];
    qrotate(turn, 0, 0, -inRig(leg.foot), 0, heel[k], 0);
    // The heel's tip, for a stand by her sole (`options.stand`): on the floor, behind the
    // ankle by a share of how far the ball is ahead of it, kept in the foot's frame too.
    if (bySole) {
      const ankleAt = root.worldToLocal(bone(leg.foot).getWorldPosition(new Vector3()));
      const ballAt = root.worldToLocal(bone(leg.toe).getWorldPosition(new Vector3()));
      qrotate(
        turn,
        0,
        -HEEL_BACK * (ballAt.x - ankleAt.x),
        -ankleAt.y,
        -HEEL_BACK * (ballAt.z - ankleAt.z),
        tip[k],
        0,
      );
    }
    // The toe's end, a third sole point for a stand by every bearing foot: the joint after
    // the toe joint (the furthest, if it has several), carried by the TOE joint's turn; how
    // high it is at rest. A rig whose toe joint ends the foot has two sole points, as ever.
    if (options.stand === 'bearing') {
      let end: Object3D | null = null;
      for (const child of bone(leg.toe).children)
        if (
          (child as { isBone?: boolean }).isBone === true &&
          (end === null || child.position.lengthSq() > end.position.lengthSq())
        )
          end = child;
      if (end !== null) {
        toeEnd[k] = [end.position.x, end.position.y, end.position.z];
        restEndY[k] = end.matrixWorld.elements[13] - root.matrixWorld.elements[13];
      }
    }
  }
  /** The set's toe joints, left then right; -1 for one the set does not move. */
  const toeJoints = names.legs.map((leg) => jointOf(leg.toe));

  // With `feet: 'own'`: the fixed turns that lay a take's ankle and toe turns on HER own
  // stand's sole. Only where "up" lies in a joint's own frame is read: in the performer's
  // foot (and toe) joint while he stands flat, and in hers as she stands; the shortest turn
  // from hers to his, laid on the right of the take's turn, has her sole's plane where his
  // flat sole's is, and leaves where the foot points alone.
  let feetLaid: MotionTableFeet | null = null;
  if (options.feet === 'own') {
    const turns = new Float32Array(16);
    const joints = new Int16Array(4);
    const upIn = (turn: readonly number[], out: number[]): void => {
      qrotate([-turn[0], -turn[1], -turn[2], turn[3]], 0, 0, 1, 0, out, 0);
    };
    let tallest = 0;
    for (let f = 0; f < F; f++) tallest = Math.max(tallest, data.hips[f * 3 + 1]);
    const hers = [0, 0, 0];
    const his = [0, 0, 0];
    const at = [0, 0, 0, 1];
    const next = [0, 0, 0, 1];
    let had = true;
    for (let k = 0; k < 2 && had; k++) {
      const leg = legs[k];
      const toeJ = jointOf(names.legs[k].toe);
      joints[k * 2] = leg.joints[2];
      joints[k * 2 + 1] = toeJ;
      for (let part = 0; part < 2 && had; part++) {
        // hers: as the caller gives her stand, or the rig's own rest down the leg's chain
        const given = options.feetRest?.[k];
        const stated = part === 0 ? given?.foot : given?.toe;
        if (stated !== undefined) upIn(stated, hers);
        else {
          at[0] = hipsRest.x;
          at[1] = hipsRest.y;
          at[2] = hipsRest.z;
          at[3] = hipsRest.w;
          if (part === 1 && given !== undefined) for (let i = 0; i < 4; i++) at[i] = given.foot[i];
          for (let c = part === 1 && given !== undefined ? 3 : 0; c < 3 + part; c++) {
            qmul(at, 0, leg.rest[c], 0, next, 0);
            for (let i = 0; i < 4; i++) at[i] = next[i];
          }
          upIn(at, hers);
        }
        // his: as the caller gives his flat stand, or the mean over the set's frames where
        // the body stands still on both feet
        const flat = options.feetFlat?.[k];
        const known = part === 0 ? flat?.foot : flat?.toe;
        if (known !== undefined) upIn(known, his);
        else if (flat !== undefined) {
          // (his foot stated without its toe joint: the toe as her rig rests it on that foot)
          qmul(flat.foot, 0, leg.rest[3], 0, next, 0);
          upIn(next, his);
        } else {
          let n = 0;
          his[0] = 0;
          his[1] = 0;
          his[2] = 0;
          const one = [0, 0, 0];
          const count = (f: number): void => {
            for (let i = 0; i < 4; i++) at[i] = data.rotations[(f * J + hipsJ) * 4 + i];
            for (let c = 0; c < 3 + part; c++) {
              const joint = c < 3 ? leg.joints[c] : toeJ;
              if (joint >= 0) qmul(at, 0, data.rotations, (f * J + joint) * 4, next, 0);
              else qmul(at, 0, leg.rest[c], 0, next, 0);
              for (let i = 0; i < 4; i++) at[i] = next[i];
            }
            upIn(at, one);
            his[0] += one[0];
            his[1] += one[1];
            his[2] += one[2];
            n += 1;
          };
          // First where a walk has him on this foot alone: the middle frame of each stance
          // a walking take states, the other foot in the air (the foot lies flat there,
          // between its heel's landing and its heel's lift; a standing foot can be rolled
          // or on its toes, and a set stands its standing and its walking feet apart).
          for (const take of data.takes) {
            if (!take.statedContacts || take.module !== FLAT_MODULE) continue;
            let f = take.first;
            while (f <= take.last) {
              if (data.contacts[f * 2 + k] < 0.5) {
                f++;
                continue;
              }
              let z = f;
              while (z < take.last && data.contacts[(z + 1) * 2 + k] >= 0.5) z++;
              const mid = (f + z) >> 1;
              if (
                f > take.first &&
                z < take.last &&
                z - f + 1 >= FLAT_STANCE_S * fps &&
                data.contacts[mid * 2 + 1 - k] < 0.5
              )
                count(mid);
              f = z + 1;
            }
          }
          // Else where he stands still on both feet, upright.
          if (n === 0)
            for (const take of data.takes)
              for (let f = take.first + 1; f < take.last; f++) {
                const moved = Math.hypot(
                  data.hips[(f + 1) * 3] - data.hips[(f - 1) * 3],
                  data.hips[(f + 1) * 3 + 2] - data.hips[(f - 1) * 3 + 2],
                );
                if (moved * fps > 2 * STAND_STILL_MPS) continue;
                // (upright: a body lying still before a get-up is not standing)
                if (data.hips[f * 3 + 1] < STAND_TALL * tallest) continue;
                if (
                  take.statedContacts &&
                  (data.contacts[f * 2] < 0.5 || data.contacts[f * 2 + 1] < 0.5)
                )
                  continue;
                count(f);
              }
          const length = Math.hypot(his[0], his[1], his[2]);
          if (n === 0 || length < 1e-6) had = false;
          else for (let i = 0; i < 3; i++) his[i] /= length;
        }
        if (had) shortestTurn(hers, his, turns, (k * 2 + part) * 4);
      }
    }
    if (had) feetLaid = { joints, turns };
  }

  // The rig standing at rest, as a query's pose: the ankles against the hips over the floor.
  const standing = new Float32Array(MOTION_FEATURES - 12);
  const at = new Vector3();
  const hipsAt = root.worldToLocal(bone(names.hips).getWorldPosition(new Vector3()));
  for (const [k, leg] of names.legs.entries()) {
    root.worldToLocal(bone(leg.foot).getWorldPosition(at));
    standing[k * 3] = at.x - hipsAt.x;
    standing[k * 3 + 1] = at.y;
    standing[k * 3 + 2] = at.z - hipsAt.z;
  }

  const hipsRotation = new Float32Array(F * 4);
  const hipsPosition = new Float32Array(F * 3);
  const rootStep = new Float32Array(F * 3);
  const rootSpeed = new Float32Array(F);
  const contacts = new Uint8Array(F * 2);
  const down = new Float32Array(F * 2);
  const footYaw = new Float32Array(F * 2);
  const raw = new Float32Array(F * MOTION_FEATURES);
  const ahead = new Float32Array(F * 12);
  const matchable = new Uint8Array(F);

  // Per frame, in the take's own world.
  const yaw = new Float64Array(F);
  const rx = new Float64Array(F);
  const rz = new Float64Array(F);
  /** The hips over the ground in the take's world, as read and then with its travel brought to the feet's. */
  const hipsX = new Float64Array(F);
  const hipsZ = new Float64Array(F);
  const travel = new Float32Array(data.takes.length).fill(1);
  const ankle = [new Float32Array(F * 3), new Float32Array(F * 3)];
  /** The balls of the feet over the ground in the take's world (x, z): what stays put through a whole stance. */
  const ball = [new Float32Array(F * 2), new Float32Array(F * 2)];
  const footY = [new Float32Array(F), new Float32Array(F)];
  /**
   * Per foot and frame, where the floor is in the take's world if the foot stands on it:
   * the height of the lowest point of its sole (the ball less its height at rest, or the
   * heel), whichever way the foot is pitched.
   */
  const sole = [new Float32Array(F), new Float32Array(F)];
  /**
   * With a stand by her sole (`options.stand`), per foot and frame: the height of its
   * lowest sole point in the take's world, the ball (the ball joint less its height at
   * rest) or the heel's tip; then per frame the floor under the feet that count, and
   * which feet those are.
   */
  const low = [new Float32Array(bySole ? F : 0), new Float32Array(bySole ? F : 0)];
  const under = new Float64Array(bySole ? F : 0);
  const bears = new Uint8Array(bySole ? F * 2 : 0);
  /** With `'bearing'`: `frames x 2`, how much a bearing foot counts in the floor, 0 to 1 (`bearingLevel`). */
  const byBearing = options.stand === 'bearing';
  const say = new Float32Array(byBearing ? F * 2 : 0);
  /**
   * With `'bearing'`, per foot and frame: which sole point is the lowest (0 the heel's tip,
   * 1 the ball, 2 the toe's end), and how far over the ground each of the three is from
   * where it was the frame before (`bearingFeet`: a sole point swung past the floor is not
   * down).
   */
  const lowPoint = [new Uint8Array(byBearing ? F : 0), new Uint8Array(byBearing ? F : 0)];
  const soleStep = [
    new Float32Array(byBearing ? F * 3 : 0),
    new Float32Array(byBearing ? F * 3 : 0),
  ];
  const soleAt = new Float64Array(12);
  const soleWas = new Float64Array(12);
  const footSpeed = [new Float32Array(F), new Float32Array(F)];
  const floor = new Float64Array(F);
  /** The middle of the feet on the ground (the ankle and the ball), per frame: see step 3. */
  const middle = new Float64Array(F);
  const scratch = new Float64Array(F);
  /** `frames x 2`: how much each foot is ON THE GROUND, before the feet that travel over it are taken out. */
  const grounded = new Float32Array(F * 2);
  const q = [0, 0, 0, 1];
  const q2 = [0, 0, 0, 1];
  const q3 = [0, 0, 0, 1];
  const v = [0, 0, 0];
  const p = [0, 0, 0];
  const R = data.rotations;

  for (const take of data.takes) {
    const a = take.first;
    const b = take.last;
    // 1. The facing from the hips' own axis (left hip to right hip), the feet by the legs' chains.
    let turned = 0;
    for (let f = a; f <= b; f++) {
      const h = (f * J + hipsJ) * 4;
      const l0 = legs[0].offsets[0];
      const r0 = legs[1].offsets[0];
      qrotate(R, h, l0[0] - r0[0], l0[1] - r0[1], l0[2] - r0[2], v, 0);
      let heading = Math.atan2(-v[2], v[0]);
      if (f > a) {
        // Unwrapped: a turn right round stays one turn.
        heading = turned + wrapAngle(heading - turned);
      }
      turned = heading;
      yaw[f] = heading;
      hipsX[f] = data.hips[f * 3];
      hipsZ[f] = data.hips[f * 3 + 2];
      rx[f] = hipsX[f];
      rz[f] = hipsZ[f];
      for (let k = 0; k < 2; k++) {
        const leg = legs[k];
        q[0] = R[h];
        q[1] = R[h + 1];
        q[2] = R[h + 2];
        q[3] = R[h + 3];
        p[0] = data.hips[f * 3];
        p[1] = data.hips[f * 3 + 1];
        p[2] = data.hips[f * 3 + 2];
        let ankleY = 0;
        for (let c = 0; c < 4; c++) {
          const o = leg.offsets[c];
          qrotate(q, 0, o[0], o[1], o[2], v, 0);
          p[0] += v[0];
          p[1] += v[1];
          p[2] += v[2];
          if (c === 2) {
            ankle[k][f * 3] = p[0];
            ankle[k][f * 3 + 1] = p[1];
            ankle[k][f * 3 + 2] = p[2];
            ankleY = p[1];
          }
          if (c === 3) {
            ball[k][f * 2] = p[0];
            ball[k][f * 2 + 1] = p[2];
            // (`q` is the foot's own turn here: the heel goes with it)
            qrotate(q, 0, heel[k][0], heel[k][1], heel[k][2], v, 0);
            sole[k][f] = Math.min(p[1] - restBallY[k], ankleY + v[1]);
            if (bySole) {
              qrotate(q, 0, tip[k][0], tip[k][1], tip[k][2], v, 0);
              low[k][f] = Math.min(p[1] - restBallY[k], ankleY + v[1]);
            }
            if (byBearing) {
              // The three sole points over the ground, and which is the lowest: the heel's
              // tip, the ball, and the toe's end, which goes with the TOE joint's turn (as
              // the layer lays it when the feet are laid on her own sole: `layOwnFeet`).
              const o = k * 6;
              soleAt[o] = ankle[k][f * 3] + v[0];
              soleAt[o + 1] = ankle[k][f * 3 + 2] + v[2];
              soleAt[o + 2] = p[0];
              soleAt[o + 3] = p[2];
              soleAt[o + 4] = p[0];
              soleAt[o + 5] = p[2];
              let lowest = p[1] - restBallY[k] <= ankleY + v[1] ? 1 : 0;
              const end = toeEnd[k];
              if (end !== null) {
                const toeJ = toeJoints[k];
                if (toeJ < 0) qmul(q, 0, leg.rest[3], 0, q2, 0);
                else if (feetLaid === null) qmul(q, 0, R, (f * J + toeJ) * 4, q2, 0);
                else {
                  // (her foot's turn here is the take's times the laid one: the toe joint is
                  // laid as the take's foot x the take's toe x the toe's laid turn)
                  const S = feetLaid.turns;
                  q3[0] = -S[k * 8];
                  q3[1] = -S[k * 8 + 1];
                  q3[2] = -S[k * 8 + 2];
                  q3[3] = S[k * 8 + 3];
                  qmul(q, 0, q3, 0, q2, 0);
                  qmul(q2, 0, R, (f * J + toeJ) * 4, q3, 0);
                  qmul(q3, 0, S, k * 8 + 4, q2, 0);
                }
                qrotate(q2, 0, end[0], end[1], end[2], v, 0);
                soleAt[o + 4] = p[0] + v[0];
                soleAt[o + 5] = p[2] + v[2];
                const endY = p[1] + v[1] - restEndY[k];
                if (endY < low[k][f]) {
                  low[k][f] = endY;
                  lowest = 2;
                }
              }
              lowPoint[k][f] = lowest;
              for (let i = 0; i < 3; i++) {
                soleStep[k][f * 3 + i] =
                  f > a
                    ? Math.hypot(
                        soleAt[o + i * 2] - soleWas[o + i * 2],
                        soleAt[o + i * 2 + 1] - soleWas[o + i * 2 + 1],
                      )
                    : 0;
                soleWas[o + i * 2] = soleAt[o + i * 2];
                soleWas[o + i * 2 + 1] = soleAt[o + i * 2 + 1];
              }
            }
            break;
          }
          const joint = leg.joints[c];
          if (joint >= 0) qmul(q, 0, R, (f * J + joint) * 4, q2, 0);
          else qmul(q, 0, leg.rest[c], 0, q2, 0);
          q[0] = q2[0];
          q[1] = q2[1];
          q[2] = q2[2];
          q[3] = q2[3];
          // (with `feet: 'own'`: the foot as it is laid on her own stand's sole; the ball
          // and her sole's points go with it, the ankle does not move)
          if (c === 2 && feetLaid !== null) {
            qmul(q, 0, feetLaid.turns, k * 8, q2, 0);
            q[0] = q2[0];
            q[1] = q2[1];
            q[2] = q2[2];
            q[3] = q2[3];
          }
        }
        footY[k][f] = (ankleY + p[1]) / 2;
      }
    }
    // The root: the stride's sway out of the facing and the path.
    smooth(yaw, a, b, Math.round(0.25 * fps), scratch);
    smooth(rx, a, b, Math.round(0.15 * fps), scratch);
    smooth(rz, a, b, Math.round(0.15 * fps), scratch);

    // 2. The feet's speed, and which are down: stated, or still and low. The speed is the
    //    slower of the step to the next frame and the step from the last: a run's foot is
    //    down for two or three frames, and still over one of those steps. Read twice: once
    //    as the take states the body's travel, then again with the travel brought to what
    //    the feet carry (2b).
    for (let pass = 0; pass < 2; pass++) {
      for (let k = 0; k < 2; k++) {
        const A = ankle[k];
        const stepTo = (i: number, j: number): number =>
          Math.hypot(
            A[j * 3] - A[i * 3],
            A[j * 3 + 1] - A[i * 3 + 1],
            A[j * 3 + 2] - A[i * 3 + 2],
          ) * fps;
        for (let f = a; f <= b; f++)
          footSpeed[k][f] = Math.min(
            f < b ? stepTo(f, f + 1) : Infinity,
            f > a ? stepTo(f - 1, f) : Infinity,
          );
      }
      const window = Math.round(0.5 * fps);
      for (let f = a; f <= b; f++) {
        for (let k = 0; k < 2; k++) {
          // A foot is down when it is low AND still. Low: against the lowest either foot goes
          // in the second around this frame (a capture can drift off the floor, so no height
          // counts for the whole take): wholly down within 3 cm of it, not at all from 7 cm.
          // Still: the ankle's speed in the world against the body's own (a run's planted
          // foot still slips a little): wholly down under 0.5 m/s or 35 % of the body's
          // speed, not at all from 1.5 m/s or 90 % of it. The two multiplied; down from a half.
          let low = Infinity;
          for (let g = Math.max(a, f - window); g <= Math.min(b, f + window); g++)
            low = Math.min(low, footY[0][g], footY[1][g]);
          const e2 = Math.max(a, f - 2);
          const g2 = Math.min(b, f + 2);
          const body =
            g2 > e2
              ? (Math.hypot(hipsX[g2] - hipsX[e2], hipsZ[g2] - hipsZ[e2]) * fps) / (g2 - e2)
              : 0;
          const full = Math.max(0.5, 0.35 * body);
          const none = Math.max(1.5, 0.9 * body);
          const lowness = 1 - Math.min(1, Math.max(0, (footY[k][f] - low - 0.03) / 0.04));
          const stillness = 1 - Math.min(1, Math.max(0, (footSpeed[k][f] - full) / (none - full)));
          // A file's own contacts say when a foot is on the ground (and where between two
          // frames it lands and lifts), from its height; a foot on the ground that is
          // travelling over it (a shuffle, a pivot in a turn on the spot) is still not one
          // to hold, so the file's share counts only as far as the foot is still.
          down[f * 2 + k] = take.statedContacts
            ? data.contacts[f * 2 + k] * stillness
            : lowness * stillness;
          contacts[f * 2 + k] = down[f * 2 + k] >= 0.5 ? 1 : 0;
        }
      }
      if (pass === 1) break;
      // 2b. Do the feet account for the body's travel? While the body stands on one foot,
      //     the ball of that foot must be still in the world (the ankle is not: it travels
      //     on over the ball once the heel lifts). Where the ball slides forward instead,
      //     the body travels further than its legs carry it: the travel is scaled so that
      //     it does not. Read where the body is well under way (over 60 % of the take's top
      //     speed: not while it gathers or sheds speed) and the foot well inside its time
      //     on the ground. A take whose travel was already rebuilt from its feet reads 1.
      let slid = 0;
      let went = 0;
      let stood = 0;
      let top = 0;
      for (let f = a + 1; f < b; f++)
        top = Math.max(top, Math.hypot(rx[f + 1] - rx[f - 1], rz[f + 1] - rz[f - 1]) * (fps / 2));
      for (let f = a + 1; f < b; f++) {
        const vx = (rx[f + 1] - rx[f - 1]) * (fps / 2);
        const vz = (rz[f + 1] - rz[f - 1]) * (fps / 2);
        const speed = Math.hypot(vx, vz);
        if (speed < 0.3 || speed < 0.6 * top) continue;
        for (let k = 0; k < 2; k++) {
          if (contacts[f * 2 + k] === 0 || contacts[f * 2 + 1 - k] === 1) continue;
          const e = Math.max(a, f - 2);
          const g = Math.min(b, f + 2);
          if (contacts[e * 2 + k] === 0 || contacts[g * 2 + k] === 0) continue;
          const B = ball[k];
          slid +=
            (B[(f + 1) * 2] - B[(f - 1) * 2]) * (fps / 2) * vx +
            (B[(f + 1) * 2 + 1] - B[(f - 1) * 2 + 1]) * (fps / 2) * vz;
          went += speed * speed;
          stood += 1;
        }
      }
      //     (A guard, not a correction of every take: within 8 % the feet and the body are
      //     taken to agree, and a take whose file says that was already done is left alone:
      //     nothing is changed.)
      let share = stood >= 8 && went > 0 ? Math.min(1.1, Math.max(0.6, 1 - slid / went)) : 1;
      //     A take of the `actions` part is left alone too: where it puts the body is where
      //     its object is.
      if (Math.abs(share - 1) < 0.08 || take.travelOverFeet || take.module === 'actions') share = 1;
      travel[data.takeOf[a]] = share;
      if (share === 1) break;
      //     Only the travel made while a foot is down counts as too long: between two
      //     frames with no foot on the ground (a run's flight, a jump, a hurdle) the body's
      //     travel is its own, and nothing there says otherwise. What the time on the
      //     ground takes off is then spread evenly over the take (taken off the stances
      //     alone, the body would stop and go at every step).
      let onGround = 0;
      let inAll = 0;
      for (let f = a + 1; f <= b; f++) {
        const step = Math.hypot(rx[f] - rx[f - 1], rz[f] - rz[f - 1]);
        inAll += step;
        if (
          contacts[f * 2] === 1 ||
          contacts[f * 2 + 1] === 1 ||
          contacts[(f - 1) * 2] === 1 ||
          contacts[(f - 1) * 2 + 1] === 1
        )
          onGround += step;
      }
      share = inAll > 0 ? 1 - ((1 - share) * onGround) / inAll : 1;
      travel[data.takeOf[a]] = share;
      for (let f = b; f >= a; f--) {
        const sx = (1 - share) * (rx[f] - rx[a]);
        const sz = (1 - share) * (rz[f] - rz[a]);
        for (let k = 0; k < 2; k++) {
          ankle[k][f * 3] -= sx;
          ankle[k][f * 3 + 2] -= sz;
          ball[k][f * 2] -= sx;
          ball[k][f * 2 + 1] -= sz;
        }
        hipsX[f] -= sx;
        hipsZ[f] -= sz;
        rx[f] -= sx;
        rz[f] -= sz;
      }
    }
    // 3. The floor per stance, read two ways; which one sets the hips over this rig's floor
    //    is decided once the gaits are read (see "the hips over the floor" below).
    //    For a RUN, here: a foot cannot go under the floor it stands on, so the floor under
    //    a stance is the LOWEST its sole goes while it is on the ground (looked for half a
    //    second either way), and under two feet the lower of theirs. A run's foot is pitched
    //    heel up through nearly its whole stance: its middle is well over the floor its
    //    ball stands on, and a floor read from the middle leaves the ball under it by up to
    //    half the heel's rise (3 to 4 cm). Carried across the frames in the air, then
    //    smoothed from below (the lowest within the smoothing's own reach first), so the
    //    smoothing never lifts the floor over a foot.
    const within = Math.round(0.5 * fps);
    let known = -1;
    for (let f = a; f <= b; f++) {
      let level = Infinity;
      for (let k = 0; k < 2; k++) {
        if (contacts[f * 2 + k] === 0) continue;
        for (let g = f; g >= Math.max(a, f - within) && contacts[g * 2 + k] === 1; g--)
          level = Math.min(level, sole[k][g]);
        for (let g = f + 1; g <= Math.min(b, f + within) && contacts[g * 2 + k] === 1; g++)
          level = Math.min(level, sole[k][g]);
      }
      if (level === Infinity) {
        floor[f] = NaN;
        continue;
      }
      floor[f] = level;
      if (known < 0) for (let g = a; g < f; g++) floor[g] = floor[f];
      else
        for (let g = known + 1; g < f; g++)
          floor[g] = floor[known] + ((floor[f] - floor[known]) * (g - known)) / (f - known);
      known = f;
    }
    if (known < 0) {
      // No foot ever down: the lowest the feet reach is the floor.
      let low = Infinity;
      for (let f = a; f <= b; f++) low = Math.min(low, sole[0][f], sole[1][f]);
      for (let f = a; f <= b; f++) floor[f] = low;
    } else for (let f = known + 1; f <= b; f++) floor[f] = floor[known];
    const spread = Math.round(0.2 * fps);
    lowest(floor, a, b, spread, scratch);
    smooth(floor, a, b, spread, scratch);
    //    For a WALK and a stand, as it always was: the MIDDLE of the feet on the ground (the
    //    ankle and the ball), frame by frame. A flat foot stands exactly on the floor by it
    //    through the middle of its stance, whatever a read leaves between the hips and the
    //    foot, and the walk as it was accepted plays by this reading: its rise and fall,
    //    its foot kept down to the end of the push-off. (It has the heel a few centimetres
    //    in the floor for the three frames of a heel strike; taking that out moves the
    //    hips or bends the knee at the landing, which is the walk's look and not this
    //    reading's to change.)
    //    The gaits are read from the hips over that middle too (with a flat foot under
    //    them the hips read high, with a foot pitched heel up under them, low: it tells a
    //    walk from a run well), and a pose is matched by its ankles' heights over it. So
    //    how a run's floor is read changes where a running body is DRAWN, and nothing of
    //    which take plays when.
    known = -1;
    for (let f = a; f <= b; f++) {
      let sum = 0;
      let n = 0;
      for (let k = 0; k < 2; k++)
        if (contacts[f * 2 + k] === 1) {
          sum += footY[k][f];
          n += 1;
        }
      if (n === 0) {
        middle[f] = NaN;
        continue;
      }
      middle[f] = sum / n;
      if (known < 0) for (let g = a; g < f; g++) middle[g] = middle[f];
      else
        for (let g = known + 1; g < f; g++)
          middle[g] = middle[known] + ((middle[f] - middle[known]) * (g - known)) / (f - known);
      known = f;
    }
    if (known < 0) {
      let low = Infinity;
      for (let f = a; f <= b; f++) low = Math.min(low, footY[0][f], footY[1][f]);
      for (let f = a; f <= b; f++) middle[f] = low;
    } else for (let f = known + 1; f <= b; f++) middle[f] = middle[known];
    smooth(middle, a, b, spread, scratch);
    //    When the table is told to (`options.stand`), a walk and a stand are DRAWN stood on
    //    HER sole instead: the floor is where the lowest sole point of a foot that counts
    //    is (its ball or its heel's tip), frame by frame, smoothed like the middle.
    //    `'sole'`: the feet marked down count, the lower of the two. `'bearing'`: the sole
    //    has the toe's end as a third point, and a foot counts for as long as it BEARS,
    //    whatever its mark says: the mark is only the place to look (`bearingFeet`): from
    //    the frame its sole is down where it lands (the mark comes on once the ankle is
    //    still, often after the heel is down) until its lowest point is off where it stood
    //    (the mark often ends as the heel lifts and the ankle moves on: the push-off over
    //    the planted toes comes after it). And where both feet bear and do not agree about
    //    the floor, the floor goes from the one to the other eased over the time they
    //    share (`bearingLevel`), so the body is stood on the rear toes as the front foot
    //    lands and on the front foot as the rear toes leave. A foot in the air is never
    //    within reach of where it stood and slow over the ground, so a flight stays a
    //    flight. The marks themselves are not touched: this list is the stand's alone.
    if (bySole) {
      for (let f = a * 2; f <= b * 2 + 1; f++) bears[f] = contacts[f];
      if (options.stand === 'bearing') {
        bearingFeet(bears, low, lowPoint, soleStep, fps, contacts, a, b);
        bearingLevel(under, low, bears, say, a, b, Math.max(1, Math.round(BEAR_EASE_S * fps)));
      } else soleLevel(under, low, bears, a, b);
      smooth(under, a, b, spread, scratch);
    }

    // 3b. On the ground is not yet planted. A foot the file says is down can still be
    //     travelling over the ground: the step out to the side that opens a start to the
    //     left or the right, a shuffle, a pivot in a turn on the spot, the first step
    //     leaving late. Held where it first stood, such a foot is dragged at the end of its
    //     leash (20 to 28 cm over the ground in a start to the left), its leg twisted, and
    //     the pelvis pulled down to it (15 cm at the first step after the turn).
    //     So, once a foot has come to rest in a contact, a stretch in which it moves on
    //     again FASTER THAN THE BODY ITSELF (and than `STEP_MPS`), for `STEP_M` or more
    //     over the ground, is a step: the foot is not down there, and is held again from
    //     where it next comes to rest. (A planted foot that slips under a moving body is
    //     slower than the body; the heel-to-toe roll does not move the ball.)
    //     Where the foot moves and how fast is the take's own word when it states it
    //     (`pivot`, `footSpeedMps`: the reading's measure of the foot itself); a take that
    //     does not is read off the ball of the foot as the rig plays it. The reading's
    //     `pivot` alone is not the answer: it is every contact frame over a quarter of a
    //     metre a second, so every landing still gliding in and nearly every frame of a
    //     run's stance, and a foot let go there is never held, nor its step said.
    //     The gaits and the floor above are read from the feet on the ground, as before.
    for (let f = a; f <= b; f++) {
      grounded[f * 2] = down[f * 2];
      grounded[f * 2 + 1] = down[f * 2 + 1];
    }
    const pause = Math.round(PAUSE_S * fps);
    const stated =
      take.statedPivot === true && data.pivot !== undefined && data.footSpeed !== undefined;
    const statedMoves = stated ? data.pivot : undefined;
    const statedSpeed = stated ? data.footSpeed : undefined;
    // (the take's own measure is of the feet as read: against the body's speed as read)
    const asRead = 1 / Math.max(0.5, travel[data.takeOf[a]]);
    for (let k = 0; k < 2; k++) {
      const B = ball[k];
      // The foot's speed over the ground at a frame, and the body's.
      const over = (f: number): number => {
        if (statedSpeed !== undefined) return statedSpeed[f * 2 + k];
        const e = Math.max(a, f - 1);
        const g = Math.min(b, f + 1);
        return g > e
          ? (Math.hypot(B[g * 2] - B[e * 2], B[g * 2 + 1] - B[e * 2 + 1]) * fps) / (g - e)
          : 0;
      };
      const body = (f: number): number => {
        const e = Math.max(a, f - 2);
        const g = Math.min(b, f + 2);
        const speed =
          g > e ? (Math.hypot(hipsX[g] - hipsX[e], hipsZ[g] - hipsZ[e]) * fps) / (g - e) : 0;
        return stated ? speed * asRead : speed;
      };
      const moving = (f: number): boolean =>
        statedMoves !== undefined
          ? statedMoves[f * 2 + k] >= 0.5
          : over(f) > Math.max(REST_MPS, REST_SHARE * body(f));
      let f = a;
      while (f <= b) {
        if (contacts[f * 2 + k] === 0) {
          f += 1;
          continue;
        }
        let end = f;
        while (end < b && contacts[(end + 1) * 2 + k] === 1) end += 1;
        // (from where it first comes to rest: until then it is gliding in to land)
        let g = f;
        while (g <= end && moving(g)) g += 1;
        while (g <= end) {
          if (!moving(g)) {
            g += 1;
            continue;
          }
          // (one stretch through any pause shorter than `PAUSE_S`: a foot that shuffles
          // on within a tenth of a second has not come to rest between)
          let last = g;
          let stepping = false;
          for (let h = g; h <= end && h - last <= pause; h++) {
            if (!moving(h)) continue;
            if (over(h) > Math.max(STEP_MPS, body(h))) stepping = true;
            last = h;
          }
          const from = Math.max(a, g - 1);
          const to = Math.min(b, last + 1);
          const far = Math.hypot(B[to * 2] - B[from * 2], B[to * 2 + 1] - B[from * 2 + 1]);
          if (stepping && far >= STEP_M)
            for (let h = g; h <= last; h++) {
              down[h * 2 + k] = 0;
              contacts[h * 2 + k] = 0;
            }
          g = last + 1;
        }
        f = end + 1;
      }
    }

    // 4. Against the root: the hips, the step to the next frame, the features.
    const ends = Math.hypot(rx[b] - rx[Math.max(a, b - 10)], rz[b] - rz[Math.max(a, b - 10)]);
    const endsStanding = (ends * fps) / 10 < 0.3;
    for (let f = a; f <= b; f++) {
      const cos = Math.cos(yaw[f]);
      const sin = Math.sin(yaw[f]);
      // (by the middle of the feet on the ground; a run's frames are set again below)
      const lift = restFootY - middle[f];
      const toLocal = (x: number, z: number, out: Float32Array, o: number): void => {
        out[o] = x * cos - z * sin;
        out[o + 1] = x * sin + z * cos;
      };
      // the hips against the root
      const hx = hipsX[f] - rx[f];
      const hz = hipsZ[f] - rz[f];
      hipsPosition[f * 3] = hx * cos - hz * sin;
      // (drawn by her sole when the table is told to, `options.stand`; the features below
      // keep the middle: a pose is matched by the same numbers either way)
      hipsPosition[f * 3 + 1] = data.hips[f * 3 + 1] + (bySole ? -under[f] : lift);
      hipsPosition[f * 3 + 2] = hx * sin + hz * cos;
      q[0] = 0;
      q[1] = Math.sin(-yaw[f] / 2);
      q[2] = 0;
      q[3] = Math.cos(-yaw[f] / 2);
      qmul(q, 0, R, (f * J + hipsJ) * 4, hipsRotation, f * 4);
      // the step to the next frame
      const g = Math.min(b, f + 1);
      const e = Math.max(a, f - 1);
      const sx = rx[g] - rx[f];
      const sz = rz[g] - rz[f];
      rootStep[f * 3] = sx * cos - sz * sin;
      rootStep[f * 3 + 1] = sx * sin + sz * cos;
      rootStep[f * 3 + 2] = yaw[g] - yaw[f];
      rootSpeed[f] = g > e ? (Math.hypot(rx[g] - rx[e], rz[g] - rz[e]) * fps) / (g - e) : 0;
      // the features: the path ahead
      const o = f * MOTION_FEATURES;
      for (let h = 0; h < 3; h++) {
        const t = Math.min(b, f + Math.round(MOTION_HORIZONS[h] * fps));
        toLocal(rx[t] - rx[f], rz[t] - rz[f], raw, o + h * 2);
        const turn = yaw[t] - yaw[f];
        raw[o + 6 + h * 2] = Math.sin(turn);
        raw[o + 6 + h * 2 + 1] = Math.cos(turn);
        ahead[f * 12 + h * 2] = raw[o + h * 2];
        ahead[f * 12 + h * 2 + 1] = raw[o + h * 2 + 1];
        ahead[f * 12 + 6 + h * 2] = raw[o + 6 + h * 2];
        ahead[f * 12 + 6 + h * 2 + 1] = raw[o + 6 + h * 2 + 1];
      }
      // the feet's places and speeds, the hips' speed, in the root's frame
      const span = (g - e) / fps;
      for (let k = 0; k < 2; k++) {
        const A = ankle[k];
        const x = A[f * 3] - rx[f];
        const z = A[f * 3 + 2] - rz[f];
        raw[o + 12 + k * 3] = x * cos - z * sin;
        raw[o + 12 + k * 3 + 1] = A[f * 3 + 1] + lift;
        raw[o + 12 + k * 3 + 2] = x * sin + z * cos;
        const vx = span > 0 ? (A[g * 3] - A[e * 3]) / span : 0;
        const vy = span > 0 ? (A[g * 3 + 1] - A[e * 3 + 1]) / span : 0;
        const vz = span > 0 ? (A[g * 3 + 2] - A[e * 3 + 2]) / span : 0;
        raw[o + 18 + k * 3] = vx * cos - vz * sin;
        raw[o + 18 + k * 3 + 1] = vy;
        raw[o + 18 + k * 3 + 2] = vx * sin + vz * cos;
        // (how the foot points over the floor: its ankle to its ball, against the facing)
        const B = ball[k];
        footYaw[f * 2 + k] = wrapAngle(
          Math.atan2(B[f * 2] - A[f * 3], B[f * 2 + 1] - A[f * 3 + 2]) - yaw[f],
        );
      }
      const H = data.hips;
      const hvx = span > 0 ? (hipsX[g] - hipsX[e]) / span : 0;
      const hvy = span > 0 ? (H[g * 3 + 1] - H[e * 3 + 1]) / span : 0;
      const hvz = span > 0 ? (hipsZ[g] - hipsZ[e]) / span : 0;
      raw[o + 24] = hvx * cos - hvz * sin;
      raw[o + 25] = hvy;
      raw[o + 26] = hvx * sin + hvz * cos;
      // A search may land here when the take goes on for the whole second ahead, or ends
      // standing (its last pose is then its future); never on its last two frames.
      const reach = f + Math.round(MOTION_HORIZONS[2] * fps) <= b;
      matchable[f] = f <= b - 2 && (reach || endsStanding) ? 1 : 0;
    }
  }

  // Normalise: each feature about its mean, each group by its own spread, times its weight.
  // The mean and the spread are measured over the frames a search can land on, WITHOUT the
  // takes of a sprint part: a sprint's frames go at up to twice a run's speed, and measured
  // with the rest they widen the spread of the paths, so that every search among walking
  // and running frames weighs path against pose a little differently and some pick another
  // start or stop. A set's walk and run must not change because a sprint was added to it.
  // The sprint's own frames are scaled by the same numbers as every other frame. (A set
  // that is nothing but a sprint part is measured over what it has.)
  // The same for any take the set says is not counted (`counted: false`): a take added to a
  // set that way is weighed by the numbers of the takes that were there, and leaves them as
  // they were, so no earlier choice changes because the set grew.
  const mean = new Float32Array(MOTION_FEATURES);
  const scale = new Float32Array(MOTION_FEATURES);
  const spread = new Float64Array(MOTION_FEATURES);
  const measured = new Uint8Array(F);
  let count = 0;
  for (let pass = 0; pass < 2 && count === 0; pass++)
    for (let f = 0; f < F; f++) {
      const take = data.takes[data.takeOf[f]];
      const apart =
        pass === 0 &&
        (take.module === MOTION_SPRINT_MODULE ||
          take.counted === false ||
          take.stopStyle !== undefined ||
          take.turnUnderWay !== undefined);
      measured[f] = matchable[f] === 1 && !apart ? 1 : 0;
      count += measured[f];
    }
  if (count === 0) throw new Error('motion: the set has no frame a search can land on');
  for (let f = 0; f < F; f++) {
    if (measured[f] === 0) continue;
    for (let i = 0; i < MOTION_FEATURES; i++) mean[i] += raw[f * MOTION_FEATURES + i];
  }
  for (let i = 0; i < MOTION_FEATURES; i++) mean[i] /= count;
  for (let f = 0; f < F; f++) {
    if (measured[f] === 0) continue;
    for (let i = 0; i < MOTION_FEATURES; i++) {
      const d = raw[f * MOTION_FEATURES + i] - mean[i];
      spread[i] += d * d;
    }
  }
  const groups: readonly (readonly [number, number, number])[] = [
    [0, 6, weights.path],
    [6, 12, weights.facing],
    [12, 18, weights.feet],
    [18, 24, weights.feetSpeed],
    [24, 27, weights.hipsSpeed],
  ];
  for (const [from, to, weight] of groups) {
    let total = 0;
    for (let i = from; i < to; i++) total += Math.sqrt(spread[i] / count);
    const std = total / (to - from);
    for (let i = from; i < to; i++) scale[i] = std > 1e-6 ? weight / std : 0;
  }
  const features = new Float32Array(F * MOTION_FEATURES);
  for (let f = 0; f < F; f++)
    for (let i = 0; i < MOTION_FEATURES; i++)
      features[f * MOTION_FEATURES + i] = (raw[f * MOTION_FEATURES + i] - mean[i]) * scale[i];
  // The set's fallback takes: every frame of one costs a search a little before it is compared.
  const penalty = new Float32Array(F);
  for (const take of data.takes)
    if (take.fallback) penalty.fill(MOTION_FALLBACK_COST, take.first, take.last + 1);
  // The frames of the takes the set does not count (`counted: false`): see `treeOver`.
  const uncounted = new Uint8Array(F);
  for (const take of data.takes)
    if (take.counted === false || take.stopStyle !== undefined || take.turnUnderWay !== undefined)
      uncounted.fill(1, take.first, take.last + 1);
  // The hips' height and the ankles against the root, for reading the gaits.
  const hipsHeight = new Float32Array(F);
  const feetAt = new Float32Array(F * 6);
  const turnOf = new Float32Array(F);
  for (let f = 0; f < F; f++) {
    turnOf[f] = rootStep[f * 3 + 2];
    // (over the middle of the feet on the ground, whatever sets a run's hips: see step 3)
    hipsHeight[f] = data.hips[f * 3 + 1] + restFootY - middle[f];
    for (let i = 0; i < 6; i++) feetAt[f * 6 + i] = raw[f * MOTION_FEATURES + 12 + i];
  }
  // (read from the feet on the ground: a foot stepping low over it is no flight, no stride)
  const gaits = readMotionGaits(data, rootSpeed, grounded, {
    hipsHeight,
    feet: feetAt,
    turn: turnOf,
  });
  // The hips over the floor. A walk and a stand keep the reading they were given above (the
  // middle of the feet on the ground). Where the body RUNS the floor is the lowest the sole
  // goes instead (step 3), so the ball of a running foot stands on it and not 3 to 4 cm in
  // it; eased from one reading to the other over a fifth of a second either side.
  const running = new Float64Array(F);
  for (const take of data.takes) {
    let any = false;
    for (let f = take.first; f <= take.last; f++) {
      // (a sprinting body's floor is read as a running one's)
      running[f] = gaits.now[f] >= GAIT_RUN ? 1 : 0;
      if (running[f] === 1) any = true;
    }
    if (!any) continue;
    smooth(running, take.first, take.last, Math.round(0.2 * fps), scratch);
    for (let f = take.first; f <= take.last; f++) {
      // (a walk's and a stand's share by her sole when the table is told to,
      // `options.stand`; a run's floor is the same either way)
      const walked = bySole ? -under[f] : restFootY - middle[f];
      hipsPosition[f * 3 + 1] =
        data.hips[f * 3 + 1] + (1 - running[f]) * walked + running[f] * -floor[f];
    }
  }
  // With a stand by every bearing foot, its own bound: the hips are never drawn changing
  // height between two frames by more than the take's own largest change (the floor's
  // changes, added to the take's fastest frames, would make a fall into a quick stop or a
  // step in a turn on the spot faster than it was performed). What is held back is left on
  // a foot until the hips catch up, a frame or two. Never under `BEAR_SLEW_MPS`: a body
  // that stands still is still followed when its floor drifts. A run's own frames are not
  // touched (its floor is the run's reading, the same whatever is stated).
  if (byBearing)
    for (const take of data.takes) {
      let most = BEAR_SLEW_MPS / fps;
      for (let f = take.first; f < take.last; f++)
        most = Math.max(most, Math.abs(data.hips[(f + 1) * 3 + 1] - data.hips[f * 3 + 1]));
      for (let f = take.first + 1; f <= take.last; f++) {
        if (running[f] === 1 && running[f - 1] === 1) continue;
        const was = hipsPosition[(f - 1) * 3 + 1];
        hipsPosition[f * 3 + 1] = Math.min(
          was + most,
          Math.max(was - most, hipsPosition[f * 3 + 1]),
        );
      }
    }
  // What each frame still does before its take next stands.
  const toStand = new Float32Array(F * 2);
  for (const take of data.takes) {
    let travel = -1;
    let turn = 0;
    for (let f = take.last; f >= take.first; f--) {
      if (gaits.now[f] === GAIT_STAND) {
        travel = 0;
        turn = 0;
      } else {
        if (travel >= 0) travel += Math.hypot(rootStep[f * 3], rootStep[f * 3 + 1]);
        turn += rootStep[f * 3 + 2];
      }
      toStand[f * 2] = travel;
      toStand[f * 2 + 1] = turn;
    }
  }

  // The turns on the spot the set marks: read for how far each turns the body on this rig,
  // taken out of the search (a quick pivot's hips travel fast enough to be read as a walk
  // or a run), and the stand before each made no move-off into a walk or a run.
  const turns: MotionSpotTurn[] = [];
  const turnAt = new Int16Array(F).fill(-1);
  const turnLeft = new Float32Array(F);
  const leaving =
    MOTION_SERVES.enterWalk |
    MOTION_SERVES.enterRun |
    MOTION_SERVES.enterSprint |
    MOTION_SERVES.walk |
    MOTION_SERVES.run |
    MOTION_SERVES.sprint;
  for (const [t, take] of data.takes.entries()) {
    for (const mark of take.turns ?? []) {
      let turn = 0;
      for (let f = mark.to - 1; f >= mark.from; f--) {
        turn += rootStep[f * 3 + 2];
        turnLeft[f] = turn;
        turnAt[f] = turns.length;
      }
      // (The stand the turn begins in, as the gaits were read: it may end a few frames
      // before the file's own last standing frame.)
      let stand = mark.from;
      while (stand > take.first && stand > mark.from - fps / 2 && gaits.now[stand] !== GAIT_STAND)
        stand -= 1;
      for (let f = stand + 1; f < mark.to; f++) {
        if (matchable[f] === 1) count -= 1;
        matchable[f] = 0;
      }
      // (That stand is a place to stand, heading nowhere. Read off the joints it heads into
      // a walk or a run, the pivot's hips travelling as they do.)
      for (let f = stand; f >= take.first && gaits.now[f] === GAIT_STAND; f--) {
        gaits.toward[f] = GAIT_STAND;
        gaits.serves[f] = (gaits.serves[f] & ~leaving) | MOTION_SERVES.stand;
      }
      turns.push({
        take: t,
        from: mark.from,
        to: mark.to,
        turn,
        quick: mark.quick,
        seconds: (mark.to - mark.from) / fps,
      });
    }
  }
  if (turns.length > 0) {
    // (how many frames a body may enter a walk, a run or a sprint at, counted again)
    const entries = gaits.entries as number[];
    entries[GAIT_WALK] = 0;
    entries[GAIT_RUN] = 0;
    entries[GAIT_SPRINT] = 0;
    for (let f = 0; f < F; f++) {
      if (data.takes[data.takeOf[f]].stopStyle !== undefined) continue;
      if ((gaits.serves[f] & MOTION_SERVES.enterWalk) !== 0) entries[GAIT_WALK] += 1;
      if ((gaits.serves[f] & MOTION_SERVES.enterRun) !== 0) entries[GAIT_RUN] += 1;
      if ((gaits.serves[f] & MOTION_SERVES.enterSprint) !== 0) entries[GAIT_SPRINT] += 1;
    }
  }

  // The takes that state a stop style are stops of that style and nothing else: taken out of
  // every search, their frames kept apart for a body asked to stand in that style.
  const stopStyle = new Uint8Array(F);
  const stopStylePace = new Float32Array(MOTION_STOP_STYLES.length);
  for (const take of data.takes) {
    if (take.stopStyle === undefined) continue;
    const code = MOTION_STOP_STYLES.indexOf(take.stopStyle);
    // (its run-in: the fastest it goes on its way to its stand)
    let top = 0;
    for (let f = take.first; f <= take.last; f++)
      if (gaits.toward[f] === GAIT_STAND && toStand[f * 2] > 0) top = Math.max(top, rootSpeed[f]);
    for (let f = take.first; f <= take.last; f++) {
      if (
        matchable[f] === 1 &&
        gaits.toward[f] === GAIT_STAND &&
        gaits.now[f] !== GAIT_STAND &&
        toStand[f * 2] > 0 &&
        rootSpeed[f] >= MOTION_STOP_ENTRY * top
      )
        stopStyle[f] = code;
      matchable[f] = 0;
    }
    if (top > 0)
      stopStylePace[code] = stopStylePace[code] > 0 ? Math.min(stopStylePace[code], top) : top;
  }
  // The takes that state a turn under way at a run are that turn and nothing else: taken
  // out of every search, so no plain run plays their running steps; a walk sent to a spot
  // enters one by its frame.
  for (const take of data.takes)
    if (take.turnUnderWay !== undefined) matchable.fill(0, take.first, take.last + 1);

  return {
    data,
    hipsJoint: hipsJ,
    hipsRotation,
    hipsPosition,
    rootStep,
    rootSpeed,
    travel,
    contacts,
    down,
    footYaw,
    features,
    mean,
    scale,
    standing,
    ahead,
    matchable,
    stopStyle,
    stopStylePace,
    penalty,
    matchableCount: count,
    tree: treeOver(features, matchable, F, uncounted),
    gaits,
    toStand,
    turns,
    turnAt,
    turnLeft,
    starts: readMotionStarts(gaits, {
      fps,
      takes: data.takes,
      rootStep,
      rootSpeed,
      toStand,
      matchable,
      turnAt,
    }),
    ...(feetLaid !== null ? { feet: feetLaid } : {}),
    buildMs: (typeof performance === 'undefined' ? 0 : performance.now()) - started,
  };
}

/** What a search found. */
export interface MotionMatch {
  /** The frame, or -1 when the table has none to land on. */
  frame: number;
  /** Its cost: the squared distance between its features and the query's. */
  cost: number;
}

/**
 * Find the frame whose features are nearest a query. Every matchable frame is a candidate,
 * but the frames are looked at through the table's tree of boxes ({@link MotionTable.tree}):
 * the leaf nearest the query first, and a branch is passed over whole when its box is
 * already further from the query than the best frame found. The answer is the one a look
 * at every frame gives (of two frames that cost the same, the earlier), many times sooner.
 *
 * @param table The table.
 * @param query The query, raw (metres, metres a second, sines and cosines): `MOTION_FEATURES` numbers.
 * @param scaled Scratch of `MOTION_FEATURES` numbers: the query as the table scales it.
 * @param out Filled with the best frame and its cost.
 * @param slowerThan Only frames whose root moves slower than this (metres a second) are
 *   looked at: a body that stands may only land where a take is itself still standing or just
 *   moving off, never on a frame already in motion.
 * @param serves Only frames that serve this are looked at: bits of `MOTION_SERVES` (a
 *   request to walk is answered with frames heading to a walk, never with a run that passes
 *   through a walk's speed while it slows). 0, the default: every frame.
 * @param steady How much a frame with little steady going left costs (times
 *   `gaits.unsteady`): above 0 for a body asked to keep going as it is, so it settles on a
 *   take's long steady stretch. 0, the default: nothing.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { MOTION_FEATURES, searchMotion } from 'gameable/animation';
 *
 * const query = new Float32Array(MOTION_FEATURES); // a stand: nothing moves, the feet under the hips
 * const match = searchMotion(table, query, new Float32Array(MOTION_FEATURES), { frame: -1, cost: 0 });
 * console.log(table.data.takes[table.data.takeOf[match.frame]].name);
 * ```
 */
export function searchMotion(
  table: MotionTable,
  query: ArrayLike<number>,
  scaled: Float32Array,
  out: MotionMatch,
  slowerThan = Infinity,
  serves = 0,
  steady = 0,
): MotionMatch {
  const N = MOTION_FEATURES;
  const rootSpeed = table.rootSpeed;
  const served = table.gaits.serves;
  const unsteady = table.gaits.unsteady;
  for (let i = 0; i < N; i++) scaled[i] = (query[i] - table.mean[i]) * table.scale[i];
  let best = Infinity;
  let bestFrame = -1;
  const tree = table.tree;
  // The query on the tree's axes (a turn: every distance stays what it was).
  const axes = tree.axes;
  const turned = searchTurned;
  for (let a = 0; a < N; a++) {
    let sum = 0;
    const o = a * N;
    for (let i = 0; i < N; i++) sum += axes[o + i] * scaled[i];
    turned[a] = sum;
  }
  const features = tree.turned;
  const matchable = table.matchable;
  const penalty = table.penalty;
  const box = tree.box;
  const children = tree.children;
  const range = tree.range;
  const order = tree.order;
  let top = 0;
  if (order.length > 0) {
    searchNodes[0] = 0;
    searchNear[0] = 0;
    top = 1;
  }
  while (top > 0) {
    top -= 1;
    const node = searchNodes[top];
    // (found something nearer since this box was put aside)
    if (searchNear[top] > best) continue;
    const left = children[node * 2];
    if (left < 0) {
      const end = range[node * 2 + 1];
      for (let k = range[node * 2]; k < end; k++) {
        const f = order[k];
        // (a frame taken out of the search since the tree was made is honoured)
        if (matchable[f] === 0 || rootSpeed[f] >= slowerThan) continue;
        if (serves !== 0 && (served[f] & serves) === 0) continue;
        const o = k * N;
        let cost = steady * unsteady[f] + penalty[f];
        if (cost > best) continue;
        for (let i = 0; i < N; i++) {
          const d = features[o + i] - turned[i];
          cost += d * d;
          if (cost > best) break;
        }
        if (cost < best || (cost === best && f < bestFrame)) {
          best = cost;
          bestFrame = f;
        }
      }
      continue;
    }
    // How near each child's box is; the nearer is looked at first.
    const right = children[node * 2 + 1];
    let nearLeft = 0;
    let nearRight = 0;
    const ol = left * N * 2;
    const or = right * N * 2;
    // (the axes are in the order the frames differ along them: a box that is far is seen
    // to be far within its first few numbers, and the sum stops there)
    for (let i = 0; i < N && nearLeft <= best; i++) {
      const q = turned[i];
      const d = q < box[ol + i] ? box[ol + i] - q : q > box[ol + N + i] ? q - box[ol + N + i] : 0;
      nearLeft += d * d;
    }
    for (let i = 0; i < N && nearRight <= best; i++) {
      const q = turned[i];
      const d = q < box[or + i] ? box[or + i] - q : q > box[or + N + i] ? q - box[or + N + i] : 0;
      nearRight += d * d;
    }
    if (nearLeft <= nearRight) {
      if (nearRight <= best) {
        searchNodes[top] = right;
        searchNear[top++] = nearRight;
      }
      if (nearLeft <= best) {
        searchNodes[top] = left;
        searchNear[top++] = nearLeft;
      }
    } else {
      if (nearLeft <= best) {
        searchNodes[top] = left;
        searchNear[top++] = nearLeft;
      }
      if (nearRight <= best) {
        searchNodes[top] = right;
        searchNear[top++] = nearRight;
      }
    }
  }
  out.frame = bestFrame;
  out.cost = best;
  return out;
}

/**
 * What one frame costs against a query (the same measure as {@link searchMotion}).
 *
 * @param table The table.
 * @param frame The frame.
 * @param scaled The query as the table scales it (what `searchMotion` left in its scratch).
 * @param steady As for {@link searchMotion}.
 * @returns The squared distance.
 */
export function motionCost(
  table: MotionTable,
  frame: number,
  scaled: ArrayLike<number>,
  steady = 0,
): number {
  const o = frame * MOTION_FEATURES;
  let cost = steady * table.gaits.unsteady[frame] + table.penalty[frame];
  for (let i = 0; i < MOTION_FEATURES; i++) {
    const d = table.features[o + i] - scaled[i];
    cost += d * d;
  }
  return cost;
}

/**
 * Whether a set's stops of a style answer a run of a steady pace: the pace is
 * {@link MOTION_STOP_RATE_LEAST} or more of the style's run-in
 * ({@link MotionTable.stopStylePace}). THE gate of a stop's style: the layer asks it of the
 * pace it reads of the body (`MotionLayer.steadyPace`), a walk sent to a spot of the pace it
 * plans to run at, so the two agree and the bound is one number.
 *
 * @param table The table.
 * @param code The style's code in {@link MOTION_STOP_STYLES}.
 * @param pace The run's steady pace, metres a second.
 * @returns Whether a run at that pace asked to stand is answered by a stop of the style.
 */
export function motionStopStyleAnswers(table: MotionTable, code: number, pace: number): boolean {
  return !(pace < MOTION_STOP_RATE_LEAST * table.stopStylePace[code]);
}

/**
 * Find, in one stretch of a take, the frame at which the body is nearest a query's: only
 * the body's own motion is compared (the feet's places and speeds, the hips' speed), not
 * the path ahead. For a body that moves over to a steady stretch chosen for it: the frame
 * of that stretch at the same place of its stride. Every frame of the stretch a search may
 * land on is looked at (a stretch is a few hundred frames at most).
 *
 * @param table The table.
 * @param query The query, raw: `MOTION_FEATURES` numbers (as for {@link searchMotion}).
 * @param scaled Scratch of `MOTION_FEATURES` numbers: the query as the table scales it.
 * @param out Filled with the best frame (of two that cost the same, the earlier) and its
 *   cost, or -1 when the stretch has no frame a search may land on.
 * @param first The stretch's first frame in the set's arrays.
 * @param last Its last (inclusive).
 * @returns `out`.
 */
export function searchMotionStretch(
  table: MotionTable,
  query: ArrayLike<number>,
  scaled: Float32Array,
  out: MotionMatch,
  first: number,
  last: number,
): MotionMatch {
  const N = MOTION_FEATURES;
  for (let i = 0; i < N; i++) scaled[i] = (query[i] - table.mean[i]) * table.scale[i];
  const features = table.features;
  const matchable = table.matchable;
  let best = Infinity;
  let bestFrame = -1;
  const end = Math.min(table.data.frames - 1, last);
  for (let f = Math.max(0, first); f <= end; f++) {
    if (matchable[f] === 0) continue;
    const o = f * N;
    let cost = 0;
    for (let i = 12; i < N; i++) {
      const d = features[o + i] - scaled[i];
      cost += d * d;
      if (cost >= best) break;
    }
    if (cost < best) {
      best = cost;
      bestFrame = f;
    }
  }
  out.frame = bestFrame;
  out.cost = best;
  return out;
}
