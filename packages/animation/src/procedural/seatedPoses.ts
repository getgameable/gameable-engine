/**
 * seatedPoses: several poses of one seated rider on one machine (running straight, in a
 * turn to each side), mixed by what the machine does, and the same pose to the other side.
 *
 * A pose is a {@link SeatedReference}. The seated pose ({@link createSeatedPose}) is given
 * the poses (`SeatedSpots.poses`) and mixes them each frame by the machine's lean.
 */
import type { SeatedAmount, SeatedReference } from './seatedReference';

/**
 * The amounts that go FIRST when a rider moves from one pose to another ({@link SeatedPoses}):
 * the hips and the head. A rider sets the hips and looks into a turn before the machine is
 * fully leaned.
 */
export const SEATED_REFERENCE_FIRST: readonly SeatedAmount[] = Object.freeze([
  'hipsTurn',
  'hipsTilt',
  'hipsBack',
  'hipsSide',
  'hipsDown',
  'headTurn',
  'headTilt',
  'headNod',
] as const);

/**
 * Several poses of one rider on one machine, blended by what the machine does
 * (`SeatedSpots.poses`): the pose on a machine that runs straight, and the pose in a turn to
 * each side, in full once the machine leans `leanFull`. Between, every amount is mixed
 * (`mixSeatedReferences`); the hips and the head ({@link SEATED_REFERENCE_FIRST}) are in full
 * at `firstShare` of that lean already, so they go into the turn before the rest of the body.
 */
export interface SeatedPoses {
  /** The pose on a machine that stands upright and runs straight. */
  straight: Readonly<SeatedReference>;
  /**
   * The pose standing still and slow: upright and easy. With one given, `straight` is the
   * pose at speed (a tuck), and the two are mixed by the machine's speed read off the seat's
   * own path: `upright` in full at `speedUpright` and under, `straight` in full from
   * `speedTuck`, smoothly between (with the two left out: a fifth of the way down at
   * 30 km/h, six tenths at 60, nine tenths at 90). The turns' poses are laid on top as their difference from `straight`: in
   * full at speed, `turnSlow` of it when slow. Left out: `straight` at any speed.
   */
  upright?: Readonly<SeatedReference> | null;
  /** The speed at and under which the upright pose is in full, m/s. Left out: 0 (standing still). */
  speedUpright?: number;
  /** The speed from which the pose at speed is in full, m/s. Left out: 30. */
  speedTuck?: number;
  /** The share of a turn's pose laid on a rider who is going slowly (all of it at speed). Left out: 0.4. */
  turnSlow?: number;
  /**
   * The pose under braking: sitting up, slid forward against the tank, the arms braced.
   * With one given the rider goes to it as the machine brakes, whatever its speed (the
   * braking is read off the seat's own path): not at all under `brakeFrom`, in full from
   * `brakeFull`. A turn's pose stays laid on top. With the feel a spring of its own follows
   * the braking (the rider comes up at once, passes the pose a little and settles), and
   * the feel's own fold forward under braking is taken out by as much. Left out: nothing.
   */
  brake?: Readonly<SeatedReference> | null;
  /** The braking under which the braking pose is not used at all, m/s2. Left out: 1.5. */
  brakeFrom?: number;
  /** The braking from which the braking pose is in full, m/s2. Left out: 6. */
  brakeFull?: number;
  /** The pose in a turn to the rider's left (the machine leaned to its left). Left out: the straight pose. */
  left?: Readonly<SeatedReference> | null;
  /** The pose in a turn to the rider's right. Left out: the straight pose. */
  right?: Readonly<SeatedReference> | null;
  /** The machine's lean at which a turn's pose is in full, degrees. Left out: 35. */
  leanFull?: number;
  /** The share of `leanFull` at which the hips and the head are in the turn's pose in full. Left out: 0.6. */
  firstShare?: number;
  /**
   * Seconds the hips and the head run ahead of a lean that is growing, with the feel on
   * (they follow the lean as it will be this much later). Left out: 0.15.
   */
  lead?: number;
}

const MIRRORED: readonly (readonly [SeatedAmount, SeatedAmount])[] = [
  ['shoulderLeft', 'shoulderRight'],
  ['elbowLeft', 'elbowRight'],
  ['wristLeft', 'wristRight'],
  ['footLeft', 'footRight'],
  ['heelLeft', 'heelRight'],
  ['ballLeft', 'ballRight'],
  ['ankleLeft', 'ankleRight'],
];
const TURNED: readonly SeatedAmount[] = [
  'hipsTurn',
  'hipsTilt',
  'chestTurn',
  'chestTilt',
  'headTurn',
  'headTilt',
  'hipsSide',
];
const SAME: readonly SeatedAmount[] = [
  'lean',
  'backRound',
  'headNod',
  'hipsBack',
  'hipsDown',
  'armsStraight',
];

