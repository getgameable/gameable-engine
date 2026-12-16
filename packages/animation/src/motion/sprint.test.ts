import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createDirectedWalk } from './directedWalk';
import {
  GAIT_RUN,
  GAIT_SPRINT,
  GAIT_STAND,
  GAIT_WALK,
  MOTION_RATE_FASTEST,
  MOTION_RATE_FASTEST_BESIDE_SPRINT,
  MOTION_RATE_SLOWEST,
  MOTION_SERVES,
  motionPaceFor,
  motionRateFastest,
  type MotionBand,
  type MotionPace,
} from './gait';
import { decodeMotionSet, encodeMotionSet, MOTION_MODULE_ORDER } from './motionBinary';
import {
  buildMotionTable,
  MOTION_STOP_RATE_LEAST,
  motionCost,
  parseMotionSet,
  searchMotion,
  type MotionRigNames,
  type MotionSetSource,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

/**
 * The sprint band. A set marks its sprint by a part of its own, `sprint`: a fast run and a
 * flat-out sprint, each with a start from a stand and a steady stretch to go round, and the
 * sprint's own stop. Beside it the set has a walk and a run, as any set has. Read without
 * that part, the same walk and run are the set every test before this one knows.
 */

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
  /** The part of the set it is in. */
  module: string;
  /** Its steady speed, metres a second; metres a stride; the share of a stride a foot is down. */
  top: number;
  stride: number;
  duty: number;
  /** Seconds it stands and then speeds up first (0: it begins at its speed). */
  stands?: number;
  up?: number;
  /** Seconds at its steady speed. */
  steady: number;
  /** Seconds it takes to slow to a stand, which it then keeps two seconds (0: it ends at its speed). */
  slow?: number;
  /** Whether the set marks it a fallback. */
  fallback?: boolean;
  /**
   * How much its speed rises and falls through each stride, as a share (twice a stride, as a
   * performer's does with each step); nothing: it goes at one speed.
   */
  sway?: number;
}

/** A walk: a foot down six tenths of its stride. */
const WALK = { module: 'walk', top: 1.2, stride: 1.2, duty: 0.6, stands: 1, up: 1, slow: 1 };
/** A run: both feet off the floor between steps, 180 steps a minute at 3.6 m/s. */
const RUN = { module: 'run', top: 3.6, stride: 2.4, duty: 0.35, stands: 1, up: 1, slow: 1 };
/** A fast run and a sprint, on steps of 1.5 m: 216 and 256 steps a minute. */
const FAST = { module: 'sprint', top: 5.4, stride: 3, duty: 0.28 };
const SPRINT = { module: 'sprint', top: 6.4, stride: 3, duty: 0.28 };

/**
 * A take: (stand, speed up,) steady, (slow down, stand). The feet step under the hips with
 * the body's own speed, so a planted foot is still in the world.
 *
 * @param name The take's name.
 * @param going How it goes.
 * @returns The take, as a file states it.
 */
function take(name: string, going: Going): MotionTakeSource {
  const { module, top, stride, duty, steady } = going;
  const stands = going.stands ?? 0;
  const up = going.up ?? 0;
  const slow = going.slow ?? 0;
  const frames = Math.round((stands + up + steady + slow + (slow > 0 ? 2 : 0)) * FPS);
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const rising = up > 0 ? Math.min(1, Math.max(0, (t - stands) / up)) : 1;
    const falling = slow > 0 ? Math.min(1, Math.max(0, (t - stands - up - steady) / slow)) : 0;
    const even = top * rising * (1 - falling);
    const speed =
      going.sway === undefined ? even : even * (1 + going.sway * Math.sin(4 * Math.PI * phase));
    z += speed / FPS;
    phase = (phase + speed / FPS / stride) % 1;
    root.push(0, HIPS_Y, z);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, speed / Math.max(0.01, top));
      const reach = ((duty * stride) / 2) * amount;
      const angles =
        p < duty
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
    module,
    fps: FPS,
    frames,
    bones,
    root,
    // (as a set's sprint takes come: their path already brought to their feet)
    ...(module === 'sprint' ? { travelOverFeet: { applied: true } } : {}),
    ...(going.fallback === true ? { fallback: true } : {}),
  };
}

/**
 * The walk and the run every set has.
 *
 * @returns The two takes.
 */
const everyday = (): MotionTakeSource[] => [
  take('walk', { ...WALK, steady: 4 }),
  take('run', { ...RUN, steady: 4 }),
];

/**
 * The sprint part: a fast run and a sprint, each with a start and a loop; the sprint's stop.
 *
 * @returns The five takes.
 */
const sprintPart = (): MotionTakeSource[] => [
  take('fast_start', { ...FAST, stands: 1, up: 2, steady: 1.5 }),
  take('fast_loop', { ...FAST, steady: 3 }),
  take('sprint_start', { ...SPRINT, stands: 1, up: 2.5, steady: 1.5 }),
  take('sprint_loop', { ...SPRINT, steady: 3 }),
  take('sprint_stop', { ...SPRINT, steady: 1.5, slow: 1.2 }),
];

/**
 * A table of the takes given, read on the test's rig.
 *
 * @param takes The takes.
 * @returns The table.
 */
function tableOf(takes: MotionTakeSource[]): MotionTable {
  const data = parseMotionSet({ format: 'soma-motion', version: 1, name: 'sprint', takes });
  return buildMotionTable(data, rig().root, NAMES);
}

/**
 * A gait's band on a table.
 *
 * @param table The table.
 * @param gait The gait's code.
 * @returns The band.
 */
function bandOf(table: MotionTable, gait: number): MotionBand {
  const band = table.gaits.bands.find((b) => b.gait === gait);
  if (band === undefined) throw new Error(`the set has no band for gait ${String(gait)}`);
  return band;
}

/** What a body under a stick did. */
interface Went {
  /** The takes it played, in order (each named once per stretch on it). */
  takes: string[];
  /** The gait it was in, the rate its strides were played at and its speed, over the last second. */
  gait: string;
  rate: number;
  speed: number;
  /** The fastest its strides were ever played. */
  fastest: number;
  /** What the layer said of the speed asked, last. */
  pace: MotionPace;
  /** How many times a loop was gone round. */
  loops: number;
  /** The gaits the layer said it was moved in, by code. */
  gaits: Set<number>;
  /** Seconds from the last step of the script to 0 until the body stood (Infinity: never). */
  stoodAfter: number;
}

/**
 * A body under a stick: the speed asked from each second on; the walker is carried by the
 * take.
 *
 * @param table The set.
 * @param script `[second, metres a second]` steps.
 * @param seconds How long.
 * @param style The style of its stop, when the test states one (else the layer's own).
 * @returns What it did.
 */
