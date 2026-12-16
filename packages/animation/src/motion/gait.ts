/**
 * gait — what a set's takes are doing frame by frame, and which speeds the set covers.
 *
 * A set of whole takes holds more than one way of moving: standing, walking, running, and
 * the stretches between them (a move-off, a speed-up, a slow-down to a stop). A search that
 * only compares poses and paths will happily answer "go at a walk's speed" with a frame of
 * a run that happens to pass through that speed while it slows to a stop: a run played
 * slowly. This module reads the takes so that cannot happen:
 *
 * - **the gait at every frame**, from the body itself: in a walk the hips are at their
 *   highest as a foot passes under them (the body vaults over a straight leg), in a run at
 *   their lowest (it sinks onto a bent one and springs off). Where the hips do not say
 *   (no bounce to read), the feet do: a walk always has a foot on the ground and both down
 *   between steps; a run has both feet in the air between steps. Standing is both feet
 *   down and the body still. A take's name says nothing: a "walk" that covers 1.2 m a step
 *   with the hips sinking at every footfall is a slow run, and is read as one.
 * - **the sprint, which the set marks**: a sprint is a run to the body's reading (the hips
 *   sink, both feet fly), so nothing read off the joints tells a fast run from a sprint, and
 *   a speed must not (a run played fast is no sprint). A set says it: the takes of its part
 *   `sprint` ({@link MOTION_SPRINT_MODULE}) are a gait of their own, {@link GAIT_SPRINT},
 *   in every frame that does not stand, with their own band of speeds, their own move-off
 *   and their own stop. A set without that part is read exactly as it was.
 * - **where each frame is heading**: its own gait while the body's speed is level, else the
 *   gait of the next level stretch or stand the take reaches from there (a slow-down heads
 *   to a stand, a speed-up from a walk to a run heads to the run).
 * - **what each frame serves** ({@link MOTION_SERVES}): a request to stand, to walk or to
 *   run is answered only with frames heading there, plus the take's own move-off into that
 *   gait.
 * - **the speeds the set covers** ({@link MotionBand}): per gait, the level speeds its takes
 *   show, widened by what a steady stride's steps may be made shorter or longer and, only
 *   beyond that, by the little a stride may be played faster or slower. A speed nothing
 *   covers is brought down to the nearest one covered below it ({@link motionPaceFor}), and
 *   the game is told.
 * - **the stands** ({@link MotionStand}): every stretch a take stands still, whether the
 *   take moves off from it and into which gait. A body that stands enters a take only
 *   there: at the take's own move-off, a little before the first foot lifts.
 * - **the steady stretches** ({@link MotionStretch}): every stretch a take holds a gait at a
 *   level speed, its own pace and cadence, and the loop a long walk goes round in it: two
 *   frames at which the body is in the same place of its stride (the same foot, the same
 *   phase), so the stretch is re-entered on itself with no visible jump.
 *
 * Read once per table at load; nothing here runs per frame except {@link motionPaceFor},
 * which allocates nothing.
 */
import type { MotionData } from './motionData';

/** A frame's gait: standing. */
export const GAIT_STAND = 0;
/** A frame's gait: walking (a foot always down). */
export const GAIT_WALK = 1;
/** A frame's gait: running (both feet off the ground between steps). */
export const GAIT_RUN = 2;

/**
 * A frame's gait: sprinting. Never read off the body (to its joints a sprint is a run): the
 * moving frames of the takes a set keeps in its `sprint` part ({@link MOTION_SPRINT_MODULE}).
 */
export const GAIT_SPRINT = 3;
/** The part of a set (its takes' `module`) whose takes are the sprint gait's. */
export const MOTION_SPRINT_MODULE = 'sprint';

/** The gaits by name, in the order of their codes. */
export type MotionGaitName = 'stand' | 'walk' | 'run' | 'sprint';

/**
 * The gaits' names by code ({@link GAIT_STAND}, {@link GAIT_WALK}, {@link GAIT_RUN},
 * {@link GAIT_SPRINT}).
 */
export const MOTION_GAIT_NAMES: readonly MotionGaitName[] = Object.freeze([
  'stand',
  'walk',
  'run',
  'sprint',
]);

/**
 * The bits of {@link MotionGaits.serves}: what a request may be answered with.
 *
 * - `stand`, `walk`, `run`: the frame heads to that gait (or is the take's move-off into it).
 * - `slowToWalk`: the frame is a run slowing into a walk: it serves a request to walk only
 *   for a body that is running now (a body that walks never passes through it).
 * - `stopRun`: the frame is a run slowing to a stand, down to the last walking steps it
 *   comes to a stand through: it serves a request to stand only for a body that is running
 *   now or is in such a stop (a walk stops with walking steps, never with a run's).
 * - `rest`: the frame stands, with at least half a second of standing after it: where a
 *   body that stands may idle.
 * - `enterWalk`, `enterRun`: the frame is in a stand the take leaves into that gait, within
 *   reach of its last standing frame: where a body that stands may enter the take.
 * - `sprint`, `enterSprint`, `stopSprint`: the same three for the sprint gait, on a set that
 *   carries a `sprint` part (only then is {@link MotionGaits.serves} wide enough for them):
 *   the frame heads to a sprint (or is the take's drive-off into one); it is in the stand a
 *   sprint's start leaves from; it is a sprint coming to a stand, which serves a request to
 *   stand only for a body that is sprinting now.
 */
export const MOTION_SERVES = Object.freeze({
  stand: 1,
  walk: 2,
  run: 4,
  rest: 8,
  enterWalk: 16,
  enterRun: 32,
  slowToWalk: 64,
  stopRun: 128,
  sprint: 256,
  enterSprint: 512,
  stopSprint: 1024,
});

/** The speeds one gait of a set covers. */
export interface MotionBand {
  /** The gait's code ({@link GAIT_WALK}, {@link GAIT_RUN} or {@link GAIT_SPRINT}). */
  readonly gait: number;
  /** Its name. */
  readonly name: MotionGaitName;
  /**
   * The slowest and the fastest steady speed its takes show, metres a second: the tenth and
   * the ninetieth of a hundred of its level frames' speeds, a level stretch counting only
   * when a take holds it for a whole stride, about a second (a take's one fast patch is not
   * a speed the character can hold). The takes of a set's `getups` part never count: a
   * body crawling to its feet is no pace of a walk.
   */
  readonly slowest: number;
  readonly fastest: number;
  /**
   * The speeds it serves: those, with a stride's steps made as much shorter or longer as a
   * steady stride's may be ({@link MOTION_STRIDE_SHORTEST}, {@link MOTION_STRIDE_LONGEST};
   * a run's not at all: {@link MOTION_RUN_STRIDE_SHORTEST}, {@link MOTION_RUN_STRIDE_LONGEST})
   * and, only beyond that, the stride played up to a seventh slower or faster
   * ({@link MOTION_RATE_SLOWEST}, {@link MOTION_RATE_FASTEST}). Inside the band a stride's
   * rate stays the take's own within a few hundredths; it is at its limit only at the
   * band's very edge, and below `from` or above `to` the game is told
   * ({@link MotionPace.limited}). `from` is counted from the slowest steady speed AS
   * PERFORMED: a take the set plays faster than it was performed (its stated retime) serves
   * its own slow pace too, played as the performer walked it ({@link MotionStretch.performed}).
   *
   * On a set that carries a `sprint` part a run's and a sprint's `to` is counted otherwise:
   * the fastest any of the gait's steady stretches goes when it is played a twentieth
   * faster ({@link MOTION_RATE_FASTEST_BESIDE_SPRINT}), a fallback take's not faster at all,
   * so `to` is a speed a take really reaches. A sprint's `from` likewise: the slowest any of
   * its steady stretches goes, played a seventh slower.
   */
  readonly from: number;
  readonly to: number;
  /** How many level frames it was read from. */
  readonly frames: number;
  /** Its cadence over those frames, steps a minute, and the length of a step, metres. */
  readonly cadence: number;
  readonly step: number;
}

