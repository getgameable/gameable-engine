/**
 * directedWalk — a character sent somewhere, for a game that steers it by a script or an AI
 * (a presenter on a stage, a character in a room): "go to that spot, arrive facing this way,
 * at this pace, by then if you can". No stick, no path of velocities from the game: the game
 * names the spot, and the walk asks the motion layer for what a person would do.
 *
 * - **a few steps are one performance.** When a take of the set goes from a stand to a stand
 *   over about the distance asked without ever holding a steady walk (a step, two, three),
 *   the character plays that take through, at the performer's own rate, its steps
 *   lengthened or shortened within a natural range so the last one lands on the spot. No
 *   stride loop at all. A take that holds a steady walk is not played this way: a way with
 *   room for steady strides is walked as a velocity asks a walk (the same take, rate and
 *   steps a stick's request gets), and it is the stop, begun a little sooner or later,
 *   that lands it on the spot; never the whole way's strides squeezed.
 * - **a long way is a walk with its own start and stop.** It moves off by the take that
 *   turns the way it has to go (the layer's own choice at a move-off), walks at the pace
 *   asked (the set's own stroll, normal or brisk: its measured speeds, never a name), and
 *   stops by ONE stop of the set, chosen where it has to begin: every frame of the last
 *   metres the walk asks the layer which stop the body would be carried into best now, and
 *   takes it the moment its own travel (with what the body travels while it is carried in)
 *   is what is left to the spot; the stop's walking steps are then lengthened or shortened
 *   so it ends on the spot. Never a slide: only the length of a walking step changes, and
 *   only by a quarter. It does not pass the spot and come back: a stop that has become too
 *   long for what is left is not taken (the best of the stops that still land there is),
 *   and when none lands there the one that passes it least is taken and the plan says
 *   `limited`.
 * - **a pace above the walk's is a run.** A pace the set's run covers is run: the layer's own
 *   move-off into a run, its own steady run, and one stop of the set's run stops, chosen as
 *   a walk's is. A run's steps are never made longer or shorter (its foot is not held where
 *   it lands): the stop is begun where its own travel is what is left, and only the walking
 *   steps it ends with are fitted. It runs no faster than there is room to start and to
 *   stop in: a spot nearer than a run's move-off and stop need is run to more slowly, or
 *   walked to, and the plan says `limited`.
 * - **a spot off its facing is turned to as the set turns.** A standing body sent to a spot
 *   well off its facing either moves off by a take that TURNS AS IT STARTS (read from the
 *   set by what its move-offs do: which way and how far each has turned the body once it
 *   is under way, and how soon), that take entered and held until its turn is made; or it
 *   turns on the spot first, by one of the turns the set marks (the layer's own: the
 *   game's facing is set to the way at once and the layer plays the marked turn whole),
 *   and goes as the turn's last of it is made. Of the two, the one that has the body
 *   travelling toward the spot sooner, by the set's own times; a spot under two metres
 *   away is always turned to first. A set that marks no turn falls back on a turn read
 *   from its stands.
 * - **one take is in the gait asked.** A walk's pace never plays a take that jogs or runs,
 *   however well its length fits, and no take is chosen whose steps would have to be made
 *   shorter than a step can be made (it would carry the body past the spot).
 * - **it arrives facing the way asked.** A small difference is taken up as it stands; a
 *   larger one is a turn on the spot from the set's own turns, scaled to the angle.
 * - **the walker is carried.** While a walk is under way the game's own place for the
 *   character (its walker) is moved by this, as the takes move the body.
 * - **arrived is where it finally stands.** A take's stop ends with the body a hand's width
 *   or two ahead of its feet; a character that then settles into its own stance stands up
 *   over its feet. The walk aims the FEET at the spot, moves the walker back over them as
 *   the body settles, and only then says it has arrived. A walk that still stands more
 *   than 15 cm off takes one more small step from the set to put that right.
 *
 * Allocation-free after construction.
 */
import {
  GAIT_RUN,
  GAIT_SPRINT,
  GAIT_STAND,
  GAIT_WALK,
  MOTION_RATE_NATURAL,
  MOTION_SERVES,
  MOTION_START,
  MOTION_START_REACHED,
  MOTION_START_SETTLED_M,
  MOTION_START_STEER,
  MOTION_START_TURN_LEAST,
  MOTION_START_TURN_MOST,
  MOTION_STRIDE_LONGEST,
  MOTION_STRIDE_SHORTEST,
  motionStartScale,
  type MotionBand,
  type MotionGaitName,
} from './gait';
import { springRing, springTo, type Sprung } from '../life/lifeModel';

import {
  MOTION_FEATURES,
  MOTION_STOP_STYLES,
  motionCost,
  motionStopStyleAnswers,
  type MotionStopStyle,
  type MotionTable,
} from './motionData';
import type { MotionLayer } from './motionLayer';
import { wrapAngle } from './quat';

/**
 * The feel pass on what the walk ITSELF drives (never on a performed take): one switch, off
 * by default, and its four parts, each on with it unless put off. A walk that reaches the
 * right place at the right time is blocking; this is the weight on top of it.
 */
export interface WalkFeel {
  /** The one switch. Off (the default): the walk is, to the last bit, as it was before the pass. */
  on: boolean;
  /**
   * Steering with weight: a walk's turn rate toward the spot comes on and off no faster
   * than a limit, the head and the chest lead the hips toward the spot, and at a run the
   * body leans into the curve.
   */
  steer: boolean;
  /** The speed asked of the takes rises and falls eased, over a time that follows the pace. */
  pace: boolean;
  /** After arrival the body comes back over its feet on a spring, the chest after the hips. */
  settle: boolean;
  /** At a turn on the spot the head goes first to where it will face, and a small facing is taken up eased. */
  facing: boolean;
}

/**
 * What the walk asks of the body's parts ({@link DirectedWalk.body}): where each number is.
 * Angles in radians against the hips' facing, left positive; metres in the body's own frame
 * (x to its left, z ahead). All zero while the feel is off.
 */
export const WALK_BODY = Object.freeze({
  /** The head's turn toward where it is going or will face. */
  head: 0,
  /** The chest's share of the same. */
  chest: 1,
  /** The lean into a curve at a run. */
  lean: 2,
  /** How far the hips still are ahead of where they will rest over the feet. */
  restX: 3,
  restZ: 4,
  /** 1 while the body settles over its feet. */
  settling: 5,
  numbers: 6,
});

/** The feel pass's numbers, in one place. */
export const WALK_FEEL = Object.freeze({
  /** The most a walk's steering changes its turn rate in a second, radians a second each second (458 degrees: 0 to 60 degrees a second in 0.13 s). */
  steerAccel: 8,
  /** The head's and the chest's share of the angle to the spot, and the most each turns, radians. */
  headShare: 0.6,
  headMost: (40 * Math.PI) / 180,
  chestShare: 0.25,
  chestMost: (15 * Math.PI) / 180,
  /** Nearer the spot than this the lead comes off; it is whole from the second distance, metres. */
  leadFromM: 0.5,
  leadWholeM: 1.2,
  /** The lean: its share of the angle a body rounding that curve at that speed balances at, and the most, radians. */
  leanShare: 0.7,
  leanMost: (12 * Math.PI) / 180,
  /** The speed asked rises over this many seconds plus this many per metre a second of the pace; it falls over half as long. */
  paceRiseS: 0.25,
  paceRisePerMps: 0.1,
  /** The speed a walk's rise begins from (just over what the layer takes as asked to move), metres a second. */
  paceFloor: 0.2,
  /** The hips come back over the feet with this half-life, and are called there at this share left, or after this long, seconds. */
  settleHalfLifeS: 0.11,
  settleLeft: 0.03,
  settleMostS: 0.6,
  /** A small facing is taken up by a spring of this frequency (cycles a second) and damping. */
  faceHertz: 1.1,
  faceDamping: 0.75,
});

/**
 * A pace by name: the set's own slowest, middle and fastest steady walk, and `'run'`, the
 * middle of the steady speeds its run shows.
 */
export type WalkPace = 'stroll' | 'normal' | 'brisk' | 'run';

/** Where to go, and how. */
export interface WalkRequest {
  /** The spot, world metres. */
  x: number;
  z: number;
  /** The facing to arrive with, radians about +Y (0 faces +Z). Absent: as it comes. */
  facing?: number;
  /**
   * The pace: a name, or metres a second. Default `'normal'`. Inside what the set's walk
   * covers it walks; above it, it runs (kept to what the set's run covers, and to what
   * there is room for); between the two it goes in the nearer, and the plan says `limited`.
   */
  pace?: WalkPace | number;
  /** Arrive within this many seconds if the set's walking speeds allow it. */
  by?: number;
  /**
   * How it stops: `'easy'` (default: the takes' unhurried stops, for a presenter or a
   * character in a room) or `'quick'` (the shortest stops the set has, for a character
   * that must be on the spot now; at a run: of the stops that end on the spot, the one that
   * has the body still soonest, waited for when it is not due yet).
   */
  arrive?: 'easy' | 'quick';
  /**
   * How it sets off toward a spot well off the way it faces. `'best'` (default): a move-off
   * of the set that turns the body as it starts, or a turn on the spot first, whichever has
   * it travelling sooner by the set's own times. `'moving'`: the body is in motion already
   * though the takes do not have it yet (it comes running out of a get-up): planned as a
   * walk asked of a body under way, never a turn on the spot or a few steps first; its
   * steering bends the way to the spot inside its first strides.
   */
  start?: 'best' | 'moving';
  /**
   * The style of its stop, where the set has stops that state one (a run's, on the shared
   * set): `'gradual'` (it slows and stands upright) or `'hard'` (it brakes). It says WHICH
   * KIND of stop; `arrive` says how soon it must be there. Absent: the character's own
   * (`MotionLayer.stopStyle`, gradual unless the game set it), except for a quick arrival,
   * which then stops by the takes that state no style, as it did before a set stated any.
   */
  stop?: MotionStopStyle;
}

/** What a request came to. */
export interface WalkPlan {
  /** `'none'`: already there. `'turn'`: only a turn. `'steps'`: one take, stand to stand. `'walk'`: a start, a walk, a stop. */
  kind: 'none' | 'turn' | 'steps' | 'walk';
  /** Metres to the spot, and the turn to head for it, radians. */
  distance: number;
  turn: number;
  /** The gait it goes in: the name of the set's band (a walk, a run, or a faster one a set brings). */
  gait: Exclude<MotionGaitName, 'stand'>;
  /** The speed it goes at, metres a second, and the seconds it expects to take. */
  speed: number;
  seconds: number;
  /**
   * The speed it is given is not the one asked: the pace or the time asked for is outside
   * what the set covers, or a run was asked to a spot too near to run to at that speed (it
   * then runs more slowly, or walks); or, set while it walks: no stop of the set ended on the spot from where the body was, and the one that
   * passes it least was taken.
   */
  limited: boolean;
  /** How much its steps are lengthened (over 1) or shortened to land on the spot. */
  stride: number;
}

/** How a walk ended. */
export interface WalkArrival {
  /** Metres from the spot, and radians from the facing asked. */
  error: number;
  facingError: number;
  /** Seconds it took. */
  seconds: number;
}

/** The game's own place for the character: moved by the walk while one is under way. */
export interface Walker {
  x: number;
  z: number;
  /** Radians about +Y. */
  yaw: number;
}

/** A character sent somewhere. */
export interface DirectedWalk {
  /** `'idle'`, or what it is doing: `'steps'`, `'walking'`, `'stopping'`, `'settling'`, `'facing'`. */
  readonly phase: 'idle' | 'steps' | 'walking' | 'stopping' | 'settling' | 'facing';
  /** Whether a walk or a turn is under way. */
  readonly active: boolean;
  /**
   * Whether the walk holds the layer on a performed turn under way at a run
   * (`MotionLayer.turnUnderWay` `'performed'`): from the landing it is entered at to the
   * landing it is left at. A take that states such a turn plays at no other time.
   */
  readonly turningUnderWay: boolean;
  /** The plan in force. */
  readonly plan: Readonly<WalkPlan>;
  /** How the last walk ended. */
  readonly arrival: Readonly<WalkArrival>;
  /**
   * The velocity to hand the character this frame (world metres a second along x and z):
   * what `character.setState` or the animator's state takes.
   */
  readonly ask: Float32Array;
  /** The set's speeds by pace name, metres a second (`run`: 0 on a set that only walks). */
  readonly paces: Readonly<Record<WalkPace, number>>;
  /** The feel pass: its one switch and its four parts (see {@link WalkFeel}). May be changed at any time. */
  readonly feel: WalkFeel;
  /**
   * What the feel pass asks of the body's parts this frame ({@link WALK_BODY} says where each
   * number is): laid on the bones, sprung, by `createWalkFeelLayer`. All zero while the feel
   * is off, and once a walk has arrived.
   */
  readonly body: Float32Array;
  /** Told when a walk or a turn has ended. */
  onArrive: ((arrival: Readonly<WalkArrival>) => void) | null;
  /**
   * Told once per walk, when its stop begins (the stop of the set it has chosen, the
   * slow-down of the one take it plays, or the stop a `cancel` asks for): the metres still
   * to the spot.
   */
  onStop: ((left: number) => void) | null;
  /**
   * Told once per walk, after {@link DirectedWalk.onStop} and before
   * {@link DirectedWalk.onArrive}: the first moment the body no longer travels (under 10 cm
   * a second for a tenth of a second). A stop's last settling step, and the body settling
   * over its feet, come after it. Given the metres it is from the spot then.
   */
  onStopped: ((off: number) => void) | null;
  /**
   * Send the character to a spot.
   *
   * @param request Where, facing which way, at what pace, by when.
   * @param walker The game's place for the character now.
   * @returns The plan.
   */
  go(request: WalkRequest, walker: Readonly<Walker>): Readonly<WalkPlan>;
  /**
   * Turn the character on the spot to face a way.
   *
   * @param facing Radians about +Y.
   * @param walker The game's place for the character now.
   * @returns The plan.
   */
  face(facing: number, walker: Readonly<Walker>): Readonly<WalkPlan>;
  /** Stop where it is, by the takes' own stop. */
  cancel(): void;
  /**
   * How far a body running at a pace still travels when it is stopped by the set's quickest
   * stop: the room a run needs before a spot (for a caller that must know whether a body
   * that comes in running can still stop on it). 0 for a pace the set walks.
   *
   * @param pace Metres a second.
   * @returns Metres.
   */
  stopRoom(pace: number): number;
  /**
   * Every frame, before the character is updated: moves the walker as the takes move the
   * body, and sets {@link DirectedWalk.ask}.
   *
   * @param dt Seconds since the last frame.
   * @param walker The game's place for the character: moved.
   * @returns Whether a walk or a turn is under way.
   */
  update(dt: number, walker: Walker): boolean;
}

/** Options for {@link createDirectedWalk}. */
export interface DirectedWalkOptions {
  /** The character's motion layer. */
  motion: MotionLayer;
  /** The feel pass: `true` for all of it, or its parts by name (see {@link WalkFeel}). Default off. */
  feel?: boolean | Partial<WalkFeel>;
}

/** Nearer than this to the spot there is nowhere to go, metres. */
const THERE_M = 0.12;
/** A facing nearer than this is taken up as the character stands, radians. */
const FACING_SMALL = (25 * Math.PI) / 180;
/** A step may be this much shorter or longer than it was performed. */
const STRIDE_SHORTEST = 0.75;
const STRIDE_LONGEST = 1.3;
/** A turn on the spot may be this much smaller or larger than it was performed. */
const TURN_LEAST = 0.6;
const TURN_MOST = 1.5;
/** A spot nearer than this, and further off the facing than `TURN_FIRST`, is turned toward first. */
const NEAR_M = 2;
/**
 * A way this long or longer is walked by the walk itself, not by one take of a few steps
 * (metres): about where the shared set has room for a move-off and a stop with a stride
 * between them.
 */
const WALK_FROM_M = 2;
/**
 * A turn on the spot that holds its place: the most of the take's own travel taken out under
 * one planted foot, metres (a little under what the engine's hold of a planted foot reaches,
 * 0.12 m: past it the foot is dragged), and how near the spot the body is taken to be on it.
 */
const TURN_HOLD_M = 0.1;
const TURN_ON_M = 0.01;
/** The most the last strides before a stop are walked to one side for it, radians. */
const STOP_SIDE_MOST = (15 * Math.PI) / 180;
const TURN_FIRST = (50 * Math.PI) / 180;
/** Seconds before a stand's last frame a performance is entered at. */
const LEAD_S = 0.3;
/** The walker turns toward the spot at most this fast, radians a second. */
const STEER_RAD = Math.PI / 2;
/** How hard it steers: radians a second per radian its way is off the spot's; at a run. */
const STEER_GAIN = 2;
const STEER_GAIN_FAST = 4;
/**
 * A move-off that follows a turn on the spot begins from a body already stepping: this
 * share of its own time to a metre is counted (measured on the shared set: a body out of a
 * quick turn travels toward its spot about a quarter of a second after it goes).
 */
const AFTER_TURN = 0.5;
/** Seconds the walker takes back over the feet as the body settles into its own stance. */
const SETTLE_S = 0.45;
/** Standing further than this from the spot, a walk takes one more small step. Metres. */
const ADJUST_M = 0.15;
/** A walk asked to stop that has not stood after this many seconds is called arrived (a run: `STOP_PATIENCE_RUN_S`). */
const STOP_PATIENCE_S = 6;
const STOP_PATIENCE_RUN_S = 10;
/**
 * A run's move-off serves a run asked no faster than this much over the speed the move-off
 * itself gets to (the steady run that follows it makes up the rest).
 */
const RUN_START_REACH = 1.1;
/** A move-off is under way once the body goes at this share of the pace it levels at. */
const START_REACHED = MOTION_START_REACHED;
/** What the set's table reads of each move-off (`MotionTable.starts`): numbers per move-off, and where each is. */
const START = MOTION_START.numbers;
const START_STAND = MOTION_START.stand;
const START_GAIT = MOTION_START.gait;
const START_TURN = MOTION_START.turn;
const START_SECONDS = MOTION_START.seconds;
const START_MADE = MOTION_START.made;
const START_MADE_M = MOTION_START.madeMetres;
const START_REACH = MOTION_START.reach;
const START_PACE = MOTION_START.pace;
const START_MARKED = MOTION_START.marked;
/** A move-off's turn is read once the body has travelled this far, metres. */
const START_SETTLED_M = MOTION_START_SETTLED_M;
/** A move-off that turns the body less than this goes straight, radians. */
const START_STRAIGHT = (15 * Math.PI) / 180;
/** A spot further off the body's facing than this is turned to by a take, radians. */
const START_TURN_FROM = (35 * Math.PI) / 180;
/** A turning move-off serves an angle its own turn makes when made this much smaller or larger. */
const START_TURN_LEAST = MOTION_START_TURN_LEAST;
const START_TURN_MOST = MOTION_START_TURN_MOST;
/** A move-off chosen by the walk is entered this long before its last standing frame, seconds. */
const START_LEAD_S = 0.2;
/** A move-off held for its turn is let go after this long whatever it has done, seconds. */
const START_PATIENCE_S = 4;
/**
 * A body turning on the spot toward a spot it is sent to goes when the drawn body is within
 * this of the way: the last of the turn is made as it moves off. Radians.
 */
const GO_FROM = (20 * Math.PI) / 180;
/** The same before the few steps to a near spot, which go where the body faces. */
const GO_FROM_NEAR = (8 * Math.PI) / 180;
/** A facing is made when the drawn body is within this of it, radians. */
const FACED = 0.05;
/** A marked turn that has not made the facing after this long is called made, seconds. */
const SPOT_PATIENCE_S = 5;
/** A turn toward a spot it is sent to that the layer has not begun by then is not waited for (seconds). */
const SPOT_START_S = 1;
/**
 * A marked turn is counted on for an angle its own turn makes when made this much smaller
 * or larger (inside what the layer itself allows a marked turn: the layer picks the turn).
 */
const SPOT_LEAST = 0.6;
const SPOT_MOST = 1.5;
/**
 * Seconds (about a stride) over which the way the body really travels is read against the
 * way it faces: a take does not travel dead along its own facing, and it is the way of
 * travel that has to pass through the spot.
 */
