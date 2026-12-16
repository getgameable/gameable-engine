/**
 * motionLayer — a character moved by matching whole takes.
 *
 * Every tenth of a second (and at once when the game's request changes sharply) the layer
 * asks: of every frame of every take in the set, which one best continues what the body is
 * doing now AND goes where the game wants it in the next second? It then plays on from that
 * frame. A start, a stop, a turn on the spot into a run are not clips wired to a state
 * machine: they are simply what the performer did in a take when asked the same thing.
 *
 * What makes it look natural:
 *
 * - **the jump is carried, not cross-faded.** When the layer moves to another frame, the
 *   difference in pose and in speed of every joint is kept as an offset and decayed over
 *   about a quarter of a second (inertial blending): no joint slides through a mix of two
 *   poses, and the feet keep their own motion.
 * - **the body travels as the take does.** The drawn character moves and turns by the
 *   matched take's own root motion, and is pulled toward the game's place and facing within
 *   limits. `naturalness` sets how far it may leave them; `responsiveness` how hard the
 *   search follows the request. The layer reports where the drawn character stands against
 *   the game's place ({@link MotionLayer.offset}); the host applies it.
 * - **a turn is the performer's.** A game may turn its own facing far faster than anyone
 *   turns (a controller that spins it right round in a third of a second). The body is then
 *   turned by the take that makes that turn, entered where its turn begins and played
 *   through, the way round the game's facing went (or the other way round, when the set
 *   only turns round that way). While the take has such a turn of its own still to come,
 *   the pull to the game's facing does not turn the body as well: it closes what the take
 *   leaves, once the take has made its turn. So a turn takes the time the performer took,
 *   and the drawn body is behind the game's facing meanwhile.
 *   And the take's own turn is made for the angle asked: a take that turns the body
 *   further than it is asked (a half turn's take for a quarter, a walk from away entered
 *   part way round) turns it that much less, down to 0.3 of itself and up to 1.6, as a
 *   marked turn on the spot is made for its angle; so the body comes round to the way
 *   asked and stops there, and is not turned past it and pulled back.
 * - **a turn on the spot is stepped.** Where the set marks its turns on the spot
 *   ({@link MotionTable.turns}), a standing body asked to face another way is given one of
 *   them whole, from its first frame to its last, made for the angle asked (turned a little
 *   less or more than the take does), at the pace asked ({@link MotionLayerOptions.turn}).
 *   Nothing is searched for meanwhile and nothing else turns the body: not the pull to the
 *   game's facing, and not the standing body following a facing that is still being turned.
 * - **a stop comes to a stand.** A body in motion asked to stand is answered by the take that
 *   comes to a stand soonest among those that carry on from what it is doing, not by the
 *   slow-down that passes nearest over the next second.
 * - **standing and the first step are one performance.** At rest the body is the
 *   character's own captured stance (the mixer's pose): nothing changes a character's rest
 *   pose by itself. Asked to go, it enters a take only at the take's own move-off, a
 *   little before its last standing frame, and is eased from its own stance INTO the take
 *   over the look and the shift of weight (the further the pose, the longer), so the shift
 *   of weight comes before the step as the performer did it. Where the body is about to go
 *   is told to whatever turns the head and the eyes ({@link MotionLayer.look}), so they
 *   lead. A stop plays ONE take's own slow-down into its own stand, and from there the body
 *   settles back into its own stance. With `standing: 'set'` the body stands on the set's
 *   own standing instead (the takes' stands, an idle take) and is never handed back. The
 *   fingers stay the character's own either way (`ownHands`).
 * - **never a run played slowly.** The speed asked for is answered in the gait whose takes
 *   cover it (`gait.ts`): a request at a walk's speed is searched only among frames heading
 *   to a walk, a stop only among frames heading to a stand. A speed no take covers is
 *   brought to the nearest one covered below it, and {@link MotionLayer.pace} says so.
 * - **a steady walk is one take going round.** A body asked to keep going as it is (in its
 *   gait and under way, no turn to speak of) is not searched for every tenth of a second:
 *   it is on ONE steady stretch of a take (`gaits.stretches`), the one whose stride has to
 *   leave what was performed least to go at the speed asked (a long loop before a short
 *   one, a take the set does not mark as a fallback before one it does), and from the end
 *   of that stretch's loop it goes on from the loop's start, at the same place of its
 *   stride, the pose and the body's speed carried like any jump. While it goes round, the
 *   take's own slow turning is left out: the body's heading is its own and the game's.
 * - **the steps' length first, the rate last.** A steady walking stride whose own pace is
 *   not the speed asked has its steps made shorter or longer, its rate staying within a
 *   few hundredths of the take's own; only where the steps' length does not reach is the
 *   stride played slower or faster (`motionStrideFor`, `motionRateFor`), and that is the
 *   very edge of what the set covers. A run has no such room (its foot is not held where
 *   it lands, so a step made shorter or longer is a foot that slides): it meets a speed
 *   by its rate alone, as before.
 * - **a slow pace is the slow walk that was performed.** A take the set plays faster than
 *   it was performed (its stated retime, so that it can serve the gait's main pace) is,
 *   for a pace near the one it was performed at, played as the performer walked it: slower
 *   steps AND fewer of them a minute, never a brisk take's cadence with its steps made
 *   short. Which way a stretch is played is one rule for the whole layer (`stretchOwn`),
 *   and where no main take reaches the speed at its own rate the set's fallback mark does
 *   not count against a take played at its own performed pace (`stretchCost`). Such a
 *   take's move-off and its slow-down to a stand are played the way its own steady walk is
 *   played at the pace asked (`edgeOwn`): the performer's slow start and slow stop in the
 *   slow band, the set's faster ones in the main band, as before.
 *
 * The takes' contacts ride along ({@link MotionLayer.contacts}), for the feet's layer.
 * Off (`on = false`) or gated shut, it writes nothing. Allocation-free after construction.
 */
import type { Object3D } from 'three/webgpu';

import { stepHeldLocomotion } from './heldLocomotion';

import {
  GAIT_RUN,
  GAIT_SPRINT,
  GAIT_STAND,
  GAIT_WALK,
  MOTION_GAIT_NAMES,
  MOTION_RATE_NATURAL,
  MOTION_RATE_SLOWEST,
  MOTION_SERVES,
  MOTION_START,
  MOTION_START_STEER,
  motionPaceFor,
  motionRateFastest,
  motionRateFor,
  motionStartScale,
  motionStrideFor,
  motionStrideLongest,
  motionStrideShortest,
  type MotionGaitName,
  type MotionPace,
  type MotionStretch,
} from './gait';
import {
  MOTION_FEATURES,
  MOTION_HORIZONS,
  MOTION_STOP_RATE_LEAST,
  MOTION_STOP_STYLES,
  motionCost,
  motionStopStyleAnswers,
  searchMotion,
  searchMotionStretch,
  type MotionMatch,
  type MotionStopStyle,
  type MotionTable,
  type MotionTableFeet,
} from './motionData';
import {
  bindPoseAdjust,
  layPoseAdjust,
  type BoundPoseAdjust,
  type PoseAdjustRecord,
} from './poseAdjust';
import { halflifeToY, qdiff, qmul, qnlerp, qrotate, qturn, wrapAngle } from './quat';

/** Options for {@link createMotionLayer}. */
export interface MotionLayerOptions {
  /** The rig root: the character's own frame, the bones under it. */
  root: Object3D;
  /** The set, read on this rig ({@link buildMotionTable}). */
  table: MotionTable;
  /**
   * How hard the search follows the game's request, 0 to 1 (default 0.6): higher, the path
   * and the facing asked for are expected sooner, so sharper takes are chosen.
   */
  responsiveness?: number;
  /**
   * How far the drawn character may leave the game's place and facing to move as the take
   * does, 0 to 1 (default 0.6): 0 glues it to the game's place (the feet then slide to keep
   * up), 1 lets the take carry it up to 1.5 m and half a turn away.
   */
  naturalness?: number;
  /**
   * The pace of a turn on the spot, where the set marks its turns by pace
   * ({@link MotionTable.turns}): `'quick'` (the default: a game that turns a standing
   * character's facing itself, under a stick) or `'easy'` (an unhurried turn: a character
   * in a room, a walk sent at a stroll). The other pace is taken where the one asked has no
   * turn that covers the angle. A set that marks no turns is not touched by it.
   */
  turn?: 'quick' | 'easy';
  /**
   * Whether a start its take states as a quick turning start (`turnStart`, borne out by
   * the take: `MotionTable.starts`) is chosen by the angle asked. Default false: a set's
   * starts are chosen as they were before the set stated any. See
   * {@link MotionLayer.turnStarts}.
   */
  turnStarts?: boolean;
  /**
   * How a body in motion asked to stand comes to its stand, where the set has stops that
   * state a style (a take's `stopStyle`): `'gradual'` (the default), `'hard'`, or `'plain'`.
   * See {@link MotionLayer.stopStyle}.
   */
  stopStyle?: MotionStopStyle | 'plain';
  /**
   * Where a walk sent to a spot enters its stop: `'matched'` (the default) or `'planted'`.
   * See {@link MotionLayer.stopEntry}.
   */
  stopEntry?: 'matched' | 'planted';
  /**
   * Which feet the stop a walk sent to a spot falls back on may have down: `'any'` (the
   * default) or `'landed'`. See {@link MotionLayer.stopFoot}.
   */
  stopFoot?: 'any' | 'landed';
  /**
   * Where a body in motion goes over to another take: `'matched'` (the default) or
   * `'planted'`. See {@link MotionLayer.changeEntry}.
   */
  changeEntry?: 'matched' | 'planted';
  /**
   * Whether a take may be played other than it was performed: `'fitted'` (the default),
   * `'performed'` or `'chosen'`. See {@link MotionLayer.takesPlayed}.
   */
  takesPlayed?: 'fitted' | 'performed' | 'chosen';
  /**
   * Where a walk sent to a spot ends its stop: `'corrected'` (the default) or `'short'`.
   * See {@link MotionLayer.stopEnd}.
   */
  stopEnd?: 'corrected' | 'short';
  /**
   * How a body already running is brought round when it is sent well off its way:
   * `'steered'` (the default) or `'performed'`. See {@link MotionLayer.turnUnderWay}.
   */
  turnUnderWay?: 'steered' | 'performed';
  /** Seconds a jump's offset takes to die away. Default 0.25. */
  blendSeconds?: number;
  /** Seconds between searches. Default 0.1. */
  searchSeconds?: number;
  /**
   * Asked before every search, so a host with many characters can spread their searches
   * over its frames. `must` is true for a search that cannot wait (the body has no frame,
   * its take has run out, the frame playing no longer serves what is asked, or the request
   * changed sharply): it is made whatever the answer, and the call only lets the host count
   * it. For a search that is merely due (a tenth of a second since the last), answer false
   * to put it off to the next frame; it stays due until it is made.
   */
  mayLook?: (must: boolean) => boolean;
  /**
   * What the body stands on. `'own'` (default): the mixer's pose, which is the character's
   * own captured stance and idle; the body is eased from it into a take at the take's
   * move-off and settles back into it a quarter of a second after a stop has come to rest.
   * `'set'`: the set's own standing (the takes' stands, an idle take), never handed back.
   */
  standing?: 'set' | 'own';
  /**
   * Keep the fingers as the character's own (default true): as the rig holds them when the
   * layer is made (its captured hand pose), whatever the takes say. A take's read places
   * the fingers differently from the character's own hand pose, and nothing in standing,
   * walking or running needs them.
   */
  ownHands?: boolean;
  /**
   * The character's own pose adjustment (its package's `poseAdjust`, read by
   * `parsePoseAdjust`): laid on every pose read from a take, before the blend, so a take is
   * drawn as the character's own clips already are. The mixer's pose (the character's own
   * stand and clips, which carry it already) is never touched. Omit for none: the takes are
   * then written as stored.
   */
  poseAdjust?: PoseAdjustRecord | null;
  /**
   * Told every update where the drawn character stands against the game's place (world
   * metres along x and z, and the turn in radians): the host moves whatever holds the rig
   * and the points by it, before the layers after this one read the bones in the world.
   */
  onOffset?: (x: number, z: number, turn: number) => void;
}

/** What `update` needs from the frame. */
export interface MotionFrame {
  /** Seconds since the last update. */
  dt: number;
  /** The game's place for the character (its capsule), world metres. */
  x: number;
  z: number;
  /** The game's facing for it, radians about +Y (0 faces +Z). */
  yaw: number;
  /** The velocity the game wants (or moves it at), world metres a second. */
  vx: number;
  vz: number;
  /** Hold this yaw instead of turning toward velocity; allows backwards locomotion. */
  facing?: number;
}

/** What the layer is doing, for a debug view. */
export interface MotionDebug {
  /** The take playing (`''` when the body is the mixer's). */
  take: string;
  /** The frame within it. */
  frame: number;
  /** The same frame in the set's arrays (`table.gaits.now[at]`), or -1. */
  at: number;
  /** What the body is doing at that frame, and where the take is heading from it. */
  gait: MotionGaitName;
  toward: MotionGaitName;
  /** How much faster than it was read the take was made to play when the set was packed (1: as read). */
  retime: number;
  /** How much faster or slower its strides are played right now to meet the speed asked for. */
  rate: number;
  /**
   * The rate at which the frames playing go as the performer did: 1, or under 1 while a take
   * the set plays faster than it was performed is played at its own performed pace (a slow
   * walk). `rate / own` is how far the stride is off the performer's own rate.
   */
  own: number;
  /** How much longer or shorter its steps are made right now to meet the speed asked for (1: as performed). */
  stride: number;
  /**
   * The steady stretch the body is going round (an index into `table.gaits.stretches`), or
   * -1: see "a steady walk is one take going round" at the top of this file.
   */
  stretch: number;
  /** How many times it has gone round a stretch's loop since the layer was made (each is also counted in `jumps`). */
  loops: number;
  /** The last search's best cost. */
  cost: number;
  /** Searches and jumps since the layer was made. */
  searches: number;
  jumps: number;
  /**
   * The last jump: where the body was in the set's arrays (between two frames: a fraction;
   * -1: on no take) and the frame it went to (-1: no jump yet).
   */
  jumpFrom: number;
  jumpTo: number;
  /**
   * With {@link MotionLayer.changeEntry} `'planted'`, the changes a body in motion has made
   * since the layer was made: at the frame chosen; at another frame of its take near it;
   * either of those after the take playing went on for it; and as `'matched'` makes them,
   * for want of a frame whose feet agree.
   */
  readonly changes: Uint32Array;
  /**
   * The last change made for want of a frame whose feet agree: the take gone to (`''`: none
   * yet), how far the frame gone to had the worst foot that is down in both from where the
   * body had it (metres), and whether a foot the body stood on was in the air there (or
   * one it had in the air down).
   */
  changeMissed: string;
  changeGap: number;
  changeLifted: boolean;
  /** Milliseconds the last search took. */
  searchMs: number;
  /** The path asked for: three points (x, z) in the root's frame, then three facings (sin, cos). */
  readonly wanted: Float32Array;
  /** The same for the take playing. */
  readonly matched: Float32Array;
  /** The drawn character's root: world x, z and facing. */
  readonly root: Float32Array;
}

/**
 * A direction given to the layer from outside its search: an action (a jump, a hurdle) plays
 * a range of a take, entered and left by the same carried jumps. Everything here is neutral
 * until something sets it: a layer nobody directs behaves exactly as before.
 */
export interface MotionDirection {
  /** While true no search runs: the take plays on from where it is. A take that ends is searched from anyway. */
  hold: boolean;
  /**
   * A frame of the set (an index into its arrays) to move to at the next update, carried
   * like any jump; the body need not be moving. -1 for none. Taken once.
   */
  jumpTo: number;
  /** True: search at the next update and move to the best frame whatever plays. Taken once. */
  release: boolean;
  /** The take's clock: 1 plays as recorded, 2 twice as fast. */
  rate: number;
  /** The take's travel over the ground, scaled: over 1 the strides are longer, under 1 shorter. */
  stride: number;
  /** Extra movement of the drawn body at the next update: world metres along x and z, radians of turn. Taken once. */
  readonly shift: Float32Array;
  /** While true a jump is not carried by its speed: a plain ease from the last pose (for a comparison). */
  plain: boolean;
  /**
   * The style of the stop while a walk sent to a spot has the body
   * ({@link MotionLayer.stopStyle}'s meaning), or null: the layer's own.
   */
  stopStyle: MotionStopStyle | 'plain' | null;
  /**
   * A point for the head and the eyes to lead to, in place of the layer's own (world x and
   * z; the third number 1 while it is given, 0 for none): {@link MotionLayer.look} is then
   * this point at the head's height, said to be led to. A walk to a spot looks at the spot;
   * a turn on the spot, at where it will face.
   */
  readonly lookTo: Float32Array;
}

