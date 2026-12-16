/**
 * A thing with moving parts: whole rigid parts joined at named joints.
 *
 * A machine is rigid parts on pivots, so nothing is bent: each part is a whole
 * piece of its own and a joint says where it turns or slides against its
 * parent (`docs/concepts/worlds.md`, "A thing with moving parts"). Everything
 * is in the THING's own frame at rest: a part's triangles, a joint's place and
 * axis, the rider's spots. So a part's place for any joint values is its
 * parent's place, then its own joint, worked down from the root.
 *
 * This file is the record's shapes and the arithmetic, with no three in it; the
 * module draws with it.
 */
import type { Triple, WorldBox } from './format.js';

/** One rigid part of a thing. */
export interface WorldPartRecord {
  /** The part's id, unique in the thing. */
  readonly id: string;
  /** What a person calls it. */
  readonly label: string;
  /** The part it hangs from, or null for the root. */
  readonly parent: string | null;
  /** The joint between it and its parent, or null for the root. */
  readonly joint: string | null;
  /** The name of its node in the thing's model file. */
  readonly node: string;
  /** Its own box, the thing's frame at rest, or null. */
  readonly box: WorldBox | null;
  /** Its own simple closed shape's file, or null. */
  readonly hull: string | null;
  /** Kilograms. */
  readonly mass: number;
  /** A few words about it; empty when the package says nothing. */
  readonly about: string;
  /** For a piece of a thing in pieces: true when it stays where it is as the others come off. */
  readonly fixed: boolean;
  /** Its own shape as several closed shapes in one file (a table's legs, not the block round them), or null. */
  readonly hulls: string | null;
  /** The sounds it makes on its own when it hits something; empty to use the thing's. */
  readonly impact: readonly string[];
}

/** One joint: where a part turns or slides against its parent. */
export interface WorldJointRecord {
  /** The joint's id, unique in the thing. */
  readonly id: string;
  /**
   * A `hinge` turns about its axis (degrees); a `slide` moves along it (metres); a `break`
   * does not move: it holds two pieces together until the thing is broken.
   */
  readonly kind: 'hinge' | 'slide' | 'break';
  /** The part that holds still. */
  readonly parent: string;
  /** The part that moves, with everything that hangs from it. */
  readonly child: string;
  /** A point on the axis, the thing's frame at rest. */
  readonly at: Triple;
  /** The axis, of length 1. A positive value turns right-handed about it. */
  readonly axis: Triple;
  /** The range in which nothing passes through anything else, or null for a joint that turns freely. */
  readonly limits: readonly [number, number] | null;
  /** The value the files are drawn at. */
  readonly rest: number;
}

/** A named place where a rider meets the thing. */
export interface WorldRiderSpot {
  /** `seat`, `gripLeft`, `gripRight`, `footLeft`, `footRight`, or another name. */
  readonly name: string;
  /** The part it is on: it moves with that part. */
  readonly part: string;
  /** Where, the thing's frame at rest. */
  readonly position: Triple;
  /** The way a seat or a foot rest faces, or null. */
  readonly forward: Triple | null;
  /** The way a grip's bar runs outward, or null. */
  readonly along: Triple | null;
  /** Up at the spot. */
  readonly up: Triple;
}

/** One wheel of a vehicle. */
export interface WorldWheelRecord {
  /** The part that is the wheel. */
  readonly part: string;
  /** The middle of its axle at rest, the thing's frame. */
  readonly axle: Triple;
  /** The tyre's radius, metres. */
  readonly radius: number;
  /** The tyre's width, metres. */
  readonly width: number;
  /** The joint it turns on, or null. */
  readonly spin: string | null;
  /** The joint its springing moves, or null. */
  readonly travel: string | null;
  /** The joint that steers it, or null. */
  readonly steer: string | null;
  /**
   * The other joints that turn by the same angle when it steers (the handlebars of a bike
   * whose front wheel turns inside an arm of its own); empty when `steer` turns everything.
   */
  readonly steerAlso: readonly string[];
  /** True when the engine drives it. */
  readonly driven: boolean;
  /** How far the axle rises at the travel joint's upper limit, metres. */
  readonly up: number;
  /** How far it sinks at the lower limit, metres. */
  readonly down: number;
}

