/**
 * A rider's seat on a machine: the thing's own rider spots (a seat, grips, foot rests, from a
 * world package) with what a racing game adds to them, so the bridge's `seat` takes one call.
 *
 * - **The hips shifted** (`seatShift`): metres in the seat spot's frame, whatever the thing's drawn
 *   scale: a rider sat further back along the saddle, or higher.
 * - **The rider's own foot rests** (`footRests`): the left rest in the package rest's parent's
 *   frame, the right mirrored, in place of the package's: a tall rider's feet lower and further
 *   back.
 * - **The knees against the machine** (`knees: 'fit'`): once the rider has sat `RIDER_KNEES.after`
 *   seconds and its knees have come to rest (moved under `still` metres over `stillFor` seconds:
 *   the seated pose eases the body onto the seat, and a knee read before it has settled stands
 *   wherever the pose was), each knee standing more than `clear` metres out from the machine's
 *   side beside it is given a spot on that side (within `up` and `along` of where the pose has
 *   it), and the machine's shape keeps every part of the rider out of it. The shape is read once
 *   per machine off its drawn surfaces (`machineShapeOf`: every triangle laid into a grid of
 *   `step` metres; its top as heights, its sides as the furthest surface left and right at each
 *   height).
 *
 * Moved from Roadkill Unhinged's `RiderSeat` and `fitKnees` as they were: the legs hug the machine,
 * never splayed wide of it.
 */
import {
  BufferAttribute,
  BufferGeometry,
  type InterleavedBufferAttribute,
  Mesh,
  Object3D,
  Quaternion,
  Vector3,
} from 'three/webgpu';

import type { CharacterSeat, SeatSettle } from './types.js';

/** The rider spots of a thing a character can sit on (`gameable/world`'s `WorldRide` is one). */
export interface RideSpots {
  /** The seat: the top of its surface. */
  readonly seat: Object3D;
  /** The grips, left then right; null for one the package does not name. */
  readonly hands: readonly [Object3D | null, Object3D | null];
  /** The foot rests, left then right (the top of each); null for one the package does not name. */
  readonly feet: readonly [Object3D | null, Object3D | null];
  /** The middle of the thing's base: what stands on the floor under the seat. */
  readonly floor?: Object3D | null;
  /**
   * Bring the thing's drawing, and so its spots, to where they stand this frame; called
   * before the objects are read.
   *
   * @param alpha The frame's interpolation factor between the last two fixed steps.
   */
  refresh?(alpha: number): void;
}

/**
 * A machine's shape for the seat: its top (the highest surface over each place across and
 * along) and its sides (at each height and place along, the furthest surface to its left and to
 * its right), in its seat spot's frame without its scale (metres: x to the rider's left, y up, z
 * forward). The seat keeps the rider's body out of it (`CharacterSeat.keepOut`).
 */
export interface MachineShape {
  /** The top: the highest surface over each place, `heights[row * columns + column]`. */
  readonly map: {
    x0: number;
    z0: number;
    step: number;
    columns: number;
    rows: number;
    heights: number[];
  };
  /** The sides: the furthest surface left (+x) and right (-x) at each height and place along, `[row * columns + column]`. */
  readonly sides: {
    y0: number;
    z0: number;
    step: number;
    columns: number;
    rows: number;
    left: number[];
    right: number[];
  };
}

/**
 * The knees against the machine: a knee more than `clear` metres out from the side beside it is
 * given a spot on that side, within `up` and `along` of where the pose has it, once the rider
 * has sat `after` seconds and its knees have moved less than `still` metres over `stillFor`
 * seconds (a fit that gives no knee a spot is tried again at the next rest)
 * seconds; the shape's grid is `step` metres; the body keeps `clearance` from it.
 */
export const RIDER_KNEES = {
  clear: 0.03,
  up: 0.05,
  along: 0.08,
  after: 0.4,
  still: 0.02,
  stillFor: 0.2,
  step: 0.025,
  clearance: 0.01,
};

/** What `createRiderSeat` adds to the thing's spots. */
export interface RiderSeatOptions {
  /** Where the hips sit, metres from the package's seat spot in its own frame (x left, y up, z forward). */
  readonly seatShift?: readonly [number, number, number] | null;
  /**
   * The left foot's rest in place of the package's, in the package rest's parent's frame; the
   * right is its mirror.
   */
  readonly footRests?: readonly [number, number, number] | null;
  /** `'fit'`: the knees fitted to the machine's side and the body kept out of its shape (above). */
  readonly knees?: 'fit' | false;
  /**
   * The machine's drawn object, whose surfaces give its shape. Left out: the first object above
   * the seat spot whose name starts with `thing:` (a world package's thing).
   */
  readonly holder?: Object3D | null;
}