/** A character moved by matching whole takes. */
export interface MotionLayer {
  /** The switch: off, the layer writes nothing. */
  on: boolean;
  /** 1 lets the layer work; 0 shuts it at once (a physics body reacting to a hit). */
  gate: number;
  /** See {@link MotionLayerOptions.responsiveness}. */
  responsiveness: number;
  /** See {@link MotionLayerOptions.naturalness}. */
  naturalness: number;
  /** See {@link MotionLayerOptions.turn}. */
  turn: 'quick' | 'easy';
  /**
   * Where a marked turn on the spot is entered. `'whole'` (the default): at its first frame,
   * the performer's wind-up and all. `'turning'`: where its turning begins, a tenth of a
   * second before the take turns the body faster than 60 degrees a second (or, an
   * unhurried turn, before it has turned it 5 degrees), the inertial
   * blend covering what is left out: for a body that must be off at once (a walk sent to a
   * spot sets it for a turn before a run, or a quick arrival, and sets it back).
   */
  turnEntry: 'whole' | 'turning';
  /**
   * Whether the quick turning starts a set states are chosen by the angle asked. Off (the
   * default), nothing is chosen by them. On: a standing body asked a velocity well off its
   * facing enters the stated start whose turn serves the way (made a little smaller or
   * larger, up to 15 degrees left to be steered) and is left on it until its turn is made;
   * a walk sent to a spot counts such a start for an angle up to 15 degrees beyond what its
   * own turn makes, and of two starts that have the body travelling as soon takes the one
   * whose own turn is nearer the angle. A set that states none is not touched by it.
   */
  turnStarts: boolean;
  /**
   * How a body in motion asked to stand comes to its stand: `'gradual'` (the default: it
   * slows and stands upright), `'hard'` (it brakes), or `'plain'`. A set says which of its
   * takes are stops of a style (a take's `stopStyle`: such a take is that stop and nothing
   * else). A running body asked to stand is answered ONLY by the stops of the style asked,
   * whatever its pace, where the set has one for a run; where it has none (a set that states
   * no style, a walk's stop, a sprint's stop on the shared set) and for `'plain'`, it is
   * answered by the takes that state no style, exactly as the set answers without its
   * styled stops. A stop of a style is played to its own stand before the body is handed
   * back to its stance. Read when the stop is chosen: a stop under way is played on. A walk
   * sent to a spot states its own meanwhile (`direction.stopStyle`).
   */
  stopStyle: MotionStopStyle | 'plain';
  /**
   * Where a WALK sent to a spot enters its stop. `'matched'` (the default): at the frame the
   * body is carried into best the moment that stop's travel is what is left, whatever foot
   * the walk is on: a foot the walk has planted may be a hand's length from where the stop's
   * frame has it against the body, and travels that far over the floor as the take changes.
   * `'planted'`: the stop is looked for a stride ahead and waited for, and entered at a
   * frame where the same feet are down as in the walk and each planted foot is where the
   * walk has it against the body (within 3 cm), and which leaves a later hold of the feet a
   * foot to place: no foot is down that stays down until the stand, and a foot in its last
   * time in the air has a fifth of a second of it left. The walk's own steps until then are
   * made up to a tenth longer or shorter, so the stop's own are nearer as performed, and a
   * stop whose own planted feet travel more than 12 cm by the take itself is not entered
   * so. Such a stop is a step longer than the one `'matched'` takes: it begins earlier and
   * the body stands a little later. Where no such frame ends on the spot: the frame that
   * leaves a foot to place whose planted foot is nearest; then one that passes the spot by
   * no more than 15 cm; only where the set has none of these for the way left, as
   * `'matched'`. A run's stop, a stick let go and a walk of one take from stand to stand
   * are not touched by it. Read while the walk looks for its stop.
   */
  stopEntry: 'matched' | 'planted';
  /**
   * Which feet the stop a walk sent to a spot FALLS BACK ON may have down. A walk takes the
   * stop the layer's search finds the moment that stop's travel is what is left; when that
   * stop has become too long for what is left it takes, of the stops that still end on the
   * spot, the one the body is carried into best (and a quick arrival at a run always
   * chooses so). `'any'` (the default): whatever foot the body is on, as before; the frame
   * may have down a foot the body has in the air. `'landed'`: never such a frame. A foot is
   * in the air when the take playing has it up at its frame, does not set it down within a
   * fifth of a second, and has its ankle more than 3 cm higher over the floor than the
   * stop's frame has it (the take's own reading: the drawn foot is not asked, so a body
   * still blending from another take is not covered). While only such frames end on the
   * spot the walk goes on, for half a second in one walk at the most; then its stop is left
   * to the layer's own search from where the body is, and the plan says `limited`. The stop
   * the search itself finds is not touched by it. Read while the walk looks for its stop.
   */
  stopFoot: 'any' | 'landed';
  /**
   * Where a body IN MOTION goes over to another take, or to another place of its own: a
   * walk to another walk, into a curve or a turn, into a stop or a small step, and a run
   * the same; whether the layer's search chose the frame or an action named it
   * (`direction.jumpTo`). `'matched'` (the default): at the frame chosen, the moment it is
   * chosen, whatever foot the body stands on: that foot may be a hand's length or more from
   * where the frame has it against the body, or in the air there, and travels that far over
   * the floor as the take changes (a hold of the feet hides it for a moment and lets it go
   * as a glide). `'planted'`: only at a frame where the same feet are down as in the frame
   * playing and each is within 3 cm of where the frame playing has it against the body (the
   * takes' own reading of the feet, as `stopEntry` reads them: the drawn foot is not asked).
   * When the frame chosen is not such a one: the nearest frame of its take within half a
   * second of it that is, and that still makes the turn asked (the turn that take makes by
   * itself from there is no more than 10 degrees further from the turn asked than the
   * chosen frame's). When there is none, a WALK that is asked to go on or round (not to
   * stop) goes on in the take playing, and the change is tried again at every update with
   * whatever frame is then chosen, for one stride at the most (until 0.15 s after its
   * second footfall, and never longer than 1.5 s): it turns that much later and further
   * on. When none has agreed by then, or the take playing is at its end, or the body runs,
   * or the frame heads for a stand (a stop begun a stride late stands a stride past where
   * it was asked; a run's stride is two metres and more): the change is made as `'matched'`
   * makes it, and counted with the take's name and the foot's gap (`debug.changes`,
   * `debug.changeMissed`, `debug.changeGap`), so the takes a set lacks can be named. A WALK
   * SENT TO A SPOT looks for its stop a stride ahead instead, as `stopEntry` `'planted'`
   * does, and enters it at its footfall. No step is made longer or shorter for it and no
   * take is retimed: only WHEN the take changes, and at which of its frames. While a
   * change waits a search is made at every update. Not touched: a body that stands (a
   * move-off, a turn on the spot), the loop of a steady stretch going round, a run entered
   * under way (`enterRun`), a performance (`play`). Read at every change.
   */
  changeEntry: 'matched' | 'planted';
  /**
   * Whether a take may be played other than it was performed. `'fitted'` (the default): as
   * ever, a stride's steps are made longer or shorter and its clock slower or faster for
   * the pace asked, the walk makes a stop's and a near spot's steps longer or shorter to
   * end on the spot, and a turn is made larger or smaller for the angle asked. `'performed'`
   * (a TRIAL, off unless told): none of that reaches a take. Every step is as long as the
   * performer's, every take goes at the performer's clock and every turn turns what the
   * performer turned; the pace asked, the spot and the angle are met only by which take is
   * played and when it is begun, and what that leaves stays: the body goes at the nearest
   * performed pace and stands where the stop's own steps end. `'chosen'` (a TRIAL): the
   * same, and the walk makes its choices for it: a stop is begun at the moment its own
   * travel ends nearest the spot, and a stop entered on the planted foot is chosen with
   * the walk's steps as performed. An action's own scales are left as they are.
   */
  takesPlayed: 'fitted' | 'performed' | 'chosen';
  /**
   * Where a walk sent to a spot ends its stop. `'corrected'` (the default): as ever, the
   * stop the body is carried into best is taken while its steps can be made to end on the
   * spot, and when it stands more than 15 cm off, one more step of the set puts it right
   * (ahead, back or to a side). `'short'` (off unless a game states it): no step is taken
   * after the stop, the body stays where its stop leaves it; and with takes played as
   * performed (`takesPlayed` other than `'fitted'`) the stop is begun where its own travel,
   * as performed, ends at the spot or short of it (5 cm past counts as at it): a stop that
   * would carry the body past the spot is left for one that does not, and of those the one
   * that ends nearest weighs most. Nothing is made longer, shorter, quicker or slower for
   * it: only which stop is taken and when it is begun. What is left is how far short of the
   * spot the nearest such stop ends. Read by the walk at every update.
   */
  stopEnd: 'corrected' | 'short';
  /**
   * How a body already running is brought round when a walk sends it to a spot well off its
   * way. `'steered'` (the default): as ever, the game's facing is steered to the spot and
   * the drawn body follows it. `'performed'` (off unless a game states it): when the set
   * holds a take that states a turn under way at a run to that side
   * ({@link MotionTakeSource.turnUnderWay}) and the spot lies between about 25 degrees off
   * his way and the angle from which the set's turning takes already answer (about 80),
   * the walk enters that take at a landing of the foot it begins on, where the planted foot
   * agrees (within 3 cm against the body, within a stride; never part-way into it), plays
   * it as performed, turns the game's facing only as the take turns the body, and leaves it
   * for the run at the last landing from which it does not carry him past the way to the
   * spot (by more than 5 degrees; what is still to turn then is steered). Nothing
   * is made longer, shorter, quicker or slower for it. When it cannot be entered (no such
   * take to that side, no agreeing landing within a stride, no room for its arc and the
   * stop after it) the run is steered as ever and the plan says `limited`. Read by the
   * walk when it is sent.
   */
  turnUnderWay: 'steered' | 'performed';
  /** Whether a take has the body this frame. */
  readonly engaged: boolean;
  /**
   * Whether the layer has made an update since it was made, reset or shut (`on`, `gate`).
   * Until it has, it knows no facing of the body's: at its first update it takes the game's
   * facing as the body's own. A game that turns its facing far in the very frame the layer
   * begins has the body drawn turned with it; a walk sent to a spot waits for this before
   * it turns the game's facing for a turn on the spot.
   */
  readonly begun: boolean;
  /**
   * Where the drawn character stands against the game's place: x, z (world metres) and the
   * turn (radians about +Y). The host applies it to whatever holds the rig and the points.
   */
  readonly offset: Float32Array;
  /**
   * How the body moves this frame: world metres a second along x and z, and its turn in
   * radians a second: the take's own travel AND the pull that draws the body back toward
   * the game's place and facing. What the feet's layer reads as the body's speed. A game
   * that lets the take carry its walker moves the walker by {@link MotionLayer.carried},
   * not by this: a place moved by the pull toward itself moves away from the body as fast
   * as the body comes, so a distance between the two never closes and carries the place on
   * for as long as it lasts (a standing character glides).
   */
  readonly velocity: Float32Array;
  /**
   * The take's own share of {@link MotionLayer.velocity}: how the take playing moves and
   * turns the body this frame, before the body is drawn back toward the game's place and
   * facing. A game that moves its walker by this (instead of by its own speed) lets the
   * take carry the character: nothing slides, a start or a stop takes the time the
   * performer took, and the body is drawn back to the walker wherever the game could not
   * move it as far as it was carried. A game that steers its walker itself adds its own
   * turn to THIS turn (to the whole `velocity` it would add the layer's answer to its own
   * steering, and turn twice).
   */
  readonly carried: Float32Array;
  /** Per foot (left, right), 1 while the take playing says it is down. */
  readonly contacts: Float32Array;
  /**
   * Where the body is about to go: a world point (x, y, z) some metres along the way asked
   * for, at the head's height, and in the fourth number 1 while the head and the eyes
   * should lead there (from the moment a standing body is asked to go, and whenever the
   * way asked for is well off the way it faces), else 0. An animator with a life layer
   * looks there unless the game has named something to look at.
   */
  readonly look: Float32Array;
  /** The speed of the take playing, metres a second. */
  readonly speed: number;
  /**
   * The pace a stop's style is chosen by ({@link MotionLayer.stopStyle}), metres a second: a
   * run's STEADY pace, the same at every moment of its stride. While the body goes round a
   * steady stretch of its set and has played a whole stride of it: the pace that stride is
   * played at (the stretch's own pace, by the rate and the length of step the layer plays it
   * with: the speed asked, as far as the stride has been eased to it). Until then (a body
   * still moving off, or just come onto the stretch from another pace: what a jump carried
   * of its speed has not died away), and in any take that is no steady stretch: the body's
   * own speed at this instant. The speed at the instant rises and falls through every
   * stride (by 5 to 13 percent on the shared set's runs): read alone, one steady run near a
   * style's lowest pace was stopped by the style at some moments of its stride and by the
   * takes that state none at others. A walk sent to a spot reads the same number.
   */
  readonly steadyPace: number;
  /**
   * What the speed asked for came to on this set: the gait it is moved in, the speed given,
   * and whether the set does not cover the speed asked (`limited`: the character then moves
   * at `given`, the nearest speed its takes cover; a game that needs it faster needs takes
   * that are).
   */
  readonly pace: Readonly<MotionPace>;
  /**
   * How long the take's steps are made: its travel over the ground times this (1: as
   * performed; with what a steady stride's steps are made to meet the speed asked, kept
   * between 0.7 and 1.35). Only the length of a step changes, never its timing, and with
   * the feet's layer on a planted foot still stands still: what a walk sent to a spot
   * lands its last step with.
   */
  stride: number;
  /** The same for the take's turning: its turn times this (kept between 0.5 and 1.6). */
  turnScale: number;
  /** Whether a performance asked for with {@link MotionLayer.play} is being played through. */
  readonly performing: boolean;
  /** What the body stands on: see {@link MotionLayerOptions.standing}. */
  readonly standing: 'own' | 'set';
  /**
   * If the body were asked to stand now: how far the stop the layer would choose still
   * travels before it stands, metres (-1 when the set has no stop for it). Nothing is
   * changed by asking. What a walk sent to a spot begins its stop by.
   *
   * @param frame The game's place and facing (its velocity is not read).
   */
  stopTravel(frame: MotionFrame): number;
  /**
   * The stop {@link MotionLayer.stopTravel} last found: its frame in the set's arrays (-1:
   * none) and how well the body would be carried into it (the search's cost). A walk sent
   * to a spot takes the body to that very frame when its travel is what is left, so the
   * stop it measured is the stop it walks.
   */
  readonly stop: Readonly<MotionMatch>;
  /**
   * The request {@link MotionLayer.stopTravel} last made, as the set's table scales it: what
   * `motionCost` compares a frame with. Good until the layer's next update.
   */
  readonly stopQuery: Float32Array;
  /** The set in force. */
  readonly table: MotionTable;
  /** The frame playing, as an index into the set's arrays (between two frames: a fraction), or -1. */
  readonly cursor: number;
  /** What an action asks of the layer: see {@link MotionDirection}. */
  readonly direction: MotionDirection;
  readonly debug: MotionDebug;
  /**
   * Play a take through as one performance: the body is carried to the frame at once
   * (eased, as into a move-off) and the take plays on undisturbed, whatever is asked
   * meanwhile, until it stands again after having moved (or ends). Then the layer goes back
   * to matching, and `stride` and `turnScale` go back to 1. For a move the game has chosen
   * whole: a few steps to a spot, a turn on the spot.
   *
   * @param frame The frame to start at, in the set's arrays (a stand's frame, usually).
   */
  play(frame: number): void;
  /**
   * Start in the set's steady run, in step and at speed: for a body that comes RUNNING out
   * of something else that had it (a get-up's take that ends in a run). At the next update
   * the layer is on the steady stretch of the gait asked for then (a run or faster; when a
   * walk or nothing is asked then: the run that covers `speed`, or on a set without one the
   * steady stride of the gait asked), at the place of its stride
   * from which `foot` comes down `ahead` seconds later, its strides played for `speed` at
   * first and eased to the speed asked as ever. Nothing is carried from the pose the bones
   * hold (no move-off, no blend from a stand): the caller cross-fades what it drew over the
   * run. Forgotten when the layer is shut at the next update, or the set has no steady
   * stretch with a loop for that gait (the body then moves off as from a stand).
   *
   * @param foot The foot that comes down next: 0 the left, 1 the right.
   * @param ahead Seconds until it does.
   * @param speed Metres a second the body travels now.
   */
  enterRun(foot: number, ahead: number, speed: number): void;
  /**
   * Another set (a table read on this rig): the body moves over to it by an inertial blend.
   * When the new set holds the very take that is playing (the rest of a set that came in
   * parts), the body plays on from the same frame of it.
   *
   * @param table The table.
   */
  setTable(table: MotionTable): void;
  /** Take last frame's writing off the bones the mixer did not write since. Before the mixer. */
  restore(): void;
  /**
   * Match, play and write the pose. After the mixer, before the life and the feet.
   *
   * @param frame The game's place, facing and wanted velocity.
   */
  update(frame: MotionFrame): void;
  /** Forget everything at once (a teleport): the body is the mixer's, the offset zero. */
  reset(): void;
}

/** Faster than this the game wants the character to move. */
const MOVE_MPS = 0.15;
/**
 * A playhead within this much of a whole frame is on that frame, frames: a take played at
 * its own rate has it there to a few billionths, a hair over or under, and whether a take
 * is at its end (so the stand's search begins) went one update either way by that hair.
 */
const FRAME_ROOM = 1e-6;
/** A take slower than this has come to rest. */
const REST_MPS = 0.25;
/** A facing asked for this far from the drawn one turns the character on the spot. */
const TURN_FROM = (35 * Math.PI) / 180;
/** Seconds at rest before the body goes back to the mixer's. */
const REST_S = 0.25;
/** A request that changes by this much (m/s, radians) is searched at once. */
const SHARP_MPS = 1;
const SHARP_RAD = (40 * Math.PI) / 180;
/** A body that stands lands only on a frame slower than this: a take's own move-off. */
const ENTRY_MPS = 0.6;
/** A body moving off from standing eases into the take this much longer than a jump's blend. */
const ENTRY_EASE = 1.6;
/** Seconds after its last standing frame a take entered is left to play its first step. */
const ENTRY_COMMIT_S = 0.9;
/**
 * What the place of a take's standing feet counts in the choice of a move-off for a body
 * asked to go straight ahead (see `entryAhead`): the whole body is eased from its own
 * stance into the take over the move-off anyway, so whose standing feet happen to be
 * nearest its own says little, and where the take goes says most.
 */
const ENTRY_FEET = 0.5;
/** A better frame must beat the one playing by this share to be jumped to. */
const KEEP = 0.7;
/** A request turning less than this is one to keep going as it is. */
const STEADY_TURN = (25 * Math.PI) / 180;
/**
 * A body is under way, and may move over to a steady stretch, once it goes this share of
 * the speed given. A sprint's is higher: its drive-off takes two to three seconds to get
 * from a stand to over 6 m/s, and a body moved over to the steady sprint at six tenths of
 * that (under 4 m/s) would be at full speed within a few frames, with the drive-off's last
 * second and a half never played.
 */
const UNDER_WAY = 0.6;
const UNDER_WAY_SPRINT = 0.9;
/** `unsteady` of a frame with a second and a half of steady going left (of four). */
const STEADY_SHORT = (1 - 1.5 / 4) ** 2;
/**
 * The same for a body that stands: a long stand is worth a larger change of pose than a
 * better stride is (standing feet stay where they are; and a stand of under a second,
 * entered again and again, is a twitch).
 */
const REST_COST = 8;
/** What a frame with no steady going left costs a body asked to keep going (a match's cost is 1 to 3). */
const STEADY_COST = 2;
/** The head and the eyes lead when the way asked for is this far off the way the body faces. */
const LEAD_TURN = (20 * Math.PI) / 180;
/** Seconds the head and the eyes lead after a standing body is asked to go. */
const LEAD_S = 0.8;
/** How far along the way asked for the look's point is, metres. */
const LEAD_M = 4;
/** A hand's fingers, by the joints' names. */
const FINGERS = /Thumb|Index|Middle|Ring|Pinky/;
/** A turn asked for beyond this keeps the side it began on (right round is either way). */
const ROUND = (150 * Math.PI) / 180;
/**
 * The game's facing this far from the body's (and short of right round) says which way round
 * the game is turning it: a turn right round goes that way.
 */
const SIDE_FROM = (10 * Math.PI) / 180;
/** Seconds of the take playing looked along for the turn it still makes by itself. */
const TURN_AHEAD_S = 2.5;
/**
 * The game's facing nearer the body's than `OWN_TURN_FROM` is pulled to as it always was;
 * from `OWN_TURN_WHOLE` apart, the turn the take playing still makes by itself is left to
 * the take, and the pull closes only the rest (eased between the two).
 */
const OWN_TURN_FROM = (15 * Math.PI) / 180;
const OWN_TURN_WHOLE = (35 * Math.PI) / 180;
/**
 * A take with less than `OWN_TURN_LEAST` of its own turn still to come has made its turn (the
 * pull is whole again); with twice that or more, it is turning the body itself.
 */
const OWN_TURN_LEAST = (10 * Math.PI) / 180;
/**
 * While a take turns the body itself, the pull closes what the take will leave, and in a
 * frame no more than this share of what the take itself turns the body that frame: a turn
 * the take covers only half of is not made twice as fast by the pull, and a body whose take
 * still stands before its turn is not turned under its feet.
 */
const OWN_TURN_TOP_UP = 0.25;
/** A take turning the body faster than this (radians a second) is in a turn of its own. */
const TURNING = (20 * Math.PI) / 180;
/**
 * A marked turn on the spot is made for the angle asked by turning the body this much less
 * or more than the take does, at the very most.
 */
const SPOT_LEAST = 0.3;
const SPOT_MOST = 1.6;
/**
 * The same with every take played as performed ({@link MotionLayer.takesPlayed}): a turn
 * on the spot is played only for an angle of at least this share of its own, so the body
 * ends nearer the way asked than it began; the rest is the walk's first steps'.
 */
const SPOT_PERFORMED_LEAST = 0.6;
/**
 * A marked turn covers an angle when it makes it turned this near its own: a turn squeezed
 * or stretched further (a half turn's pivot made into a quarter) is taken only when no turn
 * of either pace covers the angle, and one squeezed to under `SPOT_FAR` of itself only
 * when nothing else goes that way round.
 */
const SPOT_NEAR = 0.75;
const SPOT_FAR = 0.5;
/** How fast that scale may change, a second (the angle asked can grow while the body turns). */
const SPOT_RATE = 2;
/**
 * A body that has turned less than this in a marked turn has not begun it (it stands in the
 * turn's own lead-in): another turn is taken instead when the angle asked has outgrown it.
 */
const SPOT_BEGUN = (8 * Math.PI) / 180;
/**
 * A standing body whose game is still turning its facing waits this long, at most, for the
 * facing to come to rest before its marked turn is chosen: one turn for the whole angle,
 * not one for the first of it and another for the rest.
 */
const SPOT_WAIT_S = 0.4;
/**
 * A marked turn entered where its turning begins ({@link MotionLayer.turnEntry}) is entered
 * `SPOT_ENTRY_LEAD_S` before the take first turns the body faster than `SPOT_ENTRY_RATE`
 * (radians a second), or has turned it `SPOT_ENTRY_TURNED` (radians) in all, whichever
 * comes first: before that the performer stands, shifting weight. (The second is for an
 * unhurried turn, which never turns the body that fast: none of its turning is left out.)
 */
const SPOT_ENTRY_RATE = (60 * Math.PI) / 180;
const SPOT_ENTRY_TURNED = (5 * Math.PI) / 180;
const SPOT_ENTRY_LEAD_S = 0.1;
/** Seconds a body goes on in its take before a search is made again for a frame behind it. */
const STAY_S = 0.1;
/**
 * A change of take entered on the planted feet (`MotionLayer.changeEntry` `'planted'`): how
 * far a planted foot may be from where the frame gone to has it against the body, metres;
 * how far either side of the frame chosen another frame of its take is looked for, seconds;
 * how much further from the turn asked that frame's own turn may be than the chosen
 * frame's, radians; and how long the take playing goes on for want of one: until this long
 * after its second footfall (one stride), and never longer than `CHANGE_WAIT_MOST_S`.
 */
const CHANGE_AGREE_M = 0.03;
const CHANGE_NEAR_S = 0.5;
const CHANGE_TURN_SLACK = (10 * Math.PI) / 180;
const CHANGE_AFTER_S = 0.15;
const CHANGE_WAIT_MOST_S = 1.5;
/**
 * What a stop costs for every metre (squared) its take still travels beyond the distance
 * asked before it stands: a body asked to stand is answered by a take that comes to a stand,
 * the sooner the better, not by the slow-down that happens to pass nearest in the next
 * second (a match's cost is 1 to 3; a metre too far costs as much as two fallbacks).
 */
