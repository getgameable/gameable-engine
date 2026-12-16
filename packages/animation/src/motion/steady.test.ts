import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  MOTION_RATE_FASTEST,
  MOTION_RATE_NATURAL,
  MOTION_RATE_SLOWEST,
  MOTION_STRIDE_LONGEST,
  MOTION_STRIDE_SHORTEST,
  motionRateFor,
  motionStrideFor,
} from './gait';
import {
  buildMotionTable,
  MOTION_FEATURES,
  parseMotionSet,
  searchMotionStretch,
  type MotionRigNames,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

const THIGH = 0.42;
const SHIN = 0.42;
const ANKLE = 0.06;
const HIPS_Y = 0.8;
const FPS = 30;
const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};

/**
 * A pelvis on two legs, standing.
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Object3D; bones: Map<string, Bone> } {
  const root = new Object3D();
  const bones = new Map<string, Bone>();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const hips = make('Hips', root, 0, HIPS_Y, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -THIGH, 0);
    const foot = make(`${side}Foot`, shin, 0, -SHIN, 0);
    make(`${side}ToeBase`, foot, 0, -0.04, 0.12);
  }
  return { root, bones };
}

const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/**
 * A leg's three turns (thigh, shin, foot, about X) that put its ankle at `(y, z)` under its
 * hip, the knee forward and the sole flat.
 *
 * @param y The ankle's height over the floor.
 * @param z The ankle ahead of (+) or behind the hips.
 * @returns The three angles.
 */
function legAngles(y: number, z: number): [number, number, number] {
  const ty = y - HIPS_Y;
  const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
  const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
  const thigh = line - atHip;
  return [thigh, knee, -(thigh + knee)];
}

/** How a test take goes. */
interface Going {
  /** Its steady speed, metres a second. */
  top: number;
  /** Metres a stride (two steps). */
  stride: number;
  /** Seconds at its steady speed. */
  steady: number;
  /** How fast the take itself turns the body while it goes, radians a second (a performer never walks dead straight). */
  curve?: number;
  /** Whether it stands before and after (a start and a stop), or is under way from its first frame to its last. */
  stands?: boolean;
  /** The set's own mark. */
  fallback?: boolean;
  /**
   * The set's stated retime: `top` and `stride` are then the take AS PERFORMED, and the set
   * plays it this much faster. With `applied`, the frames are written at that faster pace
   * already and the file says so.
   */
  retime?: number;
  applied?: boolean;
  /** The set's word on whether the take may be played at the pace it was performed at. */
  asPerformed?: boolean;
  /** While it stands, one foot this far ahead of the hips and the other as far behind, metres. */
  stagger?: number;
}

/**
 * A walking take. With `stands`: stand 1 s, speed up over 1 s, steady, slow over 1 s, stand
 * 2 s. Without: already under way at its first frame, steady to its last (as a take cut for
 * its steady stretch is). The feet step under the hips with the body's own speed, so a
 * planted foot is still in the world.
 *
 * @param name The take's name.
 * @param going How it goes.
 * @returns The take, as a file states it.
 */
function take(name: string, going: Going): MotionTakeSource {
  const { stride, curve = 0, stands = false } = going;
  // (a retime already in the frames: the take is written that much faster and shorter)
  const quicker = going.applied === true ? (going.retime ?? 1) : 1;
  const top = going.top * quicker;
  const steady = going.steady / quicker;
  const frames = Math.round((stands ? 5 + steady : steady) * FPS);
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let x = 0;
  let z = 0;
  let phase = 0;
  let yaw = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const speed = stands ? top * Math.min(1, Math.max(0, t - 1), Math.max(0, 3 + steady - t)) : top;
    yaw += (curve * (speed / top)) / FPS;
    x += (Math.sin(yaw) * speed) / FPS;
    z += (Math.cos(yaw) * speed) / FPS;
    phase = (phase + speed / FPS / stride) % 1;
    root.push(x, HIPS_Y, z);
    q.setFromAxisAngle(Y, yaw);
    bones.Hips.push(q.x, q.y, q.z, q.w);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, speed / Math.max(0.01, top));
      const duty = 0.6;
      const reach = ((duty * stride) / 2) * amount;
      // (a stance that is not square: eased away as the body gets going)
      const apart = (going.stagger ?? 0) * (1 - amount) * (k === 0 ? 1 : -1);
      const angles =
        amount < 1 && going.stagger !== undefined
          ? legAngles(ANKLE, apart + (p < duty ? reach - (2 * reach * p) / duty : 0))
          : p < duty
            ? legAngles(ANKLE, reach - (2 * reach * p) / duty)
            : legAngles(
                ANKLE + 0.12 * amount * Math.sin((Math.PI * (p - duty)) / (1 - duty)),
                -reach + (2 * reach * (p - duty)) / (1 - duty),
              );
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  return {
    name,
    module: 'walk',
    fps: FPS,
    frames,
    bones,
    root,
    ...(going.fallback === true ? { fallback: true } : {}),
    ...(going.retime === undefined
      ? {}
      : { retime: { factor: going.retime, applied: going.applied === true } }),
    ...(going.asPerformed === undefined ? {} : { performed: { asPerformed: going.asPerformed } }),
  };
}

/** The main steady walk: 1.45 m/s at 119 steps a minute, eight seconds, curving 4 degrees a second. */
const MAIN: Going = { top: 1.45, stride: 1.46, steady: 8, curve: (4 * Math.PI) / 180 };
/** A slow walk: 1.0 m/s in short quick steps. */
const SLOW: Going = { top: 1.0, stride: 1.0, steady: 6 };
/** A walk off its pace: 1.15 m/s at 100 steps a minute. */
const OFF_PACE: Going = { top: 1.15, stride: 1.38, steady: 7 };
/** A start, a walk and a stop. */
const START: Going = { top: 1.3, stride: 1.3, steady: 3, stands: true };

/**
 * A set's file.
 *
 * @param takes Its takes.
 * @returns The file.
 */
const file = (...takes: MotionTakeSource[]): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'steady',
  takes,
});

/** What a walk held for a while came to. */
interface Held {
  /** Seconds on each take, counted from `from` on. */
  takes: Map<string, number>;
  /** Jumps and times round a loop in all, and the jumps counted from `from` on. */
  jumps: number;
  loops: number;
  jumpsLate: number;
  searches: number;
  /** From `from` on: the speed, the stride's rate and the steps' length (least and most), whether `limited` was said, the speed given. */
  speed: number;
  rate: [number, number];
  /** From `from` on: the rate at which the frames playing go as performed (least and most). */
  own: [number, number];
  stride: [number, number];
  limited: boolean;
  given: number;
  /** The game's facing at the end, radians. */
  yaw: number;
  /**
   * From `from` on, the most any joint turned in one step, radians: within a quarter of a
   * second after a jump (once round a loop is one), and at any other time (the take's own).
   */
  turnAfterJump: number;
  turnElsewhere: number;
  layer: ReturnType<typeof createMotionLayer>;
}

