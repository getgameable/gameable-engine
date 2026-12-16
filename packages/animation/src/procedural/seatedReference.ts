/**
 * seatedReference — the reference pose a seated character follows where its seat leaves it
 * free, and the reading of one off a frame of a performed take.
 *
 * The seated pose ({@link createSeatedPose}) pins the hips to the seat, the hands to their
 * grips and the feet to their rests. Everything else it decides by itself, the same on both
 * sides. A {@link SeatedReference} says how THIS rider sits on THIS machine instead: a small
 * record of named amounts in degrees (the hips turned and tilted on the seat, the chest
 * turned and leaned to a side, one shoulder forward, each elbow raised or dropped, each
 * wrist's set, the head turned and tilted, each foot turned on its rest). The pinned things
 * stay pinned. A record is one whole pose and is never mirrored: its left and right amounts
 * are written apart.
 *
 * Two sources give the same record:
 *
 * - a person writes one (every amount is optional; left out it is 0);
 * - {@link readSeatedReference} measures one off a frame of a performed take (a rider
 *   settling on a machine), on the character's own skeleton. Only angles are read, so the
 *   performer's machine need not be the game's, nor the performer's size the character's.
 */
import { Euler, Matrix4, Quaternion, Vector3, type Object3D } from 'three/webgpu';

import type { MotionData } from '../motion/motionData';

import { SEATED, seatedJointsFor, type SeatedJointNames } from './seated';

const DEG = Math.PI / 180;

/**
 * How one rider sits on one machine, where the seat leaves the body free: amounts in
 * DEGREES, each optional (left out: 0), each held within 60. "Left" and "right" are the
 * rider's own. Turns and tilts are measured against the seat (its forward and its up), so a
 * record holds on any machine and at any size of the rider.
 */
export interface SeatedReference {
  /** The pelvis turned on the seat about the seat's up; to the left is positive. The middle of the hip joints stays over the seat. */
  hipsTurn?: number;
  /** The pelvis tilted on the seat: the left hip lower is positive (the weight on the left). */
  hipsTilt?: number;
  /** The chest turned against the seat about its up; to the left is positive. The spine between takes it bone by bone. Less `hipsTurn` it is the trunk's twist. */
  chestTurn?: number;
  /** The chest leaned to a side against the seat: the left shoulder lower is positive. */
  chestTilt?: number;
  /**
   * The back leaned further forward than the least that lets both hands reach their grips:
   * the trunk comes forward and down and the elbows bend more. Only forward (0 or more),
   * and only as far as the hands still reach as well as they did. Not read off a take: the
   * machine's own grips decide the lean.
   */
  lean?: number;
  /** The back rounded: the chest pitched further forward than the hips' lean alone gives it, the spine between taking it bone by bone (a hollow back is negative). The head stays up from it. */
  backRound?: number;
  /** The left shoulder brought forward (back is negative). */
  shoulderLeft?: number;
  /** The right shoulder brought forward (back is negative). */
  shoulderRight?: number;
  /** The left elbow raised outward about the line from the shoulder to the wrist (dropped inward is negative). */
  elbowLeft?: number;
  /** The right elbow raised outward (dropped inward is negative). */
  elbowRight?: number;
  /** The left hand dropped further over its grip than the pose's own set (raised is negative). The bar stays in the palm. */
  wristLeft?: number;
  /** The right hand dropped further over its grip (raised is negative). */
  wristRight?: number;
  /** The head turned about its up; to the left is positive. */
  headTurn?: number;
  /** The head tilted to a side: the left ear lower is positive. */
  headTilt?: number;
  /** The head nodded: the chin lower is positive. */
  headNod?: number;
  /** The left foot's toes turned outward on its rest (inward is negative). The sole stays on the rest. */
  footLeft?: number;
  /** The right foot's toes turned outward (inward is negative). */
  footRight?: number;
  /** The left heel raised off level, the ball of the foot on the rest (lowered is negative). */
  heelLeft?: number;
  /** The right heel raised off level (lowered is negative). */
  heelRight?: number;
  /**
   * The hips moved BACK along the saddle from the seat spot (forward is negative), in
   * HUNDREDTHS of the rider's own height (the head joint over the ankles, at the rider's
   * size), so the same record holds for a rider of any size. The back then leans further to
   * reach the grips. Held within 60.
   */
  hipsBack?: number;
  /** The hips moved off the saddle's middle to the rider's left (to the right is negative), hundredths of the rider's height. */
  hipsSide?: number;
  /** The hips lowered toward the saddle (raised is negative), hundredths of the rider's height. */
  hipsDown?: number;
  /**
   * Where the left foot rest lies under the foot: 0 where the pose has it (six tenths of the
   * way from under the ankle to the ball), 100 under the ball of the foot itself. With
   * `heelLeft` the foot then stands on its ball, the heel up. From 0 to 100.
   */
  ballLeft?: number;
  /** Where the right foot rest lies under the foot: 0 where the pose has it, 100 under the ball. */
  ballRight?: number;
  /**
   * How far the left foot follows its shin, 0 to 100. At 0 the foot lies as its rest lies
   * (level across, the toes where `footLeft` turns them). At 100 the foot is in line with
   * the lower leg as seen from behind: the knee, the ankle and the bottom of the foot on one
   * straight line, the foot's sideways tilt taken from the shin and its toes straight ahead
   * (`footLeft` is then not used); the heel's rise is kept and the rest stays under the
   * same place of the foot.
   */
  ankleLeft?: number;
  /** How far the right foot follows its shin, 0 to 100. */
  ankleRight?: number;
  /**
   * How far the arms are straightened, 0 to 100. At 0 the reach to a grip uses nine tenths
   * of an arm's length (the elbows well bent). At 100 it uses nearly all of it (the elbow of
   * the arm that reaches furthest about 8 degrees off straight): the arms braced. The back's
   * lean is the least that lets both hands reach, so straighter arms sit the rider more
   * upright; how upright is decided by where the machine's grips are and by the rider's own
   * arms. The hands stay on their grips.
   */
  armsStraight?: number;
  /**
   * Where the left knee rests in THIS pose, in the seat's own frame (metres from the seat
   * spot: +x the rider's left, +y up, +z forward): closed on the tank in one pose, out and
   * down in another. It is a knee spot (`SeatedSpots.knees`) that belongs to the pose and is
   * used in place of the seat's own. Left out or null: the seat's own knee spot, if any.
   */
  kneeLeft?: readonly [number, number, number] | null;
  /** Where the right knee rests in this pose, in the seat's own frame, metres. */
  kneeRight?: readonly [number, number, number] | null;
}

