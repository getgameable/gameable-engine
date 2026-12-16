/**
 * getUpLayer — a fallen character gets up as a performer did.
 *
 * A character's physics body lies where it fell. Asked to get up ({@link GetUpLayer.begin}),
 * this layer reads how the body lies off the bones, picks the get-up of its set whose lying
 * pose is nearest ({@link chooseGetUp}), lays that take over the body (turned about the
 * vertical, moved over the ground, its floor the floor under the body) and plays it:
 *
 * - **the way in is eased, never snapped.** The fallen pose is carried into the take's
 *   lying frame by a blend as long as its furthest point has to travel and its most turned
 *   joint has to turn ({@link getUpBlendSeconds}: a metre takes about a second, so does a
 *   turn of 170 degrees), and the take's own clock starts slowly under it, so the limbs are
 *   brought to the take before it asks much of them.
 * - **hands and feet stay where they push.** A hand or a foot the take has planted is held
 *   to the floor ({@link GetUpHolds}, the limb hold): one planted from the start is held
 *   where the fallen body has it, one that comes down later where it comes down. A hold
 *   that would stretch a limb past its reach, or fold a knee or an elbow well away from
 *   where the pose has it (a straight limb held at its end folds at the least shortening),
 *   is let go and taken up again where the pose has it. A plant the take's file STATES (a
 *   pushing hand the clip shows on the floor and the read floats over it) is held ON the
 *   floor under where the pose has the hand, however high the pose has it; where the arm
 *   does not reach the floor (the read has the shoulder higher than the arm is long) the
 *   hand is held as far toward its point as the arm goes, and the gap left is said
 *   (`measures.statedGap`).
 * - **nothing goes under the floor.** A hand or a foot the pose would put under the floor
 *   (a blend between two poses can, and so can a read of a hand that pushes) is kept on it,
 *   and the whole body is lifted by as much as a knee, the trunk or the head would be under.
 * - **the way out is the character's own.** At the take's last frame the body is handed
 *   back: what is left between the take's stance and whatever poses the body now (the
 *   character's own stance, or its takes when it is already asked to move) dies away over
 *   a blend sized the same way. {@link GetUpLayer.place} says where it stands, so the host
 *   can bring the game's place for the character there while it rises.
 * - **up and running.** The body is up enough to be moved before the take's last frame
 *   (`up`, said once: its hips at 85 % of where they stand, its feet on the floor). From
 *   there a host that has a move to make takes the body ({@link GetUpLayer.release}): the
 *   legs go to what moves it over the usual blend, over feet that stay where they stand,
 *   and the rest of the take plays on over the trunk, the arms and the head while it dies
 *   away. And a host that knows a move waits says so ({@link GetUpLayer.hurry}): the part of
 *   the take on the ground then lasts no longer than `shakeOff` seconds. A host that asks
 *   neither gets the take to its last frame, drawn exactly as before.
 * - **straight up into a run.** A take that ends in a run (`style: 'run'`) never stands. The
 *   layer says where the body's own place is at EVERY frame ({@link GetUpLayer.placeNow}),
 *   so the host carries the game's place along with the body instead of sliding it to an end
 *   point; a fifth of a second before one of its running steps (its last with room enough,
 *   an earlier one when the spot it is sent to is near) it hands over (`stood`) and says
 *   how ({@link GetUpLayer.runOff}: which foot comes down at that step, when, how fast):
 *   the host starts the set's own run there in step and at speed, and the rest of the take
 *   dies away over it, both drawn against the same moving place. Such a take is only chosen
 *   when asked ({@link GetUpLayer.begin} or {@link GetUpLayer.switchTo} with `'run'`).
 * - **the quick stand-up.** A set may hold several quick takes (`style: 'quick'`) for one
 *   way of lying: straight onto the feet, ending in a ready stand, each ending facing its own
 *   way (a mirror is another take). Asked with the way the body is to go
 *   ({@link GetUpWay.toward}), the one that ENDS FACING nearest that way is taken, so the
 *   move that follows has least to turn; two that end within 15 degrees of each other on
 *   that: the one that is up sooner (one that keeps a foot on the floor before one that
 *   springs, unless the spring is up a fifth of a second or more sooner); then the nearer
 *   lying pose. And a get-up under way is
 *   changed for a quick one ({@link GetUpLayer.switchTo} with `'quick'`) only when the body
 *   is up at least a fifth of a second sooner by it than by the take it has
 *   (`measures.quickGain`): never slower.
 *
 * The layer writes the whole body (the fingers stay the character's own) after every other
 * layer, and takes its writing off again before the next frame's mixer. With no take that
 * lies as the body does, `begin` answers false and nothing is written: the host keeps the
 * rise it had. Allocation-free after construction.
 */
import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three/webgpu';

import { bindPoseAdjust, type PoseAdjustRecord } from '../poseAdjust';
import { wrapAngle } from '../quat';
import {
  chooseGetUp,
  fitGetUp,
  GETUP_LIMB_POINTS,
  GETUP_RUN_HAND_S,
  GETUP_RUN_TURN_RADPS,
  GETUP_POINTS,
  readGetUpLie,
  SOMA_GETUP_RIG,
  type GetUpClip,
  type GetUpFit,
  type GetUpLie,
  type GetUpLieRead,
  type GetUpRigNames,
  type GetUpRun,
  type GetUpSet,
  type GetUpStyle,
} from './getUpData';

/**
 * Hands and feet held to points in the world: what the layer needs of a limb hold (limbs
 * 0 left hand, 1 right hand, 2 left foot, 3 right foot). `hold` is called every frame a limb
 * is held, with where it must be.
 */
export interface GetUpHolds {
  /**
   * Hold a limb's end at a world point. `atOnce`: at its full weight from the first update
   * (a limb only kept out of the floor: the point is a hair from where it is drawn).
   */
  hold(
    limb: number,
    x: number,
    y: number,
    z: number,
    orient?: ArrayLike<number> | null,
    atOnce?: boolean,
  ): void;
  release(limb: number): void;
  /**
   * Keep a limb's end from being aimed under a height, in height only, until it is at rest
   * again (the limb hold's `keepOver`); `fresh`: only for a hold that began on a limb at
   * rest. A hold without it is never asked.
   */
  keepOver?(limb: number, y: number, fresh?: boolean): void;
  /** Where a limb's end is now, in the world, as the bones stand: fills and returns `out` (x, y, z). */
  endOf(limb: number, out: Float32Array): Float32Array;
}

/**
 * Where a body that gets up is going: asked of a take that ends in a run, which runs off
 * its own way and travels while it plays, and of a quick stand-up, which ends facing a way
 * of its own (of that one only `toward` is read).
 */
export interface GetUpWay {
  /**
   * The way the body is to go, radians about +Y in the world (0 is +Z).
   *
   * Of a quick stand-up (`'quick'`): of the set's quick takes that lie as the body lies, the
   * one that has the body taking its first step this way soonest: the seconds until it is
   * up and the seconds the turn on the spot then costs for what its end facing, once laid
   * over the body, leaves of this way (nothing under 35 degrees, a quarter of a second
   * rising to 0.55 s for a turn right round: `quickTurnSeconds`); two as soon: the one that
   * leaves 15 degrees or more less to turn, else the nearer lying pose. Absent: the one that is up soonest,
   * then the nearer lying pose. Either way a take that keeps a foot on the floor goes before
   * one that springs (its file marks a stretch off the floor, `getup.air`), unless the
   * spring is 0.2 s or more sooner. (A set with one quick take for how the body lies: that
   * one, whatever the way.)
   *
   * Of a take that ends in a run (`'run'`): of the set's takes
   * that end in a run and lie as the body lies, the one that runs off nearest this way; none
   * when, after its turn (below), the way is further off its run than the run can still
   * bend: 45 degrees for a body that is only given a way (a stick), and to a spot (a `room`
   * is given) 10 degrees at most and no more than a bend at `turnRate` reaches in the room
   * left. Absent: the take whose lying pose is nearest.
   * The take chosen is then TURNED toward this way, by 30 degrees at most, about where the
   * body is, and only in frames in which none of its hands and feet is on the floor (from
   * where its hips leave the ground: the lying body is never swung round, a planted limb
   * never dragged or bent against its hold), at 3 radians a second at most; a take with few
   * such frames before its hand-over is turned less. What is left of the way is the run's
   * own bend after the hand-over.
   */
  toward?: number;
  /**
   * The spot the body is sent to, world x and z. Given, the layer reckons the way and the
   * room ITSELF, from where the body lies, and `toward` and `room` are not read: for a take
   * that ends in a run from where that take has the body's own place at its first frame,
   * laid over the body (where its `travel` is counted from); for a quick stand-up from under
   * the body's hips. A host whose own place for the character is not under the body (it
   * stands where the character stood before it fell, or is part-way to where it will stand)
   * says the spot, never a way and a room measured from that place: a body thrown a metre
   * toward a spot two and a half metres from where it stood has a metre and a half of room.
   */
  spot?: readonly [number, number];
  /**
   * Metres to the spot the body is sent to, that way. The take is handed over to the set's
   * own run at the LATEST of its running steps from which the run can still stop before
   * the spot (the step's travel, the run's stop from there and 0.3 m fit the room) and
   * still bend to the way asked: with little room at an early step, with room enough at its
   * last. No such step: the take is not taken. Absent: room enough.
   */
  room?: number;
  /**
   * With a `room`: the metres the set's run still travels when it is stopped at `pace`
   * (metres a second; the host's walk knows: `DirectedWalk.stopRoom`). From a step the body
   * travels faster at, the stop is taken to grow with the square of the speed. Absent: 0.
   */
  stop?: number;
  pace?: number;
  /**
   * How fast the set's run turns a body that is asked to bear off its heading, radians a
   * second: with a `room`, the run after the hand-over reaches a way `a` off its own only
   * when the room left is at least twice its radius (its speed by this) times the sine of
   * `a`. Default 0.64 (37 degrees a second: the tracked set at 4 m/s, bearing right).
   */
  turnRate?: number;
}

/** What a get-up says while it happens. */
export type GetUpEventName = 'started' | 'up' | 'stood' | 'done' | 'cancelled';

/** Options for {@link createGetUpLayer}. */
export interface GetUpLayerOptions {
  /** The rig root: the character's own frame, the bones under it. */
  root: Object3D;
  /** The set's get-ups, read on this rig ({@link buildGetUps}). */
  set: GetUpSet;
  /** Holds hands and feet to the floor, when the character has it. */
  holds?: GetUpHolds | null;
  /**
   * The floor's height under a world point; absent (or where it finds none), the floor the
   * rig stands on.
   */
  ground?: ((x: number, y: number, z: number) => number) | null;
  /** The style asked for when `begin` names none. Default `ordinary`. */
  style?: GetUpStyle;
  /** The furthest a take's lying pose may be from the body's, metres. Default 0.5. */
  maxDistance?: number;
  /** What the rig calls the joints a get-up is read by. Default SOMA's. */
  names?: GetUpRigNames;
  /** Told every event. */
  onEvent?: ((name: GetUpEventName) => void) | null;
  /**
   * The character's own pose adjustment (its package's `poseAdjust`): laid on the take's
   * pose of every joint but the hips (which a get-up places in the world), so the body is
   * handed back to its takes and its own stand without a step. Omit for none.
   */
  poseAdjust?: PoseAdjustRecord | null;
  /**
   * On by default (absent or `true`); `false` switches it off (every frame is then drawn as
   * before there was such a cure). Without it a hand or a foot the layer only keeps out of
   * the floor is eased onto its place as every hold is, and for that moment it can be drawn
   * under the floor: at a push-off the take's own pose has a hand several centimetres under
   * it, and the hold that planted the hand has just let it go. With it such a limb is kept
   * over the floor in HEIGHT from the first frame (the holds' `keepOver`), over the ground
   * it is eased as before, so nothing is moved sideways at once; and a planted limb let go
   * because its hold folded the elbow is kept over the floor in the same frame.
   * `'not-just-held'`: the same, but only for a limb no hold had or was letting go of when
   * the keeping began.
   */
  handsOverFloor?: boolean | 'not-just-held';
  /**
   * On by default (absent or `true`) wherever {@link GetUpLayerOptions.footDown} is given
   * (without it the layer cannot know of a foot and nothing is done); `false` switches it
   * off (every frame is then drawn as before there was such a cure). Without it, while the
   * body is handed back, what is left of the take's last pose dies away over the pose that
   * moves the body now; the take ends in a wide stance, a walk's first step is narrow, and a
   * foot that stands on the floor is drawn across the floor from the one to the other. With
   * it a foot that stands when the body stands, and that the takes moving the body now have
   * on the floor, stays as it stood (its place, its height and its turn) until those takes
   * lift it, then eases to where they have it, in the air; a foot its leg cannot reach any
   * more is let go sooner. The hand-back lasts until both feet are let go and eased out
   * (the blend itself is as long as before). A body nothing moves (it stands in its own
   * stance) is handed back exactly as without it.
   */
  feetStay?: boolean;
  /**
   * The contact comes first (OFF unless `true`; with it off every frame is drawn as before).
   * A hand the take's file states on the floor (`getup.hands`) is ON the floor, and the trunk
   * gives, never the arm's reach:
   *
   * - where the read has the shoulder higher than the arm is long, the SHOULDER comes down
   *   to the hand: the trunk leans about its lowest joint, eased over a few frames, by as
   *   much as brings the shoulder within the arm's reach of the hand's place on the floor
   *   (40 degrees at most); the hand is held straight under where the pose has it, and is
   *   let go for the gap its arm leaves only once the lean has come as far as it goes
   *   (`measures.statedGap` still says that gap);
   * - where the pose has a stated hand, or either elbow, UNDER the floor (a body carried by
   *   its hands with its back in the air, which the set's floor rule presses down), the
   *   whole body comes up until neither is, eased as the lift that keeps a knee or the trunk
   *   out of the floor is: the hand keeps its place and the arm its bend.
   */
  contactFirst?: boolean;
  /**
   * On by default (absent or `true`); `false` switches it off (every frame is then drawn as
   * before there was such a cure). Without it, where the character stands when it is up
   * ({@link GetUpLayer.place}) is where the take's last frame has its HIPS, less where the
   * hips stand over the character's own place at rest. A take ends in a stance of its own,
   * the hips seldom over the middle of the feet, so the stance handed back to stands a
   * hand's width beside the feet and they are drawn across the floor. With it the place is
   * where the take's last frame has the middle between its ANKLES, less that middle at
   * rest: the stance handed back to stands over the feet, and what is left between the two
   * is taken up by the hips, over feet that barely move.
   */
  standOverFeet?: boolean;
  /**
   * For `feetStay`: whether what moves the body now has a foot on the floor (0 the left
   * foot, 1 the right): 1 on the floor, 0 lifted, -1 nothing moves the body (it stands).
   * Asked every frame of the hand-back, after the takes have posed the body.
   */
  footDown?: ((foot: number) => number) | null;
  /**
   * On by default (absent or `true`); `false` switches it off (`up` is never said,
   * {@link GetUpLayer.hurry} and {@link GetUpLayer.release} do nothing, and every frame is
   * drawn as before there was such a thing). With it the layer says `up` once, when the body
   * is up enough to be moved (the clip's `up` frame; at the latest when it stands), and from
   * then a host may take the body out of the rise with `release`. A get-up nobody hurries or
   * releases is drawn exactly as without it.
   */
  upAndRunning?: boolean;
  /**
   * With `upAndRunning`, after {@link GetUpLayer.hurry}: the most seconds the body stays on
   * the ground from the moment it was asked up (the take's lying, propping up and shaking it
   * off, until its hips leave the ground). A take whose part on the ground is longer is
   * entered further in, by a blend sized as the way in is. Default 1; 0: none of it (the body
   * is carried straight into the frame the rise begins at).
   */
  shakeOff?: number;
  /**
   * With `upAndRunning`, after {@link GetUpLayer.hurry}: how many times as fast as performed
   * the rise is played, from the frame the hips leave the ground. Default 1 (as performed).
   */
  riseRate?: number;
}