/**
 * Ask a character to walk straight ahead at one speed, its walker moved as the take moves
 * the body.
 *
 * @param table The set.
 * @param speed The speed asked, metres a second.
 * @param seconds How long.
 * @param from Seconds after which the walk is measured.
 * @param each Told before every update.
 * @returns What it came to.
 */
function hold(
  table: MotionTable,
  speed: number,
  seconds: number,
  from = 4,
  each?: (layer: ReturnType<typeof createMotionLayer>, step: number) => void,
): Held {
  const { root, bones } = rig();
  const layer = createMotionLayer({ root, table });
  layer.on = true;
  const dt = 1 / 60;
  const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: speed };
  const out: Held = {
    takes: new Map(),
    jumps: 0,
    loops: 0,
    jumpsLate: 0,
    searches: 0,
    speed: 0,
    rate: [Infinity, -Infinity],
    own: [Infinity, -Infinity],
    stride: [Infinity, -Infinity],
    limited: false,
    given: 0,
    yaw: 0,
    turnAfterJump: 0,
    turnElsewhere: 0,
    layer,
  };
  const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  const last = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  let travelled = 0;
  let measured = 0;
  let jumpsAt = 0;
  let jumpsWere = 0;
  let sinceJump = Infinity;
  const steps = Math.round(seconds * 60);
  for (let i = 0; i < steps; i++) {
    each?.(layer, i);
    layer.restore();
    for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
    layer.update(frame);
    frame.x += layer.velocity[0] * dt;
    frame.z += layer.velocity[1] * dt;
    frame.yaw += layer.velocity[2] * dt;
    const late = i * dt >= from;
    if (!late) jumpsAt = layer.debug.jumps;
    sinceJump = layer.debug.jumps === jumpsWere ? sinceJump + dt : 0;
    jumpsWere = layer.debug.jumps;
    for (const [name, b] of bones) {
      const before = last.get(name) as Quaternion;
      const turned = before.angleTo(b.quaternion);
      if (late && sinceJump < 0.25) out.turnAfterJump = Math.max(out.turnAfterJump, turned);
      else if (late) out.turnElsewhere = Math.max(out.turnElsewhere, turned);
      before.copy(b.quaternion);
    }
    if (!late) continue;
    const name = layer.debug.take;
    out.takes.set(name, (out.takes.get(name) ?? 0) + dt);
    travelled += Math.hypot(layer.velocity[0], layer.velocity[1]) * dt;
    measured += dt;
    out.rate[0] = Math.min(out.rate[0], layer.debug.rate);
    out.rate[1] = Math.max(out.rate[1], layer.debug.rate);
    out.own[0] = Math.min(out.own[0], layer.debug.own);
    out.own[1] = Math.max(out.own[1], layer.debug.own);
    out.stride[0] = Math.min(out.stride[0], layer.debug.stride);
    out.stride[1] = Math.max(out.stride[1], layer.debug.stride);
    if (layer.pace.limited) out.limited = true;
    out.given = layer.pace.given;
  }
  out.jumps = layer.debug.jumps;
  out.loops = layer.debug.loops;
  out.jumpsLate = layer.debug.jumps - jumpsAt;
  out.searches = layer.debug.searches;
  out.speed = measured > 0 ? travelled / measured : 0;
  out.yaw = frame.yaw;
  return out;
}

describe('the steady stretches of a set', () => {
  const table = buildMotionTable(parseMotionSet(file(take('main', MAIN))), rig().root, NAMES);
  const stretches = table.gaits.stretches;

  it('reads a stretch with its own pace, cadence and turning, and the loop it goes round', () => {
    expect(stretches).toHaveLength(1);
    const [stretch] = stretches;
    expect(table.gaits.stretchOf[stretch.first]).toBe(0);
    expect(stretch.from).toBeGreaterThanOrEqual(stretch.first);
    expect(stretch.to).toBeLessThanOrEqual(stretch.last);
    // a whole number of strides (one is 1.46 m at 1.45 m/s), nearly all of the stretch
    const strides = stretch.seconds / (MAIN.stride / MAIN.top);
    expect(Math.abs(strides - Math.round(strides))).toBeLessThan(0.08);
    expect(stretch.seconds).toBeGreaterThan(5);
    expect(Math.abs(stretch.pace - MAIN.top)).toBeLessThan(0.03);
    expect(Math.abs(stretch.cadence - 119)).toBeLessThan(3);
    expect(Math.abs((stretch.turn * FPS * 180) / Math.PI - 4)).toBeLessThan(0.6);
    expect(stretch.fallback).toBe(false);
  });

  it('gives the two ends of a loop the same place of the stride: the same foot, the same phase', () => {
    const [stretch] = stretches;
    const N = MOTION_FEATURES;
    // the body's own motion at the loop's two ends, against how far it is from itself half a stride on
    const apart = (f: number, g: number): number => {
      let sum = 0;
      for (let i = 12; i < N; i++)
        sum += (table.features[f * N + i] - table.features[g * N + i]) ** 2;
      return sum;
    };
    const half = Math.round(((MAIN.stride / MAIN.top) * FPS) / 2);
    expect(apart(stretch.from, stretch.to)).toBeLessThan(
      0.05 * apart(stretch.from, stretch.from + half),
    );
  });

  it('finds, in one stretch, the frame a look at every frame of it finds', () => {
    const [stretch] = stretches;
    const N = MOTION_FEATURES;
    const query = new Float32Array(N);
    const scaled = new Float32Array(N);
    const match = { frame: -1, cost: 0 };
    for (let f = stretch.from + 3; f < stretch.to; f += 17) {
      for (let i = 0; i < N; i++)
        query[i] =
          (table.scale[i] > 0 ? table.features[f * N + i] / table.scale[i] : 0) +
          table.mean[i] +
          0.01;
      searchMotionStretch(table, query, scaled, match, stretch.from, stretch.to - 1);
      let best = Infinity;
      let bestFrame = -1;
      for (let g = stretch.from; g < stretch.to; g++) {
        if (table.matchable[g] === 0) continue;
        let cost = 0;
        for (let i = 12; i < N; i++) cost += (table.features[g * N + i] - scaled[i]) ** 2;
        if (cost < best) {
          best = cost;
          bestFrame = g;
        }
      }
      expect(match.frame).toBe(bestFrame);
      expect(match.cost).toBeCloseTo(best, 5);
    }
    // nothing to land on: said, not guessed
    expect(searchMotionStretch(table, query, scaled, match, 5, 4).frame).toBe(-1);
  });
});