/** A stretch of a take in which the body stands. */
export interface MotionStand {
  /** The take's index. */
  readonly take: number;
  /** Its first and last frame in the set's arrays. */
  readonly first: number;
  readonly last: number;
  /**
   * The gait the take moves off into after it ({@link GAIT_WALK}, {@link GAIT_RUN},
   * {@link GAIT_SPRINT}), or 0 when it stays.
   */
  readonly leaves: number;
}

/**
 * A stretch of a take in which the body holds one gait at a level speed, and the loop a
 * long walk (or run) goes round in it.
 */
export interface MotionStretch {
  /** The take's index. */
  readonly take: number;
  /** The gait held ({@link GAIT_WALK}, {@link GAIT_RUN} or {@link GAIT_SPRINT}). */
  readonly gait: number;
  /** Its first and last level frame in the set's arrays. */
  readonly first: number;
  readonly last: number;
  /**
   * The loop: playing reaches `to` with the body where it was at `from` in its stride (the
   * same foot down, the same place in the step, the same speeds), a whole number of strides
   * later, so it goes on from `from` with nothing to see. Both -1 when the stretch has no
   * such pair (it is shorter than a stride, or the body's reading was not given).
   */
  readonly from: number;
  readonly to: number;
  /** Seconds once round the loop (0 without one). */
  readonly seconds: number;
  /** Its own pace: the body's travel over the loop by its time, metres a second (over the stretch, without a loop). */
  readonly pace: number;
  /** Its own cadence over the loop, steps a minute (two to a stride), 0 without a loop. */
  readonly cadence: number;
  /**
   * How much the take itself turns the body over the loop, radians a frame: a performer
   * never walks dead straight. A body asked to keep going as it is leaves this out, so its
   * heading is its own and the stretch goes round without curving away.
   */
  readonly turn: number;
  /** Whether its take is one the set marks as a fallback. */
  readonly fallback: boolean;
  /**
   * How fast its frames are played to go as the performer did: 1 for a take as read, under 1
   * for a WALK the set plays faster than it was performed (0.79 for a stated retime of
   * 1.26; a run is always 1: it is played as the set stores it). At that rate its pace is `pace * performed` and its cadence `cadence * performed`:
   * the slow walk that was performed, which a slow pace asked for is answered with.
   */
  readonly performed: number;
}

/** The body's own path, for reading a gait from the hips: see {@link readMotionGaits}. */
export interface MotionBodyReading {
  /** `frames`: the hips' height over the floor, metres. */
  readonly hipsHeight: Float32Array;
  /**
   * `frames x 6`: the ankles against the root, left then right, each x (to the left), y
   * (over the floor) and z (ahead), metres.
   */
  readonly feet: Float32Array;
  /**
   * `frames`: the body's turn to the next frame, radians, when it is known: a body turning
   * on the spot is not standing (it is no place to idle, and no take's move-off).
   */
  readonly turn?: Float32Array;
}

/** A set's takes read for their gaits. */
export interface MotionGaits {
  /** `frames`: the gait at the frame. */
  readonly now: Uint8Array;
  /** `frames`: the gait the take is heading to from the frame. */
  readonly toward: Uint8Array;
  /**
   * `frames`: what the frame serves, bits of {@link MOTION_SERVES}. A byte a frame, as ever,
   * on a set without a `sprint` part; two bytes a frame on a set that carries one (the
   * sprint's three bits lie above a byte).
   */
  readonly serves: Uint8Array | Uint16Array;
  /** `frames`: 1 where the body's speed is level (a steady walk or run). */
  readonly level: Uint8Array;
  /** `frames`: the body's speed around the frame (the mean over a second), metres a second. */
  readonly pace: Float32Array;
  /**
   * `frames`: how little steady going the take has left from the frame, 0 to 1: 0 with four
   * seconds or more of level frames in its gait (or of standing) ahead, 1 with none (a
   * move-off, a slow-down, the last stride before one). A body asked to keep going
   * steadily, or to keep standing, prefers a frame with a long way to go when it has to
   * move on, so it settles on a take's long steady stretch (or a long stand) instead of
   * circling in the last stride of a short one.
   */
  readonly unsteady: Float32Array;
  /**
   * Per take: its cadence over its level frames, steps a minute (0 when it has too few
   * steps to say): what says a walk was performed at half pace, whatever the take is called.
   */
  readonly cadence: Float32Array;
  /** `frames`: the index of the frame's stand in {@link MotionGaits.stands}, or -1. */
  readonly standOf: Int16Array;
  /** Every stand of half a second or more, in the order of the frames. */
  readonly stands: readonly MotionStand[];
  /** `frames`: the index of the frame's steady stretch in {@link MotionGaits.stretches}, or -1. */
  readonly stretchOf: Int16Array;
  /** Every steady stretch (level frames in one gait), in the order of the frames. */
  readonly stretches: readonly MotionStretch[];
  /** The gaits that move, slowest first, each with the speeds it covers. Empty: the set only stands. */
  readonly bands: readonly MotionBand[];
  /**
   * How many frames a body may idle on (`rest`), and, by the gait's code, how many it may
   * enter a walk, a run and a sprint at (the first, standing's, is 0).
   */
  readonly rests: number;
  readonly entries: readonly number[];
  /** Whether the set carries a `sprint` part ({@link MOTION_SPRINT_MODULE}): takes that are the sprint gait's. */
  readonly sprints: boolean;
  /** Whether the set has a take that speeds up from a walk into a run, and one that slows from a run into a walk. */
  readonly walkToRun: boolean;
  readonly runToWalk: boolean;
}

/**
 * Where each number of a move-off's reading lies in {@link MotionStarts.values}, and how
 * many numbers one move-off has (`numbers`).
 *
 * - `stand`: the stand it leaves, an index into {@link MotionGaits.stands}.
 * - `gait`: the gait it leaves into, by its code.
 * - `turn`: the turn the body has made once it is under way (2 m travelled), radians, left
 *   positive.
 * - `seconds`: the seconds from its last standing frame to its first metre.
 * - `made`, `madeMetres`: the frame of the set its turn is made by (from there the body
 *   stays within 4 degrees of `turn`), and the metres travelled by then.
 * - `reach`: the metres travelled before it goes at nine tenths of the pace it levels at.
 * - `pace`: that pace, metres a second.
 * - `marked`: 1 when its take states it as a quick start that turns (`turnStart`) and what
 *   the take states agrees with what was read; else 0.
 */
export const MOTION_START = Object.freeze({
  numbers: 9,
  stand: 0,
  gait: 1,
  turn: 2,
  seconds: 3,
  made: 4,
  madeMetres: 5,
  reach: 6,
  pace: 7,
  marked: 8,
});

/** A move-off's turn is read once the body has travelled this far, metres. */
export const MOTION_START_SETTLED_M = 2;
/** A move-off is under way once the body goes at this share of the pace it levels at. */
export const MOTION_START_REACHED = 0.9;
/** Its turn is made from the frame it stays within this of the turn it settles on, radians. */
const START_MADE_RAD = (4 * Math.PI) / 180;
/**
 * A move-off serves an angle its own turn makes when made this much smaller or larger; one
 * its take states as a quick turning start also serves an angle up to `MOTION_START_STEER`
 * beyond that, the rest steered in its first strides. Radians.
 */
export const MOTION_START_TURN_LEAST = 0.75;
export const MOTION_START_TURN_MOST = 1.3;
export const MOTION_START_STEER = (15 * Math.PI) / 180;
/** A turn asked beyond this may be made either way round, radians. */
const START_ROUND = (150 * Math.PI) / 180;
/** What a take states of its quick turning start is believed when its turn is within this of the turn read, radians. */
const START_STATED_RAD = (15 * Math.PI) / 180;

/**
 * Every move-off of a set, read from the takes themselves: see `readMotionStarts`.
 */