/** What the layer did, for a measurement and a debug view. */
export interface GetUpMeasures {
  /** How the body lay when it was last asked to get up, and the take chosen (`''`: none fitted). */
  lie: GetUpLie | null;
  take: string;
  /**
   * The style of the take chosen (null: none fitted). Not always the style asked: a style
   * no take of the set fits for how the body lies falls back to an ordinary get-up.
   */
  style: GetUpStyle | null;
  /** The pose distance at the hand-over into the take, and the furthest point's, metres. */
  distance: number;
  furthest: number;
  /** The most any joint is turned against its parent between the fallen pose and the take's lying frame, radians. */
  turn: number;
  /** Seconds the blend into the take lasts. */
  blendSeconds: number;
  /** The turn about the vertical that laid the take over the body, radians. */
  yaw: number;
  /** How far a take that ends in a run is to be turned toward the way asked, radians (0: not), and how far it has been by now. */
  turned: number;
  turnedNow: number;
  /** The furthest point between the take's last pose and the pose handed back to, metres, and that blend's seconds. */
  handDistance: number;
  handSeconds: number;
  /** Per limb (left hand, right hand, left foot, right foot): 1 while the get-up holds it to the floor. */
  readonly holding: Uint8Array;
  /** Per limb: metres its end is from where its hold began, over the ground (0 while it is not held). */
  readonly slid: Float32Array;
  /** Per limb: 1 while it is not planted and only kept from going under the floor. */
  readonly guarding: Uint8Array;
  /**
   * Per limb: 1 while the take's file states it on the floor (`getup.hands`), held or not: a
   * limb stated and not held is one its arm could not reach the floor with.
   */
  readonly stated: Uint8Array;
  /**
   * Per limb: metres its end joint stands over the floor under it as the take's pose has it
   * this frame, before any hold (negative: the pose itself has the joint under the floor).
   */
  readonly posed: Float32Array;
  /** The most any held limb's end was from where its hold began during the last get-up, metres. */
  slidMost: number;
  /**
   * The most a hand its file states on the floor was held OVER it during the last get-up,
   * metres, because its arm did not reach (0: every stated hand reached the floor).
   */
  statedGap: number;
  /** `contactFirst`: the most the trunk was leaned to bring a shoulder down to a stated hand during the last get-up, radians (0 without it). */
  leanMost: number;
  /** Holds let go because the limb would have been stretched too far. */
  letGo: number;
  /** Whether a host said a move waits ({@link GetUpLayer.hurry}) during the last get-up. */
  hurried: boolean;
  /** Seconds of the take left out by `hurry` (its part on the ground cut to `shakeOff`). */
  cut: number;
  /** Seconds from the asking until the body was up enough to be moved (`up`); -1 until then. */
  upSeconds: number;
  /** Seconds from the asking until a host took the body out of the rise (`release`); -1 when none did. */
  releasedSeconds: number;
  /** Whether the take over the body was changed for one of another style on its way ({@link GetUpLayer.switchTo}). */
  switched: boolean;
  /**
   * Seconds sooner the body is up by the quick stand-up the get-up was last changed for than
   * by the take it had, as the layer reckoned it at the change; 0 when it was not changed for
   * one.
   */
  quickGain: number;
  /** Seconds from the asking until a take that ends in a run handed over to the set's run; -1 until then. */
  ranSeconds: number;
}

/** A fallen character's get-up. */
export interface GetUpLayer {
  /** `idle`; `entering` (the fallen pose carried into the take); `rising`; `handing` (the take's last pose dying away over the character's own). */
  readonly state: 'idle' | 'entering' | 'rising' | 'handing';
  /** Whether the get-up has the whole body (entering or rising): the host keeps its other layers off it. */
  readonly active: boolean;
  /**
   * Whether the body is up enough to be moved while the take still has it (rising, `up`
   * said): {@link GetUpLayer.release} hands it over. False without `upAndRunning`.
   */
  readonly movable: boolean;
  /** How far through the get-up the body is, 0 to 1 (1 from the moment it stands). */
  readonly progress: number;
  /**
   * Where the character stands when it is up: world x and z of its own place (the rig's
   * origin), and the way it faces (radians about +Y). Set by `begin`.
   */
  readonly place: Float32Array;
  /**
   * Whether the take that has the body (or has just handed it over) ends in a run: the host
   * then brings the game's place to {@link GetUpLayer.placeNow} every frame, not to
   * {@link GetUpLayer.place}.
   */
  readonly runs: boolean;
  /**
   * With a take that ends in a run: the body's own place this frame (world x and z of the
   * rig's origin, and the way it travels, radians about +Y), from the last `update`.
   */
  readonly placeNow: Float32Array;
  /**
   * With a take that ends in a run: how far the body has come onto its own path, 0 to 1 (1
   * from where its hips are up). The host eases the game's place from where it lay to
   * `placeNow` by it.
   */
  readonly settle: number;
  /**
   * With a take that ends in a run, from `stood`: how the set's run takes over: the foot
   * that comes down at the take's last frame (0 left, 1 right), the seconds until then, and
   * the metres a second it travels then.
   */
  readonly runOff: Float32Array;
  readonly measures: GetUpMeasures;
  /** The set in force. */
  readonly set: GetUpSet;
  /**
   * How the body lies now, read off the bones as they stand.
   *
   * @returns The reading (one object, reused).
   */
  readLie(): Readonly<GetUpLieRead>;
  /**
   * Get up from the pose the bones hold now (the physics body's, as it lies).
   *
   * @param style The style asked; the layer's own when absent.
   * @param way For `'run'`: where the body is going ({@link GetUpWay}). A run nobody can
   *   make from how the body lies (no such take, the wrong way, no room) gets an ordinary one.
   *   For `'quick'`: its `toward` chooses among several quick takes that lie as the body lies.
   * @returns Whether a take was found: false leaves everything as it was.
   */
  begin(style?: GetUpStyle, way?: GetUpWay): boolean;
  /**
   * Change the take for one of another style while the body is still on the ground (before
   * `up`): the pose drawn now is carried into the new take's lying frame as a fallen pose is,
   * and the get-up's clock runs on. Only for a take OF the style asked that lies as the body
   * is drawn now; else nothing changes. For a move that is asked while an ordinary get-up
   * has begun: `switchTo('run')`, and where no run can be made, `switchTo('quick')`.
   *
   * A quick stand-up (`'quick'`) is changed to only when it is NEVER SLOWER: the seconds
   * from now until the body is up are reckoned for the take it has (what is left of it) and
   * for the quick one (its way in and its frames to `up`), the part on the ground of each
   * cut to the shake-off as {@link GetUpLayer.hurry} cuts it, and the take is changed only
   * for a gain of a fifth of a second or more (`measures.quickGain`). A take that ends in a
   * run is never left for one.
   *
   * @param style The style asked.
   * @param way For `'run'`: where the body is going ({@link GetUpWay}). For `'quick'`: its
   *   `toward`, as for {@link GetUpLayer.begin}.
   * @returns Whether the take was changed.
   */
  switchTo(style: GetUpStyle, way?: GetUpWay): boolean;
  /**
   * The way the body would run off, were it asked up into a run now from the pose the bones
   * hold: radians about +Y in the world. Nothing is begun or changed.
   *
   * @param way Where the body is going, as for {@link GetUpLayer.begin}.
   * @returns The way, or NaN when no take that ends in a run can be made from here.
   */
  runWay(way?: GetUpWay): number;
  /** Take last frame's writing off the bones. Before the mixer (and after the limb hold's own restore). */
  restore(): void;
  /**
   * Play on and write the pose. After every other layer; the limb hold runs after this.
   *
   * @param dt Seconds.
   */
  update(dt: number): void;
  /** After the limb hold's own update: read how far each held limb's end is from where its hold began. */
  measure(): void;
  /**
   * A move waits for this body (a walk to a spot is asked, a stick is held): the part of the
   * take on the ground lasts no longer than `shakeOff` seconds from the asking. Where the
   * take would lie longer, the pose drawn now is carried into a later frame of it by a blend
   * sized as the way in is. Asked once or every frame: what is already short enough is left.
   */
  hurry(): void;
  /**
   * Take the body out of the rise: from the next frame the take's legs die away over what
   * poses the body now (over feet that stay where they stand, with `feetStay`), and the rest
   * of the take plays on over the trunk, the arms and the head while it dies away.
   * {@link GetUpLayer.place} is set to where the body stands NOW (over its feet, with
   * `standOverFeet`), and `stood` is said.
   *
   * @returns Whether the body was handed over: only while {@link GetUpLayer.movable}.
   */
  release(): boolean;
  /** Let go at once (the body was floored again). */
  cancel(): void;
  /**
   * Another set's get-ups.
   *
   * @param set The get-ups.
   */
  setSet(set: GetUpSet): void;
}

/** A point travels into the take at about this speed, metres a second, eased; a joint turns at about this, radians a second. */
const BLEND_MPS = 0.9;
const BLEND_RADPS = 3;
const BLEND_LEAST_S = 0.3;
const BLEND_MOST_S = 1.2;
/** The take's own clock comes up to speed over this share of the blend. */
const CLOCK_SHARE = 0.7;
/** A hold that pulls its limb further than this from where the pose has it is let go, metres. */
const HOLD_LEASH = 0.32;
/** A hold that would move the limb's middle joint (the knee, the elbow) further than this off its line is let go, metres. */
const HOLD_FOLD = 0.04;
/** The points of each limb's upper and middle joint (the shoulder and the elbow, the hip joint and the knee). */
const LIMB_UPPER: readonly number[] = [4, 5, 10, 11];
const LIMB_MIDDLE: readonly number[] = [6, 7, 12, 13];
/** A plant the file states is taken up this long before its stretch begins, seconds: the hold eases in, and the hand is on the floor when the stretch does. */
const STATED_LEAD_S = 0.1;
/** ... and is held where the arm reaches with this share of its length at most. */
const STATED_REACH = 0.97;
/** ... and is let go when the arm leaves the hand more than this over the floor, metres. */
const STATED_GAP_MOST = 0.18;
/** A limb let go is not held again for this long, seconds. */
const HOLD_REST_S = 0.35;
/** The fingers, by the joints' names: left as the character holds them. */
const FINGERS = /Thumb|Index|Middle|Ring|Pinky/;
/** The points the body is lifted clear of the floor by: the trunk, the head, the shoulders, the hip joints, the knees. */
const BODY_POINTS: readonly number[] = [0, 1, 2, 4, 5, 10, 11, 12, 13];
/** `contactFirst`: the trunk's lean toward a stated hand comes in over about this, seconds, and is never more than this, radians. */
const LEAN_S = 0.06;
const LEAN_MOST = (40 * Math.PI) / 180;
/**
 * `contactFirst`: the lean goes back over about this, seconds (slower than it comes: at
 * 0.06 s the head came up 27 to 29 cm in 0.067 s when a stated stretch ended).
 */
const LEAN_OUT_S = 0.2;
/** `contactFirst`: the points a lean may bring down to the floor: the chest, the head, the shoulders, the elbows. */
const LEAN_POINTS: readonly number[] = [1, 2, 4, 5, 6, 7];
/** `contactFirst`: a stated hand is not let go for the gap its arm leaves while the lean is further than this from where it is going, radians. */
const LEAN_LAG = (2 * Math.PI) / 180;
/** Seconds the body's lift takes to come in, and to go out. */
const LIFT_IN_S = 0.04;
const LIFT_OUT_S = 0.2;
/** The toes' points of the left and the right foot. */
const GETUP_TOE_POINTS: readonly number[] = [16, 17];
/** `feetStay`: seconds after it stands that the layer waits for something to move the body before it gives a foot up. */
const STAY_WAIT_S = 0.1;
/** `feetStay`: a foot stays no longer than this after the body stands, seconds. */
const STAY_MOST_S = 1.5;
/** `feetStay`: seconds the hand-back goes on after the last foot is let go (the hold's ease out). */
const STAY_OUT_S = 0.3;
/** `feetStay`: a foot whose joint stands higher over the floor than this when the body stands is not on it, metres. */
const STAY_HIGH = 0.25;
/** `feetStay`: a foot the pose has further than this from where it stays is let go, metres. */
const STAY_LEASH = 0.5;
/** The joints whose take dies away first when a move takes the body out of the rise: the hips and the legs. */
const LOWER_BODY = /Hips|Leg|Shin|Foot|Toe/;
/** `release`: the rest of the take dies away over the trunk, the arms and the head in no more than this, seconds. */
const UPPER_MOST_S = 1;
/** `release`: ... and for this long after the take's last frame, seconds. */
const UPPER_AFTER_S = 0.25;
/** The run after a take may still have this far to bend to the way asked, at most and with room enough, radians (45 degrees). */
const RUN_BEND = (45 * Math.PI) / 180;
/** ... and to a spot (a room is given) only this far, radians (10 degrees): a walk that still bends as it arrives ends beside its spot. */
const RUN_BEND_SPOT = (10 * Math.PI) / 180;
/** How fast the set's run turns a body that bears off its heading when the host does not say, radians a second. */
const RUN_TURN_RADPS = 0.64;
/** A take is handed over to the set's run only at a running step the body travels at least this fast at, metres a second: under it the body is not running yet. */
const RUN_HAND_LEAST_MPS = 2.5;
/** ... and travels no further than the room it is given less this, metres. */
const RUN_ROOM = 0.3;
/**
 * At the hand-over of a take that ends in a run the legs, the arms and the hips go to the
 * set's run over what is left of the take (a fifth of a second, in step); the trunk's lean
 * (the spine, the chest, the neck, the head) is eased to the run's over this long, seconds:
 * a body that has just come off the floor leans further forward than the steady run does.
 */
const RUN_TRUNK_S = 0.5;
/** The joints of the trunk's lean. */
const TRUNK = /Spine|Chest|Neck|Head/;
/** `hurry`: a part on the ground that ends within this of what is allowed is left as performed, seconds. */
const HURRY_LEAST_S = 0.15;
/** The share of the way in's blend the take's clock loses while it comes up to speed. */
const CLOCK_LOSS = CLOCK_SHARE / 2;
/**
 * What a turn on the spot costs a body that has just stood up, before its first step: none
 * under 35 degrees (the walk steers that as it moves off), from there a quarter of a second
 * rising to 0.55 s for a turn right round. Measured on the stage with the everyday set's
 * turning takes (a spot 90 degrees to a side: 0.34 to 0.38 s more than a spot ahead; a spot
 * behind: 0.50 to 0.58 s more; a spot 15 to 22 degrees off: nothing more).
 */
const QUICK_TURN_FROM = (35 * Math.PI) / 180;
const QUICK_TURN_LEAST_S = 0.25;
const QUICK_TURN_MOST_S = 0.55;
/** Two quick stand-ups that have the body stepping as soon end facing alike within this of each other, radians: the nearer lying pose then decides. */
const QUICK_FACING_NEAR = (15 * Math.PI) / 180;
/** A get-up under way is changed for a quick stand-up only when the body is up at least this much sooner by it, seconds. */
const QUICK_GAIN_LEAST_S = 0.2;

/**
 * How much of a take the clock of a way in has played by a share of its coming up to speed:
 * the smoother's own integral, 0 at 0 and a half at 1 (in shares of that time).
 *
 * @param x The share, 0 to 1.
 * @returns The take played, in shares of the time the clock takes to come up to speed.
 */
const clockPlayed = (x: number): number => x * x * x * x * (x * (x - 3) + 2.5);

/**
 * How far a limb's middle joint stands off the line from its upper joint to its end, for a
 * limb of two bones whose ends are `d` apart.
 *
 * @param l1 The upper bone's length.
 * @param l2 The lower bone's.
 * @param d Metres from the upper joint to the end.
 * @returns Metres.
 */