describe('a start straight ahead from a stand', () => {
  it('is the take that goes where the body is asked, not the one whose standing feet are nearest', () => {
    // a start of short slow steps from a square stance (the rig's own), and the start of the
    // walk asked from a stance with one foot 12 cm ahead and the other 12 cm behind
    // (with the feet's place counted whole, the short one wins on these two)
    const short: Going = { top: 0.9, stride: 0.99, steady: 3, stands: true };
    const goes: Going = { top: 1.4, stride: 1.4, steady: 3, stands: true, stagger: 0.12 };
    const table = buildMotionTable(
      parseMotionSet(file(take('short', short), take('goes', goes), take('main', MAIN))),
      rig().root,
      NAMES,
    );
    const layer = createMotionLayer({ root: rig().root, table });
    layer.on = true;
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.4 };
    const first: string[] = [];
    for (let i = 0; i < 90; i++) {
      layer.restore();
      layer.update(frame);
      frame.z += layer.velocity[1] / 60;
      if (layer.debug.take !== '' && first[first.length - 1] !== layer.debug.take)
        first.push(layer.debug.take);
    }
    expect(first[0]).toBe('goes');
  });
});

describe('where a stand ends', () => {
  /**
   * The start-and-stop take with its feet's contacts stated: both down, the left foot up
   * from one frame on for a third of a second.
   *
   * @param lift The frame the left foot is stated up from.
   * @returns The stand the take moves off from.
   */
  const standOf = (lift: number): { first: number; last: number; leaves: number } => {
    const walking = take('start', START);
    const left = new Array<number>(walking.frames).fill(1);
    const right = new Array<number>(walking.frames).fill(1);
    for (let f = lift; f < lift + 10; f++) left[f] = 0;
    // (and the steps after it, so that the walk reads as one)
    for (let f = lift + 10; f < walking.frames - 60; f++) {
      const beat = Math.floor((f - lift - 10) / 10) % 2;
      if (f % 10 < 6) (beat === 0 ? right : left)[f] = 0;
    }
    const table = buildMotionTable(
      parseMotionSet(file({ ...walking, contacts: { left, right } }, take('main', MAIN))),
      rig().root,
      NAMES,
    );
    const [stand] = table.gaits.stands;
    expect(stand.take).toBe(0);
    expect(stand.first).toBe(0);
    return stand;
  };

  it('is the frame before a foot is stated up, not a quarter of a second before it', () => {
    // the body is asked to go at 1 s (frame 30) and is at a tenth of a metre a second at
    // frame 33: still standing by its speed when the foot lifts
    const stand = standOf(33);
    expect(stand.last).toBe(32);
    expect(stand.leaves).toBeGreaterThan(0);
  });

  it('is where the body gets going when no foot is stated up until later', () => {
    // (a quarter of a metre a second at frame 36 on this take; the lift is stated at 50)
    const stand = standOf(50);
    expect(stand.last).toBeGreaterThanOrEqual(33);
    expect(stand.last).toBeLessThanOrEqual(38);
  });
});

describe("a steady stride's rate and the length of its steps", () => {
  it('lets the length of the steps make the difference, the rate staying within a few hundredths', () => {
    expect(motionStrideFor(1)).toBe(1);
    expect(motionRateFor(1)).toBe(1);
    const least = MOTION_STRIDE_SHORTEST * (1 - MOTION_RATE_NATURAL);
    const most = MOTION_STRIDE_LONGEST * (1 + MOTION_RATE_NATURAL);
    for (let ratio = least + 0.001; ratio < most; ratio += 0.01) {
      const rate = motionRateFor(ratio);
      expect(Math.abs(rate - 1)).toBeLessThanOrEqual(MOTION_RATE_NATURAL + 1e-9);
      expect(rate * motionStrideFor(ratio)).toBeCloseTo(ratio, 6);
      // (what is left to the rate is a quarter of the change: slower when slower)
      expect(Math.sign(rate - 1)).toBe(Math.sign(Math.round((ratio - 1) * 1e6)));
    }
  });

  it('takes the rate to its limit only where the steps can be made no shorter or longer', () => {
    const least = MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST;
    const most = MOTION_RATE_FASTEST * MOTION_STRIDE_LONGEST;
    for (let ratio = least + 0.001; ratio < most; ratio += 0.01) {
      const rate = motionRateFor(ratio);
      const stride = motionStrideFor(ratio);
      expect(rate * stride).toBeCloseTo(ratio, 6);
      if (Math.abs(rate - 1) > MOTION_RATE_NATURAL + 1e-9)
        expect([MOTION_STRIDE_SHORTEST, MOTION_STRIDE_LONGEST]).toContain(stride);
    }
    // beyond what both reach: at their limits, and no further
    expect(motionRateFor(0.5)).toBe(MOTION_RATE_SLOWEST);
    expect(motionStrideFor(0.5)).toBe(MOTION_STRIDE_SHORTEST);
    expect(motionRateFor(2)).toBe(MOTION_RATE_FASTEST);
    expect(motionStrideFor(2)).toBe(MOTION_STRIDE_LONGEST);
  });
});