/** The names of a {@link SeatedReference}'s amounts that are numbers. */
export type SeatedAmount = Exclude<keyof SeatedReference, 'kneeLeft' | 'kneeRight'>;

/** The names of a {@link SeatedReference}'s angles (degrees), in the order a reader prints them. */
export const SEATED_REFERENCE_KEYS: readonly SeatedAmount[] = Object.freeze([
  'hipsTurn',
  'hipsTilt',
  'chestTurn',
  'chestTilt',
  'lean',
  'backRound',
  'shoulderLeft',
  'shoulderRight',
  'elbowLeft',
  'elbowRight',
  'wristLeft',
  'wristRight',
  'headTurn',
  'headTilt',
  'headNod',
  'footLeft',
  'footRight',
  'heelLeft',
  'heelRight',
] as const);

/** The most any amount of a {@link SeatedReference} is taken as, degrees either way. */
export const SEATED_REFERENCE_MOST = 60;

/**
 * The names of a {@link SeatedReference}'s amounts that are not angles: where the hips are on
 * the saddle (hundredths of the rider's height), where each rest lies under its foot, how
 * far each foot follows its shin and how far the arms are straightened (0 to 100).
 */
export const SEATED_REFERENCE_PLACES: readonly SeatedAmount[] = Object.freeze([
  'hipsBack',
  'hipsSide',
  'hipsDown',
  'ballLeft',
  'ballRight',
  'ankleLeft',
  'ankleRight',
  'armsStraight',
] as const);

/** What {@link readSeatedReference} reads a pose from. */
export interface SeatedReferenceFrame {
  /** The rig root, the bones under it AT REST (the character's own skeleton). */
  root: Object3D;
  /** The joints, by this rig's names; left out, found by `seatedJointsFor`. */
  joints?: SeatedJointNames;
  /**
   * A joint's turn against its parent on the frame read, by bone name (the hips': against
   * the take's own world), or null for a joint the take does not move (it stays at rest).
   *
   * @param name The bone's name.
   * @param out Written.
   * @returns `out`, or null.
   */
  rotation(name: string, out: Quaternion): Quaternion | null;
  /**
   * Which way the performer's seat faces in the take's world, degrees about up from +z (to
   * the left is positive). Left out, it is read off the performer: the level line from the
   * middle of the two ankles to the middle of the two wrists, which the machine holds.
   */
  facingDeg?: number;
}