function go(
  table: MotionTable,
  script: [number, number][],
  seconds: number,
  style?: 'gradual' | 'hard' | 'plain',
): Went {
  const { root, bones } = rig();
  const layer = createMotionLayer({ root, table, ...(style ? { stopStyle: style } : {}) });
  layer.on = true;
  const dt = 1 / 60;
  const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  const out: Went = {
    takes: [],
    gait: '',
    rate: 0,
    speed: 0,
    fastest: 0,
    pace: { gait: 0, asked: 0, given: 0, limited: false },
    loops: 0,
    gaits: new Set(),
    stoodAfter: Infinity,
  };
  const n = Math.round(seconds * 60);
  const lastStep = script[script.length - 1];
  let rates = 0;
  let from = 0;
  for (let i = 0; i < n; i++) {
    const t = i * dt;
    let asked = 0;
    for (const [at, speed] of script) if (t >= at - 1e-9) asked = speed;
    for (const [name, b] of bones) b.quaternion.copy(rest.get(name) ?? b.quaternion);
    frame.vz = asked;
    layer.update(frame);
    frame.x += layer.velocity[0] * dt;
    frame.z += layer.velocity[1] * dt;
    const name = layer.engaged ? layer.debug.take : '';
    if (name !== '' && out.takes[out.takes.length - 1] !== name) out.takes.push(name);
    if (asked > 0) {
      out.gaits.add(layer.pace.gait);
      out.fastest = Math.max(out.fastest, layer.debug.rate);
    }
    if (i === n - 61) from = frame.z;
    if (i >= n - 60) rates += layer.debug.rate;
    if (lastStep[1] === 0 && t >= lastStep[0] && out.stoodAfter === Infinity) {
      const still = Math.hypot(layer.velocity[0], layer.velocity[1]) < 0.05;
      if (still && layer.debug.gait === 'stand') out.stoodAfter = t - lastStep[0];
    }
  }
  out.gait = layer.debug.gait;
  out.rate = rates / 60;
  out.speed = frame.z - from;
  out.pace = { ...layer.pace };
  out.loops = layer.debug.loops;
  return out;
}

describe('a set without a sprint part', () => {
  const table = tableOf(everyday());

  it('is read as it always was: two gaits, a byte a frame, a stride played up to a seventh faster', () => {
    const gaits = table.gaits;
    expect(gaits.sprints).toBe(false);
    expect(gaits.serves).toBeInstanceOf(Uint8Array);
    expect(gaits.bands.map((band) => band.name)).toEqual(['walk', 'run']);
    expect(gaits.entries[GAIT_SPRINT]).toBe(0);
    for (const gait of [GAIT_WALK, GAIT_RUN, GAIT_SPRINT])
      for (const fallback of [false, true])
        expect(motionRateFastest(gaits, gait, fallback)).toBe(MOTION_RATE_FASTEST);
    const run = bandOf(table, GAIT_RUN);
    expect(run.to).toBe(run.fastest * MOTION_RATE_FASTEST);
    for (let f = 0; f < table.data.frames; f++) expect(gaits.now[f]).toBeLessThan(GAIT_SPRINT);
  });

  it('keeps a take that is fast a run: nothing but the part makes a sprint', () => {
    // the sprint's own steady take, filed under the run
    const fast = tableOf([...everyday(), take('quick', { ...SPRINT, module: 'run', steady: 3 })]);
    expect(fast.gaits.sprints).toBe(false);
    expect(fast.gaits.bands.map((band) => band.name)).toEqual(['walk', 'run']);
    const quick = fast.data.takes[2];
    for (let f = quick.first; f <= quick.last; f++) expect(fast.gaits.now[f]).toBe(GAIT_RUN);
  });
});

