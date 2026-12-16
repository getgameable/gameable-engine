/**
 * seated — a character sat on something that moves, held to it where it is met.
 *
 * A seat, two grips and two foot rests are given each frame as places in the world
 * ({@link SeatedSpots}: a motorbike's, a chair's, a horse's). The pose is worked out from
 * the character's own skeleton and nothing else:
 *
 * - the hips on the seat: the middle of the two hip joints a little over the seat's
 *   surface (a share of the character's height), the hip line square across the seat;
 * - the back leaning forward just far enough for both hands to reach their grips with the
 *   elbows still bent, the pelvis taking a share of that lean;
 * - each hand held to its grip by a two-joint solve of the arm (the palm over the bar,
 *   the knuckles along it, the fingers closed round it), each foot held to its rest by a
 *   two-joint solve of the leg (the sole flat on the rest, the toes forward);
 * - the head looking where the seat goes, level against the lean, turning a little into a
 *   turn; the body leaning a little further into a turn than the seat does.
 *
 * It is a layer of its own after the animator: {@link SeatedPose.apply} writes over the
 * bones the animation posed and {@link SeatedPose.restore} takes the writing off again
 * before the animator next runs (the mixer writes a bone only when its value changes, so a
 * pose left on the bones would be read back as the animation).
 *
 * Allocation-free after construction.
 */
import { Matrix4, Quaternion, Vector3, type Object3D } from 'three/webgpu';

import { easeAhead } from '../motion/layers/seatedAhead';

import { mixSeatedPoses, SEATED_POSES, type SeatedPoses } from './seatedPoses';
import type { SeatedReference } from './seatedReference';

const DEG = Math.PI / 180;

/** The three joints of an arm or a leg, by bone name: shoulder, elbow, wrist; hip, knee, ankle. */
export interface SeatedLimbNames {
  /** The shoulder or the hip joint. */
  upper: string;
  /** The elbow or the knee. */
  lower: string;
  /** The wrist or the ankle. */
  end: string;
}

/** The first joints of three fingers, by bone name: they say which way the palm faces. */
export interface SeatedHandNames {
  /** The index finger's first joint. */
  index: string;
  /** The middle finger's first joint. */
  middle: string;
  /** The little finger's first joint. */
  little: string;
}

/** What a rig calls the joints a seated pose is written on. */
export interface SeatedJointNames {
  /** The pelvis. */
  hips: string;
  /**
   * The spine from the pelvis up; the last one carries the arms. Names the rig lacks are left
   * out. Whatever lies between the last one and the head is the neck.
   */
  spine: readonly string[];
  /** The head. */
  head: string;
  /** The arms, left then right. */
  arms: readonly [SeatedLimbNames, SeatedLimbNames];
  /** The legs, left then right. */
  legs: readonly [SeatedLimbNames, SeatedLimbNames];
  /** The ball of each foot, left then right: where the sole is, and which way the foot points. */
  balls?: readonly [string, string];
  /** Three knuckles of each hand, left then right: which way the palm faces. */
  knuckles?: readonly [SeatedHandNames, SeatedHandNames];
}

/** The engine's sample skeleton and a studio export of the first format (`aosrig_v0`). */
export const AOSRIG_SEATED_JOINTS: SeatedJointNames = Object.freeze({
  hips: 'root',
  spine: Object.freeze(['c_spine0', 'c_spine1', 'c_spine2', 'c_spine3']),
  head: 'c_head',
  arms: Object.freeze([
    Object.freeze({ upper: 'l_uparm', lower: 'l_lowarm', end: 'l_wrist' }),
    Object.freeze({ upper: 'r_uparm', lower: 'r_lowarm', end: 'r_wrist' }),
  ]) as unknown as readonly [SeatedLimbNames, SeatedLimbNames],
  legs: Object.freeze([
    Object.freeze({ upper: 'l_upleg', lower: 'l_lowleg', end: 'l_foot' }),
    Object.freeze({ upper: 'r_upleg', lower: 'r_lowleg', end: 'r_foot' }),
  ]) as unknown as readonly [SeatedLimbNames, SeatedLimbNames],
  balls: Object.freeze(['l_ball', 'r_ball']) as unknown as readonly [string, string],
  knuckles: Object.freeze([
    Object.freeze({ index: 'l_index1', middle: 'l_middle1', little: 'l_pinky1' }),
    Object.freeze({ index: 'r_index1', middle: 'r_middle1', little: 'r_pinky1' }),
  ]) as unknown as readonly [SeatedHandNames, SeatedHandNames],
});

/**
 * A studio export of the second format (the SOMA skeleton). Its fingers start with a joint in
 * the palm, so the knuckles are each finger's second joint.
 */
export const SOMA_SEATED_JOINTS: SeatedJointNames = Object.freeze({
  hips: 'Hips',
  spine: Object.freeze(['Spine1', 'Spine2', 'Chest']),
  head: 'Head',
  arms: Object.freeze([
    Object.freeze({ upper: 'LeftArm', lower: 'LeftForeArm', end: 'LeftHand' }),
    Object.freeze({ upper: 'RightArm', lower: 'RightForeArm', end: 'RightHand' }),
  ]) as unknown as readonly [SeatedLimbNames, SeatedLimbNames],
  legs: Object.freeze([
    Object.freeze({ upper: 'LeftLeg', lower: 'LeftShin', end: 'LeftFoot' }),
    Object.freeze({ upper: 'RightLeg', lower: 'RightShin', end: 'RightFoot' }),
  ]) as unknown as readonly [SeatedLimbNames, SeatedLimbNames],
  balls: Object.freeze(['LeftToeBase', 'RightToeBase']) as unknown as readonly [string, string],
  knuckles: Object.freeze([
    Object.freeze({
      index: 'LeftHandIndex2',
      middle: 'LeftHandMiddle2',
      little: 'LeftHandPinky2',
    }),
    Object.freeze({
      index: 'RightHandIndex2',
      middle: 'RightHandMiddle2',
      little: 'RightHandPinky2',
    }),
  ]) as unknown as readonly [SeatedHandNames, SeatedHandNames],
});

/** The GNM bone-name table for seated poses. */
export const GNM_SEATED_JOINTS: SeatedJointNames = Object.freeze({
  hips: 'pelvis',
  spine: Object.freeze(['spine_01', 'spine_02', 'spine_03', 'spine_04', 'spine_05']),
  head: 'head',
  arms: Object.freeze([
    Object.freeze({ upper: 'upperarm_l', lower: 'lowerarm_l', end: 'hand_l' }),
    Object.freeze({ upper: 'upperarm_r', lower: 'lowerarm_r', end: 'hand_r' }),
  ]) as unknown as readonly [SeatedLimbNames, SeatedLimbNames],
  legs: Object.freeze([
    Object.freeze({ upper: 'thigh_l', lower: 'calf_l', end: 'foot_l' }),
    Object.freeze({ upper: 'thigh_r', lower: 'calf_r', end: 'foot_r' }),
  ]) as unknown as readonly [SeatedLimbNames, SeatedLimbNames],
  balls: Object.freeze(['ball_l', 'ball_r']) as unknown as readonly [string, string],
  knuckles: Object.freeze([
    Object.freeze({ index: 'index_01_l', middle: 'middle_01_l', little: 'pinky_01_l' }),
    Object.freeze({ index: 'index_01_r', middle: 'middle_01_r', little: 'pinky_01_r' }),
  ]) as unknown as readonly [SeatedHandNames, SeatedHandNames],
});

const KNOWN: readonly SeatedJointNames[] = [
  AOSRIG_SEATED_JOINTS,
  SOMA_SEATED_JOINTS,
  GNM_SEATED_JOINTS,
];

/**
 * Which of the skeletons the engine knows a rig has, probed rather than declared: the
 * first set of names whose hips, head, arms and legs are all in the rig.
 *
 * @param root The rig root.
 * @returns The names, or null for a rig that has no body to seat (a head by itself).
 *
 * @example
 * ```ts
 * import { seatedJointsFor } from 'gameable/animation';
 *
 * console.log(seatedJointsFor(rig)?.hips); // 'root' on the sample character
 * ```
 */
export function seatedJointsFor(root: Object3D): SeatedJointNames | null {
  for (const names of KNOWN) {
    const needed = [
      names.hips,
      names.head,
      ...names.arms.flatMap((limb) => [limb.upper, limb.lower, limb.end]),
      ...names.legs.flatMap((limb) => [limb.upper, limb.lower, limb.end]),
    ];
    if (needed.every((name) => root.getObjectByName(name) !== undefined)) return names;
  }
  return null;
}

/** The pose's numbers: shares of the character's own lengths, and angles. */
export const SEATED = Object.freeze({
  /** The hip joints over the seat's surface, as a share of the head joint's height over the ankles. */
  hipRise: 0.058,
  /** The share of the back's lean the pelvis takes. */
  hipsShare: 0.6,
  /** How much of an arm's length the reach to a grip may use: the elbows stay bent. */
  reach: 0.9,
  /**
   * With a reference pose that straightens the arms in full (`armsStraight` 100): how much of
   * an arm's length the reach may use (the elbow about 8 degrees off straight), and the most
   * it is let use while the back's lean is still following (about 6 degrees off straight).
   * Between no straightening and all of it, the most goes from `reachSoft` to this.
   */
  reachStraight: 0.9975,
  reachStraightMost: 0.9985,
  /** The least and the most the back leans forward, radians. */
  leanMin: 10 * DEG,
  leanMax: 75 * DEG,
  /** The lean with no grips to reach. */
  leanFree: 14 * DEG,
  /**
   * A seat that leans back carries the rider's back: she lies against it, so the least lean
   * falls to `leanBack` and the arms may reach out straighter by `reclineReach`, both in
   * full once the seat leans `reclineFull` back.
   */
  leanBack: 2 * DEG,
  reclineReach: 0.08,
  reclineFull: 20 * DEG,
  /** Seconds the lean takes to follow a change. */
  leanSeconds: 0.15,
  /** How far the head can tip back against the chest, radians. */
  neckBack: 55 * DEG,
  /** How far the hand drops over a grip from level, radians. */
  wristDrop: 22 * DEG,
  /** Where the bar lies in the hand: along the palm and out of it, as shares of the palm's length. */
  palmAlong: 0.6,
  palmOut: 0.35,
  /** How far each of a finger's three joints closes round a grip, radians. */
  curl: Object.freeze([55 * DEG, 75 * DEG, 45 * DEG]),
  /** Where the rest lies under the foot: from under the ankle toward the ball, as a share. */
  soleAlong: 0.6,
  /** The sole under the ball joint, as a share of the foot's length. */
  soleUnder: 0.15,
  /** The most a shoe's sole adds under the foot, as a share of the head joint's height over the ankles. */
  shoe: 0.06,
  /** The body's own lean into a turn, as a share of the seat's lean, and at most. */
  turnLean: 0.3,
  turnLeanMax: 12 * DEG,
  /** The share of the bars' turn the chest takes. */
  barTurn: 0.5,
  /** The head's turn into a turn: times the bars' turn, at most; and how level it stays (0: with the seat, 1: with the horizon). */
  headTurn: 1.2,
  headTurnMax: 25 * DEG,
  headLevel: 0.6,
  /**
   * With something laid over the pose ({@link SeatedOverlay}): how much of an arm's length a
   * hand that holds its grip may use once the trunk has been turned further. Past it the
   * turn laid on the trunk is taken back until the hand reaches again.
   */
  reachHeld: 0.985,
  /**
   * With something laid over the pose and a keep-out shape: the gap to the shape from which
   * a turn laid on the trunk is taken up less and less, metres. A move comes to rest
   * against the shape; it never stops dead on it and never goes into it.
   */
  laidSoft: 0.05,
  /** The most the back is raised to keep a turn laid on the trunk out of a keep-out shape, radians. Past it the turn itself is taken back. */
  laidRaise: 70 * DEG,
  /**
   * With something laid over the pose and a keep-out shape: the most the elbow or the knee
   * of a limb the overlay has driven is swung about the line from its first joint to its
   * end to keep the limb out of the shape, radians; and the most the whole limb is turned
   * about its first joint with it, up for an arm and outward for a leg (by the square of
   * the swing's share: a little giving way is nearly all swing).
   */
  laidSwing: 90 * DEG,
  laidLift: 50 * DEG,
  /**
   * With a take known ahead ({@link SeatedOverlay.ahead}) and a keep-out shape: the gap a
   * part of the trunk, the neck or the head is planned to keep to the shape where the take
   * would bring it nearer (or as much as the pose alone leaves that part, where that is
   * less), metres. A take that never comes this near needs nothing and gets nothing.
   */
  aheadClear: 0.002,
  /**
   * The least rate at which what a plan gives up may come on and go, radians a second of
   * the take's own time (where the take's own trunk moves faster on those frames, as fast
   * as that).
   */
  aheadRate: 30 * DEG,
  /** The half width of a plan's rounding, samples of the take ({@link SeatedAhead.step}). */
  aheadRound: 2,
  /** How near the back's planned raise and the take's own fold are when one hands over to the other softly, radians. */
  aheadBlend: 2 * DEG,
  /** Seconds in which what a plan still gives up when its take is over (stopped, or its last frame passed) goes out. */
  aheadOut: 0.25,
  /**
   * With a take known ahead: the gap a limb the take drives is planned to keep to the shape
   * (or as much as the same limb leaves on its own spot, where that is less), metres; and
   * the least speed at which its hand or foot may give way and come back, metres a second
   * of the take's own time (where the hand or foot itself moves faster on those frames, as
   * fast as that).
   */
  aheadLimbClear: 0.01,
  /**
   * How fast a driven hand or foot gives way and comes back: what it gives is taken out of
   * its OWN motion. It comes on only while the hand or foot itself moves against the way
   * out (toward where it would enter the shape), by this share of that motion, and goes
   * out only while it moves along the way out, by the same share: the hand is slowed on
   * its way in, never moved by what it gives (a wind-up far from the shape keeps the
   * take's own path). Beside it a drift of `aheadLimbDrift` metres a second of the take's
   * own time either way, so a plan always closes.
   */
  aheadLimbShare: 0.6,
  aheadLimbDrift: 0.05,
  /**
   * What a driven hand or foot gives comes on only where the limb, as the take alone has it,
   * is within this distance of the shape, metres at a stature of 1.7 m (in full within half
   * of it): far from the shape the hand keeps the take's own path.
   */
  aheadLimbNear: 10,
  /** The furthest a hand or foot is planned to give way, metres at a stature of 1.7 m. */
  aheadLimbMost: 0.6,
  /**
   * A limb on its way back to its spot (let go of by a move that was replaced or stopped, or
   * from a held pose; it is in no plan): the distance from the shape within which its hand or
   * foot begins to give way, metres at a stature of 1.7 m, and the seconds in which it gives
   * what is missing of that distance (a share of it each frame).
   */
  backSoft: 0.02,
  backTime: 0.04,
  /**
   * With a knee spot ({@link SeatedSpots.knees}): how far the middle of the knee joint
   * stands out from the side it rests against, as a share of the head joint's height over
   * the ankles (half the knee's own width).
   */
  kneeHalf: 0.036,
  /**
   * With a reference pose or the feel: the share of an arm's length from which what they
   * add to the trunk begins to be taken back, softly, so that a hand that holds its grip
   * never reaches past `reachHeld` because of them.
   */
  reachSoft: 0.95,
  /**
   * Seconds in which the share of a laid turn that was taken back for a holding hand goes
   * over to what the hands that hold now ask, when a move takes that hand off its grip (or
   * a hand counts as holding again): eased from standing still, never a step.
   */
  heldEase: 0.4,
  /** The most any amount of a reference pose is taken as, radians either way. */
  referenceMost: 60 * DEG,
  /** The gap left between the rider's body and a keep-out shape when the shape states none, metres. */
  keepClear: 0.01,
  /** The most an elbow is raised outward to clear a keep-out shape, radians. */
  keepSwivel: 100 * DEG,
  /**
   * While a move lays a turn on the trunk: the fastest either bone of a holding arm is
   * turned by its swivel off a keep-out shape, radians a second (where what the shape asks
   * in one frame would turn it faster, the swivel goes as far as this lets it and catches up
   * on the frames after).
   */
  keepArmRate: 600 * DEG,
  /**
   * With a keep-out shape: the back comes to rest on the shape softly. From this far above
   * the lean at which the trunk would touch, the lean still asked for is taken up less and
   * less, so a pose, a spring passing its rest or the feel's fold never stops dead on the
   * shape, radians.
   */
  keepSoft: 4 * DEG,
  /** The most the head is tipped back up to keep a chin or a helmet off a keep-out shape, radians. */
  keepNod: 40 * DEG,
  /** The gap left where a leg lies against a keep-out shape's side, metres. */
  keepPress: 0.008,
  /** The most a heel is raised in its foot's own plane to give the rise a pose asks against the rest's up, radians. */
  heelMost: 70 * DEG,
  /** The most a knee is moved outward off its spot to keep the leg out of a keep-out shape's side, metres at a stature of 1. */
  keepKnee: 0.2,
  /**
   * The rider's body where a seat states none ({@link SeatedKeepOut.body}), from the
   * skeleton alone (shares tuned on two measured bodies, a slim one and a broad one: a
   * limb's radii come out within half a centimetre of theirs, the trunk's within one; how
   * far the trunk's front lies ahead of the spine does not: it is 3 cm too far forward on the
   * slim one and 3 cm too far back on the broad one, so a seat that cares states a measured
   * body). Each limb's radius at four places along each bone, as shares of that bone's
   * length; the knee's of the thigh's length and the elbow's of the upper arm's; the trunk's
   * half width as a share of the width between the hip joints at the first spine bone and
   * between the shoulder joints at the last; its middle ball's radius as a share of that half
   * width; how far its front lies ahead of the spine, the neck's radius and the head's, as
   * shares of the stature.
   */
  bodyThigh: Object.freeze([0.18, 0.205, 0.168, 0.137]),
  bodyShin: Object.freeze([0.137, 0.138, 0.11, 0.074]),
  bodyUpperArm: Object.freeze([0.165, 0.173, 0.154, 0.14]),
  bodyForearm: Object.freeze([0.142, 0.139, 0.116, 0.093]),
  bodyKnee: 0.126,
  bodyElbow: 0.136,
  bodyTrunkWide: Object.freeze([0.62, 0.6]),
  bodyTrunkRound: 0.6,
  bodyTrunkAhead: 0.087,
  bodyNeck: 0.043,
  bodyHead: 0.066,
});

/**
 * One rounded part of a rider's body: a ball carried by one joint ({@link SeatedBody}).
 */
export interface SeatedBodyBall {
  /** The part of the body it belongs to, in plain words ('chest', 'left thigh'): for reports. */
  part: string;
  /**
   * The joint that carries it, by the rig's own name. A joint the seated pose does not turn
   * itself (a twist joint, a finger) stands for the nearest joint above it that it does.
   */
  joint: string;
  /** Its middle with the rig at rest, in the rig's own frame (+z forward, +y up), in the rig's units. */
  at: readonly [number, number, number];
  /** Its radius, in the rig's units. */
  radius: number;
}

/**
 * A rider's body as rounded shapes that lie on its real surface, measured once off the
 * character's own mesh (`packages/animation/tools/measure_body.py`), so that a keep-out shape stops
 * the body where it truly touches. A ball named part 'hips', a hand's or a boot's is not
 * held off the shape: the hips sit on the seat, a hand holds its grip and a boot stands on
 * its rest.
 */
export interface SeatedBody {
  /** The balls. */
  balls: readonly SeatedBodyBall[];
}

/**
 * The sides of a thing a character sits on, as a map: a grid of `columns` by `rows` places
 * `step` metres apart in the thing's own frame, a row running along the thing (+z) from
 * `z0`, the rows going up (+y) from `y0`; `left[row * columns + column]` is how far the
 * thing's surface reaches to its left there (its x, metres) and `right[...]` how far to its
 * right, or a number that is not finite where there is nothing at that height. Made once
 * from the thing's own model, with the map of its top
 * (`packages/animation/tools/keepout_shape.py`).
 */
export interface SeatedKeepOutSides {
  /** The first place's height and its place along, metres. */
  y0: number;
  z0: number;
  /** The distance between two places, metres. */
  step: number;
  /** How many places along (z) and up (y). */
  columns: number;
  rows: number;
  /** The furthest surface to the left (+x) and to the right (-x) at each place. */
  left: ArrayLike<number>;
  right: ArrayLike<number>;
}

/**
 * The feel's numbers ({@link SeatedFeel}): the rider's body follows the machine's lean, its
 * bars and its changes of speed by springs, so it lags, overshoots a little and settles,
 * instead of being a direct function of the machine each frame.
 *
 * A spring here is stated by its frequency and its damping (1 would be no overshoot at
 * all). After a sudden change of the machine, a spring of damping 0.5 passes its rest by
 * 16 % of the change and one of 0.6 by 9.5 %. A rider of another mass has the frequencies
 * times `sqrt(70 / mass)`: slower into a hold and out of it when heavier.
 */
export const SEATED_FEEL = Object.freeze({
  /** The mass the frequencies below are stated for, kilograms. */
  mass: 70,
  /** The least and the most mass taken, kilograms. */
  massMin: 30,
  massMax: 250,
  /** The trunk's follow of the machine's lean, of its bars and of its changes of speed: hertz, and damping. */
  trunkHz: 1.5,
  trunkDamping: 0.5,
  /** The head's follow of the trunk (it lags the trunk, then levels itself): hertz, and damping. */
  headHz: 1.0,
  headDamping: 0.6,
  /** The share of the machine's lean the chest is left behind by while the lean is new, and at most. */
  carry: 0.5,
  carryMax: 15 * DEG,
  /** The chest's pitch for a change of speed: radians forward for each m/s2 of braking (back under drive), and at most. */
  pitch: 1.2 * DEG,
  pitchMax: 12 * DEG,
  /** Seconds in which the measured change of speed is halved toward its new value (the seat's place is read frame by frame). */
  speedSeconds: 0.08,
  /** A seat that moves faster than this between two frames was put there, not driven, m/s: the feel starts again at rest. */
  speedMost: 150,
});

/**
 * The feel of a seated rider: with one given ({@link SeatedSpots.feel}) the trunk and the
 * head follow the machine by springs ({@link SEATED_FEEL}); the hips stay on the seat, and
 * every hand and foot on its spot. Left out, the pose is a direct function of the machine,
 * as before.
 */
export interface SeatedFeel {
  /** The rider's mass, kilograms: a heavier rider follows slower, into a hold and out of it. Left out: 70. */
  mass?: number;
  /** How much of the feel: 0 none, 1 as built. Left out: 1. */
  amount?: number;
}

/** A place in the world with a facing: its +z forward, its +y up, its +x to the left. */
export interface SeatedSpot {
  /** Where, world. */
  readonly position: Vector3;
  /** How it is turned, world. */
  readonly quaternion: Quaternion;
}

/**
 * The top of a thing a character sits on, as a map of heights: a grid of `columns` by `rows`
 * places `step` metres apart in the thing's own frame, the first at (`x0`, `z0`), a row
 * running across the thing (+x), the rows going along it (+z); `heights[row * columns +
 * column]` is the height of the thing's surface there (its y, metres), or a number that is
 * not finite where there is nothing. Made once from the thing's own model (a ray shot down
 * at each place, or its triangles laid into the grid).
 */
export interface SeatedKeepOutMap {
  /** The first place's x and z in the thing's frame, metres. */
  x0: number;
  z0: number;
  /** The distance between two places, metres. */
  step: number;
  /** How many places across (x) and along (z). */
  columns: number;
  rows: number;
  /** The heights, row by row. */
  heights: ArrayLike<number>;
}

/**
 * The shape of a thing a character sits on as distances: a grid of `columns` by `rows` by
 * `layers` places `step` metres apart in the thing's own frame, the first at (`x0`, `y0`,
 * `z0`), a row running across the thing (+x), the rows going up (+y), the layers along it
 * (+z); `distances[(layer * rows + row) * columns + column]` is how far that place is from
 * the shape's surface, metres: over 0 outside the shape, under 0 inside it. Made once from
 * the two maps of the same model (`packages/animation/tools/keepout_field.py`), so it says
 * the same shape. Read between its places; outside the grid the way to the grid is added to
 * the nearest place's distance.
 */
export interface SeatedKeepOutField {
  /** The first place, metres in the thing's frame. */
  x0: number;
  y0: number;
  z0: number;
  /** The distance between two places, metres. */
  step: number;
  /** How many places across (x), up (y) and along (z). */
  columns: number;
  rows: number;
  layers: number;
  /** The distances, metres: layer by layer, each row by row. */
  distances: ArrayLike<number>;
}

/**
 * The shape of what a character sits on that no part of its body may enter
 * ({@link SeatedSpots.keepOut}): the thing's top as a map of heights, and where the thing
 * is this frame. Everything under the map's surface counts as the thing.
 */
export interface SeatedKeepOut {
  /** The frame the map is stated in, world: the thing's own (its +y up, its +z forward). */
  frame: SeatedSpot;
  /** The map. */
  map: Readonly<SeatedKeepOutMap>;
  /** The gap left between the body and the surface, metres. Left out: 0.01. */
  clearance?: number;
  /**
   * The thing's sides. With them a part of the body counts as inside only where it is both
   * under the top and between the sides (a knee pressed against a tank's flank is beside
   * it, not in it), and a leg that would be inside a side is moved outward until it lies
   * against it. Left out: everything under the top counts as the thing.
   */
  sides?: Readonly<SeatedKeepOutSides> | null;
  /**
   * The same shape as distances ({@link SeatedKeepOutField}). With it
   * {@link SeatedPose.gapAt} and {@link SeatedPose.keepGap} are true distances to the
   * shape's surface, which grow steadily from far away (no step at the maps' edges or over
   * the thing's highest part): what a move that approaches the thing softly needs. The
   * pose itself is held off the shape by the maps as before: the same pose to the last bit
   * with the field and without. Left out: the two measures are as before.
   */
  field?: Readonly<SeatedKeepOutField> | null;
  /**
   * The rider's own body ({@link SeatedBody}). Left out: rounded shapes from the skeleton's
   * proportions alone (`SEATED.bodyThigh` and its neighbours), which fit a slim body.
   */
  body?: Readonly<SeatedBody> | null;
  /**
   * Whether what is laid over the pose (a move played from the seat: {@link SeatedOverlay})
   * is kept out of the shape as the pose is: its trunk, its neck and its head. Left out or
   * `false`: a move is laid on as it is, whatever it goes into (the pose itself is still
   * held off the shape, and every gap is still measured and said: {@link SeatedPose.gapOf},
   * `keepGap`). OFF UNLESS ASKED (`true`), because the limit as it stands is not usable yet:
   * it comes on within two drawn frames and takes more of a move than touching would
   * (measured on takes performed from the riding posture: a long kick that never enters the
   * machine has its back raised 17 to 18 degrees and a forearm turned 28 to 36 degrees in
   * one drawn frame).
   */
  laid?: boolean;
  /**
   * Whether a limb the overlay drives (its `acting`, its `also`) is turned to keep it out of
   * the shape. NOT READY: left out, `false`. On a real seat the swing of an elbow about the
   * line from the shoulder to the hand cannot clear a forearm that lies across a bar: the
   * limb is then turned by all it may be at once (measured on a forward throw: the upper
   * arm 82 degrees in one drawn frame, and the arm still 3 cm inside). The gap of a driven
   * limb is measured and said either way ({@link SeatedPose.gapOf}, `keepGap`).
   */
  laidLimbs?: boolean;
}