export interface MotionStarts {
  /** {@link MOTION_START}`.numbers` numbers per move-off, in the order of the stands. */
  readonly values: Float32Array;
  /** Per stand of {@link MotionGaits.stands}: where its move-off's numbers begin in `values`, or -1 when it is none. */
  readonly ofStand: Int32Array;
}

/** What {@link readMotionStarts} reads a set's move-offs from: the table's own arrays. */
export interface MotionStartsInput {
  /** Frames a second. */
  readonly fps: number;
  /** Per take: its first and last frame, and the quick turning start its file states (frames of the set, radians). */
  readonly takes: readonly {
    readonly first: number;
    readonly last: number;
    readonly turnStart?: { readonly turn: number; readonly from: number };
  }[];
  /** `frames x 3`: the root's step to the next frame (x, z in its own frame; turn). */
  readonly rootStep: Float32Array;
  /** `frames`: the root's speed, metres a second. */
  readonly rootSpeed: Float32Array;
  /** `frames x 2`: the travel left before the take stands (-1: it never does). */
  readonly toStand: Float32Array;
  /** `frames`: 1 where the frame is in the search. */
  readonly matchable: Uint8Array;
  /** `frames`: the marked turn on the spot a frame is in, or -1. */
  readonly turnAt: Int16Array;
}

/**
 * Read every move-off of a set: a stand a take leaves into a walk, a run or a faster gait
 * and holds it at a level speed that gait's band covers. What each does is read from the
 * take itself, with no mark: how far it has turned the body once it is under way, how soon
 * it is moving, by which frame its turn is made, how far before it is up to its pace. Both
 * a walk sent to a spot and the layer's own search at a stand choose a start that turns by
 * these numbers.
 *
 * A take may state its quick turning start (`turnStart`: the turn and its last standing
 * frame). The reading checks itself against it: where the turn stated is within 15 degrees
 * of the turn read, the move-off is `marked` (a start performed to turn, which also serves
 * an angle a little beyond what its own turn makes); where it is not, the statement is not
 * believed and the move-off is read like any other.
 *
 * @param gaits The set's gaits.
 * @param input The table's arrays.
 * @returns The move-offs.
 */
export function readMotionStarts(gaits: MotionGaits, input: MotionStartsInput): MotionStarts {
  const { fps, takes, rootStep, rootSpeed, toStand, matchable, turnAt } = input;
  const N = MOTION_START.numbers;
  const ofStand = new Int32Array(gaits.stands.length).fill(-1);
  let values = new Float32Array(0);
  let count = 0;
  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1) values = new Float32Array(count * N);
    count = 0;
    for (let i = 0; i < gaits.stands.length; i++) {
      const stand = gaits.stands[i];
      const first = stand.last + 1;
      const take = takes[stand.take];
      const last = take.last;
      if (stand.leaves === 0 || first > last || matchable[first] === 0) continue;
      // (a turn on the spot the set marks is the layer's to play, not a move-off)
      if (turnAt[stand.last] >= 0 || turnAt[first] >= 0) continue;
      let slowest = 0;
      for (const b of gaits.bands) if (b.gait === stand.leaves) slowest = b.from;
      // where it levels in its gait, and at what pace
      let level = first;
      while (
        level <= last &&
        gaits.now[level] !== GAIT_STAND &&
        !(gaits.level[level] === 1 && gaits.now[level] === stand.leaves)
      )
        level += 1;
      if (level > last || gaits.now[level] === GAIT_STAND || gaits.pace[level] < slowest) continue;
      // (a take that stands again after a few steps is no way to set off somewhere)
      const goes = toStand[first * 2];
      if (goes >= 0 && goes < 2 * MOTION_START_SETTLED_M) continue;
      if (pass === 0) {
        count += 1;
        continue;
      }
      const pace = gaits.pace[level];
      // the turn it settles on: the body's turn once it has travelled a little way
      let travel = 0;
      let yaw = 0;
      let settled = NaN;
      let metre = -1;
      let reach = -1;
      for (let f = first; f <= last && gaits.now[f] !== GAIT_STAND; f++) {
        travel += Math.hypot(rootStep[f * 3], rootStep[f * 3 + 1]);
        yaw += rootStep[f * 3 + 2];
        if (metre < 0 && travel >= 1) metre = (f - stand.last) / fps;
        if (reach < 0 && rootSpeed[f] >= MOTION_START_REACHED * pace) reach = travel;
        if (travel >= MOTION_START_SETTLED_M) {
          settled = yaw;
          // (a drive-off into a fast gait is not up to its pace by then: read on to the
          // frame it is, however far that is)
          for (let g = f + 1; reach < 0 && g <= last && gaits.now[g] !== GAIT_STAND; g++) {
            travel += Math.hypot(rootStep[g * 3], rootStep[g * 3 + 1]);
            if (rootSpeed[g] >= MOTION_START_REACHED * pace) reach = travel;
          }
          break;
        }
      }
      if (Number.isNaN(settled)) settled = yaw;
      // the frame its turn is made by: from there the body stays within a little of it
      let made = first;
      let madeAt = 0;
      yaw = 0;
      let far = 0;
      for (let f = first; f <= last && gaits.now[f] !== GAIT_STAND; f++) {
        far += Math.hypot(rootStep[f * 3], rootStep[f * 3 + 1]);
        yaw += rootStep[f * 3 + 2];
        if (Math.abs(yaw - settled) > START_MADE_RAD) {
          made = f + 1;
          madeAt = far;
        }
        if (far >= MOTION_START_SETTLED_M) break;
      }
      // (what its take states of it: believed when it is this stand's and its turn agrees)
      const stated = take.turnStart;
      const marked =
        stated !== undefined &&
        stated.from >= stand.first &&
        stated.from <= stand.last + fps / 2 &&
        Math.abs(stated.turn - settled) <= START_STATED_RAD;
      const o = count * N;
      ofStand[i] = o;
      values[o + MOTION_START.stand] = i;
      values[o + MOTION_START.gait] = stand.leaves;
      values[o + MOTION_START.turn] = settled;
      values[o + MOTION_START.seconds] = metre > 0 ? metre : (level - stand.last) / fps;
      values[o + MOTION_START.made] = Math.min(last, made);
      values[o + MOTION_START.madeMetres] = madeAt;
      values[o + MOTION_START.reach] = reach >= 0 ? reach : MOTION_START_SETTLED_M;
      values[o + MOTION_START.pace] = pace;
      values[o + MOTION_START.marked] = marked ? 1 : 0;
      count += 1;
    }
  }
  return { values, ofStand };
}

/**
 * How much smaller or larger a move-off's own turn is made to serve an angle asked: 0 when
 * it does not serve it. Its turn made between `MOTION_START_TURN_LEAST` and
 * `MOTION_START_TURN_MOST` of itself must come to the angle, or, with `steer`, to
 * within that of it (the rest is steered in its first strides). A turn nearly right round
 * may be made either way round.
 *
 * @param turn The move-off's own turn, radians (left positive).
 * @param angle The way asked against the body's facing, radians (left positive).
 * @param steer How far short of or past the angle its turn may come, radians (0: not at all).
 * @returns The scale of its turn, or 0.
 */
export function motionStartScale(turn: number, angle: number, steer = 0): number {
  let goal = angle;
  if (turn * goal <= 0) {
    if (Math.abs(angle) < START_ROUND) return 0;
    goal = angle - Math.sign(angle) * 2 * Math.PI;
  }
  const scale = goal / turn;
  if (scale >= MOTION_START_TURN_LEAST && scale <= MOTION_START_TURN_MOST) return scale;
  if (!(steer > 0)) return 0;
  const kept = Math.min(MOTION_START_TURN_MOST, Math.max(MOTION_START_TURN_LEAST, scale));
  return Math.abs(goal - turn * kept) <= steer ? kept : 0;
}

/** Slower than this, with both feet down, the body stands. Metres a second. */
const STAND_MPS = 0.25;
/**
 * A speed asked this little outside a gait's band is still that band's, metres a second: a
 * game's velocity comes through 32-bit numbers, and one asked at exactly a band's edge may
 * arrive a hair beyond it (1.7471506 for 1.74715065): that is not a speed the set does not
 * cover.
 */