describe('a steady walk under the motion layer', () => {
  const alone = buildMotionTable(parseMotionSet(file(take('main', MAIN))), rig().root, NAMES);

  it('is one take going round: no hop inside it, no curving away, its own cadence', () => {
    for (const speed of [1.2, 1.4]) {
      const held = hold(alone, speed, 24);
      expect([...held.takes.keys()]).toEqual(['main']);
      // every jump after it is under way is once round the loop (a loop is under 8 s)
      expect(held.loops).toBeGreaterThanOrEqual(2);
      expect(held.jumpsLate).toBeLessThanOrEqual(held.loops);
      expect(held.jumpsLate).toBeLessThanOrEqual(4);
      // the rate is the take's own within a few hundredths, and does not waver
      expect(Math.abs(held.rate[0] - 1)).toBeLessThanOrEqual(MOTION_RATE_NATURAL + 1e-3);
      expect(held.rate[1] - held.rate[0]).toBeLessThan(0.005);
      expect(held.stride[1] - held.stride[0]).toBeLessThan(0.005);
      expect(held.rate[0] * held.stride[0]).toBeCloseTo(speed / alone.gaits.stretches[0].pace, 2);
      // it goes at the speed asked (a walker moved after the update trails it by a frame)
      expect(Math.abs(held.speed / speed - 1)).toBeLessThan(0.04);
      expect(held.limited).toBe(false);
      // the take curves 4 degrees a second, 80 over this walk: the body's heading is its own
      expect(Math.abs((held.yaw * 180) / Math.PI)).toBeLessThan(6);
      // and going round the loop is not seen: no joint turns more sharply after it than
      // the take's own stride turns it anyway
      expect(held.turnAfterJump).toBeGreaterThan(0);
      expect(held.turnAfterJump).toBeLessThan(held.turnElsewhere * 1.2);
    }
  });

  it('is not searched for while it goes round', () => {
    const held = hold(alone, 1.4, 24);
    // (ten searches a second would be 240)
    expect(held.searches).toBeLessThan(12);
  });

  it('keeps the rate the take`s own inside the band, slows it only at the edge, and says when the speed is not covered', () => {
    const [band] = alone.gaits.bands;
    expect(band.from).toBeCloseTo(band.slowest * MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST, 5);
    expect(band.to).toBeCloseTo(band.fastest * MOTION_RATE_FASTEST * MOTION_STRIDE_LONGEST, 5);
    const pace = alone.gaits.stretches[0].pace;
    // inside: the steps' length makes the difference
    for (const speed of [1.2, 1.3, 1.45, 1.55]) {
      const held = hold(alone, speed, 10);
      expect(Math.abs(held.rate[1] - 1)).toBeLessThanOrEqual(MOTION_RATE_NATURAL + 1e-3);
      expect(Math.abs(held.rate[0] - 1)).toBeLessThanOrEqual(MOTION_RATE_NATURAL + 1e-3);
      expect(held.limited).toBe(false);
    }
    // near the edge: the steps as short as they go, the rate making up the rest, still covered
    const edge = hold(alone, band.from + 0.02, 10);
    expect(edge.stride[0]).toBeCloseTo(MOTION_STRIDE_SHORTEST, 2);
    expect(edge.rate[0]).toBeLessThan(0.9);
    expect(edge.rate[0]).toBeGreaterThanOrEqual(MOTION_RATE_SLOWEST - 1e-3);
    expect(edge.limited).toBe(false);
    // beyond: the game is told, and the body goes at the nearest speed covered
    const beyond = hold(alone, band.from - 0.2, 10);
    expect(beyond.limited).toBe(true);
    expect(beyond.given).toBeCloseTo(band.from, 5);
    expect(beyond.rate[0]).toBeCloseTo(MOTION_RATE_SLOWEST, 2);
    expect(
      Math.abs(beyond.speed - pace * MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST),
    ).toBeLessThan(0.05);
  });

  it('settles on the main steady take when the set marks the others as fallbacks, and stays', () => {
    const marked = buildMotionTable(
      parseMotionSet(
        file(
          take('start', START),
          take('main', MAIN),
          take('slow', { ...SLOW, fallback: true }),
          take('off-pace', { ...OFF_PACE, fallback: true }),
        ),
      ),
      rig().root,
      NAMES,
    );
    for (const speed of [1.2, 1.4]) {
      const held = hold(marked, speed, 24, 5);
      expect([...held.takes.keys()]).toEqual(['main']);
      expect(held.jumpsLate).toBeLessThanOrEqual(held.loops);
      expect(Math.abs(held.rate[0] - 1)).toBeLessThanOrEqual(MOTION_RATE_NATURAL + 1e-3);
    }
    // a speed the main take reaches only played well off its own rate: the fallback answers
    const slow = hold(marked, 1.0, 24, 5);
    expect([...slow.takes.keys()]).toEqual(['slow']);
    expect(Math.abs(slow.rate[0] - 1)).toBeLessThan(0.02);
  });

  it('leaves a curve take out of a walk straight ahead while a straight one reaches the speed', () => {
    // a walk round a gentle curve, 9 degrees a second, a little faster than the main take:
    // by its pace alone it would answer 1.6 m/s at a rate nearer its own
    const bend: Going = { top: 1.55, stride: 1.55, steady: 8, curve: (9 * Math.PI) / 180 };
    const table = buildMotionTable(
      parseMotionSet(file(take('start', START), take('main', MAIN), take('bend', bend))),
      rig().root,
      NAMES,
    );
    const curve = table.gaits.stretches.find((each) => table.data.takes[each.take].name === 'bend');
    expect(curve?.from).toBeGreaterThanOrEqual(0);
    expect(Math.abs(((curve?.turn ?? 0) * FPS * 180) / Math.PI - 9)).toBeLessThan(1);
    for (const speed of [1.3, 1.5, 1.6]) {
      const held = hold(table, speed, 16, 5);
      expect([...held.takes.keys()]).toEqual(['main']);
      expect(held.limited).toBe(false);
    }
    // a speed the straight take cannot be made to reach: the curve answers, its turning left out
    const beyond = hold(table, 1.8, 16, 5);
    expect([...beyond.takes.keys()]).toEqual(['bend']);
    expect(Math.abs((beyond.yaw * 180) / Math.PI)).toBeLessThan(6);
    // asked round a bend the curve's way (the way asked swung 20 degrees a second, the
    // walker steered after it as a game steers): the curve take may answer
    const round = (side: number): number => {
      const layer = createMotionLayer({ root: rig().root, table });
      layer.on = true;
      const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.6 };
      let onBend = 0;
      for (let i = 0; i < 14 * 60; i++) {
        const way = (side * Math.max(0, i / 60 - 5) * 20 * Math.PI) / 180;
        frame.vx = Math.sin(way) * 1.6;
        frame.vz = Math.cos(way) * 1.6;
        layer.restore();
        layer.update(frame);
        frame.x += layer.velocity[0] / 60;
        frame.z += layer.velocity[1] / 60;
        const ahead = Math.atan2(Math.sin(way - frame.yaw), Math.cos(way - frame.yaw));
        const want = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, ahead * 2));
        const takes = layer.carried[2];
        const steer =
          want > 0
            ? Math.max(0, want - Math.max(0, takes))
            : Math.min(0, want - Math.min(0, takes));
        frame.yaw += (takes + steer) / 60;
        if (i >= 6 * 60 && layer.debug.take === 'bend') onBend += 1 / 60;
      }
      return onBend;
    };
    expect(round(Math.sign(curve?.turn ?? 1))).toBeGreaterThan(3);
    expect(round(-Math.sign(curve?.turn ?? 1))).toBeLessThan(1);
    // and a set with no straighter walk goes round the curve, as before
    const only = buildMotionTable(parseMotionSet(file(take('bend', bend))), rig().root, NAMES);
    expect([...hold(only, 1.5, 16, 5).takes.keys()]).toEqual(['bend']);
  });

  it('without the marks goes round the take whose own pace is nearest', () => {
    const plain = buildMotionTable(
      parseMotionSet(
        file(
          take('start', START),
          take('main', MAIN),
          take('slow', SLOW),
          take('off-pace', OFF_PACE),
        ),
      ),
      rig().root,
      NAMES,
    );
    expect([...hold(plain, 1.2, 16, 5).takes.keys()]).toEqual(['off-pace']);
    expect([...hold(plain, 1.45, 16, 5).takes.keys()]).toEqual(['main']);
    expect([...hold(plain, 1.0, 16, 5).takes.keys()]).toEqual(['slow']);
  });

  it('follows a speed that changes a little on the take it is on, by the length of its steps', () => {
    const marked = buildMotionTable(
      parseMotionSet(
        file(
          take('start', START),
          take('main', MAIN),
          take('near', { ...MAIN, top: 1.3, curve: 0 }),
        ),
      ),
      rig().root,
      NAMES,
    );
    const { root } = rig();
    const layer = createMotionLayer({ root, table: marked });
    layer.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.45 };
    const seen = new Set<string>();
    let jumps = 0;
    let loops = 0;
    for (let i = 0; i < 20 * 60; i++) {
      // 1.45 m/s, then swung between 1.33 and 1.45 every two seconds
      const t = i * dt;
      frame.vz = t < 6 ? 1.45 : Math.floor(t / 2) % 2 === 0 ? 1.33 : 1.45;
      layer.restore();
      layer.update(frame);
      frame.z += layer.velocity[1] * dt;
      if (t === 6 - dt || Math.abs(t - 6) < dt / 2) {
        jumps = layer.debug.jumps;
        loops = layer.debug.loops;
      }
      if (t > 6) seen.add(layer.debug.take);
    }
    expect([...seen]).toEqual(['main']);
    expect(layer.debug.jumps - jumps).toBe(layer.debug.loops - loops);
  });

  it('plays on from the same frame when the rest of its set arrives', () => {
    const { root } = rig();
    const first = buildMotionTable(
      parseMotionSet(file(take('start', START), take('main', MAIN))),
      root,
      NAMES,
    );
    const whole = buildMotionTable(
      parseMotionSet(file(take('start', START), take('extra', SLOW), take('main', MAIN))),
      root,
      NAMES,
    );
    let jumpsBefore = -1;
    let frameBefore = -1;
    let jumpsAfter = -1;
    let frameAfter = -1;
    const held = hold(first, 1.4, 12, 4, (layer, step) => {
      if (step === 420) {
        jumpsBefore = layer.debug.jumps;
        frameBefore = layer.debug.frame;
        layer.setTable(whole);
      }
      if (step === 421) {
        jumpsAfter = layer.debug.jumps;
        frameAfter = layer.debug.frame;
      }
    });
    expect(held.layer.table).toBe(whole);
    expect([...held.takes.keys()]).toEqual(['main']);
    // no jump at the swap, and the next frame of the same take
    expect(jumpsAfter).toBe(jumpsBefore);
    expect(Math.abs(frameAfter - frameBefore)).toBeLessThanOrEqual(1);
  });

  it('moves over to its stretch only when the host lets it look', () => {
    const table = buildMotionTable(
      parseMotionSet(file(take('start', START), take('main', MAIN))),
      rig().root,
      NAMES,
    );
    const run = (answer: boolean): { takes: Set<string>; searches: number; musts: number } => {
      let musts = 0;
      const layer = createMotionLayer({
        root: rig().root,
        table,
        mayLook: (must) => {
          if (must) musts += 1;
          return answer;
        },
      });
      layer.on = true;
      const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.4 };
      const takes = new Set<string>();
      for (let i = 0; i < 6 * 60; i++) {
        layer.update(frame);
        frame.z += layer.velocity[1] / 60;
        if (i > 4 * 60) takes.add(layer.debug.take);
      }
      return { takes, searches: layer.debug.searches, musts };
    };
    const allowed = run(true);
    expect([...allowed.takes]).toEqual(['main']);
    // told no every time: only the searches that cannot wait are made
    const refused = run(false);
    expect(refused.searches).toBe(refused.musts);
  });
});