/** Where a seated character meets what it sits on, this frame. */
export interface SeatedSpots {
  /** The seat: the top of its surface under the hips. */
  seat: SeatedSpot;
  /**
   * The grips, left then right, or null for a hand left to the animation. A grip's +x runs
   * along its bar toward the character's left, its +z is the way the knuckles point.
   */
  hands: readonly [SeatedSpot | null, SeatedSpot | null];
  /** The foot rests, left then right (the top of each), or null for a foot left to the animation. */
  feet: readonly [SeatedSpot | null, SeatedSpot | null];
  /**
   * How far the seat leans back in the frame of the thing it is part of, radians; left out
   * or 0 for a seat that stands upright in its thing (a motorbike's). Not the thing's own
   * tilt on a slope: only how the seat is built.
   */
  recline?: number;
  /**
   * Where each knee rests on the side of what is sat on (a motorbike's tank), left then
   * right, or null for a knee left to the pose: the point on the surface the knee's inner
   * side lies against. With one given the leg is bent so that its knee rests there, with
   * the foot on its rest and the hips on the seat. A spot the leg's two lengths cannot
   * bring the knee to is not met: the knee then stays against the same side (at the spot's
   * distance from the middle of what is sat on) and goes as near the spot as it can, so
   * one spot serves a rider of any size ({@link SeatedPose.kneeMiss} says how far off it
   * ends). The side is the plane through the spot across the spot's own +x (as with every
   * spot, +x is the rider's left: the way out of the side at the left knee, the way in at
   * the right): a spot that is not turned stands for a side that runs straight along the
   * machine, and one turned about its up for a tank that widens. Left out: the knees point
   * forward and a little out, as before.
   */
  knees?: readonly [SeatedSpot | null, SeatedSpot | null] | null;
  /**
   * The reference pose this rider follows on this seat where the seat leaves the body free
   * (a hand-set record, or one read off a performed take: `readSeatedReference`). Left out:
   * the pose's own, the same on both sides, as before.
   */
  pose?: Readonly<SeatedReference> | null;
  /**
   * Several poses of this rider on this seat, mixed by what the machine does: the pose
   * running straight and the pose in a turn to each side, in full once the machine leans
   * `leanFull`. The hips and the head go into a turn first (they are in full at a share of
   * that lean), the rest of the body with the lean. With the feel the mix follows the feel's
   * own springs, the hips and the head a little ahead of a lean that is growing, so the
   * rider sets up for a turn, and comes back out of it late and with a settle. Used in
   * place of `pose`. Left out: `pose`, as before.
   */
  poses?: Readonly<SeatedPoses> | null;
  /**
   * The feel: the body follows the machine by springs instead of directly. Left out: as
   * before. Give it every frame it is wanted; a frame without it starts it again at rest.
   */
  feel?: Readonly<SeatedFeel> | null;
  /**
   * The shape of the thing sat on that the body may not enter (a motorbike's tank, its
   * bars, its sides): a real limit, whatever the pose asks. The trunk, the neck and the head
   * go no lower than where they touch it: a pose's further lean, a spring passing its rest
   * and the feel's fold forward all come to rest on it, softly (`SEATED.keepSoft`). The back
   * stays as upright as that needs, down to the least lean that lets the hands reach with
   * the arms out nearly straight; where even that lean leaves the trunk inside (a rider hung
   * off to a side), what the pose and the feel add to the trunk gives way as far as needed
   * ({@link SeatedPose.kept} says how much is left). A head that would be inside is tipped
   * back up. An elbow or a forearm that would be inside is raised outward until it is
   * clear; with the shape's sides, a knee, a thigh or a shin that would be inside a side is
   * moved outward until it lies against it. The body is taken as rounded shapes carried by
   * its joints ({@link SeatedKeepOut.body}: the rider's own, measured off its mesh, or
   * shapes from the skeleton's proportions). The hips stay on the seat, every hand on its
   * grip and every foot on its rest; those and what lies on the seat (the first half of each
   * thigh) or at a grip (the last quarter of each forearm) are not held off. Left out: no
   * limit, as before.
   */
  keepOut?: Readonly<SeatedKeepOut> | null;
}

/**
 * A take known ahead: what an overlay ({@link SeatedOverlay.ahead}) can say of the move it
 * plays before the move is played, without moving its plays on. The seated pose asks for
 * each sample of the take once, when the take is asked (`serial` changes), stands the take's
 * turn at that sample on the bones, and works out what the sample needs to stay out of a
 * keep-out shape.
 */
export interface SeatedAhead {
  /** A number that changes each time another take is asked. 0: no take was asked yet. */
  readonly serial: number;
  /** How many samples the take asked last has (its first frame is sample 0), and the seconds of the take's own time between two. */
  readonly samples: number;
  readonly step: number;
  /**
   * Where the take is on the frame being written, in samples (a part of a sample counts),
   * read after {@link SeatedOverlay.trunk} was called. Past the last sample (or not a
   * number that has an end): no take plays any more.
   */
  readonly at: number;
  /**
   * Stand the take's own turn at a sample on the bones of the trunk, the neck and the head,
   * in full (with no blend in or out), over what stands on them (the seated pose alone).
   * Nothing else is written and no play moves on; the seated pose puts the bones back.
   *
   * @param sample Which sample, 0 to `samples - 1`.
   * @param spots Where the seat, the grips and the rests are this frame.
   * @param pelvis Written: the pelvis' own turn on the seat at that sample, in the pelvis' own frame (as {@link SeatedOverlay.pelvis} answers it).
   * @returns Whether the pelvis is turned at all at that sample.
   */
  stand(sample: number, spots: Readonly<SeatedSpots>, pelvis: Quaternion): boolean;
  /**
   * Lay a limb the take drives on the bones as the take lays it at a sample (the limb
   * standing on its own spot from the trunk as it stands on the bones now), its hand or
   * foot moved by `give`; what an earlier call wrote is put back first. With `sample` under
   * 0 the bones are only put back. Left out: no driven limb is planned.
   *
   * @param sample Which sample, or under 0 to put the bones back.
   * @param spots Where the seat, the grips and the rests are this frame.
   * @param slot 0: the overlay's `acting` limb; 1: its `also`.
   * @param give How far the hand or foot is moved from where the take lays it, metres in the seat's own frame.
   * @returns The limb laid (0 the left hand, 1 the right hand, 2 the left foot, 3 the right foot), or -1 when the take lays none there.
   */
  limb?(
    sample: number,
    spots: Readonly<SeatedSpots>,
    slot: number,
    give: Readonly<Vector3>,
  ): number;
  /**
   * Told once for each sample when a plan is made: how far the hand or foot of a driven limb
   * is to give way at that sample, eased over the take; the overlay moves the limb's end by
   * it while the take plays. With `sample` under 0: nothing is given at any sample.
   *
   * @param slot 0: the `acting` limb; 1: the `also`.
   * @param sample Which sample, or under 0 for none at all.
   * @param x Metres in the seat's own frame.
   * @param y Metres.
   * @param z Metres.
   */
  give?(slot: number, sample: number, x: number, y: number, z: number): void;
  /**
   * On a drawn frame, after {@link SeatedOverlay.limbs}: move the hand or foot of a driven
   * limb further by `more` and lay the limb again (the net under the plan: a ball of the
   * limb is inside the shape on this frame). The overlay keeps what it was moved by and lets
   * it go again, slowly, on the frames after.
   *
   * @param slot 0: the `acting` limb; 1: the `also`.
   * @param more How much further, metres in the seat's own frame.
   * @returns Whether the limb was laid again.
   */
  nudge?(slot: number, more: Readonly<Vector3>): boolean;
  /**
   * Whether a limb is one the overlay has let go of and still brings back to its spot
   * (the limb of a move that was replaced or stopped, or of a held pose that was let go
   * of). Its way back is in no plan: the seat keeps it out of the shape on the drawn
   * frames with {@link SeatedAhead.nudgeBack}.
   *
   * @param which The limb: 0 the left arm, 1 the right arm, 2 the left leg, 3 the right leg.
   * @returns Whether it is on its way back.
   */
  settles?(which: number): boolean;
  /**
   * On a drawn frame, after {@link SeatedOverlay.limbs}: move the hand or foot of a limb
   * on its way back further by `more` and bend the limb to it (a ball of the limb is
   * inside the shape on this frame). The overlay keeps what it was moved by and lets it
   * go again, slowly, on the frames after.
   *
   * @param which The limb.
   * @param more How much further, metres in the seat's own frame.
   * @param middle Whether the elbow or knee is moved instead, the hand or foot staying
   *   where it is (the ball that is inside rides on the bone above the elbow or knee).
   * @returns Whether the limb was bent again.
   */
  nudgeBack?(which: number, more: Readonly<Vector3>, middle?: boolean): boolean;
}

/** What a plan made ahead holds ({@link SeatedPose.laidPlan}). */
export interface SeatedLaidPlan {
  /** The take's number ({@link SeatedAhead.serial}) and how many samples it has. */
  serial: number;
  samples: number;
  /** How many samples need something given up to stay out of the shape. 0: the take needs nothing, and nothing is done. */
  needing: number;
  /** The largest share of the hips' turn on the seat any sample needs taken back, 0 to 1, and the largest raise of the back any needs, radians. */
  back: number;
  raise: number;
  /** How many samples even the whole raise does not keep out (the net then acts there). */
  stuck: number;
  /** How many samples a driven limb's hand or foot gives way on, the furthest it gives way, metres, and how many samples that does not keep the limb out. */
  limbNeeding: number;
  limbGive: number;
  limbStuck: number;
  /** The fastest what is given up may come on or go on any sample, radians a second of the take's own time (the take's own trunk's speed there, or `SEATED.aheadRate`). */
  rate: number;
  /** Milliseconds the plan took to make. */
  ms: number;
}

/**
 * Something laid over the seated pose, between its steps: a performed move played from the
 * seat (a kick, a punch, a throw: `createSeatedMoves`). The seated pose is written in two
 * steps, and the overlay is called after each:
 *
 * 1. the hips on the seat, the trunk leaned, the head levelled; then {@link
 *    SeatedOverlay.trunk}, which may turn the trunk and the head further (never the hips:
 *    an overlay that has the pelvis roll or swivel ON the seat says so with {@link
 *    SeatedOverlay.pelvis}, and the pose turns it about the seat's spot);
 * 2. every hand held to its grip and every foot to its rest, FROM the trunk as it now
 *    stands (so a hand that holds on stays on its grip whatever the trunk does); then
 *    {@link SeatedOverlay.limbs}, which may take a limb off its spot.
 *
 * A turn of the trunk that would pull a holding hand off its grip is taken back as far as
 * needed (`SEATED.reachHeld`). An overlay that writes nothing leaves the pose the same to
 * the last bit.
 *
 * With a keep-out shape that asks for it ({@link SeatedSpots.keepOut} with `laid: true`;
 * off unless asked, see {@link SeatedKeepOut.laid}) the trunk, the neck and the head are
 * kept out of the shape whatever the overlay turns them to: the back is RAISED about the
 * seat's own left as far as that takes (the turn to the side and the twist are kept; only
 * the fold into the shape is given up; the head keeps the turn it was given), softly from
 * `SEATED.laidSoft` off the shape, and never nearer to it than the pose alone already is.
 * Where raising the back is not enough the turn itself is taken back. What was given up
 * is said: {@link SeatedPose.laidRaised} and {@link SeatedPose.laidKept}.
 *
 * NOT READY, off unless the shape says `laidLimbs: true` ({@link SeatedKeepOut.laidLimbs}):
 * a limb the overlay has driven (`acting`, `also`) is kept out of the shape after the
 * overlay's `limbs` step: its elbow or its knee is swung about the line from its first joint
 * to its end (the hand or the foot stays where the move put it), and as the swing grows
 * the whole limb is turned about its first joint with it, up for an arm, outward for a leg
 * ({@link SeatedPose.laidLimb}); softly, and never asked to be further off the shape than
 * the same limb was on its own spot this frame. The hand and the foot themselves are not
 * tried against the shape (they rest on the machine).
 */
export interface SeatedOverlay {
  /**
   * The take the overlay plays, known ahead ({@link SeatedAhead}). With it and a keep-out
   * shape that asks for the limit, what each frame of the take needs to stay out of the
   * shape is worked out once, when the take is asked, and eased over the take's own time;
   * the limit that meets the shape frame by frame then only stands under it as a net. Left
   * out: the limit works frame by frame, as before.
   */
  readonly ahead?: SeatedAhead;
  /**
   * The limb the overlay has taken off its spot, which the trunk is not held back for: 0
   * the left hand, 1 the right hand, 2 the left foot, 3 the right foot; -1 for none.
   */
  readonly acting: number;
  /**
   * A second limb the overlay has taken off its spot (a hand that goes with the body in a
   * kick), which the trunk is not held back for either: numbered as `acting`; -1 or left
   * out for none.
   */
  readonly also?: number;
  /**
   * Of the turn laid on the trunk that is taken back so that a hand holding its grip goes on
   * reaching it, the share the neck and the head keep all the same, 0 to 1: they move no
   * shoulder, so the hands hold as they do without it. 1: the neck and the head turn as the
   * overlay laid them while only the spine is held back. 0 or left out: one share for the
   * whole trunk, as before. (What keeps the head out of a keep-out shape is not changed.)
   */
  readonly headKeeps?: number;
  /**
   * The pelvis' own turn on the seat this frame, asked before `trunk`: how far a performed
   * move rolls and swivels the hips, in the pelvis' own frame. The pose turns the pelvis by
   * it about the seat's spot (the hips roll ON the seat: they do not leave it), and solves
   * the legs and the arms from the pelvis as it then stands. It is taken back with the
   * trunk's turn, by the same share, when a hand that holds its grip could not reach. Left
   * out, or answered false: the hips are never turned, as before.
   *
   * @param dt Seconds since the last frame.
   * @param spots Where the seat, the grips and the rests are this frame.
   * @param out Written: the turn, in the pelvis' own frame.
   * @returns Whether the pelvis is turned at all this frame.
   */
  pelvis?(dt: number, spots: Readonly<SeatedSpots>, out: Quaternion): boolean;
  /**
   * After the trunk and the head are written, before the limbs are solved.
   *
   * @param dt Seconds since the last frame.
   * @param spots Where the seat, the grips and the rests are this frame (what `apply` was given).
   */
  trunk(dt: number, spots?: Readonly<SeatedSpots>): void;
  /**
   * After the limbs are solved: the last writing of the frame.
   *
   * @param dt Seconds since the last frame.
   * @param spots Where the seat, the grips and the rests are this frame (what `apply` was given).
   */
  limbs(dt: number, spots?: Readonly<SeatedSpots>): void;
}

/** A seated pose on one rig. */
export interface SeatedPose {
  /** The names the pose is written on. */
  readonly joints: SeatedJointNames;
  /** How far the back leans forward now, radians. */
  readonly lean: number;
  /**
   * How far each hand and foot ended from where it was to be, metres: left hand, right
   * hand, left foot, right foot. NaN for one with no spot. More than a few millimetres
   * means the spot is out of the limb's reach.
   */
  readonly miss: Float32Array;
  /**
   * How far the middle of each knee joint ended from where its knee spot asks it to be,
   * metres: left, right. NaN for a knee with no spot. More than a few millimetres means the
   * leg's two lengths do not let the knee reach the spot with the foot on its rest.
   */
  readonly kneeMiss: Float32Array;
  /**
   * How much of what a reference pose and the feel add to the trunk is in use: 1, or less
   * when a hand that holds its grip could not have reached with all of it, or when a
   * keep-out shape left no other way to keep the trunk out of it.
   */
  readonly kept: number;
  /**
   * With a keep-out shape: how far the back's lean is held up from the lean the pose, its
   * springs and the feel have it at this frame, radians (0: the shape takes nothing).
   */
  readonly heldUp: number;
  /**
   * With a keep-out shape: whether every part of the body that is held off it (the trunk,
   * the neck, the head, the arms, the legs) is out of it, as the pose was written this
   * frame (after anything laid over it has written its limbs): under 0 where a part is
   * inside, by that much, metres (nothing was left to give way); over 0 where all are out (how far the nearest place tried on the body is from
   * being inside, up or sideways: not the shortest way to the shape, and without an end
   * where no part is over the shape at a height its sides have). With the shape's distances
   * ({@link SeatedKeepOut.field}): the true distance from the nearest of those parts to the
   * shape's surface, always a number, with no step. NaN without a shape.
   */
  readonly keepGap: number;
  /**
   * With a keep-out shape: how far a ball is from being inside the shape as the shape stood
   * in the last frame written (a caller that moves a limb itself, a move played from the
   * seat, asks for the limb's own balls). Under 0: inside by that much, metres; over 0: out
   * of it (how far its nearest place tried is from being inside, up or sideways; without an
   * end where the ball is not over the shape at a height its sides have, so it steps from
   * there to a centimetre or two as a ball comes down over the thing). With the shape's
   * distances ({@link SeatedKeepOut.field}): the true distance from the ball to the shape's
   * surface (the distance at its middle less its radius), which changes by no more than
   * the ball moves, from any distance. NaN without a shape.
   *
   * @param middle The ball's middle, world.
   * @param radius Its radius, metres.
   * @returns The gap, metres.
   */
  gapAt(middle: Vector3, radius: number): number;
  /**
   * With a keep-out shape: the smallest gap of one part of the body to the shape, as the
   * bones now stand (after a frame is written: the frame as drawn), with no gap asked for.
   * Under 0: that part is inside by that much, metres. NaN without a shape, or where the
   * body has no ball of that part that is held off the shape.
   *
   * @param part Which part: the trunk with the neck, the head, an arm or a leg (without
   *   the hand, the foot and what lies on the seat: those are never held off a shape).
   * @returns The gap, metres.
   */
  gapOf(part: SeatedBodyPart): number;
  /**
   * With something laid over the pose ({@link SeatedOverlay}) and a keep-out shape: how far
   * the back was raised this frame to keep what was laid out of the shape, radians. 0 where
   * nothing had to give.
   */
  readonly laidRaised: number;
  /**
   * With something laid over the pose: the share of its turn of the trunk (and of the
   * pelvis) that was kept this frame, 0 to 1: under 1 where a hand that holds its grip
   * could not reach, or where raising the back did not keep the trunk out of a keep-out
   * shape. 1 where nothing was taken back, and with nothing laid.
   */
  readonly laidKept: number;
  /**
   * With a take known ahead ({@link SeatedOverlay.ahead}) and a keep-out shape: the share of
   * the hips' own turn on the seat that was taken back this frame, 0 to 1 (a part that rides
   * on the hips or on the first joint of the spine would have entered the shape). 0 where
   * nothing had to give.
   */
  readonly laidBack: number;
  /**
   * With a take known ahead and a keep-out shape: how many frames, since this pose was made,
   * the limit under the plan had to act (a part was truly inside the shape after the plan:
   * the machine or the rider stood otherwise than when the take was asked). A plan that
   * holds leaves it where it was.
   */
  readonly laidNet: number;
  /**
   * With a take known ahead and a keep-out shape: the plan made for the take asked last
   * ({@link SeatedLaidPlan}), or null when none was made. Read only: the same record is
   * written again for each take.
   */
  readonly laidPlan: Readonly<SeatedLaidPlan> | null;
  /**
   * With something laid over the pose and a keep-out shape: how far the limbs the overlay has
   * driven (its `acting` and its `also`) were turned this frame to keep them out of the
   * shape, radians: the most of them. 0 where none had to give.
   */
  readonly laidLimb: number;
  /**
   * The reference pose in use this frame: the one given, or, with several poses, their mix as
   * the machine's lean, its speed and its braking (and the feel's springs) have it now. Null
   * with none. Read only: the same record is written again each frame.
   */
  readonly reference: Readonly<SeatedReference> | null;
  /**
   * Write the pose. Call after the animator and before the skin reads the bones; call
   * {@link SeatedPose.restore} before the animator next runs.
   *
   * @param spots Where the seat, the grips and the rests are, world.
   * @param dt Seconds since the last frame.
   * @param over Something laid over the pose between its steps (a move played from the
   *   seat), or nothing: the pose alone, as before.
   */
  apply(spots: SeatedSpots, dt: number, over?: SeatedOverlay | null): void;
  /** Take the writing off: every bone as the animation left it. */
  restore(): void;
}

/** Options for {@link createSeatedPose}. */
export interface SeatedPoseOptions {
  /** The rig root, the bones under it AT REST: the character's own frame (+z forward, +y up). */
  root: Object3D;
  /** The joints, by this rig's names; left out, found by {@link seatedJointsFor}. */
  joints?: SeatedJointNames;
}

/** One bone the pose writes. */
interface Node {
  bone: Object3D;
  /** The node above it in this list, or -1. */
  parent: number;
  /** Its turn and place at rest, in the rig's frame. */
  restQ: Quaternion;
  restP: Vector3;
  /** What the animation left on it, while the pose is written over it. */
  saved: Quaternion;
  /** Its turn in the world, as written this frame. */
  world: Quaternion;
  wrote: boolean;
}

/** One trunk bone: how much of the lean and of the turn it takes, and what squares it across the seat. */
interface Trunk {
  node: number;
  lean: number;
  turn: number;
  square: Quaternion;
  /** The arm it carries when it is a shoulder bone (0 left, 1 right), else -1. */
  collar: number;
}

/** An arm or a leg. */
interface Limb {
  upper: number;
  lower: number;
  end: number;
  /** Bones between the joints, carried by the joint above them. */
  upperRest: number[];
  lowerRest: number[];
  /** The bone above the first joint. */
  above: number;
  /** The two lengths, in the rig's units, and the two directions at rest. */
  length1: number;
  length2: number;
  dir1: Vector3;
  dir2: Vector3;
  /** The path from the hips to the first joint (trunk bones), for the reach. */
  path: number[];
}

/** A hand: the frame of its palm at rest, and its fingers. */
interface Hand {
  /** The rest frame's inverse: knuckles' way, palm's way, across. */
  frame: Quaternion | null;
  /** Wrist to the bar's middle in the hand's rest frame axes: along the knuckles' way and out of the palm. */
  along: number;
  out: number;
  /** Finger bones under the hand and each one's turn at rest with its curl. */
  fingers: number[];
  curled: Quaternion[];
}

/** One ball of the rider's body, on a bone the pose writes. */
interface Ball {
  node: number;
  /** Its middle from the bone's place, with the rig at rest, in the rig's frame. */
  off: Vector3;
  radius: number;
  /** What it is part of: see `TRUNK` and its neighbours. */
  group: number;
}
/** The groups of a body's balls: the trunk and the neck, the head, an arm (+ side), a leg (+ side), and what is not held off a shape. */
const TRUNK = 0;
const HEAD = 1;
const ARM = 2;
const LEG = 4;
const FREE = 6;
/** A part of the body a keep-out shape holds off itself ({@link SeatedPose.gapOf}). */
export type SeatedBodyPart = 'trunk' | 'head' | 'left-arm' | 'right-arm' | 'left-leg' | 'right-leg';
/** The parts, in the order of their groups (`TRUNK`, `HEAD`, `ARM` + side, `LEG` + side). */
const BODY_PARTS: readonly SeatedBodyPart[] = [
  'trunk',
  'head',
  'left-arm',
  'right-arm',
  'left-leg',
  'right-leg',
];
/**
 * The places on a ball that are tried against a keep-out shape, as shares of its radius: its
 * underside, two rings on its lower half, its rim and a ring on its upper half (a part beside
 * a shape that widens upward meets it there), twelve places on each.
 */
const RING: readonly number[] = (() => {
  const out = [0, -1, 0];
  [-60, -30, 0, 30].forEach((height, ring) => {
    const y = Math.sin((height * Math.PI) / 180);
    const flat = Math.cos((height * Math.PI) / 180);
    for (let k = 0; k < 12; k += 1) {
      const turn = ((k + (ring % 2) * 0.5) * Math.PI) / 6;
      out.push(flat * Math.cos(turn), y, flat * Math.sin(turn));
    }
  });
  return out;
})();

/** A foot: its frame at rest, the ankle over the sole and how far the sole's contact is ahead of the ankle. */
interface Foot {
  frame: Quaternion;
  ankle: number;
  ahead: number;
  /** How far the ball is ahead of the ankle, level: a pose may stand the foot on it. */
  ball: number;
}

/**
 * A seated pose for one rig, read off its skeleton at rest.
 *
 * Make it while the bones stand at rest (before an animator has moved them): the lengths,
 * the directions and the palm's and the sole's frames are read then.
 *
 * @param options The rig root and, when the rig's names are not ones the engine knows, the joints.
 * @returns The pose, or null for a rig without the joints (a head by itself).
 *
 * @example
 * ```ts
 * import { createSeatedPose } from 'gameable/animation';
 *
 * const seated = createSeatedPose({ root: rig });
 * // each frame, after the animator:
 * seated?.apply({ seat, hands: [gripLeft, gripRight], feet: [restLeft, restRight] }, dt);
 * // and before it next runs:
 * seated?.restore();
 * ```
 */