const PACE_HAIR = 1e-4;
/**
 * A stride is played at most this much slower or faster than it was performed: the last
 * resort, for a speed that the stride's length alone does not reach (see
 * {@link motionStrideFor}).
 */
export const MOTION_RATE_SLOWEST = 0.87;
export const MOTION_RATE_FASTEST = 1.15;
/**
 * On a set that carries a `sprint` part, where the run's band ENDS and how a sprint's
 * stride is played: a run's top is the fastest any of its steady takes goes played at most
 * this much faster than it was performed, a fallback take's not at all, and a sprint's
 * stride is never played faster than that. A run played a seventh faster at its top turns
 * its legs over at a sprinter's steps a minute on a runner's short steps (measured on the
 * shared set: 226 steps a minute at 5.0 m/s), which is what such a set's sprint takes are
 * there to answer instead. BELOW that top a run is played as on any set (its stride up to
 * {@link MOTION_RATE_FASTEST}): a run asked at 3 m/s must not change because a sprint was
 * added to the set. A walk is not touched ({@link motionRateFastest}).
 */
export const MOTION_RATE_FASTEST_BESIDE_SPRINT = 1.05;
export const MOTION_RATE_FASTEST_FALLBACK_BESIDE_SPRINT = 1;
/**
 * A steady stride's steps are made at most this much shorter or longer than they were
 * performed to meet a speed: the length of a step is what a walker changes first. Shorter
 * is free (the legs reach less far than they were performed to); longer is not: the leg
 * behind is already straight when its foot leaves the ground, so a step made longer lowers
 * the pelvis and bends the front knee as its heel lands (measured on the shared set's
 * steady walk with the feet held: 12 degrees of knee at heel strike as performed, 13 with
 * the steps 3 % longer, 17 with 6 %, 20 with 9 %; 11 with them 18 % shorter).
 */
export const MOTION_STRIDE_SHORTEST = 0.82;
export const MOTION_STRIDE_LONGEST = 1.04;
/**
 * The same for a run, which has no room at all: a run's foot is down for a fifth of a
 * second and is not held where it lands, so whatever its steps are made shorter or longer
 * by is a foot sliding over the ground while it is down (measured on the shared set's
 * runs at 3 m/s with the feet's layer on: 6 cm a step with the steps 9 % shorter, 3 to
 * 4 cm with them 3 % longer, against 1 slide in 54 steps with them as performed). A run
 * meets a speed by its rate alone, as it always did.
 */
export const MOTION_RUN_STRIDE_SHORTEST = 1;
export const MOTION_RUN_STRIDE_LONGEST = 1;
/**
 * Inside that range a stride's rate stays within this share of the take's own (a walker
 * going a little slower also steps a little slower: a quarter of the change, never more
 * than this).
 */
export const MOTION_RATE_NATURAL = 0.04;
/** The loop of a steady stretch is at least this long, seconds (a run's stride). */
const LOOP_LEAST_S = 0.55;
/** Its first frame is looked for within this of the stretch's start, its last within this of its end. Seconds. */
const LOOP_IN_S = 0.4;
const LOOP_OUT_S = 1.6;
/** A foot's (and the hips') speed counts in a loop's match as its place this many seconds on. */
const LOOP_SPEED_S = 0.1;
/**
 * The two ends of a loop differ by no more than this share of how much the pose varies
 * over the stretch (its spread about its mean): the same foot at the same place of its step.
 */
const LOOP_MATCH = 0.12;
/** No stride (two steps) is shorter than this, seconds. */
const STRIDE_LEAST_S = 0.4;
/**
 * A loop is more than one stride only when, cut into some number of them, the body one cut
 * on is no further from where it was than this share of how much its pose varies round
 * the loop.
 */
const STRIDE_MATCH = 0.9;
/** The hips say the gait when they stand this far off their mean as the feet pass under, metres. */
const VAULT_M = 0.004;
/** A body turning more than this in half a second (20 degrees a second) is not standing. */
const TURNING_RAD = (10 * Math.PI) / 180;
/** A stand is one a take moves off from when the body gets to this speed within two seconds of it. */
const LEAVES_MPS = 0.4;
/** Seconds of standing after a frame for it to be a place to idle. */
const REST_AHEAD_S = 0.5;
/** Seconds before a stand's last frame within which a body may enter its move-off. */
export const MOTION_ENTRY_REACH_S = 0.6;

/**
 * Read the gaits of a set's takes.
 *
 * @param data The packed set.
 * @param rootSpeed `frames`: the root's speed over the ground, metres a second.
 * @param down `frames x 2`: how much each foot (left, right) is down, 0 to 1.
 * @param body The hips' height and the ankles against the root, when they are known: a
 *   walk is then told from a run by where the hips are as a foot passes under them.
 * @returns The reading.
 *
 * @example
 * ```ts
 * import { buildMotionTable, MOTION_GAIT_NAMES, parseMotionSet } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot);
 * for (const band of table.gaits.bands)
 *   console.log(band.name, band.from.toFixed(1), 'to', band.to.toFixed(1), 'm/s');
 * console.log(MOTION_GAIT_NAMES[table.gaits.now[0]]); // 'stand'
 * ```
 */