/**
 * The same pose to the other side: a turn to the left written once gives the turn to the
 * right (every left amount becomes the right one, every turn and tilt changes its sign, each
 * knee's place crosses the saddle's middle). A start for the other side's record, which a
 * person then makes its own: a rider is not the same on both sides.
 *
 * @param pose The pose.
 * @returns A new record: the pose mirrored.
 *
 * @example
 * ```ts
 * import { mirrorSeatedReference } from 'gameable/animation';
 *
 * const right = { ...mirrorSeatedReference(left), headTilt: 4 };
 * ```
 */
export function mirrorSeatedReference(pose: Readonly<SeatedReference>): SeatedReference {
  const out: SeatedReference = {};
  for (const [a, b] of MIRRORED) {
    if (pose[b] !== undefined) out[a] = pose[b];
    if (pose[a] !== undefined) out[b] = pose[a];
  }
  for (const key of TURNED) {
    const value = pose[key];
    if (value !== undefined) out[key] = -value + 0;
  }
  for (const key of SAME) if (pose[key] !== undefined) out[key] = pose[key];
  if (pose.kneeRight) out.kneeLeft = [-pose.kneeRight[0] + 0, pose.kneeRight[1], pose.kneeRight[2]];
  if (pose.kneeLeft) out.kneeRight = [-pose.kneeLeft[0] + 0, pose.kneeLeft[1], pose.kneeLeft[2]];
  return out;
}

const ALL_AMOUNTS: readonly SeatedAmount[] = [...MIRRORED.flat(), ...TURNED, ...SAME];
const FIRST = new Set<SeatedAmount>(SEATED_REFERENCE_FIRST);
/** The knees' places a mix writes, kept by the record written (never a caller's own array). */
const MIXED_KNEES = new WeakMap<
  SeatedReference,
  { kneeLeft: [number, number, number]; kneeRight: [number, number, number] }
>();

/**
 * Mix two poses into one: every amount goes `share` of the way from the first pose to the
 * second, the hips and the head ({@link SEATED_REFERENCE_FIRST}) `firstShare` of the way to
 * `firstTo` (they may be further on, or on their way to another pose). An amount a pose
 * leaves out counts as 0. A knee's place is mixed when both poses state it; where only one
 * does, the first pose's stands (its place, or none), so that nothing jumps: state a knee in
 * every pose of a set, or in none.
 *
 * @param from The first pose.
 * @param to The second pose, for everything but the hips and the head.
 * @param share How far toward `to`: 0 the first pose, 1 the second (a spring may carry it a little past).
 * @param firstTo The second pose for the hips and the head.
 * @param firstShare How far the hips and the head are toward `firstTo`.
 * @param out Written (every numeric amount, and both knees); a scratch record to keep.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { mixSeatedReferences } from 'gameable/animation';
 *
 * const pose = mixSeatedReferences(straight, turnLeft, 0.4, turnLeft, 0.7, {});
 * ```
 */
export function mixSeatedReferences(
  from: Readonly<SeatedReference>,
  to: Readonly<SeatedReference>,
  share: number,
  firstTo: Readonly<SeatedReference>,
  firstShare: number,
  out: SeatedReference,
): SeatedReference {
  for (const key of ALL_AMOUNTS) {
    const a = from[key] ?? 0;
    out[key] = FIRST.has(key)
      ? a + ((firstTo[key] ?? 0) - a) * firstShare
      : a + ((to[key] ?? 0) - a) * share;
  }
  for (const key of ['kneeLeft', 'kneeRight'] as const) {
    const a = from[key] ?? null;
    const b = to[key] ?? null;
    if (a === null || b === null) {
      out[key] = a;
      continue;
    }
    let own = MIXED_KNEES.get(out);
    if (own === undefined) {
      own = { kneeLeft: [0, 0, 0], kneeRight: [0, 0, 0] };
      MIXED_KNEES.set(out, own);
    }
    const mixed = own[key];
    for (let k = 0; k < 3; k += 1) mixed[k] = a[k] + (b[k] - a[k]) * share;
    out[key] = mixed;
  }
  return out;
}