const DRIFT_S = 0.6;
/** Slower than this the body's way of travel is not read, metres a second. */
const DRIFT_MPS = 0.5;
/**
 * Slower than this, for this long, the body has stopped travelling. Metres a second,
 * seconds. Ten centimetres a second, not five: a quick stop from a run is at its slowest 3
 * to 11 cm a second for a quarter of a second, then takes its settling step; at five the
 * moment would fall after that step, a fifth of a second before it is called arrived.
 */
const STOPPED_MPS = 0.1;
const STOPPED_S = 0.1;
/**
 * A body going faster than this when it is sent somewhere is under way: it goes on from
 * the stride it is in (a walk with its own stop), and is not taken back to a stand to play
 * one take from its start, nor turned on the spot first. Metres a second.
 */
const UNDER_WAY_MPS = 0.5;
/**
 * A turn under way at a run played as performed (`MotionLayer.turnUnderWay` `'performed'`):
 * taken for a spot at least this far off his way, radians (nearer his way than that the
 * steering has him round within a few steps)...
 */
const ROUND_FROM = (25 * Math.PI) / 180;
/**
 * ...and less than this far off it (from about a quarter turn on, the set's own turning
 * takes answer a run sent aside by the layer's search, and end within a third of a metre).
 */
const ROUND_TO = (80 * Math.PI) / 180;
/**
 * ...a landing of it that agrees is waited for over this many footfalls of the run at the
 * most (a stride, and the footfall it was sent in), and this many seconds; the run is
 * steered meanwhile exactly as it is without the turn, and after...
 */
const ROUND_WAIT_FALLS = 3;
const ROUND_WAIT_S = 1;
/**
 * ...it may be entered at any of this many of its landings from its first (the foot it
 * begins on, the other foot, the first foot again), the first of them whose stance agrees
 * with the planted foot of the frame playing: the take's later steps are the same turn
 * further round, and a run's feet do not stand where every take's first step has them...
 */
const ROUND_ENTRIES = 3;
/**
 * ...and it is entered only with this much ground left, beyond the unhurried stop's own,
 * from the landing it would be left at. Metres. It is left before the step that would carry
 * him past the way to the spot (`ROUND_PAST`), so up to a step of its turn is still to
 * steer afterwards, and the stop is then looked for on what ground is left: with 1 to 4 m
 * of it, runs sent 8 m aside stood up to 40 cm further from the spot than the steered run
 * does, and more of them took one more step after the stop; with 6 m the turn is played
 * only where the run has the ground to run it out (sent 40 m aside it ends as the steered
 * run ends, within 1 cm), and a run sent to a near spot is steered exactly as without the
 * turn...
 */
const ROUND_AFTER_M = 6;
/**
 * ...and a turn to his LEFT with this much (the set's turn to the left is the one to the
 * right mirrored, and its landings agree with the run's feet later: with 6 to 10 m of
 * ground more of the runs sent 12 and 16 m to his left took one more step after the stop
 * than the steered run; with 12 m no more than it)...
 */
const ROUND_AFTER_LEFT_M = 12;
/**
 * ...and it is left at a landing when its next step would carry the body past the way to
 * the spot by more than this, radians (the take's steps turn more each: 7, 14, 23, 32
 * degrees; left at the landing "nearest what is needed" a body sent 45 degrees to its right
 * turned 66 and was steered back. The steered run itself never has the spot more than 5
 * degrees on the other side of its way)...
 */
const ROUND_PAST = (5 * Math.PI) / 180;
/**
 * ...counting what the take still turns him after a landing it is left at: the layer plays
 * on for about this long, seconds, before it is off the take and the change has settled
 * (in a simulation the facing went on 6 degrees after the take's fourth landing and 10 to
 * 12 after its fifth).
 */
const ROUND_OFF_S = 0.1;
/**
 * A stop is taken when its steps would land on the spot made no more than this much longer
 * (taken earlier, its steps would have to be stretched further than they need be)...
 */
const STOP_AHEAD = 1.05;
/**
 * ...and it is the stop the body is carried into best while its steps would not have to be
 * made shorter than this. Below it (the stop that matches best has become too long for what
 * is left), the best of the stops that still land on the spot is taken instead.
 */
const STOP_SOON = 0.9;
/**
 * What a stop whose steps have to be made longer or shorter costs against how well the
 * body is carried into it (a match's cost is 1 to 3): a quarter off counts about 1.
 */
const STOP_STRIDE_COST = 4;
/**
 * The same where a stop entered on the planted foot is chosen with every take played as
 * performed (`takesPlayed: 'chosen'`): nothing is made longer or shorter after, so how far
 * the stop's own steps end from the spot weighs ten times as much.
 */
const CHOSEN_STRIDE_COST = 40;
/**
 * `MotionLayer.stopEnd` `'short'` with takes played as performed: a stop whose own travel
 * would carry the body past the spot by more than this is not taken while another is to be
 * had, metres (within it the body counts as at the spot).
 */
const SHORT_PAST_M = 0.05;
/**
 * For a quick arrival (`arrive: 'quick'`): what each second a stop takes before the body is
 * still costs against the same, and how much longer than the quickest stop still to come
 * a stop may take and be taken now, seconds.
 */
const STOP_SECONDS_COST = 2;
const STOP_QUICK_SLACK_S = 0.15;
/**
 * With `MotionLayer.stopFoot` `'landed'`, the best of the stops that still end on the spot
 * (`stopThatLands`) is never a frame that has DOWN a foot the body has in the air; with
 * `'any'` (the default) nothing of this is asked. A foot is in the air when the take playing has
 * it up at its frame (`MotionTable.down` under a half) and does not set it down within
 * `FOOT_SOON_S` (seconds, by the take's own clock, round the loop of a steady stretch: a
 * foot about to land has as good as landed), and its ankle is there more than `FOOT_UP_M`
 * (metres) higher over the floor than the stop's frame has it. Entered at such a frame, the
 * foot would have to be at the floor at once.
 */
const FOOT_SOON_S = 0.2;
const FOOT_UP_M = 0.03;
/**
 * While only such frames end on the spot, no stop is taken: the walk goes on, for this many
 * seconds in one walk at the most, about a step (on the shared set's walks a foot is in the
 * air so for 0.3 to 0.5 s at a time, then neither is for 0.13 s or more; a run has one foot
 * or the other so nearly all the time, and changes foot every 0.3 to 0.4 s); after that the
 * stop is left to the layer's own search from where the body is.
 */
const FOOT_WAIT_S = 0.5;
/**
 * Seconds of the difference between the body's speed and a stop's first frame's that the
 * body still travels while it is carried into the stop (the layer carries the speed over a
 * jump with a half-life of 0.07 s).
 */
const STOP_CARRY_S = 0.07 / Math.LN2;
/**
 * A walk's stop entered on the planted foot (`MotionLayer.stopEntry` `'planted'`): each foot
 * the walk has planted is within this of where the stop's frame has it against the body,
 * metres over the floor...
 */
const ENTRY_AGREE_M = 0.03;
/**
 * ...each metre of that counts this much against how well the body is carried into the stop
 * and how much its steps would have to be made longer or shorter (3 cm: as steps made a
 * sixteenth longer)...
 */
const ENTRY_AGREE_COST = 8;
/** ...a foot in its last time in the air before the stand still has this long of it at the entry, seconds... */
const ENTRY_AIR_S = 0.2;
/** ...a foot planted since a stand is that stand's until this long after the first foot lifts, seconds... */
const ENTRY_LEAVE_S = 0.15;
/** ...the stops the walk comes to are looked for this far ahead, seconds (a walk's stride and a little), in no more steps than this... */
const ENTRY_AHEAD_S = 1.2;
/**
 * A playhead within this much of a whole frame is on that frame, frames. A take played at
 * its own rate has its playhead on whole and half frames to a few billionths, a hair over
 * or under: read by the frame under it alone, the plan of the stop's entry took the frame
 * before for one of two walks a billionth of a metre apart (other metres counted until the
 * entry, another foot read as planted, the stop's steps dialled otherwise).
 */
const FRAME_ROOM = 1e-6;
const ENTRY_STEPS = 240;
/**
 * ...the walk's own steps until the stop is entered may be made this much shorter or longer
 * than performed, so the stop's own are nearer as performed; what that costs, against the
 * same of the stop's steps (`STOP_STRIDE_COST`)...
 */
const ENTRY_WALK_LEAST = 0.9;
const ENTRY_WALK_MOST = 1.1;
const ENTRY_WALK_COST = 2;
/**
 * ...each metre a stop's own planted feet travel by the take itself, from the frame it is
 * entered at to its stand, counts this much (a read whose planted foot slips 10 cm more:
 * as steps made more than a third longer: nearly never taken while another agrees)...
 */
const ENTRY_OWN_COST = 15;
/** ...and a stop whose own planted feet travel further than this is not entered so at all, metres... */
const ENTRY_OWN_MOST = 0.12;
/**
 * ...a foot still to be placed is at the floor while its ankle is no more than this over its
 * standing height, metres; each metre it travels there before the take marks it down (the
 * end of a lifted step coming in low, a foot shuffled along the floor), from the frame the
 * stop is entered at to its stand, counts this much: 25 cm more of it as steps made a
 * quarter longer or shorter. (Measured on the set's walk stops on one body: 0 to 56 cm from
 * one take to another, and the drawn feet follow the reading, r 0.92 over 193 walks. With
 * this cost and the sway's in, over 94 sampled walks, a landing's travel at the floor
 * before its mark is 38 and 42 cm at the median, as drawn, where it was 63 and 64. It is
 * paid in the planted feet's travel once down, 3.2 cm at the median where it was 2.5: the
 * stops taken instead are ones whose own planted feet travel further. At 8: 5.1 cm.)
 * IT STANDS AT NOTHING: the reading is kept, to be tried again, and counts for nothing.
 * Measured at 4 under a layer that fits the takes to the body (which pins a landed foot, so
 * the travel this reads is gone there), over thirty walks of two bodies: alone it moved one
 * frame of one walk; with the sway's cost beside it one walk ended 12.3 cm short of its
 * spot (0.8 cm without) and four walks ended facing further off their way. Every gain
 * counted there was the sway's alone...
 */
const ENTRY_LOW_M = 0.02;
const ENTRY_LOW_COST = 0;
/**
 * ...each metre the stop's hips travel across its own way (from the furthest to one side of
 * the line between where it is entered and where it stands to the furthest to the other:
 * the take's own sway) counts this much: 3.3 cm more of it as steps made a quarter longer
 * or shorter. (Measured: 1 to 7 cm from one take to another, and the drawn hips follow the
 * reading closely, r 0.96 over 193 walks. With both costs in, the stop that sways most is
 * taken on 19 of 94 sampled walks where it was taken on 48, and the drawn sway is 5.0 cm at
 * the median where it was 6.8; the body then stands 5.7 and 5.8 cm from the spot at the
 * median where it stood 5.0 and 5.3. At 60, with the other cost at 8, one walk in 100 no
 * longer finds a stop whose planted foot agrees. The stop that sways least is the mirrored
 * short stop, which the pointing's bound below keeps a walk out of: see
 * `ENTRY_POINT_MOST`.)...
 */
const ENTRY_SWAY_COST = 30;
/**
 * ...each radian a planted foot points otherwise in the stop's frame than in the walk's
 * (about the upright, against the body: `MotionTable.footYaw`) counts this much: the foot
 * is on the floor, and what it turns there it turns under the body's weight, its heel
 * swinging round its ball. 0.05 a degree: the 3.5 mm a heel swings for a degree, at what a
 * planted foot's own travel costs (`ENTRY_OWN_COST`)...
 */
const ENTRY_POINT_COST = (0.05 * 180) / Math.PI;
/**
 * ...and a stop at which a planted foot would point further off than this is entered only
 * when no stop that agrees points nearer (radians; 10 degrees): the bound falls back, a
 * walk is never left without its stop for it. (Measured on the set's walk stops, 100
 * sampled walks of three bodies: on every walk some stop that agrees is within the bound,
 * so the fall-back was not reached. The mirrored short stop never points nearer than 19
 * degrees: it is its source take mirrored, and has the performer's left foot, turned out
 * 26 to 29 degrees there, on the right, which the walk has turned out 8. It is taken on
 * none of the 100 where it was taken on 46, and the stop that sways most on 72 where it was
 * taken on 27: the drawn sway is 6.9 cm at the median where it was 5.0. `Infinity`: no
 * bound, the cost alone.)...
 */
const ENTRY_POINT_MOST = (10 * Math.PI) / 180;
/** ...the stop found at the last update is kept unless another is better by this (the walk's steps are being made for it)... */
const ENTRY_KEEP_COST = 0.3;
/**
 * ...and where none of them ends on the spot any more, one that passes it by no more than
 * this is taken (metres), before a stop that pins a foot where it is.
 */
const ENTRY_PAST_M = 0.15;

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * Make a directed walk for a character under the motion layer.
 *
 * @param options See {@link DirectedWalkOptions}.
 * @returns The walk.
 *
 * @example
 * ```ts
 * import { createDirectedWalk } from 'gameable/animation';
 *
 * const walk = createDirectedWalk({ motion });
 * const walker = { x: 0, z: 0, yaw: 0 }; // the game's place for the character
 * walk.onArrive = (arrival) => console.log('there, within', arrival.error, 'm');
 * walk.go({ x: 3, z: 2, facing: Math.PI, pace: 'stroll' }, walker);
 * // every frame, before the character's animator updates:
 * walk.update(dt, walker);
 * holder.position.set(walker.x, 0, walker.z);
 * holder.rotation.y = walker.yaw;
 * animator.setState({ velocity: [walk.ask[0], 0, walk.ask[1]] });
 * ```
 */