function middleOff(l1: number, l2: number, d: number): number {
  const reach = Math.min(l1 + l2, Math.max(Math.abs(l1 - l2) + 1e-6, d));
  const along = (reach * reach + l1 * l1 - l2 * l2) / (2 * reach);
  return Math.sqrt(Math.max(0, l1 * l1 - along * along));
}

const smoother = (u: number): number => {
  const x = Math.min(1, Math.max(0, u));
  return x * x * x * (x * (x * 6 - 15) + 10);
};

/**
 * The seconds a turn on the spot costs a body that has just stood up before it takes its
 * first step toward a way that lies `angle` off where it ends facing: what the choice among
 * several quick stand-ups counts beside how soon each is up.
 *
 * @param angle How far the way is off the end facing, radians (0 to pi).
 * @returns Seconds: 0 under 35 degrees, then 0.25 rising to 0.55 for a turn right round.
 */
export function quickTurnSeconds(angle: number): number {
  const off = Math.min(Math.PI, Math.abs(angle));
  if (off <= QUICK_TURN_FROM) return 0;
  return (
    QUICK_TURN_LEAST_S +
    ((QUICK_TURN_MOST_S - QUICK_TURN_LEAST_S) * (off - QUICK_TURN_FROM)) /
      (Math.PI - QUICK_TURN_FROM)
  );
}

/**
 * How long the blend between two poses lasts, from how far the furthest point has to
 * travel and how far the most turned joint has to turn: the longer of that far at about 0.9
 * metres a second and that turn at about 3 radians a second, never under 0.3 s or over 1.2 s.
 *
 * @param furthest Metres the furthest point travels.
 * @param turn Radians the most turned joint turns against its parent. Default 0.
 * @returns Seconds.
 *
 * @example
 * ```ts
 * import { getUpBlendSeconds } from 'gameable/animation';
 *
 * console.log(getUpBlendSeconds(0.1), getUpBlendSeconds(0.6), getUpBlendSeconds(3)); // 0.3, 0.667, 1.2
 * console.log(getUpBlendSeconds(0.1, Math.PI)); // a joint half a turn off: 1.047
 * ```
 */
export function getUpBlendSeconds(furthest: number, turn = 0): number {
  return Math.min(BLEND_MOST_S, Math.max(BLEND_LEAST_S, furthest / BLEND_MPS, turn / BLEND_RADPS));
}

/**
 * Put a get-up on a character.
 *
 * @param options See {@link GetUpLayerOptions}.
 * @returns The layer.
 *
 * @example
 * ```ts
 * import { buildGetUps, createGetUpLayer, createLimbHold, parseGetUpSources, SOMA_HOLD_LIMBS } from 'gameable/animation';
 *
 * const hold = createLimbHold({ root: rigRoot, limbs: SOMA_HOLD_LIMBS }); // made with the rig at rest
 * hold.on = true;
 * const getUp = createGetUpLayer({
 *   root: rigRoot,
 *   set: buildGetUps(data, parseGetUpSources(json).getups, rigRoot),
 *   holds: hold,
 * });
 * // the physics body lies on the floor and has written the bones:
 * if (!getUp.begin()) console.log('no take lies as the body does: keep the old rise');
 * // every frame: hold.restore(); getUp.restore(); ...the animator...; getUp.update(dt); hold.update(dt);
 * ```
 */