describe('a set with a sprint part', () => {
  const without = tableOf(everyday());
  const table = tableOf([...everyday(), ...sprintPart()]);
  const gaits = table.gaits;
  const takes = new Map(table.data.takes.map((each) => [each.name, each]));
  const span = (name: string): { first: number; last: number } => {
    const found = takes.get(name);
    if (found === undefined) throw new Error(`no take ${name}`);
    return found;
  };

  it('reads its walk and its run frame for frame as the set without it', () => {
    expect(gaits.sprints).toBe(true);
    expect(gaits.serves).toBeInstanceOf(Uint16Array);
    const shared = without.data.frames;
    expect(span('run').last).toBe(shared - 1);
    for (let f = 0; f < shared; f++) {
      expect(gaits.now[f]).toBe(without.gaits.now[f]);
      expect(gaits.toward[f]).toBe(without.gaits.toward[f]);
      expect(gaits.level[f]).toBe(without.gaits.level[f]);
      expect(gaits.serves[f]).toBe(without.gaits.serves[f]);
    }
    expect(bandOf(table, GAIT_WALK)).toEqual(bandOf(without, GAIT_WALK));
    // (the run's band is the same but for its top)
    expect({ ...bandOf(table, GAIT_RUN), to: 0 }).toEqual({ ...bandOf(without, GAIT_RUN), to: 0 });
  });

  it('makes every moving frame of the part the sprint gait, with its own start, stop and band', () => {
    expect(gaits.bands.map((band) => band.name)).toEqual(['walk', 'run', 'sprint']);
    const other =
      MOTION_SERVES.walk |
      MOTION_SERVES.run |
      MOTION_SERVES.enterWalk |
      MOTION_SERVES.enterRun |
      MOTION_SERVES.slowToWalk |
      MOTION_SERVES.stopRun;
    for (const each of table.data.takes) {
      if (each.module !== 'sprint') continue;
      for (let f = each.first; f <= each.last; f++) {
        expect([GAIT_STAND, GAIT_SPRINT]).toContain(gaits.now[f]);
        expect(gaits.serves[f] & other).toBe(0);
      }
    }
    // a start: its stand leaves into a sprint, and is where a standing body enters it
    for (const name of ['fast_start', 'sprint_start']) {
      const stand = gaits.stands[gaits.standOf[span(name).first]];
      expect(stand.leaves).toBe(GAIT_SPRINT);
      expect(gaits.serves[stand.last] & MOTION_SERVES.enterSprint).not.toBe(0);
    }
    expect(gaits.entries[GAIT_SPRINT]).toBeGreaterThan(0);
    // the stop: a sprint coming to a stand, to its last moving frame
    const stop = span('sprint_stop');
    let stopping = 0;
    for (let f = stop.first; f <= stop.last; f++) {
      if (gaits.now[f] !== GAIT_SPRINT || gaits.toward[f] !== GAIT_STAND) continue;
      expect(gaits.serves[f]).toBe(MOTION_SERVES.stopSprint);
      stopping += 1;
    }
    expect(stopping).toBeGreaterThan(FPS);
    expect(gaits.now[stop.last]).toBe(GAIT_STAND);
    // the loops are steady stretches a body can go round
    for (const name of ['fast_loop', 'sprint_loop']) {
      const stretch = gaits.stretches[gaits.stretchOf[span(name).first + FPS]];
      expect(stretch.gait).toBe(GAIT_SPRINT);
      expect(stretch.from).toBeGreaterThanOrEqual(0);
      expect(stretch.pace).toBeCloseTo(name === 'fast_loop' ? FAST.top : SPRINT.top, 1);
    }
    // its band: from the fast run played a seventh slower to the sprint played a twentieth faster
    const band = bandOf(table, GAIT_SPRINT);
    expect(band.from).toBeCloseTo(FAST.top * MOTION_RATE_SLOWEST, 1);
    expect(band.to).toBeCloseTo(SPRINT.top * MOTION_RATE_FASTEST_BESIDE_SPRINT, 1);
  });

  it('ends the run where a run take really goes, and plays a sprint hardly faster', () => {
    // a walk's and a run's stride: as on any set; a sprint's: a twentieth, a fallback's not at all
    expect(motionRateFastest(gaits, GAIT_WALK, false)).toBe(MOTION_RATE_FASTEST);
    expect(motionRateFastest(gaits, GAIT_RUN, false)).toBe(MOTION_RATE_FASTEST);
    expect(motionRateFastest(gaits, GAIT_RUN, true)).toBe(MOTION_RATE_FASTEST);
    expect(motionRateFastest(gaits, GAIT_SPRINT, false)).toBe(1.05);
    expect(motionRateFastest(gaits, GAIT_SPRINT, true)).toBe(1);
    const run = bandOf(table, GAIT_RUN);
    expect(run.to).toBeCloseTo(RUN.top * 1.05, 1);
    expect(run.to).toBeLessThan(bandOf(without, GAIT_RUN).to);
    // the same run marked a fallback: its top is its own pace
    const marked = tableOf([
      take('walk', { ...WALK, steady: 4 }),
      take('run', { ...RUN, steady: 4, fallback: true }),
      ...sprintPart(),
    ]);
    expect(bandOf(marked, GAIT_RUN).to).toBeCloseTo(RUN.top, 1);
  });

  it('weighs every walking and running frame exactly as the set without it does', () => {
    // the measure a search weighs a frame by: the same numbers, though the sprint's frames
    // go at nearly twice the run's speed
    expect([...table.scale]).toEqual([...without.scale]);
    expect([...table.mean]).toEqual([...without.mean]);
    const shared = without.data.frames * (table.features.length / table.data.frames);
    expect(table.features.subarray(0, shared)).toEqual(without.features);
    // and a sprint frame is still measured: its path reads further than any run's
    const loop = span('sprint_loop');
    const run = span('run');
    const far = (f: number): number => {
      const width = table.features.length / table.data.frames;
      return Math.hypot(table.features[f * width + 4], table.features[f * width + 5]);
    };
    let runs = 0;
    for (let f = run.first; f <= run.last; f++) runs = Math.max(runs, far(f));
    expect(far(loop.first + FPS)).toBeGreaterThan(runs);
  });

  it('plays a run under its top exactly as the set without the part does', () => {
    // a run at 3 m/s and a faster fallback: asked 3.4, the run is played 13 % faster on
    // either set (the fallback, played slower, costs more): the part does not hold it to 5 %
    const runs = (): MotionTakeSource[] => [
      take('walk', { ...WALK, steady: 4 }),
      take('run', { ...RUN, top: 3, stride: 2, steady: 4 }),
      take('quick', { ...RUN, top: 4, stride: 2.4, steady: 4, fallback: true }),
    ];
    const plain = tableOf(runs());
    const beside = tableOf([...runs(), ...sprintPart()]);
    expect(bandOf(beside, GAIT_RUN).to).toBeCloseTo(4, 1);
    const was = go(plain, [[0.5, 3.4]], 9);
    const now = go(beside, [[0.5, 3.4]], 9);
    expect(was.rate).toBeGreaterThan(1.1);
    expect(now.rate).toBe(was.rate);
    expect(now.takes).toEqual(was.takes);
    expect(now.speed).toBe(was.speed);
    expect(now.pace).toEqual(was.pace);
  });

  it('says what each speed comes to: the sprint inside its band, limited in the gap and beyond', () => {
    const run = bandOf(table, GAIT_RUN);
    const sprint = bandOf(table, GAIT_SPRINT);
    expect(sprint.from).toBeGreaterThan(run.to);
    const pace: MotionPace = { gait: 0, asked: 0, given: 0, limited: false };
    motionPaceFor(gaits, 5.4, GAIT_STAND, pace);
    expect(pace).toMatchObject({ gait: GAIT_SPRINT, given: 5.4, limited: false });
    motionPaceFor(gaits, 6.4, GAIT_RUN, pace);
    expect(pace).toMatchObject({ gait: GAIT_SPRINT, given: 6.4, limited: false });
    // between the run's top and the sprint's slowest: the run's top, and said
    motionPaceFor(gaits, (run.to + sprint.from) / 2, GAIT_RUN, pace);
    expect(pace).toMatchObject({ gait: GAIT_RUN, given: run.to, limited: true });
    // beyond the fastest take
    motionPaceFor(gaits, 9, GAIT_SPRINT, pace);
    expect(pace).toMatchObject({ gait: GAIT_SPRINT, given: sprint.to, limited: true });
  });

  it('answers a sprint from a stand with the start that gets to the pace asked, then its loop', () => {
    const sprint = go(table, [[0.5, 6.4]], 9);
    expect(sprint.takes[0]).toBe('sprint_start');
    expect(sprint.takes).toContain('sprint_loop');
    expect(sprint.takes).not.toContain('fast_start');
    expect(sprint.gait).toBe('sprint');
    expect(sprint.pace).toMatchObject({ gait: GAIT_SPRINT, limited: false });
    expect(sprint.loops).toBeGreaterThan(1);
    expect(Math.abs(sprint.rate - 1)).toBeLessThan(0.04);
    expect(sprint.speed).toBeGreaterThan(6);
    expect(sprint.speed).toBeLessThan(6.6);

    const fast = go(table, [[0.5, 5.4]], 9);
    expect(fast.takes[0]).toBe('fast_start');
    expect(fast.takes).toContain('fast_loop');
    expect(fast.takes).not.toContain('sprint_start');
    expect(fast.gait).toBe('sprint');
    // at the pace it was performed at: its own steps a minute, not a sprint's played slowly
    expect(Math.abs(fast.rate - 1)).toBeLessThan(0.04);
    expect(fast.speed).toBeGreaterThan(5.1);
    expect(fast.speed).toBeLessThan(5.6);
  });

  it('never plays a sprint or a run more than a twentieth faster, and says limited beyond', () => {
    const sprint = bandOf(table, GAIT_SPRINT);
    const flat = go(table, [[0.5, 9]], 9);
    expect(flat.pace.limited).toBe(true);
    expect(flat.pace.given).toBe(sprint.to);
    expect(flat.gait).toBe('sprint');
    expect(flat.fastest).toBeLessThanOrEqual(1.05 + 1e-6);
    expect(flat.rate).toBeCloseTo(1.05, 2);
    // a run asked over its top, in the gap under the sprint: the run at its top, said
    const run = bandOf(table, GAIT_RUN);
    const over = go(table, [[0.5, 4.1]], 9);
    expect(over.pace).toMatchObject({ gait: GAIT_RUN, given: run.to, limited: true });
    expect(over.gait).toBe('run');
    expect(over.fastest).toBeLessThanOrEqual(1.05 + 1e-6);
    // the same speed on the set without the part: covered, the stride played a seventh faster
    const was = go(without, [[0.5, 4.1]], 9);
    expect(was.pace).toMatchObject({ gait: GAIT_RUN, given: 4.1, limited: false });
    expect(was.rate).toBeGreaterThan(1.1);
  });

  it('stops a sprint by the sprint its own stop, and goes from a walk up to a sprint and down again', () => {
    const stopped = go(
      table,
      [
        [0.5, 6.4],
        [7, 0],
      ],
      13,
    );
    expect(stopped.takes).toContain('sprint_stop');
    expect(stopped.takes[stopped.takes.length - 1]).toBe('sprint_stop');
    expect(stopped.stoodAfter).toBeLessThan(3);
    expect(stopped.gait).toBe('stand');

    const ramp = go(
      table,
      [
        [0.5, 1.2],
        [4, 3.6],
        [8, 6.4],
        [13, 3.6],
        [17, 1.2],
        [21, 0],
      ],
      26,
    );
    expect([...ramp.gaits].sort()).toEqual([GAIT_WALK, GAIT_RUN, GAIT_SPRINT]);
    expect(ramp.takes).toContain('sprint_loop');
    // (down from the sprint it runs, then walks, and stands by the walk's own stop)
    expect(ramp.takes.indexOf('sprint_loop')).toBeLessThan(ramp.takes.lastIndexOf('run'));
    expect(ramp.takes[ramp.takes.length - 1]).toBe('walk');
    expect(ramp.stoodAfter).toBeLessThan(3);
  });

  it('sprints to a spot when a sprint is the pace asked and there is room, stops by a stop of a body that fast, and never by a skid from a walk or a run', () => {
    /**
     * Send a body on the set to a spot straight ahead and watch it there.
     *
     * @param z Metres to the spot.
     * @param pace The pace asked, metres a second.
     * @returns The plan, the gaits it went in, what its stop's frames serve, the furthest
     *   it went past the spot and where it stood.
     */
    const sent = (
      z: number,
      pace: number,
    ): {
      gait: string;
      speed: number;
      limited: boolean;
      went: Set<number>;
      stop: number;
      past: number;
      off: number;
      top: number;
    } => {
      const { root } = rig();
      const motion = createMotionLayer({ root, table });
      motion.on = true;
      const walk = createDirectedWalk({ motion });
      const walker = { x: 0, z: 0, yaw: 0 };
      const dt = 1 / 60;
      const step = (): void => {
        walk.update(dt, walker);
        motion.update({
          dt,
          x: walker.x,
          z: walker.z,
          yaw: walker.yaw,
          vx: walk.ask[0],
          vz: walk.ask[1],
        });
      };
      for (let i = 0; i < 30; i++) step();
      const plan = walk.go({ x: 0, z, pace }, walker);
      const out = {
        gait: plan.gait as string,
        speed: plan.speed,
        limited: plan.limited,
        went: new Set<number>(),
        stop: 0,
        past: -Infinity,
        off: 0,
        top: 0,
      };
      let n = 0;
      while (walk.active && n < 60 * 60) {
        step();
        if (Math.hypot(walk.ask[0], walk.ask[1]) > 0) out.went.add(motion.pace.gait);
        const at = motion.debug.at;
        // (every frame of the stop it is held on: what the set says that frame serves)
        if (walk.phase === 'stopping' && at >= 0 && table.gaits.now[at] !== GAIT_STAND)
          out.stop |= table.gaits.serves[at];
        out.past = Math.max(out.past, walker.z - z);
        out.top = Math.max(out.top, motion.speed);
        n += 1;
      }
      expect(walk.active).toBe(false);
      out.off = Math.hypot(walker.x, walker.z - z);
      return out;
    };
    const band = bandOf(table, GAIT_SPRINT);
    const run = bandOf(table, GAIT_RUN);
    // a sprint's pace, and room for it: it sprints at the pace asked
    const pace = Math.min(band.to, Math.max(band.from, 6.4));
    const far = sent(40, pace);
    expect(far.gait).toBe('sprint');
    expect(far.limited).toBe(false);
    expect(far.speed).toBeCloseTo(pace, 5);
    expect(far.went.has(GAIT_SPRINT)).toBe(true);
    expect(far.top).toBeGreaterThan(0.85 * pace);
    // (stopped by a stop of a body that fast: a run's or a sprint's, not by a walk's alone)
    expect(far.stop & (MOTION_SERVES.stopRun | MOTION_SERVES.stopSprint)).not.toBe(0);
    expect(far.past).toBeLessThan(0.5);
    expect(far.off).toBeLessThan(1);
    // too near to reach that pace: it goes more slowly, and says so
    const near = sent(6, pace);
    expect(near.limited).toBe(true);
    expect(near.speed).toBeLessThan(pace);
    expect(near.past).toBeLessThan(0.5);
    // a run and a walk to a spot on the same set are never ended by the sprint's skid
    const ran = sent(30, (run.slowest + run.fastest) / 2);
    expect(ran.gait).toBe('run');
    expect(ran.went.has(GAIT_SPRINT)).toBe(false);
    expect(ran.stop & MOTION_SERVES.stopSprint).toBe(0);
    expect(ran.off).toBeLessThan(1);
    const walked = sent(8, 1.2);
    expect(walked.gait).toBe('walk');
    expect(walked.stop & (MOTION_SERVES.stopSprint | MOTION_SERVES.stopRun)).toBe(0);
  });
});