/**
 * Read a reference pose off one frame of a performed take, on the character's own skeleton:
 * the same record a person would write. The take's joints are laid on the rig's own
 * lengths, and every amount is measured as an angle against the performer's seat.
 *
 * What is NOT read: where the hands, the feet and the hips are (the game's machine says
 * that), how far the back leans forward (the reach to the grips decides it), the fingers.
 *
 * @param frame The rig, and the frame's turns by bone name.
 * @returns The record, each amount rounded to a tenth of a degree, or null for a rig
 *   without the joints (a head by itself).
 *
 * @example
 * ```ts
 * import { readSeatedReference } from 'gameable/animation';
 *
 * const pose = readSeatedReference({ root: rig, rotation: (name, out) => turns.get(name) ?? null });
 * console.log(pose?.chestTurn, pose?.headTilt); // degrees
 * ```
 */
export function readSeatedReference(frame: SeatedReferenceFrame): SeatedReference | null {
  const { root } = frame;
  const names = frame.joints ?? seatedJointsFor(root);
  if (names === null) return null;
  const find = (name: string): Object3D | null => root.getObjectByName(name) ?? null;
  const hips = find(names.hips);
  const head = find(names.head);
  if (hips === null || head === null) return null;

  // Every bone from the hips down: at rest and on the frame, turns and places, in a world
  // whose origin is the hips joint (nothing above the hips is read).
  interface Read {
    restQ: Quaternion;
    restP: Vector3;
    q: Quaternion;
    p: Vector3;
  }
  const read = new Map<Object3D, Read>();
  const scratch = new Quaternion();
  const visit = (bone: Object3D, above: Read | null): void => {
    const turn = frame.rotation(bone.name, scratch);
    const local = turn === null ? bone.quaternion : turn;
    const entry: Read =
      above === null
        ? {
            restQ: bone.quaternion.clone(),
            restP: new Vector3(),
            q: local.clone().normalize(),
            p: new Vector3(),
          }
        : {
            restQ: above.restQ.clone().multiply(bone.quaternion),
            restP: bone.position.clone().applyQuaternion(above.restQ).add(above.restP),
            q: above.q.clone().multiply(local).normalize(),
            p: bone.position.clone().applyQuaternion(above.q).add(above.p),
          };
    read.set(bone, entry);
    for (const child of bone.children) visit(child, entry);
  };
  visit(hips, null);
  const of = (name: string | undefined): Read | null => {
    const bone = name === undefined ? null : find(name);
    return bone === null ? null : (read.get(bone) ?? null);
  };
  const limb = (limbNames: { upper: string; lower: string; end: string }) => ({
    upper: of(limbNames.upper),
    lower: of(limbNames.lower),
    end: of(limbNames.end),
  });
  const arms = [limb(names.arms[0]), limb(names.arms[1])];
  const legs = [limb(names.legs[0]), limb(names.legs[1])];
  for (const each of [...arms, ...legs])
    if (each.upper === null || each.lower === null || each.end === null) return null;
  const hipsRead = read.get(hips);
  const headRead = read.get(head);
  if (hipsRead === undefined || headRead === undefined) return null;

  const matrix = new Matrix4();
  const Y = new Vector3(0, 1, 0);
  /**
   * What squares a line of the rest pose across the seat (as the seated pose squares it).
   *
   * @param left The line's left end at rest.
   * @param right Its right end.
   * @returns The turn.
   */
  const squareOf = (left: Vector3, right: Vector3): Quaternion => {
    const x = new Vector3().subVectors(left, right);
    if (x.lengthSq() < 1e-10) return new Quaternion();
    x.normalize();
    const y = new Vector3(0, 1, 0).addScaledVector(x, -x.y);
    if (y.lengthSq() < 1e-6) return new Quaternion();
    y.normalize();
    const z = new Vector3().crossVectors(x, y);
    return new Quaternion().setFromRotationMatrix(matrix.makeBasis(x, y, z)).invert();
  };
  /**
   * How a bone carries a direction of the rest pose on the frame read.
   *
   * @param entry The bone as read.
   * @returns The turn.
   */
  const carryOf = (entry: Read): Quaternion =>
    entry.q.clone().multiply(entry.restQ.clone().invert());
  const upperL = arms[0].upper as Read;
  const upperR = arms[1].upper as Read;
  const squareHips = squareOf((legs[0].upper as Read).restP, (legs[1].upper as Read).restP);
  const squareChest = squareOf(upperL.restP, upperR.restP);

  // The performer's seat: its forward is stated, or read off the feet and the hands.
  const seat = new Quaternion();
  if (frame.facingDeg !== undefined && Number.isFinite(frame.facingDeg)) {
    seat.setFromAxisAngle(Y, frame.facingDeg * DEG);
  } else {
    const feet = new Vector3().addVectors((legs[0].end as Read).p, (legs[1].end as Read).p);
    const wrists = new Vector3().addVectors((arms[0].end as Read).p, (arms[1].end as Read).p);
    const way = wrists.sub(feet);
    way.y = 0;
    if (way.lengthSq() > 1e-8) seat.setFromAxisAngle(Y, Math.atan2(way.x, way.z));
  }
  const seatBack = seat.clone().invert();
  const left = new Vector3(1, 0, 0).applyQuaternion(seat);
  const forward = new Vector3(0, 0, 1).applyQuaternion(seat);

  const euler = new Euler();
  /**
   * A turn as the seated pose composes one: about up, then about forward, then about left.
   *
   * @param turn The turn.
   * @returns Its three angles.
   */
  const split = (turn: Quaternion): Euler => euler.setFromQuaternion(turn.normalize(), 'YZX');
  const tenth = (radians: number): number => {
    const most = SEATED_REFERENCE_MOST;
    const degrees = Math.round((radians / DEG) * 10) / 10;
    return Math.min(most, Math.max(-most, degrees)) + 0; // (never -0)
  };
  const out: SeatedReference = {};

  // ---- the hips and the chest against the seat
  let e = split(seatBack.clone().multiply(carryOf(hipsRead)).multiply(squareHips.clone().invert()));
  out.hipsTurn = tenth(e.y);
  out.hipsTilt = tenth(-e.z);
  // The chest is the last spine bone the rig has.
  let chest: Read = hipsRead;
  for (const name of names.spine) chest = of(name) ?? chest;
  const chestCarry = carryOf(chest);
  const unsquare = squareChest.clone().invert();
  e = split(seatBack.clone().multiply(chestCarry).multiply(unsquare));
  out.chestTurn = tenth(e.y);
  out.chestTilt = tenth(-e.z);
  // The back's rounding: the chest's pitch over what the hips' own pitch gives it in the pose.
  const hipsPitch = split(
    seatBack.clone().multiply(carryOf(hipsRead)).multiply(squareHips.clone().invert()),
  ).x;
  out.backRound = tenth(
    split(seatBack.clone().multiply(chestCarry).multiply(unsquare)).x -
      hipsPitch / SEATED.hipsShare,
  );

  // ---- each shoulder: the bone that carries the arm, against the chest
  const chestBack = chestCarry.clone().invert();
  for (let side = 0; side < 2; side += 1) {
    const upper = find(names.arms[side].upper);
    const collar = upper?.parent ? (read.get(upper.parent) ?? null) : null;
    let angle = 0;
    if (collar !== null && collar !== chest) {
      e = split(
        squareChest.clone().multiply(chestBack).multiply(carryOf(collar)).multiply(unsquare),
      );
      angle = side === 0 ? -e.y : e.y;
    }
    out[side === 0 ? 'shoulderLeft' : 'shoulderRight'] = tenth(angle);
  }

  // ---- each elbow: about the line from the shoulder to the wrist, from where the pose puts it
  const along = new Vector3();
  const own = new Vector3();
  const theirs = new Vector3();
  const cross = new Vector3();
  for (let side = 0; side < 2; side += 1) {
    const arm = arms[side];
    const shoulder = (arm.upper as Read).p;
    along.subVectors((arm.end as Read).p, shoulder);
    let angle = 0;
    if (along.lengthSq() > 1e-10) {
      along.normalize();
      own
        .copy(Y)
        .multiplyScalar(-1)
        .addScaledVector(left, side === 0 ? 0.7 : -0.7)
        .addScaledVector(forward, -0.25);
      own.addScaledVector(along, -own.dot(along));
      theirs.subVectors((arm.lower as Read).p, shoulder);
      theirs.addScaledVector(along, -theirs.dot(along));
      if (own.lengthSq() > 1e-8 && theirs.lengthSq() > 1e-8) {
        own.normalize();
        theirs.normalize();
        angle = Math.atan2(along.dot(cross.crossVectors(own, theirs)), own.dot(theirs));
        if (side === 1) angle = -angle;
      }
    }
    out[side === 0 ? 'elbowLeft' : 'elbowRight'] = tenth(angle);
  }

  // ---- each wrist: how far the knuckles point below level, over the pose's own drop
  for (let side = 0; side < 2; side += 1) {
    const wrist = arms[side].end as Read;
    const knuckle = of(names.knuckles?.[side].middle);
    let angle = 0;
    if (knuckle !== null) {
      own.subVectors(knuckle.restP, wrist.restP);
      if (own.lengthSq() > 1e-10) {
        own.normalize().applyQuaternion(carryOf(wrist));
        angle = Math.asin(Math.min(1, Math.max(-1, -own.y))) - SEATED.wristDrop;
      }
    }
    out[side === 0 ? 'wristLeft' : 'wristRight'] = tenth(angle);
  }

  // ---- the head against the seat
  e = split(seatBack.clone().multiply(carryOf(headRead)));
  out.headTurn = tenth(e.y);
  out.headTilt = tenth(-e.z);
  out.headNod = tenth(e.x);

  // ---- each foot against the seat: the toes' turn and the heel's rise
  for (let side = 0; side < 2; side += 1) {
    const ankle = legs[side].end as Read;
    const ball = of(names.balls?.[side]);
    const toes = new Vector3(0, 0, 1);
    if (ball !== null) {
      own.subVectors(ball.restP, ankle.restP);
      own.y = 0;
      if (own.lengthSq() > 1e-10) toes.copy(own).normalize();
    }
    const across = new Vector3().crossVectors(Y, toes);
    const footFrame = new Quaternion().setFromRotationMatrix(matrix.makeBasis(across, Y, toes));
    e = split(seatBack.clone().multiply(carryOf(ankle)).multiply(footFrame));
    out[side === 0 ? 'footLeft' : 'footRight'] = tenth(side === 0 ? e.y : -e.y);
    out[side === 0 ? 'heelLeft' : 'heelRight'] = tenth(e.x);
  }
  return out;
}