/** A rider's seat: the bridge's seat contract with what the game added, readable back. */
export interface RiderSeat extends CharacterSeat {
  /** The package's own seat spot (the hips sit on `seat`, which is this or a spot moved from it). */
  readonly spot: Object3D;
  readonly hands: readonly [Object3D | null, Object3D | null];
  readonly feet: readonly [Object3D | null, Object3D | null];
  readonly floor: Object3D | null;
  /** Where each knee rests on the machine's side, once fitted; null: where the pose puts it. */
  knees: readonly [Object3D | null, Object3D | null] | null;
  /** The machine's shape the seat keeps the rider out of, once read; null before, or for a machine without a drawn surface. */
  keepOut: CharacterSeat['keepOut'] | null;
  /** True once a knee has been given its spot on this machine; until then the seat keeps looking. */
  readonly kneesFitted: boolean;
  /**
   * Bring the thing's spots to where they stand this frame, the moved seat and the rider's own
   * rests with them. The bridge calls it; a game that draws the machine differently (a lean
   * drawn past the physics' own) does its drawing after this and before the rider is posed.
   *
   * @param alpha The frame's interpolation factor.
   */
  refresh(alpha: number): void;
  /**
   * The bridge's word each frame the rider sits: the seconds sat and the rider's joints, read
   * to fit the knees once.
   *
   * @param seated The seconds sat and the joints by name.
   */
  settle(seated: SeatSettle): void;
}

const machineShapes = new WeakMap<Object3D, MachineShape | null>();
const _v = new Vector3();
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _o = new Vector3();
const _q = new Quaternion();

/**
 * The machine's shape in its seat spot's frame, made once per spot from the holder's drawn
 * surfaces (every visible mesh under it).
 *
 * @param holder The machine's drawn object.
 * @param spot Its seat spot.
 * @param step The grid's step, metres.
 * @returns The shape, or null for a machine with no drawn surface.
 *
 * @example
 * ```ts
 * import { machineShapeOf } from 'gameable/host/characters';
 *
 * const shape = machineShapeOf(machine, seatSpot);
 * console.log(shape?.map.columns, shape?.sides.rows);
 * ```
 */
export function machineShapeOf(
  holder: Object3D,
  spot: Object3D,
  step = RIDER_KNEES.step,
): MachineShape | null {
  const known = machineShapes.get(spot);
  if (known !== undefined) return known;
  holder.updateMatrixWorld(true);
  spot.updateWorldMatrix(true, false);
  const origin = spot.getWorldPosition(new Vector3());
  const back = spot.getWorldQuaternion(new Quaternion()).invert();
  // (first the triangles in the spot's frame and their bounds, then each laid into the grids)
  const tris: number[] = [];
  const toSpot = (v: Vector3): Vector3 => v.sub(origin).applyQuaternion(back);
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  holder.traverse((n) => {
    if (!(n instanceof Mesh) || !n.visible) return;
    const geo: unknown = n.geometry;
    if (!(geo instanceof BufferGeometry)) return;
    const pos = geo.getAttribute('position') as unknown as
      BufferAttribute | InterleavedBufferAttribute | undefined;
    if (pos === undefined) return;
    const index = geo.index;
    const count = index ? index.count : pos.count;
    for (let k = 0; k + 2 < count; k += 3) {
      for (const [v, j] of [
        [_a, k],
        [_b, k + 1],
        [_c, k + 2],
      ] as const) {
        toSpot(v.fromBufferAttribute(pos, index ? index.getX(j) : j).applyMatrix4(n.matrixWorld));
        tris.push(v.x, v.y, v.z);
        x0 = Math.min(x0, v.x);
        x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
        z0 = Math.min(z0, v.z);
        z1 = Math.max(z1, v.z);
      }
    }
  });
  if (tris.length === 0) {
    machineShapes.set(spot, null);
    return null;
  }
  const cols = Math.floor((x1 - x0) / step) + 1;
  const along = Math.floor((z1 - z0) / step) + 1;
  const ups = Math.floor((y1 - y0) / step) + 1;
  const heights = new Array<number>(cols * along).fill(Number.NaN);
  const left = new Array<number>(ups * along).fill(Number.NaN);
  const right = new Array<number>(ups * along).fill(Number.NaN);
  const lay = (x: number, y: number, z: number): void => {
    const cx = Math.round((x - x0) / step);
    const cy = Math.round((y - y0) / step);
    const cz = Math.round((z - z0) / step);
    if (cx < 0 || cx >= cols || cy < 0 || cy >= ups || cz < 0 || cz >= along) return;
    const t = cz * cols + cx;
    if (!((heights[t] ?? Number.NaN) >= y)) heights[t] = y;
    const sd = cy * along + cz;
    if (!((left[sd] ?? Number.NaN) >= x)) left[sd] = x;
    if (!((right[sd] ?? Number.NaN) <= x)) right[sd] = x;
  };
  for (let k = 0; k + 8 < tris.length; k += 9) {
    const ax = tris[k] ?? 0;
    const ay = tris[k + 1] ?? 0;
    const az = tris[k + 2] ?? 0;
    const bx = tris[k + 3] ?? 0;
    const by = tris[k + 4] ?? 0;
    const bz = tris[k + 5] ?? 0;
    const cx = tris[k + 6] ?? 0;
    const cy = tris[k + 7] ?? 0;
    const cz = tris[k + 8] ?? 0;
    // (each triangle laid in at points no further apart than the grid's step)
    const longest = Math.max(
      Math.hypot(ax - bx, ay - by, az - bz),
      Math.hypot(bx - cx, by - cy, bz - cz),
      Math.hypot(cx - ax, cy - ay, cz - az),
    );
    const m = Math.min(40, Math.ceil(longest / step));
    for (let u = 0; u <= m; u += 1) {
      for (let w = 0; w <= m - u; w += 1) {
        const fu = m === 0 ? 0 : u / m;
        const fw = m === 0 ? 0 : w / m;
        const fa = 1 - fu - fw;
        lay(ax * fa + bx * fu + cx * fw, ay * fa + by * fu + cy * fw, az * fa + bz * fu + cz * fw);
      }
    }
  }
  const shape: MachineShape = {
    map: { x0, z0, step, columns: cols, rows: along, heights },
    sides: { y0, z0, step, columns: along, rows: ups, left, right },
  };
  machineShapes.set(spot, shape);
  return shape;
}