describe('a set packed with a sprint part', () => {
  it('writes the part after the actions and before the get-ups, and leaves it out of a walking read', () => {
    expect(MOTION_MODULE_ORDER).toEqual(['idle', 'walk', 'run', 'blend', 'actions', 'sprint']);
    const small = { ...WALK, steady: 1 };
    const source = {
      format: 'soma-motion',
      version: 1,
      name: 'parts',
      takes: [
        take('up', { ...small, module: 'getups' }),
        take('dash', { ...SPRINT, steady: 1 }),
        take('lift', { ...small, module: 'actions' }),
        take('jog', { ...RUN, steady: 1 }),
        take('stroll', small),
      ],
    } as MotionSetSource;
    const bytes = encodeMotionSet(source);
    // (with only the first bytes at hand the takes come in the file's own order: its parts')
    const whole = decodeMotionSet(bytes);
    expect(whole.takes.map((each) => each.name)).toEqual(['up', 'dash', 'lift', 'jog', 'stroll']);
    const walking = decodeMotionSet(bytes, { modules: ['idle', 'walk'] });
    expect(walking.takes.map((each) => each.name)).toEqual(['stroll']);
    const all = decodeMotionSet(bytes, { modules: [...MOTION_MODULE_ORDER] });
    expect(all.takes.map((each) => each.module)).toEqual(['sprint', 'actions', 'run', 'walk']);
    // a set read whole for getting about keeps the part (only the actions are left out)
    const data = parseMotionSet(whole);
    expect(data.modules).toContain('sprint');
    expect(data.modules).not.toContain('actions');
  });
});