/** A slow walk as it was performed: 0.92 m/s at 93 steps a minute; the set plays it 1.26 times faster and marks it a fallback. */
const STROLL: Going = { top: 0.92, stride: 1.19, steady: 9, retime: 1.26, fallback: true };
/** A walk in short quick steps: 0.95 m/s at 116 steps a minute as performed, played 1.08 times faster, a fallback. */
const QUICK: Going = { top: 0.95, stride: 0.98, steady: 8, retime: 1.08, fallback: true };

describe('a slow pace asked of a set whose slow walks are retimed', () => {
  const build = (...goings: [string, Going][]): MotionTable =>
    buildMotionTable(
      parseMotionSet(file(...goings.map(([name, going]) => take(name, going)))),
      rig().root,
      NAMES,
    );
  const set = build(['start', START], ['main', MAIN], ['stroll', STROLL], ['quick', QUICK]);
  const stretchOf = (
    table: MotionTable,
    name: string,
  ): MotionTable['gaits']['stretches'][number] => {
    const found = table.gaits.stretches.find(
      (stretch) => table.data.takes[stretch.take].name === name && stretch.from >= 0,
    );
    if (found === undefined) throw new Error(`no steady stretch of ${name}`);
    return found;
  };

  it('reads the pace a retimed take was performed at, and counts the band from it', () => {
    const stroll = stretchOf(set, 'stroll');
    // stored 1.26 times faster than performed; played at 1 / 1.26 it is the performance
    expect(Math.abs(stroll.pace - STROLL.top * 1.26)).toBeLessThan(0.04);
    expect(stroll.performed).toBeCloseTo(1 / 1.26, 2);
    expect(Math.abs(stroll.cadence * stroll.performed - 93)).toBeLessThan(3);
    expect(stretchOf(set, 'main').performed).toBe(1);
    expect(set.data.retimed).toBeDefined();
    expect(set.data.retimed?.[set.data.takes[stroll.take].first + 60]).toBeCloseTo(1.26, 2);
    expect(set.data.retimed?.[set.data.takes[stretchOf(set, 'main').take].first + 60]).toBe(1);
    // the band reaches down from the slowest walk as performed, not as stored
    const [band] = set.gaits.bands;
    expect(band.from).toBeLessThan(
      STROLL.top * MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST + 0.03,
    );
    expect(band.from).toBeLessThan(
      band.slowest * MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST - 0.05,
    );
    // a factor the file says is already in its frames is read the same way
    const applied = build(['main', MAIN], ['stroll', { ...STROLL, applied: true }]);
    expect(stretchOf(applied, 'stroll').performed).toBeCloseTo(1 / 1.26, 2);
    expect(Math.abs(stretchOf(applied, 'stroll').pace - STROLL.top * 1.26)).toBeLessThan(0.04);
  });

  it('answers it with the slow walk as performed: fewer steps a minute, not shorter quick ones', () => {
    for (const speed of [0.85, 0.92]) {
      const held = hold(set, speed, 24, 5);
      expect([...held.takes.keys()]).toEqual(['stroll']);
      const stroll = stretchOf(set, 'stroll');
      // played as performed, the stride within a few hundredths of the performer's own rate
      expect(held.own[0]).toBe(stroll.performed);
      expect(held.own[1]).toBe(stroll.performed);
      expect(Math.abs(held.rate[0] / stroll.performed - 1)).toBeLessThanOrEqual(
        MOTION_RATE_NATURAL + 1e-3,
      );
      expect(held.rate[1] - held.rate[0]).toBeLessThan(0.005);
      // about 90 steps a minute at its own length of step, where the quick take is over 110
      const cadence = stroll.cadence * held.rate[0];
      expect(cadence).toBeGreaterThan(84);
      expect(cadence).toBeLessThan(97);
      expect(held.stride[0]).toBeGreaterThan(0.9);
      expect(Math.abs(held.speed / speed - 1)).toBeLessThan(0.04);
      expect(held.limited).toBe(false);
      // one take going round, as any steady walk
      expect(held.loops).toBeGreaterThanOrEqual(2);
      expect(held.jumpsLate).toBeLessThanOrEqual(held.loops);
    }
  });

  it('never counts a get-up among the paces of a walk', () => {
    // (a body crawling to its feet at a third of a metre a second reads as a slow walk)
    const rise = { ...take('rise', { top: 0.32, stride: 0.5, steady: 4 }), module: 'getups' };
    const plain = buildMotionTable(parseMotionSet(file(take('main', MAIN))), rig().root, NAMES);
    const withRise = buildMotionTable(
      parseMotionSet(file(take('main', MAIN), rise), { modules: ['walk', 'getups'] }),
      rig().root,
      NAMES,
    );
    expect(withRise.data.takes.map((each) => each.name)).toEqual(['main', 'rise']);
    expect(
      withRise.gaits.stretches.some((each) => withRise.data.takes[each.take].name === 'rise'),
    ).toBe(true);
    const [band] = withRise.gaits.bands;
    expect(band.slowest).toBe(plain.gaits.bands[0].slowest);
    expect(band.from).toBe(plain.gaits.bands[0].from);
    expect(band.frames).toBe(plain.gaits.bands[0].frames);
    expect(band.cadence).toBe(plain.gaits.bands[0].cadence);
    // the same take in the walking part does count: that is what the part's name is for
    const asWalk = buildMotionTable(
      parseMotionSet(file(take('main', MAIN), { ...rise, module: 'walk' })),
      rig().root,
      NAMES,
    );
    expect(asWalk.gaits.bands[0].frames).toBeGreaterThan(band.frames);
  });

  it('plays the slow walk from the frames the file stores: the performance itself', () => {
    // the same file with its retimes taken off: the takes as they were performed
    const takes = [take('start', START), take('main', MAIN), take('stroll', STROLL)];
    const asPerformed = parseMotionSet(
      file(
        ...takes.map((each) => {
          const copy = { ...each };
          delete copy.retime;
          return copy;
        }),
      ),
    );
    const table = buildMotionTable(parseMotionSet(file(...takes)), rig().root, NAMES);
    const stored = table.data.asRead;
    expect(stored).toBeDefined();
    if (stored === undefined) return;
    const stroll = asPerformed.takes.find((each) => each.name === 'stroll');
    const strollNow = table.data.takes.find((each) => each.name === 'stroll');
    if (stroll === undefined || strollNow === undefined) throw new Error('no stroll');
    const { root, bones } = rig();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 0.92 };
    const J = table.data.joints.length;
    const q = new Quaternion();
    const a = new Quaternion();
    const b = new Quaternion();
    let jumps = 0;
    let since = 0;
    let compared = 0;
    let furthest = 0;
    for (let i = 0; i < 20 * 60; i++) {
      layer.restore();
      layer.update(frame);
      frame.z += layer.velocity[1] / 60;
      since = layer.debug.jumps === jumps ? since + 1 : 0;
      jumps = layer.debug.jumps;
      // (two seconds after a jump nothing of its carried pose is left)
      if (since < 120 || layer.debug.take !== 'stroll' || layer.debug.own === 1) continue;
      const at = layer.cursor;
      const f0 = Math.floor(at);
      const f1 = Math.min(strollNow.last, f0 + 1);
      // the moment of the performance this frame stands for, in the take as performed
      const moment =
        stored.at[f0] + (stored.at[f1] - stored.at[f0]) * (at - f0) - stored.at[strollNow.first];
      const g0 = stroll.first + Math.floor(moment);
      const g1 = Math.min(stroll.last, g0 + 1);
      for (const name of [
        'LeftLeg',
        'LeftShin',
        'LeftFoot',
        'RightLeg',
        'RightShin',
        'RightFoot',
      ]) {
        const j = table.data.joints.indexOf(name);
        a.fromArray(asPerformed.rotations, (g0 * J + j) * 4);
        b.fromArray(asPerformed.rotations, (g1 * J + j) * 4);
        q.copy(a).slerp(b, moment - Math.floor(moment));
        furthest = Math.max(furthest, q.angleTo((bones.get(name) as Bone).quaternion));
      }
      compared += 1;
    }
    expect(compared).toBeGreaterThan(300);
    // (a thousandth of a radian is 0.06 degrees; the sped-up copy played slowly is degrees off at a foot's landing)
    expect(furthest).toBeLessThan(1e-3);
  });

  it('plays a slow start and a slow stop as performed too, and the main band as the set stores them', () => {
    // a start, a slow walk and a stop, performed at 0.92 m/s and played 1.3 times faster by the set
    const slowly: Going = { top: 0.92, stride: 1.19, steady: 5, stands: true, retime: 1.3 };
    const table = buildMotionTable(
      parseMotionSet(file(take('slowly', slowly), take('main', MAIN))),
      rig().root,
      NAMES,
    );
    const retimed = table.data.retimed;
    if (retimed === undefined) throw new Error('no retime read');
    const walk = (speed: number): { edges: number; asPerformed: number; offPace: number } => {
      const layer = createMotionLayer({ root: rig().root, table });
      layer.on = true;
      const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
      const seen = { edges: 0, asPerformed: 0, offPace: 0 };
      for (let i = 0; i < 12 * 60; i++) {
        // stand, go from 1 s, stand from 7 s
        frame.vz = i >= 60 && i < 7 * 60 ? speed : 0;
        layer.restore();
        layer.update(frame);
        frame.z += layer.velocity[1] / 60;
        const at = layer.debug.at;
        if (at < 0 || layer.debug.take !== 'slowly') continue;
        // a frame of its move-off or of its slow-down, where the set has made it faster
        if (table.gaits.stretchOf[at] >= 0 || !(retimed[at] > 1.005)) continue;
        seen.edges += 1;
        if (layer.debug.own < 1) {
          seen.asPerformed += 1;
          // as slow as the set made it fast, frame by frame, and the rate with it
          seen.offPace = Math.max(
            seen.offPace,
            Math.abs(layer.debug.own - 1 / retimed[at]),
            Math.abs(layer.debug.rate / layer.debug.own - 1),
          );
        }
      }
      return seen;
    };
    // the slow band: every such frame at the pace it was performed at
    const slow = walk(0.9);
    expect(slow.edges).toBeGreaterThan(40);
    // (all but the frame or two at each end, where the frame said is the one played next)
    expect(slow.edges - slow.asPerformed).toBeLessThan(8);
    // (the frame said is the one played next, a few hundredths on; the rate eases the stride's own share in)
    expect(slow.offPace).toBeLessThan(0.06);
    // the main band: the same take's start and stop exactly as the set stores them
    const brisk = walk(1.4);
    expect(brisk.edges).toBeGreaterThan(20);
    expect(brisk.asPerformed).toBe(0);
  });

  it('leaves the main band to the main take, at its own rate', () => {
    for (const speed of [1.2, 1.4, 1.55]) {
      const held = hold(set, speed, 24, 5);
      expect([...held.takes.keys()]).toEqual(['main']);
      expect(held.own).toEqual([1, 1]);
      expect(Math.abs(held.rate[0] - 1)).toBeLessThanOrEqual(MOTION_RATE_NATURAL + 1e-3);
    }
  });

  it('plays the main band exactly as a set with the slow walk kept out of its own pace does', () => {
    const kept = build(
      ['start', START],
      ['main', MAIN],
      ['stroll', { ...STROLL, asPerformed: false }],
      ['quick', { ...QUICK, asPerformed: false }],
    );
    for (const speed of [1.2, 1.4]) {
      const now = hold(set, speed, 12, 0);
      const before = hold(kept, speed, 12, 0);
      expect(now.layer.debug.take).toBe(before.layer.debug.take);
      expect(now.layer.cursor).toBe(before.layer.cursor);
      expect(now.jumps).toBe(before.jumps);
      expect(now.speed).toBe(before.speed);
    }
  });

  it('behaves as before on a set that says a take is never played as performed, or states no retime', () => {
    const kept = build(
      ['start', START],
      ['main', MAIN],
      ['stroll', { ...STROLL, asPerformed: false }],
      ['quick', { ...QUICK, asPerformed: false }],
    );
    for (const stretch of kept.gaits.stretches) expect(stretch.performed).toBe(1);
    const [band] = kept.gaits.bands;
    expect(band.from).toBeCloseTo(band.slowest * MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST, 5);
    const held = hold(kept, 0.92, 16, 5);
    expect(held.own).toEqual([1, 1]);
    // (the quick take as stored: its steps made shorter, as the fault was)
    expect([...held.takes.keys()]).toEqual(['quick']);
    const plain = build(['start', START], ['main', MAIN], ['slow', { ...SLOW, fallback: true }]);
    expect(plain.data.retimed).toBeUndefined();
    for (const stretch of plain.gaits.stretches) expect(stretch.performed).toBe(1);
  });

  it('changes take between the slow pace and the main one once, at the same place of the stride', () => {
    // (1.2 m/s is one the slow take reaches as the set stores it, sped up: the main take answers all the same)
    for (const brisk of [1.4, 1.2]) {
      const { root, bones } = rig();
      const layer = createMotionLayer({ root, table: set });
      layer.on = true;
      const dt = 1 / 60;
      const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0.9 };
      const last = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
      const order: string[] = [];
      let jumps = 0;
      let loops = 0;
      let sinceChange = Infinity;
      let turnAtChange = 0;
      let turnElsewhere = 0;
      for (let i = 0; i < 24 * 60; i++) {
        const t = i * dt;
        frame.vz = t < 8 ? 0.9 : t < 16 ? brisk : 0.9;
        layer.restore();
        layer.update(frame);
        frame.z += layer.velocity[1] * dt;
        if (Math.abs(t - 5) < dt / 2) {
          jumps = layer.debug.jumps;
          loops = layer.debug.loops;
        }
        const name = layer.debug.take;
        if (t > 5 && order[order.length - 1] !== name) {
          order.push(name);
          if (order.length > 1) sinceChange = 0;
        } else sinceChange += dt;
        for (const [joint, b] of bones) {
          const before = last.get(joint) as Quaternion;
          const turned = before.angleTo(b.quaternion);
          if (t > 5 && sinceChange < 0.25) turnAtChange = Math.max(turnAtChange, turned);
          else if (t > 5) turnElsewhere = Math.max(turnElsewhere, turned);
          before.copy(b.quaternion);
        }
      }
      expect(order).toEqual(['stroll', 'main', 'stroll']);
      // one jump for each change of take; every other jump is once round a loop
      expect(layer.debug.jumps - jumps - (layer.debug.loops - loops)).toBe(2);
      // and the change is carried: no joint turns much more sharply at it than a stride turns it anyway
      expect(turnAtChange).toBeGreaterThan(0);
      expect(turnAtChange).toBeLessThan(turnElsewhere * 1.5);
    }
  });
});