export function createSeatedPose(options: SeatedPoseOptions): SeatedPose | null {
  const { root } = options;
  const names = options.joints ?? seatedJointsFor(root);
  if (names === null) return null;
  const find = (name: string): Object3D | null => root.getObjectByName(name) ?? null;

  const nodes: Node[] = [];
  const indexOf = new Map<Object3D, number>();
  const matrix = new Matrix4();
  const scale = new Vector3();

  /**
   * Keep a bone: its rest in the rig's frame, from the local transforms.
   *
   * @param bone The bone.
   * @returns Its place in the list.
   */
  const track = (bone: Object3D): number => {
    const had = indexOf.get(bone);
    if (had !== undefined) return had;
    bone.updateMatrix();
    matrix.copy(bone.matrix);
    for (let node = bone.parent; node !== null && node !== root; node = node.parent) {
      node.updateMatrix();
      matrix.premultiply(node.matrix);
    }
    const node: Node = {
      bone,
      parent: bone.parent === null ? -1 : (indexOf.get(bone.parent) ?? -1),
      restQ: new Quaternion(),
      restP: new Vector3(),
      saved: new Quaternion(),
      world: new Quaternion(),
      wrote: false,
    };
    matrix.decompose(node.restP, node.restQ, scale);
    nodes.push(node);
    indexOf.set(bone, nodes.length - 1);
    return nodes.length - 1;
  };

  /**
   * Keep every bone from one down to another, the first left out.
   *
   * @param from The bone above.
   * @param to The bone below.
   * @returns Their places, top first, or null when `to` does not hang from `from`.
   */
  const trackPath = (from: Object3D, to: Object3D): number[] | null => {
    const chain: Object3D[] = [];
    for (let node: Object3D | null = to; node !== from; node = node.parent) {
      if (node === null || node === root) return null;
      chain.push(node);
    }
    chain.reverse();
    return chain.map(track);
  };

  const hipsBone = find(names.hips);
  const headBone = find(names.head);
  if (hipsBone === null || headBone === null) return null;
  const hips = track(hipsBone);
  const spineBones = names.spine.map(find).filter((bone): bone is Object3D => bone !== null);

  // ---- the limbs: every bone from the hips to each first joint, and between the joints
  const limbOf = (limb: SeatedLimbNames): Limb | null => {
    const upper = find(limb.upper);
    const lower = find(limb.lower);
    const end = find(limb.end);
    if (upper === null || lower === null || end === null) return null;
    const path = trackPath(hipsBone, upper);
    const toLower = path === null ? null : trackPath(upper, lower);
    const toEnd = toLower === null ? null : trackPath(lower, end);
    if (path === null || toLower === null || toEnd === null) return null;
    const u = path[path.length - 1];
    const l = toLower[toLower.length - 1];
    const e = toEnd[toEnd.length - 1];
    const dir1 = new Vector3().subVectors(nodes[l].restP, nodes[u].restP);
    const dir2 = new Vector3().subVectors(nodes[e].restP, nodes[l].restP);
    const length1 = dir1.length();
    const length2 = dir2.length();
    if (length1 < 1e-6 || length2 < 1e-6) return null;
    return {
      upper: u,
      lower: l,
      end: e,
      upperRest: toLower.slice(0, -1),
      lowerRest: toEnd.slice(0, -1),
      above: nodes[u].parent,
      length1,
      length2,
      dir1: dir1.divideScalar(length1),
      dir2: dir2.divideScalar(length2),
      path,
    };
  };
  const armL = limbOf(names.arms[0]);
  const armR = limbOf(names.arms[1]);
  const legL = limbOf(names.legs[0]);
  const legR = limbOf(names.legs[1]);
  if (armL === null || armR === null || legL === null || legR === null) return null;
  const arms: readonly [Limb, Limb] = [armL, armR];
  const legs: readonly [Limb, Limb] = [legL, legR];
  const headPath = trackPath(hipsBone, headBone);
  if (headPath === null) return null;
  const head = headPath[headPath.length - 1];

  // ---- what squares the hip line and the shoulder line across the seat (a captured stance
  // stands with its weight on one leg; a seated body does not)
  const squareOf = (left: Vector3, right: Vector3, out: Quaternion): Quaternion => {
    const x = new Vector3().subVectors(left, right);
    if (x.lengthSq() < 1e-10) return out.identity();
    x.normalize();
    const y = new Vector3(0, 1, 0).addScaledVector(x, -x.y);
    if (y.lengthSq() < 1e-6) return out.identity();
    y.normalize();
    const z = new Vector3().crossVectors(x, y);
    return out.setFromRotationMatrix(matrix.makeBasis(x, y, z)).invert();
  };
  const squareHips = squareOf(nodes[legL.upper].restP, nodes[legR.upper].restP, new Quaternion());
  const squareChest = squareOf(nodes[armL.upper].restP, nodes[armR.upper].restP, new Quaternion());

  // ---- the trunk: the hips, the spine, and whatever lies between the spine and an arm
  const trunk: Trunk[] = [
    { node: hips, lean: SEATED.hipsShare, turn: 0, square: squareHips, collar: -1 },
  ];
  const trunkOf = new Map<number, Trunk>([[hips, trunk[0]]]);
  const spineCount = spineBones.length;
  const addTrunk = (node: number): void => {
    if (trunkOf.has(node)) return;
    const at = spineBones.indexOf(nodes[node].bone);
    const above = trunkOf.get(nodes[node].parent) ?? trunk[0];
    const share = at < 0 ? -1 : (at + 1) / spineCount;
    const entry: Trunk =
      share < 0
        ? { node, lean: above.lean, turn: above.turn, square: above.square, collar: -1 }
        : {
            node,
            lean: SEATED.hipsShare + (1 - SEATED.hipsShare) * share,
            turn: share,
            square: new Quaternion().slerpQuaternions(squareHips, squareChest, share),
            collar: -1,
          };
    trunk.push(entry);
    trunkOf.set(node, entry);
  };
  let chestAt = -1;
  headPath.forEach((node, at) => {
    if (spineBones.includes(nodes[node].bone)) chestAt = at;
  });
  for (let at = 0; at <= chestAt; at += 1) addTrunk(headPath[at]);
  for (const arm of arms) for (const node of arm.path.slice(0, -1)) addTrunk(node);
  // (the bone that carries each arm is that arm's shoulder, when it is not the chest itself)
  arms.forEach((arm, side) => {
    const entry = trunkOf.get(arm.above);
    if (entry !== undefined && !spineBones.includes(nodes[entry.node].bone) && entry.node !== hips)
      entry.collar = side;
  });
  trunk.sort((a, b) => a.node - b.node);
  const chest = chestAt < 0 ? hips : headPath[chestAt];
  const neck = headPath.slice(chestAt + 1, -1);

  // ---- the hands: the palm's frame at rest, where the bar lies in it, and the fingers
  const handOf = (limb: Limb, hand: SeatedHandNames | undefined, side: number): Hand => {
    const out: Hand = { frame: null, along: 0, out: 0, fingers: [], curled: [] };
    const wrist = nodes[limb.end];
    const index = hand ? find(hand.index) : null;
    const middle = hand ? find(hand.middle) : null;
    const little = hand ? find(hand.little) : null;
    if (index === null || middle === null || little === null) return out;
    const at = (bone: Object3D): Vector3 => {
      const path = trackPath(wrist.bone, bone);
      return path === null ? new Vector3() : nodes[path[path.length - 1]].restP;
    };
    const knuckles = new Vector3().subVectors(at(middle), wrist.restP);
    const palm = knuckles.length();
    const across = new Vector3().subVectors(at(index), at(little));
    if (palm < 1e-6 || across.lengthSq() < 1e-10) return out;
    knuckles.divideScalar(palm);
    // The palm's way: out of the palm. The two hands mirror each other.
    const way = new Vector3().crossVectors(knuckles, across).multiplyScalar(side);
    if (way.lengthSq() < 1e-10) return out;
    way.normalize();
    const third = new Vector3().crossVectors(knuckles, way);
    out.frame = new Quaternion()
      .setFromRotationMatrix(matrix.makeBasis(knuckles, way, third))
      .invert();
    out.along = palm * SEATED.palmAlong;
    out.out = palm * SEATED.palmOut;
    // The fingers: every chain of bones under the hand but the thumb; the last three joints
    // of each close round the bar.
    const curl = new Quaternion();
    for (const first of wrist.bone.children) {
      if (/thumb|twist|proc/i.test(first.name)) continue;
      const chain: Object3D[] = [];
      for (
        let bone: Object3D | undefined = first;
        bone !== undefined;
        bone = bone.children[0] as Object3D | undefined
      )
        chain.push(bone);
      if (chain.length > 1 && /null|end|tip/i.test(chain[chain.length - 1].name)) chain.pop();
      if (chain.length < 2) continue;
      const from = Math.max(0, chain.length - 3);
      let closed = 0;
      chain.forEach((bone, k) => {
        const path = trackPath(wrist.bone, bone);
        if (path === null) return;
        const node = path[path.length - 1];
        if (k >= from) closed += SEATED.curl[k - from] ?? 0;
        out.fingers.push(node);
        // Closing turns the knuckles' way toward the palm's way: about the third axis.
        out.curled.push(
          new Quaternion().copy(curl.setFromAxisAngle(third, closed)).multiply(nodes[node].restQ),
        );
      });
    }
    return out;
  };
  const hands: readonly [Hand, Hand] = [
    handOf(armL, names.knuckles?.[0], 1),
    handOf(armR, names.knuckles?.[1], -1),
  ];

  // ---- the feet: which way each points at rest, and its ankle over its sole
  const stature = nodes[head].restP.y - Math.min(nodes[legL.end].restP.y, nodes[legR.end].restP.y);
  const footOf = (limb: Limb, ballName: string | undefined): Foot => {
    const ankle = nodes[limb.end];
    const ballBone = ballName === undefined ? null : find(ballName);
    const ballPath = ballBone === null ? null : trackPath(ankle.bone, ballBone);
    const forward = new Vector3(0, 0, 1);
    let height = Math.max(0.02, stature * 0.05);
    let ahead = stature * 0.055;
    let toBall = ahead / SEATED.soleAlong;
    if (ballPath !== null) {
      const ball = nodes[ballPath[ballPath.length - 1]].restP;
      const along = new Vector3().subVectors(ball, ankle.restP);
      const length = along.length();
      height = Math.max(0.01, ankle.restP.y - ball.y + SEATED.soleUnder * length);
      along.y = 0;
      const flat = along.length();
      if (flat > 1e-6) {
        forward.copy(along).divideScalar(flat);
        ahead = flat * SEATED.soleAlong;
        toBall = flat;
      }
    }
    // A character stands on its own origin, so the ankle's height at rest holds the sole's
    // thickness too (a platform shoe is thicker than the joints say): taken when it is the
    // greater, and no more than a shoe could add.
    height = Math.min(Math.max(height, ankle.restP.y), height + SEATED.shoe * stature);
    const up = new Vector3(0, 1, 0);
    const left = new Vector3().crossVectors(up, forward);
    return {
      frame: new Quaternion().setFromRotationMatrix(matrix.makeBasis(left, up, forward)).invert(),
      ankle: height,
      ahead,
      ball: toBall,
    };
  };
  const feet: readonly [Foot, Foot] = [
    footOf(legL, names.balls?.[0]),
    footOf(legR, names.balls?.[1]),
  ];

  // The hips sit with the middle of the two hip joints over the seat.
  const hipMiddle = new Vector3()
    .addVectors(nodes[legL.upper].restP, nodes[legR.upper].restP)
    .multiplyScalar(0.5)
    .sub(nodes[hips].restP);
  const hipRise = stature * SEATED.hipRise;

  // ---- scratch
  const savedHips = new Vector3();
  let wroteHips = false;
  const seatQ = new Quaternion();
  const forward = new Vector3();
  const up = new Vector3();
  const left = new Vector3();
  const carry = new Quaternion();
  const carry2 = new Quaternion();
  const carryParent = new Quaternion();
  const turned = new Quaternion();
  const q = new Quaternion();
  const q2 = new Quaternion();
  const arc = new Quaternion();
  const v = new Vector3();
  const v2 = new Vector3();
  const v3 = new Vector3();
  const bend = new Vector3();
  const from = new Vector3();
  const mid = new Vector3();
  const tip = new Vector3();
  const pole = new Vector3();
  const along = new Vector3();
  const hipsAt = new Vector3();
  const shoulder = new Vector3();
  const wristAt: [Vector3, Vector3] = [new Vector3(), new Vector3()];
  const handTurn: [Quaternion, Quaternion] = [new Quaternion(), new Quaternion()];
  const ankleAt: [Vector3, Vector3] = [new Vector3(), new Vector3()];
  const headTurn = new Quaternion();
  const X = new Vector3(1, 0, 0);
  const Y = new Vector3(0, 1, 0);
  const Z = new Vector3(0, 0, 1);
  const miss = new Float32Array(4).fill(Number.NaN);
  const kneeMiss = new Float32Array(2).fill(Number.NaN);
  const kneeAt = new Vector3();
  let lean = 0;
  let leanSet = false;
  /**
   * With a keep-out shape: the lean as it follows what is asked, before the shape holds it up
   * (the shape's hold is not fed back into the follower, so the back comes to rest ON the
   * shape, not short of it), and whether the last frame's lean was held.
   */
  let leanOwn = 0;
  let leanHeld = false;
  let roll = 0;
  let yaw = 0;
  let size = 1;

  // ---- a reference pose and the feel: what they add to the trunk, radians (all 0 and
  // `more` false with neither: the pose is then worked out exactly as before)
  let more = false;
  /** The reference pose's hips and chest against the seat, and each shoulder forward. */
  let refOn = false;
  let hipsTurn = 0;
  let hipsTilt = 0;
  let chestTurn = 0;
  let chestTilt = 0;
  let backRound = 0;
  const shoulderBy = [0, 0];
  /** The reference pose's hips on the saddle: back, to the left and down, in the rig's units. */
  let hipsBack = 0;
  let hipsSide = 0;
  let hipsDown = 0;
  /** Several poses mixed into one, and a pose's own knee spot. */
  const mixed: SeatedReference = {};
  const poseKnee: SeatedSpot = { position: new Vector3(), quaternion: new Quaternion() };
  let leanWas = 0;
  let leanRate = 0;
  let leanSeen = false;
  /** The feel's part at the chest: its turn, its roll and its pitch over the direct pose's. */
  let feelIn = false;
  let feelYaw = 0;
  let feelRoll = 0;
  let feelPitch = 0;
  /**
   * How much of what is added is in use (taken back for a hand that could not reach): of
   * everything added, and of the feel's part before that (the feel gives way first).
   */
  let kept = 1;
  let feelKept = 1;
  /**
   * With a keep-out shape: how much of what is added is left where the lean alone could not
   * keep the trunk out of the shape (1: all of it).
   */
  let give = 1;
  /** The springs: the trunk's follow of the seat's lean and of the bars, the chest's pitch, the head's follow of the trunk's two; each a value and its speed. */
  const spring = new Float64Array(18);
  const LEAN = 0;
  const BARS = 2;
  const PITCH = 4;
  const HEAD_LEAN = 6;
  const HEAD_BARS = 8;
  /**
   * With several poses: how far the mix is toward a turn's pose (1 the left turn's, -1 the
   * right turn's), followed by springs: the hips' and the head's (a little ahead of a lean
   * that grows), and the rest of the body's.
   */
  const FIRST = 10;
  const REST = 12;
  let firstTo = 0;
  let restTo = 0;
  /**
   * With an upright pose: how far the mix is from it toward the pose at speed, followed by a
   * slow spring; the speed itself, read off the seat's own path.
   */
  const SPEED = 14;
  let speedTo = 1;
  let speedNow = 0;
  let speedSeen = false;
  /**
   * With a braking pose: how far the mix is toward it, followed by a spring; the braking
   * itself (m/s2, how fast the speed falls), read off the seat's own path.
   */
  const BRAKE = 16;
  let brakeTo = 0;
  let brakeNow = 0;
  let paceWas = 0;
  let paceSeen = false;
  /**
   * With an upright pose and the feel: the rider gets lower with speed, so the drive that
   * throws the chest back is taken up again (the share of it the rider now leans against).
   */
  let lowers = false;
  let driveTaken = 0;
  /** The least lean that lets the hands reach (what a keep-out shape may raise the back to). */
  let leanLeast = 0;
  /** What the least lean was found with: the least lean tried and the most of an arm the reach may use. */
  let leanFrom = 0;
  let reachFor = 0;
  /** A keep-out shape this frame: its map, its frame's place and turn (inverted), its gap. */
  let keepMap: Readonly<SeatedKeepOutMap> | null = null;
  const keepAt = new Vector3();
  const keepBack = new Quaternion();
  let keepSides: Readonly<SeatedKeepOutSides> | null = null;
  let keepField: Readonly<SeatedKeepOutField> | null = null;
  let keepClear = 0;
  let keepPress = 0;
  let heldUp = 0;
  let keepGap = Number.NaN;
  /** How far the head is tipped back up to keep it off the shape, radians. */
  let keepNod = 0;
  /** The reference pose in use this frame (a pose given, or the mix of several), or null. */
  let refNow: Readonly<SeatedReference> | null = null;
  /** The head's turn before the lean's part and a reference pose's are laid on it. */
  const headBase = new Quaternion();
  const keepPoint = new Vector3();
  const keepHead = new Quaternion();
  const keepP = new Vector3();
  /**
   * The rider's body as balls, each on one of the bones the pose writes: made from the body a
   * keep-out shape states, or from the skeleton's proportions; made again when another body
   * is given. `undefined`: not made yet.
   */
  let bodyOf: Readonly<SeatedBody> | null | undefined = undefined;
  const balls: Ball[] = [];
  /** Where each bone of the trunk, the neck and the head would be at a lean that is being tried. */
  const trialP = nodes.map(() => new Vector3());
  const trialQ = nodes.map(() => new Quaternion());
  const trialNodes = [...new Set([...trunk.map((entry) => entry.node), ...neck, head])].sort(
    (a, b) => a - b,
  );
  /** How far a reference pose straightens the arms, 0 to 1, and the most of an arm's length a hand may then use. */
  let straight = 0;
  let reachMost = 0;
  const seatAt = new Vector3();
  /** A foot that follows its shin: the foot's turn as its rest lies. */
  const footFlat = new Quaternion();
  let feelSet = false;
  let seen = 0;
  let speedChange = 0;
  const seatWas = new Vector3();
  const speedWas = new Vector3();

  /**
   * A number of a reference pose, radians: the amount in degrees, 0 for none or for
   * something that is not a number, held within `SEATED.referenceMost`.
   *
   * @param degrees The amount as the record states it.
   * @returns Radians.
   */
  const amountOf = (degrees: number | undefined): number =>
    degrees === undefined || !Number.isFinite(degrees)
      ? 0
      : Math.min(SEATED.referenceMost, Math.max(-SEATED.referenceMost, degrees * DEG));

  /**
   * A place of a reference pose's hips on the saddle, in the rig's units: the amount in
   * hundredths of the character's own height, 0 for none, held within 60.
   *
   * @param hundredths The amount as the record states it.
   * @returns The length, at the rig's own size.
   */
  const placeOf = (hundredths: number | undefined): number =>
    hundredths === undefined || !Number.isFinite(hundredths)
      ? 0
      : (Math.min(60, Math.max(-60, hundredths)) / 100) * stature;

  /**
   * How far a mix of poses is toward a turn's pose: smooth from 0 at no lean to 1 at the
   * full lean and beyond it (so a small lean on a straight moves next to nothing).
   *
   * @param lean The machine's lean, radians (to its left is positive).
   * @param full The lean at which the turn's pose is in full, radians.
   * @returns The share: toward the left turn's pose when positive, the right turn's when negative.
   */
  const shareOf = (lean: number, full: number): number => {
    const x = Math.min(1, Math.abs(lean) / full);
    return (lean < 0 ? -1 : 1) * x * x * (3 - 2 * x);
  };

  /**
   * One step of a spring toward a value: the exact answer for the time passed, so it is
   * the same at any frame rate.
   *
   * @param at Where the spring's value and speed are kept.
   * @param to The value it follows.
   * @param dt Seconds passed.
   * @param omega Its frequency, radians a second.
   * @param damping Its damping, under 1.
   */
  const follow = (at: number, to: number, dt: number, omega: number, damping: number): void => {
    const from = spring[at] - to;
    const speed = spring[at + 1];
    const decay = damping * omega;
    const beat = omega * Math.sqrt(1 - damping * damping);
    const swing = (speed + decay * from) / beat;
    const fade = Math.exp(-decay * dt);
    const c = Math.cos(beat * dt);
    const s = Math.sin(beat * dt);
    const now = fade * (from * c + swing * s);
    spring[at] = to + now;
    spring[at + 1] = -decay * now + fade * beat * (swing * c - from * s);
  };

  /**
   * The feel's step: the springs follow the seat's lean, the bars and the change of speed
   * read off the seat's own path.
   *
   * @param seat The seat.
   * @param seatLean The seat's lean, radians (to its left is positive).
   * @param bars The bars' turn, radians (to the left is positive).
   * @param dt Seconds since the last frame.
   * @param feel The feel asked for.
   */
  const feelStep = (
    seat: SeatedSpot,
    seatLean: number,
    bars: number,
    dt: number,
    feel: Readonly<SeatedFeel>,
  ): void => {
    const F = SEATED_FEEL;
    // The change of speed along the seat's forward, from its last three places.
    if (dt > 0) {
      if (seen > 0) {
        v.subVectors(seat.position, seatWas).divideScalar(dt);
        if (v.length() > F.speedMost) seen = 0;
        else {
          if (seen > 1) {
            const change = v2.subVectors(v, speedWas).divideScalar(dt).dot(forward);
            speedChange += (change - speedChange) * (1 - Math.pow(0.5, dt / F.speedSeconds));
          }
          speedWas.copy(v);
        }
      }
      seatWas.copy(seat.position);
      if (seen < 2) seen += 1;
      if (seen < 2) speedChange = 0;
    }
    let pitch = Math.min(F.pitchMax, Math.max(-F.pitchMax, -speedChange * F.pitch));
    // (a rider with a braking pose sits up against the braking instead of folding forward)
    if (brakeTo > 0 && pitch > 0) pitch *= 1 - brakeTo;
    // (a rider who gets lower with speed is thrown back as the drive comes on, then leans
    // against it: most of it is taken up within a second, and given back as the drive ends)
    if (lowers) {
      if (dt > 0)
        driveTaken +=
          (Math.max(0, speedChange) - driveTaken) *
          (1 - Math.pow(0.5, dt / SEATED_POSES.driveSeconds));
      pitch = Math.min(
        F.pitchMax,
        Math.max(-F.pitchMax, pitch + driveTaken * SEATED_POSES.driveTaken * F.pitch),
      );
    } else driveTaken = 0;
    if (!feelSet) {
      feelSet = true;
      spring.fill(0);
      spring[LEAN] = seatLean;
      spring[BARS] = bars;
      spring[PITCH] = pitch;
      spring[HEAD_LEAN] = seatLean;
      spring[HEAD_BARS] = bars;
      spring[FIRST] = firstTo;
      spring[REST] = restTo;
      spring[SPEED] = speedTo;
      spring[BRAKE] = brakeTo;
    } else if (dt > 0) {
      const asked = feel.mass ?? F.mass;
      const mass = Math.min(
        F.massMax,
        Math.max(F.massMin, Number.isFinite(asked) ? asked : F.mass),
      );
      const weight = Math.sqrt(F.mass / mass);
      const trunkBeat = 2 * Math.PI * F.trunkHz * weight;
      const headBeat = 2 * Math.PI * F.headHz * weight;
      follow(LEAN, seatLean, dt, trunkBeat, F.trunkDamping);
      follow(BARS, bars, dt, trunkBeat, F.trunkDamping);
      follow(PITCH, pitch, dt, trunkBeat, F.trunkDamping);
      follow(HEAD_LEAN, spring[LEAN], dt, headBeat, F.headDamping);
      follow(HEAD_BARS, spring[BARS], dt, headBeat, F.headDamping);
      follow(FIRST, firstTo, dt, trunkBeat, F.trunkDamping);
      follow(REST, restTo, dt, trunkBeat, F.trunkDamping);
      follow(
        SPEED,
        speedTo,
        dt,
        2 * Math.PI * SEATED_POSES.speedHz * weight,
        SEATED_POSES.speedDamping,
      );
      follow(BRAKE, brakeTo, dt, trunkBeat, F.trunkDamping);
    }
    const amount = Math.min(1, Math.max(0, feel.amount ?? 1)) || 0;
    // The trunk's roll into the turn follows the sprung lean, and the chest is left behind
    // by a share of the lean that is still new; its turn follows the sprung bars.
    const sprungRoll =
      Math.min(SEATED.turnLeanMax, Math.max(-SEATED.turnLeanMax, spring[LEAN] * SEATED.turnLean)) +
      Math.min(F.carryMax, Math.max(-F.carryMax, (spring[LEAN] - seatLean) * F.carry));
    feelRoll = (sprungRoll - roll) * amount;
    feelYaw = (spring[BARS] * SEATED.barTurn - yaw) * amount;
    feelPitch = spring[PITCH] * amount;
  };

  /**
   * How a trunk bone is carried, in the rig's frame: the lean about the left axis, the
   * body's roll into the turn about the forward axis, its turn with the bars about up.
   *
   * @param entry The trunk bone.
   * @param angle The whole lean.
   * @param out Written.
   * @returns `out`: the seat's turn, the carry, then what squares the bone across the seat.
   */
  const carried = (entry: Trunk, angle: number, out: Quaternion): Quaternion => {
    if (!more)
      return out
        .copy(seatQ)
        .multiply(q.setFromAxisAngle(Y, yaw * entry.turn))
        .multiply(q.setFromAxisAngle(Z, -roll * entry.turn))
        .multiply(q.setFromAxisAngle(X, angle * entry.lean))
        .multiply(entry.square);
    // With a reference pose or the feel: the hips' own turn and tilt on the seat, the
    // chest's against the seat taken bone by bone up the spine, the feel's part the same
    // way, and a shoulder bone turned forward about the trunk's own length.
    const t = entry.turn;
    let turnMore = 0;
    let rollMore = 0;
    let pitchMore = 0;
    if (refOn) {
      turnMore += hipsTurn + (chestTurn - hipsTurn) * t;
      rollMore += hipsTilt + (chestTilt - hipsTilt) * t;
      pitchMore += backRound * t;
    }
    if (feelIn) {
      turnMore += feelYaw * t * feelKept;
      rollMore += feelRoll * t * feelKept;
      pitchMore += feelPitch * t * feelKept;
    }
    out
      .copy(seatQ)
      .multiply(q.setFromAxisAngle(Y, yaw * t + turnMore * kept * give))
      .multiply(q.setFromAxisAngle(Z, -(roll * t + rollMore * kept * give)))
      .multiply(q.setFromAxisAngle(X, angle * entry.lean + pitchMore * kept * give));
    if (refOn && entry.collar >= 0 && shoulderBy[entry.collar] !== 0)
      out.multiply(q.setFromAxisAngle(Y, shoulderBy[entry.collar] * kept * give));
    return out.multiply(entry.square);
  };

  /**
   * Where the hips joint goes for a lean: the middle of the hip joints over the seat.
   *
   * @param seat The seat.
   * @param angle The whole lean.
   * @param out Written.
   * @returns `out`, world.
   */
  const hipsFor = (seat: SeatedSpot, angle: number, out: Vector3): Vector3 => {
    carried(trunk[0], angle, carry);
    out
      .copy(seat.position)
      .addScaledVector(up, hipRise * size)
      .addScaledVector(v.copy(hipMiddle).applyQuaternion(carry), -size);
    // (a reference pose may set the hips off the seat spot: back, to a side, down; taken
    // back with the rest of what it adds when a hand that holds its grip could not reach)
    if (refOn && (hipsBack !== 0 || hipsSide !== 0 || hipsDown !== 0))
      out
        .addScaledVector(forward, -hipsBack * kept * give * size)
        .addScaledVector(left, hipsSide * kept * give * size)
        .addScaledVector(up, -hipsDown * kept * give * size);
    return out;
  };

  /**
   * How much of the arms' length the reach to the grips uses at a lean: the most of the two.
   *
   * @param spots The spots.
   * @param angle The whole lean.
   * @returns The share: 1 is an arm out straight.
   */
  const reachAt = (spots: SeatedSpots, angle: number): number => {
    let most = 0;
    for (let side = 0; side < 2; side += 1) {
      if (spots.hands[side] === null) continue;
      const arm = arms[side];
      hipsFor(spots.seat, angle, shoulder);
      for (let k = 0; k < arm.path.length; k += 1) {
        const node = nodes[arm.path[k]];
        const above = node.parent;
        const entry = trunkOf.get(above) ?? trunk[0];
        carried(entry, angle, carry);
        shoulder.addScaledVector(
          v.subVectors(node.restP, nodes[above].restP).applyQuaternion(carry),
          size,
        );
      }
      const share = shoulder.distanceTo(wristAt[side]) / ((arm.length1 + arm.length2) * size);
      if (share > most) most = share;
    }
    return most;
  };

  /**
   * How much of one arm's length the reach to its grip uses at a lean, with what is added
   * to the trunk as it now stands.
   *
   * @param side The arm: 0 left, 1 right.
   * @param seat The seat.
   * @param angle The whole lean.
   * @returns The share: 1 is the arm out straight.
   */
  const reachOf = (side: number, seat: SeatedSpot, angle: number): number => {
    const arm = arms[side];
    hipsFor(seat, angle, shoulder);
    for (let k = 0; k < arm.path.length; k += 1) {
      const node = nodes[arm.path[k]];
      const above = node.parent;
      carried(trunkOf.get(above) ?? trunk[0], angle, carry);
      shoulder.addScaledVector(
        v.subVectors(node.restP, nodes[above].restP).applyQuaternion(carry),
        size,
      );
    }
    return shoulder.distanceTo(wristAt[side]) / ((arm.length1 + arm.length2) * size);
  };

  /**
   * How far past what it may use the furthest-reaching holding hand is, with a share of
   * what is added to the trunk.
   *
   * @param spots The spots.
   * @param share The share of what is added.
   * @param limits The most each arm may use, left then right.
   * @returns Over 0: a hand reaches too far.
   */
  const pastReach = (spots: SeatedSpots, share: number, limits: readonly number[]): number => {
    if (feelFirst) feelKept = share;
    else kept = share;
    let most = -Infinity;
    for (let side = 0; side < 2; side += 1) {
      if (spots.hands[side] === null) continue;
      const past = reachOf(side, spots.seat, lean) - limits[side];
      if (past > most) most = past;
    }
    return most;
  };
  const reachLimits = [0, 0];

  /**
   * The keep-out map's height at a place of its own frame: between its four nearest places.
   *
   * @param x The place across.
   * @param z The place along.
   * @returns The height, or -Infinity where the map has nothing.
   */
  const keepHeight = (x: number, z: number): number => {
    const map = keepMap;
    if (map === null) return -Infinity;
    const fx = (x - map.x0) / map.step;
    const fz = (z - map.z0) / map.step;
    if (!(fx >= 0 && fz >= 0 && fx <= map.columns - 1 && fz <= map.rows - 1)) return -Infinity;
    const c = Math.min(map.columns - 2, Math.floor(fx));
    const r = Math.min(map.rows - 2, Math.floor(fz));
    const u = fx - c;
    const w = fz - r;
    const at = r * map.columns + c;
    const h = map.heights;
    let top = -Infinity;
    let sum = 0;
    let weight = 0;
    for (let k = 0; k < 4; k += 1) {
      const value = h[at + (k & 1) + (k >> 1) * map.columns];
      if (!Number.isFinite(value)) continue;
      const share = ((k & 1) === 1 ? u : 1 - u) * (k >> 1 === 1 ? w : 1 - w);
      sum += value * share;
      weight += share;
      if (value > top) top = value;
    }
    return weight > 1e-6 ? sum / weight : top;
  };

  /**
   * How far a place of the keep-out shape's own frame is in from the shape's nearer side.
   *
   * @param x The place across.
   * @param y Its height.
   * @param z The place along.
   * @returns Over 0: between the sides by that much; -Infinity where the shape has nothing at that height.
   */
  const keepInside = (x: number, y: number, z: number): number => {
    const map = keepSides;
    if (map === null) return Infinity;
    const fz = (z - map.z0) / map.step;
    const fy = (y - map.y0) / map.step;
    if (!(fz >= 0 && fy >= 0 && fz <= map.columns - 1 && fy <= map.rows - 1)) return -Infinity;
    const c = Math.min(map.columns - 2, Math.floor(fz));
    const r = Math.min(map.rows - 2, Math.floor(fy));
    const u = fz - c;
    const w = fy - r;
    const at = r * map.columns + c;
    let leftSum = 0;
    let rightSum = 0;
    let weight = 0;
    for (let k = 0; k < 4; k += 1) {
      const place = at + (k & 1) + (k >> 1) * map.columns;
      const toLeft = map.left[place];
      const toRight = map.right[place];
      if (!Number.isFinite(toLeft) || !Number.isFinite(toRight)) continue;
      const share = ((k & 1) === 1 ? u : 1 - u) * (k >> 1 === 1 ? w : 1 - w);
      leftSum += toLeft * share;
      rightSum += toRight * share;
      weight += share;
    }
    if (weight < 0.25) return -Infinity;
    return Math.min(leftSum / weight - x, x - rightSum / weight);
  };

  /**
   * How deep a ball is inside the keep-out shape when it is made larger by the gap to be
   * left: the deepest of the places tried on its lower half, each as deep as it is both
   * under the shape's top and in from its nearer side (without the sides: as deep as it is
   * under the top). A ball that leaves the gap in every direction is not inside.
   *
   * @param middle The ball's middle, world.
   * @param radius Its radius, metres.
   * @param gap The gap to be left, metres.
   * @returns Over 0: inside by that much (or nearer than the gap); under: clear.
   */
  const keepDeep = (middle: Vector3, radius: number, gap: number): number => {
    keepP.copy(middle).sub(keepAt).applyQuaternion(keepBack);
    const reach = radius + gap;
    let deep = -Infinity;
    for (let k = 0; k < RING.length; k += 3) {
      const x = keepP.x + RING[k] * reach;
      const y = keepP.y + RING[k + 1] * reach;
      const z = keepP.z + RING[k + 2] * reach;
      let d = keepHeight(x, z) - y;
      if (d <= deep) continue;
      if (keepSides !== null) {
        const inside = keepInside(x, y, z);
        if (inside < d) d = inside;
      }
      if (d > deep) deep = d;
    }
    return deep;
  };

  /**
   * How far a place is from the keep-out shape's surface by the shape's distances: read
   * between the eight places of the grid around it; outside the grid, the nearest place of
   * the grid's own distance and the way to it.
   *
   * @param middle The place, world.
   * @returns The distance, metres: under 0 inside the shape.
   */
  const keepFar = (middle: Vector3): number => {
    const field = keepField;
    if (field === null) return Number.NaN;
    keepP.copy(middle).sub(keepAt).applyQuaternion(keepBack);
    const { columns, rows, layers, step } = field;
    const ax = (keepP.x - field.x0) / step;
    const ay = (keepP.y - field.y0) / step;
    const az = (keepP.z - field.z0) / step;
    const fx = Math.min(columns - 1, Math.max(0, ax));
    const fy = Math.min(rows - 1, Math.max(0, ay));
    const fz = Math.min(layers - 1, Math.max(0, az));
    const c = Math.min(columns - 2, Math.floor(fx));
    const r = Math.min(rows - 2, Math.floor(fy));
    const l = Math.min(layers - 2, Math.floor(fz));
    const u = fx - c;
    const w = fy - r;
    const t = fz - l;
    const d = field.distances;
    const at = (l * rows + r) * columns + c;
    const up = at + columns;
    const on = at + rows * columns;
    const both = on + columns;
    const near =
      (d[at] * (1 - u) + d[at + 1] * u) * (1 - w) * (1 - t) +
      (d[up] * (1 - u) + d[up + 1] * u) * w * (1 - t) +
      (d[on] * (1 - u) + d[on + 1] * u) * (1 - w) * t +
      (d[both] * (1 - u) + d[both + 1] * u) * w * t;
    const out = Math.hypot(ax - fx, ay - fy, az - fz) * step;
    return near + out;
  };

  /**
   * The body's balls for a body stated (or for none: from the skeleton's proportions),
   * each on a bone the pose writes. Made once for each body given.
   *
   * @param body The body a keep-out shape states, or null.
   */
  const ballsFor = (body: Readonly<SeatedBody> | null): void => {
    if (body === bodyOf) return;
    bodyOf = body;
    balls.length = 0;
    const groupOf = (node: number, part: string, off: Vector3): number => {
      if (/hips|hand|boot|foot/i.test(part) || node === hips) return FREE;
      if (node === head) return HEAD;
      if (trunkOf.has(node) || neck.includes(node)) return TRUNK;
      for (let side = 0; side < 2; side += 1) {
        const arm = arms[side];
        if (node === arm.upper || arm.upperRest.includes(node)) return ARM + side;
        // (the forearm's last quarter is at the grip the hand holds)
        if (node === arm.lower || arm.lowerRest.includes(node))
          return off.dot(arm.dir2) > 0.78 * arm.length2 ? FREE : ARM + side;
        const leg = legs[side];
        // (the thigh's first half lies on the seat and against its edge)
        if (node === leg.upper || leg.upperRest.includes(node))
          return off.dot(leg.dir1) < 0.55 * leg.length1 ? FREE : LEG + side;
        if (node === leg.lower || leg.lowerRest.includes(node))
          return off.dot(leg.dir2) > 0.85 * leg.length2 ? FREE : LEG + side;
      }
      return FREE;
    };
    const add = (
      node: number,
      part: string,
      x: number,
      y: number,
      z: number,
      radius: number,
    ): void => {
      if (node < 0 || !(radius > 0) || !Number.isFinite(x + y + z)) return;
      const off = new Vector3(x, y, z).sub(nodes[node].restP);
      // (a ball on a bone between two joints is carried by the joint above it)
      let carrier = node;
      for (const limb of [...arms, ...legs]) {
        if (limb.upperRest.includes(node)) carrier = limb.upper;
        if (limb.lowerRest.includes(node)) carrier = limb.lower;
      }
      if (carrier !== node) off.add(nodes[node].restP).sub(nodes[carrier].restP);
      balls.push({ node: carrier, off, radius, group: groupOf(carrier, part, off) });
    };
    if (body !== null) {
      for (const ball of body.balls) {
        let node = -1;
        for (let bone = find(ball.joint); bone !== null && bone !== root; bone = bone.parent) {
          const at = indexOf.get(bone);
          if (at !== undefined) {
            node = at;
            break;
          }
        }
        add(node, ball.part, ball.at[0], ball.at[1], ball.at[2], ball.radius);
      }
      return;
    }
    // No body stated: from the skeleton alone. Each limb as four balls along each of its two
    // bones and one at the elbow or the knee; the trunk as three balls across at each spine
    // bone and half way to the next, their fronts a share of the stature ahead of the spine;
    // the neck; the head.
    const limb = (
      part: string,
      at: number,
      from: Vector3,
      dir: Vector3,
      length: number,
      shares: readonly number[],
    ): void => {
      for (let k = 0; k < 4; k += 1) {
        const t = (k + 0.5) / 4;
        add(
          at,
          part,
          from.x + dir.x * length * t,
          from.y + dir.y * length * t,
          from.z + dir.z * length * t,
          shares[k] * length,
        );
      }
    };
    for (let side = 0; side < 2; side += 1) {
      const arm = arms[side];
      const leg = legs[side];
      const elbow = nodes[arm.lower].restP;
      const knee = nodes[leg.lower].restP;
      limb(
        'upper arm',
        arm.upper,
        nodes[arm.upper].restP,
        arm.dir1,
        arm.length1,
        SEATED.bodyUpperArm,
      );
      limb('forearm', arm.lower, elbow, arm.dir2, arm.length2, SEATED.bodyForearm);
      add(arm.lower, 'elbow', elbow.x, elbow.y, elbow.z, SEATED.bodyElbow * arm.length1);
      limb('thigh', leg.upper, nodes[leg.upper].restP, leg.dir1, leg.length1, SEATED.bodyThigh);
      limb('shin', leg.lower, knee, leg.dir2, leg.length2, SEATED.bodyShin);
      add(leg.lower, 'knee', knee.x, knee.y, knee.z, SEATED.bodyKnee * leg.length1);
    }
    const shoulders = nodes[arms[0].upper].restP.distanceTo(nodes[arms[1].upper].restP);
    const hipWidth = nodes[legs[0].upper].restP.distanceTo(nodes[legs[1].upper].restP);
    const front = SEATED.bodyTrunkAhead * stature;
    for (let k = 1; k <= chestAt; k += 1) {
      const at = nodes[headPath[k]].restP;
      const above = nodes[headPath[k + 1] ?? head].restP;
      const share = chestAt > 1 ? (k - 1) / (chestAt - 1) : 1;
      const half =
        SEATED.bodyTrunkWide[0] * hipWidth +
        (SEATED.bodyTrunkWide[1] * shoulders - SEATED.bodyTrunkWide[0] * hipWidth) * share;
      const middle = SEATED.bodyTrunkRound * half;
      const outer = Math.min(0.8 * middle, 0.5 * half);
      for (let row = 0; row < 2; row += 1) {
        const y = at.y + (above.y - at.y) * 0.5 * row;
        add(headPath[k], 'trunk', at.x, y, at.z + front - middle, middle);
        add(headPath[k], 'trunk', at.x + half - outer, y, at.z + front - outer, outer);
        add(headPath[k], 'trunk', at.x - half + outer, y, at.z + front - outer, outer);
      }
    }
    const top = nodes[head].restP;
    if (neck.length > 0) {
      const base = nodes[neck[0]].restP;
      for (const t of [0.25, 0.75])
        add(
          neck[0],
          'neck',
          base.x + (top.x - base.x) * t,
          base.y + (top.y - base.y) * t,
          base.z + (top.z - base.z) * t,
          SEATED.bodyNeck * stature,
        );
    }
    add(
      head,
      'head',
      top.x,
      top.y + 0.055 * stature,
      top.z + 0.012 * stature,
      SEATED.bodyHead * stature,
    );
  };

  /**
   * The head's turn at a lean: where the seat goes, level against the lean, tipped down only
   * by what the neck cannot take, a reference pose's turn, tilt and nod laid on it, and
   * tipped back up as far as a keep-out shape needs.
   *
   * @param angle The whole lean.
   * @param out Written.
   * @returns `out`, world over rest.
   */
  const headFor = (angle: number, out: Quaternion): Quaternion => {
    out.copy(headBase);
    const down = Math.max(0, angle - SEATED.neckBack);
    if (down > 0) out.multiply(q.setFromAxisAngle(X, down));
    if (refNow !== null)
      out
        .multiply(q.setFromAxisAngle(Y, amountOf(refNow.headTurn)))
        .multiply(q.setFromAxisAngle(Z, -amountOf(refNow.headTilt)))
        .multiply(q.setFromAxisAngle(X, amountOf(refNow.headNod)));
    if (keepNod !== 0) out.multiply(q.setFromAxisAngle(X, -keepNod));
    return out;
  };

  /**
   * How deep the trunk and the neck, or the head, would be inside the keep-out shape at a
   * lean, with what a reference pose and the feel add as it now stands: the deepest of the
   * body's balls there.
   *
   * @param seat The seat.
   * @param angle The whole lean.
   * @param group Which balls: `TRUNK` or `HEAD`.
   * @returns Over 0: inside by that much (or nearer than the gap).
   */
  const trunkDeep = (seat: SeatedSpot, angle: number, group: number): number => {
    headFor(angle, keepHead);
    for (let k = 0; k < trialNodes.length; k += 1) {
      const at = trialNodes[k];
      const entry = trunkOf.get(at);
      if (at === hips) hipsFor(seat, angle, trialP[at]);
      else {
        const node = nodes[at];
        trialP[at]
          .copy(trialP[node.parent])
          .addScaledVector(
            v.subVectors(node.restP, nodes[node.parent].restP).applyQuaternion(trialQ[node.parent]),
            size,
          );
      }
      if (entry !== undefined) carried(entry, angle, trialQ[at]);
      else if (at === head) trialQ[at].copy(keepHead);
      else
        trialQ[at].slerpQuaternions(
          trialQ[chest],
          keepHead,
          (neck.indexOf(at) + 1) / (neck.length + 1),
        );
    }
    let deep = -Infinity;
    for (let k = 0; k < balls.length; k += 1) {
      const ball = balls[k];
      if (ball.group !== group) continue;
      keepPoint
        .copy(ball.off)
        .applyQuaternion(trialQ[ball.node])
        .multiplyScalar(size)
        .add(trialP[ball.node]);
      const d = keepDeep(keepPoint, ball.radius * size, keepClear);
      if (d > deep) deep = d;
    }
    return deep;
  };

  /**
   * How deep the balls of one group are inside the keep-out shape, as the bones now stand.
   *
   * @param group Which balls (`ARM` or `LEG` plus the side), or -1 for every ball that is held off the shape.
   * @param gap The gap to be left, metres.
   * @returns Over 0: inside by that much (or nearer than the gap).
   */
  const bonesDeep = (group: number, gap: number): number => {
    let deep = -Infinity;
    for (let k = 0; k < balls.length; k += 1) {
      const ball = balls[k];
      if (group < 0 ? ball.group === FREE : ball.group !== group) continue;
      const node = nodes[ball.node];
      node.bone.getWorldPosition(keepPoint);
      keepPoint.addScaledVector(v.copy(ball.off).applyQuaternion(carryOf(ball.node, carry2)), size);
      const d = keepDeep(keepPoint, ball.radius * size, gap);
      if (d > deep) deep = d;
    }
    return deep;
  };
  /**
   * With the shape's distances: how far the nearest ball that is held off the shape is from
   * its surface, as the bones now stand.
   *
   * @returns The distance, metres: under 0 where a ball is inside.
   */
  const bonesFar = (): number => {
    let least = Infinity;
    for (let k = 0; k < balls.length; k += 1) {
      const ball = balls[k];
      if (ball.group === FREE) continue;
      const node = nodes[ball.node];
      node.bone.getWorldPosition(keepPoint);
      keepPoint.addScaledVector(v.copy(ball.off).applyQuaternion(carryOf(ball.node, carry2)), size);
      const d = keepFar(keepPoint) - ball.radius * size;
      if (d < least) least = d;
    }
    return least;
  };
  /**
   * The least lean that lets both hands reach their grips with what is added to the trunk as
   * it now stands: the first lean, from the least up, at which the furthest-reaching arm uses
   * no more of its length than it may (the lean of the shortest reach where none does).
   *
   * @param spots The spots.
   * @param leanMin The least lean tried, radians.
   * @param reach The most of an arm's length the reach may use.
   * @returns The lean, radians.
   */
  const leastLean = (spots: SeatedSpots, leanMin: number, reach: number): number => {
    const step = 2.5 * DEG;
    let low: number = leanMin;
    let best: number = leanMin;
    let bestShare = Infinity;
    let found = false;
    for (let angle: number = leanMin; angle <= SEATED.leanMax + 1e-6; angle += step) {
      const share = reachAt(spots, angle);
      if (share < bestShare) {
        bestShare = share;
        best = angle;
      }
      if (share <= reach) {
        found = true;
        best = angle;
        break;
      }
      low = angle;
    }
    if (found && best > leanMin) {
      let high = best;
      for (let i = 0; i < 6; i += 1) {
        const middle = (low + high) / 2;
        if (reachAt(spots, middle) <= reach) high = middle;
        else low = middle;
      }
      best = high;
    }
    return best;
  };

  /**
   * What a reference pose and the feel add to the trunk is taken back, softly, as far as a
   * hand that holds its grip needs at the lean as it now stands: it never reaches past
   * `reachHeld` because of them, nor further than it would without them. Sets `kept` and
   * `feelKept`.
   *
   * @param spots The spots.
   * @param feel The feel asked for, or null.
   */
  const takeBack = (spots: SeatedSpots, feel: Readonly<SeatedFeel> | null): void => {
    const { seat } = spots;
    feelIn = feel !== null;
    const room = SEATED.reachHeld - SEATED.reachSoft;
    // With both a reference pose and the feel, the pose's part is measured (and, where a
    // grip is hard to reach, taken back) without the feel; the feel's part is then let
    // in on top of it, softly, into the room the pose leaves under the most a hand may
    // use: none where the pose has the arms out straight (a rider held by straight arms
    // is not thrown back by the drive).
    const both = feelIn && refOn;
    if (both) feelKept = 0;
    let needed = false;
    for (let side = 0; side < 2; side += 1) {
      reachLimits[side] = Infinity;
      if (spots.hands[side] === null) continue;
      kept = 1;
      const all = reachOf(side, seat, lean);
      if (all <= SEATED.reachSoft) continue;
      kept = 0;
      const none = reachOf(side, seat, lean);
      const soft = SEATED.reachSoft + room * (1 - Math.exp(-(all - SEATED.reachSoft) / room));
      reachLimits[side] = Math.max(soft, none);
      // (straightened arms may use what the pose lets them)
      if (straight > 0) reachLimits[side] = Math.max(reachLimits[side], reachMost);
      if (all > reachLimits[side]) needed = true;
    }
    kept = 1;
    if (needed) {
      let low = 0;
      let high = 1;
      for (let i = 0; i < 12; i += 1) {
        const middle = (low + high) / 2;
        if (pastReach(spots, middle, reachLimits) <= 0) low = middle;
        else high = middle;
      }
      kept = low;
    }
    if (both) {
      const top = straight > 0 ? Math.max(SEATED.reachHeld, reachMost) : SEATED.reachHeld;
      needed = false;
      for (let side = 0; side < 2; side += 1) {
        feelLimits[side] = Infinity;
        if (spots.hands[side] === null) continue;
        feelKept = 0;
        const base = Math.max(reachOf(side, seat, lean), SEATED.reachSoft);
        feelKept = 1;
        const all = reachOf(side, seat, lean);
        if (all <= base) continue;
        const span = Math.max(1e-5, top - base);
        feelLimits[side] = base + span * (1 - Math.exp(-(all - base) / span));
        needed = true;
      }
      feelKept = 1;
      if (needed) {
        feelFirst = true;
        let low = 0;
        let high = 1;
        for (let i = 0; i < 12; i += 1) {
          const middle = (low + high) / 2;
          if (pastReach(spots, middle, feelLimits) <= 0) low = middle;
          else high = middle;
        }
        feelKept = low;
        feelFirst = false;
      }
    }
  };

  /**
   * The head's turn before the lean's part: where the seat goes, turned a little into the
   * turn, level against the seat's lean; with the feel it turns after the trunk's sprung
   * turn and levels itself after the trunk has leaned. Written to `headBase`.
   *
   * @param feel The feel asked for, or null.
   * @param bars The bars' turn, radians.
   * @param seatLean The seat's lean, radians.
   */
  const headBaseFor = (feel: Readonly<SeatedFeel> | null, bars: number, seatLean: number): void => {
    let turn = Math.min(SEATED.headTurnMax, Math.max(-SEATED.headTurnMax, bars * SEATED.headTurn));
    v.copy(up).lerp(Y, SEATED.headLevel).normalize(); // the head's up
    if (feel !== null) {
      // The feel: the head turns with the trunk's sprung turn, after it, and levels itself
      // after the trunk has leaned (while the lean is new it is carried over with the seat).
      const amount = Math.min(1, Math.max(0, feel.amount ?? 1)) || 0;
      const sprung = Math.min(
        SEATED.headTurnMax,
        Math.max(-SEATED.headTurnMax, spring[HEAD_BARS] * SEATED.headTurn),
      );
      turn += (sprung - turn) * amount;
      const late = Math.min(
        SEATED_FEEL.carryMax,
        Math.max(-SEATED_FEEL.carryMax, seatLean - spring[HEAD_LEAN]),
      );
      v.applyAxisAngle(forward, -SEATED.headLevel * late * amount);
    }
    v2.copy(forward).applyQuaternion(q.setFromAxisAngle(up, turn)); // its forward
    v2.addScaledVector(v, -v2.dot(v)).normalize();
    v3.crossVectors(v, v2); // its left
    headBase.setFromRotationMatrix(matrix.makeBasis(v3, v, v2));
  };

  /**
   * How deep the trunk, or the head, would be inside a keep-out shape at a lean, with the
   * take-back that lean needs. Leaves the lean, `kept` and `feelKept` as tried.
   *
   * @param spots The spots.
   * @param feel The feel asked for, or null.
   * @param angle The lean.
   * @param group `TRUNK` or `HEAD`.
   * @returns Over 0: inside.
   */
  const deepAt = (
    spots: SeatedSpots,
    feel: Readonly<SeatedFeel> | null,
    angle: number,
    group: number,
  ): number => {
    lean = angle;
    kept = 1;
    feelKept = 1;
    if (more) takeBack(spots, feel);
    else feelIn = false;
    return trunkDeep(spots.seat, angle, group);
  };

  /**
   * A keep-out shape holds the back and the head off it. Every lean it tries is tried with
   * the trunk as it would be written there (what a pose and the feel add taken back as far
   * as a hand needs). The lean is taken up to where the trunk touches the shape, softly:
   * from `SEATED.keepSoft` above that lean the lean still asked for is taken up less and
   * less. It is never taken further up than the least lean that lets the hands reach; where
   * even that lean leaves the trunk inside (a rider hung off to a side, the arms out as far
   * as they go), what the pose and the feel add to the trunk gives way as far as needed
   * (`give`: the hips come back toward the seat's middle, the back un-rounds), the least
   * lean found again for each share tried. A head that would still be inside is tipped
   * back up, and only where that is not enough is the back raised for it.
   *
   * @param spots The spots.
   * @param feel The feel asked for, or null.
   */
  const holdOff = (spots: SeatedSpots, feel: Readonly<SeatedFeel> | null): void => {
    const { seat } = spots;
    const held = spots.hands[0] !== null || spots.hands[1] !== null;
    const asked = lean;
    // (to keep off the shape the arms may straighten as far as they do before anything is
    // taken back for them: the least lean is found with that much of their length)
    const reach = Math.max(reachFor, SEATED.reachSoft);
    if (held) leanLeast = Math.min(leanLeast, leastLean(spots, leanFrom, reach));
    let floor = Math.min(leanLeast, asked);
    if (more && deepAt(spots, feel, floor, TRUNK) > 0) {
      let low = 0;
      let high = 1;
      give = 0;
      let at = held ? leastLean(spots, leanFrom, reach) : floor;
      if (deepAt(spots, feel, at, TRUNK) <= 0)
        for (let i = 0; i < 7; i += 1) {
          give = (low + high) / 2;
          at = held ? leastLean(spots, leanFrom, reach) : floor;
          if (deepAt(spots, feel, at, TRUNK) > 0) high = give;
          else low = give;
        }
      give = low;
      leanLeast = held ? leastLean(spots, leanFrom, reach) : floor;
      floor = leanLeast;
    }
    let now = Math.max(asked, floor);
    const zone: number = SEATED.keepSoft;
    if (deepAt(spots, feel, now + zone, TRUNK) > 0 || deepAt(spots, feel, now, TRUNK) > 0) {
      let low = floor;
      let high = now + zone;
      if (deepAt(spots, feel, low, TRUNK) <= 0)
        for (let i = 0; i < 9; i += 1) {
          const middle = (low + high) / 2;
          if (deepAt(spots, feel, middle, TRUNK) > 0) high = middle;
          else low = middle;
        }
      // (`low`: the lean at which the trunk touches)
      const x = (low - now) / zone;
      if (x < 1) now = Math.max(floor, low - zone * Math.exp(x - 1));
    }
    if (deepAt(spots, feel, now, HEAD) > 0) {
      let low = 0;
      let high: number = SEATED.keepNod;
      keepNod = high;
      if (trunkDeep(seat, now, HEAD) <= 0) {
        for (let i = 0; i < 7; i += 1) {
          keepNod = (low + high) / 2;
          if (trunkDeep(seat, now, HEAD) > 0) low = keepNod;
          else high = keepNod;
        }
        keepNod = high;
      } else {
        let least = Math.min(floor, now);
        let most = now;
        if (deepAt(spots, feel, least, HEAD) <= 0)
          for (let i = 0; i < 8; i += 1) {
            const middle = (least + most) / 2;
            if (deepAt(spots, feel, middle, HEAD) > 0) most = middle;
            else least = middle;
          }
        now = least;
      }
    }
    deepAt(spots, feel, now, TRUNK);
  };

  /**
   * Bend a leg with its foot where it is held: the knee forward and a little out, or, with a
   * knee spot, against the side the spot names.
   *
   * @param side The leg: 0 left, 1 right.
   * @param knee Its knee spot, or null.
   * @param outBy How much further out than its spot the knee is to lie (a keep-out shape's side), metres.
   */
  const bendLeg = (side: number, knee: SeatedSpot | null, outBy: number): void => {
    const leg = legs[side];
    const outward = side === 0 ? 1 : -1;
    if (knee === null) {
      v3.copy(forward)
        .addScaledVector(up, 0.35)
        .addScaledVector(left, 0.3 * outward);
      if (outBy !== 0) v3.addScaledVector(left, (outward * outBy * 6) / (stature * size));
      hold(leg, ankleAt[side], v3);
      return;
    }
    // A knee spot: the middle of the knee joint goes half the knee's own width out
    // from the surface. The knee can only be on the circle its leg's two lengths leave
    // it (about the line from the hip joint to the ankle). A spot on that circle is
    // met. For any other the knee stays against the same side (the plane through the
    // spot that faces sideways) and goes as near the spot as the circle lets it, so a
    // rider of any size presses the knee to the machine's side at the spot's width;
    // where the circle does not come to that plane, as near the plane as it comes.
    // The way out of the side is the spot's own +x on the left (-x on the right).
    v2.set(outward, 0, 0).applyQuaternion(q2.copy(knee.quaternion).normalize());
    kneeAt.copy(knee.position).addScaledVector(v2, SEATED.kneeHalf * stature * size + outBy);
    nodes[leg.upper].bone.getWorldPosition(from);
    const l1 = leg.length1 * size;
    const l2 = leg.length2 * size;
    along.subVectors(ankleAt[side], from);
    const far = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, along.length()));
    along.normalize();
    const cos = Math.min(1, Math.max(-1, (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far)));
    const radius = l1 * Math.sqrt(1 - cos * cos);
    mid.copy(from).addScaledVector(along, l1 * cos); // the circle's middle
    // the sideways way, in the circle's own plane
    pole.copy(v2).addScaledVector(along, -v2.dot(along));
    const sideways = pole.length();
    if (sideways < 1e-4 || radius < 1e-6) v3.subVectors(kneeAt, from);
    else {
      pole.divideScalar(sideways);
      tip.crossVectors(along, pole);
      // how far out of the circle's middle the plane lies, as the cosine of where the circle meets it
      const out = v.subVectors(kneeAt, mid).dot(v2);
      const c = Math.min(1, Math.max(-1, out / (radius * sideways)));
      const s = Math.sqrt(1 - c * c);
      // (of the two places the circle meets the plane, the one nearer the spot)
      const way = v.subVectors(kneeAt, mid).dot(tip) < 0 ? -1 : 1;
      v3.copy(mid)
        .addScaledVector(pole, radius * c)
        .addScaledVector(tip, radius * s * way)
        .sub(from);
    }
    hold(leg, ankleAt[side], v3);
    kneeMiss[side] = nodes[leg.lower].bone.getWorldPosition(v).distanceTo(kneeAt);
  };

  const feelLimits = [0, 0];
  /** Which share `pastReach` tries: the feel's part alone, or everything added. */
  let feelFirst = false;

  /**
   * Turn a bone to a turn in the world, keeping what the animation left on it.
   *
   * @param at The bone's place in the list.
   * @param world Its turn, world.
   */
  const put = (at: number, world: Quaternion): void => {
    const node = nodes[at];
    if (!node.wrote) {
      node.saved.copy(node.bone.quaternion);
      node.wrote = true;
    }
    node.world.copy(world);
    if (node.parent >= 0) q2.copy(nodes[node.parent].world);
    else if (node.bone.parent !== null) node.bone.parent.getWorldQuaternion(q2);
    else q2.identity();
    node.bone.quaternion.copy(q2.invert()).multiply(world);
  };

  /**
   * How a written bone carries a direction of the rest pose: its turn in the world over
   * its turn at rest.
   *
   * @param at The bone's place.
   * @param out Written.
   * @returns `out`.
   */
  const carryOf = (at: number, out: Quaternion): Quaternion =>
    out.copy(nodes[at].world).multiply(q.copy(nodes[at].restQ).invert());

  /**
   * Hold a limb's end to a point: the two joints solved in the plane the pole names.
   *
   * @param limb The arm or the leg.
   * @param target Where the wrist or the ankle goes, world.
   * @param bend Which way the elbow or the knee points, world.
   * @param swivel The elbow or the knee turned further about the line from the first joint
   *   to the end, radians; 0 for none.
   */
  const hold = (limb: Limb, target: Vector3, bend: Vector3, swivel = 0): void => {
    nodes[limb.upper].bone.getWorldPosition(from);
    const l1 = limb.length1 * size;
    const l2 = limb.length2 * size;
    along.subVectors(target, from);
    let d = along.length();
    if (d < 1e-6) {
      along.copy(up).negate();
      d = 1e-6;
    } else along.divideScalar(d);
    d = Math.min(l1 + l2 - 1e-4, Math.max(Math.abs(l1 - l2) + 1e-4, d));
    const cos = Math.min(1, Math.max(-1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)));
    const sin = Math.sqrt(1 - cos * cos);
    pole.copy(bend).addScaledVector(along, -bend.dot(along));
    if (pole.lengthSq() < 1e-8) pole.copy(left).addScaledVector(along, -left.dot(along));
    pole.normalize();
    if (swivel !== 0) pole.applyAxisAngle(along, swivel);
    mid
      .copy(from)
      .addScaledVector(along, l1 * cos)
      .addScaledVector(pole, l1 * sin);
    tip.copy(from).addScaledVector(along, d);
    // The first bone: its direction at rest, as the bone above carries it, then the least
    // turn that points it at the middle joint.
    carryOf(limb.above, carryParent);
    v.copy(limb.dir1).applyQuaternion(carryParent);
    v2.subVectors(mid, from).normalize();
    turned.copy(arc.setFromUnitVectors(v, v2)).multiply(carryParent);
    put(limb.upper, q.copy(turned).multiply(nodes[limb.upper].restQ));
    for (const at of limb.upperRest) put(at, q.copy(turned).multiply(nodes[at].restQ));
    // The second bone, the same way from the first.
    v.copy(limb.dir2).applyQuaternion(turned);
    v2.subVectors(tip, mid).normalize();
    turned.premultiply(arc.setFromUnitVectors(v, v2));
    put(limb.lower, q.copy(turned).multiply(nodes[limb.lower].restQ));
    for (const at of limb.lowerRest) put(at, q.copy(turned).multiply(nodes[at].restQ));
  };

  // ---- something laid over the pose: the bones its first step may turn (the trunk above
  // the hips, the neck, the head; parents first), as the pose wrote them and as it left them
  const laid = [
    ...new Set([...trunk.map((entry) => entry.node).filter((at) => at !== hips), ...neck, head]),
  ].sort((a, b) => a - b);
  const laidOwn = laid.map(() => new Quaternion());
  const laidTheirs = laid.map(() => new Quaternion());
  /** Which of them are the neck's and the head's: they move no shoulder ({@link SeatedOverlay.headKeeps}). */
  const laidHead = laid.map((at) => at === head || neck.includes(at));

  /** Read back each laid bone's turn in the world from what now stands on it. */
  const reread = (): void => {
    for (let k = 0; k < laid.length; k += 1) {
      const node = nodes[laid[k]];
      if (node.parent >= 0) node.world.copy(nodes[node.parent].world);
      else if (node.bone.parent !== null) node.bone.parent.getWorldQuaternion(node.world);
      else node.world.identity();
      node.world.multiply(node.bone.quaternion);
    }
  };

  /** The bones of the four limbs, from the first joint to the wrist or the ankle. */
  const limbNodes = [...arms, ...legs].map((limb) => [
    limb.upper,
    ...limb.upperRest,
    limb.lower,
    ...limb.lowerRest,
    limb.end,
  ]);

  /** Read back each limb bone's turn in the world from what now stands on it (an overlay writes the bones themselves). */
  const rereadLimbs = (): void => {
    for (const chain of limbNodes)
      for (const at of chain) nodes[at].bone.getWorldQuaternion(nodes[at].world);
  };

  /**
   * How much of its arm's length the furthest-reaching hand that holds its grip uses, with
   * the trunk as it stands on the bones now.
   *
   * @param spots The spots.
   * @param acting The limb that is off its spot (not counted), or -1.
   * @param also A second limb that is off its spot (not counted), or -1.
   * @returns The share: 1 is an arm out straight.
   */
  const heldReach = (spots: SeatedSpots, acting: number, also = -1): number => {
    let most = 0;
    for (let side = 0; side < 2; side += 1) {
      if (spots.hands[side] === null || acting === side || also === side) continue;
      const arm = arms[side];
      nodes[arm.upper].bone.getWorldPosition(shoulder);
      const share = shoulder.distanceTo(wristAt[side]) / ((arm.length1 + arm.length2) * size);
      if (share > most) most = share;
    }
    return most;
  };

  /** The pelvis as the pose placed it, and as an overlay turned it on the seat ({@link SeatedOverlay.pelvis}). */
  const pelvisTurn = new Quaternion();
  const pelvisOwnQ = new Quaternion();
  const pelvisOwnP = new Vector3();
  const pelvisOwnWorld = new Quaternion();
  const pelvisTheirQ = new Quaternion();
  const pelvisTheirP = new Vector3();

  /**
   * Put a share of an overlay's turn of the pelvis on: its turn and its place between the
   * pose's own and the overlay's.
   *
   * @param share 0: as the pose placed it; 1: as the overlay turned it.
   */
  const layPelvis = (share: number): void => {
    const node = nodes[hips];
    node.bone.quaternion.copy(pelvisOwnQ).slerp(pelvisTheirQ, share);
    node.bone.position.copy(pelvisOwnP).lerp(pelvisTheirP, share);
    node.world
      .copy(pelvisOwnWorld)
      .multiply(q.copy(pelvisOwnQ).invert())
      .multiply(node.bone.quaternion);
  };

  /** Whether what is laid over the pose is kept out of the keep-out shape ({@link SeatedKeepOut.laid}). */
  let keepLaidOn = true;
  /** Whether a limb an overlay drives is turned to keep it out of the shape ({@link SeatedKeepOut.laidLimbs}). */
  let keepLimbsOn = false;
  /** Whether a limb an overlay drives is part of a plan made ahead (`laidLimbs` not false, with the limit on). */
  let keepLimbPlan = false;
  /** What a driven limb gave up this frame ({@link SeatedPose.laidLimb}). */
  let laidLimb = 0;
  /** A driven limb's bones' turns in the world as the overlay left them. */
  const limbNow = limbNodes.map((chain) => chain.map(() => new Quaternion()));
  /** Which way each driven limb's elbow or knee is swung clear while it is near the shape: 1, -1, or 0 for not chosen yet. */
  const limbWay = [0, 0, 0, 0];
  /** The gap each limb left on its own spot this frame, before an overlay drove it, metres. */
  const limbAlone = [0, 0, 0, 0];
  /** A limb an overlay still brings back to its spot: its gap on its own spot this frame (not a number: it is not on its way back). */
  const backAlone = [Number.NaN, Number.NaN, Number.NaN, Number.NaN];
  const limbFrom = new Vector3();
  const limbAlong = new Vector3();
  const limbAcross = new Vector3();
  const limbTurn = new Quaternion();
  const limbTurn2 = new Quaternion();

  /**
   * Turn a driven limb from where the overlay left it (`limbNow`): its elbow or knee swung
   * about the line from its first joint to its end, then the whole limb turned about its
   * first joint. Only the first bone is written; the bones under it follow it.
   *
   * @param which The limb: 0 the left arm, 1 the right arm, 2 the left leg, 3 the right leg.
   * @param swing How far the elbow or the knee is swung, radians.
   * @param lift How far the whole limb is then turned, radians.
   */
  const turnLimb = (which: number, swing: number, lift: number): void => {
    const chain = limbNodes[which];
    limbTurn.setFromAxisAngle(limbAlong, swing);
    if (lift !== 0) limbTurn.premultiply(limbTurn2.setFromAxisAngle(limbAcross, lift));
    for (let k = 0; k < chain.length; k += 1)
      nodes[chain[k]].world.copy(limbTurn).multiply(limbNow[which][k]);
    // (the overlay wrote these bones itself: the first one is written the same way, not as the pose's own)
    const first = nodes[chain[0]];
    if (first.parent >= 0) limbTurn2.copy(nodes[first.parent].world);
    else if (first.bone.parent !== null) first.bone.parent.getWorldQuaternion(limbTurn2);
    else limbTurn2.identity();
    first.bone.quaternion.copy(limbTurn2.invert()).multiply(first.world);
  };

  /**
   * Keep a limb an overlay has driven out of the keep-out shape. The gap due is found as for
   * the trunk ({@link keepLaid}), against the gap the same limb left on its own spot this
   * frame. Raises `laidLimb`.
   *
   * @param which The limb: 0 the left arm, 1 the right arm, 2 the left leg, 3 the right leg; anything else: none.
   */
  const keepLimb = (which: number): void => {
    if (!(which >= 0 && which < 4)) return;
    const group = (which < 2 ? ARM : LEG) + (which & 1);
    const alone = limbAlone[which];
    const base = Math.min(alone, 0);
    const soft = Math.min(SEATED.laidSoft / 2, Math.max(alone, 0));
    const laidGap = -bonesDeep(group, keepClear);
    if (!(laidGap < base + soft)) {
      limbWay[which] = 0;
      return;
    }
    const due = base + (soft > 1e-6 ? soft * Math.exp((laidGap - base - soft) / soft) : 0);
    const chain = limbNodes[which];
    for (let k = 0; k < chain.length; k += 1) limbNow[which][k].copy(nodes[chain[k]].world);
    nodes[chain[0]].bone.getWorldPosition(limbFrom);
    nodes[chain[chain.length - 1]].bone.getWorldPosition(limbAlong);
    limbAlong.sub(limbFrom);
    if (limbAlong.lengthSq() < 1e-10) return;
    limbAlong.normalize();
    // (the whole limb's turn: what takes its line up, for an arm, or outward, for a leg)
    limbAcross.copy(which < 2 ? up : left);
    if (which === 3) limbAcross.negate();
    limbAcross.crossVectors(limbAlong, limbAcross);
    const liftable = limbAcross.lengthSq() > 1e-8;
    if (liftable) limbAcross.normalize();
    const gapWith = (swing: number, lift: number): number => {
      turnLimb(which, swing, lift);
      return -bonesDeep(group, keepClear);
    };
    // Which way the elbow or the knee swings clear: chosen once, while the limb is near the shape.
    if (limbWay[which] === 0)
      limbWay[which] = gapWith(10 * DEG, 0) >= gapWith(-10 * DEG, 0) ? 1 : -1;
    const way = limbWay[which];
    // One measure of giving way, 0 to 1: the elbow or the knee swung by its share of the most,
    // and the whole limb turned by the square of it (a little giving way is nearly all swing,
    // the hand or the foot where the move put it; the whole limb gives way as the swing runs
    // out of room). The first of eight steps that leaves the gap due, then between it and the
    // one before.
    const gapGiven = (given: number): number =>
      gapWith(way * given * SEATED.laidSwing, liftable ? given * given * SEATED.laidLift : 0);
    let low = 0;
    let lowGap = laidGap;
    let high = 1;
    let highGap = laidGap;
    let found = false;
    for (let i = 1; i <= 8 && !found; i += 1) {
      const gap = gapGiven(i / 8);
      if (gap >= due) {
        high = i / 8;
        highGap = gap;
        found = true;
      } else {
        low = i / 8;
        lowGap = gap;
      }
    }
    let given = 1;
    if (found) {
      for (let i = 0; i < 5; i += 1) {
        const middle = (low + high) / 2;
        const gap = gapGiven(middle);
        if (gap >= due) {
          high = middle;
          highGap = gap;
        } else {
          low = middle;
          lowGap = gap;
        }
      }
      given = high;
      if (highGap > lowGap + 1e-9) {
        const between = low + ((due - lowGap) / (highGap - lowGap)) * (high - low);
        if (gapGiven(between) >= due - 5e-4) given = between;
      }
    }
    gapGiven(given);
    const turnedBy = given * SEATED.laidSwing + (liftable ? given * given * SEATED.laidLift : 0);
    if (turnedBy > laidLimb) laidLimb = turnedBy;
  };

  /** What was given up of a turn laid on the trunk this frame ({@link SeatedPose.laidRaised}, {@link SeatedPose.laidKept}). */
  let laidRaised = 0;
  let laidKept = 1;
  /** The laid bones' turns in the world at the share of the turn being tried, before the back is raised. */
  const laidNow = laid.map(() => new Quaternion());

  /**
   * Put a share of what an overlay laid on the trunk and the pelvis on the bones.
   *
   * @param share 0: the pose alone; 1: as the overlay left it.
   * @param pelvisLaid Whether the overlay turned the pelvis.
   */
  const standAt = (share: number, pelvisLaid: boolean): void => {
    if (pelvisLaid) layPelvis(share);
    for (let k = 0; k < laid.length; k += 1)
      nodes[laid[k]].bone.quaternion.copy(laidOwn[k]).slerp(laidTheirs[k], share);
    reread();
  };

  /**
   * How deep the trunk, the neck and the head are inside the keep-out shape as the laid
   * bones now stand (their turns as last written or read back; their places worked out from
   * the hips joint along the rest pose's own lengths).
   *
   * @param gap The gap to be left, metres.
   * @returns Over 0: inside by that much (or nearer than the gap); under: clear by that much.
   */
  const laidDeep = (gap: number): number => {
    nodes[hips].bone.getWorldPosition(trialP[hips]);
    carryOf(hips, trialQ[hips]);
    for (let k = 0; k < laid.length; k += 1) {
      const at = laid[k];
      const node = nodes[at];
      trialP[at]
        .copy(trialP[node.parent])
        .addScaledVector(
          v.subVectors(node.restP, nodes[node.parent].restP).applyQuaternion(trialQ[node.parent]),
          size,
        );
      carryOf(at, trialQ[at]);
    }
    let deep = -Infinity;
    for (let k = 0; k < balls.length; k += 1) {
      const ball = balls[k];
      if (ball.group !== TRUNK && ball.group !== HEAD) continue;
      keepPoint
        .copy(ball.off)
        .applyQuaternion(trialQ[ball.node])
        .multiplyScalar(size)
        .add(trialP[ball.node]);
      const d = keepDeep(keepPoint, ball.radius * size, gap);
      if (d > deep) deep = d;
    }
    return deep;
  };

  /**
   * Raise the back from where the laid bones stood (`laidNow`): every bone of the trunk by
   * the whole angle about the seat's own left, each bone of the neck by less, the head by
   * nothing (it keeps the turn in the world it was given).
   *
   * @param angle How far the back is raised, radians.
   */
  const raiseLaid = (angle: number): void => {
    const count = neck.length + 1;
    for (let k = 0; k < laid.length; k += 1) {
      const at = laid[k];
      const along = at === head ? count : neck.indexOf(at) + 1;
      put(at, turned.setFromAxisAngle(left, -angle * (1 - along / count)).multiply(laidNow[k]));
    }
  };

  /**
   * Keep what is laid on the trunk out of the keep-out shape, the laid bones standing at the
   * share being tried: the back is raised as far as leaves the gap that is due. The gap due
   * is the whole gap the laid turn leaves while that is `SEATED.laidSoft` or more (or as
   * much as the pose alone leaves, where that is less); nearer than that it falls off
   * softly and never passes the shape's own gap; and where the pose alone is already
   * inside, no deeper than the pose alone. Sets `laidRaised`.
   *
   * @param alone The gap the pose alone leaves over the shape's own gap, metres (under 0: inside).
   * @returns Whether raising the back as far as it goes still leaves the trunk too near.
   */
  /** The gap {@link keepLaid} leaves and the gap from which it works softly: the shape's own and `SEATED.laidSoft`, or none of either where it only stands under a plan as a net. */
  let laidGapAsked = 0;
  let laidSoftAsked = 0;
  const keepLaid = (alone: number): boolean => {
    laidRaised = 0;
    for (let k = 0; k < laid.length; k += 1) laidNow[k].copy(nodes[laid[k]].world);
    const base = Math.min(alone, 0);
    const soft = Math.min(laidSoftAsked, Math.max(alone, 0));
    const laidGap = -laidDeep(laidGapAsked);
    if (laidGap >= base + soft) return false;
    const due = base + (soft > 1e-6 ? soft * Math.exp((laidGap - base - soft) / soft) : 0);
    let low = 0;
    let lowGap = laidGap;
    let high: number = SEATED.laidRaise;
    raiseLaid(high);
    let highGap = -laidDeep(laidGapAsked);
    if (highGap < due - 5e-4) {
      laidRaised = high;
      return true;
    }
    for (let i = 0; i < 8; i += 1) {
      const middle = (low + high) / 2;
      raiseLaid(middle);
      const gap = -laidDeep(laidGapAsked);
      if (gap >= due) {
        high = middle;
        highGap = gap;
      } else {
        low = middle;
        lowGap = gap;
      }
    }
    // (between the last two tries the gap is taken as a line: the raise does not step from frame to frame)
    let angle = high;
    if (highGap > lowGap + 1e-9) {
      angle = low + ((due - lowGap) / (highGap - lowGap)) * (high - low);
      raiseLaid(angle);
      if (-laidDeep(laidGapAsked) < due - 5e-4) angle = high;
    }
    raiseLaid(angle);
    laidRaised = angle;
    return false;
  };

  /**
   * The holding hands' guard from frame to frame ({@link layHeld}): which hands were not
   * counted on the frame before (-1: none seen yet), the share of the laid turn that was
   * kept then, and what is still carried of the difference when the hands counted change
   * (the share's difference, and how much of it is left, 1 to 0).
   */
  let heldSet = -1;
  let heldWas = 1;
  let heldOff = 0;
  let heldU = 0;

  /**
   * The share of its arm's length a holding hand may use this frame with a turn laid on the
   * trunk: all of what the laid turn asks while that is `SEATED.reachSoft` or less (or no
   * more than the pose alone uses); past it less and less of what is asked, coming to
   * `SEATED.reachHeld` softly and never passing it: an arm that is pulled out straight by a
   * move slows into its full length; it does not stop dead at it.
   *
   * @param alone The share the pose alone uses.
   * @param full The share the whole laid turn would use.
   * @returns The share that may be used.
   */
  const reachDue = (alone: number, full: number): number => {
    const from = Math.max(SEATED.reachSoft, alone);
    if (full <= from) return full;
    const span = Math.max(SEATED.reachHeld, alone) - from;
    return span > 1e-6 ? from + span * (1 - Math.exp(-(full - from) / span)) : from;
  };

  /** The pelvis as an overlay's whole turn has it this frame (or a plan's sample), before any share of it is taken back. */
  const pelvisFullQ = new Quaternion();
  const pelvisFullP = new Vector3();
  /**
   * Turn the pelvis on the seat by a turn in its own frame, about the seat's spot: the pose's
   * own turn and place are noted, and the turned ones ({@link layPelvis} goes between them).
   *
   * @param spots The spots.
   * @param turn The turn, in the pelvis' own frame.
   */
  const turnPelvis = (spots: SeatedSpots, turn: Quaternion): void => {
    const node = nodes[hips];
    pelvisOwnQ.copy(node.bone.quaternion);
    pelvisOwnP.copy(node.bone.position);
    pelvisOwnWorld.copy(node.world);
    turned.copy(node.world).multiply(turn);
    // (what takes the pelvis as it stood to the pelvis as it now stands, in the world)
    q.copy(turned).multiply(q2.copy(node.world).invert());
    v.copy(hipsAt).sub(spots.seat.position).applyQuaternion(q).add(spots.seat.position);
    put(hips, turned);
    if (node.bone.parent !== null) node.bone.position.copy(node.bone.parent.worldToLocal(v));
    else node.bone.position.copy(v);
    pelvisTheirQ.copy(node.bone.quaternion);
    pelvisTheirP.copy(node.bone.position);
    pelvisFullQ.copy(pelvisTheirQ);
    pelvisFullP.copy(pelvisTheirP);
  };

  // ---- a take known ahead ({@link SeatedOverlay.ahead}): what each of its samples needs to
  // stay out of the keep-out shape, worked out once and eased over the take's own time
  /** The take the plan in force was made for, and how many samples it has. */
  let planSerial = 0;
  let planCount = 0;
  /** Whether the plan in force gives anything up on any sample; whether a plan was made at all. */
  let planOn = false;
  let planMade = false;
  /** Per sample: the share of the hips' turn that must be taken back and the raise the back needs; both eased; the most each may change to the next sample. */
  let needBack = new Float64Array(0);
  let needRaise = new Float64Array(0);
  let curveBack = new Float64Array(0);
  let curveRaise = new Float64Array(0);
  let rateBack = new Float64Array(0);
  let rateRaise = new Float64Array(0);
  let planWork = new Float64Array(0);
  /** Per ball of the body: the least gap it is planned to keep (what it has in the pose alone, where that is less than `SEATED.aheadClear`). */
  let ballLimit = new Float64Array(0);
  /** What the plan gives up on the frame being written: the share of the hips' turn taken back and the back's raise (before the take's own fold bounds it). */
  let aheadBack = 0;
  let aheadRaise = 0;
  let laidBack = 0;
  let laidNet = 0;
  const laidPlan: SeatedLaidPlan = {
    serial: 0,
    samples: 0,
    needing: 0,
    back: 0,
    raise: 0,
    stuck: 0,
    limbNeeding: 0,
    limbGive: 0,
    limbStuck: 0,
    rate: 0,
    ms: 0,
  };
  /** A driven limb's plan: the need a sample (how far its end gives way), eased, its rate, and the way it gives way (three numbers a sample, the seat's own frame). */
  let needLimb = new Float64Array(0);
  let curveLimb = new Float64Array(0);
  let rateLimb = new Float64Array(0);
  let wayLimb = new Float64Array(0);
  /** A driven limb's plan: the way it gives way on every sample (between the samples that need it), the end's own step from each sample to the next (the seat's frame), and the rate at which what it gives may go out. */
  let wayAll = new Float64Array(0);
  let stepLimb = new Float64Array(0);
  let fallLimb = new Float64Array(0);
  /** Per slot (the overlay's `acting`, its `also`): whether the plan in force took that limb in (it is out of the shape on its own spot). */
  const limbPlanned = [false, false];
  const limbPoint = new Vector3();
  /** The bone the ball with a limb's smallest gap rides on ({@link limbGap}). */
  let limbBall = -1;
  const limbEnd = new Vector3();
  const limbEndWas = new Vector3();
  const giveWorld = new Vector3();
  const giveSeat = new Vector3();
  const wayV = new Vector3();
  const wayP = new Vector3();
  const NONE = new Vector3();

  /**
   * The smallest gap of one limb's balls to the keep-out shape as the bones now stand (the
   * true distance where the shape has its distances, never more than the maps say); the
   * middle of the ball that has it is left in `limbPoint`.
   *
   * @param which The limb: 0 the left arm, 1 the right arm, 2 the left leg, 3 the right leg.
   * @returns The gap, metres (Infinity where the limb has no ball that is held off the shape).
   */
  const limbGap = (which: number): number => {
    const group = (which < 2 ? ARM : LEG) + (which & 1);
    let least = Infinity;
    for (let k = 0; k < balls.length; k += 1) {
      const ball = balls[k];
      if (ball.group !== group) continue;
      nodes[ball.node].bone.getWorldPosition(keepPoint);
      keepPoint.addScaledVector(v.copy(ball.off).applyQuaternion(carryOf(ball.node, carry2)), size);
      const radius = ball.radius * size;
      let gap = -keepDeep(keepPoint, radius, 0);
      if (keepField !== null) {
        const far = keepFar(keepPoint) - radius;
        if (far < gap) gap = far;
      }
      if (gap < least) {
        least = gap;
        limbPoint.copy(keepPoint);
        limbBall = ball.node;
      }
    }
    return least;
  };

  /**
   * The shortest way out of the keep-out shape at a place: the way its distances grow
   * fastest. Without the shape's distances: the seat's own up.
   *
   * @param at The place, world.
   * @param out Written: the way, of length 1.
   * @returns `out`.
   */
  const wayOut = (at: Vector3, out: Vector3): Vector3 => {
    if (keepField === null) return out.copy(up);
    const e = 0.01;
    const x = keepFar(wayP.copy(at).setX(at.x + e)) - keepFar(wayP.copy(at).setX(at.x - e));
    const y = keepFar(wayP.copy(at).setY(at.y + e)) - keepFar(wayP.copy(at).setY(at.y - e));
    const z = keepFar(wayP.copy(at).setZ(at.z + e)) - keepFar(wayP.copy(at).setZ(at.z - e));
    out.set(x, y, z);
    return out.lengthSq() > 1e-12 ? out.normalize() : out.copy(up);
  };

  /** Whether an overlay turned the trunk or the pelvis on the frame being written ({@link layTrunk}). */
  let laidTurn = false;
  /**
   * Each arm's swivel off a keep-out shape on the frame before (radians over what a reference
   * pose asks), whether it is still behind what the shape asks, and its two bones' turns as
   * the pose left them on the frame before (and whether a frame was written yet).
   */
  const swivelNow = [0, 0];
  const swivelLags = [false, false];
  const armWas = [0, 1].map(() => [new Quaternion(), new Quaternion()]);
  const armHas = [false, false];
  /**
   * The swivel that keeps a holding arm out of the shape, as it is put on this frame. The
   * pose alone takes what the shape asks at once (to the last bit as it always did). While
   * a move lays a turn on the trunk the trunk comes down onto the arm and rises again within
   * a few frames, and what the shape asks can sweep tens of degrees in one of them (the least
   * swivel that clears an arm lying along the shape's edge: 18 to 71 degrees in a frame, a
   * hand turned 50). The swivel then goes as far toward what the shape asks as lets neither
   * bone of the arm turn faster than `SEATED.keepArmRate`, and catches up on the frames
   * after: where what the shape asks turns the arm no faster than that, it is taken as it is.
   * The arm stands as the shape asks when this is called, and as the swivel taken after it.
   *
   * @param arm The arm.
   * @param side 0: left; 1: right.
   * @param way The way the elbow points with no swivel.
   * @param asked The swivel a reference pose asks, radians.
   * @param outward 1 for the left arm, -1 for the right.
   * @param wanted The swivel the shape asks this frame, radians over `asked`.
   * @param dt Seconds since the last frame.
   */
  const limitSwivel = (
    arm: Limb,
    side: number,
    way: Vector3,
    asked: number,
    outward: number,
    wanted: number,
    dt: number,
  ): void => {
    const upper = nodes[arm.upper].bone.quaternion;
    const lower = nodes[arm.lower].bone.quaternion;
    const was = armWas[side];
    const turned = (): number => Math.max(upper.angleTo(was[0]), lower.angleTo(was[1]));
    let taken = wanted;
    let behind = false;
    if (armHas[side] && (laidTurn || swivelLags[side]) && dt > 0 && wanted !== swivelNow[side]) {
      const most = SEATED.keepArmRate * dt;
      if (turned() > most) {
        const from = swivelNow[side];
        behind = true;
        hold(arm, wristAt[side], way, outward * (asked + from));
        taken = from;
        if (turned() < most) {
          // (the furthest toward what the shape asks that keeps both bones within the rate)
          let low = 0;
          let high = 1;
          for (let i = 0; i < 6; i += 1) {
            const middle = (low + high) / 2;
            hold(arm, wristAt[side], way, outward * (asked + from + (wanted - from) * middle));
            if (turned() > most) high = middle;
            else low = middle;
          }
          taken = from + (wanted - from) * low;
          hold(arm, wristAt[side], way, outward * (asked + taken));
        }
      }
    }
    swivelNow[side] = taken;
    swivelLags[side] = behind;
    was[0].copy(upper);
    was[1].copy(lower);
    armHas[side] = true;
  };

  /**
   * An arm held to its grip that the full swivel (`SEATED.keepSwivel`) does not clear of the
   * keep-out shape (the trunk has come down onto it): its elbow is raised outward by the
   * swivel that leaves the arm LEAST DEEP in the shape, found over the whole range; where a
   * swivel short of the full one clears it, by the least that does. Never all or nothing:
   * as the trunk comes down and rises again the swivel goes over into the least swivel
   * that clears the arm and back without a step. (It used to be dropped altogether here,
   * and came back on in one frame: a hand turned 65 to 76 degrees in a drawn frame.)
   *
   * @param arm The arm.
   * @param side 0: left; 1: right.
   * @param way The way the elbow points with no swivel.
   * @param asked The swivel a reference pose asks, radians.
   * @param outward 1 for the left arm, -1 for the right.
   * @returns The swivel it took, radians (over what the reference pose asks).
   */
  const holdLeastDeep = (
    arm: Limb,
    side: number,
    way: Vector3,
    asked: number,
    outward: number,
  ): number => {
    const most: number = SEATED.keepSwivel;
    const deepAt = (swivel: number): number => {
      hold(arm, wristAt[side], way, outward * (asked + swivel));
      return bonesDeep(ARM + side, keepClear);
    };
    const parts = 8;
    let best = most;
    let least = Infinity;
    for (let i = parts; i >= 0; i -= 1) {
      const deep = deepAt((most * i) / parts);
      // (of two as deep, the one nearer the full swivel: where the clearing swivel hands over)
      if (deep < least) {
        least = deep;
        best = (most * i) / parts;
      }
    }
    let low = Math.max(0, best - most / parts);
    let high = Math.min(most, best + most / parts);
    for (let i = 0; i < 7; i += 1) {
      const first = low + (high - low) / 3;
      const second = high - (high - low) / 3;
      if (deepAt(first) < deepAt(second)) high = second;
      else low = first;
    }
    let swivel = (low + high) / 2;
    if (deepAt(swivel) <= 0) {
      // (a swivel short of the full one clears the arm: the least that does)
      low = 0;
      high = swivel;
      for (let i = 0; i < 7; i += 1) {
        const middle = (low + high) / 2;
        if (deepAt(middle) > 0) low = middle;
        else high = middle;
      }
      swivel = high;
    }
    hold(arm, wristAt[side], way, outward * (asked + swivel));
    return swivel;
  };

  /**
   * Solve one limb onto its own spot from the trunk as it stands on the bones, as the pose
   * solves it on a drawn frame: an arm with a reference pose's elbow and raised outward
   * where a keep-out shape needs it (the same steps as in `apply`); a leg bent to its knee
   * spot (not moved outward off a shape's side).
   *
   * @param which The limb.
   * @param spots The spots.
   * @returns Whether the limb has a spot.
   */
  const solveOwn = (which: number, spots: SeatedSpots): boolean => {
    const side = which & 1;
    const outward = side === 0 ? 1 : -1;
    if (which < 2) {
      if (spots.hands[side] === null) return false;
      const arm = arms[side];
      const ref = refNow;
      v3.copy(up)
        .multiplyScalar(-1)
        .addScaledVector(left, 0.7 * outward)
        .addScaledVector(forward, -0.25);
      const asked = ref === null ? 0 : amountOf(side === 0 ? ref.elbowLeft : ref.elbowRight);
      if (ref === null) hold(arm, wristAt[side], v3);
      else hold(arm, wristAt[side], v3, outward * asked);
      if (keepMap !== null && bonesDeep(ARM + side, keepClear) > 0) {
        bend.copy(v3);
        let low = 0;
        let high: number = SEATED.keepSwivel;
        hold(arm, wristAt[side], bend, outward * (asked + high));
        if (bonesDeep(ARM + side, keepClear) <= 0) {
          for (let i = 0; i < 7; i += 1) {
            const middle = (low + high) / 2;
            hold(arm, wristAt[side], bend, outward * (asked + middle));
            if (bonesDeep(ARM + side, keepClear) > 0) low = middle;
            else high = middle;
          }
          hold(arm, wristAt[side], bend, outward * (asked + high));
        } else holdLeastDeep(arm, side, bend, asked, outward);
      }
      return true;
    }
    if (spots.feet[side] === null || ankleAt[side].lengthSq() === 0) return false;
    bendLeg(side, spots.knees?.[side] ?? null, 0);
    return true;
  };

  /**
   * The back's raise on a frame: what the plan's curve says, softly never more than the take
   * itself folds the back forward there, and never less than the frame itself needs.
   *
   * @param raise The curve's raise.
   * @param fold How far the take folds the back forward.
   * @param need What the frame needs.
   * @returns The raise, radians.
   */
  const raiseOf = (raise: number, fold: number, need: number): number => {
    const blend = SEATED.aheadBlend;
    const near = Math.max(0, blend - Math.abs(raise - fold)) / blend;
    return Math.max(need, Math.min(raise, fold) - (near * near * blend) / 4);
  };
  /** The pose alone, kept while a plan stands the take's samples on the bones. */
  const planWorld = laid.map(() => new Quaternion());
  const planHipsQ = new Quaternion();
  const planHipsP = new Vector3();
  const planHipsWorld = new Quaternion();
  /** The chest's turn in the world in the pose alone, this frame; and at the sample before, while a plan is made. */
  const chestOwn = new Quaternion();
  const chestWas = new Quaternion();
  const foldQ = new Quaternion();
  const foldV = new Vector3();
  const foldV2 = new Vector3();
  const clock = (): number =>
    (globalThis as { performance?: { now(): number } }).performance?.now() ?? 0;

  /** Where each bone of the trunk, the neck and the head is, as the laid bones now stand (as {@link laidDeep} places them). */
  const laidPlaces = (): void => {
    nodes[hips].bone.getWorldPosition(trialP[hips]);
    carryOf(hips, trialQ[hips]);
    for (let k = 0; k < laid.length; k += 1) {
      const at = laid[k];
      const node = nodes[at];
      trialP[at]
        .copy(trialP[node.parent])
        .addScaledVector(
          v.subVectors(node.restP, nodes[node.parent].restP).applyQuaternion(trialQ[node.parent]),
          size,
        );
      carryOf(at, trialQ[at]);
    }
  };

  /**
   * One ball's gap to the keep-out shape with the bones placed by {@link laidPlaces}: the
   * true distance by the shape's distances where it has them, and never more than the maps
   * say (the maps judge what is inside).
   *
   * @param k The ball's place in the list.
   * @returns The gap, metres: under 0 inside.
   */
  const laidGapOf = (k: number): number => {
    const ball = balls[k];
    keepPoint
      .copy(ball.off)
      .applyQuaternion(trialQ[ball.node])
      .multiplyScalar(size)
      .add(trialP[ball.node]);
    const radius = ball.radius * size;
    let gap = -keepDeep(keepPoint, radius, 0);
    if (keepField !== null) {
      const far = keepFar(keepPoint) - radius;
      if (far < gap) gap = far;
    }
    return gap;
  };

  /**
   * How far short of the gap it is planned to keep the nearest ball of the trunk, the neck
   * and the head is, as the laid bones now stand.
   *
   * @param belly Whether only the balls that ride on the first joint over the hips are tried (what the hips' own turn carries into the shape).
   * @returns Over 0: a ball is nearer than planned, by that much, metres.
   */
  const laidShort = (belly: boolean): number => {
    laidPlaces();
    let short = -Infinity;
    for (let k = 0; k < balls.length; k += 1) {
      const ball = balls[k];
      if (ball.group !== TRUNK && ball.group !== HEAD) continue;
      if (belly && nodes[ball.node].parent !== hips) continue;
      const d = ballLimit[k] - laidGapOf(k);
      if (d > short) short = d;
    }
    return short;
  };

  /**
   * How far a turn of the chest in the world folds it forward from another, about the seat's
   * own left, radians (under 0: back).
   *
   * @param from The turn it is counted from.
   * @param to The turn.
   * @returns The fold.
   */
  const foldOf = (from: Quaternion, to: Quaternion): number => {
    foldQ.copy(from).invert().premultiply(to);
    foldV.copy(up).applyQuaternion(foldQ);
    foldV.addScaledVector(left, -foldV.dot(left));
    if (foldV.lengthSq() < 1e-12) return 0;
    return Math.atan2(foldV2.crossVectors(up, foldV).dot(left), up.dot(foldV));
  };

  /** While a plan is made: the turns a sample of the take stands on the laid bones, and how far it folds the back forward before anything is raised. */
  const planTheirs = laid.map(() => new Quaternion());
  let planFold = 0;

  /**
   * While a plan is made, stand a sample as a frame of the take will stand: the sample's own
   * turn (`planTheirs`, the pelvis' whole turn noted by {@link turnPelvis}) with a share of
   * the hips' turn taken back and the back raised, then taken back as far as a hand that
   * holds its grip needs ({@link layHeld}): what {@link givePlanned} and the reach's guard do
   * on a drawn frame, in the same order. `planFold` is how far the take folds the back
   * forward before the raise.
   *
   * @param spots The spots.
   * @param over The overlay.
   * @param pelvisLaid Whether the sample turns the pelvis.
   * @param back The share of the hips' turn taken back, 0 to 1.
   * @param raise The back's raise, radians.
   */
  const planTry = (
    spots: SeatedSpots,
    over: SeatedOverlay,
    pelvisLaid: boolean,
    back: number,
    raise: number,
  ): void => {
    for (let k = 0; k < laid.length; k += 1) nodes[laid[k]].bone.quaternion.copy(planTheirs[k]);
    if (pelvisLaid) {
      pelvisTheirQ.copy(pelvisFullQ);
      pelvisTheirP.copy(pelvisFullP);
      layPelvis(1 - back);
      pelvisTheirQ.copy(nodes[hips].bone.quaternion);
      pelvisTheirP.copy(nodes[hips].bone.position);
    }
    reread();
    planFold = Math.max(0, foldOf(chestOwn, nodes[chest].world));
    if (raise > 0) {
      for (let k = 0; k < laid.length; k += 1) laidNow[k].copy(nodes[laid[k]].world);
      raiseLaid(raise);
    }
    layHeld(spots, over, pelvisLaid, null);
  };

  /**
   * While a plan is made: whether, with a share of the hips' turn taken back, what rides on
   * the first joint over the hips keeps its gap, and (when asked) the rest of the trunk, the
   * neck and the head keep theirs too, the back raised by no more than the take itself folds
   * it forward.
   *
   * @param spots The spots.
   * @param over The overlay.
   * @param back The share of the hips' turn taken back, 0 to 1.
   * @param whole Whether the rest is tried too.
   * @returns Whether they keep their gaps.
   */
  const planClear = (
    spots: SeatedSpots,
    over: SeatedOverlay,
    back: number,
    whole: boolean,
  ): boolean => {
    planTry(spots, over, true, back, 0);
    if (laidShort(true) > 0) return false;
    if (!whole || laidShort(false) <= 0) return true;
    planTry(spots, over, true, back, Math.min(planFold, SEATED.laidRaise));
    return laidShort(false) <= 0;
  };

  /**
   * Make the plan for the take an overlay has just been asked: the pose alone stands on the
   * bones (nothing of the overlay was laid yet this frame). Each sample of the take is stood
   * on the bones as a frame of it will stand, and what it needs is found: first the least
   * share of the hips' turn to take back so that what rides on the first joint over the hips
   * keeps its gap and the rest is within what a raise of the back can clear; then, with the
   * hips' share as eased, the least raise of the back that keeps the rest of the trunk, the
   * neck and the head out (never more than the take itself folds the back forward there);
   * then, with both as eased, how far the hand or foot of a limb the take drives has to give
   * way. All are eased over the take's own time ({@link easeAhead}): never under the need,
   * and never coming on or going faster than the take's own trunk (or that hand or foot)
   * moves on those samples. The bones are put back as they stood, to the last bit.
   *
   * @param spots The spots.
   * @param ahead The take.
   * @param over The overlay that plays it.
   */
  const planAhead = (spots: SeatedSpots, ahead: SeatedAhead, over: SeatedOverlay): void => {
    const began = clock();
    planSerial = ahead.serial;
    planOn = false;
    planMade = false;
    const n = Math.floor(ahead.samples);
    planCount = n > 1 ? n : 0;
    if (planCount === 0 || keepMap === null) return;
    if (needBack.length < n) {
      const room = n + 64;
      needBack = new Float64Array(room);
      needRaise = new Float64Array(room);
      curveBack = new Float64Array(room);
      curveRaise = new Float64Array(room);
      needLimb = new Float64Array(room);
      curveLimb = new Float64Array(room);
      rateLimb = new Float64Array(room);
      wayLimb = new Float64Array(room * 3);
      wayAll = new Float64Array(room * 3);
      stepLimb = new Float64Array(room * 3);
      fallLimb = new Float64Array(room);
      rateBack = new Float64Array(room);
      rateRaise = new Float64Array(room);
      planWork = new Float64Array(room);
    }
    if (ballLimit.length < balls.length) ballLimit = new Float64Array(balls.length);
    const hipsNode = nodes[hips];
    planHipsQ.copy(hipsNode.bone.quaternion);
    planHipsP.copy(hipsNode.bone.position);
    planHipsWorld.copy(hipsNode.world);
    for (let k = 0; k < laid.length; k += 1) planWorld[k].copy(nodes[laid[k]].world);
    const keptWas = laidKept;
    const own = (): void => {
      hipsNode.bone.quaternion.copy(planHipsQ);
      hipsNode.bone.position.copy(planHipsP);
      hipsNode.world.copy(planHipsWorld);
      for (let k = 0; k < laid.length; k += 1) {
        nodes[laid[k]].bone.quaternion.copy(laidOwn[k]);
        nodes[laid[k]].world.copy(planWorld[k]);
      }
    };
    /**
     * Stand a sample's own turn on the bones and note it.
     *
     * @param i The sample.
     * @returns Whether it turns the pelvis.
     */
    const stood = (i: number): boolean => {
      own();
      const pelvisLaid = ahead.stand(i, spots, pelvisTurn);
      if (pelvisLaid) turnPelvis(spots, pelvisTurn);
      for (let k = 0; k < laid.length; k += 1) planTheirs[k].copy(nodes[laid[k]].bone.quaternion);
      return pelvisLaid;
    };
    // (each ball's own gap in the pose alone: what is laid never has to do better)
    laidPlaces();
    for (let k = 0; k < balls.length; k += 1)
      if (balls[k].group === TRUNK || balls[k].group === HEAD)
        ballLimit[k] = Math.min(SEATED.aheadClear, laidGapOf(k));

    // 1. The hips: the least share of their own turn on the seat to take back.
    let widest = 0;
    let backMost = 0;
    for (let i = 0; i < n; i += 1) {
      const pelvisLaid = stood(i);
      reread();
      // (the take's own speed: how far the chest turns in the world from one sample to the next)
      if (i > 0) rateRaise[i - 1] = chestWas.angleTo(nodes[chest].world);
      chestWas.copy(nodes[chest].world);
      let back = 0;
      if (pelvisLaid) {
        const angle = 2 * Math.acos(Math.min(1, Math.abs(pelvisTurn.w)));
        if (angle > widest) widest = angle;
        if (!planClear(spots, over, 0, true)) {
          // The least share that keeps the belly out and leaves the rest within what the back's
          // raise can clear; where even all of it does not (the take's own turn of the trunk
          // does it), the least that keeps the belly out; and all of it where nothing does.
          back = 1;
          const whole = planClear(spots, over, 1, true);
          if (whole || planClear(spots, over, 1, false)) {
            let low = 0;
            let high = 1;
            for (let step = 0; step < 8; step += 1) {
              const middle = (low + high) / 2;
              if (planClear(spots, over, middle, whole)) high = middle;
              else low = middle;
            }
            back = high;
          }
        }
      }
      needBack[i] = back;
      if (back > backMost) backMost = back;
    }
    // The rate: the take's own trunk's speed on those samples (over three of them), and at least the floor.
    rateRaise[n - 1] = n > 1 ? rateRaise[n - 2] : 0;
    const floor = SEATED.aheadRate * Math.max(0, ahead.step);
    let fastest = 0;
    for (let i = 0; i < n; i += 1) {
      const before = rateRaise[Math.max(0, i - 1)];
      const after = rateRaise[Math.min(n - 1, i + 1)];
      planWork[i] = Math.max(floor, (before + rateRaise[i] + after) / 3);
      if (planWork[i] > fastest) fastest = planWork[i];
    }
    const span = Math.max(widest, 5 * DEG);
    for (let i = 0; i < n; i += 1) {
      rateRaise[i] = planWork[i];
      rateBack[i] = planWork[i] / span;
    }
    const round = SEATED.aheadRound;
    easeAhead(needBack, rateBack, n, curveBack, planWork, { start: aheadBack, round });
    for (let i = 0; i < n; i += 1) if (curveBack[i] > 1) curveBack[i] = 1;

    // 2. The back: the least raise that keeps the rest out, the hips' share as eased.
    let raiseMost = 0;
    let needing = 0;
    let stuck = 0;
    for (let i = 0; i < n; i += 1) {
      const pelvisLaid = stood(i);
      planTry(spots, over, pelvisLaid, curveBack[i], 0);
      let raise = 0;
      if (laidShort(false) > 0) {
        // (never more than the take itself folds the back forward on this sample)
        let low = 0;
        let high = Math.min(planFold, SEATED.laidRaise);
        planTry(spots, over, pelvisLaid, curveBack[i], high);
        if (laidShort(false) > 0) {
          stuck += 1;
          raise = high;
        } else {
          for (let step = 0; step < 8; step += 1) {
            const middle = (low + high) / 2;
            planTry(spots, over, pelvisLaid, curveBack[i], middle);
            if (laidShort(false) > 0) low = middle;
            else high = middle;
          }
          raise = high;
        }
      }
      needRaise[i] = raise;
      if (raise > raiseMost) raiseMost = raise;
      if (raise > 0 || needBack[i] > 0) needing += 1;
    }
    easeAhead(needRaise, rateRaise, n, curveRaise, planWork, { start: aheadRaise, round });
    planOn = backMost > 0 || raiseMost > 0 || aheadBack > 0 || aheadRaise > 0;

    // 3. A limb the take drives: with the trunk as it will stand on each sample, the limb is
    //    laid as the take lays it; where a ball of it is nearer the shape than planned, its
    //    hand or foot is moved along the shortest way out at that ball and the limb laid
    //    again (the elbow or knee follows), a few times. What each sample needs is eased
    //    like the rest: the hand or foot has given way before the limb would enter.
    let limbNeeding = 0;
    let limbGive = 0;
    let limbStuck = 0;
    limbPlanned[0] = false;
    limbPlanned[1] = false;
    const lay = (sample: number, at: SeatedSpots, slot: number, give: Readonly<Vector3>): number =>
      ahead.limb?.(sample, at, slot, give) ?? -1;
    const tell = (slot: number, sample: number, x: number, y: number, z: number): void => {
      ahead.give?.(slot, sample, x, y, z);
    };
    if (ahead.give !== undefined && !keepLimbPlan) {
      tell(0, -1, 0, 0, 0);
      tell(1, -1, 0, 0, 0);
    }
    if (ahead.limb !== undefined && ahead.give !== undefined && keepLimbPlan) {
      const driftLimb = SEATED.aheadLimbDrift * Math.max(0, ahead.step);
      for (let slot = 0; slot < 2; slot += 1) {
        const which = slot === 0 ? over.acting : (over.also ?? -1);
        tell(slot, -1, 0, 0, 0);
        if (!(which >= 0 && which < 4)) continue;
        // (the gap the limb leaves on its own spot, the pose alone: never asked to do better)
        own();
        reread();
        if (!solveOwn(which, spots)) continue;
        const alone = limbGap(which);
        // (a limb that is inside the shape on its own spot is the pose's to cure, not the move's)
        if (!(alone >= 0)) continue;
        limbPlanned[slot] = true;
        const limit = Math.min(SEATED.aheadLimbClear, alone);
        const end = nodes[(which < 2 ? arms : legs)[which & 1].end].bone;
        let most = 0;
        giveWorld.set(0, 0, 0);
        /**
         * Lay the limb on this sample with its end moved by a share of `giveWorld`.
         *
         * @param i The sample.
         * @param share The share.
         * @returns The limb's gap.
         */
        const gapWith = (i: number, share: number): number => {
          giveSeat.copy(giveWorld).multiplyScalar(share).applyQuaternion(q.copy(seatQ).invert());
          lay(i, spots, slot, giveSeat);
          rereadLimbs();
          return limbGap(which);
        };
        for (let i = 0; i < n; i += 1) {
          const pelvisLaid = stood(i);
          planTry(spots, over, pelvisLaid, curveBack[i], 0);
          if (curveRaise[i] > 0) {
            const angle = raiseOf(curveRaise[i], planFold, needRaise[i]);
            if (angle > 0) planTry(spots, over, pelvisLaid, curveBack[i], angle);
          }
          // (what the sample before laid on the limb comes off first: the limb is solved anew
          // onto its own spot from the trunk as it stands on this sample)
          lay(-1, spots, slot, NONE);
          solveOwn(which, spots);
          needLimb[i] = 0;
          wayLimb[i * 3] = 0;
          wayLimb[i * 3 + 1] = 0;
          wayLimb[i * 3 + 2] = 0;
          rateLimb[i] = 0;
          fallLimb[i] = Infinity;
          stepLimb[i * 3] = 0;
          stepLimb[i * 3 + 1] = 0;
          stepLimb[i * 3 + 2] = 0;
          if (lay(i, spots, slot, NONE) !== which) continue;
          rereadLimbs();
          // (the hand's or foot's own motion: its step from one sample to the next, in the seat's frame)
          end.getWorldPosition(limbEnd);
          if (i > 0) {
            wayV.subVectors(limbEnd, limbEndWas).applyQuaternion(q.copy(seatQ).invert());
            stepLimb[(i - 1) * 3] = wayV.x;
            stepLimb[(i - 1) * 3 + 1] = wayV.y;
            stepLimb[(i - 1) * 3 + 2] = wayV.z;
          }
          limbEndWas.copy(limbEnd);
          // (how near the limb is with nothing given: what it gives may only come on near the shape)
          fallLimb[i] = limbGap(which);
          // Where the take alone keeps the gap and nothing was given on the sample before,
          // nothing is given. Else the sample starts from what the one before gave (the hand
          // or foot slides along the shape from sample to sample: it is then near the surface,
          // where the shortest way out is plain): moved further out while a ball is too near,
          // then brought back toward the take's own place as far as it stays clear ALL THE WAY
          // (a hand that gave way on one side of a bar stays on that side until its way back
          // is free: brought back by the least share that keeps the gap alone, it jumped
          // through the bar to the clear side beyond it, 14 cm in two drawn frames).
          const given = giveWorld.lengthSq() > 1e-16;
          if (!given && fallLimb[i] >= limit) {
            giveWorld.set(0, 0, 0);
            continue;
          }
          let gap = given ? gapWith(i, 1) : fallLimb[i];
          if (gap < limit) {
            const furthest = (SEATED.aheadLimbMost * stature * size) / 1.7;
            if (!given) gap = gapWith(i, 1);
            for (let step = 0; step < 8 && gap < limit; step += 1) {
              giveWorld.addScaledVector(wayOut(limbPoint, wayV), (limit - gap) * 1.5 + 0.002);
              if (giveWorld.length() > furthest) giveWorld.setLength(furthest);
              gap = gapWith(i, 1);
            }
          }
          if (gap < limit - 2e-3) limbStuck += 1;
          else if (gap >= limit) {
            // (down from all of it in eighths while the gap is kept, then between the last two)
            const parts = 8;
            let good = 1;
            for (let k = parts - 1; k >= 0; k -= 1) {
              if (gapWith(i, k / parts) < limit) break;
              good = k / parts;
            }
            if (good > 0) {
              let low = good - 1 / parts;
              let high = good;
              for (let step = 0; step < 4; step += 1) {
                const middle = (low + high) / 2;
                if (gapWith(i, middle) >= limit) high = middle;
                else low = middle;
              }
              good = high;
            }
            giveWorld.multiplyScalar(good);
            if (good === 0) {
              giveWorld.set(0, 0, 0);
              continue;
            }
          }
          const far = giveWorld.length();
          giveSeat.copy(giveWorld).applyQuaternion(q.copy(seatQ).invert());
          if (far > 1e-9) giveSeat.divideScalar(far);
          needLimb[i] = far;
          wayLimb[i * 3] = giveSeat.x;
          wayLimb[i * 3 + 1] = giveSeat.y;
          wayLimb[i * 3 + 2] = giveSeat.z;
          limbNeeding += 1;
          if (far > most) most = far;
        }
        lay(-1, spots, slot, NONE);
        if (most > limbGive) limbGive = most;
        if (!(most > 0)) continue;
        // The way it gives way on a sample that needs nothing itself: between the ways of the
        // nearest samples that do, before and after.
        for (let i = 0; i < n; i += 1) {
          let x = wayLimb[i * 3];
          let y = wayLimb[i * 3 + 1];
          let z = wayLimb[i * 3 + 2];
          if (!(needLimb[i] > 0)) {
            let before = i - 1;
            while (before >= 0 && !(needLimb[before] > 0)) before -= 1;
            let after = i + 1;
            while (after < n && !(needLimb[after] > 0)) after += 1;
            const t = before < 0 ? 1 : after >= n ? 0 : (i - before) / Math.max(1, after - before);
            const a = Math.max(0, before) * 3;
            const b = Math.min(n - 1, after) * 3;
            const first = before < 0 ? 0 : 1 - t;
            const second = after >= n ? 0 : t;
            x = wayLimb[a] * first + wayLimb[b] * second;
            y = wayLimb[a + 1] * first + wayLimb[b + 1] * second;
            z = wayLimb[a + 2] * first + wayLimb[b + 2] * second;
            const length = Math.hypot(x, y, z);
            if (length > 1e-9) {
              x /= length;
              y /= length;
              z /= length;
            }
          }
          wayAll[i * 3] = x;
          wayAll[i * 3 + 1] = y;
          wayAll[i * 3 + 2] = z;
        }
        // What it gives is taken out of the end's own motion: it may come on by a share of how
        // far the end itself moves AGAINST the way out from this sample to the next, and go
        // out by the same share of how far it moves ALONG it (a mean over three samples); a
        // small drift beside either.
        for (let i = 0; i < n; i += 1) {
          const o = i * 3;
          planWork[i] =
            stepLimb[o] * wayAll[o] +
            stepLimb[o + 1] * wayAll[o + 1] +
            stepLimb[o + 2] * wayAll[o + 2];
        }
        if (n > 1) planWork[n - 1] = planWork[n - 2];
        const nearLimb = (SEATED.aheadLimbNear * stature * size) / 1.7;
        for (let i = 0; i < n; i += 1) {
          const along =
            (planWork[Math.max(0, i - 1)] + planWork[i] + planWork[Math.min(n - 1, i + 1)]) / 3;
          // (1 within half of `aheadLimbNear` of the shape, 0 from `aheadLimbNear` on)
          const near = Math.min(1, Math.max(0, (2 * (nearLimb - fallLimb[i])) / nearLimb));
          rateLimb[i] = driftLimb + SEATED.aheadLimbShare * near * Math.max(0, -along);
          fallLimb[i] = driftLimb + SEATED.aheadLimbShare * Math.max(0, along);
        }
        easeAhead(needLimb, rateLimb, n, curveLimb, planWork, { round, fall: fallLimb });
        for (let i = 0; i < n; i += 1) {
          const far = curveLimb[i];
          tell(slot, i, wayAll[i * 3] * far, wayAll[i * 3 + 1] * far, wayAll[i * 3 + 2] * far);
        }
      }
    }
    own();
    laidKept = keptWas;
    laidPlan.serial = planSerial;
    laidPlan.samples = n;
    laidPlan.needing = needing;
    laidPlan.back = backMost;
    laidPlan.raise = raiseMost;
    laidPlan.stuck = stuck;
    laidPlan.limbNeeding = limbNeeding;
    laidPlan.limbGive = limbGive;
    laidPlan.limbStuck = limbStuck;
    laidPlan.rate = ahead.step > 0 ? fastest / ahead.step : 0;
    laidPlan.ms = clock() - began;
    planMade = true;
  };

  /**
   * Give up what the plan says for the frame being written, the overlay's turn standing on
   * the bones: the hips' turn taken back by its share, the back raised by its angle (softly
   * never more than the take itself folds the back forward this frame, so the back is never
   * lifted above the pose alone, and never less than the frame itself needs). After the
   * take is over what is still given up goes out.
   *
   * @param ahead The take.
   * @param pelvisLaid Whether the overlay turned the pelvis.
   * @param dt Seconds since the last frame.
   */
  const givePlanned = (ahead: SeatedAhead, pelvisLaid: boolean, dt: number): void => {
    const at = ahead.at;
    let need = 0;
    if (planOn && ahead.serial === planSerial && at <= planCount - 1 + 1e-6) {
      const f = Math.min(planCount - 1, Math.max(0, at));
      const i = Math.min(planCount - 2, Math.floor(f));
      const t = f - i;
      aheadBack = curveBack[i] + (curveBack[i + 1] - curveBack[i]) * t;
      aheadRaise = curveRaise[i] + (curveRaise[i + 1] - curveRaise[i]) * t;
      need = needRaise[i] + (needRaise[i + 1] - needRaise[i]) * t;
    } else if (aheadBack > 0 || aheadRaise > 0) {
      const left = Math.exp((-3 * Math.max(0, dt)) / SEATED.aheadOut);
      aheadBack = aheadBack * left > 1e-4 ? aheadBack * left : 0;
      aheadRaise = aheadRaise * left > 1e-5 ? aheadRaise * left : 0;
    }
    if (!(aheadBack > 0 || aheadRaise > 0)) return;
    if (pelvisLaid && aheadBack > 0) {
      layPelvis(1 - aheadBack);
      pelvisTheirQ.copy(nodes[hips].bone.quaternion);
      pelvisTheirP.copy(nodes[hips].bone.position);
      laidBack = aheadBack;
    }
    if (!(aheadRaise > 0)) return;
    reread();
    const angle = raiseOf(aheadRaise, Math.max(0, foldOf(chestOwn, nodes[chest].world)), need);
    if (!(angle > 0)) return;
    for (let k = 0; k < laid.length; k += 1) laidNow[k].copy(nodes[laid[k]].world);
    raiseLaid(angle);
    laidRaised = angle;
  };

  /**
   * The limit that meets the keep-out shape frame by frame: the laid bones standing between
   * the pose alone (`laidOwn`) and what was laid (`laidTheirs`), the back is raised and, where
   * that does not do, the turn itself taken back, with the hands' reach kept as well.
   *
   * @param spots The spots.
   * @param over The overlay.
   * @param pelvisLaid Whether the overlay turned the pelvis.
   */
  const meetLaid = (spots: SeatedSpots, over: SeatedOverlay, pelvisLaid: boolean): void => {
    // (how near the pose ALONE is to the shape: what is laid never has to do better)
    standAt(0, pelvisLaid);
    const alone = -laidDeep(laidGapAsked);
    const reachAlone = heldReach(spots, over.acting, over.also);
    standAt(1, pelvisLaid);
    let stuck = keepLaid(alone);
    const full = heldReach(spots, over.acting, over.also);
    const due = reachDue(reachAlone, full);
    if (stuck || full > due) {
      let low = 0;
      let lowReach = reachAlone;
      let high = 1;
      let highReach = full;
      for (let i = 0; i < 8; i += 1) {
        const middle = (low + high) / 2;
        standAt(middle, pelvisLaid);
        stuck = keepLaid(alone);
        const reach = heldReach(spots, over.acting, over.also);
        if (!stuck && reach <= due) {
          low = middle;
          lowReach = reach;
        } else {
          high = middle;
          highReach = stuck ? Number.NaN : reach;
        }
      }
      // (between the last two tries the reach is taken as a line: the share does not step from frame to frame)
      let share = low;
      if (highReach > lowReach + 1e-9) {
        const between = low + ((due - lowReach) / (highReach - lowReach)) * (high - low);
        standAt(between, pelvisLaid);
        if (!keepLaid(alone) && heldReach(spots, over.acting, over.also) <= due + 1e-5)
          share = between;
      }
      standAt(share, pelvisLaid);
      keepLaid(alone);
      laidKept = share;
    }
  };

  /**
   * What is laid on the trunk is taken back as far as a hand that holds its grip needs to go
   * on reaching it (no keep-out shape is looked at).
   *
   * @param spots The spots.
   * @param over The overlay.
   * @param pelvisLaid Whether the overlay turned the pelvis.
   * @param dt Seconds since the last frame; null for a try of a plan made ahead (the guard alone, nothing carried from frame to frame).
   */
  const layHeld = (
    spots: SeatedSpots,
    over: SeatedOverlay,
    pelvisLaid: boolean,
    dt: number | null,
  ): void => {
    reread();
    // (which hands are not counted this frame: when that changes, the share may not step)
    const set = (over.acting + 2) * 8 + ((over.also ?? -1) + 2);
    const turned = dt !== null && heldSet >= 0 && set !== heldSet;
    if (dt !== null) heldSet = set;
    const full = heldReach(spots, over.acting, over.also);
    let saved = false;
    // (an overlay that says so: of what is taken back for the hands, the neck and the head keep
    // this share: they move no shoulder, so no hand's reach changes by it)
    const headKeeps =
      over.headKeeps !== undefined && over.headKeeps > 0 ? Math.min(1, over.headKeeps) : 0;
    const lay = (share: number): number => {
      if (pelvisLaid) layPelvis(share);
      for (let k = 0; k < laid.length; k += 1)
        nodes[laid[k]].bone.quaternion
          .copy(laidOwn[k])
          .slerp(
            laidTheirs[k],
            headKeeps > 0 && laidHead[k] ? share + (1 - share) * headKeeps : share,
          );
      return heldReach(spots, over.acting, over.also);
    };
    let share = 1;
    if (full > SEATED.reachSoft) {
      for (let k = 0; k < laid.length; k += 1) laidTheirs[k].copy(nodes[laid[k]].bone.quaternion);
      saved = true;
      let low = 0;
      let lowReach = lay(0);
      const due = reachDue(lowReach, full);
      if (full > due) {
        let high = 1;
        let highReach = full;
        for (let i = 0; i < 8; i += 1) {
          const middle = (low + high) / 2;
          const reach = lay(middle);
          if (reach <= due) {
            low = middle;
            lowReach = reach;
          } else {
            high = middle;
            highReach = reach;
          }
        }
        share = low;
        if (highReach > lowReach + 1e-9) {
          const between = low + ((due - lowReach) / (highReach - lowReach)) * (high - low);
          if (lay(between) <= due + 1e-5) share = between;
        }
      }
      lay(share);
      reread();
      laidKept = share;
    }
    // A hand stops counting as a holding hand (a move was asked that takes it off its grip
    // while the trunk was held back for it), or counts again: the share that was kept on the
    // frame before goes over to this frame's over `SEATED.heldEase`, from standing still.
    // The trunk does not step on the frame the move is asked. (A plan's try carries nothing.)
    if (dt === null) return;
    if (turned) {
      heldOff = heldWas - share;
      heldU = Math.abs(heldOff) > 1e-6 ? 1 : 0;
    } else if (heldU > 0) heldU = Math.max(0, heldU - Math.max(0, dt) / SEATED.heldEase);
    if (heldU > 0) {
      const left = heldU * heldU * (3 - 2 * heldU);
      const eased = Math.min(1, Math.max(0, share + heldOff * left));
      if (eased !== share) {
        if (!saved)
          for (let k = 0; k < laid.length; k += 1)
            laidTheirs[k].copy(nodes[laid[k]].bone.quaternion);
        share = eased;
        lay(share);
        reread();
        laidKept = share;
      }
    }
    heldWas = share;
  };

  /**
   * The overlay's first step: it turns the trunk and the head further, and its turn is
   * taken back as far as a hand that holds its grip needs to go on reaching it. With a
   * keep-out shape that asks for it, what is laid is kept out of the shape: by the plan made
   * ahead where the overlay knows its take ahead (the limit that meets the shape frame by
   * frame then only stands under it as a net, on the maps), else frame by frame.
   *
   * @param spots The spots.
   * @param over The overlay.
   * @param dt Seconds since the last frame.
   */
  const layTrunk = (spots: SeatedSpots, over: SeatedOverlay, dt: number): void => {
    for (let k = 0; k < laid.length; k += 1) laidOwn[k].copy(nodes[laid[k]].bone.quaternion);
    const limited = keepMap !== null && keepLaidOn;
    const ahead = limited ? over.ahead : undefined;
    if (ahead !== undefined) {
      chestOwn.copy(nodes[chest].world);
      // (a take was asked since the last frame: its plan is made now, the pose alone on the bones)
      if (ahead.serial !== planSerial) planAhead(spots, ahead, over);
    } else {
      aheadBack = 0;
      aheadRaise = 0;
    }
    // The pelvis may roll and swivel on the seat first: about the seat's spot, in its own frame.
    const pelvisLaid = over.pelvis?.(dt, spots, pelvisTurn) === true;
    if (pelvisLaid) turnPelvis(spots, pelvisTurn);
    over.trunk(dt, spots);
    let changed = pelvisLaid;
    for (let k = 0; k < laid.length && !changed; k += 1)
      changed = !nodes[laid[k]].bone.quaternion.equals(laidOwn[k]);
    laidTurn = changed;
    // (nothing laid: the pose is the pose alone, to the last bit; nothing of a share is carried)
    if (!changed) {
      heldWas = 1;
      heldU = 0;
      heldSet = (over.acting + 2) * 8 + ((over.also ?? -1) + 2);
      return;
    }
    if (limited && ahead === undefined) {
      // With a keep-out shape and no take known ahead: what is laid is kept out of it frame by
      // frame, as well as within the hands' reach.
      for (let k = 0; k < laid.length; k += 1) laidTheirs[k].copy(nodes[laid[k]].bone.quaternion);
      laidGapAsked = keepClear;
      laidSoftAsked = SEATED.laidSoft;
      meetLaid(spots, over, pelvisLaid);
      heldSet = -1;
      heldWas = 1;
      heldU = 0;
      return;
    }
    // A take known ahead gives up what its plan says for this frame (nothing, where it needs nothing).
    if (ahead !== undefined) givePlanned(ahead, pelvisLaid, dt);
    layHeld(spots, over, pelvisLaid, dt);
    if (ahead === undefined) return;
    // The net under the plan: only where a part is truly inside the shape (on the maps) after it.
    if (!(laidDeep(0) > 0)) return;
    for (let k = 0; k < laid.length; k += 1) laidTheirs[k].copy(nodes[laid[k]].bone.quaternion);
    if (pelvisLaid) {
      pelvisTheirQ.copy(nodes[hips].bone.quaternion);
      pelvisTheirP.copy(nodes[hips].bone.position);
    }
    const raisedBy = laidRaised;
    const keptBy = laidKept;
    laidGapAsked = 0;
    laidSoftAsked = 0;
    laidKept = 1;
    meetLaid(spots, over, pelvisLaid);
    if (laidRaised > 0 || laidKept < 1) laidNet += 1;
    laidRaised += raisedBy;
    laidKept *= keptBy;
  };

  return {
    joints: names,
    miss,
    kneeMiss,
    get lean() {
      return lean;
    },
    get kept() {
      return kept * feelKept * give;
    },
    get heldUp() {
      return heldUp;
    },
    get keepGap() {
      return keepGap;
    },
    get reference() {
      return refNow;
    },
    get laidRaised() {
      return laidRaised;
    },
    get laidKept() {
      return laidKept;
    },
    get laidBack() {
      return laidBack;
    },
    get laidNet() {
      return laidNet;
    },
    get laidPlan() {
      return planMade ? laidPlan : null;
    },
    get laidLimb() {
      return laidLimb;
    },
    gapAt(middle, radius) {
      if (keepMap === null) return Number.NaN;
      return keepField !== null ? keepFar(middle) - radius : -keepDeep(middle, radius, 0);
    },
    gapOf(part) {
      if (keepMap === null) return Number.NaN;
      const deep = bonesDeep(BODY_PARTS.indexOf(part), 0);
      return deep === -Infinity ? Number.NaN : -deep;
    },

    apply(spots, dt, over) {
      const { seat } = spots;
      root.updateWorldMatrix(true, false);
      size = v.setFromMatrixColumn(root.matrixWorld, 0).length() || 1;
      seatQ.copy(seat.quaternion).normalize();
      left.set(1, 0, 0).applyQuaternion(seatQ);
      up.set(0, 1, 0).applyQuaternion(seatQ);
      forward.set(0, 0, 1).applyQuaternion(seatQ);

      // The seat's own lean (to its left is positive) and the bars' turn (to the left is positive).
      const seatLean = -Math.asin(Math.min(1, Math.max(-1, left.y)));
      roll = Math.min(
        SEATED.turnLeanMax,
        Math.max(-SEATED.turnLeanMax, seatLean * SEATED.turnLean),
      );
      const [gripL, gripR] = spots.hands;
      let bars = 0;
      if (gripL !== null && gripR !== null) {
        v.subVectors(gripL.position, gripR.position);
        bars = -Math.atan2(v.dot(forward), v.dot(left));
      }
      yaw = bars * SEATED.barTurn;

      // A reference pose and the feel (neither: `more` stays false and nothing below differs).
      let ref = spots.pose ?? null;
      const feel = spots.feel ?? null;
      const poses = spots.poses ?? null;
      if (poses !== null) {
        // How far the mix is to go: the rest of the body with the machine's lean, the hips
        // and the head in full at a share of it already, and a little ahead of a lean that
        // grows (away from upright), with it while it falls.
        if (leanSeen && dt > 0) leanRate = (seatLean - leanWas) / dt;
        else leanRate = 0;
        leanWas = seatLean;
        leanSeen = true;
        const fullDeg = poses.leanFull ?? SEATED_POSES.leanFull;
        const full = Math.max(1, Number.isFinite(fullDeg) ? fullDeg : SEATED_POSES.leanFull) * DEG;
        const firstShare = Math.min(1, Math.max(0.1, poses.firstShare ?? SEATED_POSES.firstShare));
        const lead = feel === null ? 0 : Math.max(0, poses.lead ?? SEATED_POSES.lead);
        restTo = shareOf(seatLean, full);
        firstTo = shareOf(
          seatLean * leanRate > 0 ? seatLean + leanRate * lead : seatLean,
          full * firstShare,
        );
        // How fast the machine goes, off the seat's own path: the upright pose when slow,
        // the pose at speed when fast.
        const sitsUp = (poses.upright ?? null) !== null;
        lowers = sitsUp;
        const brakes = (poses.brake ?? null) !== null;
        if (sitsUp || brakes) {
          if (speedSeen && dt > 0) {
            const speed = Math.abs(v.subVectors(seat.position, seatAt).dot(forward)) / dt;
            if (speed > SEATED_FEEL.speedMost) {
              speedNow = 0;
              brakeNow = 0;
              paceSeen = false;
            } else {
              const share = 1 - Math.pow(0.5, dt / SEATED_FEEL.speedSeconds);
              speedNow += (speed - speedNow) * share;
              // (the braking: how fast the speed falls, from one frame to the next)
              if (paceSeen) brakeNow += ((paceWas - speed) / dt - brakeNow) * share;
              paceWas = speed;
              paceSeen = true;
            }
          }
          seatAt.copy(seat.position);
          speedSeen = true;
        } else {
          speedSeen = false;
          speedNow = 0;
        }
        if (sitsUp) {
          const low = Math.max(0, poses.speedUpright ?? SEATED_POSES.speedUpright);
          const high = Math.max(low + 0.1, poses.speedTuck ?? SEATED_POSES.speedTuck);
          const x = Math.min(1, Math.max(0, (speedNow - low) / (high - low))) || 0;
          speedTo = x * x * (3 - 2 * x);
        } else speedTo = 1;
        if (brakes) {
          const from = Math.max(0, poses.brakeFrom ?? SEATED_POSES.brakeFrom);
          const full = Math.max(from + 0.1, poses.brakeFull ?? SEATED_POSES.brakeFull);
          const x = Math.min(1, Math.max(0, (brakeNow - from) / (full - from))) || 0;
          brakeTo = x * x * (3 - 2 * x);
        } else {
          brakeTo = 0;
          brakeNow = 0;
          paceSeen = false;
        }
      } else {
        lowers = false;
        leanSeen = false;
        speedSeen = false;
        speedNow = 0;
        speedTo = 1;
        brakeTo = 0;
        brakeNow = 0;
        paceSeen = false;
      }
      refOn = ref !== null || poses !== null;
      more = refOn || feel !== null;
      kept = 1;
      feelKept = 1;
      give = 1;
      feelIn = false;
      if (feel !== null) feelStep(seat, seatLean, bars, dt, feel);
      else {
        feelSet = false;
        seen = 0;
        speedChange = 0;
        driveTaken = 0;
      }
      if (poses !== null) {
        // The mix: with the feel it follows springs of its own (it lags, passes the pose it
        // goes to by a little and settles); without, it is where the lean puts it.
        const amount = feel === null ? 0 : Math.min(1, Math.max(0, feel.amount ?? 1)) || 0;
        const rest = restTo + (spring[REST] - restTo) * amount;
        const first = firstTo + (spring[FIRST] - firstTo) * amount;
        const speed = Math.min(1, Math.max(0, speedTo + (spring[SPEED] - speedTo) * amount));
        const brake = brakeTo + (spring[BRAKE] - brakeTo) * amount;
        ref =
          brake === 0
            ? mixSeatedPoses(poses, speed, rest, first, mixed)
            : mixSeatedPoses(poses, speed, rest, first, mixed, brake);
      }
      if (ref !== null) {
        hipsBack = placeOf(ref.hipsBack);
        hipsSide = placeOf(ref.hipsSide);
        hipsDown = placeOf(ref.hipsDown);
        hipsTurn = amountOf(ref.hipsTurn);
        hipsTilt = amountOf(ref.hipsTilt);
        chestTurn = amountOf(ref.chestTurn);
        chestTilt = amountOf(ref.chestTilt);
        backRound = amountOf(ref.backRound);
        // (a left shoulder comes forward by a turn to the right about the trunk's length)
        shoulderBy[0] = -amountOf(ref.shoulderLeft);
        shoulderBy[1] = amountOf(ref.shoulderRight);
      }
      refNow = ref;

      // Where each wrist goes and how each hand is turned: the palm over the bar, the
      // knuckles along it, the hand dropping a little from level.
      const drop = SEATED.wristDrop;
      for (let side = 0; side < 2; side += 1) {
        const grip = spots.hands[side];
        if (grip === null) continue;
        const hand = hands[side];
        q.copy(grip.quaternion).normalize();
        v.set(0, 0, 1).applyQuaternion(q); // the grip's forward
        v2.set(0, 1, 0).applyQuaternion(q); // its up
        if (hand.frame === null) {
          wristAt[side]
            .copy(grip.position)
            .addScaledVector(v2, 0.03 * size)
            .addScaledVector(v, -0.05 * size);
          continue;
        }
        // The knuckles' way and the palm's way over the bar (a reference pose sets each
        // wrist further: the hand turns about the bar, which stays in the palm).
        const set =
          ref === null ? drop : drop + amountOf(side === 0 ? ref.wristLeft : ref.wristRight);
        const c = Math.cos(set);
        const s = Math.sin(set);
        v3.copy(v).multiplyScalar(c).addScaledVector(v2, -s); // knuckles' way
        along.copy(v2).multiplyScalar(-c).addScaledVector(v, -s); // palm's way
        wristAt[side]
          .copy(grip.position)
          .addScaledVector(v3, -hand.along * size)
          .addScaledVector(along, -hand.out * size);
        from.crossVectors(v3, along);
        handTurn[side]
          .setFromRotationMatrix(matrix.makeBasis(v3, along, from))
          .multiply(hand.frame);
      }

      // The lean: the least that lets both hands reach with the elbows bent. Against a seat
      // that leans back she lies further back and reaches with straighter arms.
      const lying = Math.min(1, Math.max(0, (spots.recline ?? 0) / SEATED.reclineFull));
      const rested = lying * lying * (3 - 2 * lying);
      const leanMin = SEATED.leanMin + (SEATED.leanBack - SEATED.leanMin) * rested;
      let reach: number = SEATED.reach + SEATED.reclineReach * rested;
      // (a reference pose may straighten the arms: more of their length is in use, and the
      // back, which leans the least that lets both hands reach, stands more upright)
      straight = 0;
      if (ref !== null) {
        const asked = ref.armsStraight;
        if (asked !== undefined && Number.isFinite(asked) && asked > 0) {
          straight = Math.min(1, asked / 100);
          if (SEATED.reachStraight > reach) reach += (SEATED.reachStraight - reach) * straight;
          reachMost = Math.max(
            reach + 0.001,
            SEATED.reachSoft + (SEATED.reachStraightMost - SEATED.reachSoft) * straight,
          );
        }
      }
      let wanted: number = SEATED.leanFree + (SEATED.leanBack - SEATED.leanFree) * rested;
      leanLeast = leanMin;
      leanFrom = leanMin;
      reachFor = reach;
      if (gripL !== null || gripR !== null) {
        const best = leastLean(spots, leanMin, reach);
        wanted = best;
        leanLeast = best;
        // A reference pose may lean the back further forward (the elbows bend more): as far
        // as it asks, or as far as the hands still reach as well as they did.
        const further = ref === null ? 0 : Math.max(0, amountOf(ref.lean));
        if (further > 0) {
          const room = Math.min(further, SEATED.leanMax - best);
          const limit = Math.max(reach, reachAt(spots, best));
          if (room > 0) {
            if (reachAt(spots, best + room) <= limit) wanted = best + room;
            else {
              let low = 0;
              let high = room;
              for (let i = 0; i < 6; i += 1) {
                const middle = (low + high) / 2;
                if (reachAt(spots, best + middle) <= limit) low = middle;
                else high = middle;
              }
              wanted = best + low;
            }
          }
        }
      }
      if (leanHeld) lean = leanOwn;
      if (!leanSet) {
        lean = wanted;
        leanSet = true;
      } else lean += (wanted - lean) * (1 - Math.exp(-dt / SEATED.leanSeconds));
      // (with the arms straightened there is little length left over: a lean that is still
      // following goes at once as far as the hands need, so neither leaves its grip)
      if (
        straight > 0 &&
        lean < wanted &&
        (gripL !== null || gripR !== null) &&
        reachAt(spots, lean) > reachMost
      ) {
        let low = lean;
        let high = wanted;
        for (let i = 0; i < 8; i += 1) {
          const middle = (low + high) / 2;
          if (reachAt(spots, middle) <= reachMost) high = middle;
          else low = middle;
        }
        lean = high;
      }

      // A keep-out shape: the trunk, the neck and the head go no lower than where they touch
      // it. The back is held up from the lean it would have had, as far as needed and at
      // most to the least lean that lets the hands reach.
      const keep = spots.keepOut ?? null;
      heldUp = 0;
      keepNod = 0;
      keepMap = null;
      keepSides = null;
      keepField = null;
      keepLaidOn = keep?.laid === true;
      keepLimbsOn = keepLaidOn && keep?.laidLimbs === true;
      keepLimbPlan = keepLaidOn && keep?.laidLimbs !== false;
      keepGap = Number.NaN;
      leanOwn = lean;
      leanHeld = false;
      if (keep !== null && keep.map.columns > 1 && keep.map.rows > 1 && keep.map.step > 0) {
        keepMap = keep.map;
        const sides = keep.sides ?? null;
        if (sides !== null && sides.columns > 1 && sides.rows > 1 && sides.step > 0)
          keepSides = sides;
        const field = keep.field ?? null;
        if (
          field !== null &&
          field.columns > 1 &&
          field.rows > 1 &&
          field.layers > 1 &&
          field.step > 0 &&
          field.distances.length >= field.columns * field.rows * field.layers
        )
          keepField = field;
        keepAt.copy(keep.frame.position);
        keepBack.copy(keep.frame.quaternion).normalize().invert();
        const gap = keep.clearance ?? SEATED.keepClear;
        keepClear = Number.isFinite(gap) ? gap : SEATED.keepClear;
        keepPress = Math.min(keepClear, SEATED.keepPress);
        ballsFor(keep.body ?? null);
        headBaseFor(feel, bars, seatLean);
      }

      // What a reference pose and the feel add to the trunk is taken back, softly, as far
      // as a hand that holds its grip needs: it never reaches past `reachHeld` because of
      // them, nor further than it would without them. (The lean above was found with the
      // reference pose in the trunk, so this bites only where a grip is hard to reach.)
      if (keepMap !== null) {
        // (with a keep-out shape the take-back is worked out with the shape's hold: the shape is
        // tried against the trunk as it will be written)
        holdOff(spots, feel);
        heldUp = Math.max(0, leanOwn - lean);
        leanHeld = true;
      } else if (more) takeBack(spots, feel);

      // The trunk: the hips to the seat, each bone carried.
      hipsFor(seat, lean, hipsAt);
      for (let k = 0; k < trunk.length; k += 1) {
        const entry = trunk[k];
        carried(entry, lean, carry);
        put(entry.node, turned.copy(carry).multiply(nodes[entry.node].restQ));
      }
      const hipsNode = nodes[hips].bone;
      if (!wroteHips) {
        savedHips.copy(hipsNode.position);
        wroteHips = true;
      }
      if (hipsNode.parent !== null) {
        hipsNode.parent.updateWorldMatrix(true, false);
        hipsNode.position.copy(hipsNode.parent.worldToLocal(v.copy(hipsAt)));
      } else hipsNode.position.copy(hipsAt);

      // The head: where the seat goes, turned a little into the turn, level against the
      // seat's lean, tipped down only by what the neck cannot take.
      // (and, with a keep-out shape, tipped back up as far as keeps it off the shape)
      headBaseFor(feel, bars, seatLean);
      headFor(lean, headTurn);
      carryOf(chest, carryParent);
      for (let k = 0; k < neck.length; k += 1) {
        turned.slerpQuaternions(carryParent, headTurn, (k + 1) / (neck.length + 1));
        put(neck[k], q.copy(turned).multiply(nodes[neck[k]].restQ));
      }
      put(head, q.copy(headTurn).multiply(nodes[head].restQ));

      // Something laid over the pose (a move played from the seat) turns the trunk and the
      // head further here; the limbs below are solved from the trunk as it then stands.
      laidRaised = 0;
      laidKept = 1;
      laidBack = 0;
      laidTurn = false;
      if (over) layTrunk(spots, over, dt);
      else {
        aheadBack = 0;
        aheadRaise = 0;
      }

      // The arms: each hand held to its grip, the elbows down and out.
      for (let side = 0; side < 2; side += 1) {
        miss[side] = Number.NaN;
        if (spots.hands[side] === null) continue;
        const arm = arms[side];
        const hand = hands[side];
        const outward = side === 0 ? 1 : -1;
        v3.copy(up)
          .multiplyScalar(-1)
          .addScaledVector(left, 0.7 * outward)
          .addScaledVector(forward, -0.25);
        // (a reference pose raises or drops each elbow about the line from shoulder to wrist)
        if (ref === null) hold(arm, wristAt[side], v3);
        else
          hold(
            arm,
            wristAt[side],
            v3,
            outward * amountOf(side === 0 ? ref.elbowLeft : ref.elbowRight),
          );
        // (a keep-out shape: an elbow or a forearm inside it is raised outward until it is clear)
        let swivel = 0;
        if (keepMap !== null && bonesDeep(ARM + side, keepClear) > 0) {
          const asked = ref === null ? 0 : amountOf(side === 0 ? ref.elbowLeft : ref.elbowRight);
          bend.copy(v3);
          let low = 0;
          let high: number = SEATED.keepSwivel;
          hold(arm, wristAt[side], bend, outward * (asked + high));
          if (bonesDeep(ARM + side, keepClear) <= 0) {
            for (let i = 0; i < 7; i += 1) {
              const middle = (low + high) / 2;
              hold(arm, wristAt[side], bend, outward * (asked + middle));
              if (bonesDeep(ARM + side, keepClear) > 0) low = middle;
              else high = middle;
            }
            hold(arm, wristAt[side], bend, outward * (asked + high));
            swivel = high;
          } else swivel = holdLeastDeep(arm, side, bend, asked, outward);
        }
        // (while a move lays a turn on the trunk that swivel goes no further in a frame than the arm's own rate lets it)
        if (keepMap !== null)
          limitSwivel(
            arm,
            side,
            bend.copy(v3),
            ref === null ? 0 : amountOf(side === 0 ? ref.elbowLeft : ref.elbowRight),
            outward,
            swivel,
            dt,
          );
        if (hand.frame === null) {
          put(arm.end, q.copy(turned).multiply(nodes[arm.end].restQ));
        } else {
          put(arm.end, q.copy(handTurn[side]).multiply(nodes[arm.end].restQ));
          for (let k = 0; k < hand.fingers.length; k += 1)
            put(hand.fingers[k], q.copy(handTurn[side]).multiply(hand.curled[k]));
        }
        miss[side] = nodes[arm.end].bone.getWorldPosition(v).distanceTo(wristAt[side]);
      }

      // The legs: each foot flat on its rest, the toes forward, the knees forward and a little out.
      for (let side = 0; side < 2; side += 1) {
        miss[2 + side] = Number.NaN;
        const rest = spots.feet[side];
        if (rest === null) continue;
        const leg = legs[side];
        const foot = feet[side];
        const outward = side === 0 ? 1 : -1;
        q.copy(rest.quaternion).normalize();
        // (a reference pose turns the foot on its rest and lifts its heel: about the place
        // of the rest itself, so the sole stays on it)
        if (ref !== null)
          q.multiply(
            q2.setFromAxisAngle(Y, outward * amountOf(side === 0 ? ref.footLeft : ref.footRight)),
          ).multiply(q2.setFromAxisAngle(X, amountOf(side === 0 ? ref.heelLeft : ref.heelRight)));
        v.set(0, 0, 1).applyQuaternion(q);
        v2.set(0, 1, 0).applyQuaternion(q);
        // (a reference pose may bring the rest under the ball of the foot)
        let ahead = foot.ahead;
        if (ref !== null) {
          const onBall = side === 0 ? ref.ballLeft : ref.ballRight;
          if (onBall !== undefined && Number.isFinite(onBall) && onBall !== 0)
            ahead += (foot.ball - foot.ahead) * Math.min(1, Math.max(0, onBall / 100));
        }
        ankleAt[side]
          .copy(rest.position)
          .addScaledVector(v2, foot.ankle * size)
          .addScaledVector(v, -ahead * size);
        handTurn[side].copy(q).multiply(foot.frame);
        // (a reference pose may have the foot follow its shin: see below)
        let inLine = 0;
        let heel = 0;
        if (ref !== null) {
          const asked = side === 0 ? ref.ankleLeft : ref.ankleRight;
          if (asked !== undefined && Number.isFinite(asked) && asked > 0) {
            inLine = Math.min(1, asked / 100);
            heel = amountOf(side === 0 ? ref.heelLeft : ref.heelRight);
            footFlat.copy(q);
          }
        }
        kneeMiss[side] = Number.NaN;
        let knee = spots.knees?.[side] ?? null;
        // (a pose's own knee spot, in the seat's frame, in place of the seat's)
        const own = ref === null ? null : ((side === 0 ? ref.kneeLeft : ref.kneeRight) ?? null);
        if (own !== null) {
          poseKnee.position.set(own[0], own[1], own[2]).applyQuaternion(seatQ).add(seat.position);
          poseKnee.quaternion.copy(seatQ);
          knee = poseKnee;
        }
        let outBy = 0;
        for (let pass = 0; ; pass += 1) {
          bendLeg(side, knee, outBy);
          // (a keep-out shape's side: a leg that would be inside it is moved outward until it
          // lies against it)
          if (keepSides !== null && bonesDeep(LEG + side, keepPress) > 0) {
            let low = outBy;
            let high = Math.max(outBy, SEATED.keepKnee * stature * size);
            bendLeg(side, knee, high);
            if (bonesDeep(LEG + side, keepPress) <= 0) {
              for (let i = 0; i < 7; i += 1) {
                const middle = (low + high) / 2;
                bendLeg(side, knee, middle);
                if (bonesDeep(LEG + side, keepPress) > 0) low = middle;
                else high = middle;
              }
              outBy = high;
            }
            bendLeg(side, knee, outBy);
          }
          // A foot that follows its shin: seen from behind (along the rest's own forward),
          // the knee, the ankle and the bottom of the foot lie on one line. The foot's own
          // plane (its up and its toes) is the plane through the knee, the rest and the
          // rest's forward; in it the heel is raised as the pose says; the rest stays under the
          // same place of the foot. The ankle moves a little by it, so the leg is solved
          // again from where the ankle now is, a few times.
          if (inLine <= 0 || pass === 3) break;
          nodes[leg.lower].bone.getWorldPosition(along).sub(rest.position);
          tip.set(0, 0, 1).applyQuaternion(q2.copy(rest.quaternion).normalize());
          pole.crossVectors(along, tip);
          if (pole.lengthSq() < 1e-10) break;
          pole.normalize();
          mid.crossVectors(tip, pole);
          // (the heel's rise is what the pose says AGAINST THE REST'S OWN UP: a foot's plane that
          // leans, as the shin does seen from behind, would lay part of the rise sideways, so
          // the foot is turned further in its plane by as much as that takes)
          let rise = heel;
          if (heel > 0) {
            const upright = mid.dot(v.set(0, 1, 0).applyQuaternion(q2));
            if (upright > 0.05)
              rise = Math.asin(
                Math.min(
                  Math.sin(SEATED.heelMost),
                  Math.sin(Math.min(heel, Math.PI / 2)) / upright,
                ),
              );
          }
          v.copy(tip).multiplyScalar(Math.cos(rise)).addScaledVector(mid, -Math.sin(rise));
          v2.copy(mid).multiplyScalar(Math.cos(rise)).addScaledVector(tip, Math.sin(rise));
          q.setFromRotationMatrix(matrix.makeBasis(pole, v2, v));
          if (inLine < 1) {
            q.copy(q2.copy(footFlat).slerp(q, inLine));
            v.set(0, 0, 1).applyQuaternion(q);
            v2.set(0, 1, 0).applyQuaternion(q);
          }
          ankleAt[side]
            .copy(rest.position)
            .addScaledVector(v2, foot.ankle * size)
            .addScaledVector(v, -ahead * size);
          handTurn[side].copy(q).multiply(foot.frame);
        }
        put(leg.end, q.copy(handTurn[side]).multiply(nodes[leg.end].restQ));
        miss[2 + side] = nodes[leg.end].bone.getWorldPosition(v).distanceTo(ankleAt[side]);
      }

      // ... and what is laid over the pose may take a limb off its spot: the frame's last writing.
      laidLimb = 0;
      if (over && keepMap !== null) {
        // With a keep-out shape: how near each limb is on its own spot, before the overlay drives it.
        const known = keepLaidOn ? over.ahead : undefined;
        const driven =
          keepLimbsOn && known === undefined && (over.acting >= 0 || (over.also ?? -1) >= 0);
        if (driven)
          for (let which = 0; which < 4; which += 1)
            limbAlone[which] = -bonesDeep((which < 2 ? ARM : LEG) + (which & 1), keepClear);
        // (a limb the overlay still brings back: the gap it has on its own spot, as the pose solved it)
        const backs = known?.settles !== undefined && known.nudgeBack !== undefined && keepLimbPlan;
        if (backs && known.settles !== undefined)
          for (let which = 0; which < 4; which += 1)
            backAlone[which] = known.settles(which) ? limbGap(which) : Number.NaN;
        over.limbs(dt, spots);
        // (the turns it wrote on the limbs are read back, so that a limb it has driven is
        // measured where it now is, not where the pose had left it)
        rereadLimbs();
        // A limb it has driven is kept out of the shape; a limb it has not is left as the pose solved it.
        for (let which = 0; which < 4; which += 1)
          if (driven && (which === over.acting || which === over.also)) keepLimb(which);
          else limbWay[which] = 0;
        // The net under a plan's limb: where a ball of a limb the take drives is truly inside
        // the shape on this drawn frame, its hand or foot is moved a little further along the
        // shortest way out there (the overlay lets that go again when it is no longer needed).
        if (known?.nudge !== undefined && keepLimbPlan) {
          let acted = false;
          for (let slot = 0; slot < 2; slot += 1) {
            const which = slot === 0 ? over.acting : (over.also ?? -1);
            if (!(which >= 0 && which < 4) || !limbPlanned[slot]) continue;
            if (known.serial !== planSerial) continue;
            let gap = limbGap(which);
            for (let step = 0; step < 4 && gap < 0; step += 1) {
              giveWorld.copy(wayOut(limbPoint, wayV)).multiplyScalar(-gap * 1.3 + 0.003);
              giveSeat.copy(giveWorld).applyQuaternion(q.copy(seatQ).invert());
              if (!known.nudge(slot, giveSeat)) break;
              acted = true;
              rereadLimbs();
              gap = limbGap(which);
            }
          }
          if (acted) laidNet += 1;
        }
        // A limb the overlay has let go of and still brings back (a held pose let go of, a
        // move replaced) is in no plan: where a ball of it is inside the shape on this drawn
        // frame, its hand or foot is moved along the shortest way out in the same way. It
        // begins to give way before it touches (within `SEATED.backSoft` of the shape, by a
        // share of what is missing each frame), so it meets the shape softly on its way.
        if (backs && known.settles !== undefined && known.nudgeBack !== undefined) {
          let acted = false;
          const softest = (SEATED.backSoft * stature * size) / 1.7;
          const share = 1 - Math.exp(-Math.max(0, dt) / SEATED.backTime);
          for (let which = 0; which < 4; which += 1) {
            // (never more room than the limb has on its own spot: on its spot nothing is asked of it)
            const alone = backAlone[which];
            if (!known.settles(which) || Number.isNaN(alone)) continue;
            const soft = Math.min(softest, alone);
            const hard = Math.min(0, alone);
            // (a ball on the bone above the elbow or knee: that joint is moved, the hand or foot stays)
            const top = (which < 2 ? arms : legs)[which & 1].upper;
            let gap = limbGap(which);
            if (gap >= hard && gap < soft - 1e-6 && share > 0) {
              giveWorld.copy(wayOut(limbPoint, wayV)).multiplyScalar((soft - gap) * share);
              giveSeat.copy(giveWorld).applyQuaternion(q.copy(seatQ).invert());
              if (known.nudgeBack(which, giveSeat, limbBall === top)) {
                rereadLimbs();
                gap = limbGap(which);
              }
            }
            for (let step = 0; step < 6 && gap < hard - 1e-6; step += 1) {
              giveWorld
                .copy(wayOut(limbPoint, wayV))
                .multiplyScalar((hard - gap) * 1.3 + (hard < 0 ? 0 : 0.003));
              giveSeat.copy(giveWorld).applyQuaternion(q.copy(seatQ).invert());
              if (!known.nudgeBack(which, giveSeat, limbBall === top)) break;
              acted = true;
              rereadLimbs();
              gap = limbGap(which);
            }
          }
          if (acted) laidNet += 1;
        }
      } else if (over) over.limbs(dt, spots);

      // (with a keep-out shape: the smallest gap left, as the bones now stand)
      if (keepMap !== null) keepGap = keepField !== null ? bonesFar() : -bonesDeep(-1, 0);
    },

    restore() {
      for (let k = 0; k < nodes.length; k += 1) {
        const node = nodes[k];
        if (!node.wrote) continue;
        node.bone.quaternion.copy(node.saved);
        node.wrote = false;
      }
      if (wroteHips) {
        nodes[hips].bone.position.copy(savedHips);
        wroteHips = false;
      }
    },
  };
}