describe('a take the set does not count in its comparison numbers (`counted: false`)', () => {
  // a run's quick stop added to the walk and the run: from its speed to a stand in half a second
  const stop = (counted: boolean): MotionTakeSource => ({
    ...take('run_stop', { ...RUN, top: 3.4, stride: 2.2, steady: 0.7, slow: 0.5 }),
    ...(counted ? {} : { counted: false }),
  });
  const without = tableOf(everyday());
  const table = tableOf([...everyday(), stop(false)]);
  const width = table.features.length / table.data.frames;

  it('leaves the numbers, and every frame that was there, exactly as the set without it has them', () => {
    expect(table.data.takes.map((each) => each.counted)).toEqual([undefined, undefined, false]);
    expect([...table.scale]).toEqual([...without.scale]);
    expect([...table.mean]).toEqual([...without.mean]);
    expect(table.features.subarray(0, without.data.frames * width)).toEqual(without.features);
    for (let f = 0; f < without.data.frames; f++) {
      expect(table.gaits.now[f]).toBe(without.gaits.now[f]);
      expect(table.gaits.serves[f]).toBe(without.gaits.serves[f]);
    }
    // (and the axes a search looks along: a frame that was there costs a query what it did)
    expect([...table.tree.axes]).toEqual([...without.tree.axes]);
    expect(table.tree.order.length).toBeGreaterThan(without.tree.order.length);
    const query = new Float32Array(width);
    const scratch = new Float32Array(width);
    for (let f = 5; f < without.data.frames; f += 7) {
      for (let i = 0; i < width; i++)
        query[i] =
          without.features[f * width + i] / (without.scale[i] || 1) + without.mean[i] + 0.01 * i;
      searchMotion(without, query, scratch, { frame: -1, cost: 0 });
      expect(motionCost(table, f, scratch)).toBe(motionCost(without, f, scratch));
    }
  });

  it('moves the numbers when the same take is counted: the mark is what holds them', () => {
    const counted = tableOf([...everyday(), stop(true)]);
    expect(counted.data.takes[2].counted).toBeUndefined();
    expect([...counted.scale]).not.toEqual([...without.scale]);
    expect([...counted.tree.axes]).not.toEqual([...without.tree.axes]);
    expect([...counted.mean]).not.toEqual([...without.mean]);
  });

  it('is weighed by those numbers and chosen like any take: a run asked to stand stops by it', () => {
    const added = table.data.takes[2];
    let lands = 0;
    for (let f = added.first; f <= added.last; f++) lands += table.matchable[f];
    expect(lands).toBeGreaterThan(20);
    // (its frames are scaled by the numbers of the takes that are counted)
    // (the same frame read with the take counted is the same frame, scaled by other numbers)
    const counted = tableOf([...everyday(), stop(true)]);
    const f = added.first + 10;
    for (let i = 0; i < width; i++)
      if (table.scale[i] > 0)
        expect(table.features[f * width + i] / table.scale[i] + table.mean[i]).toBeCloseTo(
          counted.features[f * width + i] / counted.scale[i] + counted.mean[i],
          4,
        );
    const went = go(
      table,
      [
        [0.5, 3.4],
        [6, 0],
      ],
      10,
    );
    expect(went.takes).toContain('run_stop');
    expect(went.stoodAfter).toBeLessThan(1.5);
    // and a walk asked to stand does not take a run's stop
    const walked = go(
      table,
      [
        [0.5, 1.2],
        [6, 0],
      ],
      10,
    );
    expect(walked.takes).not.toContain('run_stop');
    expect(walked.takes).toEqual(
      go(
        without,
        [
          [0.5, 1.2],
          [6, 0],
        ],
        10,
      ).takes,
    );
  });

  it('keeps its mark through the packed file, where the numbers are again the ones without it', () => {
    const packed = (takes: MotionTakeSource[]): MotionTable => {
      const source = { format: 'soma-motion', version: 1, name: 'counted', takes };
      const data = parseMotionSet(decodeMotionSet(encodeMotionSet(source as MotionSetSource)));
      return buildMotionTable(data, rig().root, NAMES);
    };
    const base = packed(everyday());
    const more = packed([...everyday(), stop(false)]);
    expect(more.data.takes.map((each) => each.counted)).toEqual([undefined, undefined, false]);
    expect([...more.scale]).toEqual([...base.scale]);
    expect([...more.mean]).toEqual([...base.mean]);
    expect(more.features.subarray(0, base.data.frames * width)).toEqual(base.features);
  });
});