/**
 * A part the rider works: a lever, a pedal, a twist grip. Its joint follows what the rider
 * asks of the vehicle, so the hand or the foot on it moves with it.
 */
export interface WorldControlRecord {
  /** The joint it moves. */
  readonly joint: string;
  /** What steering fully to the right adds to the joint's rest value (degrees for a hinge, metres for a slide). */
  readonly steer: number;
  /** What full throttle adds (backing up, the other way). */
  readonly throttle: number;
  /** What the brake fully on adds. */
  readonly brake: number;
}

/** The few numbers a vehicle needs. */
export interface WorldVehicleRecord {
  /**
   * `motorbike` (two wheels in line, the front one steers) or `monowheel` (one wheel the
   * whole thing stands in: it balances, and leans to steer).
   */
  readonly kind: string;
  /** Kilograms, all of it. */
  readonly mass: number;
  /** The distance between the axles, metres; 0 for one wheel. */
  readonly wheelbase: number;
  /** How far it steers each way, degrees; 0 for a thing that leans to steer. */
  readonly steeringLimit: number;
  /** How far it leans into a turn at most, degrees; 0 leaves it to the kind's own. */
  readonly lean: number;
  /**
   * The share of each tyre's width that stands flat on the ground, 0.2 to 1 (1: all of it).
   * A two-wheeled thing rolls onto its tyres' shoulders to lean, so a narrower tread leans
   * further: on tyres half a metre wide a heavy machine leaned 12 degrees in a hard turn on
   * a tread of 1, 18 on 0.7 and 24 on 0.5.
   */
  readonly tread: number;
  /** The wheels, the front one first. */
  readonly wheels: readonly WorldWheelRecord[];
  /** The parts the rider works, each following what is asked of the vehicle; may be empty. */
  readonly controls: readonly WorldControlRecord[];
}

/**
 * Where a control's joint stands for what the rider asks: its rest value and each share,
 * held to the joint's limits.
 *
 * @param control The control.
 * @param joint Its joint.
 * @param throttle From -1 (back) to 1.
 * @param right From -1 (left) to 1.
 * @param brake From 0 to 1.
 * @returns The joint's value.
 *
 * @example
 * ```ts
 * import { controlValue } from 'gameable/world';
 *
 * const lever = { joint: 'left-lever', steer: 12, throttle: 6, brake: -4 };
 * controlValue(lever, joint, 0, 1, 0); // 12 more than its rest: pushed forward for a right turn
 * ```
 */
export function controlValue(
  control: WorldControlRecord,
  joint: Pick<WorldJointRecord, 'rest' | 'limits'>,
  throttle: number,
  right: number,
  brake: number,
): number {
  const value =
    joint.rest + control.steer * right + control.throttle * throttle + control.brake * brake;
  if (joint.limits === null) return value;
  return Math.min(joint.limits[1], Math.max(joint.limits[0], value));
}

/** A 4 x 4 as three keeps it: sixteen numbers, column after column. */
export type Matrix16 = Float64Array | number[];

/**
 * The move a joint makes at a value, as a matrix in the thing's frame: a hinge
 * turns `value` degrees right-handed about the line through `at` along `axis`,
 * a slide moves `value` metres along `axis`.
 *
 * @param joint The joint.
 * @param value Degrees for a hinge, metres for a slide.
 * @param out Sixteen numbers to write, column after column (three's layout).
 * @returns `out`.
 *
 * @example
 * ```ts
 * import { jointMatrix } from 'gameable/world';
 *
 * const lid = { kind: 'hinge', at: [0, 1, 0], axis: [1, 0, 0] } as const;
 * const m = jointMatrix(lid, 90, new Float64Array(16));
 * // a point one metre in front of the hinge goes down: (0, 1, 1) lands on (0, 0, 0)
 * ```
 */