export function readMotionGaits(
  data: MotionData,
  rootSpeed: Float32Array,
  down: Float32Array,
  body: MotionBodyReading | null = null,
): MotionGaits {
  const F = data.frames;
  const fps = data.fps;
  const now = new Uint8Array(F);
  const toward = new Uint8Array(F);
  // (the sprint's bits lie above a byte: only a set with a sprint part pays for them)
  const sprints = data.takes.some((take) => take.module === MOTION_SPRINT_MODULE);
  const serves = sprints ? new Uint16Array(F) : new Uint8Array(F);
  const level = new Uint8Array(F);
  const pace = new Float32Array(F);
  const unsteady = new Float32Array(F).fill(1);
  const standOf = new Int16Array(F).fill(-1);
  const stands: MotionStand[] = [];
  const stretchOf = new Int16Array(F).fill(-1);
  const stretches: MotionStretch[] = [];
  const quick = new Float32Array(F);
  const vault = new Float32Array(F);
  const raw = new Uint8Array(F);
  const half = Math.max(1, Math.round(0.5 * fps));
  const fifth = Math.max(1, Math.round(0.2 * fps));
  const feet = Math.max(1, Math.round(0.4 * fps));
  const quarter = Math.max(1, Math.round(0.25 * fps));
  const second = Math.max(1, Math.round(fps));
  let walkToRun = false;
  let runToWalk = false;
  /** Per gait: the level speeds seen, and the gaps between steps there, seconds. */
  const seen: number[][] = [[], [], [], []];
  /** Per gait: the same speeds as the takes were performed (a retimed take's are slower). */
  const seenPerformed: number[][] = [[], [], [], []];
  const retimed = data.retimed;
  const gaps: number[][] = [[], [], [], []];
  const paces: number[][] = [[], [], [], []];
  const cadence = new Float32Array(data.takes.length);
  const swings: number[] = [];
  const takeGaps: number[] = [];

  /**
   * The mean of a track over a stretch of a take, clamped to it.
   *
   * @param track One value per frame.
   * @param from The first frame.
   * @param to The last frame.
   * @param first The take's first frame.
   * @param last The take's last frame.
   * @returns The mean, or the nearest frame's value when the stretch is empty.
   */
  const mean = (
    track: Float32Array,
    from: number,
    to: number,
    first: number,
    last: number,
  ): number => {
    const a = Math.max(first, from);
    const b = Math.min(last, to);
    if (b < a) return track[Math.min(last, Math.max(first, from))];
    let sum = 0;
    for (let f = a; f <= b; f++) sum += track[f];
    return sum / (b - a + 1);
  };

  /**
   * How far the body's pose at one frame is from its pose at another, as a loop's match
   * counts it: the ankles against the root and the hips' height, and how fast each moves
   * (a foot in the same place going the other way is not the same place of a stride).
   *
   * @param reading The body's reading.
   * @param f One frame.
   * @param g The other.
   * @param first The take's first frame.
   * @param last The take's last frame.
   * @returns The squared distance, metres squared.
   */
  const apart = (
    reading: MotionBodyReading,
    f: number,
    g: number,
    first: number,
    last: number,
  ): number => {
    const feetAt = reading.feet;
    const height = reading.hipsHeight;
    const f0 = Math.max(first, f - 1);
    const f1 = Math.min(last, f + 1);
    const g0 = Math.max(first, g - 1);
    const g1 = Math.min(last, g + 1);
    const perF = f1 > f0 ? (LOOP_SPEED_S * fps) / (f1 - f0) : 0;
    const perG = g1 > g0 ? (LOOP_SPEED_S * fps) / (g1 - g0) : 0;
    let sum = 0;
    for (let i = 0; i < 6; i++) {
      const d = feetAt[f * 6 + i] - feetAt[g * 6 + i];
      const v =
        (feetAt[f1 * 6 + i] - feetAt[f0 * 6 + i]) * perF -
        (feetAt[g1 * 6 + i] - feetAt[g0 * 6 + i]) * perG;
      sum += d * d + v * v;
    }
    const d = height[f] - height[g];
    const v = (height[f1] - height[f0]) * perF - (height[g1] - height[g0]) * perG;
    return sum + d * d + v * v;
  };

  /**
   * Note a steady stretch of a take, with the loop a long walk goes round in it: of the
   * frames near its start and the frames near its end, the two at which the body is most
   * nearly in the same place of its stride (the longest such loop, when several match about
   * as well).
   *
   * @param t The take's index.
   * @param first The stretch's first level frame.
   * @param last Its last.
   * @param a The take's first frame.
   * @param b The take's last frame.
   */
  const readStretch = (t: number, first: number, last: number, a: number, b: number): void => {
    let from = -1;
    let to = -1;
    const least = Math.max(2, Math.round(LOOP_LEAST_S * fps));
    // (playing reaches `to` and goes on from `from`: the frame after `to` must exist)
    const end = Math.min(last, b - 1);
    if (body !== null && end - first >= least) {
      const inTo = Math.min(end - least, first + Math.round(LOOP_IN_S * fps));
      const outFrom = Math.max(first + least, end - Math.round(LOOP_OUT_S * fps));
      let best = Infinity;
      for (let f = first; f <= inTo; f++)
        for (let g = Math.max(outFrom, f + least); g <= end; g++)
          best = Math.min(best, apart(body, f, g, a, b));
      // (how much the pose varies over the stretch: what a match is measured against)
      let spread = 0;
      for (let f = first; f <= end; f++) spread += apart(body, f, first, a, b);
      spread /= end - first + 1;
      if (best <= LOOP_MATCH * spread) {
        let longest = 0;
        for (let f = first; f <= inTo; f++)
          for (let g = Math.max(outFrom, f + least); g <= end; g++) {
            if (g - f <= longest || apart(body, f, g, a, b) > 1.5 * best + 1e-9) continue;
            longest = g - f;
            from = f;
            to = g;
          }
      }
    }
    // Its own pace and turning: over the loop, or over the stretch without one.
    const lo = from >= 0 ? from : first;
    const hi = from >= 0 ? to : last + 1;
    let travelled = 0;
    let turned = 0;
    let asPerformed = 0;
    for (let f = lo; f < hi; f++) {
      travelled += rootSpeed[f];
      if (body?.turn !== undefined) turned += body.turn[f];
      asPerformed += retimed === undefined ? 1 : retimed[f];
    }
    const count = Math.max(1, hi - lo);
    // (how fast it is played to go as it was performed: its frames over the frames of the
    // performance they stand for; a take as read, or within a hundredth of it, is 1)
    const slower = asPerformed > 0 ? count / asPerformed : 1;
    // (and a take the set says is never played as performed; and only a walk: a run is
    // played as the set stores it, as it always was)
    const performed =
      now[first] !== GAIT_WALK || data.takes[t].asPerformed === false || Math.abs(slower - 1) < 0.01
        ? 1
        : Math.min(4, Math.max(0.25, slower));
    // Its cadence: a loop is a whole number of strides. Cut into that many, the body one
    // cut on is where it was (the pose then against the pose now, round the loop); cut
    // into any other number it is somewhere else in its stride. So: the cut that matches
    // best, and of the cuts that match about as well (half as many strides match too) the
    // one into most. (Counting footfalls miscounts a run: a foot that wavers as the feet
    // pass each other is counted twice.)
    let strides = 0;
    if (body !== null && from >= 0) {
      // (how much the pose varies round the loop: what "where it was" is measured against;
      // half a stride on, with the feet changed over, it is about twice this)
      let varies = 0;
      for (let f = from; f < to; f++) varies += apart(body, f, from, a, b);
      strides = 1;
      const most = Math.floor(count / Math.max(2, Math.round(STRIDE_LEAST_S * fps)));
      let least = STRIDE_MATCH * varies;
      for (let pass = 0; pass < 2; pass++)
        for (let n = 2; n <= most; n++) {
          let sum = 0;
          for (let f = from; f < to; f++) {
            const on = from + ((f - from + Math.round(count / n)) % count);
            sum += apart(body, f, on, a, b);
          }
          if (pass === 0) least = Math.min(least, sum);
          else if (sum <= 1.5 * least && least < STRIDE_MATCH * varies) strides = n;
        }
    }
    for (let f = first; f <= last; f++) stretchOf[f] = stretches.length;
    stretches.push({
      take: t,
      gait: now[first],
      first,
      last,
      from,
      to,
      seconds: from >= 0 ? (to - from) / fps : 0,
      pace: travelled / count,
      cadence: (60 * 2 * strides * fps) / count,
      turn: turned / count,
      fallback: data.takes[t].fallback,
      performed,
    });
  };

  for (const [t, take] of data.takes.entries()) {
    const a = take.first;
    const b = take.last;
    // 1. The speed, over a fifth of a second (what the body does now) and over a second
    //    (the pace its strides are played against).
    for (let f = a; f <= b; f++) {
      quick[f] = mean(rootSpeed, f - fifth, f + fifth, a, b);
      pace[f] = mean(rootSpeed, f - half, f + half, a, b);
    }
    // 2. The gait. From the hips, where they say: every time a foot passes back under the
    //    hips (the lower foot: the one the body is on), the hips' height against their mean
    //    over the second around it: above is a walk's vault, below a run's sink.
    vault.fill(0, a, b + 1);
    if (body !== null) {
      for (let f = a + 1; f <= b; f++) {
        for (let k = 0; k < 2; k++) {
          const o = f * 6 + k * 3;
          const other = f * 6 + (1 - k) * 3;
          if (!(body.feet[o - 6 + 2] > 0 && body.feet[o + 2] <= 0)) continue;
          if (body.feet[o + 1] >= body.feet[other + 1]) continue;
          vault[f] += body.hipsHeight[f] - mean(body.hipsHeight, f - half, f + half, a, b);
        }
      }
    }
    const around = Math.max(1, Math.round(0.6 * fps));
    //    From the feet otherwise: both down and still is a stand; both in the air between
    //    steps is a run; a foot always down is a walk.
    for (let f = a; f <= b; f++) {
      let flight = 0;
      let both = 0;
      let n = 0;
      let bothNear = 0;
      let near = 0;
      for (let g = Math.max(a, f - feet); g <= Math.min(b, f + feet); g++) {
        const l = down[g * 2] >= 0.5;
        const r = down[g * 2 + 1] >= 0.5;
        if (!l && !r) flight += 1;
        else if (l && r) both += 1;
        n += 1;
        // (the quarter of a second BEFORE the frame: a body stands until a foot lifts or it
        // moves, not from a quarter of a second before the lift; a foot that has only just
        // come down is still a body coming to rest)
        if (g <= f && f - g <= quarter) {
          near += 1;
          if (l && r) bothNear += 1;
        }
      }
      let hips = 0;
      for (let g = Math.max(a, f - around); g <= Math.min(b, f + around); g++) hips += vault[g];
      // (the body's turn over half a second: turning on the spot is stepping, not standing)
      let turned = 0;
      if (body?.turn !== undefined)
        for (let g = Math.max(a, f - quarter); g <= Math.min(b, f + quarter); g++)
          turned += body.turn[g];
      const turning = Math.abs(turned) > TURNING_RAD;
      if (quick[f] < STAND_MPS && bothNear >= 0.9 * near && !turning) raw[f] = GAIT_STAND;
      else if (quick[f] < STAND_MPS) raw[f] = GAIT_WALK;
      else if (Math.abs(hips) > VAULT_M) raw[f] = hips > 0 ? GAIT_WALK : GAIT_RUN;
      else raw[f] = flight > both && flight >= 0.1 * n ? GAIT_RUN : GAIT_WALK;
    }
    // (the most seen within a fifth of a second either side: no single-frame flicker)
    for (let f = a; f <= b; f++) {
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let g = Math.max(a, f - fifth); g <= Math.min(b, f + fifth); g++) {
        if (raw[g] === GAIT_STAND) s0 += 1;
        else if (raw[g] === GAIT_WALK) s1 += 1;
        else s2 += 1;
      }
      now[f] = s0 >= s1 && s0 >= s2 ? GAIT_STAND : s2 > s1 ? GAIT_RUN : GAIT_WALK;
    }
    // (a take of the set's sprint part: every frame of it that does not stand is the sprint
    // gait's, the drive-off's first steps and the stop's last ones with the rest. The set
    // says so, never the body or a speed.)
    const sprinting = take.module === MOTION_SPRINT_MODULE;
    if (sprinting) for (let f = a; f <= b; f++) if (now[f] !== GAIT_STAND) now[f] = GAIT_SPRINT;
    // 3. Level or changing: the speed over the second after against the second before.
    for (let f = a; f <= b; f++) {
      if (now[f] === GAIT_STAND) continue;
      const after = mean(rootSpeed, f + quarter, f + second, a, b);
      const before = mean(rootSpeed, f - second, f - quarter, a, b);
      const same =
        now[Math.max(a, f - quarter)] === now[f] && now[Math.min(b, f + quarter)] === now[f];
      // (and the body really travels: feet shuffling on the spot are not a steady walk)
      if (same && pace[f] >= STAND_MPS && Math.abs(after - before) <= Math.max(0.2, 0.2 * pace[f]))
        level[f] = 1;
    }
    // (a speed the character can hold is one a take holds for a whole stride, about a
    // second: a walk that starts and stops within ten seconds never holds one much longer,
    // and a take's one fast patch, level for a moment, is still not counted)
    // (and never a get-up's frames: a body crawling to its feet is read as a slow walk for
    // a second, which is no pace a walk can be asked at)
    // (nor a take of the run part that the set says is a start turning the body round, its
    // `turnStart` as the parser keeps it: the stride it levels on for a moment is the
    // start's, no pace the run holds, and counted it moves the run's band. The set's word
    // alone: whether the start's own reading bears it out is read after the bands, from
    // them (`readMotionStarts`). Kept to the run part: a sprint's starts are counted as they
    // always were.)
    // (nor a take that states a stop style: it is a stop and nothing else, sets no pace of
    // any gait and holds no stretch a body goes round, so a set reads the same with it)
    // (nor a take that states a turn under way at a run: it is that turn and nothing else,
    // the same way; its running steps are no stretch a plain run is put on)
    const styled = take.stopStyle !== undefined || take.turnUnderWay !== undefined;
    const counts =
      !styled &&
      take.module !== 'getups' &&
      !(take.module === 'run' && take.turnStart !== undefined);
    let from = -1;
    for (let f = a; f <= b + 1; f++) {
      const on = f <= b && level[f] === 1 && (from < 0 || now[f] === now[from]);
      if (on && from < 0) from = f;
      if (!on && from >= 0) {
        if (counts && f - from >= fps)
          for (let g = from; g < f; g++) {
            seen[now[g]].push(pace[g]);
            seenPerformed[now[g]].push(
              retimed === undefined ||
                !(retimed[g] > 0) ||
                take.asPerformed === false ||
                now[g] !== GAIT_WALK
                ? pace[g]
                : pace[g] / retimed[g],
            );
          }
        if (!styled) readStretch(t, from, f - 1, a, b);
        from = f <= b && level[f] === 1 ? f : -1;
      }
    }
    // (how much level going is left from each frame: counted back from the take's end)
    let left = 0;
    const most = 4 * fps;
    for (let f = b; f >= a; f--) {
      const holds = level[f] === 1 || now[f] === GAIT_STAND;
      left = holds && (f === b || now[f + 1] === now[f] || left === 0) ? left + 1 : 0;
      const share = 1 - Math.min(1, left / most);
      unsteady[f] = share * share;
    }
    // (the take's cadence, from the feet: a step is a foot coming down after at least an
    // eighth of a second in the air, so a contact that flickers as the foot rolls off is not
    // one, and a run's foot, down for two frames, is; a step's length in time is the gap
    // from one landing to the next, left and right in turn. Counted at level frames.)
    swings.length = 0;
    const eighth = Math.max(2, Math.round(fps / 8));
    for (let k = 0; k < 2; k++) {
      let up = 0;
      for (let f = a; f <= b; f++) {
        if (down[f * 2 + k] >= 0.5) {
          if (up >= eighth) swings.push(f);
          up = 0;
        } else up += 1;
      }
    }
    swings.sort((x, y) => x - y);
    takeGaps.length = 0;
    for (let i = 1; i < swings.length; i++) {
      const gap = (swings[i] - swings[i - 1]) / fps;
      // (a pause between two bursts of steps is not a step)
      if (gap >= 1.6 || level[swings[i]] === 0) continue;
      takeGaps.push(gap);
      if (!counts) continue;
      gaps[now[swings[i]]].push(gap);
      paces[now[swings[i]]].push(pace[swings[i]]);
    }
    takeGaps.sort((x, y) => x - y);
    cadence[t] = takeGaps.length >= 3 ? 60 / takeGaps[Math.floor(takeGaps.length / 2)] : 0;
    // 4. Where each frame is heading: its own gait when it stands or is level, else the
    //    next such frame's.
    //    A take that ends in motion, neither level nor standing, is cut off: when its body
    //    is losing speed over those last frames it was on its way to a stand.
    let next = now[b];
    if (now[b] !== GAIT_STAND && level[b] === 0) {
      let from = b;
      while (from > a && now[from - 1] !== GAIT_STAND && level[from - 1] === 0) from -= 1;
      if (pace[b] < 0.7 * pace[from]) next = GAIT_STAND;
    }
    for (let f = b; f >= a; f--) {
      if (now[f] === GAIT_STAND || level[f] === 1) next = now[f];
      toward[f] = next;
      if (now[f] === GAIT_WALK && next === GAIT_RUN) walkToRun = true;
      if (now[f] === GAIT_RUN && next === GAIT_WALK) runToWalk = true;
    }
    // 5. The stands, and what each leaves into: the gait of the second after it.
    let start = -1;
    for (let f = a; f <= b + 1; f++) {
      const standing = f <= b && now[f] === GAIT_STAND;
      if (standing && start < 0) start = f;
      if (!standing && start >= 0) {
        const last = f - 1;
        if (last - start + 1 >= half || start === a || last === b) {
          let leaves = 0;
          // (the body must really get going after it: a turn or a shuffle on the spot is
          // no move-off)
          let goes = false;
          for (let g = last + 1; g <= Math.min(b, last + 2 * second) && !goes; g++) {
            if (now[g] === GAIT_STAND && g > last + half) break;
            goes = pace[g] >= LEAVES_MPS;
          }
          if (last < b && goes) {
            let walks = 0;
            let runs = 0;
            for (let g = last + 1; g <= Math.min(b, last + second); g++) {
              if (now[g] === GAIT_WALK) walks += 1;
              else if (now[g] === GAIT_RUN) runs += 1;
            }
            // A start into a run takes a walking step or two first: what the take heads
            // to from its first moving frame says it better than those steps.
            const heads = toward[last + 1];
            leaves =
              heads !== GAIT_STAND
                ? heads
                : sprinting
                  ? GAIT_SPRINT
                  : runs > walks
                    ? GAIT_RUN
                    : GAIT_WALK;
          }
          for (let g = start; g <= last; g++) standOf[g] = stands.length;
          stands.push({ take: t, first: start, last, leaves });
        }
        start = -1;
      }
    }
  }

  // 6. What each frame serves.
  const restAhead = Math.max(1, Math.round(REST_AHEAD_S * fps));
  const reach = Math.max(1, Math.round(MOTION_ENTRY_REACH_S * fps));
  const bit = [MOTION_SERVES.stand, MOTION_SERVES.walk, MOTION_SERVES.run, MOTION_SERVES.sprint];
  for (let f = 0; f < F; f++)
    serves[f] =
      now[f] === GAIT_RUN && toward[f] === GAIT_WALK
        ? MOTION_SERVES.slowToWalk
        : now[f] === GAIT_RUN && toward[f] === GAIT_STAND
          ? MOTION_SERVES.stopRun
          : now[f] === GAIT_SPRINT && toward[f] === GAIT_STAND
            ? MOTION_SERVES.stopSprint
            : bit[toward[f]];
  // A run's stop is a run's to its end. A run comes down to a stand through a few steps at a
  // walk's speed, and those read as walking: left as they are they answer a body that WALKS
  // and is asked to stand, which then stops with the tail of a run's stop (over a second,
  // and most of a metre). They serve a body that is running or is in that stop, like the
  // rest of it; only where the set has a walk's stop of its own (a set whose only stops are
  // its runs' still stops a walk by them). (A sprint's stop is no walk's stop either: it is
  // the sprint gait's to its last frame, and is neither counted nor changed here.)
  let walkStops = 0;
  for (let pass = 0; pass < 2; pass++) {
    if (pass === 1 && walkStops < half) break;
    for (const take of data.takes) {
      if (take.module === MOTION_SPRINT_MODULE) continue;
      let fromRun = false;
      for (let f = take.first; f <= take.last; f++) {
        if (now[f] === GAIT_STAND || toward[f] !== GAIT_STAND) fromRun = false;
        else if (now[f] === GAIT_RUN) fromRun = true;
        // (a take that states a stop style is not counted among the walk's stops)
        else if (pass === 0) walkStops += fromRun || take.stopStyle !== undefined ? 0 : 1;
        else if (fromRun) serves[f] = MOTION_SERVES.stopRun;
      }
    }
  }
  for (const stand of stands) {
    for (let f = stand.first; f <= stand.last - restAhead; f++) serves[f] |= MOTION_SERVES.rest;
    if (stand.leaves === 0) continue;
    const take = data.takes[stand.take];
    const enter =
      stand.leaves === GAIT_SPRINT
        ? MOTION_SERVES.enterSprint
        : stand.leaves === GAIT_RUN
          ? MOTION_SERVES.enterRun
          : MOTION_SERVES.enterWalk;
    for (let f = Math.max(stand.first, stand.last - reach); f <= stand.last; f++) {
      serves[f] |= enter;
      // (the stand's last frames also serve the gait itself: a body playing them is moving off)
      serves[f] |= bit[stand.leaves];
    }
    // The move-off: from the stand's end until the body's speed is level (or it stands
    // again, or its speed stops rising: a few steps and a stop never get level).
    let top = 0;
    for (let f = stand.last + 1; f <= take.last; f++) {
      if (now[f] === GAIT_STAND || level[f] === 1) break;
      if (pace[f] < top - 0.05) break;
      top = Math.max(top, pace[f]);
      serves[f] |= bit[stand.leaves];
    }
  }

  // 7. The speeds covered: per gait, its level speeds from the tenth to the ninetieth of a hundred.
  const bands: MotionBand[] = [];
  for (const gait of [GAIT_WALK, GAIT_RUN, GAIT_SPRINT]) {
    const speeds = seen[gait].sort((x, y) => x - y);
    if (speeds.length < half) continue;
    const slowest = speeds[Math.floor(speeds.length * 0.1)];
    const fastest = speeds[Math.min(speeds.length - 1, Math.floor(speeds.length * 0.9))];
    // (the slowest as performed: the same count over the takes' own paces; a set with no
    // retimed take has the same list twice)
    const own = seenPerformed[gait].sort((x, y) => x - y);
    const slowestPerformed = Math.min(slowest, own[Math.floor(own.length * 0.1)]);
    const between = gaps[gait].sort((x, y) => x - y);
    const perMinute = between.length > 0 ? 60 / between[Math.floor(between.length / 2)] : 0;
    // (a step's length: the body's speed at the counted steps over their cadence)
    let sum = 0;
    for (const speed of paces[gait]) sum += speed;
    const atSteps = paces[gait].length > 0 ? sum / paces[gait].length : 0;
    // Its top. Beside a sprint part a run's and a sprint's top is the fastest one of their
    // steady stretches goes played hardly faster than it was performed (a body kept going
    // goes round one of those: a stretch with a loop, of a take that is no get-up): above
    // that the sprint part answers, or the speed is said to be limited. (How a run's stride
    // is played BELOW its top is not changed by the part: `motionRateFastest`.) A stretch
    // sets the top only when its loop holds two strides or more: a start that levels for one
    // stride at a pace no steady take holds is no speed the gait is kept going at. (The
    // slowest is set by any loop, as it was.)
    let to = fastest * MOTION_RATE_FASTEST * motionStrideLongest(gait);
    let from = slowestPerformed * MOTION_RATE_SLOWEST * motionStrideShortest(gait);
    if (sprints && gait >= GAIT_RUN) {
      let top = 0;
      let bottom = Infinity;
      for (const stretch of stretches) {
        if (stretch.gait !== gait || stretch.from < 0) continue;
        if (data.takes[stretch.take].module === 'getups') continue;
        const most = stretch.fallback
          ? MOTION_RATE_FASTEST_FALLBACK_BESIDE_SPRINT
          : MOTION_RATE_FASTEST_BESIDE_SPRINT;
        // (the loop's strides, a whole number: its cadence is two steps a stride over its time)
        const strides = Math.round((stretch.cadence * stretch.seconds) / 120);
        if (strides >= 2) top = Math.max(top, stretch.pace * most);
        bottom = Math.min(bottom, stretch.pace * MOTION_RATE_SLOWEST);
      }
      to = top > 0 ? top : fastest * MOTION_RATE_FASTEST_BESIDE_SPRINT;
      // (the sprint's slowest the same way: the slowest one of its stretches goes; a run's
      // slowest is counted as on any set)
      if (gait === GAIT_SPRINT && bottom < to) from = bottom;
    }
    bands.push({
      gait,
      name: MOTION_GAIT_NAMES[gait],
      slowest,
      fastest,
      from,
      to,
      frames: speeds.length,
      cadence: perMinute,
      step: perMinute > 0 ? (atSteps / perMinute) * 60 : 0,
    });
  }
  bands.sort((x, y) => x.from - y.from);

  let rests = 0;
  const entries = [0, 0, 0, 0];
  for (let f = 0; f < F; f++) {
    // (nor is a frame of one a place to idle or to enter a gait at)
    const of = data.takes[data.takeOf[f]];
    if (of.stopStyle !== undefined || of.turnUnderWay !== undefined) continue;
    if ((serves[f] & MOTION_SERVES.rest) !== 0) rests += 1;
    if ((serves[f] & MOTION_SERVES.enterWalk) !== 0) entries[GAIT_WALK] += 1;
    if ((serves[f] & MOTION_SERVES.enterRun) !== 0) entries[GAIT_RUN] += 1;
    if ((serves[f] & MOTION_SERVES.enterSprint) !== 0) entries[GAIT_SPRINT] += 1;
  }
  return {
    now,
    toward,
    serves,
    level,
    pace,
    unsteady,
    cadence,
    standOf,
    stands,
    stretchOf,
    stretches,
    bands,
    rests,
    entries,
    sprints,
    walkToRun,
    runToWalk,
  };
}