describe('stops that state a style (`stopStyle`)', () => {
  // a walk, a run and a jog; and two stops from a run, each stating its style
  const base = (): MotionTakeSource[] => [
    ...everyday(),
    take('jog', { ...RUN, top: 2.3, stride: 1.7, steady: 4 }),
  ];
  const soft = (): MotionTakeSource => ({
    ...take('soft', { ...RUN, top: 3.4, stride: 2.2, stands: 0, up: 0, steady: 1, slow: 0.7 }),
    stopStyle: 'gradual',
  });
  const brake = (): MotionTakeSource => ({
    ...take('brake', { ...RUN, top: 3.8, stride: 2.4, stands: 0, up: 0, steady: 1, slow: 0.4 }),
    stopStyle: 'hard',
  });
  const without = tableOf(base());
  const table = tableOf([...base(), soft(), brake()]);
  const width = table.features.length / table.data.frames;
  const shared = without.data.frames;
  const stopped = (which: MotionTable, speed: number, style?: 'gradual' | 'hard' | 'plain'): Went =>
    go(
      which,
      [
        [0.5, speed],
        [6, 0],
      ],
      11,
      style,
    );

  it('reads the rest of the set exactly as the set without them', () => {
    expect(table.data.takes.map((each) => each.stopStyle)).toEqual([
      undefined,
      undefined,
      undefined,
      'gradual',
      'hard',
    ]);
    expect([...table.scale]).toEqual([...without.scale]);
    expect([...table.mean]).toEqual([...without.mean]);
    expect(table.features.subarray(0, shared * width)).toEqual(without.features);
    expect([...table.tree.axes]).toEqual([...without.tree.axes]);
    // (the tree holds the same frames: no frame of a styled take is in any search)
    expect([...table.tree.order]).toEqual([...without.tree.order]);
    expect(table.gaits.bands).toEqual(without.gaits.bands);
    expect(table.gaits.stretches).toEqual(without.gaits.stretches);
    expect(table.gaits.rests).toBe(without.gaits.rests);
    expect(table.gaits.entries).toEqual(without.gaits.entries);
    for (let f = 0; f < shared; f++) {
      expect(table.matchable[f]).toBe(without.matchable[f]);
      expect(table.gaits.serves[f]).toBe(without.gaits.serves[f]);
      expect(table.stopStyle[f]).toBe(0);
    }
    for (let f = shared; f < table.data.frames; f++) expect(table.matchable[f]).toBe(0);
  });

  it('marks where each may be entered: in its slow-down, before its brake', () => {
    for (const [name, code] of [
      ['soft', 1],
      ['brake', 2],
    ] as const) {
      const found = table.data.takes.find((each) => each.name === name);
      if (found === undefined) throw new Error(name);
      let top = 0;
      for (let f = found.first; f <= found.last; f++) top = Math.max(top, table.rootSpeed[f]);
      let entries = 0;
      for (let f = found.first; f <= found.last; f++) {
        if (table.stopStyle[f] === 0) continue;
        entries += 1;
        expect(table.stopStyle[f]).toBe(code);
        expect(table.rootSpeed[f]).toBeGreaterThanOrEqual(0.85 * top);
        expect(table.gaits.serves[f] & MOTION_SERVES.stopRun).not.toBe(0);
      }
      expect(entries).toBeGreaterThan(5);
      expect(table.stopStylePace[code]).toBeCloseTo(top, 5);
    }
    expect(without.stopStylePace[1]).toBe(0);
  });

  it('answers a run asked to stand by the stop of the style asked, gradual unless told', () => {
    expect(stopped(table, 3.6).takes).toContain('soft');
    expect(stopped(table, 3.6).takes).not.toContain('brake');
    expect(stopped(table, 3.6, 'gradual').takes).toEqual(stopped(table, 3.6).takes);
    const hard = stopped(table, 3.6, 'hard');
    expect(hard.takes).toContain('brake');
    expect(hard.takes).not.toContain('soft');
    expect(hard.stoodAfter).toBeLessThan(2);
  });

  it('answers the run at other paces than the one the stop was performed at', () => {
    for (const speed of [3.2, 4]) {
      const went = stopped(table, speed);
      expect(went.takes).toContain('soft');
      expect(went.stoodAfter).toBeLessThan(2.5);
    }
  });

  it('leaves everything else as the set without them plays it', () => {
    // `plain`: a run asked to stand stops by the takes that state no style
    const plain = stopped(table, 3.6, 'plain');
    expect(plain.takes).toEqual(stopped(without, 3.6).takes);
    expect(plain.stoodAfter).toBe(stopped(without, 3.6).stoodAfter);
    // a walk, and a walk asked to stand, under either style
    for (const style of ['gradual', 'hard'] as const) {
      const walked = stopped(table, 1.2, style);
      expect(walked.takes).toEqual(stopped(without, 1.2).takes);
      expect(walked.stoodAfter).toBe(stopped(without, 1.2).stoodAfter);
    }
    // a run that is kept going never goes round a styled take
    const ran = go(table, [[0.5, 3.6]], 9);
    expect(ran.takes).toEqual(go(without, [[0.5, 3.6]], 9).takes);
    expect(ran.speed).toBe(go(without, [[0.5, 3.6]], 9).speed);
    // a body too slow for a style's run-in stops by the takes that state none
    expect(table.stopStylePace[1] * 0.75).toBeGreaterThan(2.3);
    const jogged = stopped(table, 2.3);
    expect(jogged.takes).not.toContain('soft');
    expect(jogged.takes).toEqual(stopped(without, 2.3).takes);
  });

  it('keeps a slower body at its own pace into the stop: it is never sped up first', () => {
    const { root, bones } = rig();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
    let before = 0;
    let most = 0;
    let onIt = false;
    for (let i = 0; i < 60 * 10; i++) {
      const t = i * dt;
      for (const [name, b] of bones) b.quaternion.copy(rest.get(name) ?? b.quaternion);
      frame.vz = t >= 0.5 && t < 6 ? 3.0 : 0;
      layer.update(frame);
      frame.x += layer.velocity[0] * dt;
      frame.z += layer.velocity[1] * dt;
      const speed = Math.hypot(layer.velocity[0], layer.velocity[1]);
      if (t > 5 && t < 6) before = Math.max(before, speed);
      if (t >= 6) {
        most = Math.max(most, speed);
        if (layer.debug.take === 'soft') onIt = true;
      }
    }
    expect(onIt).toBe(true);
    expect(before).toBeGreaterThan(2.7);
    expect(most).toBeLessThan(before + 0.15);
  });

  it('stops a walk sent to a spot at a run by the style it states, a quick arrival that states none as ever', () => {
    const sent = (
      which: MotionTable,
      how: { arrive?: 'easy' | 'quick'; stop?: 'gradual' | 'hard' },
      own?: 'hard',
    ): { takes: string[]; off: number; style: string | null } => {
      const { root, bones } = rig();
      const motion = createMotionLayer({ root, table: which, ...(own ? { stopStyle: own } : {}) });
      motion.on = true;
      const walk = createDirectedWalk({ motion });
      const walker = { x: 0, z: 0, yaw: 0 };
      const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
      const dt = 1 / 60;
      const takes: string[] = [];
      const step = (): void => {
        walk.update(dt, walker);
        for (const [name, b] of bones) b.quaternion.copy(rest.get(name) ?? b.quaternion);
        motion.update({
          dt,
          x: walker.x,
          z: walker.z,
          yaw: walker.yaw,
          vx: walk.ask[0],
          vz: walk.ask[1],
        });
        const name = motion.engaged ? motion.debug.take : '';
        if (walk.phase === 'stopping' && name !== '' && takes[takes.length - 1] !== name)
          takes.push(name);
      };
      for (let i = 0; i < 30; i++) step();
      walk.go({ x: 0, z: 25, pace: 3.6, ...how }, walker);
      const during = motion.direction.stopStyle;
      for (let n = 0; walk.active && n < 60 * 40; n++) step();
      expect(walk.active).toBe(false);
      // (the walk's own word is taken back when it has arrived)
      expect(motion.direction.stopStyle).toBeNull();
      return { takes, off: Math.hypot(walker.x, walker.z - 25), style: during };
    };
    const easy = sent(table, {});
    expect(easy.takes).toEqual(['soft']);
    expect(easy.style).toBeNull();
    expect(easy.off).toBeLessThan(0.6);
    expect(sent(table, { stop: 'hard' }).takes).toEqual(['brake']);
    // the character's own style, when the walk states none
    expect(sent(table, {}, 'hard').takes).toEqual(['brake']);
    // and the walk's own word wins over it
    expect(sent(table, { stop: 'gradual' }, 'hard').takes).toEqual(['soft']);
    // a quick arrival with no style: the takes that state none, as on the set without them
    const quick = sent(table, { arrive: 'quick' });
    expect(quick.style).toBe('plain');
    expect(quick.takes).toEqual(sent(without, { arrive: 'quick' }).takes);
    expect(quick.off).toBe(sent(without, { arrive: 'quick' }).off);
    // a quick arrival that states a style gets it
    expect(sent(table, { arrive: 'quick', stop: 'hard' }).takes).toEqual(['brake']);
  });
});