export function createGetUpLayer(options: GetUpLayerOptions): GetUpLayer {
  const root = options.root;
  const holds = options.holds ?? null;
  const ground = options.ground ?? null;
  const onEvent = options.onEvent ?? null;
  const names = options.names ?? SOMA_GETUP_RIG;
  const maxDistance = options.maxDistance ?? 0.5;
  const ownStyle = options.style ?? 'ordinary';
  // (the three cures: on unless switched off by `false`)
  const overFloor = options.handsOverFloor !== false;
  const overFloorFresh = options.handsOverFloor === 'not-just-held';
  const footDown = options.footDown ?? null;
  const feetStay = options.feetStay !== false && footDown !== null;
  const standOverFeet = options.standOverFeet !== false;
  // (up and running: on unless switched off by `false`)
  const early = options.upAndRunning !== false;
  const shakeOff = Math.max(0, options.shakeOff ?? 1);
  const riseRate = Math.max(0.25, options.riseRate ?? 1);
  let set = options.set;
  let data = set.data;

  // ---- the bones the take moves (the set's joints), the fingers left to the character
  let J = 0;
  let bones: (Object3D | null)[] = [];
  let hipsJ = -1;
  let hips: Object3D | null = null;
  /** The rotations written last frame and what was under them, per joint; the same for the hips' place. */
  let wroteQ: Quaternion[] = [];
  let baseQ: Quaternion[] = [];
  let written = new Uint8Array(0);
  /** Per joint: 1 for the hips and the legs. */
  let lower = new Uint8Array(0);
  /** Per joint: 1 for the trunk's lean (the spine, the chest, the neck, the head). */
  let trunk = new Uint8Array(0);
  /** The pose the blend comes from (the fallen pose, then the take's last), per joint. */
  let fromQ: Quaternion[] = [];
  const wroteP = new Vector3();
  const baseP = new Vector3();
  let hipsWritten = false;

  // ---- the body's points, read off the live bones: the chains from the rig's root down
  const chain: Object3D[] = [];
  const chainParent: number[] = [];
  const pointAt = new Int32Array(GETUP_POINTS).fill(-1);
  const add = (node: Object3D): number => {
    const at = chain.indexOf(node);
    if (at >= 0) return at;
    const parent = node.parent !== null && node.parent !== root ? add(node.parent) : -1;
    chain.push(node);
    chainParent.push(parent);
    return chain.length - 1;
  };
  for (const [p, name] of names.points.entries()) {
    const found = root.getObjectByName(name);
    if (found !== undefined && found !== root) pointAt[p] = add(found);
  }
  const chainQ = chain.map(() => new Quaternion());
  const chainP = chain.map(() => new Vector3());

  /** The character's own pose adjustment per joint of the set (null: none on it), or null. */
  let adjustQ: (Quaternion | null)[] | null = null;

  /** Find the set's joints on the rig. */
  function bind(): void {
    J = data.joints.length;
    bones = data.joints.map((name) =>
      FINGERS.test(name) ? null : (root.getObjectByName(name) ?? null),
    );
    hipsJ = data.joints.indexOf(names.hips);
    hips = hipsJ >= 0 ? bones[hipsJ] : null;
    adjustQ = null;
    if (options.poseAdjust !== undefined && options.poseAdjust !== null) {
      const bound = bindPoseAdjust(options.poseAdjust, data.joints, names.hips);
      if (bound.count > 0)
        adjustQ = data.joints.map((_, j) =>
          bound.turned[j] === 1 && j !== hipsJ
            ? new Quaternion(
                bound.turns[j * 4],
                bound.turns[j * 4 + 1],
                bound.turns[j * 4 + 2],
                bound.turns[j * 4 + 3],
              )
            : null,
        );
    }
    wroteQ = bones.map(() => new Quaternion(NaN, NaN, NaN, NaN));
    baseQ = bones.map(() => new Quaternion());
    fromQ = bones.map(() => new Quaternion());
    written = new Uint8Array(J);
    lower = Uint8Array.from(data.joints, (name) => (LOWER_BODY.test(name) ? 1 : 0));
    trunk = Uint8Array.from(data.joints, (name) => (TRUNK.test(name) ? 1 : 0));
  }
  bind();

  // ---- the state
  let state: 'idle' | 'entering' | 'rising' | 'handing' = 'idle';
  let clipAt = -1;
  /** Seconds since the get-up began, and since the hand-back began. */
  let t = 0;
  let handT = 0;
  /** The take's own clock: frames from the clip's first. */
  let cursor = 0;
  let blendSeconds = BLEND_LEAST_S;
  let handSeconds = BLEND_LEAST_S;
  /** Whether the hand-back's blend has been sized (at its first frame). */
  let handSized = false;
  /** The take over the body: the turn about the vertical, the move over the ground, the floor's height. */
  let yaw = 0;
  let cosYaw = 1;
  let sinYaw = 0;
  let moveX = 0;
  let moveZ = 0;
  let floorY = 0;
  /** Metres the whole body is lifted to keep its knees, trunk and head out of the floor. */
  let bodyLift = 0;
  /** `contactFirst`: the trunk's lean now (a turn in the world about its lowest joint), what it is eased toward, and what it left on the joint. */
  const contactFirst = options.contactFirst === true;
  const leanQ = new Quaternion();
  const leanGoal = new Quaternion();
  const leanStep = new Quaternion();
  const leanWroteQ = new Quaternion();
  const leanFromQ = new Quaternion();
  const leanPivot = new Vector3();
  const leanA = new Vector3();
  const leanB = new Vector3();
  const leanAxis = new Vector3();
  let leanWritten = false;
  /** How far the lean still is from what it is eased toward, radians. */
  let leanLag = 0;
  let leanAt = -2;
  const yawQ = new Quaternion();
  /** The hips in the world where the blend comes from: place and rotation. */
  const fromP = new Vector3();
  const fromHipsQ = new Quaternion();
  /**
   * The same against the hips' own parent, as the take's last frame was written: what the
   * hand-back dies away from. Against the rig, not the world: a host moves and turns the
   * character from the moment it stands, and what is left of the take goes with it.
   */
  const handP = new Vector3();
  const handQ = new Quaternion();
  /**
   * Up and running. Seconds since the get-up was asked; whether a host said a move waits;
   * whether `up` was said; whether a host took the body out of the rise (`out`: the take
   * plays on under the hand-back), the seconds its rest dies away over the upper body, and
   * the hips' parent as it stood on the first frame of that hand-back (the rest of the take
   * is played against the rig as it stood then). The hips in the world as last written.
   */
  let spent = 0;
  let hurried = false;
  let cutOnce = false;
  let upSaid = false;
  let out = false;
  let upperSeconds = BLEND_LEAST_S;
  const outInverse = new Matrix4();
  const outQuatInv = new Quaternion();
  const lastP = new Vector3();
  const lastQ = new Quaternion();
  /**
   * A take that ends in a run (null: any other): its path and steps; the body's own place
   * this frame; how the set's run takes over; and what lay between the take's place and the
   * rig's on the first frame of the hand-over (x, z, the turn): the rest of the take is
   * drawn against the rig from there, so nothing steps when the body is handed over.
   */
  let runs: GetUpRun | null = null;
  const placeNow = new Float32Array(3);
  const runOff = new Float32Array(3);
  const runAt = new Float32Array(3);
  let runHandSeconds = 0;
  /** The running step the take is handed over at (an index into its footfalls), and the one `pickRun` found for the take it chose. */
  let handFall = 0;
  let pickedFall = 0;
  /** The way asked as `pickRun` reckoned it for the take it chose: as said, or to the spot from where that take has the body. */
  let pickedToward: number | undefined;
  /** Metres to the spot from where the body is handed over, as `bendAtHand` last found it. */
  let handFar = 0;
  let offX = 0;
  let offZ = 0;
  let offYaw = 0;
  /** The turn of a take that ends in a run toward the way asked: asked in all, and made so far, radians. */
  let turnBy = 0;
  let turnDone = 0;

  // ---- holds
  const holding = new Uint8Array(4);
  /** Per limb, 1 while it is only kept from going under the floor. */
  const guarding = new Uint8Array(4);
  const holdAt = new Float32Array(4 * 3);
  const holdRest = new Float32Array(4);
  /** Per limb, 1 while the take's file states it on the floor; and 1 while the hold in force is such a stated one. */
  const statedNow = new Uint8Array(4);
  const holdStated = new Uint8Array(4);
  const end3 = new Float32Array(3);
  /**
   * `feetStay`, per foot (left, right): 0 not decided yet, 1 it stays where it stood, 2 it
   * was let go (or never stayed); where each stood (world x, y, z) and how it was turned
   * (world, x y z w); whether that was read; seconds since the body stood; seconds of the
   * last foot's ease out still to run.
   */
  const stay = new Uint8Array(2);
  const stayAt = new Float32Array(2 * 3);
  const stayTurn = new Float32Array(2 * 4);
  const stayTurns = [stayTurn.subarray(0, 4), stayTurn.subarray(4, 8)];
  let stoodRead = false;
  let stayT = 0;
  let stayOut = 0;

  // ---- scratch
  const body = new Float32Array(GETUP_POINTS * 3);
  const keptBody = new Float32Array(GETUP_POINTS * 3);
  /** Reused by `pickQuick`: the body's points over its own floor, and each take's seconds. */
  const lowBody = new Float32Array(GETUP_POINTS * 3);
  const quickSeconds = new Float64Array(set.clips.length);
  const live = new Float32Array(GETUP_POINTS * 3);
  const lieRead: GetUpLieRead = { lie: null, heading: 0, faceUp: 0, leftUp: 0, upright: 0 };
  const fit: GetUpFit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
  const runFit: GetUpFit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
  const place = new Float32Array(3);
  const rigWorld = new Matrix4();
  const rigPos = new Vector3();
  const rigQuat = new Quaternion();
  const rigQuatInv = new Quaternion();
  const parentWorld = new Matrix4();
  const parentInverse = new Matrix4();
  const parentQuat = new Quaternion();
  const takeQ = new Quaternion();
  const takeQ1 = new Quaternion();
  const worldQ = new Quaternion();
  const worldP = new Vector3();
  const v = new Vector3();
  const v2 = new Vector3();
  const q = new Quaternion();
  const hipsParentQ = new Quaternion();

  const measures: GetUpMeasures = {
    lie: null,
    take: '',
    style: null,
    distance: 0,
    furthest: 0,
    turn: 0,
    blendSeconds: 0,
    yaw: 0,
    turned: 0,
    turnedNow: 0,
    handDistance: 0,
    handSeconds: 0,
    holding,
    slid: new Float32Array(4),
    guarding,
    stated: statedNow,
    posed: new Float32Array(4),
    slidMost: 0,
    statedGap: 0,
    letGo: 0,
    hurried: false,
    cut: 0,
    upSeconds: -1,
    releasedSeconds: -1,
    switched: false,
    quickGain: 0,
    ranSeconds: -1,
    leanMost: 0,
  };

  /** The rig in the world, fresh. */
  function readRig(): void {
    root.updateWorldMatrix(true, false);
    rigWorld.copy(root.matrixWorld);
    rigWorld.decompose(rigPos, rigQuat, v);
    rigQuatInv.copy(rigQuat).invert();
  }

  /**
   * The body's points in the world as the bones stand now.
   *
   * @param out {@link GETUP_POINTS} points.
   */
  function readPoints(out: Float32Array): void {
    for (let i = 0; i < chain.length; i++) {
      const node = chain[i];
      const p = chainParent[i];
      if (p < 0) {
        chainQ[i].copy(node.quaternion);
        chainP[i].copy(node.position);
      } else {
        chainQ[i].copy(chainQ[p]).multiply(node.quaternion);
        chainP[i].copy(node.position).applyQuaternion(chainQ[p]).add(chainP[p]);
      }
    }
    for (let p = 0; p < GETUP_POINTS; p++) {
      const at = pointAt[p];
      if (at < 0) continue;
      v.copy(chainP[at]).applyMatrix4(rigWorld);
      out[p * 3] = v.x;
      out[p * 3 + 1] = v.y;
      out[p * 3 + 2] = v.z;
    }
  }

  /**
   * The floor's height under a world point.
   *
   * @param x World x.
   * @param z World z.
   * @returns The height.
   */
  function floorUnder(x: number, z: number): number {
    if (ground !== null) {
      const y = ground(x, floorY, z);
      if (Number.isFinite(y) && Math.abs(y - floorY) < 0.6) return y;
    }
    return floorY;
  }

  /**
   * Say an event.
   *
   * @param name What happened.
   */
  function say(name: GetUpEventName): void {
    onEvent?.(name);
  }

  /** Every hold let go. */
  function letGoAll(): void {
    for (let k = 0; k < 4; k++) {
      if (holding[k] === 1 || guarding[k] === 1) holds?.release(k);
      holding[k] = 0;
      guarding[k] = 0;
      holdRest[k] = 0;
      statedNow[k] = 0;
      holdStated[k] = 0;
      measures.slid[k] = 0;
    }
    stay.fill(0);
    stoodRead = false;
    stayT = 0;
    stayOut = 0;
  }

  /**
   * `feetStay`, every frame of the hand-back: a foot that stood when the body stood, and
   * that the takes moving the body have on the floor, is held where it stood until they lift
   * it (or its leg cannot reach, or it has stayed long enough).
   *
   * @param dt Seconds.
   */
  function stayFeet(dt: number): void {
    if (holds === null || footDown === null || !stoodRead) return;
    stayT += dt;
    if (stayOut > 0) stayOut -= dt;
    for (let foot = 0; foot < 2; foot++) {
      if (stay[foot] === 2) continue;
      const k = 2 + foot;
      const p = GETUP_LIMB_POINTS[k] * 3;
      const o = foot * 3;
      const down = footDown(foot);
      if (stay[foot] === 0) {
        // (what moves the body takes a frame or two to have it: until then it says the
        // foot is not on the floor, or that nothing moves the body)
        if (down !== 1 && stayT <= STAY_WAIT_S) continue;
        const high = stayAt[o + 1] - floorUnder(stayAt[o], stayAt[o + 2]);
        if (down !== 1 || high > STAY_HIGH) {
          stay[foot] = 2;
          continue;
        }
        stay[foot] = 1;
        holding[k] = 1;
        holdAt[k * 3] = stayAt[o];
        holdAt[k * 3 + 1] = stayAt[o + 1];
        holdAt[k * 3 + 2] = stayAt[o + 2];
      }
      // Let go when the takes lift it; when the pose has it too far off; when its leg would
      // have to be straight to reach; when it has stayed long enough.
      const up = LIMB_UPPER[k] * 3;
      const mid = LIMB_MIDDLE[k] * 3;
      const reach =
        Math.hypot(
          live[mid] - live[up],
          live[mid + 1] - live[up + 1],
          live[mid + 2] - live[up + 2],
        ) +
        Math.hypot(live[p] - live[mid], live[p + 1] - live[mid + 1], live[p + 2] - live[mid + 2]);
      const asked = Math.hypot(
        stayAt[o] - live[up],
        stayAt[o + 1] - live[up + 1],
        stayAt[o + 2] - live[up + 2],
      );
      const posed = Math.hypot(
        live[p] - live[up],
        live[p + 1] - live[up + 1],
        live[p + 2] - live[up + 2],
      );
      const far = Math.hypot(live[p] - stayAt[o], live[p + 2] - stayAt[o + 2]);
      if (
        down !== 1 ||
        stayT > STAY_MOST_S ||
        far > STAY_LEASH ||
        (asked > reach * 0.995 && asked > posed + 0.01)
      ) {
        stay[foot] = 2;
        holding[k] = 0;
        measures.slid[k] = 0;
        holds.release(k);
        stayOut = STAY_OUT_S;
        continue;
      }
      // (exactly as it stood: its place, its height and its turn)
      holds.hold(k, stayAt[o], stayAt[o + 1], stayAt[o + 2], stayTurns[foot], true);
    }
  }

  /**
   * A point of the take at the cursor, laid over the body, in the world.
   *
   * @param p The point.
   * @param out Filled.
   */
  function takePoint(p: number, out: Vector3): void {
    const clip = set.clips[clipAt];
    const n = clip.last - clip.first;
    const f0 = Math.min(n, Math.floor(cursor));
    const f1 = Math.min(n, f0 + 1);
    const u = cursor - f0;
    const a = (f0 * GETUP_POINTS + p) * 3;
    const b = (f1 * GETUP_POINTS + p) * 3;
    const x = clip.points[a] + (clip.points[b] - clip.points[a]) * u;
    const y = clip.points[a + 1] + (clip.points[b + 1] - clip.points[a + 1]) * u;
    const z = clip.points[a + 2] + (clip.points[b + 2] - clip.points[a + 2]) * u;
    out.set(x * cosYaw + z * sinYaw + moveX, y + floorY, -x * sinYaw + z * cosYaw + moveZ);
  }

  /**
   * A limb that is not planted: only kept from going under the floor (its joint no nearer
   * the floor than the flesh round it; a foot's toes neither), where the pose has it over
   * the ground.
   *
   * @param k The limb.
   */
  function guardLimb(k: number): void {
    if (holds === null) return;
    const p = GETUP_LIMB_POINTS[k];
    let under = 0;
    if (state !== 'handing') {
      const floorHere = floorUnder(live[p * 3], live[p * 3 + 2]);
      under = floorHere + set.thickness[p] * (k >= 2 ? 0.5 : 0.7) - live[p * 3 + 1];
      if (k >= 2) {
        const toe = GETUP_TOE_POINTS[k - 2];
        under = Math.max(under, floorHere + set.thickness[toe] * 0.5 - live[toe * 3 + 1]);
      }
    }
    if (under > 0 && k >= 2) {
      // (a foot is lifted no further than leaves its knee about where the pose has it: a
      // straight leg lifted at the ankle folds its knee, and face down that is into the
      // floor. An arm is lifted as far as it takes: an elbow may give.)
      const up = LIMB_UPPER[k] * 3;
      const mid = LIMB_MIDDLE[k] * 3;
      const l1 = Math.hypot(
        live[mid] - live[up],
        live[mid + 1] - live[up + 1],
        live[mid + 2] - live[up + 2],
      );
      const l2 = Math.hypot(
        live[p * 3] - live[mid],
        live[p * 3 + 1] - live[mid + 1],
        live[p * 3 + 2] - live[mid + 2],
      );
      const dx = live[p * 3] - live[up];
      const dz = live[p * 3 + 2] - live[up + 2];
      const posed = middleOff(l1, l2, Math.hypot(dx, live[p * 3 + 1] - live[up + 1], dz));
      for (let halving = 0; halving < 3 && under > 0.002; halving++) {
        const asked = Math.hypot(dx, live[p * 3 + 1] + under - live[up + 1], dz);
        if (Math.abs(middleOff(l1, l2, asked) - posed) <= HOLD_FOLD) break;
        under = halving === 2 ? 0 : under / 2;
      }
    }
    if (under > 0.002) {
      // (Eased in, as every hold: asked at once it snapped the arm. A hand a plant has
      // just let go stands up to a quarter of a metre from where the pose has it, and a
      // fast hand stopped dead at the floor turns the elbow tens of degrees in a frame.
      // The price is a hand a few centimetres under the floor for a moment at a push-off.)
      guarding[k] = 1;
      holds.hold(k, live[p * 3], live[p * 3 + 1] + under, live[p * 3 + 2]);
      // (`handsOverFloor`: over the ground it is eased as ever, and only its HEIGHT is kept
      // over the floor from this frame on: the ease out of the plant that has just let it
      // go began above this height and is stopped at it, so nothing jumps)
      if (overFloor) holds.keepOver?.(k, live[p * 3 + 1] + under, overFloorFresh);
    } else if (guarding[k] === 1) {
      guarding[k] = 0;
      holds.release(k);
    }
  }

  /**
   * `handsOverFloor`: a hand its plant lets go is kept over the floor, in height, while that
   * hold eases out. The ease runs from where the hold had the hand against the pose, and a
   * pose that comes down fast takes the hand down with it: under the floor for a moment,
   * also where the pose itself has the hand over it (so the guard does not ask).
   *
   * @param k The limb.
   */
  function keepFreed(k: number): void {
    if (!overFloor || overFloorFresh || k >= 2 || holds === null) return;
    const p = GETUP_LIMB_POINTS[k];
    holds.keepOver?.(k, floorUnder(live[p * 3], live[p * 3 + 2]) + set.thickness[p] * 0.7);
  }

  /**
   * Whether the take's file states a hand on the floor at a frame (from a moment before its
   * stretch, as its hold is taken up).
   *
   * @param k The limb (0 or 1: a hand).
   * @param f The frame, from the take's first.
   * @returns Whether it is stated there.
   */
  function statedAt(k: number, f: number): boolean {
    if (clipAt < 0) return false;
    const lead = Math.round(STATED_LEAD_S * data.fps);
    for (const contact of set.clips[clipAt].contacts)
      if (
        contact.limb === k &&
        contact.stated === true &&
        f >= contact.first - lead &&
        f <= contact.last
      )
        return true;
    return false;
  }

  /**
   * `contactFirst`: the shoulder comes down to a hand the file states on the floor. Where
   * the arm does not reach the hand's place on the floor from where the pose has the
   * shoulder, the trunk is leaned about its lowest joint (the hips' child on the way to the
   * chest) by the least turn that brings the shoulder within reach, eased; with no such hand
   * it eases back. Writes the joint and reads the body's points again.
   *
   * @param dt Seconds.
   */
  function leanTrunk(dt: number): void {
    if (leanAt === -2) {
      // (the trunk's lowest joint: found once, from the chest up to the hips' child)
      leanAt = -1;
      let at = pointAt[1];
      while (at >= 0 && chainParent[at] >= 0 && chain[chainParent[at]] !== hips)
        at = chainParent[at];
      if (at >= 0 && chainParent[at] >= 0) leanAt = at;
    }
    if (leanAt < 0) return;
    leanGoal.identity();
    if ((state === 'entering' || state === 'rising') && holds !== null) {
      const f = Math.floor(cursor);
      // (the points were read before the body was lifted clear of the floor: the joint too)
      leanPivot.copy(chainP[leanAt]).applyMatrix4(rigWorld);
      leanPivot.y += bodyLift;
      for (let pass = 0; pass < 2; pass++)
        for (let k = 0; k < 2; k++) {
          if (!statedAt(k, f)) continue;
          const p = GETUP_LIMB_POINTS[k] * 3;
          const up = LIMB_UPPER[k] * 3;
          const mid = LIMB_MIDDLE[k] * 3;
          const reach =
            (Math.hypot(
              live[mid] - live[up],
              live[mid + 1] - live[up + 1],
              live[mid + 2] - live[up + 2],
            ) +
              Math.hypot(
                live[p] - live[mid],
                live[p + 1] - live[mid + 1],
                live[p + 2] - live[mid + 2],
              )) *
            STATED_REACH;
          // (the hand's place on the floor: where its hold has it, else under where it is posed)
          const o = k * 3;
          const held = holding[k] === 1 && holdStated[k] === 1;
          const tx = held ? holdAt[o] : live[p];
          const tz = held ? holdAt[o + 2] : live[p + 2];
          const ty = held
            ? holdAt[o + 1]
            : floorUnder(tx, tz) + set.thickness[GETUP_LIMB_POINTS[k]];
          // (the shoulder as the lean reckoned so far has it)
          leanA
            .set(live[up], live[up + 1], live[up + 2])
            .sub(leanPivot)
            .applyQuaternion(leanGoal);
          leanB.set(tx, ty, tz).sub(leanPivot);
          const la = leanA.length();
          const lb = leanB.length();
          if (la < 1e-4 || lb < 1e-4) continue;
          if (leanA.distanceTo(leanB) <= reach) continue;
          const between = leanA.angleTo(leanB);
          const c = (la * la + lb * lb - reach * reach) / (2 * la * lb);
          const by = c >= 1 ? between : between - Math.acos(Math.max(-1, c));
          leanAxis.crossVectors(leanA, leanB);
          if (by <= 0 || leanAxis.lengthSq() < 1e-12) continue;
          leanGoal.premultiply(leanStep.setFromAxisAngle(leanAxis.normalize(), by));
        }
      // (never more than 40 degrees in all)
      const all = 2 * Math.acos(Math.min(1, Math.abs(leanGoal.w)));
      if (all > LEAN_MOST) leanGoal.copy(leanStep.identity().slerp(leanGoal, LEAN_MOST / all));
    }
    // It follows the hands quickly, which way it points and how far (a hand is on the floor
    // now), and what no stated hand asks of it any more is let out slowly: the trunk is not
    // thrown up, and the head with it, when a stated stretch ends.
    if (dt > 0) {
      const was = 2 * Math.acos(Math.min(1, Math.abs(leanQ.w)));
      leanStep.copy(leanQ);
      leanQ.slerp(leanGoal, 1 - Math.exp(-dt / LEAN_S));
      leanLag = leanQ.angleTo(leanGoal);
      const now = 2 * Math.acos(Math.min(1, Math.abs(leanQ.w)));
      const least = was * Math.exp(-dt / LEAN_OUT_S);
      if (now < least) {
        // (no less than it was a moment ago, less the slow way out: about the way it points now)
        if (now > 1e-5) {
          const s = (leanQ.w < 0 ? -1 : 1) / Math.sin(now / 2);
          leanQ.setFromAxisAngle(
            leanAxis.set(leanQ.x * s, leanQ.y * s, leanQ.z * s).normalize(),
            least,
          );
        } else leanQ.identity().slerp(leanStep, least / was);
      }
    } else leanLag = leanQ.angleTo(leanGoal);
    const lean = 2 * Math.acos(Math.min(1, Math.abs(leanQ.w)));
    if (lean < 1e-4) {
      leanQ.identity();
      return;
    }
    if (lean > measures.leanMost) measures.leanMost = lean;
    // Onto the joint: the world's turn into the frame of its parent.
    const node = chain[leanAt];
    q.copy(rigQuat).multiply(chainQ[chainParent[leanAt]]);
    leanFromQ.copy(node.quaternion);
    leanStep.copy(q).invert().multiply(leanQ).multiply(q).multiply(node.quaternion);
    node.quaternion.copy(leanStep);
    leanWroteQ.copy(node.quaternion);
    leanWritten = true;
    readPoints(live);
    // The lean must not press a shoulder, an elbow, the chest or the head into the floor:
    // the body comes up by what it would (the lean is eased, so this is too).
    let under = 0;
    for (const p of LEAN_POINTS)
      under = Math.max(
        under,
        floorUnder(live[p * 3], live[p * 3 + 2]) + set.thickness[p] * 0.6 - live[p * 3 + 1],
      );
    if (under > 0 && hips !== null) {
      hips.getWorldPosition(v);
      v.y += under;
      hips.position.copy(v.applyMatrix4(parentInverse));
      wroteP.copy(hips.position);
      for (let p = 0; p < GETUP_POINTS; p++) live[p * 3 + 1] += under;
    }
  }

  /**
   * Hold the limbs the take has planted, where they are drawn when their plant begins.
   *
   * @param dt Seconds.
   */
  function holdLimbs(dt: number): void {
    if (holds === null || clipAt < 0) return;
    const clip = set.clips[clipAt];
    const f = Math.floor(cursor);
    for (let k = 0; k < 4; k++) {
      // (`feetStay`: a foot that stays where it stood is `stayFeet`'s)
      if (k >= 2 && stay[k - 2] === 1) continue;
      const p = GETUP_LIMB_POINTS[k];
      let planted = false;
      // (a plant the file states: taken up a moment before its stretch, so it has eased in)
      let stated = false;
      statedNow[k] = 0;
      if (state === 'entering' || state === 'rising')
        for (const contact of clip.contacts) {
          if (contact.limb !== k) continue;
          const lead = contact.stated === true ? Math.round(STATED_LEAD_S * data.fps) : 0;
          if (f < contact.first - lead || f > contact.last) continue;
          planted = true;
          if (contact.stated === true) {
            stated = true;
            if (f >= contact.first) statedNow[k] = 1;
          }
        }
      if (holdRest[k] > 0) holdRest[k] -= dt;
      // (a plant of the read's that runs into a stated one goes on as the stated one)
      if (stated && holding[k] === 1) holdStated[k] = 1;
      const o = k * 3;
      measures.posed[k] = live[p * 3 + 1] - floorUnder(live[p * 3], live[p * 3 + 2]);
      if (planted && holding[k] === 0 && holdRest[k] <= 0) {
        // Held where it is drawn now: on the floor under it. (At the entry that is where the
        // fallen body has it: `begin` took those up already.)
        holding[k] = 1;
        holdStated[k] = stated ? 1 : 0;
        holdAt[o] = live[p * 3];
        holdAt[o + 2] = live[p * 3 + 2];
        holdAt[o + 1] = floorUnder(holdAt[o], holdAt[o + 2]) + set.thickness[p];
        measures.slid[k] = 0;
        if (stated) {
          // The pose may have the hand well over the floor (the read floats it): the point
          // under it is taken where the arm reaches the floor, nearer under the shoulder
          // when straight under the hand is too far; out of reach even there, it is not held.
          const up = LIMB_UPPER[k] * 3;
          const mid = LIMB_MIDDLE[k] * 3;
          const arm =
            Math.hypot(
              live[mid] - live[up],
              live[mid + 1] - live[up + 1],
              live[mid + 2] - live[up + 2],
            ) +
            Math.hypot(
              live[p * 3] - live[mid],
              live[p * 3 + 1] - live[mid + 1],
              live[p * 3 + 2] - live[mid + 2],
            );
          // (`contactFirst`: straight under the hand: the shoulder comes down to it)
          let reached = contactFirst;
          for (let pass = 0; pass < 9 && !reached; pass++) {
            holdAt[o + 1] = floorUnder(holdAt[o], holdAt[o + 2]) + set.thickness[p];
            reached =
              Math.hypot(
                holdAt[o] - live[up],
                holdAt[o + 1] - live[up + 1],
                holdAt[o + 2] - live[up + 2],
              ) <=
              arm * STATED_REACH;
            if (!reached) {
              holdAt[o] += (live[up] - holdAt[o]) * 0.25;
              holdAt[o + 2] += (live[up + 2] - holdAt[o + 2]) * 0.25;
            }
          }
          // (out of reach even nearly under the shoulder: the read has the shoulder higher
          // than the arm is long. Held all the same, toward that point: see below.)
        }
      } else if (!planted && holding[k] === 1) {
        holding[k] = 0;
        holds.release(k);
        keepFreed(k);
        measures.slid[k] = 0;
      }
      if (holding[k] === 0) {
        guardLimb(k);
        continue;
      }
      guarding[k] = 0;
      // The pose's own place for the limb: too far from the hold, the hold is let go (and
      // taken up again where the pose has it, after a moment).
      const pull = Math.hypot(
        live[p * 3] - holdAt[o],
        live[p * 3 + 1] - holdAt[o + 1],
        live[p * 3 + 2] - holdAt[o + 2],
      );
      // The limb from its upper joint to its end: as the pose has it, and as the hold would.
      const up = LIMB_UPPER[k] * 3;
      const mid = LIMB_MIDDLE[k] * 3;
      const l1 = Math.hypot(
        live[mid] - live[up],
        live[mid + 1] - live[up + 1],
        live[mid + 2] - live[up + 2],
      );
      const l2 = Math.hypot(
        live[p * 3] - live[mid],
        live[p * 3 + 1] - live[mid + 1],
        live[p * 3 + 2] - live[mid + 2],
      );
      const posed = Math.hypot(
        live[p * 3] - live[up],
        live[p * 3 + 1] - live[up + 1],
        live[p * 3 + 2] - live[up + 2],
      );
      const asked = Math.hypot(
        holdAt[o] - live[up],
        holdAt[o + 1] - live[up + 1],
        holdAt[o + 2] - live[up + 2],
      );
      const beyond = asked > (l1 + l2) * 0.99 && asked > posed + 0.01;
      const folds = middleOff(l1, l2, asked) - middleOff(l1, l2, posed) > HOLD_FOLD;
      if (holdStated[k] === 1) {
        // A plant the file states is on the floor however far the read has the hand from it
        // and however its elbow must give. Where the arm does not reach its point on the
        // floor (the read has the shoulder too high), the hand is held as far toward it as
        // the arm goes: the gap that is left is the read's, and is measured
        // (`statedGap`). Let go only when that gap is more than a hand's length.
        const reach = (l1 + l2) * STATED_REACH;
        const part = asked > reach ? reach / asked : 1;
        const x = live[up] + (holdAt[o] - live[up]) * part;
        const y = live[up + 1] + (holdAt[o + 1] - live[up + 1]) * part;
        const z = live[up + 2] + (holdAt[o + 2] - live[up + 2]) * part;
        const gap = y - holdAt[o + 1];
        // (`contactFirst`: not while the trunk is still coming down to it)
        if (gap > STATED_GAP_MOST && !(contactFirst && leanLag > LEAN_LAG)) {
          holding[k] = 0;
          holdStated[k] = 0;
          holdRest[k] = HOLD_REST_S;
          holds.release(k);
          keepFreed(k);
          measures.letGo += 1;
          measures.slid[k] = 0;
          continue;
        }
        if (statedNow[k] === 1 && gap > measures.statedGap) measures.statedGap = gap;
        holds.hold(k, x, y, z);
        continue;
      }
      if (pull > HOLD_LEASH || beyond || folds) {
        holding[k] = 0;
        holdRest[k] = HOLD_REST_S;
        holds.release(k);
        keepFreed(k);
        measures.letGo += 1;
        measures.slid[k] = 0;
        // (`handsOverFloor`: kept out of the floor from this frame, not the next)
        if (overFloor && !overFloorFresh) guardLimb(k);
        continue;
      }
      // A foot's joint rises with its heel: never under the height it has flat on the floor.
      takePoint(p, v2);
      const y = k >= 2 ? Math.max(holdAt[o + 1], v2.y) : holdAt[o + 1];
      holds.hold(k, holdAt[o], y, holdAt[o + 2]);
    }
  }

  /** The get-up is over: nothing playing, nothing held. */
  function idle(): void {
    letGoAll();
    leanQ.identity();
    leanLag = 0;
    state = 'idle';
    clipAt = -1;
    t = 0;
    handT = 0;
    cursor = 0;
    spent = 0;
    hurried = false;
    cutOnce = false;
    upSaid = false;
    out = false;
    runs = null;
  }

  /**
   * A take that is to be turned toward the way asked: a frame's share of the turn, about
   * where the body is now (that point of the take stays where it is in the world), in a
   * frame in which the take may be turned (`GetUpRun.free`) and nothing holds a hand or a
   * foot to the floor.
   *
   * @param dt Seconds.
   */
  function turnOn(dt: number): void {
    if (turnBy === turnDone || runs === null || clipAt < 0) return;
    const clip = set.clips[clipAt];
    const n = clip.last - clip.first;
    const f0 = Math.min(n, Math.floor(cursor));
    if (runs.free[f0] !== 1) return;
    if (holding[0] + holding[1] + holding[2] + holding[3] > 0) return;
    const most = GETUP_RUN_TURN_RADPS * dt;
    const by = Math.min(most, Math.max(-most, turnBy - turnDone));
    if (by === 0) return;
    const f1 = Math.min(n, f0 + 1);
    const u = cursor - f0;
    const px = runs.path[f0 * 3] + (runs.path[f1 * 3] - runs.path[f0 * 3]) * u;
    const pz = runs.path[f0 * 3 + 1] + (runs.path[f1 * 3 + 1] - runs.path[f0 * 3 + 1]) * u;
    const atX = px * cosYaw + pz * sinYaw + moveX;
    const atZ = -px * sinYaw + pz * cosYaw + moveZ;
    yaw += by;
    turnDone += by;
    cosYaw = Math.cos(yaw);
    sinYaw = Math.sin(yaw);
    moveX = atX - (px * cosYaw + pz * sinYaw);
    moveZ = atZ - (-px * sinYaw + pz * cosYaw);
    yawQ.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    measures.turnedNow = turnDone;
  }

  /**
   * Where a take that ends in a run has the body's own place at the cursor, in the world.
   *
   * @param to Filled: x, z, the way it travels.
   */
  function runPlace(to: Float32Array): void {
    if (runs === null || clipAt < 0) return;
    const clip = set.clips[clipAt];
    const n = clip.last - clip.first;
    const f0 = Math.min(n, Math.floor(cursor));
    const f1 = Math.min(n, f0 + 1);
    const u = cursor - f0;
    const path = runs.path;
    const x = path[f0 * 3] + (path[f1 * 3] - path[f0 * 3]) * u;
    const z = path[f0 * 3 + 1] + (path[f1 * 3 + 1] - path[f0 * 3 + 1]) * u;
    to[0] = x * cosYaw + z * sinYaw + moveX;
    to[1] = -x * sinYaw + z * cosYaw + moveZ;
    to[2] = wrapAngle(path[f0 * 3 + 2] + (path[f1 * 3 + 2] - path[f0 * 3 + 2]) * u + yaw);
  }

  /**
   * How far the set's run still has to bend to reach a spot from where a take that ends in
   * a run hands the body over at one of its running steps: the way to the spot from the
   * body's own place where it is handed over (a fifth of a second before that step,
   * {@link GETUP_RUN_HAND_S}), against the way it travels there, the take turned toward the
   * way asked as far as it can be by then (as {@link turnOn} turns it when nothing holds a
   * hand or a foot). The bend `pickRun` reads first is measured from the take's START, where
   * the spot is further off and the take's path has not yet curved: a take 7 degrees off the
   * spot there can hand the body over 12 degrees off it. `handFar` is then the metres to the
   * spot from where the body is handed over.
   *
   * @param clip The take (one that ends in a run).
   * @param over Its fit over the body.
   * @param fall The running step, an index into its footfalls.
   * @param toward The way asked, from the take's start, radians (undefined: it is not turned).
   * @param spot The spot, world x and z.
   * @returns Radians, 0 or more.
   */
  function bendAtHand(
    clip: GetUpClip,
    over: GetUpFit,
    fall: number,
    toward: number | undefined,
    spot: readonly [number, number],
  ): number {
    const run = clip.run;
    if (run === null) return 0;
    const step = run.footfalls[fall];
    const hand = Math.max(1, step.frame - Math.round(GETUP_RUN_HAND_S * data.fps));
    const turn =
      toward === undefined
        ? 0
        : Math.min(step.turn, Math.max(-step.turn, wrapAngle(toward - (run.way + over.yaw))));
    const most = GETUP_RUN_TURN_RADPS / data.fps;
    let at = over.yaw;
    let x = over.x;
    let z = over.z;
    let turned = 0;
    for (let f = 0; f < hand && turned !== turn; f++) {
      if (run.free[f] !== 1) continue;
      // (about where the body is in that frame: that point of the take stays where it is)
      const by = Math.min(most, Math.max(-most, turn - turned));
      const px = run.path[f * 3];
      const pz = run.path[f * 3 + 1];
      const wx = px * Math.cos(at) + pz * Math.sin(at) + x;
      const wz = -px * Math.sin(at) + pz * Math.cos(at) + z;
      at += by;
      turned += by;
      x = wx - (px * Math.cos(at) + pz * Math.sin(at));
      z = wz - (-px * Math.sin(at) + pz * Math.cos(at));
    }
    const hx = run.path[hand * 3] * Math.cos(at) + run.path[hand * 3 + 1] * Math.sin(at) + x;
    const hz = -run.path[hand * 3] * Math.sin(at) + run.path[hand * 3 + 1] * Math.cos(at) + z;
    handFar = Math.hypot(spot[0] - hx, spot[1] - hz);
    return Math.abs(
      wrapAngle(Math.atan2(spot[0] - hx, spot[1] - hz) - (run.path[hand * 3 + 2] + at)),
    );
  }

  /**
   * The take that ends in a run for the body in `body` (its points over its own floor): of
   * those that lie as the body lies (and near enough) and have a running step to be handed
   * over at (room for its travel to there, and the way asked within what the run bends to
   * from there), the one that runs off nearest the way asked; two as near the way as each
   * other: the nearer lying pose. `pickedFall` is then that running step.
   *
   * Sent to a SPOT, a running step is also left out when the bend to the spot AT THE
   * HAND-OVER ({@link bendAtHand}) is over 10 degrees and over what the run comes round by
   * in HALF the room it has left from there before its stop must begin: near a spot the run
   * does not come round to one further off its travel than 10 degrees, the body stops beside
   * the spot and steps over to it; far from one it has the room to. (Stage, a run at 4 m/s
   * to a spot 4.5 m away, 90 degrees to the left of a body on its left side: handed over
   * 11.8 degrees off the spot with 2.28 m of room she stops 0.63 m beside it and is on it
   * 1.38 s later than by the quick stand-up; the bend the whole of that room gives by the
   * first bend's reckoning is 11.0 degrees, so half the room is asked. The room after the
   * stop, which the first bend's reach grows with, let that step through once the set's run
   * stopped in 1.07 m, not 1.54 m.)
   *
   * @param lie How the body lies.
   * @param way Where the body is going.
   * @returns The take's index in the set's clips (its fit in `fit`), or -1.
   */
  function pickRun(lie: GetUpLie, way?: GetUpWay): number {
    const spot = way?.spot;
    let toward = way?.toward;
    let room = way?.room ?? Infinity;
    const turnRate = Math.max(0.05, way?.turnRate ?? RUN_TURN_RADPS);
    const stop = Math.max(0, way?.stop ?? 0);
    const pace = way?.pace ?? 0;
    let chosen = -1;
    let bestOff = Infinity;
    let bestDistance = Infinity;
    pickedToward = toward;
    for (let k = 0; k < set.clips.length; k++) {
      const clip = set.clips[k];
      if (clip.run === null || clip.lie !== lie) continue;
      fitGetUp(clip, body, runFit);
      if (runFit.distance > maxDistance) continue;
      if (spot !== undefined) {
        // The way and the room from where THIS take has the body at its start, laid over the
        // body: its steps' travel is counted from there (never from the host's own place).
        const c = Math.cos(runFit.yaw);
        const s = Math.sin(runFit.yaw);
        const px = clip.run.path[0];
        const pz = clip.run.path[1];
        const dx = spot[0] - (px * c + pz * s + runFit.x);
        const dz = spot[1] - (-px * s + pz * c + runFit.z);
        toward = Math.atan2(dx, dz);
        room = Math.hypot(dx, dz);
      }
      const off =
        toward === undefined ? 0 : Math.abs(wrapAngle(clip.run.way + runFit.yaw - toward));
      // The latest running step it can be handed over at: the body runs there; the run from
      // there can still stop before the spot; and it still bends to the way asked in the
      // room left, once the take is turned as far as it can be by that step.
      let fall = -1;
      for (let f = clip.run.footfalls.length - 1; f >= 0 && fall < 0; f--) {
        const step = clip.run.footfalls[f];
        if (step.speed < RUN_HAND_LEAST_MPS) continue;
        const faster = pace > 0 ? Math.max(1, step.speed / pace) : 1;
        const after = room - step.travel - stop * faster * faster;
        if (after < RUN_ROOM) continue;
        // (never more than 45 degrees, however much room: a run that sets off further from
        // the way than that runs away from where it is sent before it comes round)
        // (to a SPOT: 10 degrees at most. A walk begun with the body at 4.9 m/s on the tracked
        // set ends 0.09 to 0.21 m from a spot 10 degrees off its heading, 0.23 to 0.48 m from
        // one 20 degrees off, 0.9 m from one 30 degrees off: it brakes on the bend.)
        const reach =
          room === Infinity
            ? RUN_BEND
            : Math.min(
                RUN_BEND_SPOT,
                Math.asin(Math.min(1, (after * turnRate) / (2 * step.speed))),
              );
        if (Math.max(0, off - step.turn) > reach) continue;
        // (to a spot: nor a step the body is handed over at further off the spot than the
        // run comes round to, however little the take's start is off it: 10 degrees, and
        // more only where half the room left from there before the stop gives the bend)
        if (spot !== undefined) {
          const bend = bendAtHand(clip, runFit, f, toward, spot);
          const roomAtHand = Math.max(0, handFar - stop * faster * faster);
          const more = Math.asin(Math.min(1, (roomAtHand * turnRate) / (4 * step.speed)));
          if (bend > Math.min(RUN_BEND, Math.max(RUN_BEND_SPOT, more))) continue;
        }
        fall = f;
      }
      if (fall < 0) continue;
      const near = Math.abs(off - bestOff) <= 0.09;
      if (off < bestOff - 0.09 || (near && runFit.distance < bestDistance)) {
        chosen = k;
        pickedFall = fall;
        pickedToward = toward;
        bestOff = Math.min(bestOff, off);
        bestDistance = runFit.distance;
        fit.yaw = runFit.yaw;
        fit.x = runFit.x;
        fit.z = runFit.z;
        fit.distance = runFit.distance;
        fit.furthest = runFit.furthest;
      }
    }
    return chosen;
  }

  /**
   * The quick stand-up for the body in `body` (its points over its own floor), when the set
   * holds SEVERAL that lie as the body lies (and near enough): the one that has the body
   * taking its FIRST STEP soonest: the seconds until it is up, and the seconds the turn on
   * the spot then costs for what its end facing, once laid over the body, leaves of the way
   * asked ({@link quickTurnSeconds}). Two as soon (to half a frame): the one that leaves clearly less
   * to turn (15 degrees or more), else the nearer lying pose. No way asked: the one up soonest, then the nearer lying
   * pose. A take that springs (`GetUpClip.springs`) is taken before one that keeps a foot on
   * the floor only when it is a fifth of a second or more sooner than the soonest of those.
   *
   * A get-up UNDER WAY (`again`) is measured as its "never slower" is, by ONE clock: the
   * seconds until each take is up are those from the pose the bones hold NOW, with its way
   * in ({@link untilUpInto}), not the take's own frames; and a take that is not a fifth of
   * a second sooner up than the take the body has ({@link untilUpNow}) is left out BEFORE
   * the choice, so the one chosen is never one `start` then refuses while another would
   * have served. (By the take's own frames the one that lies furthest from the body can be
   * the soonest and still be refused for its long way in: the body then kept the take it had.)
   *
   * @param lie How the body lies.
   * @param way Where the body is going (only its `spot`, else its `toward`, is read).
   * @param again True for a change of take on the way.
   * @returns The take's index in the set's clips (its fit in `fit`); -1 when the set holds
   *   fewer than two such takes ({@link chooseGetUp} then chooses, as it always did), or
   *   when none of them is sooner (the nearest then stands for them, and is refused).
   */
  function pickQuick(lie: GetUpLie, way: GetUpWay | undefined, again: boolean): number {
    // (to a spot: the way from under the body's hips, wherever the host's own place is)
    const toward = towardOf(way);
    /**
     * What the take fitted last (`runFit`) leaves of the way asked, radians (0: no way asked).
     *
     * @param clip The take.
     * @returns Radians.
     */
    const left = (clip: GetUpClip): number =>
      toward === undefined ? 0 : Math.abs(wrapAngle(clip.endYaw + runFit.yaw - toward));
    // A get-up under way: the clock of "never slower" reads the body's points in the world,
    // and here they stand over the body's own floor (`start` lowered them for the fit): the
    // lowered ones are kept for the fit and put back, the raised ones are what `start`
    // itself reads when it measures the take chosen, to the last bit.
    let lying = body;
    let hasUp = 0;
    let hasStep = 0;
    if (again) {
      lowBody.set(body);
      lying = lowBody;
      for (let p = 0; p < GETUP_POINTS; p++) body[p * 3 + 1] += floorY;
      hasUp = untilUpNow();
      // (and to its first step: what the take it has leaves to turn on the spot)
      hasStep = hasUp + (toward === undefined ? 0 : hasTurnSeconds(toward));
    }
    // How many there are; how soon the soonest has the body stepping, and the soonest of
    // those that keep a foot down: a spring is worth it only for a fifth of a second or more.
    let count = 0;
    let soonest = Infinity;
    let soonestDown = Infinity;
    for (let k = 0; k < set.clips.length; k++) {
      const clip = set.clips[k];
      if (clip.style !== 'quick' || clip.lie !== lie) continue;
      fitGetUp(clip, lying, runFit);
      if (runFit.distance > maxDistance) continue;
      count += 1;
      let seconds = clip.up / data.fps;
      if (again) {
        // (not a fifth of a second sooner up than the take it has: left out of the choice)
        seconds = untilUpInto(clip, runFit);
        if (hasUp - seconds < QUICK_GAIN_LEAST_S) seconds = Infinity;
      }
      seconds += quickTurnSeconds(left(clip));
      // (nor one later to its first step than the take it has: up sooner, facing away)
      if (again && seconds > hasStep) seconds = Infinity;
      quickSeconds[k] = seconds;
      if (seconds === Infinity) continue;
      soonest = Math.min(soonest, seconds);
      if (!clip.springs) soonestDown = Math.min(soonestDown, seconds);
    }
    if (again) body.set(lowBody);
    if (count < 2 || soonest === Infinity) return -1;
    // (a fifth of a second to the frame: the sums are of frames and of the turn's seconds)
    const onlyDown = soonestDown - soonest < QUICK_GAIN_LEAST_S - 1e-9;
    let chosen = -1;
    let best = Infinity;
    let bestLeft = Infinity;
    let bestDistance = Infinity;
    for (let k = 0; k < set.clips.length; k++) {
      const clip = set.clips[k];
      if (clip.style !== 'quick' || clip.lie !== lie) continue;
      if (onlyDown && clip.springs) continue;
      fitGetUp(clip, body, runFit);
      if (runFit.distance > maxDistance) continue;
      const turn = left(clip);
      const seconds = quickSeconds[k];
      if (seconds === Infinity) continue;
      // (two as soon, to half a frame: the one that leaves clearly less to turn, by 15
      // degrees or more; else the nearer lying pose)
      const same = Math.abs(seconds - best) < 0.5 / data.fps;
      const alike = Math.abs(turn - bestLeft) <= QUICK_FACING_NEAR;
      if (
        (!same && seconds < best) ||
        (same && !alike && turn < bestLeft) ||
        (same && alike && runFit.distance < bestDistance)
      ) {
        chosen = k;
        best = seconds;
        bestLeft = turn;
        bestDistance = runFit.distance;
        fit.yaw = runFit.yaw;
        fit.x = runFit.x;
        fit.z = runFit.z;
        fit.distance = runFit.distance;
        fit.furthest = runFit.furthest;
      }
    }
    return chosen;
  }

  /**
   * The most any joint is turned against its parent between the pose the bones hold now and
   * a frame of a take.
   *
   * @param frame The frame, an index into the set's arrays.
   * @returns Radians.
   */
  function turnInto(frame: number): number {
    const R = data.rotations;
    let turn = 0;
    for (let j = 0; j < J; j++) {
      const b = bones[j];
      if (b === null || j === hipsJ) continue;
      const a = (frame * J + j) * 4;
      const dot = Math.abs(
        R[a] * b.quaternion.x +
          R[a + 1] * b.quaternion.y +
          R[a + 2] * b.quaternion.z +
          R[a + 3] * b.quaternion.w,
      );
      turn = Math.max(turn, 2 * Math.acos(Math.min(1, dot)));
    }
    return turn;
  }

  /**
   * How long the way from the pose the bones hold now (its points in `body`, in the world)
   * into a frame of a take lasts, the take laid over the body by a turn and a move: sized as
   * every way in is. Nothing is changed.
   *
   * @param clip The take.
   * @param c The cosine of the turn that lays it over the body.
   * @param s The sine of it.
   * @param mx The move after the turn, world x.
   * @param mz The same along z.
   * @param at The frame, from the clip's first (a float).
   * @returns Seconds.
   */
  function wayInto(
    clip: GetUpClip,
    c: number,
    s: number,
    mx: number,
    mz: number,
    at: number,
  ): number {
    const n = clip.last - clip.first;
    const f0 = Math.min(n, Math.floor(at));
    const f1 = Math.min(n, f0 + 1);
    const u = at - f0;
    let furthest = 0;
    for (let p = 0; p < GETUP_POINTS; p++) {
      const a = (f0 * GETUP_POINTS + p) * 3;
      const b = (f1 * GETUP_POINTS + p) * 3;
      const x = clip.points[a] + (clip.points[b] - clip.points[a]) * u;
      const y = clip.points[a + 1] + (clip.points[b + 1] - clip.points[a + 1]) * u;
      const z = clip.points[a + 2] + (clip.points[b + 2] - clip.points[a + 2]) * u;
      furthest = Math.max(
        furthest,
        Math.hypot(
          x * c + z * s + mx - body[p * 3],
          y + floorY - body[p * 3 + 1],
          -x * s + z * c + mz - body[p * 3 + 2],
        ),
      );
    }
    return getUpBlendSeconds(furthest, turnInto(clip.first + Math.min(n, Math.round(at))));
  }

  /**
   * Seconds until a take has the body up enough to be moved (its `up` frame), played on from
   * a frame of it for a host that says a move waits: its part on the ground cut to the
   * shake-off as {@link GetUpLayer.hurry} cuts it (unless it was cut already), the rise at
   * the rate such a host is given. Nothing is changed.
   *
   * @param clip The take.
   * @param c The cosine of the turn that lays it over the body.
   * @param s The sine of it.
   * @param mx The move after the turn, world x.
   * @param mz The same along z.
   * @param from The frame it is played on from, from the clip's first (a float).
   * @param share How far its clock has come up to speed under its way in, 0 to 1 (1: it has).
   * @param blend Seconds that way in lasts.
   * @param cut Whether its part on the ground was cut already.
   * @returns Seconds.
   */
  function untilUp(
    clip: GetUpClip,
    c: number,
    s: number,
    mx: number,
    mz: number,
    from: number,
    share: number,
    blend: number,
    cut: boolean,
  ): number {
    const n = clip.last - clip.first;
    const rise = Math.min(n, clip.rise);
    const up = Math.min(n, clip.up);
    let at = from;
    let x = Math.min(1, Math.max(0, share));
    let ramp = blend * CLOCK_SHARE;
    if (!cut && at < rise) {
      // (as `hurry` reckons: what is left of the part on the ground as it would be played,
      // against what is allowed; and where it would come in instead, sized twice)
      const allow = Math.max(0, shakeOff - spent);
      const left = (rise - at) / data.fps + (0.5 - x + clockPlayed(x)) * ramp;
      if (left > allow + HURRY_LEAST_S) {
        let target = rise - allow * data.fps;
        let into = 0;
        for (let pass = 0; pass < 3; pass++) {
          into = wayInto(clip, c, s, mx, mz, Math.min(rise, Math.max(at, target)));
          if (pass < 2) target = rise - Math.max(0, allow - into * CLOCK_LOSS) * data.fps;
        }
        at = Math.min(rise, Math.max(at, target));
        x = 0;
        ramp = into * CLOCK_SHARE;
      }
    }
    if (at >= up) return 0;
    // The take still to be played, seconds of it at the clock's full speed: the rest of the
    // part on the ground as performed, the rise at the rate a hurried one is played at.
    const need = (Math.max(0, rise - at) + (up - Math.max(at, rise)) / riseRate) / data.fps;
    if (ramp <= 0 || x >= 1) return need;
    // (while its clock comes up to speed it plays less than a second a second)
    const inRamp = ramp * (0.5 - clockPlayed(x));
    if (need >= inRamp) return need + ramp * (1 - x) - inRamp;
    const goal = clockPlayed(x) + need / ramp;
    let low = x;
    let high = 1;
    for (let halving = 0; halving < 24; halving++) {
      const mid = (low + high) / 2;
      if (clockPlayed(mid) < goal) low = mid;
      else high = mid;
    }
    return ramp * (high - x);
  }

  /**
   * Seconds until the take the body HAS is up, played on from where it is now, for a host
   * that says a move waits ({@link untilUp}). Nothing is changed.
   *
   * @returns Seconds.
   */
  function untilUpNow(): number {
    return untilUp(
      set.clips[clipAt],
      cosYaw,
      sinYaw,
      moveX,
      moveZ,
      cursor,
      state === 'entering' ? t / (blendSeconds * CLOCK_SHARE) : 1,
      blendSeconds,
      cutOnce,
    );
  }

  /**
   * The way asked, about +Y: to a spot, the way from under the body's hips (`body`, as the
   * bones were last read), wherever the host's own place for the character is; else the way
   * said.
   *
   * @param way Where the body is going.
   * @returns Radians, or undefined when no way is asked.
   */
  function towardOf(way: GetUpWay | undefined): number | undefined {
    return way?.spot !== undefined
      ? Math.atan2(way.spot[0] - body[0], way.spot[1] - body[2])
      : way?.toward;
  }

  /**
   * The seconds the turn on the spot costs that the take the body HAS leaves of the way
   * asked, by where it ends facing as it is laid over the body ({@link quickTurnSeconds}).
   *
   * @param toward The way asked, radians about +Y.
   * @returns Seconds.
   */
  function hasTurnSeconds(toward: number): number {
    return quickTurnSeconds(wrapAngle(set.clips[clipAt].endYaw + yaw - toward));
  }

  /**
   * Seconds until a take the body would be CHANGED to is up: its way in from the pose the
   * bones hold now (the body's points in `body`, in the world) and its frames to `up`, for
   * a host that says a move waits ({@link untilUp}). Nothing is changed.
   *
   * @param clip The take.
   * @param over How it is laid over the body (its fit).
   * @returns Seconds.
   */
  function untilUpInto(clip: GetUpClip, over: GetUpFit): number {
    return untilUp(
      clip,
      Math.cos(over.yaw),
      Math.sin(over.yaw),
      over.x,
      over.z,
      0,
      0,
      getUpBlendSeconds(over.furthest, turnInto(clip.first)),
      false,
    );
  }

  /**
   * Lay the set's take that fits over the body as the bones hold it now, and begin.
   *
   * @param style The style asked.
   * @param again True for a change of take on the way ({@link GetUpLayer.switchTo}): only a
   *   take of the style asked serves, and the get-up's clock and what was said of it stay.
   * @param way Where the body is going, for a take that ends in a run.
   * @returns Whether a take was found: false leaves everything as it was.
   */
  function start(style: GetUpStyle, again: boolean, way?: GetUpWay): boolean {
    if (hips === null) return false;
    readRig();
    readPoints(body);
    // The floor under the body: the physics' own under its hips, else the rig's.
    if (!again) {
      floorY = rigPos.y;
      floorY = floorUnder(body[0], body[2]);
    }
    readGetUpLie(body, 0, lieRead);
    if (!again) {
      measures.lie = lieRead.lie;
      measures.take = '';
      measures.style = null;
    }
    if (lieRead.lie === null) return false;
    // (the take's points stand over its own floor at 0: the body's over the floor under it)
    for (let p = 0; p < GETUP_POINTS; p++) body[p * 3 + 1] -= floorY;
    let chosen: number;
    if (style === 'run') {
      chosen = pickRun(lieRead.lie, way);
      // (no run can be made from here: asked at the start, an ordinary get-up)
      if (chosen < 0 && !again)
        chosen = chooseGetUp(set, body, lieRead.lie, 'ordinary', maxDistance, fit);
    } else {
      // (several quick stand-ups that lie as the body lies: by where each ends facing and
      // how soon it is up; one, none, or any other style: the nearest lying pose, as ever)
      chosen = style === 'quick' ? pickQuick(lieRead.lie, way, again) : -1;
      if (chosen < 0) chosen = chooseGetUp(set, body, lieRead.lie, style, maxDistance, fit);
    }
    for (let p = 0; p < GETUP_POINTS; p++) body[p * 3 + 1] += floorY;
    if (chosen < 0) return false;
    if (again && set.clips[chosen].style !== style) return false;
    // Never slower: a get-up under way is changed for a quick stand-up only when the body is
    // up sooner by it, from now: what is left of the take it has against the quick one's way
    // in and its frames to `up`, both as a host that says a move waits is given them. (Of
    // several quick takes `pickQuick` chose by these same two numbers and left out every
    // one that fails here: this refuses only the one take `chooseGetUp` chose.)
    //
    // Never later to the first step: nor is it changed when the quick take's seconds to up
    // PLUS the turn on the spot its end facing leaves of the way asked are later than the
    // same sum for the take the body has (a take up sooner that ends facing away can cost
    // more in the turn than it gains). No way asked: nothing is added on either side.
    let gain = 0;
    if (again && style === 'quick') {
      const hasUp = untilUpNow();
      const intoUp = untilUpInto(set.clips[chosen], fit);
      gain = hasUp - intoUp;
      if (gain < QUICK_GAIN_LEAST_S) return false;
      const toward = towardOf(way);
      if (
        toward !== undefined &&
        intoUp + quickTurnSeconds(wrapAngle(set.clips[chosen].endYaw + fit.yaw - toward)) >
          hasUp + hasTurnSeconds(toward)
      )
        return false;
    }
    const spentWas = spent;
    const hurriedWas = hurried;
    if (again) letGoAll();
    else if (state !== 'idle') idle();
    const clip = set.clips[chosen];
    clipAt = chosen;
    runs = clip.run;
    // (handed over at the running step the room allows; with nothing said, at its last)
    handFall = runs === null ? 0 : style === 'run' ? pickedFall : runs.footfalls.length - 1;
    yaw = fit.yaw;
    cosYaw = Math.cos(yaw);
    sinYaw = Math.sin(yaw);
    moveX = fit.x;
    moveZ = fit.z;
    yawQ.set(0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2));
    // (a take that ends in a run, asked a way: turned toward it on its way up, as far as it
    // can be by the step it is handed over at)
    turnBy = 0;
    turnDone = 0;
    // (the way asked: as said, or to the spot from where the take chosen has the body)
    const toward = style === 'run' ? pickedToward : way?.toward;
    if (runs !== null && toward !== undefined) {
      const most = runs.footfalls[pickedFall].turn;
      turnBy = Math.min(most, Math.max(-most, wrapAngle(toward - (runs.way + yaw))));
    }
    // The pose the blend comes from: the bones as they lie (the hips in the world, below);
    // and how far the most turned joint is from the take's lying frame.
    let turn = 0;
    for (let j = 0; j < J; j++) {
      const b = bones[j];
      if (b === null) continue;
      fromQ[j].copy(b.quaternion);
      if (j === hipsJ) continue;
      const a = (clip.first * J + j) * 4;
      const R = data.rotations;
      const dot = Math.abs(
        R[a] * b.quaternion.x +
          R[a + 1] * b.quaternion.y +
          R[a + 2] * b.quaternion.z +
          R[a + 3] * b.quaternion.w,
      );
      turn = Math.max(turn, 2 * Math.acos(Math.min(1, dot)));
    }
    blendSeconds = getUpBlendSeconds(fit.furthest, turn);
    measures.lie = lieRead.lie;
    measures.take = clip.name;
    measures.style = clip.style;
    measures.distance = fit.distance;
    measures.furthest = fit.furthest;
    measures.turn = turn;
    measures.blendSeconds = blendSeconds;
    measures.yaw = yaw;
    measures.turned = turnBy;
    measures.turnedNow = 0;
    measures.handDistance = 0;
    measures.handSeconds = 0;
    if (!again) {
      measures.slidMost = 0;
      measures.statedGap = 0;
      measures.leanMost = 0;
      measures.letGo = 0;
      measures.cut = 0;
    }
    measures.hurried = again && hurriedWas;
    measures.switched = again;
    measures.quickGain = gain;
    measures.upSeconds = -1;
    measures.releasedSeconds = -1;
    measures.ranSeconds = -1;
    spent = again ? spentWas : 0;
    hurried = again && hurriedWas;
    cutOnce = false;
    upSaid = false;
    out = false;
    hips.getWorldPosition(fromP);
    hips.getWorldQuaternion(fromHipsQ);
    // Where it will stand: the take's last frame laid over the body, less where the hips
    // stand over the character's own place at rest.
    const facing = wrapAngle(clip.endYaw + yaw);
    const c = Math.cos(facing);
    const s = Math.sin(facing);
    // (`standOverFeet`: by the middle between the ankles instead of by the hips)
    let endX = clip.endX;
    let endZ = clip.endZ;
    let restX = set.restHips[0];
    let restZ = set.restHips[1];
    if (standOverFeet) {
      const e = (clip.last - clip.first) * GETUP_POINTS;
      const l = (e + GETUP_LIMB_POINTS[2]) * 3;
      const r = (e + GETUP_LIMB_POINTS[3]) * 3;
      endX = (clip.points[l] + clip.points[r]) / 2;
      endZ = (clip.points[l + 2] + clip.points[r + 2]) / 2;
      restX = set.restFeet[0];
      restZ = set.restFeet[1];
    }
    place[0] = endX * cosYaw + endZ * sinYaw + moveX - (restX * c + restZ * s);
    place[1] = -endX * sinYaw + endZ * cosYaw + moveZ - (-restX * s + restZ * c);
    place[2] = facing;
    // The limbs planted from the take's first frame are held where the fallen body has them.
    letGoAll();
    if (holds !== null)
      for (const contact of clip.contacts) {
        if (contact.first > 0) continue;
        const k = contact.limb;
        const p = GETUP_LIMB_POINTS[k];
        holding[k] = 1;
        // (it lies on the floor already: its own height, never under the floor's)
        holdAt[k * 3] = body[p * 3];
        holdAt[k * 3 + 2] = body[p * 3 + 2];
        holdAt[k * 3 + 1] = Math.max(
          body[p * 3 + 1],
          floorUnder(body[p * 3], body[p * 3 + 2]) + set.thickness[p] * 0.5,
        );
      }
    state = 'entering';
    bodyLift = 0;
    t = 0;
    handT = 0;
    cursor = 0;
    handSized = false;
    // (a take that ends in a run: where it has the body's own place from its first frame)
    runPlace(placeNow);
    if (!again) say('started');
    return true;
  }

  /**
   * `feetStay`: read where each foot stands now (where its plant holds it, else where the
   * pose has it) and how it is turned: where it stays from the next frame on.
   */
  function readStood(): void {
    stoodRead = true;
    stayT = 0;
    for (let foot = 0; foot < 2; foot++) {
      const k = 2 + foot;
      const p = GETUP_LIMB_POINTS[k] * 3;
      const held = holding[k] === 1;
      stayAt[foot * 3] = held ? holdAt[k * 3] : live[p];
      stayAt[foot * 3 + 1] = held ? Math.max(holdAt[k * 3 + 1], live[p + 1]) : live[p + 1];
      stayAt[foot * 3 + 2] = held ? holdAt[k * 3 + 2] : live[p + 2];
      // (its turn in the world, as the pose has it: a hold leaves the end joint's own)
      const at = pointAt[GETUP_LIMB_POINTS[k]];
      if (at >= 0) q.copy(rigQuat).multiply(chainQ[at]);
      else q.identity();
      stayTurn[foot * 4] = q.x;
      stayTurn[foot * 4 + 1] = q.y;
      stayTurn[foot * 4 + 2] = q.z;
      stayTurn[foot * 4 + 3] = q.w;
    }
  }

  /**
   * The take at the cursor as the pose a hand-back dies away from: every joint against its
   * parent (the character's own adjustment on it), the hips in the world.
   */
  function sampleTake(): void {
    const clip = set.clips[clipAt];
    const n = clip.last - clip.first;
    const f0 = clip.first + Math.min(n, Math.floor(cursor));
    const f1 = Math.min(clip.last, f0 + 1);
    const u = cursor - Math.floor(cursor);
    const R = data.rotations;
    for (let j = 0; j < J; j++) {
      if (bones[j] === null || j === hipsJ) continue;
      const a = (f0 * J + j) * 4;
      const c = (f1 * J + j) * 4;
      takeQ.set(R[a], R[a + 1], R[a + 2], R[a + 3]);
      takeQ1.set(R[c], R[c + 1], R[c + 2], R[c + 3]);
      takeQ.slerp(takeQ1, u);
      const turn = adjustQ !== null ? adjustQ[j] : null;
      if (turn !== null) takeQ.premultiply(turn);
      fromQ[j].copy(takeQ);
    }
    const a = (f0 * J + hipsJ) * 4;
    const c = (f1 * J + hipsJ) * 4;
    takeQ.set(R[a], R[a + 1], R[a + 2], R[a + 3]);
    takeQ1.set(R[c], R[c + 1], R[c + 2], R[c + 3]);
    takeQ.slerp(takeQ1, u);
    hipsParentQ.set(set.hipsParent[3], set.hipsParent[4], set.hipsParent[5], set.hipsParent[6]);
    fromHipsQ.copy(yawQ).multiply(hipsParentQ).multiply(takeQ);
    takePoint(0, fromP);
  }

  /**
   * `hurry`: how long the blend from the pose drawn now (`fromQ`, the points in `body`) into
   * the take at the cursor lasts: sized as the way in is.
   *
   * @returns Seconds.
   */
  function blendInto(): number {
    const clip = set.clips[clipAt];
    const n = clip.last - clip.first;
    let furthest = 0;
    for (let p = 0; p < GETUP_POINTS; p++) {
      takePoint(p, v2);
      furthest = Math.max(
        furthest,
        Math.hypot(v2.x - body[p * 3], v2.y - body[p * 3 + 1], v2.z - body[p * 3 + 2]),
      );
    }
    const f = clip.first + Math.min(n, Math.round(cursor));
    const R = data.rotations;
    let turn = 0;
    for (let j = 0; j < J; j++) {
      if (bones[j] === null || j === hipsJ) continue;
      const a = (f * J + j) * 4;
      const from = fromQ[j];
      const dot = Math.abs(
        R[a] * from.x + R[a + 1] * from.y + R[a + 2] * from.z + R[a + 3] * from.w,
      );
      turn = Math.max(turn, 2 * Math.acos(Math.min(1, dot)));
    }
    return getUpBlendSeconds(furthest, turn);
  }

  const layer: GetUpLayer = {
    get state() {
      return state;
    },
    get active() {
      return state === 'entering' || state === 'rising';
    },
    get movable() {
      // (a take that ends in a run is not left on the way: it hands over itself, running)
      return early && upSaid && state === 'rising' && runs === null;
    },
    get runs() {
      return runs !== null && state !== 'idle';
    },
    placeNow,
    get settle() {
      if (runs === null || state === 'idle') return 0;
      if (state === 'handing') return 1;
      const u = Math.min(1, cursor / Math.max(1, runs.up));
      return u * u * (3 - 2 * u);
    },
    runOff,
    get progress() {
      if (state === 'idle') return 0;
      if (state === 'handing' || clipAt < 0) return 1;
      const clip = set.clips[clipAt];
      return Math.min(1, cursor / Math.max(1, clip.last - clip.first));
    },
    place,
    measures,
    get set() {
      return set;
    },

    readLie() {
      readRig();
      readPoints(body);
      return readGetUpLie(body, 0, lieRead);
    },

    begin(style, way) {
      return start(style ?? ownStyle, false, way);
    },

    runWay(way) {
      if (hips === null) return NaN;
      // (the layer's own reading of the body is put back: nothing is changed)
      keptBody.set(body);
      readRig();
      readPoints(body);
      // (the floor under the body: the one a get-up under way has, else as `begin` finds it)
      let floor = floorY;
      if (state === 'idle') {
        floorY = rigPos.y;
        floor = floorUnder(body[0], body[2]);
      }
      readGetUpLie(body, 0, lieRead);
      let found = NaN;
      if (lieRead.lie !== null) {
        for (let p = 0; p < GETUP_POINTS; p++) body[p * 3 + 1] -= floor;
        const yawWas = fit.yaw;
        const xWas = fit.x;
        const zWas = fit.z;
        const distanceWas = fit.distance;
        const furthestWas = fit.furthest;
        const chosen = pickRun(lieRead.lie, way);
        if (chosen >= 0) {
          found = (set.clips[chosen].run?.way ?? 0) + fit.yaw;
          // (turned toward the way asked as `begin` would turn it)
          if (pickedToward !== undefined) {
            const most = set.clips[chosen].run?.footfalls[pickedFall].turn ?? 0;
            found += Math.min(most, Math.max(-most, wrapAngle(pickedToward - found)));
          }
          found = wrapAngle(found);
        }
        fit.yaw = yawWas;
        fit.x = xWas;
        fit.z = zWas;
        fit.distance = distanceWas;
        fit.furthest = furthestWas;
      }
      body.set(keptBody);
      return found;
    },

    switchTo(style, way) {
      if (!early || clipAt < 0 || upSaid) return false;
      if (state !== 'entering' && state !== 'rising') return false;
      if (set.clips[clipAt].style === style) return false;
      // (a take that ends in a run is never left for a quick stand-up)
      if (style === 'quick' && runs !== null) return false;
      return start(style, true, way);
    },

    restore() {
      // (`contactFirst`: the trunk's lean first, back to what the take had written there)
      if (leanWritten) {
        leanWritten = false;
        const node = leanAt >= 0 ? chain[leanAt] : null;
        if (node?.quaternion.equals(leanWroteQ)) node.quaternion.copy(leanFromQ);
      }
      for (let j = 0; j < J; j++) {
        if (written[j] === 0) continue;
        written[j] = 0;
        const b = bones[j];
        if (b !== null && b.quaternion.equals(wroteQ[j])) b.quaternion.copy(baseQ[j]);
      }
      if (hipsWritten) {
        hipsWritten = false;
        if (hips !== null && hips.position.equals(wroteP)) hips.position.copy(baseP);
      }
    },

    update(dt) {
      if (state === 'idle' || clipAt < 0 || hips === null) return;
      const clip = set.clips[clipAt];
      const n = clip.last - clip.first;
      const step = dt > 0 ? dt : 0;
      readRig();
      // What the layers before left on the bones, for `restore` (and for the hand-back).
      for (let j = 0; j < J; j++) {
        const b = bones[j];
        if (b !== null) baseQ[j].copy(b.quaternion);
      }
      baseP.copy(hips.position);
      const parent = hips.parent;
      if (parent !== null) {
        parent.updateWorldMatrix(true, false);
        parentWorld.copy(parent.matrixWorld);
      } else parentWorld.identity();
      parentInverse.copy(parentWorld).invert();
      parentWorld.decompose(v, parentQuat, v2);

      if (state === 'handing') {
        // ---- handed back: the take's last pose dies away over whatever poses the body now
        // (taken out of the rise: the take plays on under the hand-back, to its last frame)
        if (out) {
          cursor = Math.min(n, cursor + step * data.fps);
          sampleTake();
        }
        if (!handSized) {
          // (sized once, by how far the pose handed back to is from the take's last)
          handSized = true;
          readPoints(live);
          let furthest = 0;
          for (let p = 0; p < GETUP_POINTS; p++)
            furthest = Math.max(
              furthest,
              Math.hypot(
                live[p * 3] - body[p * 3],
                live[p * 3 + 1] - body[p * 3 + 1],
                live[p * 3 + 2] - body[p * 3 + 2],
              ),
            );
          // (a take that ends in a run dies away over the set's run in what is left of it)
          handSeconds = runs !== null ? runHandSeconds : getUpBlendSeconds(furthest);
          measures.handDistance = furthest;
          measures.handSeconds = handSeconds;
          // (where the take left the hips in the world, against the rig as it stands on
          // this first frame of the hand-back: the host has its entity where the character
          // stands by now, and from here what is left of the take goes with the rig)
          handP.copy(fromP).applyMatrix4(parentInverse);
          handQ.copy(parentQuat).invert().multiply(fromHipsQ);
          if (out) {
            // (the rest of the take is played against the rig as it stands on this frame,
            // and dies away over the upper body until a little after its last frame)
            outInverse.copy(parentInverse);
            outQuatInv.copy(parentQuat).invert();
            upperSeconds = Math.min(
              UPPER_MOST_S,
              Math.max(handSeconds, (n - cursor) / data.fps + UPPER_AFTER_S),
            );
            if (runs !== null) {
              // (the legs, the arms and the hips at once, in step: no part of a run plays on
              // over another; the trunk's lean eased longer; and what lies between the
              // take's place and the rig's on this frame)
              upperSeconds = Math.max(handSeconds, RUN_TRUNK_S);
              runPlace(runAt);
              v.set(0, 0, 1).applyQuaternion(rigQuat);
              offX = runAt[0] - rigPos.x;
              offZ = runAt[1] - rigPos.z;
              offYaw = wrapAngle(runAt[2] - Math.atan2(v.x, v.z));
            }
          }
        }
        if (out && runs !== null) {
          // The rest of a take that ends in a run, against the rig as it runs on: the hips
          // where the take has them against its own place this frame, laid on the rig's.
          runPlace(runAt);
          v.set(0, 0, 1).applyQuaternion(rigQuat);
          const by = Math.atan2(v.x, v.z) - (runAt[2] - offYaw);
          const c = Math.cos(by);
          const s = Math.sin(by);
          const dx = fromP.x - (runAt[0] - offX);
          const dz = fromP.z - (runAt[1] - offZ);
          handP
            .set(
              rigPos.x + dx * c + dz * s,
              rigPos.y + (fromP.y - floorY),
              rigPos.z - dx * s + dz * c,
            )
            .applyMatrix4(parentInverse);
          q.set(0, Math.sin(by / 2), 0, Math.cos(by / 2));
          handQ.copy(parentQuat).invert().multiply(q).multiply(fromHipsQ);
        } else if (out) {
          handP.copy(fromP).applyMatrix4(outInverse);
          handQ.copy(outQuatInv).multiply(fromHipsQ);
        }
        handT += step;
        const w = 1 - smoother(handT / handSeconds);
        const wUpper = out ? 1 - smoother(handT / upperSeconds) : w;
        if (w <= 0 && wUpper <= 0) {
          if (feetStay && (stay[0] === 1 || stay[1] === 1 || stayOut > 0)) {
            // (`feetStay`: nothing of the take is written any more; a foot still stays
            // where it stood, or eases back to where the takes have it)
            readPoints(live);
            stayFeet(step);
            if (stay[0] === 1 || stay[1] === 1 || stayOut > 0) return;
          }
          idle();
          say('done');
          return;
        }
        for (let j = 0; j < J; j++) {
          const b = bones[j];
          if (b === null || j === hipsJ) continue;
          // (out of a take that ends in a run only the trunk's lean dies away longer)
          b.quaternion.slerp(
            fromQ[j],
            runs !== null ? (trunk[j] === 1 ? wUpper : w) : lower[j] === 1 ? w : wUpper,
          );
          wroteQ[j].copy(b.quaternion);
          written[j] = 1;
        }
        // the hips: from where the take left them to where the pose has them, both against
        // the rig (the character is its host's to move and turn from the moment it stands:
        // held to the place in the WORLD where it stood, the body was left behind a host
        // that walks it off at once, and slid back to it)
        worldP.copy(hips.position).lerp(handP, w).applyMatrix4(parentWorld);
        worldQ.copy(hips.quaternion).slerp(handQ, w).premultiply(parentQuat);
      } else {
        // ---- the take, laid over the body, the fallen pose carried into it
        t += step;
        spent += step;
        const rate = state === 'entering' ? smoother(t / (blendSeconds * CLOCK_SHARE)) : 1;
        let advance = step * data.fps * Math.max(0.02, rate);
        // (a move waits: the rise as fast as the host asked, from where the hips leave the ground)
        if (hurried && riseRate !== 1 && cursor >= clip.rise) advance *= riseRate;
        cursor = Math.min(n, cursor + advance);
        turnOn(step);
        if (state === 'entering' && t >= blendSeconds) state = 'rising';
        const w = state === 'entering' ? 1 - smoother(t / blendSeconds) : 0;
        const f0 = clip.first + Math.min(n, Math.floor(cursor));
        const f1 = Math.min(clip.last, f0 + 1);
        const u = cursor - Math.floor(cursor);
        const R = data.rotations;
        for (let j = 0; j < J; j++) {
          const b = bones[j];
          if (b === null) continue;
          const a = (f0 * J + j) * 4;
          const c = (f1 * J + j) * 4;
          takeQ.set(R[a], R[a + 1], R[a + 2], R[a + 3]);
          takeQ1.set(R[c], R[c + 1], R[c + 2], R[c + 3]);
          takeQ.slerp(takeQ1, u);
          if (j === hipsJ) continue;
          // (the character's own adjustment, on the take's pose)
          const turn = adjustQ !== null ? adjustQ[j] : null;
          if (turn !== null) takeQ.premultiply(turn);
          if (w > 0) takeQ.slerp(fromQ[j], w);
          b.quaternion.copy(takeQ);
          wroteQ[j].copy(takeQ);
          written[j] = 1;
        }
        // the hips, in the world: the take's own against its parent at rest, turned and moved
        // over the body, its height over the floor under the body
        const a = (f0 * J + hipsJ) * 4;
        const c = (f1 * J + hipsJ) * 4;
        takeQ.set(R[a], R[a + 1], R[a + 2], R[a + 3]);
        takeQ1.set(R[c], R[c + 1], R[c + 2], R[c + 3]);
        takeQ.slerp(takeQ1, u);
        hipsParentQ.set(set.hipsParent[3], set.hipsParent[4], set.hipsParent[5], set.hipsParent[6]);
        worldQ.copy(yawQ).multiply(hipsParentQ).multiply(takeQ);
        takePoint(0, worldP);
        if (w > 0) {
          worldP.lerp(fromP, w);
          worldQ.slerp(fromHipsQ, w);
        }
        lastP.copy(worldP);
        lastQ.copy(worldQ);
        if (runs !== null) runPlace(placeNow);
        if (
          cursor >=
          (runs !== null
            ? Math.max(1, runs.footfalls[handFall].frame - Math.round(GETUP_RUN_HAND_S * data.fps))
            : n)
        ) {
          // It stands: handed back from here. What is written now is where the blend out
          // comes from (the joints against their parents, the hips in the world).
          // (A take that ends in a run does not stand: it is handed over to the set's own
          // run a fifth of a second before its last frame, plays on under that to its end,
          // and says where the body is now and how the run takes over.)
          if (runs !== null) {
            out = true;
            const fall = runs.footfalls[handFall];
            runHandSeconds = Math.max(1 / data.fps, (fall.frame - cursor) / data.fps);
            runOff[0] = fall.foot;
            runOff[1] = Math.max(0, (fall.frame - cursor) / data.fps);
            runOff[2] = fall.speed;
            place[0] = placeNow[0];
            place[1] = placeNow[1];
            place[2] = placeNow[2];
            measures.ranSeconds = spent;
          }
          state = 'handing';
          handT = 0;
          handSized = false;
          for (let j = 0; j < J; j++) {
            const b = bones[j];
            if (b !== null && j !== hipsJ) fromQ[j].copy(b.quaternion);
          }
          fromP.copy(worldP);
          fromHipsQ.copy(worldQ);
          say('stood');
        }
      }
      // ---- the hips onto the bone: the world's into the frame of its parent
      hips.quaternion.copy(q.copy(parentQuat).invert().multiply(worldQ));
      hips.position.copy(v.copy(worldP).applyMatrix4(parentInverse));
      wroteQ[hipsJ].copy(hips.quaternion);
      written[hipsJ] = 1;
      // ---- the body as posed, in the world; lifted clear of the floor where a knee, the
      // trunk or the head would be under it (never while it is handed back)
      readPoints(live);
      if (state !== 'handing' || bodyLift > 0) {
        let need = 0;
        if (state !== 'handing')
          for (const p of BODY_POINTS)
            need = Math.max(
              need,
              floorUnder(live[p * 3], live[p * 3 + 2]) + set.thickness[p] * 0.6 - live[p * 3 + 1],
            );
        // (`contactFirst`: nor an elbow under the floor, nor a hand the file states on it: the
        // hand keeps its place and the body comes up to it)
        if (contactFirst && state !== 'handing')
          for (let k = 0; k < 2; k++) {
            const e = LIMB_MIDDLE[k];
            need = Math.max(
              need,
              floorUnder(live[e * 3], live[e * 3 + 2]) + set.thickness[e] * 0.6 - live[e * 3 + 1],
            );
            if (!statedAt(k, Math.floor(cursor))) continue;
            const p = GETUP_LIMB_POINTS[k];
            need = Math.max(
              need,
              floorUnder(live[p * 3], live[p * 3 + 2]) + set.thickness[p] - live[p * 3 + 1],
            );
          }
        const ease =
          step > 0 ? 1 - Math.exp(-step / (need > bodyLift ? LIFT_IN_S : LIFT_OUT_S)) : 0;
        bodyLift += (need - bodyLift) * ease;
        if (bodyLift < 1e-4) bodyLift = 0;
        if (bodyLift > 0) {
          worldP.y += bodyLift;
          hips.position.copy(v.copy(worldP).applyMatrix4(parentInverse));
          for (let p = 0; p < GETUP_POINTS; p++) live[p * 3 + 1] += bodyLift;
        }
      }
      wroteP.copy(hips.position);
      hipsWritten = true;
      if (contactFirst) leanTrunk(step);

      // (`feetStay`: where each foot stands, on the frame the body stands: where its plant
      // holds it, else where the pose has it; the feet stay from the next frame on)
      // (not out of a take that ends in a run: a running foot is not held where it fell)
      const stoodNow = feetStay && state === 'handing' && !stoodRead && runs === null;
      if (stoodNow) readStood();
      // ---- the limbs the take has planted, held; a hand or a foot kept out of the floor
      holdLimbs(step);
      if (feetStay && state === 'handing' && !stoodNow) stayFeet(step);
      if (state === 'handing' && !handSized) {
        // (the take's last pose, as points, for the hand-back's size)
        readPoints(body);
      }
      // ---- up and running: said once, when the body is up enough to be moved (at the
      // latest when it stands); last, so a host may take the body from inside its answer
      if (
        early &&
        !upSaid &&
        (state === 'handing' || (state === 'rising' && cursor >= Math.min(n, clip.up)))
      ) {
        upSaid = true;
        measures.upSeconds = spent;
        say('up');
      }
    },

    hurry() {
      if (!early || clipAt < 0 || hips === null) return;
      if (state !== 'entering' && state !== 'rising') return;
      if (!hurried) {
        hurried = true;
        measures.hurried = true;
      }
      // (one new way in a get-up: asked again every frame by a stick that is held, a second
      // one would start the blend afresh each time, and the take's clock under it would
      // never come up to speed: the body stayed on the ground)
      if (cutOnce) return;
      const clip = set.clips[clipAt];
      const n = clip.last - clip.first;
      const rise = Math.min(n, clip.rise);
      if (cursor >= rise) return;
      const allow = Math.max(0, shakeOff - spent);
      // (what is left of the part on the ground as it would be played from here)
      // (and what the take's clock still loses while it comes up to speed under the way in)
      const x = state === 'entering' ? Math.min(1, t / (blendSeconds * CLOCK_SHARE)) : 1;
      const lost = 0.5 - x + x * x * x * x * (x * (x - 3) + 2.5);
      const left = (rise - cursor) / data.fps + lost * blendSeconds * CLOCK_SHARE;
      if (left <= allow + HURRY_LEAST_S) return;
      // The pose drawn now is where the new way in comes from: after a frame of the take,
      // what that frame wrote (before one, `begin` left the fallen pose there).
      if (spent > 0) {
        for (let j = 0; j < J; j++)
          if (bones[j] !== null && j !== hipsJ && written[j] === 1) fromQ[j].copy(wroteQ[j]);
        fromP.copy(lastP);
        fromHipsQ.copy(lastQ);
        body.set(live);
      }
      // The frame it comes in at: the allowance before the rise, less what the take's clock
      // loses while it comes up to speed under the blend (sized twice: the blend depends on
      // the frame, the frame on the blend).
      const was = cursor;
      let target = rise - allow * data.fps;
      for (let pass = 0; pass < 2; pass++) {
        cursor = Math.min(rise, Math.max(was, target));
        blendSeconds = blendInto();
        target = rise - Math.max(0, allow - blendSeconds * CLOCK_LOSS) * data.fps;
      }
      cursor = Math.min(rise, Math.max(was, target));
      blendSeconds = blendInto();
      cutOnce = true;
      measures.cut += (cursor - was) / data.fps;
      measures.blendSeconds = blendSeconds;
      t = 0;
      state = 'entering';
      // The limbs the take has planted at that frame, and nothing holds yet: held where they
      // are drawn now (as `begin` holds the ones planted from the first frame).
      if (holds !== null) {
        const f = Math.floor(cursor);
        for (const contact of clip.contacts) {
          const k = contact.limb;
          if (holding[k] === 1 || f < contact.first || f > contact.last) continue;
          const p = GETUP_LIMB_POINTS[k];
          holding[k] = 1;
          holdRest[k] = 0;
          holdAt[k * 3] = body[p * 3];
          holdAt[k * 3 + 2] = body[p * 3 + 2];
          holdAt[k * 3 + 1] = Math.max(
            body[p * 3 + 1],
            floorUnder(body[p * 3], body[p * 3 + 2]) + set.thickness[p] * 0.5,
          );
        }
      }
    },

    release() {
      // (a take that ends in a run is not left on the way: it hands over itself)
      if (!early || !upSaid || state !== 'rising' || clipAt < 0 || runs !== null) return false;
      // What is written now is where the hand-back comes from; from the next frame the take
      // plays on under it.
      out = true;
      state = 'handing';
      handT = 0;
      handSized = false;
      for (let j = 0; j < J; j++)
        if (bones[j] !== null && j !== hipsJ && written[j] === 1) fromQ[j].copy(wroteQ[j]);
      fromP.copy(lastP);
      fromHipsQ.copy(lastQ);
      body.set(live);
      if (feetStay) readStood();
      // Where it stands NOW: over the middle of its feet as they are (where a plant holds
      // one, there), else under its hips; facing as the take ends.
      const facing = place[2];
      const c = Math.cos(facing);
      const s = Math.sin(facing);
      let atX = lastP.x;
      let atZ = lastP.z;
      let restX = set.restHips[0];
      let restZ = set.restHips[1];
      if (standOverFeet) {
        const l = GETUP_LIMB_POINTS[2] * 3;
        const r = GETUP_LIMB_POINTS[3] * 3;
        const lx = holding[2] === 1 ? holdAt[2 * 3] : live[l];
        const lz = holding[2] === 1 ? holdAt[2 * 3 + 2] : live[l + 2];
        const rx = holding[3] === 1 ? holdAt[3 * 3] : live[r];
        const rz = holding[3] === 1 ? holdAt[3 * 3 + 2] : live[r + 2];
        atX = (lx + rx) / 2;
        atZ = (lz + rz) / 2;
        restX = set.restFeet[0];
        restZ = set.restFeet[1];
      }
      place[0] = atX - (restX * c + restZ * s);
      place[1] = atZ - (-restX * s + restZ * c);
      measures.releasedSeconds = spent;
      say('stood');
      return true;
    },

    measure() {
      if (holds === null) return;
      for (let k = 0; k < 4; k++) {
        if (holding[k] === 0) continue;
        holds.endOf(k, end3);
        const far = Math.hypot(end3[0] - holdAt[k * 3], end3[2] - holdAt[k * 3 + 2]);
        measures.slid[k] = far;
        if (far > measures.slidMost) measures.slidMost = far;
      }
    },

    cancel() {
      if (state === 'idle') return;
      layer.restore();
      idle();
      say('cancelled');
    },

    setSet(next) {
      if (next === set) return;
      if (state !== 'idle') layer.cancel();
      set = next;
      data = next.data;
      bind();
    },
  };
  return layer;
}