export function jointMatrix(
  joint: Pick<WorldJointRecord, 'kind' | 'at' | 'axis'>,
  value: number,
  out: Matrix16,
): Matrix16 {
  const [ax, ay, az] = joint.axis;
  const length = Math.hypot(ax, ay, az) || 1;
  const x = ax / length;
  const y = ay / length;
  const z = az / length;
  if (joint.kind === 'slide' || joint.kind === 'break') {
    // A break joint moves nothing, whatever value it is given.
    const along = joint.kind === 'break' ? 0 : value;
    out[0] = 1;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    out[4] = 0;
    out[5] = 1;
    out[6] = 0;
    out[7] = 0;
    out[8] = 0;
    out[9] = 0;
    out[10] = 1;
    out[11] = 0;
    out[12] = x * along;
    out[13] = y * along;
    out[14] = z * along;
    out[15] = 1;
    return out;
  }
  const t = (value * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = 1 - c;
  // The turn, row by row.
  const r00 = c + x * x * k;
  const r01 = x * y * k - z * s;
  const r02 = x * z * k + y * s;
  const r10 = y * x * k + z * s;
  const r11 = c + y * y * k;
  const r12 = y * z * k - x * s;
  const r20 = z * x * k - y * s;
  const r21 = z * y * k + x * s;
  const r22 = c + z * z * k;
  const [px, py, pz] = joint.at;
  out[0] = r00;
  out[1] = r10;
  out[2] = r20;
  out[3] = 0;
  out[4] = r01;
  out[5] = r11;
  out[6] = r21;
  out[7] = 0;
  out[8] = r02;
  out[9] = r12;
  out[10] = r22;
  out[11] = 0;
  // The place on the axis stays where it is.
  out[12] = px - (r00 * px + r01 * py + r02 * pz);
  out[13] = py - (r10 * px + r11 * py + r12 * pz);
  out[14] = pz - (r20 * px + r21 * py + r22 * pz);
  out[15] = 1;
  return out;
}

/**
 * The parts with every parent before its children.
 *
 * @param parts The parts as the record lists them.
 * @returns The same parts, ordered.
 * @throws {Error} When a part names a parent that is not there, or the parts make a ring.
 *
 * @example
 * ```ts
 * import { orderParts } from 'gameable/world';
 *
 * const ordered = orderParts(thing.parts);
 * console.log(ordered[0]?.parent); // null: the root comes first
 * ```
 */
export function orderParts(parts: readonly WorldPartRecord[]): WorldPartRecord[] {
  const byId = new Map(parts.map((part) => [part.id, part]));
  const out: WorldPartRecord[] = [];
  const seen = new Set<string>();
  const visit = (id: string, trail: readonly string[]): void => {
    if (seen.has(id)) return;
    if (trail.includes(id)) throw new Error(`the parts make a ring at "${id}"`);
    const part = byId.get(id);
    if (part === undefined) throw new Error(`no part named "${id}"`);
    if (part.parent !== null) visit(part.parent, [...trail, id]);
    seen.add(id);
    out.push(part);
  };
  for (const part of parts) visit(part.id, []);
  return out;
}

/**
 * How far a wheel's axle rises when its travel joint is at a value: the height
 * of the axle turned about the joint, less its height at rest.
 *
 * @param joint The travel joint.
 * @param axle The axle at rest.
 * @param value The joint's value.
 * @returns Metres, up positive.
 *
 * @example
 * ```ts
 * import { axleRise } from 'gameable/world';
 *
 * const rise = axleRise(travelJoint, wheel.axle, 8); // 0.045: 8 degrees lift the axle 4.5 cm
 * ```
 */
export function axleRise(
  joint: Pick<WorldJointRecord, 'kind' | 'at' | 'axis'>,
  axle: Triple,
  value: number,
): number {
  const m = jointMatrix(joint, value, SCRATCH);
  return (
    (m[1] ?? 0) * axle[0] + (m[5] ?? 0) * axle[1] + (m[9] ?? 0) * axle[2] + (m[13] ?? 0) - axle[1]
  );
}

const SCRATCH = new Float64Array(16);

/**
 * A rider spot's own frame: the way a character there faces (`forward`), up, and the
 * character's left, each of length 1 and square to the others. A seat and a foot rest say
 * `forward`; a grip says `along` (the way its bar runs outward), so its left is along the
 * bar toward the thing's left (+x) and its forward is the way the knuckles point.
 *
 * @param spot The spot.
 * @returns The three directions, in the thing's own frame at rest.
 *
 * @example
 * ```ts
 * import { spotFrame } from 'gameable/world';
 *
 * const { forward, up, left } = spotFrame(thing.rider[0]);
 * console.log(forward); // [0, 0, 1] for a seat that faces the thing's front
 * ```
 */
export function spotFrame(spot: WorldRiderSpot): { forward: Triple; up: Triple; left: Triple } {
  const unit = (v: readonly number[]): [number, number, number] => {
    const length = Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0) || 1;
    return [(v[0] ?? 0) / length, (v[1] ?? 0) / length, (v[2] ?? 0) / length];
  };
  const cross = (a: readonly number[], b: readonly number[]): [number, number, number] => [
    (a[1] ?? 0) * (b[2] ?? 0) - (a[2] ?? 0) * (b[1] ?? 0),
    (a[2] ?? 0) * (b[0] ?? 0) - (a[0] ?? 0) * (b[2] ?? 0),
    (a[0] ?? 0) * (b[1] ?? 0) - (a[1] ?? 0) * (b[0] ?? 0),
  ];
  const less = (a: readonly number[], b: readonly number[]): [number, number, number] => {
    const d = (a[0] ?? 0) * (b[0] ?? 0) + (a[1] ?? 0) * (b[1] ?? 0) + (a[2] ?? 0) * (b[2] ?? 0);
    return [
      (a[0] ?? 0) - (b[0] ?? 0) * d,
      (a[1] ?? 0) - (b[1] ?? 0) * d,
      (a[2] ?? 0) - (b[2] ?? 0) * d,
    ];
  };
  if (spot.forward === null && spot.along !== null) {
    // A grip: its left runs along the bar, toward the thing's left.
    const along = unit(spot.along);
    const left: [number, number, number] =
      along[0] >= 0 ? along : [-along[0], -along[1], -along[2]];
    const up = unit(less(spot.up, left));
    return { forward: unit(cross(left, up)), up, left };
  }
  const forward = unit(spot.forward ?? [0, 0, 1]);
  const up = unit(less(spot.up, forward));
  return { forward, up, left: unit(cross(up, forward)) };
}