describe('the pace a stop of a style is chosen by: the steady pace of the run', () => {
  // A walk and ONE run, whose speed rises and falls through every stride (by a tenth, as read), as a
  // performer's does; and the two stops, each stating its style. `soft` is run into at 3.4
  // m/s: it answers a run from 2.55 m/s (`MOTION_STOP_RATE_LEAST`).
  const base = (): MotionTakeSource[] => [
    take('walk', { ...WALK, steady: 4 }),
    take('swaying', { ...RUN, top: 2.6, stride: 2, steady: 6, sway: 0.2 }),
  ];
  const soft = (): MotionTakeSource => ({
    ...take('soft', { ...RUN, top: 3.4, stride: 2.2, stands: 0, up: 0, steady: 1, slow: 0.7 }),
    stopStyle: 'gradual',
  });
  const brake = (): MotionTakeSource => ({
    ...take('brake', { ...RUN, top: 3.8, stride: 2.4, stands: 0, up: 0, steady: 1, slow: 0.4 }),
    stopStyle: 'hard',
  });
  const without = tableOf(base());
  const table = tableOf([...base(), soft(), brake()]);
  const least = MOTION_STOP_RATE_LEAST * table.stopStylePace[1];
  /** A whole stride of the run and more, in updates (60 a second): two metres at 2.4 m/s or more. */
  const STRIDE = 50;
  const FROM = 5;

  /** What a run asked to stand at one moment did. */
  interface Asked {
    /** The body's speed at the instant, and the pace the layer read, at the last update before the ask. */
    goes: number;
    read: number;
    /** The take it was on at the ask's own update. */
    stop: string;
    /** The fastest it went over the second before the ask, and over the half second after. */
    before: number;
    after: number;
  }

  /**
   * A stick held at a speed from half a second on and let go at one update.
   *
   * @param which The set.
   * @param speed Metres a second.
   * @param ask The update at which the stick is let go.
   * @param style The style of the stop, when the test states one.
   * @returns What it did.
   */
  const asked = (
    which: MotionTable,
    speed: number,
    ask: number,
    style?: 'gradual' | 'hard' | 'plain',
  ): Asked => {
    const { root, bones } = rig();
    const layer = createMotionLayer({ root, table: which, ...(style ? { stopStyle: style } : {}) });
    layer.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
    const out: Asked = { goes: 0, read: 0, stop: '', before: 0, after: 0 };
    for (let i = 0; i < ask + 30; i++) {
      for (const [name, b] of bones) b.quaternion.copy(rest.get(name) ?? b.quaternion);
      frame.vz = i >= 30 && i < ask ? speed : 0;
      layer.update(frame);
      frame.x += layer.velocity[0] * dt;
      frame.z += layer.velocity[1] * dt;
      const goes = Math.hypot(layer.carried[0], layer.carried[1]);
      if (i === ask - 1) {
        out.goes = goes;
        out.read = layer.steadyPace;
      }
      if (i >= ask - 60 && i < ask) out.before = Math.max(out.before, goes);
      if (i >= ask) out.after = Math.max(out.after, goes);
      if (i === ask) out.stop = layer.debug.take;
    }
    return out;
  };
  /**
   * The same run asked to stand at every update of one stride.
   *
   * @param which The set.
   * @param speed Metres a second.
   * @param style The style of the stop, when the test states one.
   * @returns What it did, moment by moment.
   */
  const stride = (
    which: MotionTable,
    speed: number,
    style?: 'gradual' | 'hard' | 'plain',
  ): Asked[] => {
    const all: Asked[] = [];
    for (let k = 0; k < STRIDE; k++) all.push(asked(which, speed, FROM * 60 + k, style));
    return all;
  };

  it('stops one steady run ONE way at every moment of its stride, though its speed crosses the bound in each', () => {
    // a run at 2.7 m/s: over the bound by its pace, under it at the low moments of its stride
    const over = stride(table, 2.7);
    expect(Math.min(...over.map((each) => each.goes))).toBeLessThan(least - 0.05);
    expect(Math.max(...over.map((each) => each.goes))).toBeGreaterThan(least + 0.05);
    expect(new Set(over.map((each) => each.stop))).toEqual(new Set(['soft']));
    // (the pace read is the pace asked, the same number at every moment)
    for (const each of over) expect(each.read).toBeCloseTo(2.7, 3);
    // a run at 2.45 m/s: under the bound by its pace, over it at the high moments
    const under = stride(table, 2.45);
    expect(Math.min(...under.map((each) => each.goes))).toBeLessThan(least - 0.05);
    expect(Math.max(...under.map((each) => each.goes))).toBeGreaterThan(least + 0.05);
    expect(under.map((each) => each.stop)).not.toContain('soft');
    for (const each of under) expect(each.read).toBeCloseTo(2.45, 3);
    // and that run is stopped exactly as on the set without the styled stops, moment for moment
    expect(under.map((each) => each.stop)).toEqual(stride(without, 2.45).map((each) => each.stop));
    // the stop never has the body faster than its own stride had it
    for (const each of over) expect(each.after).toBeLessThan(each.before + 0.01);
  });

  it('leaves `plain` alone at every moment of the stride', () => {
    const plain = stride(table, 2.7, 'plain');
    const bare = stride(without, 2.7);
    expect(plain.map((each) => each.stop)).toEqual(bare.map((each) => each.stop));
    expect(plain.map((each) => each.after)).toEqual(bare.map((each) => each.after));
    expect(plain.map((each) => each.stop)).not.toContain('soft');
  });

  it('reads a body still speeding up at its own speed, and does not answer it by a stop that would speed it up', () => {
    // (the run's take stands a second, then speeds up over a second)
    const { root, bones } = rig();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
    let rising = 0;
    let onStretch = -1;
    let steadyAt = -1;
    for (let i = 0; i < 60 * 5; i++) {
      for (const [name, b] of bones) b.quaternion.copy(rest.get(name) ?? b.quaternion);
      frame.vz = i >= 30 ? 2.7 : 0;
      layer.update(frame);
      frame.x += layer.velocity[0] * dt;
      frame.z += layer.velocity[1] * dt;
      const goes = Math.hypot(layer.carried[0], layer.carried[1]);
      const at = layer.debug.at;
      const within = layer.engaged && at >= 0 ? table.gaits.stretchOf[at] : -1;
      if (within < 0) {
        // (moving off: no steady stretch has it; the pace asked is NOT what is read)
        expect(layer.steadyPace).toBeCloseTo(goes, 5);
        if (goes > 0.5 && goes < least) rising += 1;
      } else {
        if (onStretch < 0) onStretch = i;
        if (steadyAt < 0 && Math.abs(layer.steadyPace - goes) > 1e-4) steadyAt = i;
      }
    }
    expect(rising).toBeGreaterThan(10);
    // (the stride's pace is read only once a whole stride of the stretch has been played: two
    // steps by the stretch's own cadence, in the take's frames, at the rate they are played;
    // until then the speed at the instant)
    expect(onStretch).toBeGreaterThan(0);
    const stretch = table.gaits.stretches[table.gaits.stretchOf[layer.debug.at]];
    const whole = ((120 / stretch.cadence) * FPS) / ((FPS / 60) * layer.debug.rate);
    expect(whole).toBeGreaterThan(40);
    expect(Math.abs(steadyAt - onStretch - whole)).toBeLessThanOrEqual(2);
    expect(layer.steadyPace).toBeCloseTo(2.7, 3);
    // asked to stand while it speeds up, under the bound: the takes that state no style
    let slow = 0;
    for (let ask = 60; ask < 60 * 3; ask += 3) {
      const early = asked(table, 2.7, ask);
      if (!(early.goes > 0.5 && early.read < least)) continue;
      slow += 1;
      expect(early.read).toBeCloseTo(early.goes, 5);
      expect(early.stop).not.toBe('soft');
      expect(early.stop).toBe(asked(without, 2.7, ask).stop);
    }
    expect(slow).toBeGreaterThan(5);
  });

  it('plans a walk sent to a spot by the stop the layer will answer with at its pace', () => {
    const sent = (which: MotionTable, pace: number): string[] => {
      const { root, bones } = rig();
      const motion = createMotionLayer({ root, table: which });
      motion.on = true;
      const walk = createDirectedWalk({ motion });
      const walker = { x: 0, z: 0, yaw: 0 };
      const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
      const dt = 1 / 60;
      const takes: string[] = [];
      const step = (): void => {
        walk.update(dt, walker);
        for (const [name, b] of bones) b.quaternion.copy(rest.get(name) ?? b.quaternion);
        motion.update({
          dt,
          x: walker.x,
          z: walker.z,
          yaw: walker.yaw,
          vx: walk.ask[0],
          vz: walk.ask[1],
        });
        const name = motion.engaged ? motion.debug.take : '';
        if (walk.phase === 'stopping' && name !== '' && takes[takes.length - 1] !== name)
          takes.push(name);
      };
      for (let i = 0; i < 30; i++) step();
      walk.go({ x: 0, z: 25, pace }, walker);
      for (let n = 0; walk.active && n < 60 * 40; n++) step();
      expect(walk.active).toBe(false);
      return takes;
    };
    expect(sent(table, 2.7)).toEqual(['soft']);
    expect(sent(table, 2.45)).not.toContain('soft');
    expect(sent(table, 2.45)).toEqual(sent(without, 2.45));
  });
});