/**
 * How long a steady stride's steps are made to go at a speed: the share of the stride's own
 * length (1: as performed). The steps' length takes the difference first, with only a
 * little of it left to the stride's rate (a quarter, never more than
 * {@link MOTION_RATE_NATURAL}), within {@link MOTION_STRIDE_SHORTEST} and
 * {@link MOTION_STRIDE_LONGEST} for a walk (a run and a sprint:
 * {@link MOTION_RUN_STRIDE_SHORTEST} and {@link MOTION_RUN_STRIDE_LONGEST}); what the length
 * does not reach is then the rate's, within {@link MOTION_RATE_SLOWEST} and
 * {@link MOTION_RATE_FASTEST} ({@link motionRateFor}).
 *
 * @param ratio The speed wanted over the stride's own pace.
 * @param gait The stride's gait ({@link GAIT_WALK}, the default, {@link GAIT_RUN} or
 *   {@link GAIT_SPRINT}).
 * @returns The stride's length, as a share of its own.
 */
export function motionStrideFor(ratio: number, gait: number = GAIT_WALK): number {
  const rate = Math.min(
    1 + MOTION_RATE_NATURAL,
    Math.max(1 - MOTION_RATE_NATURAL, Math.sqrt(Math.sqrt(Math.max(1e-6, ratio)))),
  );
  return Math.min(motionStrideLongest(gait), Math.max(motionStrideShortest(gait), ratio / rate));
}