const STOP_FAR = 4;
/** A take that never stands again counts as a stop this many metres beyond what is asked. */
const STOP_NEVER = 6;
/**
 * A stop that states a style answers a range of the run's paces, and was performed at one.
 * It is entered played at the body's own pace (the take's clock: its steps and its travel
 * together, so a planted foot stays planted). A body that comes FASTER: up to this much
 * faster than performed, easing to the performer's own time as a stride's rate always
 * does; what the rate does not reach is carried like any difference of speed at a jump. A
 * body that comes SLOWER (down to `MOTION_STOP_RATE_LEAST`): the take is held at the
 * body's pace until its own brake has slowed it to that pace, so a body asked to stand is
 * never sped up first.
 */
const STOP_RATE_MOST = 1.25;
/**
 * A body asked to keep going as it is goes round a steady stretch only when the take
 * itself turns the body less than this over it, radians a second (a walk round a curve is
 * not a walk ahead).
 */
const STRETCH_TURN = (10 * Math.PI) / 180;
/**
 * And a stretch whose take turns the body more than this over it, radians a second, is a
 * CURVE: it serves a body asked to go straight only when no straighter stretch reaches the
 * speed within what a stride may be made (its steps' length and its rate at their limits).
 * A walk "straight ahead" as performed turns 3 to 5 degrees a second; a walk round a gentle
 * curve 9. Going round a curve take with its turning left out leaves the lean and the
 * crossing steps of the curve on a body that goes straight.
 */
const STRETCH_STRAIGHT = (6 * Math.PI) / 180;
/**
 * A body asked to bear the way a curve bears may go round it all the same: the way asked
 * this far or more off the body's own, on the curve's side (a game steering its walker
 * round a bend keeps the way asked a little ahead of the body: 10 degrees ahead at 20
 * degrees a second on the lessons page).
 */
const STRETCH_BEARING = (6 * Math.PI) / 180;
/**
 * What a steady stretch costs a body asked to keep going at a speed (see `stretchCost`):
 * the share its stride would be played faster or slower counts whole, the share its steps
 * would be made longer or shorter counts `STRETCH_STRIDE` of that, what it still falls
 * short of the speed `STRETCH_MISS` times; a stretch of a take the set marks as a fallback
 * costs `STRETCH_FALLBACK` more (as much as a stride played a tenth off its own rate), and
 * a short loop up to `STRETCH_SHORT` more (the square of what it lacks of `STRETCH_LONG_S`).
 *
 * A stretch of a take the set plays faster than it was performed can also be played AS
 * PERFORMED (`MotionStretch.performed`), and is then costed from its performed pace. Played
 * so, it is no fallback where no main take reaches the speed at its own rate (the slow
 * band: its own), and is one wherever a main take does. What tells two slow takes apart is
 * how far the steps a minute would be from a walker's own at that speed: `STRETCH_CADENCE`
 * times that share (a walker slowing down takes shorter steps AND fewer of them, in
 * proportion: steps a minute go as the square root of the speed, read off the gait's main
 * steady take).
 */
const STRETCH_STRIDE = 0.15;
const STRETCH_MISS = 4;
const STRETCH_FALLBACK = 0.1;
const STRETCH_SHORT = 0.4;
const STRETCH_LONG_S = 4;
const STRETCH_CADENCE = 0.5;
/**
 * Another stretch must cost this much less than the one the body is going round to be moved
 * to: `STRETCH_KEEP` when the one it is on has to be played off its own rate to meet the
 * speed, `STRETCH_KEEP_NATURAL` while it meets it at its own rate (so a speed that changes
 * little by little is followed by the steps' length, on one take, and the body moves over
 * only when that take would have to be slowed or hurried, or is a fallback and one that is
 * not does as well).
 */
const STRETCH_KEEP = 0.02;
const STRETCH_KEEP_NATURAL = 0.08;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * Put a character under a motion set.
 *
 * @param options See {@link MotionLayerOptions}.
 * @returns The layer; set `on` to let it work.
 *
 * @example
 * ```ts
 * import { buildMotionTable, createMotionLayer, parseMotionSet } from 'gameable/animation';
 *
 * const table = buildMotionTable(parseMotionSet(json), rigRoot);
 * const motion = createMotionLayer({ root: rigRoot, table });
 * motion.on = true;
 * // every frame, after the mixer:
 * motion.restore();
 * motion.update({ dt, x: capsule.x, z: capsule.z, yaw: capsuleYaw, vx: wanted.x, vz: wanted.z });
 * holder.position.x += motion.offset[0];
 * ```
 */