/**
 * The joints that move a part, the nearest to the part first: the part's own joint, then
 * its parent's, up to the root.
 *
 * @param parts The thing's parts.
 * @param joints The thing's joints.
 * @param part The part's id.
 * @returns Each joint's place in `joints`; empty for the root part or a part that is not there.
 *
 * @example
 * ```ts
 * import { jointsOver } from 'gameable/world';
 *
 * console.log(jointsOver(thing.parts, thing.joints, 'handlebars')); // [0]: the steering
 * ```
 */
export function jointsOver(
  parts: readonly WorldPartRecord[],
  joints: readonly WorldJointRecord[],
  part: string,
): number[] {
  const out: number[] = [];
  const seen = new Set<string>();
  for (let id: string | null = part; id !== null && !seen.has(id);) {
    seen.add(id);
    const found = parts.find((one) => one.id === id);
    if (found === undefined) break;
    const at = found.joint === null ? -1 : joints.findIndex((joint) => joint.id === found.joint);
    if (at >= 0) out.push(at);
    id = found.parent;
  }
  return out;
}

/**
 * What a steering joint shows when the thing steers by `angle`: the angle itself, or, for a
 * joint with less room than the thing's steering limit (a wheel that turns inside a housing
 * and steers mostly by leaning), its share of the turn, so the joint reaches its own limit
 * as the steering reaches its end and never stops short of the turn.
 *
 * @param joint The steering joint.
 * @param steeringLimit How far the thing steers each way, degrees.
 * @param angle How far it is steered now, degrees.
 * @returns The joint's value, degrees.
 *
 * @example
 * ```ts
 * import { steerShown } from 'gameable/world';
 *
 * // a wheel with 6 degrees of room on a thing that steers 18: a third of the turn shows
 * const shown = steerShown({ limits: [-6, 6] }, 18, 9); // 3
 * ```
 */
export function steerShown(
  joint: Pick<WorldJointRecord, 'limits'>,
  steeringLimit: number,
  angle: number,
): number {
  if (joint.limits === null || steeringLimit <= 0) return angle;
  const room = angle >= 0 ? joint.limits[1] : -joint.limits[0];
  if (room >= steeringLimit) return angle;
  return (angle * Math.max(0, room)) / steeringLimit;
}

/**
 * The bike a two-wheeled thing's driving numbers were found on: its weight, the radius of its
 * driven wheel and of its free one, the engine's most torque and each brake's hold. A thing
 * of this weight on these wheels is given exactly these numbers.
 */