describe("a start in the set's run, in step and at speed (enterRun)", () => {
  /** A run: 3.4 m/s in strides of 2.5 m; and a start, a run and a stop. */
  const RUN: Going = { top: 3.4, stride: 2.5, steady: 6 };
  const table = buildMotionTable(
    parseMotionSet(
      file(
        { ...take('run', RUN), module: 'run' },
        { ...take('run_start', { ...RUN, steady: 3, stands: true }), module: 'run' },
      ),
    ),
    rig().root,
    NAMES,
  );

  /**
   * Hold the stick at 3.4 m/s for a second and a half.
   *
   * @param foot The foot named to `enterRun` before the first update, or -1 for none.
   * @param ahead Seconds until it comes down.
   * @returns The takes played, the speed in the first tenth of a second, and the step at which each foot first comes down.
   */
  const ran = (
    foot: number,
    ahead: number,
  ): { takes: string[]; early: number; lands: number[]; jumps: number; first: string } => {
    let first = '';
    const lands = [-1, -1];
    const was = [1, 1];
    let early = 0;
    const held = hold(table, 3.4, 1.5, 0, (layer, step) => {
      if (step === 0 && foot >= 0) layer.enterRun(foot, ahead, 3.4);
      if (step === 6) early = Math.hypot(layer.velocity[0], layer.velocity[1]);
      // (what the body is doing at the frame the first update left it on)
      if (step === 1)
        first = layer.table.gaits.level[layer.debug.at] === 1 ? layer.debug.gait : 'not steady';
      for (let k = 0; k < 2; k++) {
        if (step > 0 && lands[k] < 0 && was[k] === 0 && layer.contacts[k] === 1)
          lands[k] = step - 1;
        if (step > 0) was[k] = layer.contacts[k];
      }
    });
    return { takes: [...held.takes.keys()], early, lands, jumps: held.jumps, first };
  };

  it('has a steady run with a loop to enter', () => {
    const stretch = table.gaits.stretches.find((each) => each.from >= 0);
    expect(stretch).toBeDefined();
    expect(Math.abs((stretch?.pace ?? 0) - RUN.top)).toBeLessThan(0.1);
  });

  it('without it a standing body moves off by the take that starts from a stand', () => {
    const plain = ran(-1, 0);
    expect(plain.takes[0]).toBe('run_start');
    expect(plain.first).toBe('not steady');
    // (a tenth of a second on it has not got going)
    expect(plain.early).toBeLessThan(1);
  });

  it('with it the body is on the steady run from its first frame, at speed, and the foot named comes down when said', () => {
    for (const foot of [0, 1])
      for (const ahead of [0.1, 0.2, 0.3]) {
        const run = ran(foot, ahead);
        // never a move-off from a stand: a steady run's frame from the first update on
        // (the stick figure's stride has no flight, so the reading calls its gait a walk:
        // a set without a run in that sense is entered on the steady stride of the gait asked)
        expect(run.first).toBe('walk');
        // at speed within a tenth of a second (a move-off is at walking pace then)
        expect(Math.abs(run.early / 3.4 - 1)).toBeLessThan(0.08);
        // the foot named comes down `ahead` seconds on (a step of the test is 1/60 s)
        expect(Math.abs(run.lands[foot] - ahead * 60)).toBeLessThanOrEqual(2);
      }
  });

  it('is forgotten by a layer that is shut at its next update', () => {
    const { root } = rig();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    layer.gate = 0;
    layer.enterRun(1, 0.2, 3.4);
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 3.4 };
    layer.update(frame);
    layer.gate = 1;
    layer.update(frame);
    // (it moves off as from a stand)
    expect(layer.debug.take).toBe('run_start');
  });

  it('asked a way 45 degrees off its heading as it enters, it keeps its speed: it is not taken for a body that has only begun to move', () => {
    for (const side of [1, -1]) {
      const { root, bones } = rig();
      const layer = createMotionLayer({ root, table });
      layer.on = true;
      const dt = 1 / 60;
      const way = (side * Math.PI) / 4;
      const frame = { dt, x: 0, z: 0, yaw: 0, vx: Math.sin(way) * 3.4, vz: Math.cos(way) * 3.4 };
      const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
      layer.enterRun(1, 0.2, 3.4);
      let slowest = Infinity;
      let stood = 0;
      for (let i = 0; i < 60; i++) {
        layer.restore();
        for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
        layer.update(frame);
        frame.x += layer.velocity[0] * dt;
        frame.z += layer.velocity[1] * dt;
        frame.yaw += layer.velocity[2] * dt;
        if (i >= 2) slowest = Math.min(slowest, Math.hypot(layer.velocity[0], layer.velocity[1]));
        if (layer.debug.gait === 'stand') stood += 1;
      }
      // never back on a frame that stands (a move-off's first frames), never under half speed
      expect(stood).toBe(0);
      expect(slowest).toBeGreaterThan(1.7);
    }
  });
});