/** What {@link SeatedPoses} takes for what it leaves out. */
export const SEATED_POSES = Object.freeze({
  /** The machine's lean at which a turn's pose is in full, degrees. */
  leanFull: 35,
  /** The share of that lean at which the hips and the head are in the turn's pose in full. */
  firstShare: 0.6,
  /** Seconds the hips and the head run ahead of a lean that is growing, with the feel on. */
  lead: 0.15,
  /** The speeds at which the upright pose and the pose at speed are in full, m/s. */
  speedUpright: 0,
  speedTuck: 30,
  /** The share of a turn's pose laid on a rider who is going slowly. */
  turnSlow: 0.4,
  /** With the feel: the body's follow of the speed (down as it rises, up as it falls): hertz, and damping. */
  speedHz: 0.85,
  speedDamping: 0.85,
  /** The braking under which the braking pose is not used, and from which it is in full, m/s2. */
  brakeFrom: 1.5,
  brakeFull: 6,
  /**
   * With an upright pose and the feel: the share of a steady drive's throw back that the
   * rider takes up (leans against), and the seconds in which half of it is taken up.
   */
  driveTaken: 0.8,
  driveSeconds: 0.35,
});

const KNEES = ['kneeLeft', 'kneeRight'] as const;

/**
 * The one pose a rider is in, out of the poses of a set ({@link SeatedPoses}): the upright
 * pose and the pose at speed mixed by `speed`, and a turn's pose laid on top as its
 * difference from the pose at speed (`turnSlow` of it when slow, all of it at speed), the
 * hips and the head ({@link SEATED_REFERENCE_FIRST}) by a share of their own. Under braking
 * the pose without the turn goes `brake` of the way to the set's braking pose first.
 *
 * @param poses The set.
 * @param speed How far from the upright pose to the pose at speed, 0 to 1 (with no upright
 *   pose it changes nothing).
 * @param turn How far into a turn's pose: toward the left turn's when positive, the right
 *   turn's when negative.
 * @param first The same for the hips and the head.
 * @param out Written (every numeric amount, and both knees); a scratch record to keep.
 * @param brake How far toward the braking pose, 0 to 1 (a spring may carry it a little
 *   past either end); with no braking pose it changes nothing. Left out: 0.
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { mixSeatedPoses } from 'gameable/animation';
 *
 * const pose = mixSeatedPoses({ upright, straight, left, right }, 0.5, 0.3, 0.6, {});
 * ```
 */
export function mixSeatedPoses(
  poses: Readonly<SeatedPoses>,
  speed: number,
  turn: number,
  first: number,
  out: SeatedReference,
  brake = 0,
): SeatedReference {
  const at = poses.straight;
  const slow = poses.upright ?? null;
  const hard = brake !== 0 ? (poses.brake ?? null) : null;
  const to = (turn > 0 ? poses.left : poses.right) ?? at;
  const firstTo = (first > 0 ? poses.left : poses.right) ?? at;
  let much = 1;
  if (slow !== null) {
    const least = Math.min(1, Math.max(0, poses.turnSlow ?? SEATED_POSES.turnSlow));
    much = least + (1 - least) * speed;
  }
  const share = Math.abs(turn) * much;
  const firstShare = Math.abs(first) * much;
  for (const key of ALL_AMOUNTS) {
    const a = at[key] ?? 0;
    let value = FIRST.has(key)
      ? a + ((firstTo[key] ?? 0) - a) * firstShare
      : a + ((to[key] ?? 0) - a) * share;
    const rise = slow === null ? 0 : ((slow[key] ?? 0) - a) * (1 - speed);
    if (slow !== null) value += rise;
    // (under braking: the pose without the turn goes toward the braking pose)
    if (hard !== null) value += ((hard[key] ?? 0) - (a + rise)) * brake;
    out[key] = value;
  }
  let own = MIXED_KNEES.get(out);
  if (own === undefined) {
    own = { kneeLeft: [0, 0, 0], kneeRight: [0, 0, 0] };
    MIXED_KNEES.set(out, own);
  }
  for (const key of KNEES) {
    const a = at[key] ?? null;
    if (a === null) {
      out[key] = null;
      continue;
    }
    const b = to[key] ?? a;
    const c = slow === null ? a : (slow[key] ?? a);
    const d = hard === null ? null : (hard[key] ?? null);
    const mixed = own[key];
    for (let k = 0; k < 3; k += 1) {
      const rise = (c[k] - a[k]) * (1 - speed);
      mixed[k] = a[k] + (b[k] - a[k]) * share + rise;
      if (d !== null) mixed[k] += (d[k] - (a[k] + rise)) * brake;
    }
    out[key] = mixed;
  }
  return out;
}