export function createMotionLayer(options: MotionLayerOptions): MotionLayer {
  const root = options.root;
  let table = options.table;
  let data = table.data;
  const blendSeconds = options.blendSeconds ?? 0.25;
  const searchSeconds = options.searchSeconds ?? 0.1;
  const standOnSet = options.standing === 'set';
  const ownHands = options.ownHands ?? true;
  const headBone = root.getObjectByName('Head') ?? null;
  /** The decay of a jump's offsets: set at each jump from how far the pose is carried. */
  let decayY = halflifeToY(blendSeconds * 0.4);

  // ---- the bones, in the set's joint order
  let J = data.joints.length;
  let bones: (Object3D | null)[] = [];
  let hipsJ = -1;
  /** The set's frames in which a take is on its way to a stand (it moves, and serves a body asked to stand). */
  let stops = new Int32Array(0);
  /**
   * What a SPRINTING body asked to stand is answered with beside a plain stop: the sprint's
   * own stop where the set has one, else a run's.
   */
  let sprintStop: number = MOTION_SERVES.stopRun;
  /**
   * Per stop style's code (`MOTION_STOP_STYLES`): the frames of the takes that state it at
   * which a running body asked to stand in that style may enter them (a run slowing to a
   * stand). Empty: the set has no such stop for a run.
   */
  let styledStops: Int32Array[] = [];
  /**
   * Per stand of the set that a take leaves into a sprint: the pace its move-off gets to,
   * metres a second (0 for any other stand). See `sprintStart`.
   */
  let startPace = new Float32Array(0);
  /**
   * `frames`: 1 in a sprint's drive-off: from the stand a take leaves into a sprint to its
   * first steady frame. A drive-off is played through (see `update`).
   */
  let driveOff = new Uint8Array(0);
  /** The character's own pose adjustment on the set's joints, or null when it has none. */
  let adjust: BoundPoseAdjust | null = null;
  /**
   * The fixed turns that lay a take's feet on her own stand's sole, when the table has them
   * (`MotionTableOptions.feet: 'own'`); null otherwise: a take's feet are played as performed.
   */
  let ownFeet: MotionTableFeet | null = null;
  /** With them: each foot's turn turned back (x y z w, left then right), for its toe joint. */
  const feetBack = new Float32Array(8);
  const feetTmp = new Float32Array(4);
  /**
   * Find the set's joints on the rig.
   */
  function bind(): void {
    J = data.joints.length;
    bones = data.joints.map((name) => root.getObjectByName(name) ?? null);
    hipsJ = table.hipsJoint;
    ownFeet = table.feet ?? null;
    if (ownFeet !== null)
      for (let k = 0; k < 2; k++) {
        feetBack[k * 4] = -ownFeet.turns[k * 8];
        feetBack[k * 4 + 1] = -ownFeet.turns[k * 8 + 1];
        feetBack[k * 4 + 2] = -ownFeet.turns[k * 8 + 2];
        feetBack[k * 4 + 3] = ownFeet.turns[k * 8 + 3];
      }
    // (the frames a moving body asked to stand may be answered with: read once per table)
    const stopping = MOTION_SERVES.stand | MOTION_SERVES.stopRun | MOTION_SERVES.stopSprint;
    let n = 0;
    sprintStop = MOTION_SERVES.stopRun;
    for (let f = 0; f < data.frames; f++) {
      if ((table.gaits.serves[f] & stopping) !== 0 && table.gaits.now[f] !== GAIT_STAND) n += 1;
      if ((table.gaits.serves[f] & MOTION_SERVES.stopSprint) !== 0)
        sprintStop = MOTION_SERVES.stopSprint;
    }
    stops = new Int32Array(n);
    n = 0;
    for (let f = 0; f < data.frames; f++)
      if ((table.gaits.serves[f] & stopping) !== 0 && table.gaits.now[f] !== GAIT_STAND)
        stops[n++] = f;
    // (and the same of the takes that state a stop style, per style: a run's stops)
    styledStops = MOTION_STOP_STYLES.map((_, code) => {
      const list: number[] = [];
      if (code > 0)
        for (let f = 0; f < data.frames; f++)
          if (table.stopStyle[f] === code && (table.gaits.serves[f] & MOTION_SERVES.stopRun) !== 0)
            list.push(f);
      return Int32Array.from(list);
    });
    // (the pace each start into a sprint gets to: its take's first steady stretch after the
    // stand, or without one the fastest the take goes from there)
    const stands = table.gaits.stands;
    startPace = new Float32Array(stands.length);
    driveOff = new Uint8Array(table.gaits.sprints ? data.frames : 0);
    for (let i = 0; i < stands.length; i++) {
      const stand = stands[i];
      if (stand.leaves !== GAIT_SPRINT) continue;
      const last = data.takes[stand.take].last;
      let pace = 0;
      for (let f = stand.last + 1; f <= last && table.gaits.now[f] !== GAIT_STAND; f++) {
        const within = table.gaits.stretchOf[f];
        if (within >= 0) {
          pace = table.gaits.stretches[within].pace;
          break;
        }
        pace = Math.max(pace, table.gaits.pace[f]);
        driveOff[f] = 1;
      }
      startPace[i] = pace;
    }
    adjust = null;
    if (options.poseAdjust !== undefined && options.poseAdjust !== null) {
      const bound = bindPoseAdjust(options.poseAdjust, data.joints, data.joints[hipsJ]);
      const moved = bound.hipsMove[0] !== 0 || bound.hipsMove[1] !== 0 || bound.hipsMove[2] !== 0;
      if (bound.count > 0 || moved) adjust = bound;
    }
  }
  bind();
  const capacity = Math.max(J, 128);
  /** Per joint: 1 for a finger kept as the rig holds it now, and that pose. */
  const finger = new Uint8Array(capacity);
  const ownR = new Float32Array(capacity * 4);
  /**
   * Note the fingers as the rig holds them (its own hand pose).
   */
  function noteHands(): void {
    finger.fill(0);
    if (!ownHands) return;
    for (let j = 0; j < J; j++) {
      const b = bones[j];
      if (b === null || !FINGERS.test(data.joints[j])) continue;
      finger[j] = 1;
      ownR[j * 4] = b.quaternion.x;
      ownR[j * 4 + 1] = b.quaternion.y;
      ownR[j * 4 + 2] = b.quaternion.z;
      ownR[j * 4 + 3] = b.quaternion.w;
    }
  }
  noteHands();

  // ---- per joint
  const srcR = new Float32Array(capacity * 4);
  const outR = new Float32Array(capacity * 4);
  const prevR = new Float32Array(capacity * 4);
  const prev2R = new Float32Array(capacity * 4);
  const offR = new Float32Array(capacity * 3);
  const velR = new Float32Array(capacity * 3);
  const baseR = new Float64Array(capacity * 4);
  const written = new Uint8Array(capacity);
  /**
   * Per joint: 1 while nothing is carried on it (its offset and its offset's speed are
   * exactly zero): its pose is then the source's own, and none of the decay is worked out
   * for it. With the fingers kept as the character's own, that is most of the joints.
   */
  const calm = new Uint8Array(capacity).fill(1);
  const srcP = new Float32Array(3);
  const outP = new Float32Array(3);
  const prevP = new Float32Array(3);
  const prev2P = new Float32Array(3);
  const offP = new Float32Array(3);
  const velP = new Float32Array(3);
  const baseP = new Float64Array(3);
  let hipsWritten = false;
  const tmp3 = new Float32Array(6);

  // ---- the state
  let started = false;
  let engaged = false;
  /** The frame playing (a float into the set's arrays), or -1. */
  let cursor = -1;
  const held = { at: -1, stretch: -1, rate: 1 };
  let wasHeld = false;
  let rootX = 0;
  let rootZ = 0;
  let rootYaw = 0;
  let restFor = 0;
  let sinceSearch = 0;
  /** Seconds since the body went back to the mixer's: its offsets are written this long. */
  let sinceRelease = Infinity;
  let havePrev = false;
  let prevDt = 1 / 60;
  /** What was asked at the last search: the way (a facing) and the speed it was searched at. */
  let lastWay = 0;
  let lastSpeed = 0;
  let playingSpeed = 0;
  /** The side a turn right round goes: +1, -1, or 0 when none is under way. */
  let roundSide = 0;
  /** The way round the game's facing is turning the body: +1, -1, or 0 when it does not say. */
  let gameSide = 0;
  /**
   * Whether the side of the turn right round under way was chosen for its take (the set
   * makes that turn one way round only): the game's facing going the other way round does
   * not change it.
   */
  let roundHeld = false;
  /**
   * How far the take playing still turns the body by itself: to the left, to the right
   * (radians), and how long it takes to there each way (seconds).
   */
  const turnAhead = new Float32Array(4);
  /**
   * The body's own speed carried over a jump: what the root's speed (world x, z, metres a
   * second) and turn (radians a second) were before it, less the new frame's, dying away.
   */
  let carryVx = 0;
  let carryVz = 0;
  let carryTurn = 0;
  /** The root's speed and turn last frame, as the take (and what was carried) moved it. */
  let lastVelX = 0;
  let lastVelZ = 0;
  let lastTurn = 0;
  /** What the speed asked for comes to, and the gait served last (a walk stays a walk in an overlap). */
  const pace: MotionPace = { gait: GAIT_STAND, asked: 0, given: 0, limited: false };
  let served = GAIT_STAND;
  /** How much faster or slower the strides are played, eased. */
  let rate = 1;
  /**
   * The pace a slower body entered a stop of a style at, metres a second, while the take is
   * held at it (see `STOP_RATE_MOST`); 0: not held.
   */
  let stopHeldAt = 0;
  /** How much longer or shorter a steady stride's steps are made to meet the speed given, eased. */
  let length = 1;
  /** The steps' length in all, as the last update played them (the game's, an action's and the pace's). */
  let longerNow = 1;
  /** The steady stretch the body is going round (an index into the set's stretches), or -1. */
  let cruise = -1;
  /**
   * The steady stretch the frame last played is in (or -1), and how many of its take's
   * frames the body has played on it without leaving it: see `steadyPace`.
   */
  let strideOn = -1;
  let strideFrames = 0;
  /**
   * The rate the frames playing go at before the stride is fitted to the speed: 1, or a
   * stretch's `performed` while a take is played at the pace it was performed at.
   */
  let ownNow = 1;
  /** The pace asked now, or the last one asked while the body was asked to go, metres a second. */
  let wentAt = 0;
  /** The stretch the body was last found to stay on, and the way it was played then (`stretchOwn`). */
  let wayOf = -1;
  let wayOwn = 1;
  /**
   * How a gait's steady stretches stand at a speed (see `mainAt`): whether a main take
   * reaches it at its own rate, and the gait's main steady take's pace and cadence.
   */
  const main = { table: null as MotionTable | null, gait: -1, speed: -1, reaches: false };
  const mainTake = { pace: 0, cadence: 0 };
  /** Seconds a take just entered is still left to play its move-off undisturbed. */
  let commit = 0;
  /**
   * A quick turning start the layer itself chose at a stand (see `turningStart`): how much
   * smaller or larger its turn is made, its take, and the frame its turn is made by (the
   * scale holds until then); -1 for none.
   */
  let ownScale = 1;
  let ownTake = -1;
  let ownUntil = -1;
  /** The scale of the start `turningStart` last found. */
  let ownPick = 1;
  /**
   * The marked turn on the spot the body is in (an index into `table.turns`), or -1; how
   * much less or more than the take it turns the body; the angle still asked, going round
   * the turn's own way; how far the body has turned in it.
   */
  let spot = -1;
  let spotScale = 1;
  let spotAsked = 0;
  let spotTurned = 0;
  /** Seconds a marked turn has been wanted of a standing body and not begun; the game's facing last frame. */
  let spotWait = 0;
  let gameYawWas = 0;
  /** The frame the body was last moved to, and seconds it is left to play on from a frame that does not serve what is asked. */
  let entered = -1;
  let stay = 0;
  /**
   * A change of take that waits for its footfall (`changeEntry` `'planted'`): the updates
   * made since the layer was made and the one it was last asked at and not made; seconds
   * waited; the footfalls of the take playing since, and seconds since the second; the
   * marks of the frame playing as last seen. And what `plantedGap` last found beside the
   * gap: whether the frame has the same feet down.
   */
  let tick = 0;
  let waitTick = -2;
  let waitFor = 0;
  let waitFalls = 0;
  let waitSince = 0;
  let waitL = 0;
  let waitR = 0;
  let gapSame = true;
  /** A performance: the frame asked for (or -1), whether one plays, and whether it has moved yet. */
  let playFrom = -1;
  let performing = false;
  let performed = false;
  /** A start in the set's run asked with `enterRun`: the foot (or -1), the seconds until it comes down, the speed. */
  let enterFoot = -1;
  let enterAhead = 0;
  let enterSpeed = 0;
  /** Seconds since a standing body was asked to go. */
  let sinceAsked = Infinity;
  let wasMoving = false;

  const query = new Float32Array(MOTION_FEATURES);
  const scaled = new Float32Array(MOTION_FEATURES);
  const match: MotionMatch = { frame: -1, cost: 0 };
  const probed: MotionMatch = { frame: -1, cost: 0 };
  const probe: MotionFrame = { dt: 0, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  const offset = new Float32Array(3);
  const velocity = new Float32Array(3);
  const carried = new Float32Array(3);
  const contacts = new Float32Array(2);
  const look = new Float32Array(4);
  const direction: MotionDirection = {
    hold: false,
    jumpTo: -1,
    release: false,
    rate: 1,
    stride: 1,
    shift: new Float32Array(3),
    plain: false,
    stopStyle: null,
    lookTo: new Float32Array(3),
  };
  const debug: MotionDebug = {
    take: '',
    frame: 0,
    at: -1,
    gait: 'stand',
    toward: 'stand',
    retime: 1,
    rate: 1,
    own: 1,
    stride: 1,
    stretch: -1,
    loops: 0,
    cost: 0,
    searches: 0,
    jumps: 0,
    jumpFrom: -1,
    jumpTo: -1,
    changes: new Uint32Array(4),
    changeMissed: '',
    changeGap: 0,
    changeLifted: false,
    searchMs: 0,
    wanted: new Float32Array(12),
    matched: new Float32Array(12),
    root: new Float32Array(3),
  };

  /**
   * With `feet: 'own'`: lay the take's feet in `srcR` on her own stand's sole: each foot
   * joint's turn times its fixed turn, each toe joint's between its foot's turned back and
   * its own (so her toes lie as the take's toes lie against the floor).
   */
  function layOwnFeet(): void {
    if (ownFeet === null) return;
    for (let k = 0; k < 2; k++) {
      const foot = ownFeet.joints[k * 2];
      const toe = ownFeet.joints[k * 2 + 1];
      if (foot < 0) continue;
      if (toe >= 0 && finger[toe] === 0) {
        qmul(feetBack, k * 4, srcR, toe * 4, feetTmp, 0);
        qmul(feetTmp, 0, ownFeet.turns, (k * 2 + 1) * 4, srcR, toe * 4);
      }
      qmul(srcR, foot * 4, ownFeet.turns, k * 8, feetTmp, 0);
      srcR[foot * 4] = feetTmp[0];
      srcR[foot * 4 + 1] = feetTmp[1];
      srcR[foot * 4 + 2] = feetTmp[2];
      srcR[foot * 4 + 3] = feetTmp[3];
    }
  }

  /**
   * A take's pose at a frame (a float), into `srcR` and `srcP`.
   *
   * @param at The frame.
   */
  function sample(at: number): void {
    const take = data.takes[data.takeOf[Math.floor(at)]];
    const f0 = Math.min(take.last, Math.floor(at));
    const f1 = Math.min(take.last, f0 + 1);
    const t = at - f0;
    const R = data.rotations;
    // A take played at the pace it was performed at is read from its frames as the file
    // stores them (as performed), at the moment of the performance this frame stands for:
    // the performance itself, not the sped-up copy played slowly. (The hips, which the table
    // keeps against the root, are smooth enough to be read from the copy.)
    const stored = ownNow < 1 ? data.asRead : undefined;
    if (stored !== undefined && stored.at[f0] >= 0) {
      const moment = stored.at[f0] + (stored.at[f1] - stored.at[f0]) * t;
      const g0 = Math.floor(moment);
      const g1 = Math.min(g0 + 1, Math.ceil(stored.at[take.last]));
      const u = moment - g0;
      const S = stored.rotations;
      for (let j = 0; j < J; j++) {
        if (finger[j] === 1) {
          srcR[j * 4] = ownR[j * 4];
          srcR[j * 4 + 1] = ownR[j * 4 + 1];
          srcR[j * 4 + 2] = ownR[j * 4 + 2];
          srcR[j * 4 + 3] = ownR[j * 4 + 3];
          continue;
        }
        if (j === hipsJ)
          qnlerp(table.hipsRotation, f0 * 4, table.hipsRotation, f1 * 4, t, srcR, j * 4);
        else qnlerp(S, (g0 * J + j) * 4, S, (g1 * J + j) * 4, u, srcR, j * 4);
        if (adjust !== null) layPoseAdjust(adjust, j, srcR, j * 4);
      }
      layOwnFeet();
      const P = table.hipsPosition;
      for (let i = 0; i < 3; i++) srcP[i] = P[f0 * 3 + i] + (P[f1 * 3 + i] - P[f0 * 3 + i]) * t;
      if (adjust !== null) for (let i = 0; i < 3; i++) srcP[i] += adjust.hipsMove[i];
      return;
    }
    for (let j = 0; j < J; j++) {
      if (finger[j] === 1) {
        srcR[j * 4] = ownR[j * 4];
        srcR[j * 4 + 1] = ownR[j * 4 + 1];
        srcR[j * 4 + 2] = ownR[j * 4 + 2];
        srcR[j * 4 + 3] = ownR[j * 4 + 3];
        continue;
      }
      if (j === hipsJ)
        qnlerp(table.hipsRotation, f0 * 4, table.hipsRotation, f1 * 4, t, srcR, j * 4);
      else qnlerp(R, (f0 * J + j) * 4, R, (f1 * J + j) * 4, t, srcR, j * 4);
      // (the character's own adjustment, on the take's pose: the mixer's carries it already)
      if (adjust !== null) layPoseAdjust(adjust, j, srcR, j * 4);
    }
    layOwnFeet();
    const P = table.hipsPosition;
    for (let i = 0; i < 3; i++) srcP[i] = P[f0 * 3 + i] + (P[f1 * 3 + i] - P[f0 * 3 + i]) * t;
    if (adjust !== null) for (let i = 0; i < 3; i++) srcP[i] += adjust.hipsMove[i];
  }

  /** The bones' pose as they stand (the mixer's), into `srcR` and `srcP`. */
  function readBones(): void {
    for (let j = 0; j < J; j++) {
      const b = bones[j];
      const o = j * 4;
      if (b === null) {
        srcR[o] = 0;
        srcR[o + 1] = 0;
        srcR[o + 2] = 0;
        srcR[o + 3] = 1;
        continue;
      }
      srcR[o] = b.quaternion.x;
      srcR[o + 1] = b.quaternion.y;
      srcR[o + 2] = b.quaternion.z;
      srcR[o + 3] = b.quaternion.w;
    }
    const h = bones[hipsJ];
    if (h !== null) {
      srcP[0] = h.position.x;
      srcP[1] = h.position.y;
      srcP[2] = h.position.z;
    }
  }

  /**
   * Carry the body over to a new source: the offsets become what the last pose written (and
   * its speed) differ from the new source by. `srcR` / `srcP` hold the new source's pose at
   * this instant; `at` is its frame when it is a take (its own speed is then taken out too).
   *
   * @param at The take's frame the body moves to, or -1 for the mixer's pose.
   * @param ease How much longer than a jump's own blend this one takes (a body moving off
   *   from standing eases into the take).
   */
  function carry(at: number, ease = 1): void {
    if (!havePrev) {
      // Nothing written before: the last pose is the bones' own, at rest.
      for (let j = 0; j < J; j++) {
        const b = bones[j];
        const o = j * 4;
        if (b === null) continue;
        prevR[o] = b.quaternion.x;
        prevR[o + 1] = b.quaternion.y;
        prevR[o + 2] = b.quaternion.z;
        prevR[o + 3] = b.quaternion.w;
        prev2R[o] = prevR[o];
        prev2R[o + 1] = prevR[o + 1];
        prev2R[o + 2] = prevR[o + 2];
        prev2R[o + 3] = prevR[o + 3];
      }
      const h = bones[hipsJ];
      if (h !== null) {
        prevP[0] = prev2P[0] = h.position.x;
        prevP[1] = prev2P[1] = h.position.y;
        prevP[2] = prev2P[2] = h.position.z;
      }
      havePrev = true;
    }
    const fps = data.fps;
    let f0 = -1;
    let f1 = -1;
    if (at >= 0) {
      const take = data.takes[data.takeOf[Math.floor(at)]];
      f0 = Math.min(take.last, Math.floor(at));
      f1 = Math.min(take.last, f0 + 1);
    }
    const R = data.rotations;
    let furthest = 0;
    for (let j = 0; j < J; j++) {
      const o = j * 4;
      const v = j * 3;
      // the pose: what was written last against the new source
      qdiff(prevR, o, srcR, o, offR, v);
      furthest = Math.max(furthest, Math.hypot(offR[v], offR[v + 1], offR[v + 2]));
      // the speed: the written pose's own, less the new source's
      qdiff(prevR, o, prev2R, o, tmp3, 0);
      velR[v] = tmp3[0] / prevDt;
      velR[v + 1] = tmp3[1] / prevDt;
      velR[v + 2] = tmp3[2] / prevDt;
      if (f0 >= 0 && f1 > f0 && finger[j] === 0) {
        if (j === hipsJ) qdiff(table.hipsRotation, f1 * 4, table.hipsRotation, f0 * 4, tmp3, 0);
        else qdiff(R, (f1 * J + j) * 4, R, (f0 * J + j) * 4, tmp3, 0);
        // (the source is the take with the character's adjustment on it: its speed with it)
        if (adjust !== null && adjust.turned[j] === 1)
          qrotate(adjust.turns, j * 4, tmp3[0], tmp3[1], tmp3[2], tmp3, 0);
        // (with `feet: 'own'` a toe joint's source is behind its foot's turn turned back: its
        // speed with it; a foot joint's own turn is laid on the right and leaves its speed)
        if (ownFeet !== null && (j === ownFeet.joints[1] || j === ownFeet.joints[3]))
          qrotate(feetBack, j === ownFeet.joints[1] ? 0 : 4, tmp3[0], tmp3[1], tmp3[2], tmp3, 0);
        // (a take played at the pace it was performed at goes through its frames that
        // much slower: `ownNow`, 1 for every other take)
        velR[v] -= tmp3[0] * fps * ownNow;
        velR[v + 1] -= tmp3[1] * fps * ownNow;
        velR[v + 2] -= tmp3[2] * fps * ownNow;
      }
      calm[j] =
        offR[v] === 0 &&
        offR[v + 1] === 0 &&
        offR[v + 2] === 0 &&
        velR[v] === 0 &&
        velR[v + 1] === 0 &&
        velR[v + 2] === 0
          ? 1
          : 0;
    }
    // The further the pose is carried, the longer it takes: the stated blend for a joint
    // 15 degrees off or less, up to twice that for one 60 degrees off or more.
    const far = Math.min(1, Math.max(0, (furthest - 0.26) / 0.79));
    decayY = halflifeToY(blendSeconds * 0.4 * (1 + far) * ease);
    for (let i = 0; i < 3; i++) {
      offP[i] = prevP[i] - srcP[i];
      velP[i] = (prevP[i] - prev2P[i]) / prevDt;
      if (f0 >= 0 && f1 > f0)
        velP[i] -= (table.hipsPosition[f1 * 3 + i] - table.hipsPosition[f0 * 3 + i]) * fps * ownNow;
    }
  }

  /**
   * Decay the offsets, lay them over the source pose and write the bones.
   *
   * @param dt Seconds.
   */
  function write(dt: number): void {
    const e = Math.exp(-decayY * dt);
    for (let j = 0; j < J; j++) {
      const v = j * 3;
      const o = j * 4;
      if (calm[j] === 1) {
        // Nothing carried on this joint: the pose is the source's own (exactly what the
        // decay and the turn below come to with every offset at zero).
        outR[o] = srcR[o];
        outR[o + 1] = srcR[o + 1];
        outR[o + 2] = srcR[o + 2];
        outR[o + 3] = srcR[o + 3];
      } else {
        for (let i = 0; i < 3; i++) {
          const j1 = velR[v + i] + offR[v + i] * decayY;
          offR[v + i] = e * (offR[v + i] + j1 * dt);
          velR[v + i] = e * (velR[v + i] - j1 * decayY * dt);
        }
        qturn(offR, v, srcR, o, outR, o);
      }
      const b = bones[j];
      if (b === null) continue;
      // A joint that already stands as it is to be written (to the single precision the
      // pose is worked out in) is left alone: there is nothing to write, and nothing for
      // `restore` to take off again. With the fingers kept as the character's own, on a
      // body whose mixer does not move them, that is most of the joints.
      const q = b.quaternion;
      if (
        Math.fround(q.x) === outR[o] &&
        Math.fround(q.y) === outR[o + 1] &&
        Math.fround(q.z) === outR[o + 2] &&
        Math.fround(q.w) === outR[o + 3]
      )
        continue;
      // (what the mixer left, for `restore`)
      baseR[o] = q.x;
      baseR[o + 1] = q.y;
      baseR[o + 2] = q.z;
      baseR[o + 3] = q.w;
      q.set(outR[o], outR[o + 1], outR[o + 2], outR[o + 3]);
      written[j] = 1;
    }
    for (let i = 0; i < 3; i++) {
      const j1 = velP[i] + offP[i] * decayY;
      offP[i] = e * (offP[i] + j1 * dt);
      velP[i] = e * (velP[i] - j1 * decayY * dt);
      outP[i] = srcP[i] + offP[i];
    }
    const h = bones[hipsJ];
    if (h !== null) {
      baseP[0] = h.position.x;
      baseP[1] = h.position.y;
      baseP[2] = h.position.z;
      h.position.set(outP[0], outP[1], outP[2]);
      hipsWritten = true;
    }
    prev2R.set(prevR);
    prevR.set(outR);
    prev2P.set(prevP);
    prevP.set(outP);
    prevDt = dt > 1e-5 ? dt : prevDt;
    havePrev = true;
  }

  /**
   * How far the take playing still turns the body by itself within `TURN_AHEAD_S`, into
   * `turnAhead`: the furthest it comes round to the left, and to the right, of where it
   * faces now (radians, 0 or more each), and the seconds it takes to get there each way.
   *
   * @param from The frame playing.
   * @param last The take's last frame.
   * @param scale The turn's scale (see {@link MotionLayer.turnScale}).
   */
  function lookAlong(from: number, last: number, scale: number): void {
    const to = Math.min(last, from + Math.round(TURN_AHEAD_S * data.fps));
    let turned = 0;
    let left = 0;
    let right = 0;
    let leftAt = from;
    let rightAt = from;
    for (let g = from; g < to; g++) {
      turned += table.rootStep[g * 3 + 2] * scale;
      if (turned > left) {
        left = turned;
        leftAt = g + 1;
      } else if (-turned > right) {
        right = -turned;
        rightAt = g + 1;
      }
    }
    turnAhead[0] = left;
    turnAhead[1] = right;
    turnAhead[2] = (leftAt - from) / data.fps;
    turnAhead[3] = (rightAt - from) / data.fps;
  }

  /**
   * The marked turn on the spot for an angle asked: one that goes round the way asked (for a
   * turn nearly right round: either way, the game's facing's way first) and covers the angle
   * (turned within {@link SPOT_NEAR} of its own turn), at the pace asked
   * ({@link MotionLayer.turn}) before the other, the least stretched or squeezed. When none
   * covers it so, one that makes it squeezed or stretched further (down to
   * {@link SPOT_LEAST} of itself, up to {@link SPOT_MOST}); when none does, the one that
   * makes most of it (the rest is another turn's).
   *
   * @param turn The angle asked, the shorter way, radians (left positive).
   * @returns The turn's index in `table.turns`, or -1 when the set has none that way round.
   */
  function spotFor(turn: number): number {
    const marks = table.turns;
    const quick = layer.turn !== 'easy';
    const round = Math.abs(turn) > ROUND;
    let best = -1;
    let least = Infinity;
    for (let i = 0; i < marks.length; i++) {
      const mark = marks[i];
      const side = mark.turn >= 0 ? 1 : -1;
      let angle = turn * side;
      let cost = 0;
      if (angle < 0) {
        // (the other way round reaches the same facing only for a turn nearly right round)
        if (!round) continue;
        angle += 2 * Math.PI;
        cost += 0.4;
      } else if (round && gameSide !== 0 && gameSide !== side) cost += 0.4;
      const scale = angle / Math.max(1e-3, Math.abs(mark.turn));
      // (it would turn the body well past the way asked)
      // (played as performed, `takesPlayed`: only a turn that leaves the body nearer the
      // way asked than it is, or it would turn past it and back for ever)
      if (scale < (layer.takesPlayed === 'fitted' ? SPOT_LEAST : SPOT_PERFORMED_LEAST)) continue;
      cost += scale > SPOT_MOST ? 10 + scale : Math.abs(Math.log(scale));
      // (the pace asked before the other, among the turns that cover the angle)
      if (scale < SPOT_NEAR || scale > 1 / SPOT_NEAR) cost += 2;
      if (scale < SPOT_FAR) cost += 2;
      if (mark.quick !== quick) cost += 1;
      if (cost < least) {
        least = cost;
        best = i;
      }
    }
    return best;
  }

  /**
   * How far beyond the distance asked a frame's take still travels before it stands.
   *
   * @param frame The frame.
   * @param within The distance asked, metres.
   * @returns Metres, 0 or more ({@link STOP_NEVER} for a take that never stands again).
   */
  function stopBeyond(frame: number, within: number): number {
    const travels = table.toStand[frame * 2];
    return travels < 0 ? STOP_NEVER : Math.max(0, travels - within);
  }

  /**
   * The stop a moving body asked to stand is answered with. The search has found the frame
   * that best carries on over the next second (`out`, the query scaled in `scaled`); when
   * that frame's take still travels further than the distance asked before it stands, every
   * frame of the set that is on its way to a stand is looked at for one that carries on
   * nearly as well and stands sooner: the match's cost and {@link STOP_FAR} for each metre
   * (squared) beyond the distance asked. The distance asked is the one the query asks: the
   * body's speed for as long as its speed is given to settle (`responsiveness`).
   *
   * @param serves What may answer (bits of `MOTION_SERVES`).
   * @param out The search's answer; changed in place when a stop that stands sooner wins.
   */
  function soonestStop(serves: number, out: MotionMatch): void {
    if (out.frame < 0 || cursor < 0) return;
    // (a take played at the pace it was performed at goes that much slower than its frames say)
    const within =
      table.rootSpeed[Math.floor(cursor)] * ownNow * mix(0.8, 0.25, layer.responsiveness);
    const beyond = stopBeyond(out.frame, within);
    if (beyond <= 0) return;
    let best = out.cost + STOP_FAR * beyond * beyond;
    let frame = out.frame;
    const served = table.gaits.serves;
    const matchable = table.matchable;
    for (let i = 0; i < stops.length; i++) {
      const f = stops[i];
      if (matchable[f] === 0 || (served[f] & serves) === 0) continue;
      const far = stopBeyond(f, within);
      const extra = STOP_FAR * far * far;
      // (most frames are passed over on this alone)
      if (extra >= best) continue;
      const cost = motionCost(table, f, scaled) + extra;
      if (cost < best) {
        best = cost;
        frame = f;
      }
    }
    out.frame = frame;
    out.cost = best;
  }

  /**
   * The pace a stop's style is chosen by ({@link MotionLayer.steadyPace}). A steady stretch's
   * own pace is its travel over its loop by its time, so the pace it is played at (by the
   * stride's rate and the steps' length) is the same number at every frame of the stride;
   * the body's speed at the instant (`lastVelX`, `lastVelZ`) is not. The stride's pace is
   * read only once the body has played a whole stride (two steps) of the stretch: before
   * that it may still be carried short of it (a jump onto the stretch from something
   * slower), and a body read faster than it goes would be answered by a stop that has to
   * speed it up first. What is carried cannot tell the two apart by itself: a loop's own
   * seam carries up to 15 percent of the pace on the shared set.
   *
   * @returns Metres a second.
   */
  function steadyPace(): number {
    const goes = Math.hypot(lastVelX, lastVelZ);
    if (cursor < 0) return goes;
    const within = table.gaits.stretchOf[Math.floor(cursor)];
    if (within < 0 || within !== strideOn) return goes;
    const stretch = table.gaits.stretches[within];
    // (a stretch with no loop has no stride the body goes round)
    if (!(stretch.cadence > 0) || strideFrames < (120 / stretch.cadence) * data.fps) return goes;
    return stretch.pace * rate * direction.rate * longerNow;
  }

  /**
   * The stop of the style asked ({@link MotionLayer.stopStyle}) for a RUNNING body asked to
   * stand, where the set has stops that state that style: of their frames a run may enter
   * them at, the one the body is carried into best that stands soonest (the same measure as
   * `soonestStop`: the match's cost and {@link STOP_FAR} for each metre, squared, beyond the
   * distance asked). Only those frames are looked at: a stop of a style answers every pace
   * of the run, not only the pace it was performed at. `scaled` holds the query (a search
   * has just been made).
   *
   * @param running Whether the body runs, or is in a run's stop.
   * @param out The search's answer; replaced when the set has a stop of the style asked.
   */
  function styledStop(running: boolean, out: MotionMatch): void {
    const style = direction.stopStyle ?? layer.stopStyle;
    if (!running || cursor < 0 || style === 'plain') return;
    const code = MOTION_STOP_STYLES.indexOf(style);
    const list = styledStops[code];
    if (list.length === 0) return;
    // (a run too slow for the style's run-in is answered by the takes that state none: by
    // its steady pace, so one steady run is stopped one way at every moment of its stride)
    if (!motionStopStyleAnswers(table, code, steadyPace())) return;
    const within =
      table.rootSpeed[Math.floor(cursor)] * ownNow * mix(0.8, 0.25, layer.responsiveness);
    let best = Infinity;
    let frame = -1;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      const far = stopBeyond(f, within);
      const extra = STOP_FAR * far * far;
      if (extra >= best) continue;
      const cost = motionCost(table, f, scaled) + extra;
      if (cost < best) {
        best = cost;
        frame = f;
      }
    }
    if (frame < 0) return;
    out.frame = frame;
    out.cost = best;
  }

  /**
   * The start a standing body asked to sprint is given. A set's sprint part holds more than
   * one pace (a fast run and a flat-out sprint), each with a start of its own, and from a
   * stand nothing in the pose or the path of the first steps tells them apart: the search's
   * pick is as good as chance. So the start is the one whose move-off gets to the pace
   * nearest the speed given; the search's own pick stays when it is that one, or as near.
   *
   * @param frame The frame the search matched: in a stand a take leaves into a sprint.
   * @param speed The speed given, metres a second.
   * @returns That frame, or the last standing frame of the start that suits the speed better.
   */
  function sprintStart(frame: number, speed: number): number {
    const gaits = table.gaits;
    const found = gaits.standOf[frame];
    if (found < 0 || !(startPace[found] > 0)) return frame;
    let best = found;
    let off = Math.abs(Math.log(speed / startPace[found]));
    for (let i = 0; i < startPace.length; i++) {
      if (!(startPace[i] > 0) || table.matchable[gaits.stands[i].last] === 0) continue;
      if ((gaits.serves[gaits.stands[i].last] & MOTION_SERVES.enterSprint) === 0) continue;
      const miss = Math.abs(Math.log(speed / startPace[i]));
      if (miss < off - 0.02) {
        off = miss;
        best = i;
      }
    }
    return best === found ? frame : gaits.stands[best].last;
  }

  /**
   * The move-off a body that stands and is asked to go straight ahead leaves by. The search
   * has matched the frame that best carries on from the body as it stands; but a standing
   * body carries nothing on, and every frame a stand may be left by stands too, so most of
   * a match's cost there is how near the take's standing feet happen to be to the body's
   * own: two starts a few hundredths apart were told apart by a stance, and the start that
   * leads into the walk asked lost to one of short steps. So the frames a stand may be left
   * by are weighed again with the place of the feet counting `ENTRY_FEET`: the take that
   * goes where the body is asked wins. (A request to turn is left to the search: there the
   * stance the performer turned from matters.)
   *
   * @param serves What may answer (the entry bits of `MOTION_SERVES`).
   * @param out The search's answer; changed in place.
   */
  function entryAhead(serves: number, out: MotionMatch): void {
    if (out.frame < 0) return;
    const served = table.gaits.serves;
    const matchable = table.matchable;
    const features = table.features;
    const penalty = table.penalty;
    let best = Infinity;
    let frame = -1;
    for (let f = 0; f < data.frames; f++) {
      if ((served[f] & serves) === 0 || matchable[f] === 0) continue;
      const o = f * MOTION_FEATURES;
      let cost = penalty[f];
      for (let i = 0; i < MOTION_FEATURES && cost < best; i++) {
        const d = features[o + i] - scaled[i];
        // (features 12 to 17: the ankles against the root)
        cost += (i >= 12 && i < 18 ? ENTRY_FEET : 1) * d * d;
      }
      if (cost < best) {
        best = cost;
        frame = f;
      }
    }
    if (frame < 0) return;
    out.frame = frame;
    out.cost = best;
  }

  /**
   * The quick turning start for a standing body asked to go a way well off its facing: of
   * the starts of the gait asked that their takes state as quick turning starts (and bear
   * out: `MotionTable.starts`), the one whose turn serves the way (made a little smaller or
   * larger, and up to `MOTION_START_STEER` left to be steered) and has the body travelling
   * that way soonest: its seconds to a first metre, with what is left of the angle counted
   * at a quarter turn a second. A set whose takes state none answers -1, and the search's
   * own match stands, as ever.
   *
   * @param gait The gait asked for, by its code.
   * @param turn The way asked against the body's facing, radians (left positive).
   * @returns The start's place in `table.starts.values`, or -1; `ownPick` holds its scale.
   */
  function turningStart(gait: number, turn: number): number {
    const values = table.starts.values;
    const gaits = table.gaits;
    const enter =
      gait === GAIT_SPRINT
        ? MOTION_SERVES.enterSprint
        : gait === GAIT_RUN
          ? MOTION_SERVES.enterRun
          : MOTION_SERVES.enterWalk;
    let best = -1;
    let least = Infinity;
    let stretched = Infinity;
    for (let o = 0; o < values.length; o += MOTION_START.numbers) {
      if (values[o + MOTION_START.marked] !== 1 || values[o + MOTION_START.gait] !== gait) continue;
      const own = values[o + MOTION_START.turn];
      const scale = motionStartScale(own, turn, MOTION_START_STEER);
      if (scale === 0) continue;
      const last = gaits.stands[values[o + MOTION_START.stand]].last;
      if (table.matchable[last] === 0 || (gaits.serves[last] & enter) === 0) continue;
      const goal = own * turn <= 0 ? turn - Math.sign(turn) * 2 * Math.PI : turn;
      const cost = values[o + MOTION_START.seconds] + Math.abs(goal - own * scale) / (Math.PI / 2);
      // (a tie, a start and its mirror asked a turn nearly right round: the one whose own
      // turn is nearer the way asked)
      const stretch = Math.abs(Math.log(scale));
      if (cost < least || (cost === least && stretch < stretched)) {
        least = cost;
        stretched = stretch;
        best = o;
        ownPick = scale;
      }
    }
    return best;
  }

  /**
   * Where a move-off the search matched is entered: a little before its last standing frame
   * (longer for a gentle start: the whole shift of weight; shorter the harder the request
   * is followed). The frame itself when it is not in a stand.
   *
   * @param frame The matched frame.
   * @returns The frame to enter at.
   */
  function entryOf(frame: number): number {
    const gaits = table.gaits;
    if (gaits.standOf[frame] < 0) return frame;
    const stand = gaits.stands[gaits.standOf[frame]];
    const lead = Math.round(mix(0.5, 0.1, layer.responsiveness) * data.fps);
    return Math.max(stand.first, stand.last - lead);
  }

  /**
   * How much of a turn right round the take entered at a matched frame leaves to be made
   * after its own turn, going round by one side.
   *
   * @param frame The matched frame.
   * @param side The way round: +1 by the left, -1 by the right.
   * @param turn The turn asked, the shorter way, radians.
   * @returns Radians, 0 or more.
   */
  function leavesOf(frame: number, side: number, turn: number): number {
    const from = entryOf(frame);
    lookAlong(from, data.takes[data.takeOf[from]].last, 1);
    const asked = turn * side >= 0 ? Math.abs(turn) : 2 * Math.PI - Math.abs(turn);
    return Math.max(0, asked - turnAhead[side > 0 ? 0 : 1]);
  }

  /**
   * A take entered for a turn (the way asked well off the body's facing) makes its own turn
   * for the angle asked: the turn it still makes by itself from the frame entered, the way
   * round the turn goes, is scaled to the angle asked (within `SPOT_LEAST` and `SPOT_MOST`,
   * as a marked turn on the spot is), until that turn is made. A take that hardly turns is
   * left as it is: the pull closes what is asked, as ever.
   *
   * @param frame The frame entered.
   * @param turn The way asked against the body's facing, the shorter way, radians (left positive).
   */
  function fitTurn(frame: number, turn: number): void {
    lookAlong(frame, data.takes[data.takeOf[frame]].last, 1);
    // (the way round: the one the game's facing shows for a turn nearly right round, else
    // the shorter way)
    const toRight = roundSide !== 0 ? roundSide < 0 : turn < 0;
    const own = turnAhead[toRight ? 1 : 0];
    if (own <= 2 * OWN_TURN_LEAST) return;
    const asked = turn < 0 === toRight ? Math.abs(turn) : 2 * Math.PI - Math.abs(turn);
    ownScale = Math.min(SPOT_MOST, Math.max(SPOT_LEAST, asked / own));
    ownTake = data.takeOf[frame];
    ownUntil = frame + Math.round(turnAhead[toRight ? 3 : 2] * data.fps);
  }

  /**
   * Where the turn a take is in at a frame begins: the first frame of its unbroken turning
   * that way (the frame itself when the take is not turning there).
   *
   * @param frame The frame.
   * @param serves Only frames that serve this are gone back over (0: any).
   * @param slower Only frames slower than this are gone back over, metres a second.
   * @returns The frame the turn begins at.
   */
  function turnBegins(frame: number, serves: number, slower: number): number {
    const first = data.takes[data.takeOf[frame]].first;
    const least = TURNING / data.fps;
    const way = table.rootStep[frame * 3 + 2];
    if (Math.abs(way) < least) return frame;
    let g = frame;
    while (g > first) {
      const step = table.rootStep[(g - 1) * 3 + 2];
      if (step * way <= 0 || Math.abs(step) < least) break;
      if (table.matchable[g - 1] === 0 || table.rootSpeed[g - 1] >= slower) break;
      if (serves !== 0 && (table.gaits.serves[g - 1] & serves) === 0) break;
      g -= 1;
    }
    return g;
  }

  /**
   * How long the turn a take is in at a frame still lasts.
   *
   * @param frame The frame.
   * @returns Seconds (0 when the take is not turning there).
   */
  function turnLasts(frame: number): number {
    const last = data.takes[data.takeOf[frame]].last;
    const least = TURNING / data.fps;
    const way = table.rootStep[frame * 3 + 2];
    let g = frame;
    while (g < last) {
      const step = table.rootStep[g * 3 + 2];
      if (step * way <= 0 || Math.abs(step) < least) break;
      g += 1;
    }
    return (g - frame) / data.fps;
  }

  /**
   * The game's request as a query: the path and the facings asked for in the root's frame,
   * with the feet and the hips of the frame playing (so the body's own motion carries on).
   *
   * @param frame The frame.
   * @param wantYaw The facing asked for.
   * @param speedWanted The speed given for the one asked (see {@link MotionLayer.pace}).
   */
  function buildQuery(frame: MotionFrame, wantYaw: number, speedWanted: number): void {
    const r = layer.responsiveness;
    const cos = Math.cos(rootYaw);
    const sin = Math.sin(rootYaw);
    // The speed the body has now: the take's own.
    const speedNow = cursor >= 0 ? table.rootSpeed[Math.floor(cursor)] : 0;
    // A body turns to face its way and goes where it faces: the facing closes on the one
    // asked for, the speed on the one asked for, and the path is what that walks.
    const tauFacing = mix(0.7, 0.2, r);
    const tauSpeed = mix(0.8, 0.25, r);
    let turn = wrapAngle(wantYaw - rootYaw);
    if (Math.abs(turn) > ROUND) {
      // (the way round the game's facing is going, when it says; else the side it began on)
      if (gameSide !== 0 && !roundHeld) roundSide = gameSide;
      else if (roundSide === 0) roundSide = turn >= 0 ? 1 : -1;
      if (Math.sign(turn) !== roundSide) turn += roundSide * 2 * Math.PI;
    } else {
      roundSide = 0;
      roundHeld = false;
    }
    // The gap to the game's place, in the root's frame: closed over the second ahead.
    const ex = frame.x - rootX;
    const ez = frame.z - rootZ;
    const gx = ex * cos - ez * sin;
    const gz = ex * sin + ez * cos;
    let px = 0;
    let pz = 0;
    const STEPS = 4;
    for (let h = 0; h < 3; h++) {
      const from = h === 0 ? 0 : MOTION_HORIZONS[h - 1];
      const to = MOTION_HORIZONS[h];
      const step = (to - from) / STEPS;
      for (let i = 0; i < STEPS; i++) {
        const t = from + (i + 0.5) * step;
        const facing = turn * (1 - Math.exp(-t / tauFacing));
        const speed = speedWanted + (speedNow - speedWanted) * Math.exp(-t / tauSpeed);
        px += Math.sin(facing) * speed * step;
        pz += Math.cos(facing) * speed * step;
      }
      const closing = 1 - Math.exp(-to / 0.6);
      query[h * 2] = px + gx * closing;
      query[h * 2 + 1] = pz + gz * closing;
      const a = turn * (1 - Math.exp(-to / tauFacing));
      query[6 + h * 2] = Math.sin(a);
      query[6 + h * 2 + 1] = Math.cos(a);
    }
    // The body's own motion carries on: the feet and the hips of the frame playing, or of
    // the rig standing when no take has it.
    for (let i = 12; i < MOTION_FEATURES; i++) {
      if (cursor < 0) query[i] = table.standing[i - 12];
      else if (table.scale[i] === 0) query[i] = table.mean[i];
      else
        query[i] =
          table.features[Math.floor(cursor) * MOTION_FEATURES + i] / table.scale[i] + table.mean[i];
    }
    debug.wanted.set(query.subarray(0, 12));
  }

  /** Nothing playing, nothing carried, nothing written. */
  function forget(): void {
    wasHeld = false;
    engaged = false;
    cursor = -1;
    started = false;
    restFor = 0;
    sinceRelease = Infinity;
    havePrev = false;
    offR.fill(0);
    velR.fill(0);
    calm.fill(1);
    offP.fill(0);
    velP.fill(0);
    offset.fill(0);
    options.onOffset?.(0, 0, 0);
    velocity.fill(0);
    carried.fill(0);
    contacts.fill(0);
    look.fill(0);
    commit = 0;
    ownScale = 1;
    ownTake = -1;
    ownUntil = -1;
    spot = -1;
    spotWait = 0;
    entered = -1;
    stay = 0;
    playFrom = -1;
    performing = false;
    layer.stride = 1;
    layer.turnScale = 1;
    sinceAsked = Infinity;
    wasMoving = false;
    playingSpeed = 0;
    written.fill(0);
    hipsWritten = false;
    debug.take = '';
    debug.at = -1;
    served = GAIT_STAND;
    roundSide = 0;
    roundHeld = false;
    gameSide = 0;
    rate = 1;
    length = 1;
    longerNow = 1;
    cruise = -1;
    strideOn = -1;
    strideFrames = 0;
    ownNow = 1;
    wentAt = 0;
    wayOf = -1;
    debug.stretch = -1;
    debug.own = 1;
    direction.hold = false;
    direction.jumpTo = -1;
    direction.release = false;
    direction.rate = 1;
    direction.stride = 1;
    direction.shift.fill(0);
    direction.lookTo.fill(0);
    waitTick = -2;
  }

  /**
   * How far a frame of the set has the feet from where the body has them at the place
   * playing, by the takes' own reading of the feet against the body: the worst of the feet
   * that are down in both, metres. `gapSame` says whether the same feet are down in both
   * (the marks of the frame nearer the place playing).
   *
   * @param to The frame.
   * @returns Metres.
   */
  function plantedGap(to: number): number {
    const N = MOTION_FEATURES;
    const F = table.features;
    const a = Math.floor(cursor);
    const b = Math.min(data.takes[data.takeOf[a]].last, a + 1);
    const u = cursor - a;
    const near = u < 0.5 ? a : b;
    const feet = table.scale[12];
    gapSame = true;
    let off = 0;
    for (let k = 0; k < 2; k++) {
      const down = table.contacts[near * 2 + k];
      if (table.contacts[to * 2 + k] !== down) gapSame = false;
      if (down !== 1 || table.contacts[to * 2 + k] !== 1) continue;
      const x = 12 + k * 3;
      const hx = F[a * N + x] + (F[b * N + x] - F[a * N + x]) * u;
      const hz = F[a * N + x + 2] + (F[b * N + x + 2] - F[a * N + x + 2]) * u;
      off = Math.max(off, Math.hypot(F[to * N + x] - hx, F[to * N + x + 2] - hz));
    }
    return feet > 0 ? off / feet : 0;
  }

  /**
   * How far the turn a take makes by itself from a frame (within `TURN_AHEAD_S`) is from a
   * turn asked: what it falls short of it or goes past it, and what it turns the other way.
   *
   * @param frame The frame.
   * @param turn The turn asked, the shorter way, radians (left positive).
   * @returns Radians, 0 or more.
   */
  function turnMiss(frame: number, turn: number): number {
    lookAlong(frame, data.takes[data.takeOf[frame]].last, 1);
    const left = turn >= 0;
    return Math.abs(Math.abs(turn) - turnAhead[left ? 0 : 1]) + turnAhead[left ? 1 : 0];
  }

  /**
   * Where a body in motion goes over to another take, entered on the planted feet: see
   * {@link MotionLayer.changeEntry}. Asked once in an update at the most, with the frame
   * chosen in that update; `'matched'`, a body on no take and a body that stands are given
   * the frame chosen as it is.
   *
   * @param to The frame chosen.
   * @param turn The turn asked, the shorter way, radians (left positive).
   * @param dt Seconds since the last update.
   * @param now Whether the take playing cannot go on (it is at its end).
   * @returns The frame to go to; or -1: not yet, the take playing goes on.
   */
  function plantedChange(to: number, turn: number, dt: number, now: boolean): number {
    if (layer.changeEntry !== 'planted' || cursor < 0) return to;
    const gaits = table.gaits;
    const at = Math.floor(cursor);
    if (gaits.now[at] === GAIT_STAND) return to;
    const into = Math.floor(to);
    const here = data.takeOf[at];
    // (on along its own take by a frame or two: no change)
    if (data.takeOf[into] === here && Math.abs(to - cursor) <= 3) return to;
    const waiting = waitTick === tick - 1;
    if (!waiting) {
      waitFor = 0;
      waitFalls = 0;
      waitSince = 0;
    }
    const gap = plantedGap(into);
    const same = gapSame;
    let go = -1;
    let how = 0;
    if (same && gap <= CHANGE_AGREE_M) go = into;
    else {
      // (the nearest frame of its take, either side, whose feet agree and that still makes
      // the turn asked: the earlier one first)
      const take = data.takes[data.takeOf[into]];
      const reach = Math.round(CHANGE_NEAR_S * data.fps);
      const most = turnMiss(into, turn) + CHANGE_TURN_SLACK;
      for (let d = 1; d <= reach && go < 0; d++) {
        for (let side = -1; side <= 1 && go < 0; side += 2) {
          const f = into + side * d;
          if (f < take.first || f >= take.last) continue;
          if (
            table.matchable[f] === 0 ||
            gaits.now[f] !== gaits.now[into] ||
            gaits.toward[f] !== gaits.toward[into] ||
            gaits.stretchOf[f] !== gaits.stretchOf[into]
          )
            continue;
          // (not the place playing itself)
          if (data.takeOf[f] === here && Math.abs(f - cursor) <= 3) continue;
          if (plantedGap(f) > CHANGE_AGREE_M || !gapSame) continue;
          if (turnMiss(f, turn) > most) continue;
          go = f;
          how = 1;
        }
      }
    }
    if (go >= 0) {
      debug.changes[waiting ? 2 : how] += 1;
      return go;
    }
    // (none: a WALK asked to go on, or round, goes on in the take playing to its next
    // footfalls, one stride at the most. Not into a stop: a stop begun a stride late stands
    // a stride past where it was asked. Nor at a run, whose stride is two metres and more.)
    const walks = gaits.now[at] === GAIT_WALK && gaits.toward[into] !== GAIT_STAND;
    const next = Math.min(data.takes[here].last, at + 1);
    const near = cursor - at < 0.5 ? at : next;
    const l = table.contacts[near * 2];
    const r = table.contacts[near * 2 + 1];
    if (waiting && ((l === 1 && waitL !== 1) || (r === 1 && waitR !== 1))) waitFalls += 1;
    waitL = l;
    waitR = r;
    if (waitFalls >= 2) waitSince += dt;
    waitFor += dt;
    if (walks && !now && waitSince < CHANGE_AFTER_S && waitFor < CHANGE_WAIT_MOST_S) {
      waitTick = tick;
      return -1;
    }
    // (none within a stride: as `'matched'` makes it, and counted)
    debug.changes[3] += 1;
    debug.changeMissed = data.takes[data.takeOf[into]].name;
    debug.changeGap = gap;
    debug.changeLifted = !same;
    return to;
  }

  /**
   * Move to a frame of the set, the pose and the body's speed carried.
   *
   * @param to The frame (between two frames: a fraction).
   * @param ease How the pose is carried over (see `carry`).
   */
  function jumpTo(to: number, ease: number): void {
    debug.jumpFrom = cursor;
    debug.jumpTo = Math.floor(to);
    waitTick = -2;
    entered = to;
    // The frame gone to is played its own way, at once: a stretch the body is moved over to
    // as its mover has set it; a move-off or a slow-down as `edgeOwn` says; anything else at
    // the set's own pace (what is left on the rate is how far the stride was off its own
    // rate, and eases out as ever).
    const landing = table.gaits.stretchOf[Math.floor(to)];
    if (!(cruise >= 0 && landing === cruise)) {
      const next = landing < 0 && !direction.hold ? edgeOwn(Math.floor(to)) : 1;
      if (next !== ownNow) {
        rate = (rate / ownNow) * next;
        ownNow = next;
      }
    }
    // (a stop of a style: entered at the body's own pace, see `STOP_RATE_LEAST`)
    const into = Math.floor(to);
    // (played as performed, `takesPlayed`: the stop's own clock from its first frame)
    if (
      data.takes[data.takeOf[into]].stopStyle !== undefined &&
      cursor >= 0 &&
      layer.takesPlayed === 'fitted'
    ) {
      const own = Math.hypot(table.rootStep[into * 3], table.rootStep[into * 3 + 1]) * data.fps;
      const goes = Math.hypot(lastVelX, lastVelZ);
      if (own > 0.5 && goes > 0.5) {
        const fit = goes / (own * longerNow);
        rate = ownNow * Math.min(STOP_RATE_MOST, Math.max(MOTION_STOP_RATE_LEAST, fit));
        // (a slower body: held at its own pace until the take has slowed to it)
        stopHeldAt = fit < 1 ? goes : 0;
      }
    } else stopHeldAt = 0;
    cursor = to;
    sample(cursor);
    carry(cursor, ease);
    if (direction.plain) {
      velR.fill(0);
      velP.fill(0);
    }
    // The body's speed is carried too: what it was, less what the new frame gives (as it
    // will be played: at the stride's rate, its steps as long as they are being made).
    const at = Math.floor(to);
    const c = Math.cos(rootYaw);
    const s = Math.sin(rootYaw);
    const perSecond = data.fps * rate * direction.rate;
    const nx = table.rootStep[at * 3] * perSecond * longerNow;
    const nz = table.rootStep[at * 3 + 1] * perSecond * longerNow;
    carryVx = lastVelX - (nx * c + nz * s);
    carryVz = lastVelZ - (-nx * s + nz * c);
    // (a stretch the body goes round turns it by the take's turning less the stretch's own)
    const own =
      cruise >= 0 && table.gaits.stretchOf[at] === cruise ? table.gaits.stretches[cruise].turn : 0;
    carryTurn = lastTurn - (table.rootStep[at * 3 + 2] - own) * perSecond;
    debug.jumps += 1;
  }

  /**
   * Whether a steady stretch is one a body asked to keep going may go round: one with a
   * loop, that goes ahead, of a take that is in the search.
   *
   * @param stretch The stretch.
   * @param gait The gait asked for.
   * @returns Whether it is.
   */
  function goesRound(stretch: MotionStretch, gait: number): boolean {
    if (stretch.gait !== gait || stretch.from < 0) return false;
    if (Math.abs(stretch.turn) * data.fps > STRETCH_TURN) return false;
    // (a take taken out of the search, an action's, is not one to walk on)
    return table.matchable[stretch.from] !== 0;
  }

  /**
   * The most a steady stretch's stride is played faster than it was performed on this set
   * (`motionRateFastest`: a seventh; a sprint's a twentieth, and a fallback take of the
   * sprint not at all).
   *
   * @param stretch The stretch.
   * @returns The rate, 1 or more.
   */
  function fastestOf(stretch: MotionStretch): number {
    return motionRateFastest(table.gaits, stretch.gait, stretch.fallback);
  }

  /**
   * How a gait's steady stretches stand at a speed, into `main` and `mainTake`: whether a
   * take that is no fallback reaches the speed at its own rate (the gait's MAIN band: there
   * a slow take stays a fallback however it is played), and the pace and cadence of the
   * gait's main steady take (the longest loop of a take that is neither a fallback nor
   * retimed: what a walker's own steps a minute at a speed are read from).
   *
   * @param gait The gait.
   * @param speed The speed given, metres a second.
   */
  function mainAt(gait: number, speed: number): void {
    main.table = table;
    main.gait = gait;
    main.speed = speed;
    main.reaches = false;
    mainTake.pace = 0;
    mainTake.cadence = 0;
    const stretches = table.gaits.stretches;
    let longest = 0;
    for (let i = 0; i < stretches.length; i++) {
      const stretch = stretches[i];
      if (stretch.fallback || !goesRound(stretch, gait)) continue;
      // (a curve is no main take of a walk ahead)
      if (Math.abs(stretch.turn) * data.fps > STRETCH_STRAIGHT) continue;
      const played = motionRateFor(speed / Math.max(0.05, stretch.pace), gait, fastestOf(stretch));
      if (Math.abs(played - 1) <= MOTION_RATE_NATURAL + 1e-3) main.reaches = true;
      if (stretch.performed === 1 && stretch.cadence > 0 && stretch.seconds > longest) {
        longest = stretch.seconds;
        mainTake.pace = stretch.pace;
        mainTake.cadence = stretch.cadence;
      }
    }
  }

  /**
   * What a steady stretch costs a body asked to keep going at a speed: how far its stride
   * would have to leave what was performed (see the constants `STRETCH_*`).
   *
   * @param stretch The stretch.
   * @param speed The speed given, metres a second.
   * @param own The rate its frames are played at to begin with: 1 as the set stores them,
   *   `stretch.performed` as they were performed (`mainAt` must have read the gait at this
   *   speed).
   * @returns The cost: 0 for a long stretch of a take that is no fallback, at its own pace.
   */
  function stretchCost(stretch: MotionStretch, speed: number, own = 1): number {
    if (own === 1) {
      const ratio = speed / Math.max(0.05, stretch.pace);
      const steps = motionStrideFor(ratio, stretch.gait);
      const played = motionRateFor(ratio, stretch.gait, fastestOf(stretch));
      const short = 1 - Math.min(1, stretch.seconds / STRETCH_LONG_S);
      return (
        Math.abs(Math.log(played)) +
        STRETCH_STRIDE * Math.abs(Math.log(steps)) +
        STRETCH_MISS * Math.abs(Math.log(ratio / (steps * played))) +
        (stretch.fallback ? STRETCH_FALLBACK : 0) +
        STRETCH_SHORT * short * short
      );
    }
    // As performed: from its performed pace, its loop as long as it then lasts.
    const ratio = speed / Math.max(0.05, stretch.pace * own);
    const steps = motionStrideFor(ratio, stretch.gait);
    const played = motionRateFor(ratio, stretch.gait, fastestOf(stretch));
    const short = 1 - Math.min(1, stretch.seconds / own / STRETCH_LONG_S);
    // (a walker's own steps a minute at this speed, against this stride's as it would play)
    const natural = mainTake.pace > 0 ? mainTake.cadence * Math.sqrt(speed / mainTake.pace) : 0;
    const cadence = stretch.cadence * own * played;
    return (
      Math.abs(Math.log(played)) +
      STRETCH_STRIDE * Math.abs(Math.log(steps)) +
      STRETCH_MISS * Math.abs(Math.log(ratio / (steps * played))) +
      (main.reaches ? STRETCH_FALLBACK : 0) +
      (natural > 0 && cadence > 0 ? STRETCH_CADENCE * Math.abs(Math.log(cadence / natural)) : 0) +
      STRETCH_SHORT * short * short
    );
  }

  /**
   * How a steady stretch is played at a speed: the rate its frames go at before the stride
   * is fitted to the speed. 1 as the set stores them; `stretch.performed` (under 1) when the
   * set plays its take faster than it was performed and the speed is better met from the
   * pace it was performed at: a slow pace is answered with the slow walk that was
   * performed, not with a faster take's steps made short. One rule for the whole layer.
   *
   * @param stretch The stretch.
   * @param speed The speed given, metres a second.
   * @returns 1, or `stretch.performed`.
   */
  function stretchOwn(stretch: MotionStretch, speed: number): number {
    if (stretch.performed === 1) return 1;
    if (main.table !== table || main.gait !== stretch.gait || main.speed !== speed)
      mainAt(stretch.gait, speed);
    return stretchCost(stretch, speed, stretch.performed) < stretchCost(stretch, speed)
      ? stretch.performed
      : 1;
  }

  /**
   * How a frame that is no steady going is played: a move-off, a slow-down to a stand, of a
   * walk the set plays faster than it was performed. It is played the way its take's own
   * steady walk is played at the pace asked (`stretchOwn`; the walk it is heading into, or,
   * slowing to a stand, the walk it comes out of, at the pace the body was going): when that
   * is the pace it was performed at, so is this, frame by frame as slow as the set made it
   * fast (`MotionData.retimed`): the performer's own start and stop. 1 everywhere else.
   *
   * @param f The frame.
   * @returns The rate its frames go at before anything else: 1, or under 1.
   */
  function edgeOwn(f: number): number {
    const retimed = data.retimed;
    const stored = data.asRead;
    if (retimed === undefined || stored === undefined || stored.at[f] < 0) return 1;
    // (where the take stands, or has barely got going, it is as it was read)
    const by = retimed[f];
    if (!(by > 1.005)) return 1;
    const gaits = table.gaits;
    const take = data.takes[data.takeOf[f]];
    let stretch = -1;
    if (gaits.toward[f] === GAIT_STAND)
      for (let g = f; g >= take.first && stretch < 0; g--) stretch = gaits.stretchOf[g];
    else for (let g = f; g <= take.last && stretch < 0; g++) stretch = gaits.stretchOf[g];
    if (stretch < 0) return 1;
    return stretchOwn(gaits.stretches[stretch], wentAt) < 1 ? 1 / by : 1;
  }

  /**
   * The steady stretch a body asked to keep going at a speed should be going round: the
   * one whose stride has to leave what was performed least, of those with a loop that go
   * ahead (see `stretchCost`), each played the way that costs it least (`stretchOwn`). The
   * stretch it is on stays unless another is clearly better.
   *
   * @param gait The gait asked for.
   * @param speed The speed given, metres a second.
   * @param on The stretch the body is on, or -1.
   * @param bearing How far the way asked is off the body's own, radians (left positive): a
   *   body asked to bear a curve's way may go round the curve (`STRETCH_BEARING`).
   * @returns The stretch's index in the set's stretches, or -1 when the set has none.
   */
  function steadyStretch(gait: number, speed: number, on: number, bearing = 0): number {
    const stretches = table.gaits.stretches;
    let best = -1;
    let bestCost = Infinity;
    let onCost = Infinity;
    // (a set's takes come in by parts: the gait is read again each time a stretch is chosen)
    mainAt(gait, speed);
    // Does a straight stretch reach the speed within what a stride may be made? Then the
    // curves are left out (see `STRETCH_STRAIGHT`).
    let straight = false;
    for (let i = 0; i < stretches.length && !straight; i++) {
      const stretch = stretches[i];
      if (!goesRound(stretch, gait)) continue;
      if (Math.abs(stretch.turn) * data.fps > STRETCH_STRAIGHT) continue;
      for (let way = 0; way < 2 && !straight; way++) {
        if (way === 1 && stretch.performed === 1) break;
        const ratio = speed / Math.max(0.05, stretch.pace * (way === 1 ? stretch.performed : 1));
        const reached =
          motionStrideFor(ratio, gait) * motionRateFor(ratio, gait, fastestOf(stretch));
        straight = Math.abs(ratio / reached - 1) < 1e-6;
      }
    }
    for (let i = 0; i < stretches.length; i++) {
      const stretch = stretches[i];
      if (!goesRound(stretch, gait)) continue;
      if (
        straight &&
        Math.abs(stretch.turn) * data.fps > STRETCH_STRAIGHT &&
        !(Math.abs(bearing) >= STRETCH_BEARING && bearing * stretch.turn > 0)
      )
        continue;
      const stored = stretchCost(stretch, speed);
      const cost =
        stretch.performed === 1
          ? stored
          : Math.min(stored, stretchCost(stretch, speed, stretch.performed));
      if (i === on) onCost = cost;
      if (cost < bestCost) {
        best = i;
        bestCost = cost;
      }
    }
    if (on < 0 || onCost === Infinity) return best;
    const own = stretchOwn(stretches[on], speed);
    const played = motionRateFor(
      speed / Math.max(0.05, stretches[on].pace * own),
      gait,
      fastestOf(stretches[on]),
    );
    // (a stretch that would have to change the way it is played, from the pace it was
    // performed at to the set's faster one or back, is not carrying on as it is: its steps
    // a minute would jump as they do between two takes, so it has no more hold than a
    // stride played off its rate)
    const keep =
      !(wayOf === on && own !== wayOwn) && Math.abs(played - 1) <= MOTION_RATE_NATURAL + 1e-3
        ? STRETCH_KEEP_NATURAL
        : STRETCH_KEEP;
    if (bestCost <= onCost - keep) return best;
    wayOf = on;
    wayOwn = own;
    return on;
  }

  const layer: MotionLayer = {
    on: false,
    gate: 1,
    responsiveness: options.responsiveness ?? 0.6,
    naturalness: options.naturalness ?? 0.6,
    turn: options.turn ?? 'quick',
    turnEntry: 'whole',
    turnStarts: options.turnStarts ?? false,
    stopStyle: options.stopStyle ?? 'gradual',
    stopEntry: options.stopEntry ?? 'matched',
    stopFoot: options.stopFoot ?? 'any',
    changeEntry: options.changeEntry ?? 'matched',
    takesPlayed: options.takesPlayed ?? 'fitted',
    stopEnd: options.stopEnd ?? 'corrected',
    turnUnderWay: options.turnUnderWay ?? 'steered',
    get engaged() {
      return engaged;
    },
    get begun() {
      return started;
    },
    offset,
    velocity,
    carried,
    contacts,
    look,
    get speed() {
      return playingSpeed;
    },
    get steadyPace() {
      return steadyPace();
    },
    pace,
    stride: 1,
    turnScale: 1,
    get performing() {
      return performing || playFrom >= 0;
    },
    get standing() {
      return standOnSet ? 'set' : 'own';
    },

    stop: probed,
    stopQuery: scaled,
    stopTravel(frame) {
      probed.frame = -1;
      if (cursor < 0) return 0;
      const at = Math.floor(cursor);
      const gaits = table.gaits;
      if (gaits.now[at] === GAIT_STAND) return 0;
      probe.x = frame.x;
      probe.z = frame.z;
      probe.yaw = frame.yaw;
      // (the query of a stop, as `update` would build it; its scratch is rebuilt by the
      // next real search)
      const side = roundSide;
      buildQuery(probe, frame.yaw, 0);
      roundSide = side;
      const running =
        gaits.now[at] === GAIT_RUN || (gaits.serves[at] & MOTION_SERVES.stopRun) !== 0;
      const stopping =
        MOTION_SERVES.stand |
        (running ? MOTION_SERVES.stopRun : 0) |
        (gaits.now[at] === GAIT_SPRINT ? sprintStop : 0);
      searchMotion(table, query, scaled, probed, Infinity, stopping);
      soonestStop(stopping, probed);
      // (a body already in a stop of a style plays it on: what is left of it is its travel)
      if (data.takes[data.takeOf[at]].stopStyle === undefined) styledStop(running, probed);
      return probed.frame >= 0 ? table.toStand[probed.frame * 2] : -1;
    },
    get table() {
      return table;
    },
    get cursor() {
      return cursor;
    },
    direction,
    debug,

    play(frame) {
      if (frame >= 0 && frame < data.frames) playFrom = Math.floor(frame);
    },

    enterRun(foot, ahead, speed) {
      enterFoot = foot === 0 ? 0 : 1;
      enterAhead = Math.max(0, ahead);
      enterSpeed = Math.max(0, speed);
    },

    setTable(next) {
      if (next === table) return;
      // The same joints in the same order (one skeleton): the last pose written stays, so
      // the first frame of the new set is carried into like any other jump.
      const same =
        next.data.joints.length === data.joints.length &&
        next.data.joints.every((name, j) => name === data.joints[j]);
      if (next.data.joints.length > capacity)
        throw new Error('motion: the new set moves more joints than the layer has room for');
      // The take playing, when the new set has the very same one (the rest of a set that
      // came in parts, a character's own takes laid over the shared set): the body plays
      // on from the same frame, and nothing is seen. Any other set is entered afresh.
      let onto = -1;
      if (same && cursor >= 0 && next.data.fps === data.fps) {
        const at = Math.floor(cursor);
        const playing = data.takes[data.takeOf[at]];
        const takes = next.data.takes;
        for (let i = 0; i < takes.length && onto < 0; i++) {
          const take = takes[i];
          if (take.name !== playing.name || take.last - take.first !== playing.last - playing.first)
            continue;
          // (the same take by its frames, not only by its name)
          const there = take.first + (at - playing.first);
          let alike = true;
          for (let k = 0; k < J * 4 && alike; k++)
            alike = next.data.rotations[there * J * 4 + k] === data.rotations[at * J * 4 + k];
          if (alike) onto = take.first + (cursor - playing.first);
        }
      }
      table = next;
      data = next.data;
      bind();
      if (!same) {
        havePrev = false;
        // (the fingers of another skeleton's joints: as the mixer holds them now)
        noteHands();
      }
      cursor = onto;
      cruise = -1;
      strideOn = -1;
      strideFrames = 0;
      sinceSearch = Infinity;
    },

    restore() {
      for (let j = 0; j < J; j++) {
        if (written[j] === 0) continue;
        const b = bones[j];
        if (b === null) continue;
        const o = j * 4;
        const q = b.quaternion;
        if (q.x === outR[o] && q.y === outR[o + 1] && q.z === outR[o + 2] && q.w === outR[o + 3])
          q.set(baseR[o], baseR[o + 1], baseR[o + 2], baseR[o + 3]);
        written[j] = 0;
      }
      if (hipsWritten) {
        const h = bones[hipsJ];
        if (h !== null) {
          const p = h.position;
          if (p.x === outP[0] && p.y === outP[1] && p.z === outP[2])
            p.set(baseP[0], baseP[1], baseP[2]);
        }
        hipsWritten = false;
      }
    },

    reset() {
      forget();
    },

    update(frame) {
      if (!layer.on || layer.gate <= 0) {
        if (started) forget();
        // (a start in the run asked before this update is for a layer that is open by now)
        enterFoot = -1;
        return;
      }
      // Authored actions keep their directed takes; held locomotion owns only the gait.
      if (frame.facing !== undefined && !direction.hold && direction.jumpTo < 0) {
        if (!wasHeld) {
          forget();
          held.at = -1;
          held.stretch = -1;
        }
        wasHeld = true;
        stepHeldLocomotion(table, frame, held);
        started = true;
        rootX = frame.x;
        rootZ = frame.z;
        rootYaw = frame.facing;
        cursor = held.at;
        engaged = cursor >= 0;
        velocity[0] = carried[0] = frame.vx;
        velocity[1] = carried[1] = frame.vz;
        velocity[2] = carried[2] = 0;
        contacts.fill(0);
        look.fill(0);
        if (engaged) {
          sample(cursor);
          write(Math.max(0, frame.dt));
          const at = Math.floor(cursor),
            take = data.takes[data.takeOf[at]];
          debug.take = take.name;
          debug.frame = cursor - take.first;
          debug.at = at;
          debug.rate = held.rate;
          debug.stretch = held.stretch;
          debug.gait = MOTION_GAIT_NAMES[table.gaits.now[at]];
          debug.toward = debug.gait;
          for (let k = 0; k < 2; k++) contacts[k] = table.down[at * 2 + k] >= 0.5 ? 1 : 0;
        }
        offset[0] = offset[1] = 0;
        offset[2] = wrapAngle(rootYaw - frame.yaw);
        options.onOffset?.(offset[0], offset[1], offset[2]);
        debug.root[0] = rootX;
        debug.root[1] = rootZ;
        debug.root[2] = rootYaw;
        return;
      }
      if (wasHeld) {
        if (!direction.hold && direction.jumpTo < 0) forget();
        wasHeld = false;
      }
      const dt = frame.dt > 0 ? frame.dt : 0;
      tick += 1;
      if (!started) {
        started = true;
        rootX = frame.x;
        rootZ = frame.z;
        rootYaw = frame.yaw;
        lastWay = frame.yaw;
        lastSpeed = 0;
        gameYawWas = frame.yaw;
      }
      // (whether the game is turning its facing this frame, faster than a body drifts round)
      const gameTurning = Math.abs(wrapAngle(frame.yaw - gameYawWas)) > TURNING * dt;
      gameYawWas = frame.yaw;
      // (what the mixer left is noted, for `restore`, where a joint is written: `write`)

      // ---- what the speed asked for comes to: the gait whose takes cover it, the speed given
      const wantSpeed = Math.hypot(frame.vx, frame.vz);
      const gaits = table.gaits;
      motionPaceFor(gaits, wantSpeed > MOVE_MPS ? wantSpeed : 0, served, pace);
      const target = pace.gait;
      served = target;
      const moving = target !== GAIT_STAND;
      const goSpeed = pace.given;
      if (moving) wentAt = goSpeed;
      // ---- a start in the set's run, in step and at speed (`enterRun`): straight onto the
      // steady stretch, where the foot named comes down when the caller said; no move-off
      if (enterFoot >= 0) {
        const foot = enterFoot;
        enterFoot = -1;
        let gait = target;
        let speed = goSpeed;
        if (gait !== GAIT_RUN && gait !== GAIT_SPRINT) {
          // (a walk or nothing is asked: it comes out running all the same, in the run that
          // covers its speed, and the set's own slow-down or stop takes it from there)
          gait = GAIT_RUN;
          speed = enterSpeed;
          for (let i = 0; i < gaits.bands.length; i++) {
            const band = gaits.bands[i];
            if (band.gait === GAIT_RUN)
              speed = Math.min(band.fastest, Math.max(band.slowest, enterSpeed));
          }
        }
        let around = steadyStretch(gait, speed, -1, 0);
        if (around < 0 && moving && gait !== target) {
          // (a set without such a run: the steady stride of the gait asked)
          gait = target;
          speed = goSpeed;
          around = steadyStretch(gait, speed, -1, 0);
        }
        const stretch = around >= 0 ? gaits.stretches[around] : null;
        let down = -1;
        if (stretch !== null && stretch.from >= 0)
          for (let f = stretch.from + 1; f <= stretch.to && down < 0; f++)
            if (table.down[f * 2 + foot] >= 0.5 && table.down[(f - 1) * 2 + foot] < 0.5) down = f;
        if (stretch !== null && down >= 0) {
          const own = stretchOwn(stretch, speed);
          // (its strides as the body travels NOW: they ease to the speed asked from here)
          const ratio = Math.max(speed * 0.5, enterSpeed) / Math.max(0.05, stretch.pace * own);
          rate = own * motionRateFor(ratio, gait, fastestOf(stretch));
          length = motionStrideFor(ratio, gait);
          longerNow = Math.min(1.35, Math.max(0.7, layer.stride * length)) * direction.stride;
          ownNow = own;
          wayOf = around;
          wayOwn = own;
          const span = stretch.to - stretch.from;
          let at = down - enterAhead * data.fps * rate * direction.rate;
          while (at < stretch.from) at += span;
          while (at >= stretch.to) at -= span;
          engaged = true;
          cruise = around;
          // (the body travels at the entry's speed the way it faces: what a later jump
          // carries on from; left at rest, the first search that moved it to another frame
          // took the frame's own travel out again, and the body all but stopped)
          lastVelX = Math.sin(rootYaw) * enterSpeed;
          lastVelZ = Math.cos(rootYaw) * enterSpeed;
          lastTurn = 0;
          // The pose written "last" is the stride's own, a frame back and now: what a later
          // jump is carried from. (Left as the bones' pose at rest, the first search that
          // moved the body on carried it from a stand, with the speed of a body flung from
          // rest into a stride in one frame: its legs flipped for a few frames.)
          const back = data.fps * rate * direction.rate * (dt > 0 ? dt : 1 / 60);
          sample(at - back >= stretch.from ? at - back : at - back + span);
          prev2R.set(srcR);
          prev2P.set(srcP);
          sample(at);
          prevR.set(srcR);
          prevP.set(srcP);
          if (dt > 1e-5) prevDt = dt;
          havePrev = true;
          jumpTo(at, 1);
          // (nothing carried of the pose the bones hold; of the speed, only what the entry's
          // differs from the stride's own by)
          offR.fill(0);
          velR.fill(0);
          calm.fill(1);
          offP.fill(0);
          velP.fill(0);
          carryTurn = 0;
          sinceSearch = 0;
          // (it is at speed from this frame: never taken for a body that has only begun to
          // move, which a way off its heading would send back to a turning move-off)
          playingSpeed = Math.max(enterSpeed, table.rootSpeed[Math.floor(at)]);
          // (the speed it is searched at is no sharp change of what is asked)
          lastSpeed = moving ? goSpeed : 0;
        }
      }
      // (a run slowing into a walk serves a walk only for a body that is running now)
      // (running: or in a run's stop, which a run comes down through at a walk's speed)
      const running =
        cursor >= 0 &&
        (gaits.now[Math.floor(cursor)] === GAIT_RUN ||
          (gaits.serves[Math.floor(cursor)] & MOTION_SERVES.stopRun) !== 0);
      // (a sprint's stop serves a stand only for a body that is sprinting now, or is in it:
      // every moving frame of a sprint's take is the sprint gait's)
      const sprinting = cursor >= 0 && gaits.now[Math.floor(cursor)] === GAIT_SPRINT;
      const serving =
        target === GAIT_SPRINT
          ? MOTION_SERVES.sprint
          : target === GAIT_RUN
            ? MOTION_SERVES.run
            : target === GAIT_WALK
              ? MOTION_SERVES.walk | (running ? MOTION_SERVES.slowToWalk : 0)
              : MOTION_SERVES.stand |
                (running ? MOTION_SERVES.stopRun : 0) |
                (sprinting ? sprintStop : 0);
      // The search compares the path asked for with the takes' own paths, as performed:
      // the speed it asks is kept within what the gait's takes show, and the strides' rate
      // makes up the rest.
      let searchSpeed = goSpeed;
      for (let i = 0; i < gaits.bands.length; i++) {
        const band = gaits.bands[i];
        if (band.gait === target)
          searchSpeed = Math.min(band.fastest, Math.max(band.slowest, goSpeed));
      }
      // A steady stride that reaches the speed given at a rate it may be played at is asked
      // to carry on as it is: nothing better is looked for while it lasts.
      if (moving && cursor >= 0) {
        const here = Math.floor(cursor);
        const ratio = goSpeed / Math.max(0.05, gaits.pace[here]);
        // (a take the set plays faster than it was performed reaches down to its own pace)
        const within = gaits.stretchOf[here];
        const slowest = within >= 0 ? gaits.stretches[within].performed : 1;
        const fastest =
          within >= 0
            ? fastestOf(gaits.stretches[within])
            : motionRateFastest(gaits, target, false);
        if (
          gaits.level[here] === 1 &&
          gaits.now[here] === target &&
          ratio >= slowest * MOTION_RATE_SLOWEST * motionStrideShortest(target) - 0.01 &&
          ratio <= fastest * motionStrideLongest(target) + 0.01
        )
          searchSpeed = gaits.pace[here];
      }

      // ---- does a take have the body?
      const wantYaw =
        frame.facing ?? (wantSpeed > MOVE_MPS ? Math.atan2(frame.vx, frame.vz) : frame.yaw);
      const turn = wrapAngle(wantYaw - rootYaw);
      // (A set with a stand in it has the body always: standing is a take too. So has a body
      // an action directs: its take plays whatever is asked of the walk meanwhile.)
      const onSet = standOnSet && gaits.rests > 0;
      const directed = direction.hold || direction.jumpTo >= 0;
      // (A stop that states a style is played to its stand. A performer who brakes is at
      // rest over the ground before he stands: he is still coming up out of his brake, his
      // feet where they stopped. Handed back to its own stance there, the body is blended up
      // and its feet are drawn back under it. The body is the take's until the take stands,
      // or has no more frames.)
      const here0 = engaged && cursor >= 0 ? Math.floor(cursor) : -1;
      const styledStopping =
        here0 >= 0 &&
        data.takes[data.takeOf[here0]].stopStyle !== undefined &&
        gaits.now[here0] !== GAIT_STAND &&
        table.toStand[here0 * 2] >= 0 &&
        cursor < data.takes[data.takeOf[here0]].last - 1;
      const busy =
        directed ||
        onSet ||
        moving ||
        performing ||
        playFrom >= 0 ||
        spot >= 0 ||
        Math.abs(turn) > TURN_FROM ||
        styledStopping ||
        (engaged && playingSpeed > REST_MPS);
      restFor = busy ? 0 : restFor + dt;
      // Where the body is about to go, for the head and the eyes: they lead from the moment
      // a standing body is asked to go, and whenever the way asked for is well off its facing.
      if (moving && !wasMoving) sinceAsked = 0;
      else if (sinceAsked < LEAD_S) sinceAsked += dt;
      wasMoving = moving;
      look[0] = rootX + Math.sin(wantYaw) * LEAD_M;
      look[1] = headBone !== null ? headBone.matrixWorld.elements[13] : 1.5;
      look[2] = rootZ + Math.cos(wantYaw) * LEAD_M;
      look[3] = moving && (sinceAsked < LEAD_S || Math.abs(turn) > LEAD_TURN) ? 1 : 0;
      if (direction.lookTo[2] > 0) {
        look[0] = direction.lookTo[0];
        look[2] = direction.lookTo[1];
        look[3] = 1;
      }
      // The way round the game's facing is turning the body: it lies between the body's
      // facing and the way asked, to one side of the body. A turn right round that began the
      // other way round (nothing said which way when it was asked) is taken up again that way.
      const lean = wrapAngle(frame.yaw - rootYaw);
      gameSide = Math.abs(lean) > SIDE_FROM && Math.abs(lean) < ROUND ? (lean > 0 ? 1 : -1) : 0;
      const turnedRound = gameSide !== 0 && roundSide !== 0 && gameSide !== roundSide && !roundHeld;
      // What is asked changed sharply: the way to go (while it stands: the way to face), or
      // the speed it is searched at. The game's facing coming round to a way already asked is
      // no change of what is asked, nor is a speed that eases up within its gait.
      const wantPace = moving ? searchSpeed : 0;
      const wayTurn = wrapAngle(wantYaw - lastWay);
      const sharp =
        turnedRound ||
        Math.abs(wayTurn) > SHARP_RAD ||
        Math.hypot(Math.sin(wayTurn) * wantPace, Math.cos(wayTurn) * wantPace - lastSpeed) >
          SHARP_MPS;
      if (sharp || sinceSearch >= searchSeconds) {
        lastWay = wantYaw;
        lastSpeed = wantPace;
      }
      if (busy && !engaged) {
        engaged = true;
        cursor = -1;
        sinceSearch = Infinity;
      } else if (!busy && engaged && restFor >= REST_S) {
        // Come to rest: the body goes back to the mixer's (the character's own idle).
        engaged = false;
        cursor = -1;
        readBones();
        // (settled into, as a move-off is eased into)
        carry(-1, ENTRY_EASE);
        sinceRelease = 0;
        debug.take = '';
      }

      // ---- a performance asked for: carried to its frame, then played through
      if (playFrom >= 0) {
        engaged = true;
        cursor = playFrom;
        playFrom = -1;
        performing = true;
        performed = false;
        sample(cursor);
        carry(cursor, ENTRY_EASE);
        carryVx = 0;
        carryVz = 0;
        carryTurn = 0;
        debug.jumps += 1;
        debug.jumpFrom = -1;
        debug.jumpTo = Math.floor(cursor);
      }
      if (performing && cursor >= 0) {
        const at = Math.floor(cursor);
        const take = data.takes[data.takeOf[at]];
        if (gaits.now[at] !== GAIT_STAND) performed = true;
        // (over when it stands again after having moved, or at the take's end)
        if ((performed && gaits.now[at] === GAIT_STAND) || cursor >= take.last - 1) {
          performing = false;
          layer.stride = 1;
          layer.turnScale = 1;
          sinceSearch = Infinity;
        }
      } else performing = false;

      let waitingTurn = false;
      // ---- a turn on the spot the set marks: a standing body asked to face another way is
      // given one whole, from its first frame to its last, made for the angle asked; nothing
      // is searched for meanwhile, and nothing else turns the body
      if (spot >= 0) {
        const at = cursor >= 0 ? Math.floor(cursor) : -1;
        // (over at its last frame; given up when the body is asked to go, or is taken away)
        if (!engaged || performing || directed || moving || at < 0 || table.turnAt[at] !== spot) {
          spot = -1;
          sinceSearch = Infinity;
        }
      }
      // (asked to face another way while it stands, or while it is coming to a stand: the
      // marked turn that makes the angle, as soon as it stands)
      const turnAsked =
        table.turns.length > 0 &&
        engaged &&
        !moving &&
        !performing &&
        !directed &&
        Math.abs(turn) > TURN_FROM;
      let waiting = false;
      if (!turnAsked || spot >= 0) spotWait = 0;
      if (turnAsked && spot < 0) {
        const pick = spotFor(turn);
        const stood =
          cursor < 0 || (gaits.now[Math.floor(cursor)] === GAIT_STAND && playingSpeed < REST_MPS);
        // (while the game is still turning its facing, a little patience: one turn for the
        // angle it comes to, not one for the first of it and another for the rest)
        if (stood) spotWait += dt;
        if (pick >= 0 && stood && (!gameTurning || spotWait > SPOT_WAIT_S)) {
          spot = pick;
          spotTurned = 0;
          spotAsked = turn * (table.turns[pick].turn >= 0 ? 1 : -1);
          if (spotAsked < 0) spotAsked += 2 * Math.PI;
          spotScale = Math.min(
            SPOT_MOST,
            Math.max(SPOT_LEAST, spotAsked / Math.max(1e-3, Math.abs(table.turns[pick].turn))),
          );
          // (at its first frame; or, asked so, where its turning begins: see `turnEntry`)
          let from = table.turns[pick].from;
          if (layer.turnEntry === 'turning') {
            // (to where the take first turns the body fast, or has turned it a little,
            // whichever comes first: an unhurried turn never turns it fast, and entered
            // where a fast turning would begin it was entered at its END, nothing turned)
            const fast = SPOT_ENTRY_RATE / data.fps;
            const last = table.turns[pick].to - 1;
            let f = from;
            let turned = 0;
            while (f < last && turned < SPOT_ENTRY_TURNED) {
              const by = Math.abs(table.rootStep[f * 3 + 2]);
              if (by >= fast) break;
              turned += by;
              f += 1;
            }
            from = Math.max(from, f - Math.round(SPOT_ENTRY_LEAD_S * data.fps));
          }
          jumpTo(from, cursor < 0 ? ENTRY_EASE : 1);
          sinceSearch = 0;
        } else waiting = pick >= 0 || (stood && gameTurning && spotWait <= SPOT_WAIT_S);
        waitingTurn = waiting;
      }
      if (spot >= 0) {
        const mark = table.turns[spot];
        const side = mark.turn >= 0 ? 1 : -1;
        // What is still asked, going round the turn's own way (followed from frame to frame,
        // so a turn of more than half a turn is not mistaken for one the other way).
        let asked = turn * side;
        while (asked < spotAsked - Math.PI) asked += 2 * Math.PI;
        while (asked > spotAsked + Math.PI) asked -= 2 * Math.PI;
        spotAsked = asked;
        const own = table.turnLeft[Math.floor(cursor)] * side;
        const fit = own > OWN_TURN_LEAST ? Math.max(0, asked) / own : spotScale;
        if (spotTurned < SPOT_BEGUN && (fit > SPOT_MOST + 0.05 || fit < SPOT_LEAST - 0.05)) {
          // (not begun, and the angle asked has outgrown it: the turn that makes it now)
          const pick = spotFor(turn);
          if (pick >= 0 && pick !== spot) {
            spot = pick;
            spotAsked = turn * (table.turns[pick].turn >= 0 ? 1 : -1);
            if (spotAsked < 0) spotAsked += 2 * Math.PI;
            spotScale = Math.min(
              SPOT_MOST,
              Math.max(SPOT_LEAST, spotAsked / Math.max(1e-3, Math.abs(table.turns[pick].turn))),
            );
            jumpTo(table.turns[pick].from, 1);
          }
        } else {
          const most = SPOT_RATE * dt;
          const to = Math.min(SPOT_MOST, Math.max(SPOT_LEAST, fit));
          spotScale += Math.max(-most, Math.min(most, to - spotScale));
        }
      }

      // (a standing body waiting for its marked turn is not searched for: it stands as it is)
      if (engaged && !performing && spot < 0 && !(waitingTurn && cursor < 0)) {
        // ---- the search
        sinceSearch += dt;
        const take = cursor >= 0 ? data.takes[data.takeOf[Math.floor(cursor)]] : null;
        // (a playhead a hair under the frame counts as on it: see `FRAME_ROOM`)
        const atEnd = take !== null && cursor >= take.last - 1 - FRAME_ROOM;
        const at = cursor >= 0 ? Math.floor(cursor) : -1;
        const stands = at < 0 || gaits.now[at] === GAIT_STAND;
        // What may answer. A body standing on the set and asked to stand idles where a take
        // stands on for half a second or more; asked to go, it enters a take at the take's
        // own move-off (a stand it leaves into that gait); a body in motion is answered by
        // frames heading where it is asked.
        let serves = serving;
        let slower = Infinity;
        const resting = onSet && !moving && stands;
        // (a body still standing in the move-off it entered for a turn right round, when the
        // game's facing shows the turn goes the other way round: the other side's move-off)
        const entering =
          moving &&
          stands &&
          gaits.entries[target] > 0 &&
          (onSet || cursor < 0 || (turnedRound && commit > 0));
        // (Asked to face another way while it stands: also the takes' turns on the spot,
        // which step, and so are not places to idle.)
        if (resting)
          serves =
            Math.abs(turn) > TURN_FROM
              ? MOTION_SERVES.rest | MOTION_SERVES.stand
              : MOTION_SERVES.rest;
        else if (entering)
          serves =
            target === GAIT_SPRINT
              ? MOTION_SERVES.enterSprint
              : target === GAIT_RUN
                ? MOTION_SERVES.enterRun
                : MOTION_SERVES.enterWalk;
        else if (cursor < 0) slower = ENTRY_MPS;
        // The frame playing must serve what is asked: a run's slow-down does not serve a
        // walk, a steady walk does not serve a stop, a stand about to move off is no place
        // to idle. When it does not, the body moves on at once to the best frame that does.
        const fits = at >= 0 && (gaits.serves[at] & serves) !== 0;
        // A performance is played through: a body asked to stand that is in a take's own
        // slow-down, stop or stand is left to it (unless it is asked to turn), and a body
        // that has just entered a take's move-off is left to its shift of weight and its
        // first step. Only a sharp change of what is asked looks again.
        const settling = target === GAIT_STAND && fits && Math.abs(turn) <= TURN_FROM;
        if (commit > 0) commit -= dt;
        if (stay > 0) stay -= dt;
        // (a marked turn on the spot is waiting for the body to stand: its stop is played
        // through, and no other take is looked for to turn it)
        // (a sprint's drive-off is played through: two to three seconds from a stand to
        // full speed, in which a search that is merely due would find the other start's
        // drive-off as good at every step and hop between the two)
        const driving =
          target === GAIT_SPRINT && fits && at >= 0 && at < driveOff.length && driveOff[at] === 1;
        const left = settling || commit > 0 || driving || (waiting && fits);
        // What an action directs comes first. Its frame is gone to at once (no search is
        // made for it, so the host's share of searches is neither asked nor counted); while
        // it holds the take nothing is looked for unless the take is over; and the search it
        // asks for when it lets go is one that cannot wait.
        const jumping = direction.jumpTo >= 0;
        const free = !jumping && (!direction.hold || cursor < 0 || atEnd);
        const must =
          free &&
          (cursor < 0 ||
            (atEnd && stay <= 0) ||
            (!fits && stay <= 0) ||
            (sharp && !(waiting && fits)) ||
            direction.release);
        // (a change that waits for its footfall, `changeEntry`: looked for again at once)
        const wants = layer.changeEntry === 'planted' && waitTick === tick - 1;
        const due = free && !left && (sinceSearch >= searchSeconds || wants);
        // A steady walk is one take going round. A body asked to keep going as it is (in
        // its gait and under way, no turn to speak of) is not searched for: it is on the
        // steady stretch whose stride meets the speed with the least change, or moves
        // over to it once, at the same place of its stride, and from the end of that
        // stretch's loop goes on from its start.
        let around = -1;
        if (
          free &&
          !must &&
          !left &&
          moving &&
          at >= 0 &&
          gaits.now[at] === target &&
          (gaits.level[at] === 1 ||
            playingSpeed > (target === GAIT_SPRINT ? UNDER_WAY_SPRINT : UNDER_WAY) * goSpeed) &&
          Math.abs(turn) < STEADY_TURN
        ) {
          const here = gaits.stretchOf[at];
          const on = here >= 0 && gaits.stretches[here].from >= 0 ? here : -1;
          // (a body that has played to the end of the loop it goes round is still on it;
          // one that came to a stretch beyond its loop's end is not on its loop)
          const onLoop = on >= 0 && (cursor < gaits.stretches[on].to || cruise === on) ? on : -1;
          // (chosen as often as a search would be made, and whenever the body is not on it)
          around =
            due || cruise < 0 || cruise !== onLoop
              ? steadyStretch(target, goSpeed, onLoop, turn)
              : cruise;
        }
        // (a search that is merely due waits a frame when the host says this frame has had
        // its share; one that cannot wait is made, and only counted)
        let look = must;
        if (around >= 0) {
          const stretch = gaits.stretches[around];
          const onIt = gaits.stretchOf[at] === around;
          if (onIt && cursor < stretch.to) {
            cruise = around;
            if (due) sinceSearch = 0;
          } else if (onIt && cruise === around) {
            // Round the loop: on from its start, the pose and the body's speed carried.
            jumpTo(stretch.from + Math.min(1, cursor - stretch.to), 1);
            debug.loops += 1;
          } else if (due && (options.mayLook === undefined || options.mayLook(false))) {
            // Over to it: the frame of its loop at the same place of the stride.
            sinceSearch = 0;
            buildQuery(frame, wantYaw, searchSpeed);
            const t0 = typeof performance === 'undefined' ? 0 : performance.now();
            searchMotionStretch(table, query, scaled, match, stretch.from, stretch.to - 1);
            debug.searchMs = (typeof performance === 'undefined' ? 0 : performance.now()) - t0;
            debug.searches += 1;
            debug.cost = match.cost;
            // (entered on the planted feet, `changeEntry`: at a frame that agrees, or not yet)
            let waits = false;
            if (match.frame >= 0) {
              match.frame = plantedChange(match.frame, turn, dt, false);
              waits = match.frame < 0;
            }
            if (waits) {
              // (the take playing goes on as it is)
            } else if (match.frame >= 0) {
              cruise = around;
              // (its stride at once as this stretch is played: the body's speed carries over)
              const own = stretchOwn(stretch, goSpeed);
              ownNow = own;
              wayOf = around;
              wayOwn = own;
              const ratio = goSpeed / Math.max(0.05, stretch.pace * own);
              // (played as performed, `takesPlayed`: the take's own clock and steps)
              const fitted = layer.takesPlayed === 'fitted';
              rate = fitted ? own * motionRateFor(ratio, target, fastestOf(stretch)) : own;
              length = fitted ? motionStrideFor(ratio, target) : 1;
              longerNow =
                (fitted ? Math.min(1.35, Math.max(0.7, layer.stride * length)) : 1) *
                direction.stride;
              jumpTo(match.frame, 1);
            } else cruise = -1;
          }
        } else {
          cruise = -1;
          if (must) options.mayLook?.(true);
          else if (due) look = options.mayLook === undefined || options.mayLook(false);
        }
        if (jumping) {
          sinceSearch = 0;
          // (entered on the planted feet, `changeEntry`: at a frame that agrees; or not yet,
          // and the frame named stays named)
          const go = plantedChange(
            Math.min(data.frames - 1, Math.floor(direction.jumpTo)),
            turn,
            dt,
            atEnd,
          );
          if (go >= 0) {
            jumpTo(go, 1);
            direction.jumpTo = -1;
          }
        } else if (around >= 0) {
          // (nothing more is looked for)
        } else if (look) {
          sinceSearch = 0;
          buildQuery(frame, wantYaw, searchSpeed);
          const t0 = typeof performance === 'undefined' ? 0 : performance.now();
          // A body asked to keep going as it is (moving, already near its speed, no turn
          // to speak of), or to keep standing, prefers a frame with a long way to go.
          const steady = resting
            ? REST_COST
            : moving && cursor >= 0 && playingSpeed > 0.6 * goSpeed && Math.abs(turn) < STEADY_TURN
              ? STEADY_COST
              : 0;
          searchMotion(table, query, scaled, match, slower, serves, steady);
          // (a body that stands, asked to go straight ahead: the move-off that goes there)
          if (entering && cursor < 0 && Math.abs(turn) <= TURN_FROM) entryAhead(serves, match);
          // (A set with no frame that serves it, or none slow enough to enter: the old way.)
          if (match.frame < 0 && cursor < 0)
            searchMotion(table, query, scaled, match, Infinity, serving);
          if (match.frame < 0)
            searchMotion(table, query, scaled, match, cursor < 0 ? ENTRY_MPS : Infinity);
          // (a body in motion asked to stand: a take that comes to a stand, the sooner the better)
          const stopping = target === GAIT_STAND && !stands && !resting;
          if (stopping) soonestStop(serves, match);
          // (a running body, on a set with stops of the style asked: one of those)
          if (stopping && !(at >= 0 && data.takes[data.takeOf[at]].stopStyle !== undefined))
            styledStop(running, match);
          debug.searchMs = (typeof performance === 'undefined' ? 0 : performance.now()) - t0;
          debug.searches += 1;
          debug.cost = match.cost;
          // A turn right round is either way round. Of the two, the move-off whose take
          // makes more of the turn itself: the way round the search was asked first (the
          // game's facing's, when it says), unless the other way round's take leaves
          // clearly less of it (a set that turns round one way only).
          if (entering && roundSide !== 0 && match.frame >= 0) {
            const side = roundSide;
            const leaves = leavesOf(match.frame, side, turn);
            if (leaves > 2 * OWN_TURN_LEAST) {
              roundSide = -side;
              roundHeld = true;
              buildQuery(frame, wantYaw, searchSpeed);
              searchMotion(table, query, scaled, probed, slower, serves, steady);
              if (
                probed.frame >= 0 &&
                leavesOf(probed.frame, -side, turn) < leaves - OWN_TURN_LEAST
              ) {
                match.frame = probed.frame;
                match.cost = probed.cost;
              } else {
                roundSide = side;
                roundHeld = false;
                buildQuery(frame, wantYaw, searchSpeed);
              }
            }
          }
          // Entering: the take is chosen by the match; the frame is its own move-off, a
          // little before its last standing frame (longer for a gentle start: the whole
          // shift of weight; shorter the harder the request is followed).
          let ease = 1;
          // (a sprint's start: the one that gets to the pace asked, see `sprintStart`; a
          // body already standing in a start stays in it)
          if (
            entering &&
            target === GAIT_SPRINT &&
            match.frame >= 0 &&
            !(at >= 0 && gaits.standOf[at] >= 0 && startPace[gaits.standOf[at]] > 0)
          )
            match.frame = sprintStart(match.frame, goSpeed);
          // (a way well off its facing, on a set that states its quick turning starts: the
          // one whose turn serves the way asked; a body already standing in a start stays)
          let own = -1;
          if (
            layer.turnStarts &&
            entering &&
            match.frame >= 0 &&
            Math.abs(turn) > TURN_FROM &&
            !(at >= 0 && gaits.standOf[at] >= 0 && table.starts.ofStand[gaits.standOf[at]] >= 0)
          ) {
            own = turningStart(target, turn);
            if (own >= 0)
              match.frame = gaits.stands[table.starts.values[own + MOTION_START.stand]].last;
          }
          if (entering && match.frame >= 0 && gaits.standOf[match.frame] >= 0) {
            const stand = gaits.stands[gaits.standOf[match.frame]];
            const lead = Math.round(mix(0.5, 0.1, layer.responsiveness) * data.fps);
            // (already in that stand: play on)
            if (at >= stand.first && at <= stand.last) match.frame = at;
            else {
              match.frame = entryOf(match.frame);
              commit = lead / data.fps + ENTRY_COMMIT_S;
              // (a move-off that turns the body the way asked is left to make its turn)
              lookAlong(match.frame, data.takes[data.takeOf[match.frame]].last, 1);
              const toRight = roundSide !== 0 ? roundSide < 0 : turn < 0;
              if (Math.abs(turn) > TURN_FROM && turnAhead[toRight ? 1 : 0] > 2 * OWN_TURN_LEAST)
                commit = Math.max(commit, turnAhead[toRight ? 3 : 2]);
            }
            ease = ENTRY_EASE;
          }
          // A body that stands, or has only begun to move, and is asked to turn: the take's
          // own turn from where that turn begins, played through. (The frame that matches
          // best is in the middle of it, where the performer had already stepped round and
          // the body has not: entered there, the rest of the turn is left to the pull.)
          let turning = false;
          if (
            !entering &&
            match.frame >= 0 &&
            Math.abs(turn) > TURN_FROM &&
            (cursor < 0 || playingSpeed < ENTRY_MPS)
          ) {
            const begins = turnBegins(match.frame, serves, slower);
            turning = begins !== match.frame || turnLasts(begins) > 0;
            match.frame = begins;
          }
          if (match.frame >= 0) {
            let jump = cursor < 0 || atEnd || !fits || direction.release;
            // (the other way round's move-off, when the game's facing has shown the way)
            if (
              entering &&
              turnedRound &&
              data.takeOf[match.frame] !== data.takeOf[Math.floor(cursor)]
            )
              jump = true;
            // (a body already in that turn of that take plays on: it is not taken back to
            // the turn's beginning, however the request has grown meanwhile)
            const inIt =
              turning &&
              cursor >= 0 &&
              data.takeOf[match.frame] === data.takeOf[Math.floor(cursor)] &&
              match.frame <= cursor &&
              turnBegins(Math.floor(cursor), 0, Infinity) <= match.frame;
            // A frame the body was moved to and has just played on from is not gone back to
            // (the best frame that serves is a few frames behind it, in the stretch it has
            // played since): the take plays on, and is looked at again a little later.
            const here2 = cursor >= 0 ? Math.floor(cursor) : -1;
            // (The same at a take's end, where the body stands on its last frame.)
            if (
              jump &&
              here2 >= 0 &&
              (!atEnd || gaits.now[here2] === GAIT_STAND) &&
              !direction.release &&
              entered >= 0 &&
              match.frame >= entered &&
              match.frame <= here2 &&
              here2 - match.frame <= 0.2 * data.fps &&
              data.takeOf[match.frame] === data.takeOf[here2]
            ) {
              jump = false;
              stay = STAY_S;
            } else if (inIt) jump = false;
            else if (!jump) {
              const here = Math.floor(cursor);
              const near =
                data.takeOf[match.frame] === data.takeOf[here] &&
                Math.abs(match.frame - cursor) <= 0.2 * data.fps;
              // (the frame playing is held to its steady way only once that is nearly
              // used up: under a second and a half; else it would hop back every stride)
              const short = gaits.unsteady[here] > STEADY_SHORT ? steady : 0;
              let staying = motionCost(table, here, scaled, short);
              // (a stop is weighed against the stop the body is in: how far each still goes)
              if (stopping) {
                const far = stopBeyond(here, playingSpeed * mix(0.8, 0.25, layer.responsiveness));
                staying += STOP_FAR * far * far;
              }
              jump = !near && match.cost < staying * KEEP;
            }
            // (entered on the planted feet, `changeEntry`: at a frame that agrees, or not yet)
            if (jump) {
              match.frame = plantedChange(match.frame, turn, dt, atEnd);
              jump = match.frame >= 0;
            }
            if (jump) {
              jumpTo(match.frame, ease);
              // (left to its turn: nothing better is looked for until it has made it)
              if (turning) commit = Math.max(commit, turnLasts(match.frame));
              if (own >= 0) {
                // (the start chosen for its turn: its turn made for the way asked, and the
                // take left alone until that turn is made)
                ownScale = ownPick;
                ownTake = data.takeOf[match.frame];
                ownUntil = table.starts.values[own + MOTION_START.made];
                commit = Math.max(commit, (ownUntil - match.frame) / data.fps);
                if (Math.abs(turn) > ROUND) {
                  roundSide = table.starts.values[own + MOTION_START.turn] >= 0 ? 1 : -1;
                  roundHeld = true;
                }
              } else if (Math.abs(turn) > TURN_FROM) fitTurn(match.frame, turn);
            }
          }
          direction.release = false;
        }
      } else cruise = -1;

      if (engaged && cursor >= 0) {
        // ---- play on: the root moves as the take does, then is pulled to the game's place
        const take = data.takes[data.takeOf[Math.floor(cursor)]];
        const f = Math.floor(cursor);
        // A steady stride whose own pace is not the speed given has its STEPS made longer
        // or shorter first, its rate staying within a few hundredths of the take's own;
        // only what the steps' length does not reach is made up by playing the stride
        // faster or slower (never more than a seventh either way; a run's steps are left
        // as performed, so a run is only played faster or slower). Both eased; a
        // move-off, a slow-down and a stop are played as performed.
        // (not while an action directs the take: its clock is the action's; nor while a
        // performance asked for with `play` is played through: it is played as performed)
        const steady =
          !direction.hold &&
          !performing &&
          moving &&
          gaits.level[f] === 1 &&
          gaits.now[f] === target;
        // (the pace of its whole stretch: one rate and one length of step for as long as
        // it lasts, not one that follows the rise and fall of the speed within a stride)
        const within = gaits.stretchOf[f];
        // (a take the set plays faster than it was performed, at a pace near its own: as
        // the performer walked it, the stride fitted from there)
        // (and its move-off and its slow-down to a stand the same way: `edgeOwn`)
        const own =
          steady && within >= 0
            ? stretchOwn(gaits.stretches[within], goSpeed)
            : within < 0 && !direction.hold
              ? edgeOwn(f)
              : 1;
        if (own !== ownNow) {
          if ((own < 1 && ownNow < 1) || Math.abs(own - ownNow) <= 0.02) {
            // Through a move-off or a slow-down the performed pace changes frame by frame
            // (none where the take stands, whole where it walks): followed as it comes.
            if (within < 0) rate *= own / ownNow;
            ownNow = own;
          } else {
            // The same take from here on the other way (its own performed pace, or the
            // set's faster one): its pose is read from other frames, so it is carried as at
            // a jump, and the rate eases over.
            ownNow = own;
            sample(cursor);
            carry(cursor);
          }
        }
        const ownPace = (within >= 0 ? gaits.stretches[within].pace : gaits.pace[f]) * own;
        const ratio = steady ? goSpeed / Math.max(0.05, ownPace) : 1;
        const easing = dt > 0 ? 1 - Math.exp(-dt / 0.15) : 0;
        const fastest =
          within >= 0
            ? fastestOf(gaits.stretches[within])
            : motionRateFastest(gaits, target, false);
        // (a stop of a style a slower body entered: the take at the body's pace until its own
        // brake has slowed it to that pace)
        // (played as performed, `takesPlayed`: the take's own clock, steps and turn)
        const fitted = layer.takesPlayed === 'fitted';
        if (stopHeldAt > 0) {
          const goes = Math.hypot(table.rootStep[f * 3], table.rootStep[f * 3 + 1]) * data.fps;
          if (data.takes[data.takeOf[f]].stopStyle === undefined || goes <= stopHeldAt)
            stopHeldAt = 0;
          else rate = own * Math.max(MOTION_STOP_RATE_LEAST, stopHeldAt / goes);
        }
        if (stopHeldAt === 0)
          rate +=
            ((steady && fitted ? own * motionRateFor(ratio, target, fastest) : own) - rate) *
            easing;
        length += ((steady && fitted ? motionStrideFor(ratio, target) : 1) - length) * easing;
        // (a stretch the body goes round: the take's own slow turning over it is left out,
        // so the body's heading is its own and the game's)
        const round = cruise >= 0 && within === cruise ? gaits.stretches[cruise].turn : 0;
        const frames = Math.min(
          dt * data.fps * rate * direction.rate,
          Math.max(0, take.last - cursor),
        );
        // (how much of the steady stretch it is on the body has played: see `steadyPace`)
        if (within >= 0 && within === strideOn) strideFrames += frames;
        else {
          strideOn = within;
          strideFrames = 0;
        }
        const cos = Math.cos(rootYaw);
        const sin = Math.sin(rootYaw);
        // (the steps' length and the turn as the game has them made: see `stride`; an
        // action's own scale of the strides lies over it)
        const longer =
          (fitted ? Math.min(1.35, Math.max(0.7, layer.stride * length)) : 1) * direction.stride;
        longerNow = longer;
        // (a quick turning start the layer chose itself: its turn as it was made for the
        // way asked, until that turn is made or the body is off the take)
        if (ownTake >= 0 && (data.takeOf[f] !== ownTake || f > ownUntil)) {
          ownTake = -1;
          ownScale = 1;
        }
        const turnier = !fitted
          ? 1
          : spot >= 0
            ? spotScale
            : Math.min(1.6, Math.max(0.5, layer.turnScale)) * ownScale;
        // The take's own travel and turn over this update, in the world. A page's frame no
        // longer than one of the take's: the step of the frame playing, as ever. A longer one
        // (a slow page, a hitch) crosses several of the take's frames: their steps are added
        // up one by one, each along the heading the take has turned the body to by then, so
        // the body travels what the take travels over that time and no more (one frame's step
        // times their number carries a body that was at speed on past the stop the take
        // makes meanwhile, and a turn's first step on along a line).
        let takeX = 0;
        let takeZ = 0;
        let takeTurn = 0;
        if (frames <= 1) {
          const lx = table.rootStep[f * 3] * frames * longer;
          const lz = table.rootStep[f * 3 + 1] * frames * longer;
          takeX = lx * cos + lz * sin;
          takeZ = -lx * sin + lz * cos;
          takeTurn = (table.rootStep[f * 3 + 2] * turnier - round) * frames;
        } else {
          let at = cursor;
          let left = frames;
          while (left > 1e-9) {
            const g = Math.min(take.last, Math.floor(at));
            // (never a step of no length: the walk along the take always ends)
            const part = Math.min(left, Math.max(1e-6, g + 1 - at));
            const c = Math.cos(rootYaw + takeTurn);
            const s = Math.sin(rootYaw + takeTurn);
            const lx = table.rootStep[g * 3] * part * longer;
            const lz = table.rootStep[g * 3 + 1] * part * longer;
            takeX += lx * c + lz * s;
            takeZ += -lx * s + lz * c;
            takeTurn += (table.rootStep[g * 3 + 2] * turnier - round) * part;
            at += part;
            left -= part;
          }
        }
        const beforeX = rootX;
        const beforeZ = rootZ;
        const beforeYaw = rootYaw;
        // (with what a jump carried of the body's speed, dying away over a fifth of a second)
        const fade = dt > 0 ? Math.exp((-dt * Math.LN2) / 0.07) : 0;
        carryVx *= fade;
        carryVz *= fade;
        carryTurn *= fade;
        rootX += takeX + carryVx * dt + direction.shift[0];
        rootZ += takeZ + carryVz * dt + direction.shift[1];
        rootYaw += takeTurn + carryTurn * dt + direction.shift[2];
        direction.shift.fill(0);
        if (spot >= 0) spotTurned += Math.abs(rootYaw - beforeYaw);
        if (dt > 0) {
          lastVelX = (rootX - beforeX) / dt;
          lastVelZ = (rootZ - beforeZ) / dt;
          lastTurn = (rootYaw - beforeYaw) / dt;
          carried[0] = lastVelX;
          carried[1] = lastVelZ;
          carried[2] = lastTurn;
        }
        cursor = Math.min(take.last, cursor + frames);
        playingSpeed = table.rootSpeed[Math.floor(cursor)];
        // Kept to the game's place and facing: a slow pull, and a firm one past the limit.
        const n = layer.naturalness;
        const soft = dt > 0 ? 1 - Math.exp((-dt * Math.LN2) / mix(0.05, 1.5, n)) : 0;
        const firm = dt > 0 ? 1 - Math.exp((-dt * Math.LN2) / 0.08) : 0;
        const ex = frame.x - rootX;
        const ez = frame.z - rootZ;
        const far = Math.hypot(ex, ez);
        const reach = mix(0.02, 1.5, n);
        const pull = far > reach ? soft + ((far - reach) / far) * firm * (1 - soft) : soft;
        rootX += ex * pull;
        rootZ += ez * pull;
        const softYaw = dt > 0 ? 1 - Math.exp((-dt * Math.LN2) / mix(0.05, 1, n)) : 0;
        const swing = wrapAngle(frame.yaw - rootYaw);
        const most = mix(0.1, Math.PI, n);
        const apart = Math.abs(swing);
        // (to the game's facing by the shorter way: a slow pull, a firm one past the limit)
        let step =
          swing *
          (apart > most ? softYaw + ((apart - most) / apart) * firm * (1 - softYaw) : softYaw);
        // A turn the take playing makes by itself is the take's. While it has such a turn
        // still to come, toward the way asked, the pull does not turn the body as well (nor
        // against it): it only closes what the take will leave, and at a time no more than a
        // share of what the take itself turns that frame (nothing while the take's feet
        // still stand before its turn). What is left when the take has made its turn is
        // closed as ever. Not for a stretch the body goes round (its heading is its own and
        // the game's), nor for a game's facing near the body's.
        if (apart > OWN_TURN_FROM && !(cruise >= 0 && within === cruise)) {
          lookAlong(Math.floor(cursor), take.last, turnier);
          const byLeft = turnAhead[0] >= turnAhead[1];
          const side = byLeft ? 1 : -1;
          const own = byLeft ? turnAhead[0] : turnAhead[1];
          // (the way asked, and the game's facing, going round the way the take turns)
          const want = wrapAngle(wantYaw - rootYaw) * side;
          const wantRound = want >= 0 ? want : want + 2 * Math.PI;
          if (own > OWN_TURN_LEAST && wantRound <= Math.PI + OWN_TURN_LEAST) {
            const gameRound = swing * side >= 0 ? apart : 2 * Math.PI - apart;
            const leaves = Math.max(0, Math.min(gameRound, wantRound) - own);
            const share =
              Math.min(1, (apart - OWN_TURN_FROM) / (OWN_TURN_WHOLE - OWN_TURN_FROM)) *
              Math.min(1, (own - OWN_TURN_LEAST) / OWN_TURN_LEAST);
            const took = Math.max(0, (rootYaw - beforeYaw) * side);
            const closes =
              leaves *
              (leaves > most
                ? softYaw + ((leaves - most) / leaves) * firm * (1 - softYaw)
                : softYaw);
            step = (1 - share) * step + share * side * Math.min(closes, took * OWN_TURN_TOP_UP);
          }
        }
        // (a marked turn on the spot, under way or waiting for the body to stand, is the
        // take's alone: the body is not turned over feet that stand)
        if (spot >= 0 || waitingTurn) step = 0;
        rootYaw += step;
        if (dt > 0) {
          velocity[0] = (rootX - beforeX) / dt;
          velocity[1] = (rootZ - beforeZ) / dt;
          velocity[2] = (rootYaw - beforeYaw) / dt;
        }
        sample(cursor);
        write(dt);
        const c = Math.floor(cursor);
        // Between two frames: a landing or a lift falls where the reading crosses a half.
        const c1 = Math.min(take.last, c + 1);
        const part = cursor - c;
        for (let k = 0; k < 2; k++) {
          const d = table.down[c * 2 + k] + (table.down[c1 * 2 + k] - table.down[c * 2 + k]) * part;
          contacts[k] = d >= 0.5 ? 1 : 0;
        }
        debug.take = take.name;
        debug.frame = c - take.first;
        debug.at = c;
        debug.gait = MOTION_GAIT_NAMES[gaits.now[c]];
        debug.toward = MOTION_GAIT_NAMES[gaits.toward[c]];
        debug.retime = take.retime;
        debug.rate = rate;
        debug.own = own;
        debug.stride = length;
        debug.stretch = cruise;
        debug.matched.set(table.ahead.subarray(c * 12, c * 12 + 12));
      } else {
        // ---- the mixer has the body: what is left of the last jump dies away over its pose
        playingSpeed = 0;
        velocity.fill(0);
        carried.fill(0);
        contacts[0] = 0;
        contacts[1] = 0;
        const k = dt > 0 ? 1 - Math.exp((-dt * Math.LN2) / 0.12) : 1;
        rootX += (frame.x - rootX) * k;
        rootZ += (frame.z - rootZ) * k;
        // (Where the set marks its turns on the spot, a standing body is not turned under its
        // feet while the game is turning its facing: the turn that makes the angle follows.)
        if (table.turns.length === 0 || !gameTurning) rootYaw += wrapAngle(frame.yaw - rootYaw) * k;
        lastVelX = 0;
        lastVelZ = 0;
        lastTurn = 0;
        carryVx = 0;
        carryVz = 0;
        carryTurn = 0;
        strideOn = -1;
        strideFrames = 0;
        readBones();
        if (sinceRelease < blendSeconds * 4 * ENTRY_EASE) {
          sinceRelease += dt;
          write(dt);
        } else {
          // Nothing of the layer's is on the body: the pose shown is the mixer's own. It is
          // remembered, so a start is carried from what was shown last frame (the mixer's
          // pose of THIS frame has already moved on to its own walk or run).
          if (havePrev) {
            prev2R.set(prevR);
            prev2P.set(prevP);
          } else {
            prev2R.set(srcR);
            prev2P.set(srcP);
          }
          prevR.set(srcR);
          prevP.set(srcP);
          if (dt > 1e-5) prevDt = dt;
          havePrev = true;
        }
      }
      offset[0] = rootX - frame.x;
      offset[1] = rootZ - frame.z;
      offset[2] = wrapAngle(rootYaw - frame.yaw);
      options.onOffset?.(offset[0], offset[1], offset[2]);
      debug.root[0] = rootX;
      debug.root[1] = rootZ;
      debug.root[2] = rootYaw;
    },
  };
  return layer;
}