describe('every take played as performed (`takesPlayed`, a trial, off unless told)', () => {
  const alone = buildMotionTable(parseMotionSet(file(take('main', MAIN))), rig().root, NAMES);
  const pace = alone.gaits.stretches[0].pace;

  it("is left at 'fitted' unless the layer is told, and the layer keeps what it is told", () => {
    expect(createMotionLayer({ root: rig().root, table: alone }).takesPlayed).toBe('fitted');
    const told = createMotionLayer({ root: rig().root, table: alone, takesPlayed: 'performed' });
    expect(told.takesPlayed).toBe('performed');
  });

  it("told 'performed', a walk asked 8 hundredths slower or faster than its take goes at the take's own pace, its clock and its steps the performer's at every update, where 'fitted' changes them", () => {
    for (const speed of [pace * 0.92, pace * 1.08]) {
      // as ever: the steps and the clock between them make up the difference
      const fitted = hold(alone, speed, 10);
      expect(Math.abs(fitted.rate[0] * fitted.stride[0] - 1)).toBeGreaterThan(0.05);
      expect(Math.abs(fitted.speed / speed - 1)).toBeLessThan(0.04);
      const performed = hold(alone, speed, 10, 4, (layer) => {
        layer.takesPlayed = 'performed';
      });
      expect(performed.rate[0]).toBeCloseTo(1, 6);
      expect(performed.rate[1]).toBeCloseTo(1, 6);
      expect(performed.stride[0]).toBe(1);
      expect(performed.stride[1]).toBe(1);
      expect(Math.abs(performed.speed / pace - 1)).toBeLessThan(0.04);
      expect([...performed.takes.keys()]).toEqual(['main']);
    }
  });

  it("told 'performed', the steps' length and the turn's size a caller dials reach no take, where 'fitted' plays them", () => {
    const plain = hold(alone, pace, 10, 4, (layer) => {
      layer.takesPlayed = 'performed';
    });
    const dialled = hold(alone, pace, 10, 4, (layer) => {
      layer.takesPlayed = 'performed';
      layer.stride = 1.25;
      layer.turnScale = 1.4;
    });
    expect(dialled.speed).toBeCloseTo(plain.speed, 6);
    expect(dialled.yaw).toBeCloseTo(plain.yaw, 6);
    // (the same dial with the takes fitted: the steps are a quarter longer)
    const fitted = hold(alone, pace, 10, 4, (layer) => {
      layer.stride = 1.25;
    });
    expect(fitted.speed).toBeGreaterThan(plain.speed * 1.15);
  });
});