describe("what sets a band's edge beside a sprint part", () => {
  /**
   * A run's start off a stand that levels for a moment at a pace over the run's own: 4 m/s on
   * strides of 0.6 s (the run's steady take goes 3.6).
   *
   * @param name The take's name.
   * @param steady Seconds it holds that pace before the take ends.
   * @param more What else its record states.
   * @returns The take, in the run part.
   */
  const start = (
    name: string,
    steady: number,
    more: Partial<MotionTakeSource> = {},
  ): MotionTakeSource => ({
    ...take(name, { module: 'run', top: 4, stride: 2.4, duty: 0.35, stands: 1, up: 1, steady }),
    ...more,
  });
  /**
   * The steady stretch of a take that has a loop, and the strides its loop holds.
   *
   * @param table The table.
   * @param name The take's name.
   * @returns The stretch's pace and its loop's strides.
   */
  const loopOf = (table: MotionTable, name: string): { pace: number; strides: number } => {
    const t = table.data.takes.findIndex((each) => each.name === name);
    const stretch = table.gaits.stretches.find((each) => each.take === t && each.from >= 0);
    if (stretch === undefined) throw new Error(`no stretch with a loop in ${name}`);
    return { pace: stretch.pace, strides: Math.round((stretch.cadence * stretch.seconds) / 120) };
  };
  const without = tableOf([...everyday(), ...sprintPart()]);

  it("lets a stretch set its gait's top only when its loop holds two strides or more", () => {
    // a start that levels for ONE stride, faster than any take the run is kept going on
    const one = tableOf([...everyday(), start('run_start', 2), ...sprintPart()]);
    expect(loopOf(one, 'run_start').strides).toBe(1);
    expect(loopOf(one, 'run_start').pace).toBeGreaterThan(loopOf(one, 'run').pace + 0.3);
    expect(loopOf(one, 'run').strides).toBeGreaterThanOrEqual(2);
    expect(bandOf(one, GAIT_RUN).to).toBe(
      loopOf(one, 'run').pace * MOTION_RATE_FASTEST_BESIDE_SPRINT,
    );
    expect(bandOf(one, GAIT_RUN).to).toBe(bandOf(without, GAIT_RUN).to);
    // the same start holding its pace for two strides is a speed the run goes round at
    const two = tableOf([...everyday(), start('run_start', 2.4), ...sprintPart()]);
    expect(loopOf(two, 'run_start').strides).toBe(2);
    expect(bandOf(two, GAIT_RUN).to).toBe(
      loopOf(two, 'run_start').pace * MOTION_RATE_FASTEST_BESIDE_SPRINT,
    );
    expect(bandOf(two, GAIT_RUN).to).toBeGreaterThan(bandOf(without, GAIT_RUN).to + 0.3);
    // every gait with such a top, on each set: the fastest loop of two strides or more; and
    // the sprint's slowest is still the slowest of ALL its loops, a one-stride one too
    for (const table of [without, one, two])
      for (const gait of [GAIT_RUN, GAIT_SPRINT]) {
        let top = 0;
        let bottom = Infinity;
        for (const stretch of table.gaits.stretches) {
          if (stretch.gait !== gait || stretch.from < 0) continue;
          const most = stretch.fallback ? 1 : MOTION_RATE_FASTEST_BESIDE_SPRINT;
          if (Math.round((stretch.cadence * stretch.seconds) / 120) >= 2)
            top = Math.max(top, stretch.pace * most);
          bottom = Math.min(bottom, stretch.pace * MOTION_RATE_SLOWEST);
        }
        expect(top).toBeGreaterThan(0);
        expect(bandOf(table, gait).to).toBe(top);
        if (gait === GAIT_SPRINT) expect(bandOf(table, gait).from).toBe(bottom);
      }
  });

  it("leaves a run take that states a turning start out of the run's level speeds", () => {
    // (as a set states one: the turn, and the take's last standing frame; the rest is the studio's own)
    const turning: Partial<MotionTakeSource> = { turnStart: { turnDeg: 84, from: 25 } };
    const plain = tableOf([...everyday(), start('run_start_left_84', 2), ...sprintPart()]);
    const stated = tableOf([
      ...everyday(),
      start('run_start_left_84', 2, turning),
      ...sprintPart(),
    ]);
    const nothing = tableOf([
      ...everyday(),
      start('run_start_left_84', 2, { turnStart: null }),
      ...sprintPart(),
    ]);
    // stating nothing, its level second is counted among the run's level speeds
    expect(bandOf(plain, GAIT_RUN).frames).toBeGreaterThan(bandOf(without, GAIT_RUN).frames);
    expect(bandOf(plain, GAIT_RUN).fastest).toBeGreaterThan(bandOf(without, GAIT_RUN).fastest);
    expect(bandOf(nothing, GAIT_RUN)).toEqual(bandOf(plain, GAIT_RUN));
    // stating a turning start, it is not: the run's band is the band of the set without the take
    expect(bandOf(stated, GAIT_RUN)).toEqual(bandOf(without, GAIT_RUN));
    expect(bandOf(stated, GAIT_WALK)).toEqual(bandOf(without, GAIT_WALK));
    expect(bandOf(stated, GAIT_SPRINT)).toEqual(bandOf(without, GAIT_SPRINT));
    // the one reading of the block, the parser's: its turn and its last standing frame
    const flag = (table: MotionTable, name: string): boolean =>
      table.data.takes.find((each) => each.name === name)?.turnStart !== undefined;
    expect(flag(stated, 'run_start_left_84')).toBe(true);
    expect(flag(plain, 'run_start_left_84')).toBe(false);
    expect(flag(stated, 'run')).toBe(false);
    expect(flag(nothing, 'run_start_left_84')).toBe(false);
    // (a block that says neither the turn nor the standing frame is no statement)
    const wordless = tableOf([
      ...everyday(),
      start('run_start_left_84', 2, { turnStart: { made: 40, to: 60 } }),
      ...sprintPart(),
    ]);
    expect(flag(wordless, 'run_start_left_84')).toBe(false);
    expect(bandOf(wordless, GAIT_RUN)).toEqual(bandOf(plain, GAIT_RUN));
    // (the take is read like any other all the same: its stretch is there, and its stand starts a run)
    expect(loopOf(stated, 'run_start_left_84')).toEqual(loopOf(plain, 'run_start_left_84'));
    // kept to the run part: a sprint take that states one is counted as it always was
    const part = sprintPart().map((each) =>
      each.name === 'fast_start' || each.name === 'sprint_start' ? { ...each, ...turning } : each,
    );
    const sprinting = tableOf([...everyday(), ...part]);
    expect(flag(sprinting, 'fast_start')).toBe(true);
    expect(flag(sprinting, 'sprint_start')).toBe(true);
    for (const gait of [GAIT_WALK, GAIT_RUN, GAIT_SPRINT])
      expect(bandOf(sprinting, gait)).toEqual(bandOf(without, gait));
    // the compact file carries the statement
    const source = {
      format: 'soma-motion',
      version: 1,
      name: 'starts',
      takes: [...everyday(), start('run_start_left_84', 2, turning), ...sprintPart()],
    } as MotionSetSource;
    const packed = parseMotionSet(decodeMotionSet(encodeMotionSet(source)));
    expect(
      packed.takes.filter((each) => each.turnStart !== undefined).map((each) => each.name),
    ).toEqual(['run_start_left_84']);
  });
});