export const TUNED_BIKE = {
  /** Kilograms. */
  mass: 350,
  /** The driven (rear) wheel's radius, metres. */
  drivenRadius: 0.3536,
  /** The free (front) wheel's radius, metres. */
  freeRadius: 0.3492,
  /** The engine's most torque, newton metres. */
  torque: 180,
  /** The most the driven wheel's brake holds, newton metres. */
  brakeDriven: 400,
  /** The most the free wheel's brake holds, newton metres. */
  brakeFree: 800,
} as const;

/**
 * How high over the ground a monowheel's body must stay, at a distance to the side of its
 * wheel's middle, so that it is clear of the ground when it leans its most.
 *
 * Its tyre's edge is round, so leaned over it rolls round that edge: a point of the body that
 * far out comes down by its distance times the lean's sine. Four degrees and the tyre's give
 * are kept to spare. The body's shape is cut to this height (`world` does it), so a package
 * that lets its monowheel lean further gets a body cut further back at the sides.
 *
 * @param side Metres to the side of the wheel's middle, either way.
 * @param lean The most it leans, radians.
 * @param edge The radius of the tyre's round edge, metres (half its width).
 * @param give How far the tyre gives under load, and a little to spare, metres.
 * @returns Metres over the ground the wheel stands on.
 *
 * @example
 * ```ts
 * import { monowheelClear } from './parts.js';
 *
 * // 0.37 m out, leaning 48 degrees on a tyre 0.4 m wide: 0.43 m up.
 * console.log(monowheelClear(0.37, (48 * Math.PI) / 180, 0.2, 0.05));
 * ```
 */
export function monowheelClear(side: number, lean: number, edge: number, give: number): number {
  const angle = Math.min(lean + (4 * Math.PI) / 180, 1.3);
  return edge + (Math.abs(side) * Math.sin(angle) + give - edge) / Math.cos(angle);
}

/**
 * How many times {@link TUNED_BIKE}'s pull, or its brake's hold, a thing is given: in
 * proportion to its weight and to that wheel's radius, so a heavy thing on tall wheels gets
 * away and stops as briskly as that bike does; and never less than once, so the bike itself
 * and anything lighter drive exactly as they did on its numbers (a model file a hair off the
 * record's size does not move them).
 *
 * @param mass The thing's weight, kilograms.
 * @param radius The wheel's radius as it stands in the world, metres.
 * @param driven True for the wheel the engine drives (the pull, and that wheel's brake).
 * @returns The share: 1 for the bike the numbers were found on.
 *
 * @example
 * ```ts
 * import { driveShare, TUNED_BIKE } from './parts.js';
 *
 * // 800 kg on a driven wheel of 0.59 m: about 3.8 times the pull
 * const torque = TUNED_BIKE.torque * driveShare(800, 0.5895, true);
 * ```
 */
export function driveShare(mass: number, radius: number, driven: boolean): number {
  const tuned = driven ? TUNED_BIKE.drivenRadius : TUNED_BIKE.freeRadius;
  return Math.max(1, (mass / TUNED_BIKE.mass) * (radius / tuned));
}

/**
 * The travel joint's value that lifts a wheel's axle by `rise`, inside the
 * joint's limits: the springing's length turned back into the arm's angle.
 *
 * @param joint The travel joint.
 * @param axle The axle at rest.
 * @param rise Metres, up positive.
 * @returns The joint's value, held to its limits.
 *
 * @example
 * ```ts
 * import { travelFor } from 'gameable/world';
 *
 * const degrees = travelFor(travelJoint, wheel.axle, 0.02); // the arm's angle with the wheel 2 cm up
 * ```
 */
export function travelFor(joint: WorldJointRecord, axle: Triple, rise: number): number {
  let lo = joint.limits?.[0] ?? -30;
  let hi = joint.limits?.[1] ?? 30;
  const rising = axleRise(joint, axle, hi) >= axleRise(joint, axle, lo);
  if (rise <= axleRise(joint, axle, rising ? lo : hi)) return rising ? lo : hi;
  if (rise >= axleRise(joint, axle, rising ? hi : lo)) return rising ? hi : lo;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (axleRise(joint, axle, mid) < rise === rising) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}