/**
 * Read a reference pose off a frame of a take of a motion set (a "sit" take of a riding
 * set), on the character's own skeleton: {@link readSeatedReference} over the set's packed
 * frames.
 *
 * @param root The rig root, the bones under it at rest.
 * @param data The set, read (its `riding` part).
 * @param take The take's name in the set.
 * @param frame The frame into the take (its first frame is 0); left out, its last frame:
 *   the rider settled.
 * @param facingDeg Which way the performer's seat faces in the take, degrees; left out,
 *   read off the performer's feet and hands.
 * @returns The record, or null when the set has no such take or frame, or the rig no body.
 *
 * @example
 * ```ts
 * import { parseMotionSet, readSeatedReferenceOfTake } from 'gameable/animation';
 *
 * const data = parseMotionSet(json, { modules: ['riding'] });
 * const pose = readSeatedReferenceOfTake(rig, data, 'sit_pink_menace');
 * if (pose) seated?.apply({ seat, hands, feet, pose }, dt);
 * ```
 */
export function readSeatedReferenceOfTake(
  root: Object3D,
  data: MotionData,
  take: string,
  frame?: number,
  facingDeg?: number,
): SeatedReference | null {
  const found = data.takes.find((each) => each.name === take);
  if (found === undefined) return null;
  const length = found.last - found.first + 1;
  const at = frame === undefined ? length - 1 : Math.round(frame);
  if (!Number.isFinite(at) || at < 0 || at >= length) return null;
  const row = (found.first + at) * data.joints.length * 4;
  const index = new Map(data.joints.map((name, k) => [name, k]));
  return readSeatedReference({
    root,
    rotation(name, out) {
      const k = index.get(name);
      if (k === undefined) return null;
      const o = row + k * 4;
      const r = data.rotations;
      return out.set(r[o], r[o + 1], r[o + 2], r[o + 3]);
    },
    ...(facingDeg !== undefined ? { facingDeg } : {}),
  });
}