/**
 * The thing's drawn object above a seat spot: the first ancestor named `thing:...`.
 *
 * @param spot The seat spot.
 * @returns The holder, or null.
 */
function holderAbove(spot: Object3D): Object3D | null {
  let o: Object3D | null = spot;
  while (o !== null && !o.name.startsWith('thing:')) o = o.parent;
  return o;
}

/**
 * A rider's seat on a thing's rider spots, with the hips shifted, the rider's own foot rests
 * and the knees fitted to the machine's side as the options say.
 *
 * @param ride The thing's rider spots (`world.rideOf(thing)`).
 * @param options What the game adds.
 * @returns The seat, for `characters.seat(entity, seat)`.
 *
 * @example
 * ```ts
 * import { createRiderSeat } from 'gameable/host/characters';
 *
 * const ride = world.rideOf(machine);
 * if (ride) {
 *   const seat = createRiderSeat(ride, { seatShift: [0, 0, -0.08], knees: 'fit' });
 *   characters.seat(rider, seat);
 * }
 * ```
 */
export function createRiderSeat(ride: RideSpots, options: RiderSeatOptions = {}): RiderSeat {
  const shift = options.seatShift ?? null;
  const rests = options.footRests ?? null;
  const fitKnees = options.knees === 'fit';
  const spot = ride.seat;
  let seat: Object3D = spot;
  if (shift !== null) {
    const moved = new Object3D();
    moved.name = 'rider-seat-moved';
    spot.add(moved);
    seat = moved;
  }
  const spots: [Object3D | null, Object3D | null, Object3D | null, Object3D | null] = [
    ride.hands[0],
    ride.hands[1],
    ride.feet[0],
    ride.feet[1],
  ];
  const targets: [Object3D, Object3D, Object3D, Object3D] = [
    new Object3D(),
    new Object3D(),
    new Object3D(),
    new Object3D(),
  ];
  targets.forEach((t, i) => {
    t.name = `rider-limb-${String(i)}`;
    spots[i]?.add(t);
  });
  const hands: [Object3D | null, Object3D | null] = [
    spots[0] ? targets[0] : null,
    spots[1] ? targets[1] : null,
  ];
  const feet: [Object3D | null, Object3D | null] = [
    spots[2] ? targets[2] : null,
    spots[3] ? targets[3] : null,
  ];
  let kneesFitted = !fitKnees;
  /** Where the shins last stood and when, for the rest the fit waits for. */
  const lastShins: [Vector3, Vector3] = [new Vector3(), new Vector3()];
  let lastAt = -1;
  const result: RiderSeat = {
    spot,
    seat,
    hands,
    feet,
    floor: ride.floor ?? null,
    knees: null,
    keepOut: null,
    get kneesFitted() {
      return kneesFitted;
    },
    refresh(alpha: number): void {
      ride.refresh?.(alpha);
      // The moved seat: metres in the spot's frame, whatever the machine's drawn scale.
      if (shift !== null) {
        spot.getWorldScale(_v);
        seat.position.set(shift[0] / (_v.x || 1), shift[1] / (_v.y || 1), shift[2] / (_v.z || 1));
        seat.updateWorldMatrix(true, false);
      }
      for (let i = 0; i < 4; i += 1) {
        const s = spots[i];
        const target = targets[i];
        if (s === null) continue;
        // (a foot's own rest: the rider's, in the package rest's parent's frame, in place of the package's)
        const rest = i >= 2 ? rests : null;
        if (rest === null || !s.parent) {
          target.position.set(0, 0, 0);
          continue;
        }
        s.updateWorldMatrix(true, false);
        _v.set(i === 2 ? rest[0] : -rest[0], rest[1], rest[2]);
        s.parent.localToWorld(_v);
        target.position.copy(s.worldToLocal(_v));
      }
    },
    settle(seated: SeatSettle): void {
      if (kneesFitted || seated.seconds < RIDER_KNEES.after) return;
      const lw = seated.jointAt('LeftShin', _a);
      const rw = seated.jointAt('RightShin', _b);
      if (lw === null || rw === null) return;
      // Each knee in the seat spot's frame (without its scale): against the machine, whatever
      // the machine does.
      const origin = spot.getWorldPosition(_o);
      const back = spot.getWorldQuaternion(_q).invert();
      const l = lw.sub(origin).applyQuaternion(back);
      const r = rw.sub(origin).applyQuaternion(back);
      // The knees at rest first: the seated pose eases the body onto the seat, and a knee read
      // before that stands wherever the body was (the legs down: no spot given, looked at again).
      if (lastAt < 0) {
        lastShins[0].copy(l);
        lastShins[1].copy(r);
        lastAt = seated.seconds;
        return;
      }
      if (seated.seconds - lastAt < RIDER_KNEES.stillFor) return;
      const moved = Math.max(lastShins[0].distanceTo(l), lastShins[1].distanceTo(r));
      lastShins[0].copy(l);
      lastShins[1].copy(r);
      lastAt = seated.seconds;
      if (moved > RIDER_KNEES.still) return;
      const holder = options.holder ?? holderAbove(spot);
      if (holder === null) return;
      const shape = machineShapeOf(holder, spot);
      if (shape === null) return;
      // (the machine's shape: no part of the rider goes into it)
      result.keepOut = {
        frame: spot,
        map: shape.map,
        sides: shape.sides,
        clearance: RIDER_KNEES.clearance,
      };
      const forward = back.clone().invert();
      const sd = shape.sides;
      const given: [Object3D | null, Object3D | null] = [null, null];
      // (the knees as last read: `_a` and `_b` are the shape reader's scratch too)
      ([lastShins[0], lastShins[1]] as const).forEach((k, i) => {
        const out = i === 0 ? 1 : -1;
        // (the side beside the knee: the furthest out within `up` and `along` of it)
        let most = -Infinity;
        for (let row = 0; row < sd.rows; row += 1) {
          if (Math.abs(sd.y0 + row * sd.step - k.y) > RIDER_KNEES.up) continue;
          for (let c = 0; c < sd.columns; c += 1) {
            if (Math.abs(sd.z0 + c * sd.step - k.z) > RIDER_KNEES.along) continue;
            const x = (i === 0 ? sd.left : sd.right)[row * sd.columns + c];
            if (Number.isFinite(x)) most = Math.max(most, x * out);
          }
        }
        if (!Number.isFinite(most) || k.x * out - most <= RIDER_KNEES.clear) return;
        // (a spot on that surface, in the seat spot's own frame and units)
        const o = new Object3D();
        o.name = `rider-knee-${String(i)}`;
        const w = new Vector3(most * out, k.y, k.z).applyQuaternion(forward).add(origin);
        o.position.copy(spot.worldToLocal(w));
        spot.add(o);
        given[i] = o;
      });
      // Fitted once a knee has its spot; with none given (the pose not yet on the seat, the legs
      // hanging down, or the knees truly against the side) the seat looks again at the next rest.
      if (given[0] !== null || given[1] !== null) {
        result.knees = given;
        kneesFitted = true;
      }
    },
  };
  return result;
}