/**
 * The shortest a steady stride's steps are made, as a share of their own length.
 *
 * @param gait The stride's gait.
 * @returns For a run and a sprint {@link MOTION_RUN_STRIDE_SHORTEST}, else
 *   {@link MOTION_STRIDE_SHORTEST}.
 */
export function motionStrideShortest(gait: number): number {
  return gait >= GAIT_RUN ? MOTION_RUN_STRIDE_SHORTEST : MOTION_STRIDE_SHORTEST;
}

/**
 * The longest a steady stride's steps are made, as a share of their own length.
 *
 * @param gait The stride's gait.
 * @returns For a run and a sprint {@link MOTION_RUN_STRIDE_LONGEST}, else
 *   {@link MOTION_STRIDE_LONGEST}.
 */
export function motionStrideLongest(gait: number): number {
  return gait >= GAIT_RUN ? MOTION_RUN_STRIDE_LONGEST : MOTION_STRIDE_LONGEST;
}

/**
 * The most a steady stride is played faster than it was performed on a set:
 * {@link MOTION_RATE_FASTEST}, a seventh, for a walk and a run on any set. A SPRINT's stride
 * (only a set with a `sprint` part has one) is played at most a twentieth faster
 * ({@link MOTION_RATE_FASTEST_BESIDE_SPRINT}), and a fallback take of the sprint never
 * faster than it was performed ({@link MOTION_RATE_FASTEST_FALLBACK_BESIDE_SPRINT}). A run
 * beside a sprint part is kept from being played fast at its top by where its band ends
 * ({@link MotionBand.to}), not by this: below that it is played as on any set.
 *
 * @param gaits The set's reading.
 * @param gait The stride's gait.
 * @param fallback Whether its take is one the set marks as a fallback.
 * @returns The rate, 1 or more.
 *
 * @example
 * ```ts
 * import { GAIT_RUN, motionRateFastest, motionRateFor } from 'gameable/animation';
 *
 * const most = motionRateFastest(table.gaits, GAIT_RUN, false); // 1.15; a sprint's: 1.05
 * console.log(motionRateFor(1.2, GAIT_RUN, most));
 * ```
 */