export function createDirectedWalk(options: DirectedWalkOptions): DirectedWalk {
  const motion = options.motion;
  const plan: WalkPlan = {
    kind: 'none',
    gait: 'walk',
    distance: 0,
    turn: 0,
    speed: 0,
    seconds: 0,
    limited: false,
    stride: 1,
  };
  const arrival: WalkArrival = { error: 0, facingError: 0, seconds: 0 };
  const ask = new Float32Array(2);
  const paces: Record<WalkPace, number> = { stroll: 0, normal: 0, brisk: 0, run: 0 };
  let phase: DirectedWalk['phase'] = 'idle';
  let goalX = 0;
  let goalZ = 0;
  let facing = NaN;
  let quick = false;
  /** The style of stop this walk was asked (`WalkRequest.stop`), when it states one. */
  let styled: MotionStopStyle | undefined;
  let elapsed = 0;
  let stopping = 0;
  /** The performance to start (a frame of the set), or -1; and whether it has got going. */
  let pending = -1;
  let underWay = false;
  let responsivenessWas = -1;
  /** The facing asked for on arrival, kept while the character first turns toward a near spot. */
  let facingAfter = NaN;
  let turnFirst = false;
  /** Whether the spot it was sent to was a near one (under `NEAR_M`): its turns are entered where their turning begins. */
  let nearMove = false;
  let paceAsked = 0;
  /** The set these numbers were read from. */
  let table: MotionTable | null = null;
  let band: MotionBand | null = null;
  /** The speeds its run covers, when it has one. */
  let runBand: MotionBand | null = null;
  /**
   * Every move-off the set has (a stand a take leaves into a walk, a run or a faster gait
   * and holds it): `START` numbers each: its stand, the gait's code, the turn the body has
   * made once it is under way (radians, left positive), the seconds to its first metre,
   * the frame its turn is made by and the metres travelled by then, the metres before it
   * goes at nine tenths of the pace it levels at, and that pace.
   */
  let starts: Float32Array = new Float32Array(0);
  /** Per marked turn of the set: the seconds from its first frame until all but `GO_FROM` of it is made. */
  let turnGo = new Float32Array(0);
  /** The move-off this walk chose and holds until its turn is made (its place in `starts`), or -1; and for how long. */
  let starting = -1;
  let startingFor = 0;
  let startingOn = false;
  /** Whether the turn under way is the layer's (a marked turn: the game's facing set at once), whether it has begun, and for how long. */
  let spotting = false;
  let spotBegun = false;
  let spotFor = 0;
  /** Seconds a marked turn has waited for a layer that has not made its first update. */
  let beginFor = 0;
  /** What `startFor` and `turnSeconds` last found: the seconds until the body travels. */
  let startSeconds = Infinity;
  /** Per stand of the set, the move the take makes after it: x, z, turn, seconds (NaN: none). */
  let moves = new Float32Array(0);
  /** Whether the set has a start that turns as it moves off. */
  let turnStarts = false;
  /**
   * Per gait (by its code): seconds of travel a stop takes at the speed it starts from,
   * unhurried and the shortest; and the longest any stop travels from its first slowing
   * frame, metres.
   */
  let stopEasy = new Float32Array(3);
  let stopQuick = new Float32Array(3);
  let stopLongest = new Float32Array(3);
  /**
   * The same three per stop style a set states (`MOTION_STOP_STYLES`, by its code; the three
   * above are of the takes that state none), and whether the set has a run's stop of it.
   */
  let styledEasy: Float32Array[] = [];
  let styledQuick: Float32Array[] = [];
  let styledLongest: Float32Array[] = [];
  let styledRun: boolean[] = [];
  /** Per frame: how much of its travel to the next stand the take runs (its steps there are left as performed). */
  let runPart = new Float32Array(0);
  /** Every frame of the set that is in a slow-down to a stand: where a stop may be entered. */
  let stopFrames = new Int32Array(0);
  /**
   * Per frame of `stopFrames`: the seconds from there until the body no longer travels (its
   * speed under `STOPPED_MPS` for `STOPPED_S`, or it stands): a quick stop brakes, is
   * still, and only then takes its settling step.
   */
  let stopStill = new Float32Array(0);
  /**
   * The places in `stopFrames` of the frames a WALK's stop may be entered at on the planted
   * foot (`MotionLayer.stopEntry` `'planted'`): a walking frame that leaves a later hold of
   * the feet a foot to place. No foot is down there that stays down until the take's stand
   * (it lifts again for another step), none that is still its last stand's, and a foot in
   * its last time in the air before the stand has `ENTRY_AIR_S` of it left.
   */
  let stopOpen = new Int32Array(0);
  /**
   * Per frame of `stopOpen`: how far the take's own planted feet travel over the floor from
   * there to its stand, metres (the foot that travels further): what a read's slipping foot
   * brings into the stop.
   */
  let stopOwn = new Float32Array(0);
  /**
   * Per frame of `stopOpen`: how far a foot still to be placed travels over the floor, from
   * there to the take's stand, while it is at the floor (`ENTRY_LOW_M`) and the take does not
   * mark it down yet, metres (the foot that travels further; each landing counted from where
   * the foot was last higher): a landing that comes in low and still travels.
   */
  let stopLow = new Float32Array(0);
  /**
   * Per frame of `stopOpen`: how far the take's hips travel across its own way from there to
   * its stand, metres: from the furthest to one side of the line between the two places to
   * the furthest to the other.
   */
  let stopSway = new Float32Array(0);
  /**
   * What `stopOnFoot` last found: how many of its steps ahead (an update each) its stop is
   * entered (0: now), and what it is: 1 a stop that agrees with the planted foot and ends on
   * the spot, 2 one that ends on the spot and agrees less well, 3 one that passes the spot a
   * little, 0 none yet (a stop that may agree is not due), -1 none at all.
   */
  let entryIn = 0;
  let entryKind = -1;
  /** ...how long the walk's steps are best made until that stop is entered (1: as performed)... */
  let entryDial = 1;
  /** ...and whether this walk's stop was entered so. */
  let entered = false;
  /** The stop found at the last update (-1: none), and how much longer than its take's own the walk's steps are travelling (eased over a stride). */
  let entryPlan = -1;
  let entryMade = 0;
  /** The take's clock as it last went, frames of the set a second, and where it was (-1: not known). */
  let entryClock = 0;
  let entryWas = -1;
  /**
   * Per step ahead: the walk's own motion there as the table scales it (features 12 on), and
   * which feet it has planted (left, right).
   */
  let entryBody = new Float32Array(0);
  let entryDown = new Uint8Array(0);
  /** Per step ahead: how the walk has each foot pointing there (left, right; `MotionTable.footYaw`). */
  let entryPoint = new Float32Array(0);
  /** Per step ahead: the metres the walk has covered by then. */
  let entryGone = new Float32Array(0);
  /** Per stand of the set: 1 when the move after it goes faster than a walk does (it jogs or runs). */
  let moveFast = new Uint8Array(0);
  /** Per stand of the set: 1 when the move after it holds a steady gait for a second or more. */
  let moveSteady = new Uint8Array(0);
  /** Whether the stop under way is one this walk chose (the layer is held on it). */
  let held = false;
  /** Whether this walk's stop has been said, and the fastest it has gone (for the one take's slow-down). */
  let stopSaid = false;
  let fastest = 0;
  /** Whether it has been said that the body no longer travels, and the seconds it has been still. */
  let stoppedSaid = false;
  let still = 0;
  /** The pace as it was asked (a name or a speed), for a run that turns on the spot first. */
  let paceWanted: WalkPace | number | undefined;
  /** Whether the step being taken is the one more small step at the end. */
  let adjusting = false;
  /**
   * Whether this walk asks its takes for the body's OWN way and turns the body by its
   * steering: a walk from a stand with no take chosen to turn it as it moves off, to a spot
   * the body does not face (a walk that goes on from a turn on the spot before that turn is
   * all made among them) or at a pace its main take is hurried for (see `go`).
   */
  let bearing = false;
  /** What that steering turned the body by itself at the last update, radians a second. */
  let steered = 0;
  /**
   * A performed turn under way (`MotionLayer.turnUnderWay` `'performed'`): the take of the
   * set this walk waits to enter or is on (its place in the set's takes), or -1; whether it
   * has been entered (the layer is held on it) and whether the layer has been seen on it;
   * the seconds waited, or on it; the run's footfalls counted while it waits and the feet
   * that were down at the last update (left 2, right 1; -1: not read yet); and the next
   * landing of the take at which leaving it is weighed.
   */
  let rounding = -1;
  let roundingOn = false;
  let roundingSeen = false;
  let roundingFor = 0;
  let roundingFalls = 0;
  let roundingDown = -1;
  let roundingStep = 0;
  /** How far the body's way of travel is off the way it faces, radians, over about a stride. */
  let drift = 0;
  /**
   * The same as the set's main walking take has it, read off its loop (radians, left
   * positive; 0 on a set whose main take has no loop): what a walk that goes on from a turn
   * on the spot begins with, instead of finding it out over its first strides.
   */
  let mainDrift = 0;
  const again: WalkRequest = { x: 0, z: 0 };
  /** Where it was sent while it was still stopping: gone to when it stands. */
  const next: WalkRequest = { x: 0, z: 0 };
  let waiting = false;
  /** How far ahead of its feet the take's stand has the body (world x, z), and the settling back over them. */
  let leanX = 0;
  let leanZ = 0;
  let settleFor = 0;
  /**
   * Whether the turn on the spot under way holds its place (the layer's scale of a take's
   * travel is this walk's meanwhile), and per foot (left, right) the metres of the take's
   * travel taken out since that foot came down.
   */
  let placeHeld = false;
  /**
   * How far to one side of the way the body faces the stop it would take now carries it,
   * radians (left positive): the last strides before the stop are walked that much to the
   * other side, so the stop ends on the spot and not beside it.
   */
  let stopSide = 0;
  const placeTaken = new Float32Array(2);
  let adjusted = false;
  /** This frame: metres left to the spot, the way to it, and the walker's turn, radians a second. */
  let left = 0;
  let heading = 0;
  let turnBy = 0;
  // ---- the feel pass (see `WalkFeel`): nothing below is read while its switch is off
  const feelAsked = options.feel;
  const feel: WalkFeel = {
    on: feelAsked === true || (typeof feelAsked === 'object' && feelAsked.on !== false),
    steer: typeof feelAsked !== 'object' || feelAsked.steer !== false,
    pace: typeof feelAsked !== 'object' || feelAsked.pace !== false,
    settle: typeof feelAsked !== 'object' || feelAsked.settle !== false,
    facing: typeof feelAsked !== 'object' || feelAsked.facing !== false,
  };
  /** What the take itself turned the body by at the last update, radians a second. */
  let turnOwn = 0;
  const body = new Float32Array(WALK_BODY.numbers);
  /** The turn rate the steering has eased to (radians a second), and whether it steered this update. */
  let steerRate = 0;
  let steering = false;
  let frameDt = 0;
  /** The speed asked: where its rise or fall began, where it goes, for how long of how long, and what it is now. */
  let paceFrom = 0;
  let paceTo = 0;
  let paceFor = 0;
  let paceOver = 0;
  let paceNow = 0;
  /** The slowest the gait asked is asked at (a run's rise begins there: under it, a walk would answer). */
  let paceFloor = 0;
  /** The way last asked, for a fall that goes on in the stop. */
  let askSin = 0;
  let askCos = 1;
  /** The share of the settle still to come, sprung; where the body stood ahead of its feet when it began. */
  const settleLeft: Sprung = { x: 0, v: 0 };
  let settleX = 0;
  let settleZ = 0;
  /** A small facing taken up as it stands: the angle still to turn, sprung. */
  const faceLeft: Sprung = { x: 0, v: 0 };
  let faceOn = false;
  /** Which way round the head leads a turn of about a half turn (kept, so it does not flip sides). */
  let leadSide = 0;

  /**
   * The speed to ask this frame, eased toward a speed (feel, `pace`): a rise and a fall
   * with a soft beginning and end, over a time that follows the pace. A rise begins from
   * the gait's floor (the layer answers a speed under it by standing, or by a slower gait)
   * and a fall ends there.
   *
   * @param to The speed wanted.
   * @param dt Seconds.
   * @returns The speed to ask.
   */
  function easedPace(to: number, dt: number): number {
    if (to !== paceTo) {
      const rise = to > paceNow;
      // (from a stand the pace is asked at once: it is by the speed first asked that the
      // layer chooses the performed start; a body under way is brought to a new pace eased)
      paceFrom = rise && !(paceNow > 0) ? to : paceNow;
      paceTo = to;
      paceFor = 0;
      const over = WALK_FEEL.paceRiseS + WALK_FEEL.paceRisePerMps * Math.max(to, paceNow);
      paceOver = rise ? over : over / 2;
    }
    paceFor += dt;
    const u = paceOver > 0 ? Math.min(1, paceFor / paceOver) : 1;
    const floor = paceTo > 0 ? 0 : Math.min(paceFloor, paceFrom);
    // (a fall ends at the gait's floor, then nothing is asked)
    paceNow =
      u >= 1 ? paceTo : paceFrom + (Math.max(paceTo, floor) - paceFrom) * u * u * (3 - 2 * u);
    return paceNow;
  }

  /**
   * What the feel asks of the head, the chest and the lean this frame, and where the eyes
   * are sent (the layer's own look, {@link MotionLayer.look}).
   *
   * @param walker The game's place for the character.
   */
  function lead(walker: Readonly<Walker>): void {
    const F = WALK_FEEL;
    const facingBody = walker.yaw + motion.offset[2];
    let to = NaN;
    let share = 1;
    if (phase === 'facing' || phase === 'settling') {
      // (a turn on the spot, or one that follows the settle: the head goes first to where it will face)
      if (feel.facing && !Number.isNaN(facing)) to = facing;
    } else if (feel.steer && (phase === 'walking' || phase === 'steps')) {
      const far = Math.hypot(goalX - walker.x, goalZ - walker.z);
      share = clamp((far - F.leadFromM) / (F.leadWholeM - F.leadFromM), 0, 1);
      to = Math.atan2(goalX - walker.x, goalZ - walker.z);
    }
    let angle = Number.isNaN(to) ? 0 : wrapAngle(to - facingBody);
    // (about a half turn is either way round: the side it began on is kept)
    if (Math.abs(angle) > (150 * Math.PI) / 180) {
      if (leadSide === 0) leadSide = angle >= 0 ? 1 : -1;
      angle = leadSide * Math.abs(angle);
    } else leadSide = 0;
    body[WALK_BODY.head] = clamp(angle * F.headShare, -F.headMost, F.headMost) * share;
    body[WALK_BODY.chest] = clamp(angle * F.chestShare, -F.chestMost, F.chestMost) * share;
    const looks = motion.direction.lookTo;
    if (!Number.isNaN(to) && share > 0 && Math.abs(angle) > 0.09) {
      looks[0] = phase === 'facing' || phase === 'settling' ? walker.x + Math.sin(to) * 4 : goalX;
      looks[1] = phase === 'facing' || phase === 'settling' ? walker.z + Math.cos(to) * 4 : goalZ;
      looks[2] = 1;
    } else looks[2] = 0;
    // The lean, at a run: into the curve, by what a body rounding it at that speed balances
    // at (its speed times its turn rate against gravity). Only for the turning the walk and
    // the layer's pull make: a take that turns has its performer's own lean.
    let lean = 0;
    if (feel.steer && plan.gait !== 'walk' && (phase === 'walking' || phase === 'stopping')) {
      const speed = Math.hypot(motion.velocity[0], motion.velocity[1]);
      const turns = motion.velocity[2] - turnOwn;
      lean = clamp(F.leanShare * Math.atan((speed * turns) / 9.81), -F.leanMost, F.leanMost);
    }
    body[WALK_BODY.lean] = lean;
  }

  /**
   * Lengthen or shorten the steps of the take playing so that the travel it still has before
   * it stands is the distance left (eased, within a quarter).
   *
   * @param dt Seconds.
   */
  function fit(dt: number): void {
    const frame = motion.debug.at;
    if (frame < 0) return;
    const travel = motion.table.toStand[frame * 2];
    if (!(travel > 0.1) || left < 0.03) return;
    // (a run's steps are left as performed: its foot is not held where it lands, so a step
    // made longer or shorter there is a foot that slides; what is left is taken up by the
    // walking steps the stop ends with)
    const runs = frame < runPart.length ? runPart[frame] : 0;
    let want = 1;
    // (every take played as performed, `takesPlayed`: no step is made longer or shorter)
    if (motion.takesPlayed === 'fitted' && motion.table.gaits.now[frame] <= GAIT_WALK)
      want = clamp(
        runs > 0 ? (left - runs) / Math.max(0.1, travel - runs) : left / travel,
        STRIDE_SHORTEST,
        STRIDE_LONGEST,
      );
    motion.stride += (want - motion.stride) * Math.min(1, dt / 0.2);
  }

  /**
   * Turn the walker toward the spot, less whatever the take already turns that way.
   *
   * @param yaw The walker's facing.
   * @param most The fastest it steers, radians a second.
   */
  function steer(yaw: number, most: number): void {
    // (a run covers a way off its line twice as fast as a walk does: it is steered twice as hard)
    const gain = plan.gait !== 'walk' ? STEER_GAIN_FAST : STEER_GAIN;
    let want = clamp(wrapAngle(heading - yaw) * gain, -most, most);
    // (feel, `steer`: the rate wanted is come to, not taken at once: a walk's turn rate
    // changes no faster than a limit)
    if (feel.on && feel.steer) want = easedSteer(want, wrapAngle(heading - yaw));
    turnBy +=
      want > 0 ? Math.max(0, want - Math.max(0, turnBy)) : Math.min(0, want - Math.min(0, turnBy));
  }

  /**
   * The turn rate the steering has come to, on its way to a rate wanted (feel, `steer`): it
   * changes by no more than a limit each second, and is never more than it can still come
   * down from, at that limit, before the body is on its way (so it does not swing past).
   *
   * @param want The rate wanted, radians a second.
   * @param off The angle still to turn, radians.
   * @returns The rate to turn at.
   */
  function easedSteer(want: number, off: number): number {
    // (at a walk only. At a run the walker's turn is not the drawn body's: the layer brings
    // the body round to it by its own pull, half way in 0.6 s, which is the run's weight
    // already; a limit here only moved the path, and a run to a spot 30 degrees off its
    // facing then ended 3 to 33 cm further from it. Its weight is the lean, and the lead.)
    // (nor has a run a rate of the steering's to come off: see `coast`)
    if (plan.gait !== 'walk') {
      steerRate = 0;
      return want;
    }
    steering = true;
    const most = WALK_FEEL.steerAccel;
    const reach = Math.sqrt(2 * most * Math.abs(off));
    const step = most * frameDt;
    steerRate += clamp(clamp(want, -reach, reach) - steerRate, -step, step);
    return steerRate;
  }

  /**
   * The turn rate the steering still has in an update it is not asked in (feel, `steer`): it
   * comes off at the same limit, where it was dropped at once.
   *
   * @returns The rate to turn at, radians a second.
   */
  function coast(): number {
    if (!feel.on || !feel.steer || steering || steerRate === 0) return 0;
    const step = WALK_FEEL.steerAccel * frameDt;
    steerRate -= clamp(steerRate, -step, step);
    return steerRate;
  }

  /**
   * Whether a frame of the set in force is in a take's slow-down to a stand: a frame a stop
   * may be entered at.
   *
   * @param f The frame, in the set's arrays.
   * @returns Whether it is.
   */
  function stopsAt(f: number): boolean {
    const t = motion.table;
    return (
      t.gaits.toward[f] === GAIT_STAND && t.gaits.now[f] !== GAIT_STAND && t.toStand[f * 2] > 0
    );
  }

  /**
   * The style of stop a body going in a gait is stopped by now, as its code: the one this
   * walk states (or the character's own), where the set has a run's stop of it; 0: the takes
   * that state none (a walk, a sprint, a set that states no style, `'plain'`).
   *
   * @param gait The gait's code.
   * @param pace The run's STEADY pace, metres a second: a run too slow for a style's run-in
   *   is stopped by the takes that state none, as the layer stops it
   *   (`motionStopStyleAnswers`, the layer's own gate). Of the body now: the layer's reading
   *   (`MotionLayer.steadyPace`: the pace its stride is played at, not its speed at the
   *   instant, which rises and falls through the stride). Of a run being planned: the pace
   *   it will be asked to hold, which is what the layer will read of it.
   * @returns The code in `MOTION_STOP_STYLES`.
   */
  function styleFor(gait: number, pace: number): number {
    const style = motion.direction.stopStyle ?? motion.stopStyle;
    if (style === 'plain' || gait !== GAIT_RUN) return 0;
    const code = MOTION_STOP_STYLES.indexOf(style);
    if (!styledRun[code]) return 0;
    return motionStopStyleAnswers(motion.table, code, pace) ? code : 0;
  }

  /**
   * Whether a stop of the style in force may be entered at a frame: a frame of a take that
   * states that style, or, for the takes that state none, a frame a search may land on.
   *
   * @param f The frame, in the set's arrays.
   * @param code The style's code (`styleFor`).
   * @returns Whether it may.
   */
  function offered(f: number, code: number): boolean {
    const t = motion.table;
    return code === 0 ? t.matchable[f] !== 0 : t.stopStyle[f] === code;
  }

  /**
   * Read the set in force: its walking speeds, and what its stops take.
   */
  function read(): void {
    if (motion.table === table) return;
    table = motion.table;
    const gaits = table.gaits;
    band = null;
    for (const b of gaits.bands) if (b.gait === GAIT_WALK) band = b;
    paces.stroll = band?.slowest ?? 0;
    paces.brisk = band?.fastest ?? 0;
    // (`normal` is the walk as its performer walked it: the pace of the walk's main take,
    // the longest steady stretch the set holds at a walk, which every walk of some metres
    // plays. Asked that pace the take is played as performed. It was the middle between
    // the slowest and the fastest steady takes, which a set's slow walk pulls down: the
    // main take was then played on steps a tenth shorter than performed.)
    let main = 0;
    let mainFor = 0;
    mainDrift = 0;
    for (const stretch of gaits.stretches) {
      if (stretch.gait !== GAIT_WALK || stretch.seconds <= mainFor) continue;
      mainFor = stretch.seconds;
      main = stretch.pace;
      // (the way each frame of its loop travels against the way the body faces, as `update`
      // reads it of the body: a take does not travel dead along its own facing)
      let sum = 0;
      let n = 0;
      for (let f = stretch.from; f >= 0 && f < stretch.to; f++) {
        sum += Math.atan2(table.rootStep[f * 3], table.rootStep[f * 3 + 1]);
        n += 1;
      }
      mainDrift = n > 0 ? sum / n : 0;
    }
    paces.normal =
      main > 0 ? clamp(main, paces.stroll, paces.brisk) : (paces.stroll + paces.brisk) / 2;
    runBand = null;
    for (const b of gaits.bands) if (b.gait === GAIT_RUN) runBand = b;
    paces.run = runBand !== null ? (runBand.slowest + runBand.fastest) / 2 : 0;
    // Every stop a walk makes in the set, and every stop a run makes: the travel it takes
    // over the speed it starts from.
    const F = table.data.frames;
    // (a set may bring a gait above the run: every band is read, by its gait's code)
    let codes = 3;
    for (const b of gaits.bands) codes = Math.max(codes, b.gait + 1);
    if (stopEasy.length < codes) {
      stopEasy = new Float32Array(codes);
      stopQuick = new Float32Array(codes);
      stopLongest = new Float32Array(codes);
    }
    // (the takes that state no stop style first; then each style's own, which a walk that
    // stops by that style plans by: where a style has no stop for a gait, the plain ones')
    styledEasy = [stopEasy];
    styledQuick = [stopQuick];
    styledLongest = [stopLongest];
    styledRun = [false];
    for (let code = 0; code < MOTION_STOP_STYLES.length; code++) {
      if (code > 0) {
        styledEasy[code] = Float32Array.from(stopEasy);
        styledQuick[code] = Float32Array.from(stopQuick);
        styledLongest[code] = Float32Array.from(stopLongest);
        styledRun[code] = false;
      }
      const style = MOTION_STOP_STYLES[code];
      for (const each of gaits.bands) {
        const gait = each.gait;
        let n = 0;
        let sum = 0;
        let least = Infinity;
        let longest = 0;
        for (let f = 1; f < F; f++) {
          const starts =
            gaits.now[f] === gait &&
            gaits.toward[f] === GAIT_STAND &&
            gaits.toward[f - 1] !== GAIT_STAND &&
            table.data.takeOf[f] === table.data.takeOf[f - 1];
          if (!starts || gaits.pace[f] < 0.4 || !(table.toStand[f * 2] > 0)) continue;
          if ((table.data.takes[table.data.takeOf[f]].stopStyle ?? '') !== style) continue;
          const seconds = table.toStand[f * 2] / gaits.pace[f];
          n += 1;
          sum += seconds;
          least = Math.min(least, seconds);
          longest = Math.max(longest, table.toStand[f * 2]);
        }
        if (code === 0) {
          stopEasy[gait] = n > 0 ? sum / n : gait > GAIT_WALK ? 1.8 : 0.8;
          stopQuick[gait] = n > 0 ? least : gait > GAIT_WALK ? 1 : 0.5;
          stopLongest[gait] = longest;
        } else if (n > 0) {
          styledEasy[code][gait] = sum / n;
          styledQuick[code][gait] = least;
          styledLongest[code][gait] = longest;
        }
      }
      if (code > 0)
        for (let f = 0; f < F && !styledRun[code]; f++)
          styledRun[code] =
            table.stopStyle[f] === code && (gaits.serves[f] & MOTION_SERVES.stopRun) !== 0;
    }
    // Every move-off, as the set's table reads it off the takes (one reading, which the
    // layer's own search at a stand goes by as well).
    starts = table.starts.values;
    // Every turn on the spot the set marks: how long before all but the last of it is made.
    turnGo = new Float32Array(table.turns.length);
    for (let i = 0; i < table.turns.length; i++) {
      const mark = table.turns[i];
      let f = mark.from;
      while (f < mark.to - 1 && Math.abs(table.turnLeft[f]) > GO_FROM) f += 1;
      turnGo[i] = (f - mark.from) / table.data.fps;
    }
    // Every frame a stop may be entered at (a take's slow-down to its stand), and how much
    // of each frame's travel to the stand is run.
    runPart = new Float32Array(F);
    let stops = 0;
    for (const take of table.data.takes) {
      let run = 0;
      for (let f = take.last; f >= take.first; f--) {
        if (gaits.now[f] === GAIT_STAND) run = 0;
        else if (gaits.now[f] > GAIT_WALK && table.toStand[f * 2] >= 0)
          run += Math.hypot(table.rootStep[f * 3], table.rootStep[f * 3 + 1]);
        runPart[f] = run;
        if (stopsAt(f)) stops += 1;
      }
    }
    stopFrames = new Int32Array(stops);
    stopStill = new Float32Array(stops);
    stops = 0;
    const lull = Math.max(1, Math.round(STOPPED_S * table.data.fps));
    for (let f = 0; f < F; f++) {
      if (!stopsAt(f)) continue;
      const last = table.data.takes[table.data.takeOf[f]].last;
      let slow = 0;
      let g = f;
      for (; g <= last && gaits.now[g] !== GAIT_STAND && slow < lull; g++)
        slow = table.rootSpeed[g] < STOPPED_MPS ? slow + 1 : 0;
      stopStill[stops] = (g - f) / table.data.fps;
      stopFrames[stops++] = f;
    }
    // Of those, the frames a walk's stop may be entered at on the planted foot (see `stopOpen`).
    const planted = table.contacts;
    const stands = (f: number): boolean =>
      gaits.now[f] === GAIT_STAND && planted[f * 2] === 1 && planted[f * 2 + 1] === 1;
    const air = Math.round(ENTRY_AIR_S * table.data.fps);
    const leave = Math.round(ENTRY_LEAVE_S * table.data.fps);
    const open: number[] = [];
    // (the longest take's frames, twice: a stop's hips over the floor, x and z a frame)
    let longest = 0;
    for (const take of table.data.takes) longest = Math.max(longest, take.last - take.first + 1);
    const swayPath = new Float64Array(longest * 2 + 2);
    const slips: number[] = [];
    const lows: number[] = [];
    const sways: number[] = [];
    const feetScale = table.scale[18];
    for (let i = 0; i < stopFrames.length; i++) {
      const f = stopFrames[i];
      if (gaits.now[f] !== GAIT_WALK) continue;
      if ((gaits.serves[f] & (MOTION_SERVES.stopRun | MOTION_SERVES.stopSprint)) !== 0) continue;
      const take = table.data.takes[table.data.takeOf[f]];
      // (the stand it comes to: both feet planted)
      let s = f;
      while (s <= take.last && !stands(s)) s += 1;
      if (s > take.last) continue;
      let free = true;
      for (let k = 0; k < 2 && free; k++) {
        // (its last frame in the air before that stand)
        let up = s - 1;
        while (up >= f && planted[up * 2 + k] === 1) up -= 1;
        // (planted until the stand: the stand is already fixed by this foot)
        if (up < f) free = false;
        else if (planted[f * 2 + k] === 0) {
          let lands = f;
          while (lands < s && planted[lands * 2 + k] === 0) lands += 1;
          if (lands > up) {
            // (its last time in the air: how long before the take has it down)
            let n = 0;
            while (f + n < s && table.down[(f + n) * 2 + k] < 0.5) n += 1;
            if (n < air) free = false;
          }
        }
      }
      if (!free) continue;
      // (a foot still planted from the take's last stand is that stand's until a little after
      // the first foot lifts)
      let before = f;
      while (before >= take.first && !stands(before)) before -= 1;
      if (before >= take.first) {
        let lifts = before + 1;
        while (lifts <= f && planted[lifts * 2] === 1 && planted[lifts * 2 + 1] === 1) lifts += 1;
        if (f < lifts + leave && (planted[f * 2] === 1 || planted[f * 2 + 1] === 1)) continue;
      }
      // (the ankles' own speeds over the ground are the table's features 18 to 23)
      let slip = 0;
      for (let k = 0; k < 2 && feetScale > 0; k++) {
        let sum = 0;
        for (let g = f; g < s; g++) {
          if (planted[g * 2 + k] === 0) continue;
          const o = g * MOTION_FEATURES + 18 + k * 3;
          sum += Math.hypot(
            table.features[o] / feetScale + table.mean[18 + k * 3],
            table.features[o + 2] / feetScale + table.mean[20 + k * 3],
          );
        }
        slip = Math.max(slip, sum / table.data.fps);
      }
      // (a foot the take does not mark down yet: what it travels at the floor before its mark,
      // from the last frame its ankle was higher, each time it lands before the stand)
      let low = 0;
      for (let k = 0; k < 2 && feetScale > 0; k++) {
        const height = 13 + k * 3;
        const floor = table.standing[k * 3 + 1] + ENTRY_LOW_M;
        let sum = 0;
        let run = 0;
        for (let g = f; g < s; g++) {
          if (table.down[g * 2 + k] >= 0.5) {
            sum += run;
            run = 0;
            continue;
          }
          const o = g * MOTION_FEATURES;
          if (table.features[o + height] / table.scale[height] + table.mean[height] > floor)
            run = 0;
          else
            run +=
              Math.hypot(
                table.features[o + 18 + k * 3] / feetScale + table.mean[18 + k * 3],
                table.features[o + 20 + k * 3] / feetScale + table.mean[20 + k * 3],
              ) / table.data.fps;
        }
        // (the stand marks it down)
        low = Math.max(low, sum + run);
      }
      // (the hips over the floor from here to the stand, by the take's own steps; across the
      // line from the first place to the last)
      let x = 0;
      let z = 0;
      let yaw = 0;
      for (let g = f; g <= s; g++) {
        const cos = Math.cos(yaw);
        const sin = Math.sin(yaw);
        const hx = table.hipsPosition[g * 3];
        const hz = table.hipsPosition[g * 3 + 2];
        swayPath[(g - f) * 2] = x + hx * cos + hz * sin;
        swayPath[(g - f) * 2 + 1] = z - hx * sin + hz * cos;
        const lx = table.rootStep[g * 3];
        const lz = table.rootStep[g * 3 + 1];
        x += lx * cos + lz * sin;
        z += -lx * sin + lz * cos;
        yaw += table.rootStep[g * 3 + 2];
      }
      const wayX = swayPath[(s - f) * 2] - swayPath[0];
      const wayZ = swayPath[(s - f) * 2 + 1] - swayPath[1];
      const way = Math.hypot(wayX, wayZ);
      let leftmost = 0;
      let rightmost = 0;
      for (let g = 1; g <= s - f && way > 0; g++) {
        const side =
          ((swayPath[g * 2] - swayPath[0]) * wayZ - (swayPath[g * 2 + 1] - swayPath[1]) * wayX) /
          way;
        leftmost = Math.min(leftmost, side);
        rightmost = Math.max(rightmost, side);
      }
      open.push(i);
      slips.push(slip);
      lows.push(low);
      sways.push(rightmost - leftmost);
    }
    stopOpen = Int32Array.from(open);
    stopOwn = Float32Array.from(slips);
    stopLow = Float32Array.from(lows);
    stopSway = Float32Array.from(sways);
    entryWas = -1;
    // Every move the set makes from one stand to the next: where it takes the body (in the
    // frame it stands in before: x to its left, z ahead), how far it turns it, how long it
    // takes. A step back is a move behind without a turn; a turn and walk is a move to the
    // side with one.
    moves = new Float32Array(gaits.stands.length * 4).fill(NaN);
    moveFast = new Uint8Array(gaits.stands.length);
    moveSteady = new Uint8Array(gaits.stands.length);
    // (faster than the walk's own top over a whole second: the move jogs or runs)
    const walkTop = band?.to ?? Infinity;
    turnStarts = false;
    for (let i = 0; i < gaits.stands.length; i++) {
      const stand = gaits.stands[i];
      const last = table.data.takes[stand.take].last;
      let x = 0;
      let z = 0;
      let yaw = 0;
      let level = 0;
      let f = stand.last + 1;
      for (; f <= last && gaits.now[f] !== GAIT_STAND; f++) {
        const lx = table.rootStep[f * 3];
        const lz = table.rootStep[f * 3 + 1];
        x += lx * Math.cos(yaw) + lz * Math.sin(yaw);
        z += -lx * Math.sin(yaw) + lz * Math.cos(yaw);
        yaw += table.rootStep[f * 3 + 2];
        if (gaits.pace[f] > walkTop) moveFast[i] = 1;
        if (gaits.level[f] === 1) level += 1;
      }
      // (a second or more at a level speed: the take holds a steady walk)
      if (level >= table.data.fps) moveSteady[i] = 1;
      // (a move that never stands again is not one to play through)
      if (f > last || f === stand.last + 1) continue;
      moves[i * 4] = x;
      moves[i * 4 + 1] = z;
      moves[i * 4 + 2] = yaw;
      moves[i * 4 + 3] = (f - stand.last) / table.data.fps;
      if (Math.abs(yaw) > 0.5 && Math.hypot(x, z) > 1) turnStarts = true;
    }
  }

  /**
   * How long a stop's walking steps would have to be made for the body, entering it now at
   * a frame, to end on the spot: 1 as performed. The part of the stop that runs is counted
   * as performed (see `fit`), and so is what the body travels while it is carried in.
   *
   * @param frame The frame the stop is entered at, in the set's arrays.
   * @param speed The body's speed now, metres a second.
   * @param within The metres left to the spot when it is entered (default: what is left now).
   * @returns The share; over `STRIDE_LONGEST` the stop is not due yet, under
   *   `STRIDE_SHORTEST` it would pass the spot.
   */
  function stopStride(frame: number, speed: number, within = left): number {
    const t = motion.table;
    const travel = t.toStand[frame * 2];
    const runs = runPart[frame];
    const carry = clamp((speed - t.rootSpeed[frame]) * STOP_CARRY_S, -0.1, 0.3);
    const over = within - carry - runs;
    const steps = travel - runs;
    // (a stop that runs right up to its stand has no step to fit: it lands where it lands)
    if (steps < 0.1) return over > 0.1 ? Infinity : over < -0.1 ? 0 : 1;
    return over / steps;
  }

  /**
   * Whether a stop is begun where its own travel ends at the spot or short of it
   * (`MotionLayer.stopEnd` `'short'`, with takes played as performed: nothing is fitted
   * after, so where the stop's own steps end is where the body stands).
   *
   * @returns True when it is.
   */
  function endsShort(): boolean {
    return motion.stopEnd === 'short' && motion.takesPlayed !== 'fitted';
  }

  /**
   * How far short of the spot the body would stand, entering a stop now at a frame and
   * playing it as performed (its whole travel, and what the body travels while it is
   * carried in, as `stopStride` counts it).
   *
   * @param frame The frame the stop is entered at, in the set's arrays.
   * @param speed The body's speed now, metres a second.
   * @returns Metres; negative: past the spot.
   */
  function stopShort(frame: number, speed: number): number {
    const t = motion.table;
    const carry = clamp((speed - t.rootSpeed[frame]) * STOP_CARRY_S, -0.1, 0.3);
    return left - carry - t.toStand[frame * 2];
  }

  /** Whether the stop `stopThatLands` last found ends on the spot. */
  let lands = false;
  /**
   * For a quick arrival: the seconds before the body is still by the stop `stopThatLands`
   * last found, and by the quickest stop that is not due yet (its travel is still less than
   * what is left).
   */
  let landsIn = 0;
  let laterIn = Infinity;
  /**
   * Per foot (left, right): how high its ankle is over the floor in the take playing, at
   * the frame playing (metres), while the body has the foot in the air (see `FOOT_SOON_S`);
   * NaN while it has not. Read by `readFeet`.
   */
  const footUp = new Float32Array(2);
  /**
   * Whether `stopThatLands` last found nothing to take ONLY because of the feet: a stop
   * ends on the spot but has down a foot the body has in the air (or every stop of the set
   * has); it then returns -1 and the walk waits. And for how long this walk has waited so,
   * seconds (`FOOT_WAIT_S`).
   */
  let footWaits = false;
  let footWaited = 0;

  /**
   * An ankle's height over the floor at a frame of the set, as the take has it on this rig.
   *
   * @param f The frame, in the set's arrays.
   * @param k The foot (0 left, 1 right).
   * @returns Metres; NaN where the set's table cannot say (its feet are not weighed).
   */
  function ankleUp(f: number, k: number): number {
    const t = motion.table;
    const i = 13 + k * 3;
    return t.scale[i] > 0 ? t.features[f * MOTION_FEATURES + i] / t.scale[i] + t.mean[i] : NaN;
  }

  /**
   * Which feet the body has in the air now, by the take playing (`footUp`); none unless
   * `MotionLayer.stopFoot` is `'landed'`.
   */
  function readFeet(): void {
    const t = motion.table;
    const cursor = motion.cursor;
    footUp.fill(NaN);
    if (motion.stopFoot !== 'landed' || cursor < 0) return;
    const a = Math.floor(cursor);
    const u = cursor - a;
    const last = t.data.takes[t.data.takeOf[a]].last;
    const b = Math.min(last, a + 1);
    // (round the loop of a steady stretch, as the layer goes round it)
    const on = t.gaits.stretchOf[a];
    const round = on >= 0 ? t.gaits.stretches[on] : null;
    const soon = FOOT_SOON_S * t.data.fps;
    for (let k = 0; k < 2; k++) {
      const down = t.down[a * 2 + k] + (t.down[b * 2 + k] - t.down[a * 2 + k]) * u;
      if (down >= 0.5) continue;
      // (the frames from here until the take sets it down)
      let g = b;
      let lands = false;
      for (let n = b - a; n - u <= soon; n++) {
        if (t.down[g * 2 + k] >= 0.5) {
          lands = true;
          break;
        }
        g += 1;
        if (round !== null && round.from >= 0 && g >= round.to) g -= round.to - round.from;
        if (g > last) break;
      }
      if (lands) continue;
      // (where the table cannot say how high: by the take's marks alone)
      const high = ankleUp(a, k) + (ankleUp(b, k) - ankleUp(a, k)) * u;
      footUp[k] = Number.isNaN(high) ? Infinity : high;
    }
  }

  /**
   * Whether a stop's frame has down a foot the body has in the air (`readFeet`).
   *
   * @param f The frame, in the set's arrays.
   * @returns True when it has: the frame is not one to enter now.
   */
  function onAir(f: number): boolean {
    const t = motion.table;
    for (let k = 0; k < 2; k++) {
      if (Number.isNaN(footUp[k]) || t.down[f * 2 + k] < 0.5) continue;
      const has = ankleUp(f, k);
      if (Number.isNaN(has) || footUp[k] - has > FOOT_UP_M) return true;
    }
    return false;
  }

  /**
   * Count an update in which no stop was taken because of the feet (`footWaits`).
   *
   * @param dt Seconds since the last update.
   * @returns Whether the walk may still wait (`FOOT_WAIT_S` in one walk).
   */
  function footWait(dt: number): boolean {
    footWaited += dt;
    return footWaited <= FOOT_WAIT_S;
  }

  /**
   * Of every frame a stop may be entered at, the one that ends on the spot from where the
   * body is and that the body is carried into best: how well it matches the body now (the
   * layer's own measure, on the request `stopTravel` just made) and how much its steps
   * would have to be made longer or shorter. When no stop ends on the spot, the one that
   * passes it least (`lands` is then false). With `MotionLayer.stopFoot` `'landed'`, never
   * a frame that has down a foot the body has in the air (`onAir`): when a stop ends on the spot but only at such frames, or the
   * set has nothing else at all, none is taken (`footWaits`). With `MotionLayer.stopEnd`
   * `'short'` and takes played as performed (`endsShort`), a stop ends on the spot when its
   * own travel, as performed, ends between `SHORT_PAST_M` past it and `ADJUST_M` short of
   * it, and how far from the spot it ends weighs most.
   *
   * @param speed The body's speed now, metres a second.
   * @param level The gait the body goes in now, by its code (a stop is its own gait's).
   * @returns The frame, or -1 when the set has no stop, or none to take now (`footWaits`).
   */
  function stopThatLands(speed: number, level: number): number {
    const t = motion.table;
    const gaits = t.gaits;
    // (a body still getting up to speed will be stopped from the speed it is asked)
    const coming = Math.max(speed, START_REACHED * plan.speed);
    let best = -1;
    let bestCost = Infinity;
    let least = -1;
    let leastOver = Infinity;
    // (a frame that would have been taken but for the foot: one that ends on the spot, one
    // that passes it)
    let barred = false;
    let barredPast = false;
    const short = endsShort();
    landsIn = 0;
    laterIn = Infinity;
    readFeet();
    // (the style by the run's steady pace, as the layer's own gate reads it)
    const code = styleFor(level, motion.steadyPace);
    for (let i = 0; i < stopFrames.length; i++) {
      const f = stopFrames[i];
      if (!offered(f, code)) continue;
      // (a stop is its own gait's, by what the set says each frame serves: a sprint is
      // ended by a sprint's stop, the fast run's own or the skid, whichever lands it, and
      // a sprint's stop ends nothing else; a run's stop, down to the last walking steps it
      // comes to a stand through, ends a run; a walk is stopped by a walk's stop)
      const serves = gaits.serves[f];
      if (
        (serves & MOTION_SERVES.stopSprint) !== 0
          ? level < GAIT_SPRINT
          : level >= GAIT_SPRINT ||
            ((serves & MOTION_SERVES.stopRun) !== 0 ? level < GAIT_RUN : gaits.now[f] > level)
      )
        continue;
      const stride = stopStride(f, speed);
      // (`stopEnd: 'short'`: by where its own travel ends, as performed: not due while it
      // would stand more than `ADJUST_M` short, past the spot beyond `SHORT_PAST_M`)
      const by = short ? stopShort(f, speed) : 0;
      if (short ? by > ADJUST_M : stride > STRIDE_LONGEST) {
        // (not due yet: a stop from about this speed that will be, nearer the spot)
        if (
          t.rootSpeed[f] > 0.7 * coming &&
          t.rootSpeed[f] < 1.3 * coming &&
          stopStill[i] < laterIn
        )
          laterIn = stopStill[i];
        continue;
      }
      if (short ? by < -SHORT_PAST_M : stride < STRIDE_SHORTEST) {
        // (passes the spot: by how far, with its steps as short as they can be made)
        const over = short ? -by : (STRIDE_SHORTEST - stride) * (t.toStand[f * 2] - runPart[f]);
        if (over < leastOver) {
          if (onAir(f)) barredPast = true;
          else {
            leastOver = over;
            least = f;
          }
        }
        continue;
      }
      // (`stopEnd: 'short'`: how far from the spot it ends weighs most, a tenth of a metre 4)
      const cost =
        motionCost(t, f, motion.stopQuery) +
        (short
          ? CHOSEN_STRIDE_COST * Math.abs(by)
          : STOP_STRIDE_COST * Math.abs(Math.log(stride))) +
        (quick ? STOP_SECONDS_COST * stopStill[i] : 0);
      if (cost < bestCost) {
        if (onAir(f)) barred = true;
        else {
          bestCost = cost;
          best = f;
          landsIn = stopStill[i];
        }
      }
    }
    lands = best >= 0;
    // (a stop that ends on the spot is waited for, not given up for one that passes it)
    footWaits = best < 0 && (barred || (least < 0 && barredPast));
    return best >= 0 ? best : footWaits ? -1 : least;
  }

  /**
   * With `MotionLayer.stopEntry` `'planted'`, for a walking body: the stop to enter and when
   * (`entryIn`, `entryKind`), and how long the walk's steps are best made until then
   * (`entryDial`). The walk is followed ahead, step by step, over the frames it is about to
   * play (on along its take, round the loop of a steady stretch) and the metres it will
   * have covered by each; at each step every frame of `stopOpen` whose steps would land on
   * the spot from there is looked at. Of those at which the same feet are planted as the
   * walk has there, each within `ENTRY_AGREE_M` of where the walk has it against the body,
   * the one that costs least wins: how well the body would be carried into it (the layer's
   * own measure: the path of the request `stopTravel` just made, the body's own motion as
   * the walk will have it there), how much its steps would have to be made longer or
   * shorter (with the walk's own steps until then made up to `ENTRY_WALK` longer or
   * shorter, so the stop's are nearer as performed), how far its own planted feet travel,
   * how far a foot it has still to place travels at the floor before the take marks it down
   * (`stopLow`), how far its hips sway across its own way (`stopSway`), what is left of
   * the planted foot's difference, and how far that foot would have to turn on the floor
   * (`ENTRY_POINT_COST`). One at which it would turn past `ENTRY_POINT_MOST` is weighed
   * among its like only and wins when none that agrees is within it: the bound never
   * leaves a walk without its stop. It is entered when its step has
   * come. While none agrees and a stop is not due yet, nothing is taken. When none agrees
   * and none will: of the frames that still end on the spot, the one whose planted foot is
   * nearest; then one that passes the spot by no more than `ENTRY_PAST_M`.
   *
   * @param speed The body's speed now, metres a second.
   * @param dt Seconds since the last update.
   * @returns The stop's frame in the set's arrays, or -1 (`entryKind` 0: none yet; -1: the
   *   set has no such stop for what is left).
   */
  function stopOnFoot(speed: number, dt: number): number {
    const t = motion.table;
    const N = MOTION_FEATURES;
    const B = N - 12;
    const F = t.features;
    const cursor = motion.cursor;
    const feet = t.scale[12];
    entryIn = 0;
    entryKind = -1;
    entryDial = 1;
    // (the take's clock, as it went over the last update)
    const went = entryWas >= 0 && dt > 0 ? (cursor - entryWas) / dt : 0;
    if (went > 0 && went < 3 * t.data.fps) entryClock = went;
    else if (!(entryClock > 0)) entryClock = t.data.fps;
    entryWas = cursor;
    if (!(dt > 0) || !(feet > 0) || cursor < 0 || stopOpen.length === 0) return -1;
    const step = Math.max(dt, ENTRY_AHEAD_S / ENTRY_STEPS);
    const steps = Math.ceil(ENTRY_AHEAD_S / step);
    if (entryBody.length < (steps + 1) * B) {
      entryBody = new Float32Array((steps + 1) * B);
      entryDown = new Uint8Array((steps + 1) * 2);
      entryPoint = new Float32Array((steps + 1) * 2);
      entryGone = new Float32Array(steps + 1);
    }
    // The walk ahead: its own motion, its planted feet and the metres covered, step by step
    // (the take's own travel frame by frame, as long as its steps are being made now).
    const gaits = t.gaits;
    const at = Math.floor(cursor + FRAME_ROOM);
    const last = t.data.takes[t.data.takeOf[at]].last;
    const own = Math.hypot(t.rootStep[at * 3], t.rootStep[at * 3 + 1]) * entryClock;
    // (the body's speed against the take's own swings within a stride: read over about one)
    const now = own > 0.3 ? clamp(speed / own, 0.5, 2) : 1;
    entryMade = entryMade > 0 ? entryMade + (now - entryMade) * Math.min(1, dt / 0.5) : now;
    const made = entryMade;
    const planned = entryPlan;
    entryPlan = -1;
    let known = 0;
    let c = cursor;
    let gone = 0;
    for (let j = 0; j <= steps; j++) {
      const a = Math.floor(c + FRAME_ROOM);
      if (a > last || gaits.now[a] !== GAIT_WALK) break;
      const b = Math.min(last, a + 1);
      const u = c - a;
      for (let k = 0; k < B; k++) {
        const from = F[a * N + 12 + k];
        entryBody[j * B + k] = from + (F[b * N + 12 + k] - from) * u;
      }
      const near = u < 0.5 - FRAME_ROOM ? a : b;
      entryDown[j * 2] = t.contacts[near * 2];
      entryDown[j * 2 + 1] = t.contacts[near * 2 + 1];
      for (let k = 0; k < 2; k++) {
        const from = t.footYaw[a * 2 + k];
        entryPoint[j * 2 + k] = from + wrapAngle(t.footYaw[b * 2 + k] - from) * u;
      }
      entryGone[j] = gone;
      known = j + 1;
      gone += Math.hypot(t.rootStep[a * 3], t.rootStep[a * 3 + 1]) * step * entryClock * made;
      // (round the loop of a steady stretch, as the layer goes round it)
      const on = gaits.stretchOf[a];
      const round = on >= 0 ? gaits.stretches[on] : null;
      c += step * entryClock;
      if (round !== null && round.from >= 0 && c >= round.to) c -= round.to - round.from;
    }
    if (known === 0) return -1;
    const whole = known === steps + 1;
    const query = motion.stopQuery;
    // (how much longer or shorter the walk's steps may be made from here, against how long
    // they are being made now)
    // (every take played as performed, `takesPlayed`: the walk's steps are not made longer
    // or shorter; and chosen for it, the stop whose own steps end nearest the spot weighs
    // most)
    const performed = motion.takesPlayed !== 'fitted';
    // (`stopEnd: 'short'`: a stop whose own steps would end past the spot is left out, and
    // of the others the one that ends nearest weighs most, as for `'chosen'`)
    const short = endsShort();
    const strideCost =
      short || motion.takesPlayed === 'chosen' ? CHOSEN_STRIDE_COST : STOP_STRIDE_COST;
    const dial = performed ? 1 : clamp(motion.stride, ENTRY_WALK_LEAST, ENTRY_WALK_MOST);
    const longest = performed ? 1 : ENTRY_WALK_MOST / dial;
    const shortest = performed ? 1 : ENTRY_WALK_LEAST / dial;
    let best = -1;
    let bestCost = Infinity;
    let bestIn = 0;
    let bestDial = 1;
    // (the same of the stops at which a planted foot would point past `ENTRY_POINT_MOST`)
    let wideAt = -1;
    let wideCost = Infinity;
    let wideIn = 0;
    let wideDial = 1;
    let next = -1;
    let nextOff = Infinity;
    let nextIn = 0;
    let past = -1;
    let pastOver = Infinity;
    let later = false;
    for (let n = 0; n < stopOpen.length; n++) {
      const i = stopOpen[n];
      const f = stopFrames[i];
      if (!offered(f, 0) || stopOwn[n] > ENTRY_OWN_MOST) continue;
      // (as `stopStride` counts it: what the stop's steps have to cover from here)
      const fits = t.toStand[f * 2] - runPart[f];
      if (fits < 0.1) continue;
      const reach = left - clamp((speed - t.rootSpeed[f]) * STOP_CARRY_S, -0.1, 0.3) - runPart[f];
      if (reach < (short ? fits - SHORT_PAST_M : STRIDE_SHORTEST * fits)) {
        // (passes the spot: by how far, with its steps as short as they can be made)
        const over = (short ? fits : STRIDE_SHORTEST * fits) - reach;
        if (over < pastOver) {
          pastOver = over;
          past = f;
        }
        continue;
      }
      if (reach - entryGone[known - 1] * longest > STRIDE_LONGEST * fits) {
        later = true;
        continue;
      }
      const o = f * N;
      let path =
        t.penalty[f] +
        (quick ? STOP_SECONDS_COST * stopStill[i] : 0) +
        ENTRY_OWN_COST * stopOwn[n] +
        ENTRY_LOW_COST * stopLow[n] +
        ENTRY_SWAY_COST * stopSway[n] -
        (planned >= 0 && Math.abs(f - planned) <= 2 ? ENTRY_KEEP_COST : 0);
      for (let k = 0; k < 12; k++) {
        const d = F[o + k] - query[k];
        path += d * d;
      }
      for (let j = 0; j < known; j++) {
        // (the walk's steps until then made longer or shorter, so the stop's are as performed)
        const covered = entryGone[j];
        const share = covered > 0.05 ? clamp((reach - fits) / covered, shortest, longest) : 1;
        const stride = (reach - covered * share) / fits;
        if (stride > STRIDE_LONGEST || stride < STRIDE_SHORTEST) continue;
        // (`stopEnd: 'short'`: entered there, its own steps would end past the spot)
        if (short && reach - covered * share - fits < -SHORT_PAST_M) continue;
        const l = entryDown[j * 2];
        const r = entryDown[j * 2 + 1];
        if (l === 0 && r === 0) continue;
        // (how far each foot the walk has planted is from where this frame has it)
        const w = j * B;
        let off = 0;
        if (l === 1) off = Math.hypot(F[o + 12] - entryBody[w], F[o + 14] - entryBody[w + 2]);
        if (r === 1)
          off = Math.max(
            off,
            Math.hypot(F[o + 15] - entryBody[w + 3], F[o + 17] - entryBody[w + 5]),
          );
        off /= feet;
        const same = t.contacts[f * 2] === l && t.contacts[f * 2 + 1] === r;
        if (same && off <= ENTRY_AGREE_M) {
          // (how far a planted foot would have to turn on the floor: the stop's frame
          // against the walk's)
          let turn = 0;
          if (l === 1) turn = Math.abs(wrapAngle(t.footYaw[f * 2] - entryPoint[j * 2]));
          if (r === 1)
            turn = Math.max(
              turn,
              Math.abs(wrapAngle(t.footYaw[f * 2 + 1] - entryPoint[j * 2 + 1])),
            );
          let cost =
            path +
            strideCost * Math.abs(Math.log(stride)) +
            ENTRY_WALK_COST * Math.abs(Math.log(share * dial)) +
            ENTRY_AGREE_COST * off +
            ENTRY_POINT_COST * turn;
          // (past the bound it is weighed among its like only: taken when none is within)
          const wide = turn > ENTRY_POINT_MOST;
          const least = wide ? wideCost : bestCost;
          for (let k = 0; k < B && cost < least; k++) {
            const d = F[o + 12 + k] - entryBody[w + k];
            cost += d * d;
          }
          if (cost >= least) continue;
          if (wide) {
            wideCost = cost;
            wideAt = f;
            wideIn = j;
            wideDial = share * dial;
          } else {
            bestCost = cost;
            best = f;
            bestIn = j;
            bestDial = share * dial;
          }
        } else if (off + (same ? 0 : 1) < nextOff) {
          nextOff = off + (same ? 0 : 1);
          next = f;
          nextIn = j;
        }
      }
    }
    if (best >= 0) {
      entryKind = 1;
      entryIn = bestIn;
      entryDial = bestDial;
      entryPlan = best;
      return best;
    }
    // (none of those that agree points within the bound: the best of those that point past it)
    if (wideAt >= 0) {
      entryKind = 1;
      entryIn = wideIn;
      entryDial = wideDial;
      entryPlan = wideAt;
      return wideAt;
    }
    // (a walk whose take ends within the time looked ahead is not waited on for what cannot
    // be seen: it takes what it can see)
    if (later && (whole || next < 0)) {
      entryKind = 0;
      return -1;
    }
    if (next >= 0) {
      entryKind = 2;
      entryIn = nextIn;
      return next;
    }
    if (past >= 0 && pastOver <= ENTRY_PAST_M) {
      entryKind = 3;
      return past;
    }
    return -1;
  }

  /**
   * A turn on the spot to a facing asked holds the place it stands on. A marked turn travels
   * as its performer did (a few centimetres to a quarter of a metre, to one side or the
   * other), and the game's place would go with it, off the spot it was sent to. So, frame
   * by frame, the take's travel is kept while it carries the body TOWARD the spot (what the
   * stop left is put right by the turn's own steps) and taken out while it carries it away:
   * the body turns about where it stands, the foot it stands on kept where it is by the
   * engine's hold of the feet. No more is taken out under one planted foot than that hold
   * reaches (`TURN_HOLD_M`, counted from when the foot came down): past it the foot would be
   * dragged, and the rest of the travel is the take's.
   *
   * @param walker The game's place for the character.
   */
  function holdPlace(walker: Readonly<Walker>): void {
    if (!spotting) return;
    placeHeld = true;
    placeTaken.fill(0);
    turnPlace(0, walker);
  }

  /**
   * One frame of a turn that holds its place: see {@link holdPlace}.
   *
   * @param dt Seconds.
   * @param walker The game's place for the character.
   */
  function turnPlace(dt: number, walker: Readonly<Walker>): void {
    const t = motion.table;
    const frame = motion.debug.at;
    let keep = 1;
    if (motion.engaged && frame >= 0) {
      // (the take's step of this frame, along the way the body is drawn facing)
      const yaw = walker.yaw + motion.offset[2];
      const lx = t.rootStep[frame * 3];
      const lz = t.rootStep[frame * 3 + 1];
      const sx = lx * Math.cos(yaw) + lz * Math.sin(yaw);
      const sz = -lx * Math.sin(yaw) + lz * Math.cos(yaw);
      const ex = goalX - walker.x;
      const ez = goalZ - walker.z;
      // (toward: within about 45 degrees of the way to the spot; a step across that way
      // would carry the body past it to one side)
      const off = Math.hypot(ex, ez);
      const toward = off > TURN_ON_M && sx * ex + sz * ez > 0.7 * Math.hypot(sx, sz) * off;
      const taken = Math.hypot(sx, sz) * dt * t.data.fps * (1 - motion.direction.stride);
      let reach = true;
      for (let k = 0; k < 2; k++) {
        placeTaken[k] = motion.contacts[k] === 1 ? placeTaken[k] + taken : 0;
        if (placeTaken[k] >= TURN_HOLD_M) reach = false;
      }
      if (!toward && reach) keep = 0;
    }
    // (eased over a few frames: the hips do not start and stop from frame to frame)
    motion.direction.stride +=
      (keep - motion.direction.stride) * (dt > 0 ? Math.min(1, dt / 0.08) : 1);
  }

  /**
   * The turning a stop of the set still makes from a frame until it stands, radians; and,
   * written to `stopSide`, how far to one side of the body's way that stop carries it (a
   * stop out of a curve ends beside the line the body was walking).
   *
   * @param frame A frame of a slow-down to a stand.
   * @returns The take's own turn from there to its stand.
   */
  function stopTurns(frame: number): number {
    const t = motion.table;
    const last = t.data.takes[t.data.takeOf[frame]].last;
    let turn = 0;
    let x = 0;
    let z = 0;
    for (let f = frame; f <= last && t.gaits.now[f] !== GAIT_STAND; f++) {
      const lx = t.rootStep[f * 3];
      const lz = t.rootStep[f * 3 + 1];
      x += lx * Math.cos(turn) + lz * Math.sin(turn);
      z += -lx * Math.sin(turn) + lz * Math.cos(turn);
      turn += t.rootStep[f * 3 + 2];
    }
    // (where the stop carries the body, against the way it faces as the stop begins)
    stopSide = z > 0.1 ? clamp(Math.atan2(x, z), -STOP_SIDE_MOST, STOP_SIDE_MOST) : 0;
    return turn;
  }

  /**
   * Give the layer's scale of a take's travel back, when a turn of this walk held its place.
   */
  function freePlace(): void {
    if (!placeHeld) return;
    placeHeld = false;
    motion.direction.stride = 1;
  }

  /**
   * Say that the walk's stop has begun (once per walk).
   */
  function sayStop(): void {
    if (stopSaid) return;
    stopSaid = true;
    walk.onStop?.(left);
  }

  /**
   * Say that the body no longer travels (once per walk, after its stop was said).
   *
   * @param walker The game's place for the character.
   */
  function sayStopped(walker: Readonly<Walker>): void {
    if (!stopSaid || stoppedSaid) return;
    stoppedSaid = true;
    walk.onStopped?.(Math.hypot(goalX - walker.x, goalZ - walker.z));
  }

  /**
   * Begin the walk's stop: at a frame of the set chosen for it (the layer is taken there
   * and held on it until it stands), or, with none, by whatever stop the layer finds.
   *
   * @param frame The stop's frame in the set's arrays, or -1.
   */
  function beginStop(frame: number): void {
    phase = 'stopping';
    stopping = 0;
    ask[0] = 0;
    ask[1] = 0;
    if (frame >= 0) {
      motion.direction.jumpTo = frame;
      motion.direction.hold = true;
      held = true;
    }
    if (quick) {
      responsivenessWas = motion.responsiveness;
      motion.responsiveness = Math.max(motion.responsiveness, 0.9);
    }
    sayStop();
  }

  /**
   * Let go of the layer, when this walk holds it on a stop.
   */
  function release(): void {
    if (starting >= 0) motion.turnScale = 1;
    starting = -1;
    rounding = -1;
    roundingOn = false;
    if (!held) return;
    held = false;
    motion.direction.hold = false;
  }

  /**
   * The take of the set that states a turn under way at a run to a side
   * (`MotionTake.turnUnderWay`).
   *
   * @param off The way to the spot against his way, radians (left positive).
   * @returns Its place in the set's takes, or -1: the set has none to that side.
   */
  function roundTake(off: number): number {
    const takes = motion.table.data.takes;
    for (let i = 0; i < takes.length; i++) {
      const stated = takes[i].turnUnderWay;
      if (stated !== undefined && stated.turn * off > 0) return i;
    }
    return -1;
  }

  /**
   * Whether a performed turn under way is left at one of its landings: nothing is still to
   * turn to the way to the spot, from there; or what the take turns the body over its next
   * step, and on until the layer is off it after that step's landing (`ROUND_OFF_S`), would
   * carry it past that way by more than `ROUND_PAST` (so it is left at the last landing
   * that does not, and what is still to turn then is the steering's); or it is the take's
   * last landing. What is still to turn is counted from the drawn body's facing or from the
   * game's, whichever is further round: the steering has turned the game's facing ahead of
   * the body before the take was entered, and the body is drawn to it.
   *
   * @param i The landing, its place in the take's `steps`.
   * @param x Where the body is at it, world x.
   * @param z The same, world z.
   * @param yaw The drawn body's facing at it, radians.
   * @param facing The game's facing at it, radians.
   * @returns Whether it is left there.
   */
  function roundLeaves(i: number, x: number, z: number, yaw: number, facing: number): boolean {
    const t = motion.table;
    const take = t.data.takes[rounding];
    const stated = take.turnUnderWay;
    if (stated === undefined || i >= stated.steps.length - 1) return true;
    const side = stated.turn >= 0 ? 1 : -1;
    const line = Math.atan2(goalX - x, goalZ - z);
    const need = Math.min(
      wrapAngle(line - (yaw + drift)) * side,
      wrapAngle(line - (facing + drift)) * side,
    );
    const off = stated.steps[i + 1].frame + Math.round(ROUND_OFF_S * t.data.fps);
    let next = 0;
    for (let g = stated.steps[i].frame; g < off && g < take.last; g++)
      next += t.rootStep[g * 3 + 2];
    return need <= 0 || next * side - need > ROUND_PAST;
  }

  /**
   * Whether there is room for a performed turn under way entered at a frame of it: the
   * take's own path walked from there, as performed, to the landing it would be left at,
   * and from that landing the unhurried stop's own travel and a step more still lie before
   * the spot.
   *
   * @param from The frame it would be entered at, in the set's arrays.
   * @param x Where the body is, world x.
   * @param z The same, world z.
   * @param yaw The drawn body's facing, radians.
   * @param facing The game's facing, radians.
   * @returns Whether there is.
   */
  function roundRoom(from: number, x: number, z: number, yaw: number, facing: number): boolean {
    const t = motion.table;
    const take = t.data.takes[rounding];
    const stated = take.turnUnderWay;
    if (stated === undefined || from < 0) return false;
    let i = 0;
    while (i < stated.steps.length && stated.steps[i].frame <= from) i += 1;
    for (let g = from; g <= take.last; g++) {
      if (i < stated.steps.length && g >= stated.steps[i].frame) {
        if (roundLeaves(i, x, z, yaw, facing)) {
          const code = styleFor(GAIT_RUN, plan.speed);
          const stop =
            (quick ? styledQuick[code][GAIT_RUN] : styledEasy[code][GAIT_RUN]) * plan.speed;
          const after = stated.turn > 0 ? ROUND_AFTER_LEFT_M : ROUND_AFTER_M;
          return Math.hypot(goalX - x, goalZ - z) >= stop + after;
        }
        i += 1;
      }
      const lx = t.rootStep[g * 3];
      const lz = t.rootStep[g * 3 + 1];
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      x += lx * cos + lz * sin;
      z += -lx * sin + lz * cos;
      yaw += t.rootStep[g * 3 + 2];
      facing += t.rootStep[g * 3 + 2];
    }
    return false;
  }

  /**
   * One update of a performed turn under way (`MotionLayer.turnUnderWay` `'performed'`),
   * in a walk's `'walking'` phase. Until it is entered this only looks: the run is steered
   * exactly as it is without the turn, and each update asks, of the take's first landings
   * (`ROUND_ENTRIES`) in turn, whether the frame playing has that landing's foot down, the
   * other foot as the take has it, and that foot within 3 cm, against the body, of where a
   * frame of that stance of the take has it (the layer's own reading of a change on the
   * planted feet), with no less still to turn, from the drawn body's facing, than what the
   * take turns over that step (`ROUND_PAST`): then, with room, the layer is taken to that
   * frame and held on the take. What the steering has turned the game's facing ahead of
   * the body by then stays as it is; the turn is weighed from the body. On the take the
   * game's facing turns only as the take turns the body, and at each of its landings leaving
   * it is weighed (`roundLeaves`): left, the layer looks for the run to the spot at once.
   * Not entered within a stride, or with no room: nothing more is asked, and the run was
   * steered all the while as ever.
   *
   * @param dt Seconds since the last update.
   * @param walker The game's place and facing.
   * @param frame The frame playing, or -1.
   * @returns Whether the update was the turn's (nothing else steers or stops the body in
   *   it): false all the while it is only waited for.
   */
  function round(dt: number, walker: Walker, frame: number): boolean {
    const t = motion.table;
    const data = t.data;
    const stated = data.takes[rounding].turnUnderWay;
    const cursor = motion.cursor;
    if (stated === undefined || frame < 0 || cursor < 0) {
      // (only waited for: nothing of the layer is this turn's to let go of)
      if (roundingOn) release();
      else rounding = -1;
      return false;
    }
    const side = stated.turn >= 0 ? 1 : -1;
    const own = walker.yaw + motion.offset[2];
    roundingFor += dt;
    if (roundingOn) {
      const on = data.takeOf[frame] === rounding;
      if (on) roundingSeen = true;
      // (the layer is off it, or never went to it: the run is steered from here)
      if (roundingSeen ? !on : roundingFor > 0.5) {
        release();
        return false;
      }
      if (on && frame >= stated.steps[roundingStep].frame) {
        if (roundLeaves(roundingStep, walker.x, walker.z, motion.debug.root[2], walker.yaw)) {
          release();
          motion.direction.release = true;
          return false;
        }
        roundingStep += 1;
      }
    } else {
      // (the frame playing as the layer reads it for a change on the planted feet)
      const a = Math.floor(cursor);
      const b = Math.min(data.takes[data.takeOf[a]].last, a + 1);
      const u = cursor - a;
      const near = u < 0.5 ? a : b;
      const l = t.contacts[near * 2];
      const r = t.contacts[near * 2 + 1];
      if (
        roundingDown >= 0 &&
        ((l === 1 && (roundingDown & 2) === 0) || (r === 1 && (roundingDown & 1) === 0))
      )
        roundingFalls += 1;
      roundingDown = (l === 1 ? 2 : 0) + (r === 1 ? 1 : 0);
      const off = wrapAngle(heading - (own + drift)) * side;
      // (no longer a run, the spot no longer that far off the body's way, or waited for
      // long enough: no more is asked, and the run goes on steered as it has been)
      if (
        t.gaits.now[a] !== GAIT_RUN ||
        off < ROUND_FROM ||
        roundingFalls > ROUND_WAIT_FALLS ||
        roundingFor > ROUND_WAIT_S
      ) {
        rounding = -1;
        return false;
      }
      // (this walk holds the layer on something else: not now)
      if (held) return false;
      const N = MOTION_FEATURES;
      const F = t.features;
      const feet = t.scale[12] > 0 ? t.scale[12] : 1;
      const body = motion.debug.root[2];
      const most = Math.min(ROUND_ENTRIES, stated.steps.length - 1);
      let best = -1;
      let landing = -1;
      for (let i = 0; i < most && best < 0; i++) {
        const k = stated.steps[i].foot;
        if (t.contacts[near * 2 + k] !== 1) continue;
        const other = 1 - k;
        const o = 12 + k * 3;
        const hx = F[a * N + o] + (F[b * N + o] - F[a * N + o]) * u;
        const hz = F[a * N + o + 2] + (F[b * N + o + 2] - F[a * N + o + 2]) * u;
        let nearest = -1;
        let least = Infinity;
        for (let g = stated.steps[i].frame; g < stated.steps[i + 1].frame; g++) {
          if (
            t.contacts[g * 2 + k] !== 1 ||
            t.contacts[g * 2 + other] !== t.contacts[near * 2 + other]
          )
            continue;
          const gap = Math.hypot(F[g * N + o] - hx, F[g * N + o + 2] - hz) / feet;
          if (gap < least) {
            least = gap;
            nearest = g;
          }
        }
        // (the feet agree; and from the body's facing as it is now this step of the take
        // would not carry him past the way to the spot, or the take has nothing to do)
        if (
          nearest >= 0 &&
          least <= ENTRY_AGREE_M &&
          !roundLeaves(i, walker.x, walker.z, body, walker.yaw)
        ) {
          best = nearest;
          landing = i;
        }
      }
      if (best < 0) return false;
      // (no room from here: there will be less from further on)
      if (!roundRoom(best, walker.x, walker.z, body, walker.yaw)) {
        rounding = -1;
        return false;
      }
      motion.direction.jumpTo = best;
      motion.direction.hold = true;
      held = true;
      roundingOn = true;
      roundingSeen = false;
      roundingFor = 0;
      roundingStep = landing + 1;
      motion.stride = 1;
      motion.turnScale = 1;
    }
    // (his own way asked of the takes: nothing is looked for but what he is on; the game's
    // facing turned as the take turns the body and by nothing else)
    askSin = Math.sin(own);
    askCos = Math.cos(own);
    const pace = Math.hypot(ask[0], ask[1]);
    ask[0] = askSin * pace;
    ask[1] = askCos * pace;
    walker.yaw += turnBy * dt;
    return true;
  }

  /**
   * How far the quickest stop of a gait travels from a speed: of every frame of a slow-down
   * to a stand in that gait at about that speed (within a seventh), the least travel left.
   * What a run sent to a near spot needs beyond its move-off.
   *
   * @param speed Metres a second.
   * @param gait The gait's code.
   * @returns Metres (what the set's shortest stop takes at that speed, when no frame is near it).
   */
  function quickStopFrom(speed: number, gait: number): number {
    const t = motion.table;
    const code = styleFor(gait, speed);
    let least = Infinity;
    for (let i = 0; i < stopFrames.length; i++) {
      const f = stopFrames[i];
      if (!offered(f, code) || t.gaits.now[f] <= GAIT_WALK) continue;
      const at = t.rootSpeed[f];
      // (a stop of a style answers every pace of the run: it is entered at the body's own
      // pace, its travel going with the pace)
      if (code > 0) {
        if (t.toStand[f * 2] < least) least = t.toStand[f * 2];
        continue;
      }
      if (at < speed * 0.87 || at > speed * 1.15) continue;
      if (t.toStand[f * 2] < least) least = t.toStand[f * 2];
    }
    return least < Infinity ? least : styledQuick[code][gait] * speed;
  }

  /**
   * The move-off of a gait that turns the body about an angle as it starts, and has it
   * travelling soonest: its turn made a little smaller or larger covers the angle, and the
   * way is long enough for the turn to be made well before the spot. Leaves the seconds to
   * its first metre in `startSeconds`.
   *
   * @param gait The gait's code.
   * @param angle The way to the spot against the body's facing, radians (left positive).
   * @param distance Metres to the spot.
   * @returns Its place in `starts`, or -1 when no move-off of the set serves the angle.
   */
  function startFor(gait: number, angle: number, distance: number): number {
    let best = -1;
    let stretched = Infinity;
    startSeconds = Infinity;
    for (let o = 0; o < starts.length; o += START) {
      if (starts[o + START_GAIT] !== gait) continue;
      const turn = starts[o + START_TURN];
      if (Math.abs(turn) < START_STRAIGHT) continue;
      // (its own turn made a little smaller or larger; a turn nearly right round may be
      // made either way round. A start its take states as a quick turning start also
      // serves an angle a little beyond that: the rest is steered in its first strides.)
      // (where the layer is told to choose by them: `MotionLayer.turnStarts`)
      const marked = motion.turnStarts && starts[o + START_MARKED] === 1;
      const scale = motionStartScale(turn, angle, marked ? MOTION_START_STEER : 0);
      if (scale === 0) continue;
      if (distance < starts[o + START_MADE_M] + START_SETTLED_M) continue;
      // (what its turn leaves counts as the time the walker takes to steer it)
      const goal = turn * angle <= 0 ? angle - Math.sign(angle) * 2 * Math.PI : angle;
      const rest = marked && scale !== goal / turn ? Math.abs(goal - turn * scale) : 0;
      const seconds = starts[o + START_SECONDS] + rest / STEER_RAD;
      // (two that have the body travelling as soon, a start and its mirror asked a turn
      // nearly right round: the one whose own turn is nearer the angle, never the long way
      // round because it comes first in the set)
      const stretch = motion.turnStarts ? Math.abs(Math.log(scale)) : 0;
      if (seconds > startSeconds || (seconds === startSeconds && stretch >= stretched)) continue;
      startSeconds = seconds;
      stretched = stretch;
      best = o;
    }
    return best;
  }

  /**
   * The seconds a move-off of a gait that goes straight takes to its first metre: the
   * quickest the set has (a second when it has none).
   *
   * @param gait The gait's code.
   * @returns Seconds.
   */
  function straightSeconds(gait: number): number {
    let least = Infinity;
    for (let o = 0; o < starts.length; o += START)
      if (starts[o + START_GAIT] === gait && Math.abs(starts[o + START_TURN]) < START_STRAIGHT)
        least = Math.min(least, starts[o + START_SECONDS]);
    return least < Infinity ? least : 1;
  }

  /**
   * How long a turn on the spot through an angle takes before the body can go: by the
   * quickest turn the set marks that covers the angle (until all but the last of it is
   * made), or, on a set that marks none, by the turn its stands show.
   *
   * @param angle The angle, radians (left positive).
   * @returns Seconds, or Infinity when the set has no turn for it.
   */
  function turnSeconds(angle: number): number {
    const t = motion.table;
    let least = Infinity;
    for (let i = 0; i < t.turns.length; i++) {
      const own = t.turns[i].turn;
      let goal = angle * Math.sign(own);
      if (goal < 0) {
        if (Math.abs(angle) < (150 * Math.PI) / 180) continue;
        goal += 2 * Math.PI;
      }
      const scale = goal / Math.max(1e-3, Math.abs(own));
      if (scale < SPOT_LEAST || scale > SPOT_MOST) continue;
      least = Math.min(least, turnGo[i]);
    }
    if (t.turns.length > 0) return least;
    for (let i = 0; i < t.gaits.stands.length; i++) {
      const turns = moves[i * 4 + 2];
      if (Number.isNaN(turns) || Math.abs(turns) < 0.3) continue;
      if (Math.hypot(moves[i * 4], moves[i * 4 + 1]) > 0.35) continue;
      let goal = angle;
      if (turns * goal <= 0) {
        if (Math.abs(angle) < (150 * Math.PI) / 180) continue;
        goal = angle - Math.sign(angle) * 2 * Math.PI;
      }
      const scale = goal / turns;
      if (scale < TURN_LEAST * 0.8 || scale > TURN_MOST * 1.2) continue;
      least = Math.min(least, moves[i * 4 + 3]);
    }
    return least;
  }

  /**
   * Begin a walk by a move-off this walk chose: the layer is taken to it, a little before
   * its last standing frame, and held on it until its turn is made; its turn is made a
   * little smaller or larger so it comes round to the way.
   *
   * @param o The move-off's place in `starts`.
   * @param angle The way to the spot against the body's facing, radians.
   */
  function beginStart(o: number, angle: number): void {
    const t = motion.table;
    const stand = t.gaits.stands[starts[o + START_STAND]];
    const turn = starts[o + START_TURN];
    const goal = turn * angle <= 0 ? angle - Math.sign(angle) * 2 * Math.PI : angle;
    motion.direction.jumpTo = Math.max(
      stand.first,
      stand.last - Math.round(START_LEAD_S * t.data.fps),
    );
    motion.direction.hold = true;
    held = true;
    starting = o;
    startingFor = 0;
    startingOn = false;
    motion.turnScale = clamp(goal / turn, START_TURN_LEAST, START_TURN_MOST);
  }

  /**
   * The fastest a run to a spot this far off may be asked: a run needs its move-off (the
   * metres before the body is up to speed, read per move-off of the set: a move-off that
   * goes straight) and its stop (the least any slow-down of the set still travels from that
   * speed: the layer stops a running body by the take that stands soonest), and it runs no
   * faster than leaves room for both. The stop may begin the moment the move-off is up to
   * speed: there need be no steady stride between them.
   *
   * @param distance Metres to the spot.
   * @param speed The speed asked, within the band.
   * @param gait The band's gait, by its code.
   * @param moving The body is at speed already (it comes running out of a get-up): it needs
   *   no move-off, only its stop.
   * @returns The speed there is room for: under the band's slowest, there is no room to run.
   */
  function runThatFits(distance: number, speed: number, gait: number, moving = false): number {
    if (moving) {
      for (let v = speed; v > 0.3 * speed; v -= 0.05 * speed)
        if (distance >= quickStopFrom(v, gait)) return v;
      return 0;
    }
    // (the move-off that gets to the highest speed serves any speed asked: the steady run
    // after it makes up the rest)
    let top = -1;
    for (let o = 0; o < starts.length; o += START) {
      if (starts[o + START_GAIT] !== gait) continue;
      if (Math.abs(starts[o + START_TURN]) >= START_STRAIGHT) continue;
      if (top < 0 || starts[o + START_PACE] > starts[top + START_PACE]) top = o;
    }
    // (a set whose only way into the gait is from a slower one: a walk's move-off and a second)
    if (top < 0)
      return Math.min(speed, (distance - 2) / (styledQuick[styleFor(gait, speed)][gait] + 1));
    // The speed asked, then a twentieth less at a time, until a move-off and a stop fit.
    for (let v = speed; v > 0.3 * speed; v -= 0.05 * speed) {
      const stop = quickStopFrom(v, gait);
      for (let o = 0; o < starts.length; o += START) {
        if (starts[o + START_GAIT] !== gait) continue;
        if (Math.abs(starts[o + START_TURN]) >= START_STRAIGHT) continue;
        const pace = starts[o + START_PACE];
        if (o !== top && v > pace * RUN_START_REACH) continue;
        // (the metres to a speed go as its square: a move-off speeds up about evenly)
        const share = Math.min(1, v / (START_REACHED * pace));
        if (distance >= starts[o + START_REACH] * share * share + stop) return v;
      }
    }
    return 0;
  }

  const placed = { dt: 0, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  /**
   * The walker as the motion layer takes a place.
   *
   * @param walker The game's place for the character.
   * @returns The same, as a frame (reused).
   */
  function place(walker: Readonly<Walker>): typeof placed {
    placed.x = walker.x;
    placed.z = walker.z;
    placed.yaw = walker.yaw;
    return placed;
  }

  /**
   * How far ahead of its feet the body will be when the take playing stands: read at the
   * stand the take reaches from this frame, against where the character's own stance has
   * its feet. Zero for a character that stands on the set's own stand.
   *
   * @param frame The frame playing in the set's arrays, or -1.
   * @param yaw The walker's facing.
   */
  function readLean(frame: number, yaw: number): void {
    const t = motion.table;
    if (frame < 0 || motion.standing === 'set') return;
    const last = t.data.takes[t.data.takeOf[frame]].last;
    let f = frame;
    while (f < last && t.gaits.now[f] !== GAIT_STAND) f += 1;
    if (t.gaits.now[f] !== GAIT_STAND) return;
    // (a few frames into the stand: the body has come to rest)
    f = Math.min(last, f + Math.round(0.3 * t.data.fps));
    // the feet's middle against the root: in the take's stand, and in the rig's own stance
    const o = f * MOTION_FEATURES;
    let x = 0;
    let z = 0;
    for (let k = 0; k < 2; k++) {
      const ix = 12 + k * 3;
      const iz = 14 + k * 3;
      x += (t.scale[ix] > 0 ? t.features[o + ix] / t.scale[ix] : 0) + t.mean[ix];
      z += (t.scale[iz] > 0 ? t.features[o + iz] / t.scale[iz] : 0) + t.mean[iz];
      x -= t.standing[k * 3];
      z -= t.standing[k * 3 + 2];
    }
    x /= 2;
    z /= 2;
    // the body ahead of its feet is the feet behind the body: turned into the world
    leanX = -(x * Math.cos(yaw) + z * Math.sin(yaw));
    leanZ = -(-x * Math.sin(yaw) + z * Math.cos(yaw));
  }

  /**
   * The take has come to a stand: the body settles over its feet (a character on its own
   * stance), then whatever is left to do.
   *
   * @param walker The game's place for the character.
   */
  function stood(walker: Readonly<Walker>): void {
    release();
    motion.stride = 1;
    if (waiting) {
      // Sent somewhere else while it stopped: it has finished its stop, and goes from there.
      waiting = false;
      walk.go(next, walker);
      return;
    }
    if (Math.hypot(leanX, leanZ) > 0.01) {
      phase = 'settling';
      settleFor = SETTLE_S;
      if (feel.on && feel.settle) {
        settleFor = 0;
        settleLeft.x = 1;
        settleLeft.v = 0;
        settleX = leanX;
        settleZ = leanZ;
      }
      return;
    }
    finish(walker);
  }

  /**
   * Standing where it will stand: one more small step when it is well off the spot, the
   * facing asked for, or arrived.
   *
   * @param walker The game's place for the character.
   */
  function finish(walker: Readonly<Walker>): void {
    leanX = 0;
    leanZ = 0;
    const off = Math.hypot(goalX - walker.x, goalZ - walker.z);
    // (`MotionLayer.stopEnd` `'short'`: no step after the stop, it stays where it stands)
    const stays = motion.stopEnd === 'short';
    if (!stays && !adjusted && plan.kind !== 'turn' && off > ADJUST_M && off < 1.2) {
      // One more step from the set to put it right (once).
      const took = elapsed;
      again.x = goalX;
      again.z = goalZ;
      // (the one more step is a walking step, whatever the pace it came at)
      if (plan.gait !== 'walk') delete again.pace;
      else again.pace = paceAsked;
      again.arrive = quick ? 'quick' : 'easy';
      if (styled === undefined) delete again.stop;
      else again.stop = styled;
      if (Number.isNaN(facing)) delete again.facing;
      else again.facing = facing;
      const kind = plan.kind;
      const wasLimited = plan.limited;
      const wasGait = plan.gait;
      const wasSpeed = plan.speed;
      // (one step of the set, ahead, back or to a side: never a turn round to step back)
      adjusting = true;
      walk.go(again, walker);
      adjusting = false;
      adjusted = true;
      plan.limited = wasLimited;
      plan.gait = wasGait;
      plan.speed = wasSpeed;
      elapsed = took;
      if (plan.kind === 'steps' && phase === 'steps') {
        plan.kind = kind;
        return;
      }
      // (no step in the set goes there: it stays where it stands)
      phase = 'idle';
      pending = -1;
      plan.kind = kind;
    }
    // (the turn to the facing asked: entered where its turning begins when it must be there
    // now, and at the end of a move to a near spot)
    motion.turnEntry = quick || nearMove ? 'turning' : 'whole';
    if (!beginFacing(walker)) {
      motion.turnEntry = 'whole';
      if (!Number.isNaN(facing) && Math.abs(wrapAngle(facing - walker.yaw)) > 0.03) {
        phase = 'facing';
        underWay = true;
      } else arrive(walker);
    } else holdPlace(walker);
  }

  /**
   * End what is under way.
   *
   * @param walker The game's place for the character.
   */
  function arrive(walker: Readonly<Walker>): void {
    release();
    if (plan.kind !== 'turn' && plan.kind !== 'none') sayStopped(walker);
    phase = 'idle';
    ask[0] = 0;
    ask[1] = 0;
    motion.stride = 1;
    motion.turnScale = 1;
    if (responsivenessWas >= 0) motion.responsiveness = responsivenessWas;
    responsivenessWas = -1;
    motion.direction.stopStyle = null;
    arrival.error = plan.kind === 'turn' ? 0 : Math.hypot(goalX - walker.x, goalZ - walker.z);
    // (the drawn body's facing: the game's own, and what the body is still off it)
    arrival.facingError = Number.isNaN(facing)
      ? 0
      : Math.abs(wrapAngle(facing - walker.yaw - motion.offset[2]));
    spotting = false;
    freePlace();
    motion.turnEntry = 'whole';
    arrival.seconds = elapsed;
    // (the feel asks nothing more of the body: what it had on it comes off on its springs)
    body.fill(0);
    motion.direction.lookTo[2] = 0;
    paceNow = 0;
    paceTo = 0;
    faceOn = false;
    leadSide = 0;
    walk.onArrive?.(arrival);
  }

  /**
   * Begin the turn on the spot to the facing asked, when it is more than a small one and
   * the set has a turn for it.
   *
   * @param walker The game's place for the character.
   * @returns Whether a turn began.
   */
  function beginFacing(walker: Readonly<Walker>): boolean {
    if (Number.isNaN(facing) || table === null) return false;
    const want = wrapAngle(facing - walker.yaw);
    if (Math.abs(want) < FACING_SMALL) return false;
    // A set that marks its turns on the spot: the layer plays the one for the angle, whole.
    // The game's facing is set to the way at once (`update`), and the layer does the rest.
    if (table.turns.length > 0) {
      if (turnSeconds(want) === Infinity) return false;
      spotting = true;
      spotBegun = false;
      spotFor = 0;
      beginFor = 0;
      pending = -1;
      underWay = false;
      motion.turnScale = 1;
      motion.stride = 1;
      phase = 'facing';
      return true;
    }
    // A stand the take turns on the spot from: hardly any travel, a real turn. A turn right
    // round may go either way.
    const gaits = table.gaits;
    let best = -1;
    let bestCost = Infinity;
    let bestScale = 1;
    for (let i = 0; i < gaits.stands.length; i++) {
      const turns = moves[i * 4 + 2];
      if (Number.isNaN(turns) || Math.abs(turns) < 0.3) continue;
      if (Math.hypot(moves[i * 4], moves[i * 4 + 1]) > 0.35) continue;
      let goal = want;
      if (turns * goal <= 0) {
        if (Math.abs(want) < (150 * Math.PI) / 180) continue;
        goal = want - Math.sign(want) * 2 * Math.PI;
      }
      const scale = goal / turns;
      const cost = Math.abs(Math.log(scale));
      if (scale < TURN_LEAST * 0.8 || scale > TURN_MOST * 1.2 || cost >= bestCost) continue;
      best = i;
      bestCost = cost;
      bestScale = clamp(scale, TURN_LEAST, TURN_MOST);
    }
    if (best < 0) return false;
    const stand = gaits.stands[best];
    pending = Math.max(stand.first, stand.last - Math.round(LEAD_S * table.data.fps));
    underWay = false;
    motion.turnScale = bestScale;
    motion.stride = 1;
    phase = 'facing';
    return true;
  }

  read();

  const walk: DirectedWalk = {
    get phase() {
      return phase;
    },
    get active() {
      return phase !== 'idle';
    },
    get turningUnderWay() {
      return roundingOn;
    },
    plan,
    arrival,
    ask,
    paces,
    feel,
    body,
    onArrive: null,
    onStop: null,
    onStopped: null,

    go(request, walker) {
      read();
      const dx = request.x - walker.x;
      const dz = request.z - walker.z;
      const distance = Math.hypot(dx, dz);
      // Sent somewhere else while it is in its stop (the stop of a walk, or the slow-down of
      // the one take it plays): it finishes the stop it is in, which is under way and short,
      // and goes from where that stands it. Cutting a stop off to start again from a stand
      // is a jump of the whole body; nothing is turned about first.
      if (request !== again && request !== next && table !== null) {
        const at = motion.debug.at;
        const slowing =
          motion.engaged &&
          at >= 0 &&
          motion.speed > 0.15 &&
          table.gaits.toward[at] === GAIT_STAND &&
          table.gaits.now[at] !== GAIT_STAND;
        // The same for a body walking that is sent to a near spot well off its way: walked
        // round to, it circles the spot; it stops first, by the stop it would take now.
        const turn = wrapAngle(Math.atan2(dx, dz) - walker.yaw);
        const stopFirst =
          phase === 'walking' &&
          motion.engaged &&
          motion.speed > UNDER_WAY_MPS &&
          distance < 2 * NEAR_M &&
          Math.abs(turn) > TURN_FIRST;
        if (stopFirst) {
          left = Math.max(0.3, motion.stopTravel(place(walker)));
          beginStop(motion.stop.frame);
        }
        if (
          stopFirst ||
          ((phase === 'stopping' || (phase === 'steps' && motion.performing)) && slowing)
        ) {
          next.x = request.x;
          next.z = request.z;
          if (request.facing === undefined) delete next.facing;
          else next.facing = request.facing;
          if (request.pace === undefined) delete next.pace;
          else next.pace = request.pace;
          paceWanted = request.pace;
          if (request.by === undefined) delete next.by;
          else next.by = request.by;
          if (request.arrive === undefined) delete next.arrive;
          else next.arrive = request.arrive;
          if (request.stop === undefined) delete next.stop;
          else next.stop = request.stop;
          waiting = true;
          // (it stops where its stop takes it, not on the spot it was sent to before)
          const travel = stopFirst ? left : motion.table.toStand[at * 2];
          goalX = walker.x + Math.sin(walker.yaw + drift) * travel;
          goalZ = walker.z + Math.cos(walker.yaw + drift) * travel;
          facing = NaN;
          plan.distance = distance;
          plan.turn = wrapAngle(Math.atan2(dx, dz) - walker.yaw);
          return plan;
        }
      }
      waiting = false;
      goalX = request.x;
      goalZ = request.z;
      facing = request.facing ?? NaN;
      quick = request.arrive === 'quick';
      // (which kind of stop: this walk's own word; a quick arrival that states none stops by
      // the takes that state none, as it always did; else the character's own)
      styled = request.stop;
      motion.direction.stopStyle = styled ?? (quick ? 'plain' : null);
      entryWas = -1;
      entryPlan = -1;
      entryMade = 0;
      entered = false;
      footWaits = false;
      footWaited = 0;
      if (request !== again) {
        nearMove = distance > THERE_M && distance < NEAR_M;
        turnFirst = false;
        adjusted = false;
        stopSaid = false;
        stoppedSaid = false;
        still = 0;
        if (request !== next) paceWanted = request.pace;
      }
      release();
      spotting = false;
      freePlace();
      bearing = false;
      steered = 0;
      motion.turnEntry = 'whole';
      // (sent somewhere else in the middle of a quick stop: the layer's own dial comes back)
      if (responsivenessWas >= 0) motion.responsiveness = responsivenessWas;
      responsivenessWas = -1;
      fastest = 0;
      if (!(motion.engaged && motion.speed > UNDER_WAY_MPS)) drift = 0;
      leanX = 0;
      leanZ = 0;
      stopSide = 0;
      elapsed = 0;
      stopping = 0;
      pending = -1;
      motion.stride = 1;
      motion.turnScale = 1;
      plan.distance = distance;
      plan.turn = distance > THERE_M ? wrapAngle(Math.atan2(dx, dz) - walker.yaw) : 0;
      plan.limited = false;
      plan.stride = 1;
      plan.speed = 0;
      plan.seconds = 0;
      plan.gait = 'walk';
      if (distance <= THERE_M || table === null || band === null) {
        plan.kind = 'turn';
        if (!beginFacing(walker)) {
          plan.kind = 'none';
          arrive(walker);
        } else holdPlace(walker);
        return plan;
      }
      // The pace: a name or a speed, or what gets there in time; kept to what the walk covers.
      // (`'run'` on a set that only walks: faster than anything it has)
      const asked =
        typeof request.pace === 'number'
          ? request.pace
          : request.pace === 'run' && runBand === null
            ? Infinity
            : paces[request.pace ?? 'normal'];
      let speed = asked;
      if (request.by !== undefined && request.by > 0)
        speed = Math.max(speed, distance / Math.max(0.5, request.by - 1));
      let given = clamp(speed, band.from, band.to);
      // A pace above the walk's is a run (or whatever faster gait the set brings), when the
      // set has one: the band that covers the pace, or the nearest (the walk's own top
      // among them); kept to what that band covers and to what there is room for, a slower
      // band when there is no room for it. (A time to arrive by stays a matter of walking
      // speeds.)
      let running = false;
      let fast: MotionBand | null = null;
      if (asked > band.to + 1e-4) {
        const bands = table.gaits.bands;
        let nearest = -1;
        let gap = asked - band.to;
        for (let i = 0; i < bands.length; i++) {
          const b = bands[i];
          // (the run's band: a set's sprint is not gone to a spot by yet, see above)
          if (b.gait <= GAIT_WALK) continue;
          const off = asked < b.from ? b.from - asked : asked > b.to ? asked - b.to : 0;
          if (off < gap || (off === gap && nearest >= 0)) {
            gap = off;
            nearest = i;
          }
        }
        // (that band, then every band under it but the walk's)
        for (let i = nearest; i >= 0 && !running; i--) {
          const b = bands[i];
          if (b.gait <= GAIT_WALK) continue;
          const fits = runThatFits(
            distance,
            clamp(asked, b.from, b.to),
            b.gait,
            request.start === 'moving',
          );
          if (fits >= b.from) {
            running = true;
            fast = b;
            speed = asked;
            given = fits;
          }
        }
        // (a faster gait was asked and the spot is too near for one: the walk's own fastest
        // steady walk, at the performer's rate, not the very edge of what the walk covers)
        if (!running && nearest >= 0) {
          speed = asked;
          given = clamp(band.fastest, band.from, band.to);
        }
      }
      plan.gait = fast !== null ? (fast.name as WalkPlan['gait']) : 'walk';
      plan.limited = Math.abs(given - speed) > 0.01;
      plan.speed = given;
      plan.seconds = distance / given + 1;
      paceAsked = given;
      // (feel, `pace`: what a rise begins from; a body sent from a stand is asked nothing yet)
      paceFloor = fast !== null ? fast.from : WALK_FEEL.paceFloor;
      if (!(motion.engaged && motion.speed > UNDER_WAY_MPS)) {
        paceNow = 0;
        paceTo = 0;
      }
      faceOn = false;
      // One take, stand to stand, that takes the body about this far, this way: one
      // performance (a step back, a side step, a few steps, a whole start, walk and stop).
      // Not for a body already under way (sent somewhere else while it walks or stops): it
      // goes on from the stride it is in.
      const gaits = table.gaits;
      // (`start: 'moving'`: the caller says so of a body its takes do not have yet)
      const underway =
        request.start === 'moving' ||
        (motion.engaged && !motion.performing && motion.speed > UNDER_WAY_MPS);
      const turnAsked = Number.isNaN(facing) ? NaN : wrapAngle(facing - walker.yaw);
      let best = -1;
      let bestCost = Infinity;
      // Nor for a run: a run is its move-off, its steady strides and its stop, and no take's
      // run is made to fit a distance by the length of its steps.
      // Nor for a way of `WALK_FROM_M` or more: that is walked (a move-off, the walk's own
      // strides, a stop), not made of one take of a few short steps played at its own slow
      // rate. (The one more small step at the end is a step, whatever the way was.)
      const few = adjusting || distance < WALK_FROM_M;
      for (let i = 0; i < gaits.stands.length && !underway && !running && few; i++) {
        if (Number.isNaN(moves[i * 4])) continue;
        // (in the gait asked: a walk's pace never plays a take that jogs or runs)
        if (moveFast[i] === 1) continue;
        // (a few steps, not a walk: a take that holds a steady walk is not stretched over a
        // way; that way is walked as a velocity asks a walk, and its stop lands it)
        if (moveSteady[i] === 1) continue;
        const far = Math.hypot(moves[i * 4], moves[i * 4 + 1]);
        if (far < 0.15) continue;
        // (a turn on the spot, as `beginFacing` reads one, is not a step to somewhere: the
        // little it travels would be paid for with the whole of its turn)
        if (far <= 0.35 && Math.abs(moves[i * 4 + 2]) >= 0.3) continue;
        // (a move that wanders, a walk round a square that ends near where it began, is
        // not a way to get somewhere)
        if (table.toStand[(gaits.stands[i].last + 1) * 2] > 1.5 * far) continue;
        const stride = distance / far;
        // (a little further than its steps can be made longer: it then lands a few
        // centimetres short, not so far short that one more step would have to follow.
        // Never nearer than they can be made shorter: it would pass the spot.)
        if (stride < STRIDE_SHORTEST || stride > STRIDE_LONGEST + (0.8 * ADJUST_M) / far) continue;
        // (the way the take goes against the way to the spot: the walker veers by the rest)
        const off = wrapAngle(plan.turn - Math.atan2(moves[i * 4], moves[i * 4 + 1]));
        if (Math.abs(off) > 0.6) continue;
        // (a step's length off by a quarter counts as a way off by about 20 degrees; a
        // facing left over at the end counts a third)
        let cost = Math.abs(Math.log(stride)) * 1.5 + Math.abs(off);
        if (!Number.isNaN(turnAsked))
          cost += Math.abs(wrapAngle(turnAsked - moves[i * 4 + 2] - off)) / 3;
        if (cost >= bestCost) continue;
        best = i;
        bestCost = cost;
        plan.stride = stride;
      }
      if (best >= 0) {
        const stand = gaits.stands[best];
        pending = Math.max(stand.first, stand.last - Math.round(LEAD_S * table.data.fps));
        underWay = false;
        motion.stride = clamp(plan.stride, STRIDE_SHORTEST, STRIDE_LONGEST);
        plan.kind = 'steps';
        phase = 'steps';
        return plan;
      }
      // A spot well off the way it faces, and no step in the set that goes there. Either a
      // move-off of the set that turns the body that way as it starts, or a turn on the spot
      // toward it first: the one that has the body travelling sooner, by the set's own
      // times. A near spot is always turned to first (a turning move-off ends beside it).
      if (!turnFirst && !adjusting && !underway && Math.abs(plan.turn) > START_TURN_FROM) {
        const gait = fast !== null ? fast.gait : GAIT_WALK;
        const turning = turnSeconds(plan.turn) + AFTER_TURN * straightSeconds(gait);
        const start = startFor(gait, plan.turn, distance);
        const near = !running && distance < NEAR_M;
        if (
          turning < Infinity &&
          (near ? Math.abs(plan.turn) > TURN_FIRST : start < 0 || turning < startSeconds)
        ) {
          facingAfter = facing;
          facing = wrapAngle(walker.yaw + plan.turn);
          // (off at once: before a run, or for a quick arrival, the marked turn is entered
          // where its turning begins, without the performer's wind-up)
          // (so is a move to a near spot: a metre should not cost two unhurried turns)
          motion.turnEntry = running || quick || nearMove ? 'turning' : 'whole';
          if (beginFacing(walker)) {
            turnFirst = true;
            plan.kind = running ? 'walk' : 'steps';
            return plan;
          }
          motion.turnEntry = 'whole';
          facing = facingAfter;
        }
        if (start >= 0 && !near) {
          turnFirst = false;
          beginStart(start, plan.turn);
          plan.kind = 'walk';
          phase = 'walking';
          return plan;
        }
      }
      // A walk from a stand to a spot the body does not face, with no take to turn it (the
      // spot is too little off its facing for one, or the set has none): its takes are asked
      // for the body's OWN way, so it moves off straight and walks its straight strides, and
      // the walker's steering turns the body. Asked for the way to the spot, the take that
      // best went that way answered: a move-off that turns a quarter turn for a spot 30
      // degrees off, then curves one way and the other. So is a walk at a pace its main take
      // is hurried for (more than its steps at their longest and its rate still its own):
      // there the main take holds its place against a curve take only weakly, the body is
      // always a few degrees off its way, and a curve take answered that. So is a walk that
      // has turned on the spot first: it goes when the body is within 20 degrees of the way
      // (`GO_FROM`), not on it; asked for the way to the spot from there, a curve or a
      // turn-about take answered for a few frames, the body came round to the way a second
      // late and up to 20 cm to one side of its line, and stood beside the spot turned 13 to
      // 19 degrees off the way. (A spot dead ahead at a pace the main take walks, a run and
      // a body already under way are asked as ever.)
      const hurried = given > paces.normal * MOTION_STRIDE_LONGEST * (1 + MOTION_RATE_NATURAL);
      bearing = !adjusting && !underway && !running && (hurried || Math.abs(plan.turn) > FACED);
      // (out of a turn on the spot the walk has nothing behind it to read its way of travel
      // from: it begins with what the main take's own is, when its pace is one that take
      // walks. Found out over the first strides instead, the body walked that much to one
      // side for a second, 10 to 18 cm off its line, and came to the spot from the side.)
      if (
        bearing &&
        turnFirst &&
        !hurried &&
        given >= paces.normal * MOTION_STRIDE_SHORTEST * (1 - MOTION_RATE_NATURAL)
      )
        drift = mainDrift;
      // A body already running, sent well off its way, where the game asks for the set's
      // performed turn under way (`MotionLayer.turnUnderWay`): the take that turns to that
      // side is remembered, and the walk enters it at a landing that agrees (`round`). Until
      // then, and where none agrees, the run is steered exactly as ever.
      if (motion.turnUnderWay === 'performed' && underway && running && !adjusting) {
        const at = motion.engaged && motion.cursor >= 0 ? motion.debug.at : -1;
        const off = wrapAngle(Math.atan2(dx, dz) - (walker.yaw + motion.offset[2] + drift));
        if (
          request.start !== 'moving' &&
          at >= 0 &&
          gaits.now[at] === GAIT_RUN &&
          Math.abs(off) >= ROUND_FROM &&
          Math.abs(off) < ROUND_TO
        ) {
          rounding = roundTake(off);
          roundingOn = false;
          roundingFor = 0;
          roundingFalls = 0;
          roundingDown = -1;
        }
      }
      turnFirst = false;
      plan.kind = 'walk';
      phase = 'walking';
      return plan;
    },

    face(to, walker) {
      read();
      goalX = walker.x;
      goalZ = walker.z;
      facing = to;
      elapsed = 0;
      pending = -1;
      waiting = false;
      release();
      spotting = false;
      freePlace();
      motion.turnEntry = 'whole';
      turnFirst = false;
      stopSaid = true;
      stoppedSaid = true;
      plan.kind = 'turn';
      plan.distance = 0;
      plan.turn = wrapAngle(to - walker.yaw);
      plan.speed = 0;
      plan.seconds = 1.5;
      plan.limited = false;
      plan.stride = 1;
      if (!beginFacing(walker)) {
        // A small turn, or no turn in the set: taken up as it stands.
        plan.limited = Math.abs(plan.turn) >= FACING_SMALL;
        phase = 'facing';
        underWay = true;
      } else holdPlace(walker);
      return plan;
    },

    stopRoom(pace) {
      const bands = motion.table.gaits.bands;
      let far = 0;
      for (let i = 0; i < bands.length; i++) {
        const b = bands[i];
        // (the run's band, as a walk to a spot goes in it: the pace kept to what it covers)
        if (b.gait <= GAIT_WALK || pace < b.from - 1e-4) continue;
        const stop = quickStopFrom(clamp(pace, b.from, b.to), b.gait);
        if (Number.isFinite(stop) && far === 0) far = stop;
      }
      return far;
    },

    cancel() {
      if (phase === 'idle') return;
      facing = NaN;
      waiting = false;
      spotting = false;
      freePlace();
      turnFirst = false;
      release();
      stopping = 0;
      if (phase === 'walking' || phase === 'steps') sayStop();
      phase = 'stopping';
    },

    update(dt, walker) {
      if (phase === 'idle') {
        ask[0] = 0;
        ask[1] = 0;
        return false;
      }
      elapsed += dt;
      const feels = feel.on;
      if (feels) {
        // (a rate the steering was not asked for last update dies away as it came)
        frameDt = dt;
        steering = false;
        // (only a body going somewhere has a turn rate of the steering's to come off)
        if (phase !== 'walking' && phase !== 'stopping' && phase !== 'steps') steerRate = 0;
      }
      // The body no longer travels, its stop having been said: said once, before it has
      // settled (a stop's last small step, the body over its feet) and is called arrived.
      if (stopSaid && !stoppedSaid) {
        const travels = Math.hypot(motion.velocity[0], motion.velocity[1]);
        still = travels < STOPPED_MPS ? still + dt : 0;
        // (a turn on the spot to the facing asked comes after the walk has stopped)
        if (still >= STOPPED_S || phase === 'facing') sayStopped(walker);
      }
      // The walker goes as the takes carry the body.
      walker.x += motion.velocity[0] * dt;
      walker.z += motion.velocity[1] * dt;
      // (what the walk's own steering turned the body by last time is not the take's turn)
      turnBy = motion.carried[2] - steered;
      turnOwn = turnBy;
      steered = 0;
      const gaits = motion.table.gaits;
      const frame = motion.debug.at;
      // Where the body has to stop for the FEET to stand on the spot: ahead of it by what
      // the take's stand has the body ahead of its feet (a character that stands on the
      // set's own stand stays as the take ends, and has no such difference).
      if (phase === 'steps' || phase === 'stopping') readLean(frame, walker.yaw);
      const dx = goalX + leanX - walker.x;
      const dz = goalZ + leanZ - walker.z;
      left = Math.hypot(dx, dz);
      heading = Math.atan2(dx, dz);
      // The way the body really travels (the take's own, before it is drawn to the walker)
      // against the way it faces, over about a stride.
      const going = Math.hypot(motion.carried[0], motion.carried[1]);
      // (not on a performed turn under way: there his way swings against his facing as
      // the take has it, and the run after it is steered by what the run before it read)
      if (going > DRIFT_MPS && phase !== 'settling' && phase !== 'facing' && !roundingOn) {
        // (of a walk or a run: read on its steady strides only. A move-off and a stop swing
        // the body's way against its facing from step to step; what they leave in this
        // reading would be steered against for half a second after)
        const steady = phase === 'steps' || (frame >= 0 && gaits.level[frame] === 1);
        const off = steady
          ? wrapAngle(Math.atan2(motion.carried[0], motion.carried[1]) - motion.debug.root[2])
          : 0;
        drift += (off - drift) * Math.min(1, dt / DRIFT_S);
      }
      if (phase === 'walking' || phase === 'stopping') {
        // What is left ALONG its way: a spot a little to one side is drawn level with, never
        // walked past for the sake of the distance to it.
        const way = walker.yaw + drift;
        const along = dx * Math.sin(way) + dz * Math.cos(way);
        if (phase === 'stopping') left = Math.max(0, along);
        else if (going > DRIFT_MPS && Math.abs(wrapAngle(heading - way)) < Math.PI / 3)
          left = Math.max(0, along);
      }

      if (feels) lead(walker);

      if (phase === 'settling') {
        // The body settles into its own stance over its feet: the walker goes back over them.
        if (feels && feel.settle) {
          // (feel, `settle`: on a spring: a soft start, fastest part of the way, and no dead
          // stop; the chest comes after the hips and passes them a little, see the layer)
          const was = settleLeft.x;
          const now = springTo(settleLeft, 0, dt, WALK_FEEL.settleHalfLifeS);
          settleFor += dt;
          const there = now <= WALK_FEEL.settleLeft || settleFor >= WALK_FEEL.settleMostS;
          const share = there ? was : was - now;
          walker.x -= settleX * share;
          walker.z -= settleZ * share;
          leanX -= settleX * share;
          leanZ -= settleZ * share;
          walker.yaw += turnBy * dt;
          ask[0] = 0;
          ask[1] = 0;
          const cos = Math.cos(walker.yaw);
          const sin = Math.sin(walker.yaw);
          body[WALK_BODY.restX] = there ? 0 : (settleX * cos - settleZ * sin) * now;
          body[WALK_BODY.restZ] = there ? 0 : (settleX * sin + settleZ * cos) * now;
          body[WALK_BODY.settling] = there ? 0 : 1;
          if (there) finish(walker);
          return walk.active;
        }
        const share = settleFor > 0 ? Math.min(1, dt / settleFor) : 1;
        walker.x -= leanX * share;
        walker.z -= leanZ * share;
        leanX -= leanX * share;
        leanZ -= leanZ * share;
        settleFor -= dt;
        walker.yaw += turnBy * dt;
        ask[0] = 0;
        ask[1] = 0;
        if (settleFor <= 0) finish(walker);
        return walk.active;
      }

      if (phase === 'facing' && spotting) {
        // A turn on the spot the set marks: the game's facing is the way asked at once, and
        // the layer turns the body to it by the marked turn for that angle, whole; nothing
        // here turns it. Made when the layer has played its turn and the drawn body faces
        // the way; a body turning toward a spot it is sent to goes as the last of it is made.
        ask[0] = 0;
        ask[1] = 0;
        // (a layer that has not made an update yet, a character just spawned or one whose
        // takes begin afresh, takes the game's facing at its first update as the body's
        // own: turned now, the body would be drawn turned by the whole angle at once. It
        // stands one update at the facing it has, and the turn begins with the next.)
        // (never waited for longer than a turn that is not coming is: a layer that is
        // shut makes no update at all)
        if (!motion.begun && (beginFor += dt) < SPOT_START_S) return true;
        walker.yaw = facing;
        if (placeHeld) turnPlace(dt, walker);
        spotFor += dt;
        const turning = frame >= 0 && motion.table.turnAt[frame] >= 0;
        if (turning) spotBegun = true;
        const off = Math.abs(motion.offset[2]);
        const made =
          (spotBegun && !turning && off < FACED) ||
          (!spotBegun && spotFor > 0.6 && off < FACED) ||
          spotFor > SPOT_PATIENCE_S;
        // (a near spot is stepped to by one take of a few steps, which goes where the body
        // faces: all but the very last of the turn is waited for)
        const near = Math.hypot(goalX - walker.x, goalZ - walker.z) < NEAR_M;
        // (turning toward a spot it is sent to, a turn is never waited for that is not
        // coming: one the layer has played that left the body off the way, or one it has
        // not begun within a second (an angle its own rule leaves to its pull). The body
        // goes from the way it faces, and the walk's steering does the rest.)
        const stuck =
          turnFirst && ((spotBegun && !turning) || (!spotBegun && spotFor > SPOT_START_S));
        if (made || stuck || (turnFirst && spotBegun && off < (near ? GO_FROM_NEAR : GO_FROM))) {
          spotting = false;
          if (turnFirst) {
            // (going before the turn is all made: the game's facing is the way the body
            // really faces now, so nothing draws the body round; the last of the turn is
            // the body's own turning carried on, and the walk's steering as it moves off)
            if (!made) walker.yaw = wrapAngle(walker.yaw + motion.offset[2]);
            again.x = goalX;
            again.z = goalZ;
            if (plan.gait === 'walk') again.pace = paceAsked;
            else if (paceWanted === undefined) delete again.pace;
            else again.pace = paceWanted;
            again.arrive = quick ? 'quick' : 'easy';
            if (styled === undefined) delete again.stop;
            else again.stop = styled;
            if (Number.isNaN(facingAfter)) delete again.facing;
            else again.facing = facingAfter;
            const took = elapsed;
            walk.go(again, walker);
            turnFirst = false;
            elapsed = took;
            return walk.active;
          }
          arrive(walker);
          return false;
        }
        return true;
      }

      if (phase === 'steps' || phase === 'facing') {
        if (pending >= 0) {
          motion.play(pending);
          pending = -1;
        }
        if (motion.performing) underWay = true;
        if (phase === 'steps') {
          // (the head and the eyes lead to the spot; the take itself does the walking)
          let speed = left > 0.3 ? plan.speed : 0;
          if (feels && feel.pace) speed = easedPace(speed, dt);
          ask[0] = Math.sin(heading) * speed;
          ask[1] = Math.cos(heading) * speed;
          // (the walker turns the take's way of going toward the spot: whatever the take
          // does, ahead, back or to a side, it is the way the body travels that is steered.
          // That way is read over about a stride against the way the body faces: the way
          // it goes at one instant swings with every shift of weight, and a walker turned
          // after it swings the body from side to side)
          if (underWay && going > DRIFT_MPS && left > 0.25) {
            const off = wrapAngle(heading - (motion.debug.root[2] + drift));
            const want = clamp(off * 3, -STEER_RAD, STEER_RAD);
            turnBy += feels && feel.steer ? easedSteer(want, off) : want;
          }
          // (the one take's own slow-down has begun: the walk's stop)
          fastest = Math.max(fastest, motion.speed);
          if (
            !stopSaid &&
            !adjusted &&
            frame >= 0 &&
            gaits.toward[frame] === GAIT_STAND &&
            gaits.now[frame] !== GAIT_STAND &&
            fastest > 0.3 &&
            motion.speed < fastest - 0.1
          )
            sayStop();
          fit(dt);
        } else {
          ask[0] = 0;
          ask[1] = 0;
          if (!motion.performing && underWay) {
            // What is left of the facing, as it stands.
            const off = wrapAngle(facing - walker.yaw);
            let made = Math.abs(off) < 0.03;
            if (feels && feel.facing) {
              // (feel, `facing`: taken up on a spring: it leaves rest gently, passes the
              // facing by a hair and rests there, where the pull was at its fastest on its
              // first frame, kept to a fixed rate, and cut off 1.7 degrees short)
              if (!faceOn) {
                faceOn = true;
                faceLeft.x = off;
                faceLeft.v = 0;
              }
              const was = faceLeft.x;
              const now = springRing(faceLeft, 0, dt, WALK_FEEL.faceHertz, WALK_FEEL.faceDamping);
              if (dt > 0) turnBy += (was - now) / dt;
              made = Math.abs(now) < 0.02 && Math.abs(faceLeft.v) < 0.1;
            } else turnBy += clamp(off * 3, -STEER_RAD / 2, STEER_RAD / 2);
            if (made) {
              walker.yaw += turnBy * dt;
              if (turnFirst) {
                // Turned toward the near spot: now the steps there, and the facing asked for.
                again.x = goalX;
                again.z = goalZ;
                // (a run that turned first runs at the pace it was asked)
                if (plan.gait === 'walk') again.pace = paceAsked;
                else if (paceWanted === undefined) delete again.pace;
                else again.pace = paceWanted;
                again.arrive = quick ? 'quick' : 'easy';
                if (styled === undefined) delete again.stop;
                else again.stop = styled;
                if (Number.isNaN(facingAfter)) delete again.facing;
                else again.facing = facingAfter;
                const took = elapsed;
                walk.go(again, walker);
                turnFirst = false;
                elapsed = took;
                return walk.active;
              }
              arrive(walker);
              return false;
            }
          }
        }
        if (phase === 'steps') turnBy += coast();
        walker.yaw += turnBy * dt;
        if (phase === 'steps' && underWay && !motion.performing) stood(walker);
        return walk.active;
      }

      if (phase === 'walking') {
        // (the way asked of the takes: to the spot; or the drawn body's own, see `bearing`)
        const way = bearing ? walker.yaw + motion.offset[2] : heading;
        // (feel, `pace`: the speed asked rises eased, and so does a new pace asked on the way)
        const pace = feels && feel.pace ? easedPace(plan.speed, dt) : plan.speed;
        askSin = Math.sin(way);
        askCos = Math.cos(way);
        ask[0] = askSin * pace;
        ask[1] = askCos * pace;
        if (starting >= 0) {
          // A move-off this walk chose for its turn: held until the turn is made, the
          // walker turned as the take turns the body and by nothing else.
          startingFor += dt;
          walker.yaw += turnBy * dt;
          const t = motion.table;
          const on = t.gaits.stands[starts[starting + START_STAND]].take;
          // (the layer goes to it at its next update: until then the frame is where it was)
          if (frame >= 0 && t.data.takeOf[frame] === on) startingOn = true;
          if (
            (startingOn &&
              (frame < 0 ||
                frame >= starts[starting + START_MADE] ||
                t.data.takeOf[frame] !== on)) ||
            startingFor > START_PATIENCE_S
          )
            release();
          return true;
        }
        // (a performed turn under way, waited for or on: the update is the turn's)
        if (rounding >= 0 && round(dt, walker, frame)) return true;
        // (steered only once the body is under way: turned while it still stands, its
        // planted feet would be swung round under it; the take's own move-off does the
        // first of the turning)
        // (a set with no start that turns leaves all of the turning to the walker)
        // (it is the body's way of travel that is brought round to the spot)
        heading = wrapAngle(heading - stopSide);
        if (motion.speed > 0.15 || !turnStarts) {
          const before = turnBy;
          steer(walker.yaw + drift, STEER_RAD);
          // (no take turns this body: it is turned with the walker, by what was steered.
          // Left to the layer's pull toward the game's facing it comes round half way in
          // 0.6 s, and by then the walk has passed the spot to one side.)
          if (bearing && motion.speed > 0.15) {
            steered = turnBy - before;
            motion.direction.shift[2] += steered * dt;
          }
        }
        turnBy += coast();
        walker.yaw += turnBy * dt;
        // Where the stop begins. Within reach of the longest stop the set has, the layer is
        // asked every frame which stop the body would be carried into best this very moment
        // (it changes with the foot the body is on). That stop is taken, at that frame, the
        // moment its own travel is what is left; when it has become too long for what is
        // left (the best match has moved on to a longer stop), the best of the stops that
        // still end on the spot is taken instead. It is then played through: nothing else
        // is looked for until it stands, so what was measured is what is walked.
        const now = frame >= 0 && gaits.now[frame] > GAIT_WALK ? gaits.now[frame] : GAIT_WALK;
        const code = styleFor(now, motion.steadyPace);
        const needs =
          (quick ? styledQuick[code][now] : styledEasy[code][now]) * Math.max(motion.speed, 0.3);
        const within = Math.max(2 * needs + 0.5, styledLongest[code][now] * STRIDE_LONGEST + 0.5);
        if (left < THERE_M) beginStop(-1);
        else if (left < within && frame >= 0 && gaits.now[frame] !== GAIT_STAND) {
          const speed = Math.hypot(motion.carried[0], motion.carried[1]);
          const travel = motion.stopTravel(place(walker));
          // (a walk's stop entered on the planted foot: the stop it will enter, and when)
          // (and so with every change of take entered on the planted feet, `changeEntry`)
          const onFoot =
            (motion.stopEntry === 'planted' || motion.changeEntry === 'planted') &&
            plan.gait === 'walk' &&
            now === GAIT_WALK;
          const entry = onFoot ? stopOnFoot(speed, dt) : -1;
          const at = entry >= 0 ? entry : motion.stop.frame;
          // (where the body has to stop for its FEET to stand on the spot is known before
          // the stop is taken: by the stand of the stop it would take now, turned the way
          // that stop will have turned the body by then. Read only once the stop has begun,
          // the stop was chosen for the spot itself, and its feet stood short of it by this.)
          if (at >= 0) readLean(at, walker.yaw + stopTurns(at));
          else stopSide = 0;
          if (onFoot && entryKind >= 0) {
            // (entered when its step has come; until then the walk goes on, its steps as
            // long as lands that stop's own as performed)
            if (entry >= 0 && entryIn === 0) {
              lands = entryKind < 3;
              if (!lands) plan.limited = true;
              entered = true;
              beginStop(entry);
            } else motion.stride += (entryDial - motion.stride) * Math.min(1, dt / 0.2);
            return true;
          }
          // (how long its steps would be made: an unhurried arrival takes its stop a little
          // early and lengthens them, a quick one a little late and shortens them)
          const stride = at >= 0 && travel > 0 ? stopStride(at, speed) : NaN;
          // (its steps played as performed and the stop begun for it, `takesPlayed: 'chosen'`:
          // at the first moment its own travel no longer falls short of the spot)
          const chosen = motion.takesPlayed === 'chosen';
          const ahead = chosen ? 1 : quick ? STOP_SOON : STOP_AHEAD;
          const soon = chosen ? STOP_SOON : quick ? STRIDE_SHORTEST : STOP_SOON;
          if (quick && now > GAIT_WALK) {
            // It must be there now: of the stops that end on the spot from here, the one
            // that has the body still soonest and that it is carried into well; taken
            // unless a stop not yet due will have it still clearly sooner (a quick stop
            // from a run is short: it is waited for).
            const other = stopThatLands(speed, now);
            if (other >= 0 && lands) {
              if (landsIn <= laterIn + STOP_QUICK_SLACK_S) beginStop(other);
            } else if (other >= 0 && laterIn === Infinity) {
              // (no stop ends on the spot from here and none will: the one that passes it least)
              plan.limited = true;
              beginStop(other);
            } else if (footWaits && laterIn === Infinity && !footWait(dt)) {
              // (only frames that have down a foot it has in the air, for as long as a walk
              // waits: the stop is the layer's own from here)
              plan.limited = true;
              beginStop(-1);
            }
          } else if (endsShort()) {
            // (`stopEnd: 'short'`, takes played as performed: the stop the body is carried
            // into best is begun at the last update its own travel still ends at the spot
            // or short of it; when it has become too long for what is left, the best of the
            // stops that still end there is taken instead, and while none does but one from
            // about this speed is not due yet, it goes on until one is)
            const by = at >= 0 && travel > 0 ? stopShort(at, speed) : NaN;
            if (by >= -SHORT_PAST_M && by <= Math.max(SHORT_PAST_M, 1.5 * speed * dt))
              beginStop(at);
            else if (by < -SHORT_PAST_M || (Number.isNaN(by) && left <= needs)) {
              const other = stopThatLands(speed, now);
              if (!lands && laterIn < Infinity) return true;
              if (footWaits) {
                if (footWait(dt)) return true;
                plan.limited = true;
              }
              // (no stop of the set ends there from here: the one that passes it least)
              if (other >= 0 && !lands) plan.limited = true;
              beginStop(other);
            }
          } else if (stride <= ahead && stride >= soon) beginStop(at);
          else if (stride < soon || (Number.isNaN(stride) && left <= needs)) {
            const other = stopThatLands(speed, now);
            // (only frames that have down a foot it has in the air: it walks on, a step at
            // the most; then the stop is the layer's own from where it is)
            if (footWaits) {
              if (footWait(dt)) return true;
              plan.limited = true;
            }
            // (no stop of the set ends on the spot from here: the one that passes it least)
            if (other >= 0 && !lands) plan.limited = true;
            beginStop(other);
          }
        }
        return true;
      }

      // Stopping: the take's own stop, its last steps fitted to the distance left.
      stopping += dt;
      ask[0] = 0;
      ask[1] = 0;
      if (feels && feel.pace) {
        // (feel, `pace`: on a stop this walk chose and holds the layer on, the speed asked
        // falls eased; a stop left to the layer begins when nothing is asked, so there it
        // is nothing at once, as ever)
        if (!held) {
          paceNow = 0;
          paceTo = 0;
        }
        const pace = held ? easedPace(0, dt) : 0;
        ask[0] = askSin * pace;
        ask[1] = askCos * pace;
      }
      const stopsHere = frame >= 0 && gaits.toward[frame] === GAIT_STAND;
      if (stopsHere && left > 0.05) fit(dt);
      // (a run's stop is several metres long: while the body still runs, its way of travel
      // is kept on the spot, gently)
      if (plan.gait !== 'walk' && motion.speed > (band?.to ?? 1.5) && left > 1)
        steer(walker.yaw + drift, STEER_RAD);
      // (a walk's stop is a step or two: while it still walks, the same, half as hard)
      else if (plan.gait === 'walk' && motion.speed > 0.5 && left > 0.3) {
        // (a stop entered on the planted foot may still walk a metre: its way is kept on
        // where what is left of the take carries it to the spot, as before it was entered)
        if (entered && frame >= 0) {
          stopTurns(frame);
          heading = wrapAngle(heading - stopSide);
        }
        steer(walker.yaw + drift, STEER_RAD / 2);
      }
      turnBy += coast();
      walker.yaw += turnBy * dt;
      // (standing on a take's stand, or handed back to its own stance)
      const stands =
        !motion.engaged || (frame >= 0 && gaits.now[frame] === GAIT_STAND && motion.speed < 0.15);
      if (stands || stopping > (plan.gait !== 'walk' ? STOP_PATIENCE_RUN_S : STOP_PATIENCE_S))
        stood(walker);
      return walk.active;
    },
  };
  return walk;
}