export function motionRateFastest(gaits: MotionGaits, gait: number, fallback: boolean): number {
  if (!gaits.sprints || gait < GAIT_SPRINT) return MOTION_RATE_FASTEST;
  return fallback ? MOTION_RATE_FASTEST_FALLBACK_BESIDE_SPRINT : MOTION_RATE_FASTEST_BESIDE_SPRINT;
}

/**
 * How fast a steady stride is played to go at a speed, its steps made as long as
 * {@link motionStrideFor} says: 1 as performed, kept within {@link MOTION_RATE_SLOWEST} and
 * {@link MOTION_RATE_FASTEST} (or the set's own most for the stride: {@link motionRateFastest}).
 *
 * @param ratio The speed wanted over the stride's own pace.
 * @param gait The stride's gait ({@link GAIT_WALK}, the default, {@link GAIT_RUN} or
 *   {@link GAIT_SPRINT}).
 * @param fastest The most it is played faster. Default {@link MOTION_RATE_FASTEST}.
 * @returns The rate.
 */
export function motionRateFor(
  ratio: number,
  gait: number = GAIT_WALK,
  fastest: number = MOTION_RATE_FASTEST,
): number {
  return Math.min(fastest, Math.max(MOTION_RATE_SLOWEST, ratio / motionStrideFor(ratio, gait)));
}

/** What a speed asked for comes to on a set. */
export interface MotionPace {
  /**
   * The gait it is moved in: {@link GAIT_STAND}, {@link GAIT_WALK}, {@link GAIT_RUN} or
   * {@link GAIT_SPRINT}.
   */
  gait: number;
  /** The speed asked for, metres a second. */
  asked: number;
  /** The speed given: the one asked for when the set covers it, else the nearest it covers below. */
  given: number;
  /** Whether the set does not cover the speed asked for. */
  limited: boolean;
}

/**
 * What a speed asked for comes to on a set: the gait that covers it and the speed given.
 * Where two gaits cover it, the one the body is in stays (so a walk speeding up stays a
 * walk until the walk's own top, and a run slowing down stays a run until the run's own
 * slowest). A speed no gait covers is brought down to the top of the gait below it (or up
 * to the slowest covered, under that), and `limited` says so: never a faster gait played
 * slowly.
 *
 * @param gaits The set's reading.
 * @param asked The speed asked for, metres a second.
 * @param current The gait the body is in now.
 * @param out Filled in place.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { GAIT_STAND, motionPaceFor } from 'gameable/animation';
 *
 * const pace = motionPaceFor(table.gaits, 2.0, GAIT_STAND, { gait: 0, asked: 0, given: 0, limited: false });
 * if (pace.limited) console.log('this character walks at', pace.given, 'm/s at most before it runs');
 * ```
 */
export function motionPaceFor(
  gaits: MotionGaits,
  asked: number,
  current: number,
  out: MotionPace,
): MotionPace {
  out.asked = asked;
  out.limited = false;
  const bands = gaits.bands;
  if (!(asked > 0) || bands.length === 0) {
    out.gait = GAIT_STAND;
    out.given = 0;
    out.limited = asked > 0;
    return out;
  }
  // The gait the body is in, when it covers the speed.
  let below = -1;
  let covering = -1;
  for (let i = 0; i < bands.length; i++) {
    const band = bands[i];
    if (asked >= band.from - PACE_HAIR && asked <= band.to + PACE_HAIR) {
      if (band.gait === current) {
        out.gait = band.gait;
        out.given = asked;
        return out;
      }
      if (covering < 0) covering = i;
    }
    if (band.to + PACE_HAIR < asked) below = i;
  }
  if (covering >= 0) {
    out.gait = bands[covering].gait;
    out.given = asked;
    return out;
  }
  out.limited = true;
  const band = below >= 0 ? bands[below] : bands[0];
  out.gait = band.gait;
  out.given = below >= 0 ? band.to : band.from;
  return out;
}
