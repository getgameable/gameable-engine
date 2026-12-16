import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  GAIT_RUN,
  GAIT_STAND,
  GAIT_WALK,
  MOTION_RATE_FASTEST,
  MOTION_RATE_SLOWEST,
  MOTION_RUN_STRIDE_LONGEST,
  MOTION_RUN_STRIDE_SHORTEST,
  MOTION_SERVES,
  MOTION_START,
  MOTION_START_STEER,
  MOTION_STRIDE_LONGEST,
  MOTION_STRIDE_SHORTEST,
  motionPaceFor,
  motionStartScale,
  type MotionPace,
} from './gait';
import {
  buildMotionTable,
  MOTION_FEATURES,
  parseMotionSet,
  searchMotion,
  type MotionRigNames,
  type MotionTakeSource,
} from './motionData';
import { createAnimator } from '../Animator';
import { createDirectedWalk, WALK_BODY, WALK_FEEL } from './directedWalk';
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

/**
 * A take: stand, move off along `heading`, a steady gait, slow, stand. The feet step under
 * the hips with the body's own speed, so a planted foot is still in the world.
 *
 * @param name The take's name.
 * @param heading Which way it goes, radians about +Y (the body turns to it as it moves off).
 * @param top Its steady speed, metres a second.
 * @param drift How far the whole take drifts up off the floor by its end, metres.
 * @param duty The share of a stride each foot is down: over a half is a walk (both feet
 *   down between steps), under it a run (both in the air between steps).
 * @param stride Metres a stride (two steps).
 * @param steady Seconds at its steady speed.
 * @returns The take, as a file states it.
 */
function take(
  name: string,
  heading: number,
  top: number,
  drift = 0,
  duty = 0.6,
  stride = 1,
  steady = 3,
): MotionTakeSource {
  const frames = (5 + steady) * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let x = 0;
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    // stand 1 s, speed up over 1 s, steady, slow over 1 s, stand 2 s
    const speed = top * Math.min(1, Math.max(0, t - 1), Math.max(0, 3 + steady - t));
    const yaw = heading * Math.min(1, Math.max(0, (t - 0.8) / 0.8));
    x += (Math.sin(yaw) * speed) / FPS;
    z += (Math.cos(yaw) * speed) / FPS;
    // a foot is down for `duty` of its stride
    phase = (phase + speed / FPS / stride) % 1;
    root.push(x, HIPS_Y + (drift * f) / frames, z);
    q.setFromAxisAngle(Y, yaw);
    bones.Hips.push(q.x, q.y, q.z, q.w);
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
  return { name, fps: FPS, frames, bones, root };
}

const file = (): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'test',
  kind: 'third-person',
  takes: [
    take('ahead', 0, 3),
    take('left', Math.PI / 2, 3),
    take('right', -Math.PI / 2, 3),
    take('floating', 0, 3, 0.4),
  ],
});

/** A set with two gaits: a walk at 1.2 m/s (120 steps a minute) and a run at 3.6 (180). */
const gaitsFile = (): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'gaits',
  takes: [take('walk', 0, 1.2, 0, 0.6, 1.2), take('run', 0, 3.6, 0, 0.35, 2.4)],
});

describe('parseMotionSet', () => {
  it('packs the takes, and leaves out one that breaks a rule, saying why', () => {
    const source = file() as { takes: MotionTakeSource[] };
    const short = { ...take('short', 0, 3), root: [0, 0, 0] };
    const data = parseMotionSet({ ...source, takes: [...source.takes, short] });
    expect(data.name).toBe('test');
    expect(data.takes.map((t) => t.name)).toEqual(['ahead', 'left', 'right', 'floating']);
    expect(data.refused).toEqual([
      { name: 'short', reason: expect.stringContaining('root track') as string },
    ]);
    expect(data.frames).toBe(4 * 8 * FPS);
    expect(data.rotations.length).toBe(data.frames * JOINTS.length * 4);
    expect(() => parseMotionSet({ format: 'soma-clips', clips: [] })).toThrow(/soma-motion/);
  });
});

describe('buildMotionTable', () => {
  const { root } = rig();
  const table = buildMotionTable(parseMotionSet(file()), root, NAMES);

  it('reads the root: its speed, its facing and the path ahead in its own frame', () => {
    const ahead = table.data.takes[0];
    const mid = ahead.first + 4 * FPS;
    expect(table.rootSpeed[mid]).toBeCloseTo(3, 1);
    // one second ahead at 3 m/s, straight on: 3 m along the root's own z
    expect(table.ahead[mid * 12 + 4]).toBeCloseTo(0, 1);
    expect(table.ahead[mid * 12 + 5]).toBeCloseTo(3, 1);
    // the take to the left, read as it moves off: the path bends to the root's left (+x)
    const left = table.data.takes[1];
    expect(table.ahead[(left.first + FPS) * 12 + 4]).toBeGreaterThan(0.3);
    // standing: nothing ahead
    expect(Math.abs(table.ahead[ahead.first * 12 + 5])).toBeLessThan(0.05);
  });

  it('reads which foot is down from its height and speed when the file does not say', () => {
    const ahead = table.data.takes[0];
    let both = 0;
    let none = 0;
    for (let f = ahead.first + 3 * FPS; f < ahead.first + 5 * FPS; f++) {
      const down = table.contacts[f * 2] + table.contacts[f * 2 + 1];
      if (down === 2) both += 1;
      if (down === 0) none += 1;
    }
    // a gait with each foot down 60 % of the time: mostly one foot down; a landing and a
    // lift are read a frame or two late (the foot is not yet still), never for long
    expect(none).toBeLessThan(2 * FPS * 0.3);
    expect(both).toBeLessThan(2 * FPS * 0.5);
    // standing: both down
    expect(table.contacts[ahead.first * 2] + table.contacts[ahead.first * 2 + 1]).toBe(2);
  });

  it('sets the hips over the floor per stance: a take that drifts off the floor stands on it', () => {
    const level = table.data.takes[0];
    const floating = table.data.takes[3];
    for (const at of [0.5, 4, 7.5]) {
      const f = Math.round(at * FPS);
      expect(table.hipsPosition[(floating.first + f) * 3 + 1]).toBeCloseTo(
        table.hipsPosition[(level.first + f) * 3 + 1],
        1,
      );
    }
  });

  it('finds a standing frame for a standing query and a moving one for a moving query', () => {
    const scaled = new Float32Array(MOTION_FEATURES);
    const out = { frame: -1, cost: 0 };
    const stand = new Float32Array(MOTION_FEATURES);
    stand.set(table.mean);
    stand.fill(0, 0, 6);
    stand.set([0, 1, 0, 1, 0, 1], 6);
    stand.fill(0, 18, 27);
    searchMotion(table, stand, scaled, out);
    expect(table.rootSpeed[out.frame]).toBeLessThan(0.3);
    // a run: the path of a body at 3 m/s straight on, with the feet and hips of a frame
    // in the middle of a run (the body's own motion carries on)
    const mid = table.data.takes[0].first + 4 * FPS;
    const run = new Float32Array(MOTION_FEATURES);
    for (let i = 0; i < MOTION_FEATURES; i++)
      run[i] =
        table.scale[i] > 0
          ? table.features[mid * MOTION_FEATURES + i] / table.scale[i] + table.mean[i]
          : table.mean[i];
    run.set([0, 1, 0, 2, 0, 3], 0);
    run.set([0, 1, 0, 1, 0, 1], 6);
    searchMotion(table, run, scaled, out);
    expect(table.rootSpeed[out.frame]).toBeGreaterThan(2);
  });

  it('searches a few thousand frames in well under a millisecond', () => {
    const scaled = new Float32Array(MOTION_FEATURES);
    const out = { frame: -1, cost: 0 };
    const query = new Float32Array(MOTION_FEATURES);
    query.set(table.mean);
    const rounds = 2000;
    const started = performance.now();
    for (let i = 0; i < rounds; i++) {
      query[1] = (i % 7) * 0.5;
      searchMotion(table, query, scaled, out);
    }
    const each = (performance.now() - started) / rounds;
    // 960 frames here; the cost is linear in the frames, so 4,000 frames is about four times this
    expect(each).toBeLessThan(0.25);
  });
});

describe('the gaits of a set', () => {
  const { root } = rig();
  const table = buildMotionTable(parseMotionSet(gaitsFile()), root, NAMES);
  const gaits = table.gaits;
  const [walk, run] = table.data.takes;
  const at = (t: (typeof table.data.takes)[number], seconds: number): number =>
    t.first + Math.round(seconds * FPS);

  it('reads standing, walking and running from the feet, never from a name', () => {
    expect(gaits.now[at(walk, 0.3)]).toBe(GAIT_STAND);
    expect(gaits.now[at(walk, 3.5)]).toBe(GAIT_WALK);
    expect(gaits.now[at(run, 3.5)]).toBe(GAIT_RUN);
    expect(gaits.now[at(run, 7.5)]).toBe(GAIT_STAND);
    expect(gaits.level[at(walk, 3.5)]).toBe(1);
    expect(gaits.level[at(walk, 5.6)]).toBe(0);
  });

  it('says where each frame is heading: a slow-down to a stand, a move-off to its gait', () => {
    expect(gaits.toward[at(walk, 3.5)]).toBe(GAIT_WALK);
    expect(gaits.toward[at(walk, 5.6)]).toBe(GAIT_STAND);
    expect(gaits.toward[at(run, 5.6)]).toBe(GAIT_STAND);
    expect(gaits.toward[at(run, 1.6)]).toBe(GAIT_RUN);
    // a run's slow-down passes through a walk's speed and serves a stop, never a walk
    const slowing = at(run, 5.7);
    expect(table.rootSpeed[slowing]).toBeLessThan(1.5);
    expect(gaits.serves[slowing] & MOTION_SERVES.walk).toBe(0);
    expect(gaits.serves[slowing] & (MOTION_SERVES.stand | MOTION_SERVES.stopRun)).not.toBe(0);
  });

  it('keeps a run`s stop a run`s to its end: a walk stops by a walk`s stop', () => {
    // The last steps a run comes to a stand through go at a walk's speed, and read as
    // walking: they serve a body that is running (or is in that stop), not one that walks.
    let tail = 0;
    for (let f = at(run, 5); f < at(run, 6.2); f++) {
      if (gaits.now[f] === GAIT_STAND) break;
      expect(gaits.serves[f] & MOTION_SERVES.stopRun).not.toBe(0);
      expect(gaits.serves[f] & MOTION_SERVES.stand).toBe(0);
      if (gaits.now[f] === GAIT_WALK) tail += 1;
    }
    expect(tail).toBeGreaterThan(3);
    // (the walk's own slow-down serves a body asked to stand, as ever)
    expect(gaits.serves[at(walk, 5.6)] & MOTION_SERVES.stand).not.toBe(0);
    expect(gaits.serves[at(walk, 5.6)] & MOTION_SERVES.stopRun).toBe(0);
    // A set whose only stop is its run's still stops a walk by it.
    const alone = buildMotionTable(
      parseMotionSet({
        format: 'soma-motion',
        version: 1,
        name: 'run',
        takes: [take('run', 0, 3.6, 0, 0.35, 2.4)],
      }),
      rig().root,
      NAMES,
    );
    let served = 0;
    for (let f = 5 * FPS; f < 6.2 * FPS; f++)
      if (alone.gaits.now[f] === GAIT_WALK && (alone.gaits.serves[f] & MOTION_SERVES.stand) !== 0)
        served += 1;
    expect(served).toBeGreaterThan(3);
  });

  it('stops a walking body by the walk`s take and a running body by the run`s, to its end', () => {
    const rigged = rig();
    const both = buildMotionTable(parseMotionSet(gaitsFile()), rigged.root, NAMES);
    const dt = 1 / 60;
    /** Go at a speed, then ask to stand a little later each time: the takes that stopped it. */
    const stops = (speed: number): { takes: Set<string>; jumps: number; stood: number } => {
      const takes = new Set<string>();
      let jumps = 0;
      let stood = 0;
      for (let k = 0; k < 8; k++) {
        const layer = createMotionLayer({ root: rigged.root, table: both });
        layer.on = true;
        const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
        const ask = 5 + k * 0.07;
        let jumpsAt = 0;
        for (let t = 0; t < ask + 6; t += dt) {
          const asked = t >= ask;
          frame.vz = t < 0.5 || asked ? 0 : speed;
          layer.restore();
          layer.update(frame);
          frame.x += layer.velocity[0] * dt;
          frame.z += layer.velocity[1] * dt;
          if (!asked) jumpsAt = layer.debug.jumps;
          else if (layer.engaged && layer.debug.take !== '' && layer.speed > 0.3)
            takes.add(layer.debug.take);
        }
        jumps = Math.max(jumps, layer.debug.jumps - jumpsAt);
        if (Math.hypot(layer.velocity[0], layer.velocity[1]) < 0.05) stood += 1;
      }
      return { takes, jumps, stood };
    };
    const walking = stops(1.2);
    expect([...walking.takes]).toEqual(['walk']);
    expect(walking.stood).toBe(8);
    // (a run's stop is entered once and played through its walking steps to its stand)
    const running = stops(3.6);
    expect([...running.takes]).toEqual(['run']);
    expect(running.jumps).toBeLessThanOrEqual(1);
    expect(running.stood).toBe(8);
  });

  it('finds the stands, what each leaves into, and where a body may idle and enter', () => {
    const first = gaits.stands.find((stand) => stand.take === 0);
    expect(first?.leaves).toBe(GAIT_WALK);
    expect(gaits.stands.find((stand) => stand.take === 1)?.leaves).toBe(GAIT_RUN);
    expect(gaits.stands.filter((stand) => stand.leaves === 0)).toHaveLength(2);
    expect(gaits.serves[at(walk, 7)] & MOTION_SERVES.rest).not.toBe(0);
    expect(gaits.serves[(first?.last ?? 0) - 2] & MOTION_SERVES.enterWalk).not.toBe(0);
    expect(gaits.serves[at(walk, 7)] & MOTION_SERVES.enterWalk).toBe(0);
  });

  it('measures the speeds and the cadence each gait covers', () => {
    expect(gaits.bands.map((band) => band.name)).toEqual(['walk', 'run']);
    const [w, r] = gaits.bands;
    expect(w.slowest).toBeGreaterThan(1.1);
    expect(w.fastest).toBeLessThan(1.3);
    // (what a steady stride's steps may be made shorter or longer, and beyond that the
    // little it may be played slower or faster)
    expect(w.from).toBeCloseTo(w.slowest * MOTION_RATE_SLOWEST * MOTION_STRIDE_SHORTEST, 5);
    expect(w.to).toBeCloseTo(w.fastest * MOTION_RATE_FASTEST * MOTION_STRIDE_LONGEST, 5);
    // (a run's steps are left as performed: its foot is not held where it lands)
    expect(r.from).toBeCloseTo(r.slowest * MOTION_RATE_SLOWEST * MOTION_RUN_STRIDE_SHORTEST, 5);
    expect(r.to).toBeCloseTo(r.fastest * MOTION_RATE_FASTEST * MOTION_RUN_STRIDE_LONGEST, 5);
    expect(r.slowest).toBeGreaterThan(3.3);
    expect(Math.abs(w.cadence - 120)).toBeLessThan(15);
    expect(Math.abs(r.cadence - 180)).toBeLessThan(25);
    expect(Math.abs(w.step - 0.6)).toBeLessThan(0.08);
    expect(Math.abs(gaits.cadence[0] - 120)).toBeLessThan(15);
  });

  it('answers a speed in the gait that covers it, and brings one nothing covers down, saying so', () => {
    const pace: MotionPace = { gait: 0, asked: 0, given: 0, limited: false };
    expect(motionPaceFor(gaits, 1.2, GAIT_STAND, pace)).toMatchObject({
      gait: GAIT_WALK,
      given: 1.2,
      limited: false,
    });
    expect(motionPaceFor(gaits, 3.6, GAIT_WALK, pace)).toMatchObject({ gait: GAIT_RUN });
    // between the walk's top and the run's slowest: the walk's top, never a slow run
    motionPaceFor(gaits, 2.2, GAIT_RUN, pace);
    expect(pace.gait).toBe(GAIT_WALK);
    expect(pace.limited).toBe(true);
    expect(pace.given).toBeCloseTo(gaits.bands[0].to, 5);
    // slower than any walk: the slowest walk
    motionPaceFor(gaits, 0.5, GAIT_STAND, pace);
    expect(pace).toMatchObject({ gait: GAIT_WALK, limited: true });
    expect(pace.given).toBeCloseTo(gaits.bands[0].from, 5);
    expect(motionPaceFor(gaits, 0, GAIT_WALK, pace)).toMatchObject({ gait: GAIT_STAND, given: 0 });
    // A speed asked at a band's very edge, having been through a 32-bit number on its way
    // (a game's velocity is one), may arrive a hair beyond it: that is still the band's.
    for (const band of gaits.bands) {
      for (const edge of [band.from, band.to]) {
        const through = new Float32Array([edge, edge * (1 + 2e-7), edge * (1 - 2e-7)]);
        for (const asked of through) {
          motionPaceFor(gaits, asked, band.gait, pace);
          expect(pace.limited, `${band.name} at ${String(asked)}`).toBe(false);
          expect(pace.gait).toBe(band.gait);
          expect(pace.given).toBe(asked);
        }
      }
      // (a real step outside it is still told)
      motionPaceFor(gaits, band.to + 0.01, band.gait, pace);
      if (band.gait === GAIT_RUN) expect(pace.limited).toBe(true);
    }
  });

  it('searches only the frames that serve what is asked', () => {
    // a query of the run's slow-down frame itself: found when anything may answer, and not
    // when only frames heading to a walk may
    const frame = at(run, 5.7);
    const query = new Float32Array(MOTION_FEATURES);
    for (let i = 0; i < MOTION_FEATURES; i++)
      query[i] =
        (table.scale[i] > 0 ? table.features[frame * MOTION_FEATURES + i] / table.scale[i] : 0) +
        table.mean[i];
    const scaled = new Float32Array(MOTION_FEATURES);
    const any = searchMotion(table, query, scaled, { frame: -1, cost: 0 });
    expect(Math.abs(any.frame - frame)).toBeLessThan(3);
    const walking = searchMotion(
      table,
      query,
      scaled,
      { frame: -1, cost: 0 },
      Infinity,
      MOTION_SERVES.walk,
    );
    expect(table.data.takeOf[walking.frame]).toBe(0);
    expect(gaits.serves[walking.frame] & MOTION_SERVES.walk).not.toBe(0);
  });

  it('plays a walk at a walk`s speed with a run in the set: never a run played slowly', () => {
    const rigged = rig();
    const both = buildMotionTable(parseMotionSet(gaitsFile()), rigged.root, NAMES);
    const layer = createMotionLayer({ root: rigged.root, table: both });
    layer.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    let running = 0;
    let moving = 0;
    let limited = 0;
    let travelled = 0;
    for (let t = 0; t < 16; t += dt) {
      // 1.2 m/s for six seconds, then 2.2 (which nothing covers), then stand
      frame.vz = t < 0.5 ? 0 : t < 6.5 ? 1.2 : t < 12 ? 2.2 : 0;
      layer.restore();
      layer.update(frame);
      frame.x += layer.velocity[0] * dt;
      frame.z += layer.velocity[1] * dt;
      frame.yaw += layer.velocity[2] * dt;
      if (frame.vz > 0 && layer.engaged) {
        moving += 1;
        if (layer.debug.take === 'run' || layer.debug.gait === 'run') running += 1;
        if (t > 8 && t < 12) {
          travelled += layer.velocity[1] * dt;
          if (layer.pace.limited) limited += 1;
        }
      }
    }
    expect(moving).toBeGreaterThan(600);
    expect(running).toBe(0);
    // asked 2.2: told it is limited, and moved at the walk's own top
    expect(limited).toBeGreaterThan(200);
    expect(layer.pace.asked).toBe(0);
    expect(travelled / 4).toBeGreaterThan(1.1);
    expect(travelled / 4).toBeLessThan(both.gaits.bands[0].to + 0.1);
  });
});

describe('a set as the studio writes it', () => {
  it('keeps the parts asked for, and leaves the takes with objects out unless asked', () => {
    const file = {
      format: 'soma-motion',
      version: 1,
      takes: [
        { ...take('stand about', 0, 0), module: 'idle' },
        { ...take('walk on', 0, 1.2, 0, 0.6, 1.2), module: 'walk' },
        { ...take('run on', 0, 3.6, 0, 0.35, 2.4), module: 'run' },
        { ...take('over a box', 0, 3.6, 0, 0.35, 2.4), module: 'actions' },
        take('says nothing', 0, 3),
      ],
    };
    const all = parseMotionSet(file);
    expect(all.takes.map((t) => t.name)).toEqual([
      'stand about',
      'walk on',
      'run on',
      'says nothing',
    ]);
    expect(all.modules).toEqual(['idle', 'walk', 'run']);
    expect(all.refused).toHaveLength(0);
    const walking = parseMotionSet(file, { modules: ['idle', 'walk'] });
    expect(walking.takes.map((t) => t.name)).toEqual(['stand about', 'walk on', 'says nothing']);
    // a walk alone covers a walk's speeds and nothing else
    const { root } = rig();
    const table = buildMotionTable(walking, root, NAMES);
    expect(table.gaits.bands.map((band) => band.name)).toContain('walk');
    expect(table.gaits.bands.some((band) => band.from > 2.5 && band.name === 'run')).toBe(false);
  });

  it('takes a retime as the studio states it: a factor, applied or not', () => {
    const slow = take('slow', 0, 0.6, 0, 0.6, 1.2, 8);
    const file = {
      format: 'soma-motion',
      version: 1,
      takes: [
        { ...slow, name: 'to apply', retime: { factor: 2, applied: false, why: 'half pace' } },
        { ...slow, name: 'applied', retime: { factor: 2, applied: true } },
      ],
    };
    // (by default a take that needs playing over 1.6 times faster is left out, and said)
    const usual = parseMotionSet(file);
    expect(usual.takes.map((t) => t.name)).toEqual(['applied']);
    expect(usual.refused[0]).toMatchObject({ name: 'to apply' });
    expect(usual.refused[0].reason).toContain('too slowly');
    const data = parseMotionSet(file, { maxRetime: 4 });
    expect(data.takes.map((t) => t.retime)).toEqual([2, 1]);
    expect(data.takes[0].last - data.takes[0].first).toBeLessThan(
      (data.takes[1].last - data.takes[1].first) * 0.8,
    );
  });

  it('brings a body that travels further than its feet step down to what the feet carry', () => {
    const { root } = rig();
    const honest = take('honest', 0, 1.2, 0, 0.6, 1.2, 6);
    const drifting = {
      ...honest,
      name: 'drifting',
      root: Array.from(honest.root, (v, i) => (i % 3 === 1 ? v : v * 1.4)),
    };
    const table = buildMotionTable(
      parseMotionSet({ format: 'soma-motion', version: 1, takes: [honest, drifting] }),
      root,
      NAMES,
    );
    expect(table.travel[0]).toBe(1);
    expect(Math.abs(table.travel[1] - 1 / 1.4)).toBeLessThan(0.05);
    // the speed the strides really make, on both
    const mid = (k: number): number => table.data.takes[k].first + 5 * FPS;
    expect(Math.abs(table.rootSpeed[mid(1)] - table.rootSpeed[mid(0)])).toBeLessThan(0.1);
  });

  it('leaves the body`s travel in the air as read, and a take with an object alone', () => {
    const { root } = rig();
    // a run whose body travels 1.4 times as far as its feet step: only its time on the
    // ground is brought down, so it ends up faster than its feet alone would make it
    const run = take('run', 0, 3.6, 0, 0.35, 2.4, 6);
    const stretch = (source: MotionTakeSource, name: string): MotionTakeSource => ({
      ...source,
      name,
      root: Array.from(source.root, (v, i) => (i % 3 === 1 ? v : v * 1.4)),
    });
    const table = buildMotionTable(
      parseMotionSet(
        {
          format: 'soma-motion',
          version: 1,
          takes: [
            stretch(run, 'drifting run'),
            { ...stretch(run, 'over a box'), module: 'actions' },
          ],
        },
        { modules: ['actions'] },
      ),
      root,
      NAMES,
    );
    const [drifting, action] = table.data.takes;
    expect(table.travel[1]).toBe(1);
    const mid = (t: typeof drifting): number => t.first + 5 * FPS;
    // the action's body goes as the file says: 1.4 x 3.6 m/s
    expect(Math.abs(table.rootSpeed[mid(action)] - 3.6 * 1.4)).toBeLessThan(0.15);
    // the run's is brought down for its time on the ground only: its share is between the
    // feet's own (1 / 1.4) and none, and its speed between the feet's (3.6) and the read's
    expect(table.travel[0]).toBeGreaterThan(1 / 1.4 + 0.02);
    expect(table.travel[0]).toBeLessThan(0.97);
    expect(table.rootSpeed[mid(drifting)]).toBeGreaterThan(3.7);
    expect(table.rootSpeed[mid(drifting)]).toBeLessThan(4.9);
  });

  it('reads a turn on the spot as stepping, not standing: no place to idle, no move-off', () => {
    const frames = 6 * FPS;
    const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
    const root: number[] = [];
    const q = new Quaternion();
    const stand = legAngles(ANKLE, 0);
    for (let f = 0; f < frames; f++) {
      // stand 2 s, turn a quarter over 1.5 s, stand 2.5 s
      const turned = (Math.PI / 2) * Math.min(1, Math.max(0, (f / FPS - 2) / 1.5));
      q.setFromAxisAngle(Y, turned);
      bones.Hips.push(q.x, q.y, q.z, q.w);
      root.push(0, HIPS_Y, 0);
      for (const side of ['Left', 'Right'] as const)
        for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
          q.setFromAxisAngle(X, stand[i]);
          bones[joint].push(q.x, q.y, q.z, q.w);
        }
    }
    const { root: rigRoot } = rig();
    const table = buildMotionTable(
      parseMotionSet({
        format: 'soma-motion',
        version: 1,
        takes: [{ name: 'turn', fps: FPS, frames, bones, root }],
      }),
      rigRoot,
      NAMES,
    );
    const g = table.gaits;
    const at = (seconds: number): number => Math.round(seconds * FPS);
    expect(g.now[at(1)]).toBe(GAIT_STAND);
    expect(g.now[at(2.75)]).not.toBe(GAIT_STAND);
    expect(g.now[at(5)]).toBe(GAIT_STAND);
    expect(g.serves[at(1)] & MOTION_SERVES.rest).not.toBe(0);
    expect(g.serves[at(2.75)] & MOTION_SERVES.rest).toBe(0);
    expect(g.serves[at(2.75)] & MOTION_SERVES.stand).not.toBe(0);
    expect(g.stands.every((s) => s.leaves === 0)).toBe(true);
    expect(g.bands).toHaveLength(0);
  });
});

describe('a character sent to a spot', () => {
  /**
   * Send a character on the walking set somewhere and run until it has arrived.
   *
   * @param x The spot.
   * @param z The spot.
   * @param facing The facing to arrive with, or none.
   * @returns The plan, how it arrived, where the walker ended and what was played.
   */
  function send(
    x: number,
    z: number,
    facing?: number,
  ): {
    kind: string;
    stride: number;
    error: number;
    seconds: number;
    walker: { x: number; z: number; yaw: number };
    arrived: number;
    performed: boolean;
    worstTurn: number;
  } {
    const { root, bones } = rig();
    const table = buildMotionTable(
      parseMotionSet({
        format: 'soma-motion',
        version: 1,
        takes: [take('walk', 0, 1.2, 0, 0.6, 1.2), take('stand', 0, 0)],
      }),
      root,
      NAMES,
    );
    const motion = createMotionLayer({ root, table });
    motion.on = true;
    const walk = createDirectedWalk({ motion });
    const walker = { x: 0, z: 0, yaw: 0 };
    const dt = 1 / 60;
    let arrived = 0;
    walk.onArrive = () => {
      arrived += 1;
    };
    const last = new Map<string, Quaternion>();
    let worstTurn = 0;
    let performed = false;
    const step = (): void => {
      walk.update(dt, walker);
      motion.restore();
      motion.update({
        dt,
        x: walker.x,
        z: walker.z,
        yaw: walker.yaw,
        vx: walk.ask[0],
        vz: walk.ask[1],
      });
      performed ||= motion.performing;
      for (const [name, b] of bones) {
        const before = last.get(name);
        if (before) worstTurn = Math.max(worstTurn, before.angleTo(b.quaternion));
        else last.set(name, new Quaternion());
        (last.get(name) as Quaternion).copy(b.quaternion);
      }
    };
    for (let i = 0; i < 30; i++) step();
    const plan = walk.go({ x, z, ...(facing !== undefined ? { facing } : {}) }, walker);
    const kind = plan.kind;
    const stride = plan.stride;
    for (let i = 0; i < 60 * 30 && walk.active; i++) step();
    return {
      kind,
      stride,
      error: walk.arrival.error,
      seconds: walk.arrival.seconds,
      walker,
      arrived,
      performed,
      worstTurn,
    };
  }

  it('walks a way that has room for steady strides, instead of stretching one take over it', () => {
    // the set's one walk goes 4.8 m from its stand to its stand and holds a steady walk on
    // the way: a spot 5.3 m ahead is NOT that take with every step a tenth longer; it is a
    // walk with its own start and stop
    const there = send(0, 5.3);
    expect(there.kind).toBe('walk');
    expect(there.performed).toBe(false);
    expect(there.arrived).toBe(1);
    expect(there.error).toBeLessThan(0.3);
    expect(Math.abs(there.walker.x)).toBeLessThan(0.1);
    expect((there.worstTurn * 180) / Math.PI).toBeLessThan(20);
  });

  it('walks a long way with the takes` own start and stop, and stops near the spot', () => {
    const far = send(0, 12);
    expect(far.kind).toBe('walk');
    expect(far.performed).toBe(false);
    expect(far.arrived).toBe(1);
    expect(far.error).toBeLessThan(0.6);
    // at the walk's own speed: about ten seconds of walking, a start and a stop
    expect(far.seconds).toBeGreaterThan(9);
    expect(far.seconds).toBeLessThan(16);
  });

  it('goes to spots off its facing, one after another, and stands near each', () => {
    // (the set has one straight walk and no turn: the walker's steering does the turning)
    for (const [x, z] of [
      [0.9, 2.2],
      [-1.4, 3.6],
      [2.5, 5.5],
    ]) {
      const there = send(x, z);
      expect(there.arrived).toBe(1);
      expect(there.error).toBeLessThan(0.3);
      expect(Math.hypot(there.walker.x - x, there.walker.z - z)).toBeLessThan(0.3);
    }
  });

  it('has nowhere to go when it is already there', () => {
    const here = send(0.05, 0.05);
    expect(here.kind).toBe('none');
    expect(here.arrived).toBe(1);
  });

  /**
   * A character on a set of the takes given, sent to spots straight ahead one after
   * another, every frame watched.
   *
   * @param takes The set's takes.
   * @param feel Whether the walk's feel pass is on.
   * @returns The walk, its layer, the walker, and a way to run it.
   */
  function stage(
    takes: MotionTakeSource[],
    feel: boolean | { steer?: boolean; pace?: boolean; settle?: boolean; facing?: boolean } = false,
  ): {
    walk: ReturnType<typeof createDirectedWalk>;
    motion: ReturnType<typeof createMotionLayer>;
    walker: { x: number; z: number; yaw: number };
    stops: number[];
    arrivals: number[];
    /** What the walk said, in the order it said it: `stop`, `stopped`, `arrived`. */
    said: string[];
    step(): void;
    until(done: () => boolean, most?: number): number;
  } {
    const { root } = rig();
    const table = buildMotionTable(
      parseMotionSet({ format: 'soma-motion', version: 1, takes }),
      root,
      NAMES,
    );
    const motion = createMotionLayer({ root, table });
    motion.on = true;
    const walk = createDirectedWalk({ motion, feel });
    const walker = { x: 0, z: 0, yaw: 0 };
    const stops: number[] = [];
    const arrivals: number[] = [];
    const said: string[] = [];
    walk.onStop = (left) => {
      stops.push(left);
      said.push('stop');
    };
    walk.onStopped = () => said.push('stopped');
    walk.onArrive = (arrival) => {
      arrivals.push(arrival.error);
      said.push('arrived');
    };
    const dt = 1 / 60;
    const step = (): void => {
      walk.update(dt, walker);
      motion.restore();
      motion.update({
        dt,
        x: walker.x,
        z: walker.z,
        yaw: walker.yaw,
        vx: walk.ask[0],
        vz: walk.ask[1],
      });
    };
    const until = (done: () => boolean, most = 60 * 40): number => {
      let n = 0;
      while (n < most && !done()) {
        step();
        n += 1;
      }
      return n;
    };
    for (let i = 0; i < 30; i++) step();
    return { walk, motion, walker, stops, arrivals, said, step, until };
  }

  it('says three moments in order: its stop begins, it no longer travels, it has arrived', () => {
    // a walk with a stop of the set; one take played through; a run
    for (const [z, pace] of [
      [12, 1.2],
      [5, 1.2],
      [30, 3.6],
    ]) {
      const { walk, motion, walker, said, step } = stage([
        take('walk', 0, 1.2, 0, 0.6, 1.2),
        take('run', 0, 3.6, 0, 0.35, 2.4, 5),
        take('stand', 0, 0),
      ]);
      walk.go({ x: 0, z, pace }, walker);
      let speedWhenStopped = -1;
      for (let i = 0; i < 60 * 40 && walk.active; i++) {
        step();
        if (speedWhenStopped < 0 && said.includes('stopped'))
          speedWhenStopped = Math.hypot(motion.velocity[0], motion.velocity[1]);
      }
      expect(said, `to ${String(z)} m at ${String(pace)}`).toEqual(['stop', 'stopped', 'arrived']);
      // (said as it comes to a stand, not while it still travels at a walk)
      expect(speedWhenStopped).toBeGreaterThanOrEqual(0);
      expect(speedWhenStopped).toBeLessThan(0.25);
    }
    // a turn on the spot is not a walk: none of the walk's stop moments
    const turn = stage([take('walk', 0, 1.2, 0, 0.6, 1.2), take('stand', 0, 0)]);
    turn.walk.face(0.2, turn.walker);
    turn.until(() => !turn.walk.active);
    expect(turn.said).toEqual(['arrived']);
  });

  /**
   * A take that turns on the spot through an angle, the way a set marks one (`kind: 'turn'`,
   * `turns`): it stands, turns between 0.8 and 1.6 s hardly travelling, and stands.
   *
   * @param name Its name.
   * @param angle The turn, radians (left positive).
   * @param pace How the set marks it.
   * @returns The take.
   */
  const marked = (name: string, angle: number, pace: 'quick' | 'easy'): MotionTakeSource => ({
    ...take(name, angle, 0.04, 0, 0.6, 1, 0),
    kind: 'turn',
    turns: [{ from: 22, to: 52, turnDeg: (angle * 180) / Math.PI, pace }],
  });

  it("turns on the spot by the set's marked turn: the facing set at once, the layer's turn played", () => {
    const { walk, motion, walker, said, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      marked('quarter left', Math.PI / 2, 'quick'),
      marked('quarter right', -Math.PI / 2, 'quick'),
      take('stand', 0, 0),
    ]);
    expect(motion.table.turns).toHaveLength(2);
    walk.face(-1.4, walker);
    expect(walk.phase).toBe('facing');
    step();
    // the game's facing is the way asked at once; the drawn body is still where it was
    expect(walker.yaw).toBeCloseTo(-1.4, 6);
    let inTurn = 0;
    let byTakes = 0;
    let byPull = 0;
    let name = '';
    for (let i = 0; i < 60 * 8 && walk.active; i++) {
      step();
      const at = motion.debug.at;
      if (at >= 0 && motion.table.turnAt[at] >= 0) {
        inTurn += 1;
        name = motion.debug.take;
      }
      byTakes += motion.carried[2] / 60;
      byPull += (motion.velocity[2] - motion.carried[2]) / 60;
    }
    expect(said).toEqual(['arrived']);
    // the marked turn that goes round that way was played, and it did the turning
    expect(inTurn).toBeGreaterThan(10);
    expect(name).toBe('quarter right');
    expect(byTakes).toBeLessThan(-1.2);
    expect(Math.abs(byPull)).toBeLessThan(0.2);
    expect(walker.yaw).toBeCloseTo(-1.4, 6);
    expect(walk.arrival.facingError).toBeLessThan(0.06);
  });

  it('sent to a spot beside it, moves off by the take that turns that way as it starts', () => {
    // (a walk ahead and a walk that turns a quarter to the left as it moves off; no turn on
    // the spot in the set at all)
    const { walk, motion, walker, arrivals, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('walk left', Math.PI / 2, 1.2, 0, 0.6, 1.2),
      take('stand', 0, 0),
    ]);
    const plan = walk.go({ x: 6, z: 0 }, walker);
    expect(plan.kind).toBe('walk');
    expect(walk.phase).toBe('walking');
    // the layer is held on the move-off the walk chose until its turn is made
    expect(motion.direction.hold).toBe(true);
    let onIt = 0;
    let turnedOnIt = 0;
    let byTakes = 0;
    let byPull = 0;
    let furthestBack = 0;
    for (let i = 0; i < 60 * 30 && walk.active; i++) {
      step();
      if (motion.direction.hold && walk.phase === 'walking') {
        onIt += 1;
        expect(motion.debug.take === 'walk left' || motion.debug.take === '').toBe(true);
        turnedOnIt = walker.yaw;
      }
      byTakes += motion.carried[2] / 60;
      byPull += (motion.velocity[2] - motion.carried[2]) / 60;
      furthestBack = Math.min(furthestBack, walker.z);
    }
    expect(onIt).toBeGreaterThan(30);
    // its turn came round to the way (a quarter to the left), made by the take
    expect(turnedOnIt).toBeGreaterThan(1.3);
    expect(turnedOnIt).toBeLessThan(1.85);
    expect(byTakes).toBeGreaterThan(1.2);
    expect(Math.abs(byPull)).toBeLessThan(0.35);
    expect(motion.direction.hold).toBe(false);
    expect(motion.turnScale).toBe(1);
    expect(arrivals).toHaveLength(1);
    expect(walk.arrival.error).toBeLessThan(0.4);
    // no way round behind it
    expect(furthestBack).toBeGreaterThan(-0.6);
  });

  it("sent to a spot behind it, turns by the set's marked turn and goes as the last of it is made", () => {
    for (const pace of [1.2, 3.6]) {
      const { walk, motion, walker, arrivals, step } = stage([
        take('walk', 0, 1.2, 0, 0.6, 1.2),
        take('run', 0, 3.6, 0, 0.35, 2.4, 5),
        marked('half turn', Math.PI * 0.95, 'quick'),
        take('stand', 0, 0),
      ]);
      const plan = walk.go({ x: 0, z: -30, pace }, walker);
      expect(plan.gait).toBe(pace > 2 ? 'run' : 'walk');
      expect(walk.phase).toBe('facing');
      let wentAt = -1;
      let offThen = 0;
      let widest = 0;
      for (let i = 0; i < 60 * 60 && walk.active; i++) {
        step();
        widest = Math.max(widest, Math.abs(walker.x));
        if (wentAt < 0 && walk.phase !== 'facing') {
          wentAt = i / 60;
          offThen = Math.abs(motion.offset[2]);
        }
      }
      // it went before the turn was all made (the take turns for 0.8 s from where it is
      // entered, and stands on after), with only the last of the turn still to make
      expect(wentAt).toBeGreaterThan(0.4);
      expect(wentAt).toBeLessThan(0.87);
      expect(offThen).toBeLessThan(0.65);
      expect(arrivals).toHaveLength(1);
      expect(widest).toBeLessThan(1);
      expect(walk.arrival.error).toBeLessThan(0.6);
    }
  });

  it('enters the marked turn where its turning begins before a run or for a quick arrival, and whole otherwise', () => {
    // (a half turn marked from 0.2 s: the performer stands in it for 0.6 s before turning)
    const windUp = (): MotionTakeSource => ({
      ...take('half turn', Math.PI * 0.95, 0.04, 0, 0.6, 1, 0),
      kind: 'turn',
      turns: [{ from: 6, to: 52, turnDeg: 171, pace: 'quick' }],
    });
    /**
     * Send it to a spot behind and say when the body has turned a quarter, and what the
     * layer was asked for its turn.
     *
     * @param how The pace and the arrival.
     * @returns Seconds from the ask to a quarter turned, and the entry asked.
     */
    const quarterAt = (how: { pace: number; arrive?: 'quick' }): { at: number; entry: string } => {
      const { walk, motion, walker, step } = stage([
        take('walk', 0, 1.2, 0, 0.6, 1.2),
        take('run', 0, 3.6, 0, 0.35, 2.4, 5),
        windUp(),
        take('stand', 0, 0),
      ]);
      walk.go({ x: 0, z: -30, ...how }, walker);
      expect(walk.phase).toBe('facing');
      const entry = motion.turnEntry;
      let at = -1;
      for (let i = 0; i < 60 * 6 && at < 0; i++) {
        step();
        // (the drawn body against the way it is to face: the game's facing is there already)
        if (Math.abs(motion.offset[2]) < Math.PI / 2 && i > 2) at = i / 60;
      }
      for (let i = 0; i < 60 * 40 && walk.active; i++) step();
      // (set back when the walk is over)
      expect(motion.turnEntry).toBe('whole');
      expect(walk.arrival.error).toBeLessThan(0.6);
      return { at, entry };
    };
    const walked = quarterAt({ pace: 1.2 });
    const ran = quarterAt({ pace: 3.6 });
    const quick = quarterAt({ pace: 1.2, arrive: 'quick' });
    expect(walked.entry).toBe('whole');
    expect(ran.entry).toBe('turning');
    expect(quick.entry).toBe('turning');
    // whole: the wind-up is played (0.6 s) before the body turns; entered where the turning
    // begins, all but a tenth of a second of it is left out
    expect(walked.at).toBeGreaterThan(0.9);
    expect(ran.at).toBeLessThan(walked.at - 0.35);
    expect(quick.at).toBeLessThan(walked.at - 0.35);
    expect(ran.at).toBeGreaterThan(0.2);
  });

  it('holds its place through a turn on the spot: the travel of the take is taken out as far as the hold of the feet reaches', () => {
    /**
     * A marked half turn whose performer travels as he turns, and how far the game's place
     * has moved when the turn to a facing asked is made.
     *
     * @param travels Metres the take travels over its turn.
     * @returns Metres the game's place moved, and the layer's scale of travel afterwards.
     */
    const movedBy = (travels: number): { moved: number; scale: number; least: number } => {
      const { walk, motion, walker, step } = stage([
        take('walk', 0, 1.2, 0, 0.6, 1.2),
        {
          // (speeds up over a second and slows over the next: it travels `travels` metres)
          ...take('half turn', Math.PI * 0.9, travels, 0, 0.6, 1, 0),
          kind: 'turn',
          turns: [{ from: 22, to: 95, turnDeg: 162, pace: 'quick' }],
        },
        take('stand', 0, 0),
      ]);
      const from = { x: walker.x, z: walker.z };
      walk.face(2.8, walker);
      expect(walk.phase).toBe('facing');
      let least = 1;
      for (let i = 0; i < 60 * 8 && walk.active; i++) {
        step();
        least = Math.min(least, motion.direction.stride);
      }
      expect(walk.active).toBe(false);
      expect(walk.arrival.facingError).toBeLessThan(0.06);
      return {
        moved: Math.hypot(walker.x - from.x, walker.z - from.z),
        scale: motion.direction.stride,
        least,
      };
    };
    // a turn that travels less than the hold of a planted foot reaches: the place is held
    const small = movedBy(0.08);
    expect(small.least).toBeLessThan(0.05);
    expect(small.moved).toBeLessThan(0.03);
    // (the layer's scale of a take's travel is given back when the turn is made)
    expect(small.scale).toBe(1);
    // one that travels far more: no more is taken out under a planted foot than the hold
    // reaches, counted from when that foot came down (a foot is not dragged for it); the
    // rest of the travel is the take's
    const large = movedBy(0.6);
    expect(large.moved).toBeGreaterThan(0.05);
    expect(large.moved).toBeLessThan(0.5);
    expect(large.scale).toBe(1);
  });

  it("stops a walk to a spot by a walk's stop, never by the slow last steps of a run's stop", () => {
    for (const z of [4, 5.3, 6.1, 7.4, 9]) {
      const { walk, motion, walker, step } = stage([
        take('walk', 0, 1.2, 0, 0.6, 1.2),
        take('run', 0, 3.6, 0, 0.35, 2.4, 5),
        take('stand', 0, 0),
      ]);
      const gaits = motion.table.gaits;
      // (the set has such steps: a run's stop comes down through steps that read as a walk,
      // and the set says they serve a body that runs only)
      let tail = 0;
      for (let f = 0; f < motion.table.data.frames; f++)
        if (gaits.now[f] === GAIT_WALK && (gaits.serves[f] & MOTION_SERVES.stopRun) !== 0)
          tail += 1;
      expect(tail).toBeGreaterThan(0);
      walk.go({ x: 0, z, pace: 1.2 }, walker);
      let stopped = 0;
      let byRun = 0;
      for (let i = 0; i < 60 * 40 && walk.active; i++) {
        step();
        const at = motion.debug.at;
        if (walk.phase !== 'stopping' || at < 0 || gaits.now[at] === GAIT_STAND) continue;
        stopped += 1;
        if ((gaits.serves[at] & MOTION_SERVES.stopRun) !== 0) byRun += 1;
      }
      expect(walk.active).toBe(false);
      expect(stopped, `to ${String(z)} m`).toBeGreaterThan(5);
      expect(byRun, `to ${String(z)} m`).toBe(0);
      expect(walk.arrival.error, `to ${String(z)} m`).toBeLessThan(0.3);
    }
  });

  it('does not stand waiting when the turn before a run is an unhurried one: entered where its turning begins, it still turns', () => {
    // (a quarter-ish turn to the right the performer makes slowly: 40 degrees over 0.8 s,
    // never as fast as 60 degrees a second. Entered "where a fast turning begins" it was
    // entered at its END, nothing turned, and the walk waited five seconds for a facing
    // that never came: a rider sent back to its vehicle stood that long.)
    const { walk, motion, walker, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('run', 0, 3.6, 0, 0.35, 2.4, 5),
      marked('slow right', -0.7, 'easy'),
      marked('slow left', 0.7, 'easy'),
      take('stand', 0, 0),
    ]);
    const way = -0.72;
    const spot = { x: Math.sin(way) * 20, z: Math.cos(way) * 20 };
    walk.go({ ...spot, pace: 3.6, arrive: 'quick' }, walker);
    expect(walk.phase).toBe('facing');
    expect(motion.turnEntry).toBe('turning');
    let going = -1;
    let turned = 0;
    for (let i = 0; i < 60 * 6 && going < 0; i++) {
      step();
      const at = motion.debug.at;
      if (at >= 0 && motion.table.turnAt[at] >= 0) turned += motion.carried[2] / 60;
      const toward =
        (motion.velocity[0] * (spot.x - walker.x) + motion.velocity[1] * (spot.z - walker.z)) /
        Math.hypot(spot.x - walker.x, spot.z - walker.z);
      if (toward > 0.5) going = i / 60;
    }
    // the marked turn turned the body (most of the angle), and it is off within two seconds
    expect(turned).toBeLessThan(-0.35);
    expect(going).toBeGreaterThan(0);
    expect(going).toBeLessThan(2);
  });

  it('enters both turns of a move to a near spot where their turning begins', () => {
    const { walk, motion, walker, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      marked('half left', Math.PI * 0.95, 'quick'),
      marked('half right', -Math.PI * 0.95, 'quick'),
      take('stand', 0, 0),
    ]);
    // a metre behind it, to arrive facing as it faces now: a turn toward it, a few steps,
    // a turn back
    walk.go({ x: 0, z: -1, facing: 0 }, walker);
    expect(walk.phase).toBe('facing');
    expect(motion.turnEntry).toBe('turning');
    let entries = '';
    let was = false;
    for (let i = 0; i < 60 * 30 && walk.active; i++) {
      step();
      const at = motion.debug.at;
      const turning = at >= 0 && motion.table.turnAt[at] >= 0;
      if (turning && !was) entries += motion.turnEntry === 'turning' ? 't' : 'w';
      was = turning;
    }
    expect(walk.active).toBe(false);
    expect(entries).toBe('tt');
    expect(motion.turnEntry).toBe('whole');
    expect(walk.arrival.error).toBeLessThan(0.3);
    expect(walk.arrival.facingError).toBeLessThan(0.1);
  });

  it('turns to a near spot on the spot first, whatever its move-offs do', () => {
    const { walk, walker, arrivals, until } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('walk left', Math.PI / 2, 1.2, 0, 0.6, 1.2),
      take('steps', 0, 0.9, 0, 0.6, 1, 0),
      marked('quarter left', Math.PI / 2, 'quick'),
      take('stand', 0, 0),
    ]);
    walk.go({ x: 0.8, z: 0 }, walker);
    expect(walk.phase).toBe('facing');
    until(() => !walk.active);
    expect(arrivals).toHaveLength(1);
    expect(walk.arrival.error).toBeLessThan(0.4);
  });

  it('a quick arrival at a run lands on the spot, and is still no later than an unhurried one', () => {
    const stillAt = (arrive: 'easy' | 'quick'): number => {
      const { walk, walker, said, arrivals, step } = stage([
        take('walk', 0, 1.2, 0, 0.6, 1.2),
        take('run', 0, 3.6, 0, 0.35, 2.4, 5),
        take('stand', 0, 0),
      ]);
      walk.go({ x: 0, z: 30, pace: 3.6, arrive }, walker);
      let at = -1;
      let furthest = 0;
      for (let i = 0; i < 60 * 40 && walk.active; i++) {
        step();
        furthest = Math.max(furthest, walker.z);
        if (at < 0 && said.includes('stopped')) at = i / 60;
      }
      expect(arrivals).toHaveLength(1);
      expect(walk.arrival.error).toBeLessThan(0.5);
      expect(furthest - 30).toBeLessThan(0.2);
      return at;
    };
    const easy = stillAt('easy');
    const quick = stillAt('quick');
    expect(quick).toBeGreaterThan(0);
    // (this set has one kind of stop: the quick arrival takes it a stride later at most)
    expect(quick).toBeLessThanOrEqual(easy + 0.5);
  });

  it('sent at a run to a spot behind it, turns on the spot first, then runs straight', () => {
    // (a set with a turn on the spot: half a turn made in under a second, hardly travelling)
    const { walk, motion, walker, arrivals, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('run', 0, 3.6, 0, 0.35, 2.4, 5),
      take('turn', Math.PI * 0.95, 0.04, 0, 0.6, 1, 0),
      take('stand', 0, 0),
    ]);
    const plan = walk.go({ x: 0, z: -30, pace: 3.6 }, walker);
    expect(plan.gait).toBe('run');
    expect(walk.phase).toBe('facing');
    let widest = 0;
    let ran = 0;
    let turnedAt = -1;
    for (let i = 0; i < 60 * 40 && walk.active; i++) {
      step();
      widest = Math.max(widest, Math.abs(walker.x));
      if (motion.debug.gait === 'run') ran += 1;
      if (turnedAt < 0 && walk.phase !== 'facing') turnedAt = Math.abs(walker.yaw);
    }
    // it had turned most of the way round before it set off
    expect(turnedAt).toBeGreaterThan(2.4);
    expect(arrivals).toHaveLength(1);
    expect(ran).toBeGreaterThan(60 * 4);
    // straight there: no wide arc to one side
    expect(widest).toBeLessThan(1);
    expect(walk.arrival.error).toBeLessThan(0.6);
    expect(walk.plan.gait).toBe('run');
  });

  it('stops by one stop of the set, begun where its own travel is what is left, and never passes the spot', () => {
    // walks at 1.0, 1.3 and 1.6 m/s: three stops of different lengths; spots far enough that
    // no one take goes there, so it is a walk with a stop chosen as it nears
    for (const z of [11.3, 12.1, 13.4, 14.2]) {
      const { walk, motion, walker, stops, arrivals, step } = stage([
        take('walk slow', 0, 1.0, 0, 0.6, 1.1),
        take('walk', 0, 1.3, 0, 0.6, 1.2),
        take('walk brisk', 0, 1.6, 0, 0.6, 1.3),
        take('stand', 0, 0),
      ]);
      const plan = walk.go({ x: 0, z, pace: 1.5 }, walker);
      expect(plan.kind).toBe('walk');
      let furthest = 0;
      let jumpsWhileStopping = -1;
      let jumped = 0;
      for (let i = 0; i < 60 * 40 && walk.active; i++) {
        step();
        furthest = Math.max(furthest, walker.z);
        if (walk.phase === 'stopping') {
          // (the stop it chose is played through: nothing else is looked for until it stands)
          if (jumpsWhileStopping < 0) jumpsWhileStopping = motion.debug.jumps;
          jumped = motion.debug.jumps - jumpsWhileStopping;
        }
      }
      expect(arrivals).toHaveLength(1);
      // said once, as the stop begins, with what is left: about what a stop of this set takes
      expect(stops).toHaveLength(1);
      expect(stops[0]).toBeGreaterThan(0.4);
      expect(stops[0]).toBeLessThan(2.4);
      // (one jump: onto the stop)
      expect(jumped).toBeLessThanOrEqual(1);
      // never past the spot (a few centimetres: the body ahead of its feet as it stands)
      expect(furthest - z).toBeLessThan(0.12);
      expect(walk.arrival.error).toBeLessThan(0.25);
      expect(plan.limited).toBe(false);
    }
  });

  it("never plays a take that runs for a walk's pace, however well its length fits", () => {
    // the run goes 14.4 m from its stand to its stand: a spot 14.4 m ahead fits it exactly
    const { walk, motion, walker, arrivals, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('run', 0, 3.6, 0, 0.35, 2.4),
      take('stand', 0, 0),
    ]);
    const plan = walk.go({ x: 0, z: 14.4, pace: 1.2 }, walker);
    expect(plan.kind).toBe('walk');
    let top = 0;
    let ran = 0;
    for (let i = 0; i < 60 * 60 && walk.active; i++) {
      step();
      top = Math.max(top, motion.speed);
      if (motion.debug.gait === 'run') ran += 1;
    }
    expect(arrivals).toHaveLength(1);
    expect(ran).toBe(0);
    expect(top).toBeLessThan(1.6);
    expect(walk.arrival.error).toBeLessThan(0.3);
  });

  it('does not take a take whose steps would have to be made shorter than a step can be', () => {
    // the walk goes 4.8 m from its stand to its stand: a spot 3.4 m ahead is 0.71 of it, and
    // a step is made no shorter than three quarters: played through it would pass the spot
    const { walk, walker, arrivals, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('stand', 0, 0),
    ]);
    const plan = walk.go({ x: 0, z: 3.4 }, walker);
    expect(plan.kind).toBe('walk');
    let furthest = 0;
    for (let i = 0; i < 60 * 30 && walk.active; i++) {
      step();
      furthest = Math.max(furthest, walker.z);
    }
    expect(arrivals).toHaveLength(1);
    expect(furthest - 3.4).toBeLessThan(0.12);
  });

  /** A set with a few steps of its own (under a metre, never a steady walk), a walk and a stand. */
  const stepsAndWalk = (): MotionTakeSource[] => [
    take('steps', 0, 0.9, 0, 0.6, 1, 0),
    take('walk', 0, 1.2, 0, 0.6, 1.2),
    take('stand', 0, 0),
  ];

  it('plays a few steps as one take, at its own rate, its steps lengthened to land on a near spot', () => {
    // the few steps go about 0.72 m between their stands: a spot 0.8 m ahead is that take
    // with its steps a tenth longer, no stride loop, and nothing played faster or slower
    const { walk, motion, walker, stops, arrivals, step } = stage(stepsAndWalk());
    const plan = walk.go({ x: 0, z: 0.8 }, walker);
    expect(plan.kind).toBe('steps');
    expect(plan.stride).toBeGreaterThan(1.05);
    expect(plan.stride).toBeLessThan(1.2);
    let performed = false;
    let fastest = 1;
    let slowest = 1;
    for (let i = 0; i < 60 * 20 && walk.active; i++) {
      step();
      if (motion.performing) {
        performed = true;
        expect(motion.debug.take).toBe('steps');
        fastest = Math.max(fastest, motion.debug.rate);
        slowest = Math.min(slowest, motion.debug.rate);
      }
    }
    expect(performed).toBe(true);
    // as performed: the pace asked (1.2 m/s, faster than these steps go) does not hurry it
    expect(fastest).toBeLessThan(1.001);
    expect(slowest).toBeGreaterThan(0.999);
    expect(arrivals).toHaveLength(1);
    expect(walk.arrival.error).toBeLessThan(0.15);
    expect(Math.abs(walker.x)).toBeLessThan(0.1);
    // its stop is said once, when the take slows
    expect(stops).toHaveLength(1);
    expect(stops[0]).toBeGreaterThan(0.05);
    expect(stops[0]).toBeLessThan(0.9);
  });

  it('walks the steady part of a way as a velocity asks a walk: the same take, rate and steps', () => {
    /**
     * The steady part's take, steps a minute, step length and stride rate: over the frames
     * a level stretch of a walk plays, while `steady()` says the walk is under way.
     *
     * @param set The takes.
     * @param drive Runs it: called every frame with a note to take the frame's measures.
     * @returns The measures.
     */
    const measure = (
      drive: (
        note: (motion: ReturnType<typeof createMotionLayer>, z: number, on: boolean) => void,
      ) => void,
    ): { takes: string[]; cadence: number; step: number; rate: number } => {
      const lands: number[] = [];
      const takes = new Set<string>();
      let frames = 0;
      let travel = 0;
      let rate = 0;
      let lastZ = NaN;
      const was = [0, 0];
      let n = 0;
      drive((motion, z, on) => {
        n += 1;
        const at = motion.debug.at;
        const level = on && at >= 0 && motion.table.gaits.level[at] === 1;
        if (level) {
          frames += 1;
          if (!Number.isNaN(lastZ)) travel += z - lastZ;
          rate += motion.debug.rate;
          takes.add(motion.debug.take);
          for (let k = 0; k < 2; k++) if (motion.contacts[k] === 1 && was[k] === 0) lands.push(n);
        }
        lastZ = level ? z : NaN;
        was[0] = motion.contacts[0];
        was[1] = motion.contacts[1];
      });
      const cadence = (60 * (lands.length - 1)) / ((lands[lands.length - 1] - lands[0]) / 60);
      const speed = travel / (frames / 60);
      return { takes: [...takes], cadence, step: (speed * 60) / cadence, rate: rate / frames };
    };
    const set = (): MotionTakeSource[] => [
      take('walk slow', 0, 1.0, 0, 0.6, 1.1, 6),
      take('walk', 0, 1.3, 0, 0.6, 1.25, 6),
      take('stand', 0, 0),
    ];
    for (const speed of [1.2, 1.3]) {
      // by a velocity, as a stick asks it
      const stick = measure((note) => {
        const { root } = rig();
        const table = buildMotionTable(
          parseMotionSet({ format: 'soma-motion', version: 1, takes: set() }),
          root,
          NAMES,
        );
        const motion = createMotionLayer({ root, table });
        motion.on = true;
        const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
        for (let i = 0; i < 60 * 20; i++) {
          frame.vz = i < 30 ? 0 : speed;
          motion.restore();
          motion.update(frame);
          frame.x += motion.velocity[0] * frame.dt;
          frame.z += motion.velocity[1] * frame.dt;
          note(motion, frame.z, i > 60 * 4);
        }
      });
      for (const z of [8, 20]) {
        const sent = measure((note) => {
          const { walk, motion, walker, step } = stage(set());
          const plan = walk.go({ x: 0, z, pace: speed }, walker);
          expect(plan.kind).toBe('walk');
          for (let i = 0; i < 60 * 60 && walk.active; i++) {
            step();
            note(motion, walker.z, walk.phase === 'walking');
          }
          expect(walk.arrival.error).toBeLessThan(0.3);
        });
        const what = `${String(z)} m at ${String(speed)} m/s`;
        expect(sent.takes, what).toEqual(stick.takes);
        expect(Math.abs(sent.rate / stick.rate - 1), what).toBeLessThan(0.03);
        expect(Math.abs(sent.cadence / stick.cadence - 1), what).toBeLessThan(0.03);
        expect(Math.abs(sent.step / stick.step - 1), what).toBeLessThan(0.03);
      }
    }
  });

  it('sent somewhere else while it stops, finishes its stop and goes from there', () => {
    const { walk, motion, walker, stops, arrivals, step, until } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('stand', 0, 0),
    ]);
    walk.go({ x: 0, z: 12 }, walker);
    until(() => walk.phase === 'stopping');
    expect(walk.phase).toBe('stopping');
    for (let i = 0; i < 12; i++) step();
    const jumps = motion.debug.jumps;
    walk.go({ x: 0, z: 20 }, walker);
    // it is still in the stop it was in: nothing is cut off, nothing jumped to
    expect(walk.phase).toBe('stopping');
    step();
    expect(motion.debug.jumps).toBe(jumps);
    // it comes to a stand first (near where it was going), then goes on to the new spot
    let stoodAt = -1;
    for (let i = 0; i < 60 * 60 && walk.active; i++) {
      step();
      if (stoodAt < 0 && walk.phase !== 'stopping') stoodAt = walker.z;
    }
    expect(stoodAt).toBeGreaterThan(11);
    expect(stoodAt).toBeLessThan(13);
    expect(arrivals).toHaveLength(1);
    expect(Math.abs(walker.z - 20)).toBeLessThan(0.3);
    // each of the two walks said its stop
    expect(stops).toHaveLength(2);
  });

  /** A set that walks at 1.2 m/s and runs at 3.6, each take with its own start and stop. */
  const walksAndRuns = (): MotionTakeSource[] => [
    take('walk', 0, 1.2, 0, 0.6, 1.2),
    take('run', 0, 3.6, 0, 0.35, 2.4, 5),
    take('stand', 0, 0),
  ];

  it("runs to a spot when the pace asked is above the walk's, by the run's own start and stop", () => {
    const { walk, motion, walker, stops, arrivals, step } = stage(walksAndRuns());
    const bands = motion.table.gaits.bands;
    expect(bands.map((b) => b.name)).toEqual(['walk', 'run']);
    const plan = walk.go({ x: 0, z: 30, pace: 3.6 }, walker);
    expect(plan).toMatchObject({ kind: 'walk', gait: 'run', limited: false });
    expect(plan.speed).toBeCloseTo(3.6, 6);
    let ran = 0;
    let top = 0;
    let furthest = 0;
    let longest = 1;
    let shortest = 1;
    let fastest = 1;
    let slowest = 1;
    for (let i = 0; i < 60 * 40 && walk.active; i++) {
      step();
      furthest = Math.max(furthest, walker.z);
      top = Math.max(top, motion.speed);
      if (motion.debug.gait === 'run') {
        ran += 1;
        // a run's steps are never made longer or shorter, by the walk or by the layer
        longest = Math.max(longest, motion.stride * motion.debug.stride);
        shortest = Math.min(shortest, motion.stride * motion.debug.stride);
        // and its strides are played at the performer's own rate
        fastest = Math.max(fastest, motion.debug.rate);
        slowest = Math.min(slowest, motion.debug.rate);
      }
    }
    expect(arrivals).toHaveLength(1);
    // most of the way at a run: 30 m in well under what a walk takes (25 s)
    expect(ran).toBeGreaterThan(60 * 5);
    expect(top).toBeGreaterThan(3.3);
    expect(walk.arrival.seconds).toBeLessThan(14);
    expect(longest).toBeLessThan(1.001);
    expect(shortest).toBeGreaterThan(0.999);
    expect(fastest).toBeLessThan(1.04);
    expect(slowest).toBeGreaterThan(0.96);
    // its stop was said once, a run's stop: metres from the spot, not centimetres
    expect(stops).toHaveLength(1);
    expect(stops[0]).toBeGreaterThan(1);
    // on the spot, and never past it
    expect(walk.arrival.error).toBeLessThan(0.5);
    expect(furthest - 30).toBeLessThan(0.15);
    expect(motion.direction.hold).toBe(false);
  });

  it('arrives facing the way asked after a run', () => {
    const { walk, walker, arrivals, until } = stage(walksAndRuns());
    walk.go({ x: 0, z: 30, pace: 3.6, facing: 0.4 }, walker);
    until(() => !walk.active);
    expect(arrivals).toHaveLength(1);
    expect(walk.arrival.facingError).toBeLessThan(0.06);
    expect(walk.arrival.error).toBeLessThan(0.5);
  });

  it('keeps a run to what the set covers, and to what there is room for', () => {
    const { walk, motion, walker } = stage(walksAndRuns());
    const [walks, runs] = motion.table.gaits.bands;
    // faster than the run covers: its top, and the plan says so
    let plan = walk.go({ x: 0, z: 40, pace: 9 }, walker);
    expect(plan).toMatchObject({ gait: 'run', limited: true });
    expect(plan.speed).toBeCloseTo(runs.to, 5);
    walk.cancel();
    // by name: the middle of the run's steady speeds
    expect(walk.paces.run).toBeCloseTo((runs.slowest + runs.fastest) / 2, 6);
    plan = walk.go({ x: 0, z: 40, pace: 'run' }, walker);
    expect(plan).toMatchObject({ gait: 'run', limited: false });
    expect(plan.speed).toBeCloseTo(walk.paces.run, 6);
    // between the two bands: the nearer, and the plan says so
    const gap = runs.from - walks.to;
    expect(gap).toBeGreaterThan(0.1);
    plan = walk.go({ x: 0, z: 40, pace: walks.to + 0.2 * gap }, walker);
    expect(plan).toMatchObject({ gait: 'walk', limited: true });
    expect(plan.speed).toBeCloseTo(walks.to, 5);
    plan = walk.go({ x: 0, z: 40, pace: walks.to + 0.8 * gap }, walker);
    expect(plan).toMatchObject({ gait: 'run', limited: true });
    expect(plan.speed).toBeCloseTo(runs.from, 5);
    // a spot too near to run to at the speed asked: a slower run as the way gets shorter
    // (never a faster one), then no run at all: the walk's own fastest steady walk
    const far = walk.go({ x: 0, z: 40, pace: 3.6 }, walker).speed;
    expect(far).toBeCloseTo(3.6, 6);
    let last = far;
    let walked = 0;
    for (const z of [12, 8, 6, 5, 4, 3.2, 2.6, 2, 1.6]) {
      const nearer = walk.go({ x: 0, z, pace: 3.6 }, walker);
      if (nearer.gait === 'run') {
        expect(walked, `runs to ${String(z)} m after walking to a further spot`).toBe(0);
        expect(nearer.speed).toBeLessThanOrEqual(last + 1e-6);
        expect(nearer.speed).toBeGreaterThanOrEqual(runs.from - 1e-6);
        expect(nearer.limited).toBe(nearer.speed < 3.6 - 0.01);
        last = nearer.speed;
      } else {
        walked += 1;
        expect(nearer.limited).toBe(true);
        expect(nearer.speed).toBeCloseTo(
          Math.min(walks.to, Math.max(walks.from, walks.fastest)),
          5,
        );
      }
    }
    expect(walked).toBeGreaterThan(0);
    // (the stop may begin the moment the move-off is up to speed: 8 m is room enough here)
    expect(walk.go({ x: 0, z: 8, pace: 3.6 }, walker)).toMatchObject({ gait: 'run' });
    // a walk's pace is a walk, whatever the distance, with a run in the set
    expect(walk.go({ x: 0, z: 40, pace: 1.2 }, walker)).toMatchObject({
      gait: 'walk',
      limited: false,
    });
    expect(walk.go({ x: 0, z: 40 }, walker)).toMatchObject({ gait: 'walk', limited: false });
  });

  it("walks at the walk's fastest, and says limited, on a set with no run", () => {
    const { walk, motion, walker, arrivals, step } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('stand', 0, 0),
    ]);
    const walks = motion.table.gaits.bands[0];
    expect(walk.paces.run).toBe(0);
    for (const pace of [3.6, 'run'] as const) {
      const plan = walk.go({ x: 0, z: 12, pace }, walker);
      expect(plan).toMatchObject({ kind: 'walk', gait: 'walk', limited: true });
      expect(plan.speed).toBeCloseTo(walks.to, 5);
      walk.cancel();
    }
    walk.go({ x: 0, z: 12, pace: 3.6 }, walker);
    let ran = 0;
    for (let i = 0; i < 60 * 40 && walk.active; i++) {
      step();
      if (motion.debug.gait === 'run') ran += 1;
    }
    expect(ran).toBe(0);
    expect(arrivals.length).toBeGreaterThan(0);
  });

  it('holds the layer on its stop only until it stands', () => {
    const { walk, motion, walker, until } = stage([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('stand', 0, 0),
    ]);
    walk.go({ x: 0, z: 12 }, walker);
    until(() => walk.phase === 'stopping');
    expect(motion.direction.hold).toBe(true);
    until(() => !walk.active);
    expect(motion.direction.hold).toBe(false);
    // given up on the way, it lets go of the layer too
    walk.go({ x: 0, z: 30 }, walker);
    until(() => walk.phase === 'stopping');
    walk.go({ x: 0, z: 31 }, walker);
    walk.cancel();
    until(() => !walk.active);
    expect(motion.direction.hold).toBe(false);
  });

  // ---- a way with no pace named

  it("with no pace named, walks a way of two metres or more at the main take's own pace; a nearer spot is a few steps", () => {
    // (the set's main walk, and a take that goes 2.4 m between its stands without ever
    // holding a steady walk: before, that take was stretched over ways of 1.8 to 3.3 m)
    const set = (): MotionTakeSource[] => [
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('few', 0, 1.2, 0, 0.6, 1.2, 1),
      take('stand', 0, 0),
    ];
    for (const far of [2, 3, 4]) {
      const { walk, motion, walker, arrivals, step } = stage(set());
      // the walk's main take: the longest steady stretch the set holds at a walk
      let main = 0;
      let mainFor = 0;
      for (const stretch of motion.table.gaits.stretches)
        if (stretch.gait === GAIT_WALK && stretch.seconds > mainFor) {
          mainFor = stretch.seconds;
          main = stretch.pace;
        }
      expect(main).toBeGreaterThan(1);
      expect(walk.paces.normal).toBeCloseTo(main, 6);
      const plan = walk.go({ x: 0, z: far }, walker);
      expect(plan.kind, `${String(far)} m`).toBe('walk');
      expect(plan.gait).toBe('walk');
      expect(plan.speed).toBeCloseTo(main, 6);
      expect(plan.limited).toBe(false);
      let performed = false;
      let longest = 1;
      let shortest = 1;
      for (let i = 0; i < 60 * 30 && walk.active; i++) {
        step();
        if (motion.performing) performed = true;
        // its steady strides are the main take's, as performed: neither made longer or
        // shorter nor played faster or slower to meet the pace
        const at = motion.debug.at;
        if (walk.phase === 'walking' && at >= 0 && motion.table.gaits.level[at] === 1) {
          expect(motion.debug.take).toBe('walk');
          longest = Math.max(longest, motion.debug.stride, motion.debug.rate);
          shortest = Math.min(shortest, motion.debug.stride, motion.debug.rate);
        }
      }
      // never one take played through: a move-off, the walk's own strides, a stop
      expect(performed, `${String(far)} m`).toBe(false);
      expect(longest).toBeLessThan(1.03);
      expect(shortest).toBeGreaterThan(0.97);
      expect(arrivals).toHaveLength(1);
      expect(walk.arrival.error).toBeLessThan(0.5);
    }
    // under two metres the same set plays its few steps as one take, made to land
    const near = stage(set());
    const plan = near.walk.go({ x: 0, z: 1.9 }, near.walker);
    expect(plan.kind).toBe('steps');
    expect(plan.stride).toBeGreaterThan(0.75);
    expect(plan.stride).toBeLessThan(0.85);
    let onFew = 0;
    for (let i = 0; i < 60 * 20 && near.walk.active; i++) {
      near.step();
      if (near.motion.performing && near.motion.debug.take === 'few') onFew += 1;
    }
    expect(onFew).toBeGreaterThan(60);
    expect(near.arrivals).toHaveLength(1);
  });

  it('sent at a walk to a spot it does not face, asks its takes for its own way, moves off straight and is turned by its steering', () => {
    // (the set's straight walk, and a walk that turns a quarter turn as it moves off, to
    // either side: asked for the way to a spot 30 degrees off, the quarter turn answered,
    // and the walk then curved back to the spot)
    const set = (): MotionTakeSource[] => [
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('left', Math.PI / 2, 1.2, 0, 0.6, 1.2),
      take('right', -Math.PI / 2, 1.2, 0, 0.6, 1.2),
      take('stand', 0, 0),
    ];
    const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
    const DEG = Math.PI / 180;
    for (const far of [2.3, 4])
      for (const degrees of [30, -30, 12, -34]) {
        const where = `${String(far)} m at ${String(degrees)} degrees`;
        const { walk, motion, walker, arrivals, step } = stage(set());
        const way = degrees * DEG;
        const plan = walk.go({ x: Math.sin(way) * far, z: Math.cos(way) * far }, walker);
        expect(plan.kind, where).toBe('walk');
        let asked = 0;
        let offOwn = 0;
        let turning = 0;
        let past = 0;
        for (let i = 0; i < 60 * 30 && walk.active; i++) {
          const body = walker.yaw + motion.offset[2];
          const walking = walk.phase === 'walking';
          step();
          if (walking && Math.hypot(walk.ask[0], walk.ask[1]) > 0.1) {
            asked += 1;
            offOwn = Math.max(offOwn, Math.abs(wrap(Math.atan2(walk.ask[0], walk.ask[1]) - body)));
          }
          // (a turning take turns in its move-off, its first two seconds; its strides after
          // that and its stop are as straight as the walk's own)
          if (
            motion.engaged &&
            (motion.debug.take === 'left' || motion.debug.take === 'right') &&
            motion.debug.frame < 2 * FPS
          )
            turning += 1;
          // (how far the drawn body is turned past the way to the spot)
          past = Math.max(
            past,
            wrap(walker.yaw + motion.offset[2]) * Math.sign(way) - Math.abs(way),
          );
        }
        // every way it asked of its takes while it walked was the drawn body's own
        expect(asked, where).toBeGreaterThan(60);
        expect(offOwn, where).toBeLessThan(1e-6);
        // no turning take was played, and the body was never turned well past the way
        expect(turning, where).toBe(0);
        expect(past / DEG, where).toBeLessThan(10);
        // it arrives on the spot, facing the way it came
        expect(arrivals, where).toHaveLength(1);
        expect(walk.arrival.error, where).toBeLessThan(0.15);
        expect(Math.abs(wrap(walker.yaw - way)) / DEG, where).toBeLessThan(10);
      }
  });

  it("asks the way to the spot, as ever, of a walk dead ahead at its main take's pace; its own way of one hurried", () => {
    const set = (): MotionTakeSource[] => [take('walk', 0, 1.2, 0, 0.6, 1.2), take('stand', 0, 0)];
    // (a spot 2 degrees off the facing is one the body faces)
    const way = (2 * Math.PI) / 180;
    const first = (pace?: 'run'): number => {
      const { walk, walker, step } = stage(set());
      walk.go({ x: Math.sin(way) * 6, z: Math.cos(way) * 6, ...(pace ? { pace } : {}) }, walker);
      step();
      expect(walk.phase).toBe('walking');
      return Math.atan2(walk.ask[0], walk.ask[1]);
    };
    // at the pace of its main take: the way to the spot
    expect(first()).toBeCloseTo(way, 6);
    // at the walk's fastest on a set with no run (its main take played a seventh faster,
    // its steps at their longest): the body's own way, which is the way it stands
    expect(first('run')).toBeCloseTo(0, 9);
  });

  it('after a turn on the spot toward a spot, asks its takes for its own way as well: it walks straight and is turned by its steering', () => {
    // (the set's straight walk, walks that turn a quarter turn as they move off, and marked
    // quarter turns on the spot: a spot 56 to 64 degrees off is turned to on the spot first,
    // and the body goes when it is within 20 degrees of the way. Asked the way to the spot
    // from there, a take that turns answered, and the walk came to the spot from one side.)
    const set = (): MotionTakeSource[] => [
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      take('left', Math.PI / 2, 1.2, 0, 0.6, 1.2),
      take('right', -Math.PI / 2, 1.2, 0, 0.6, 1.2),
      marked('quarter left', Math.PI / 2, 'quick'),
      marked('quarter right', -Math.PI / 2, 'quick'),
      take('stand', 0, 0),
    ];
    const wrap = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));
    const DEG = Math.PI / 180;
    for (const far of [3, 4])
      for (const degrees of [60, -60, 56, -64]) {
        const where = `${String(far)} m at ${String(degrees)} degrees`;
        const { walk, motion, walker, arrivals, step } = stage(set());
        const way = degrees * DEG;
        walk.go({ x: Math.sin(way) * far, z: Math.cos(way) * far }, walker);
        // it turns on the spot first
        expect(walk.phase, where).toBe('facing');
        let asked = 0;
        let offOwn = 0;
        let turning = 0;
        for (let i = 0; i < 60 * 30 && walk.active; i++) {
          const body = walker.yaw + motion.offset[2];
          const walking = walk.phase === 'walking';
          step();
          if (walking && Math.hypot(walk.ask[0], walk.ask[1]) > 0.1) {
            asked += 1;
            offOwn = Math.max(offOwn, Math.abs(wrap(Math.atan2(walk.ask[0], walk.ask[1]) - body)));
          }
          if (
            walking &&
            motion.engaged &&
            (motion.debug.take === 'left' || motion.debug.take === 'right') &&
            motion.debug.frame < 2 * FPS
          )
            turning += 1;
        }
        // it went on before the turn was all made, and every way it asked of its takes while
        // it walked was the drawn body's own
        expect(asked, where).toBeGreaterThan(60);
        expect(offOwn, where).toBeLessThan(1e-6);
        // no take that turns as it moves off was played after the turn on the spot
        expect(turning, where).toBe(0);
        // it arrives on the spot, facing the way it came
        expect(arrivals, where).toHaveLength(1);
        expect(walk.arrival.error, where).toBeLessThan(0.15);
        expect(Math.abs(wrap(walker.yaw - way)) / DEG, where).toBeLessThan(10);
      }
  });

  it("out of a turn on the spot, begins with the main take's own way of travel against its facing, and holds its line from its first strides", () => {
    // (a walk whose body faces 6 degrees to the right of the way it travels, as a performer's
    // may: the walk reads that of the body over about a stride and steers the way of
    // travel; out of a turn on the spot it has nothing behind it to read it from, and
    // walked to one side until it had)
    const crab = (6 * Math.PI) / 180;
    const straight = take('walk', 0, 1.2, 0, 0.6, 1.2);
    const hips = Array.from(straight.bones.Hips);
    for (let f = 0; f < hips.length / 4; f++) {
      hips[f * 4 + 1] = Math.sin(-crab / 2);
      hips[f * 4 + 3] = Math.cos(-crab / 2);
    }
    const { walk, walker, arrivals, step } = stage([
      { ...straight, bones: { ...straight.bones, Hips: hips } },
      marked('quarter left', Math.PI / 2, 'quick'),
      marked('quarter right', -Math.PI / 2, 'quick'),
      take('stand', 0, 0),
    ]);
    const way = Math.PI / 3;
    walk.go({ x: Math.sin(way) * 5, z: Math.cos(way) * 5 }, walker);
    expect(walk.phase).toBe('facing');
    let from: { x: number; z: number } | null = null;
    let went = 0;
    let least = Infinity;
    let most = -Infinity;
    for (let i = 0; i < 60 * 30 && walk.active; i++) {
      step();
      if (walk.phase !== 'walking') continue;
      from ??= { x: walker.x, z: walker.z };
      went += 1;
      // (its steady strides, well before its stop: from 0.6 s to 2.2 s after it went on)
      if (went < 36 || went > 132) continue;
      // (how far the walker is to one side of the straight line from where it went on to the spot)
      const lx = Math.sin(way) * 5 - from.x;
      const lz = Math.cos(way) * 5 - from.z;
      const off = ((walker.x - from.x) * lz - (walker.z - from.z) * lx) / Math.hypot(lx, lz);
      least = Math.min(least, off);
      most = Math.max(most, off);
    }
    expect(arrivals).toHaveLength(1);
    // it keeps the side of its line it went on at: within 2.5 cm over those strides
    expect(most - least).toBeLessThan(0.025);
    expect(walk.arrival.error).toBeLessThan(0.15);
  });

  // ---- a start that turns, chosen by the angle asked

  /**
   * A start that turns as it moves off, in a part of the set: a run's (3.6 m/s) or a fast
   * run's in the sprint part (5.4 m/s). With `stated`, its take states it as a quick turning
   * start (`turnStart`), turning that many degrees.
   *
   * @param name The take's name.
   * @param degrees How far it turns the body as it starts, left positive.
   * @param part `'run'` or `'sprint'`.
   * @param stated The turn its file states, degrees; absent: it states nothing.
   * @returns The take, as a file states it.
   */
  function turningStart(
    name: string,
    degrees: number,
    part: 'run' | 'sprint',
    stated?: number,
  ): MotionTakeSource {
    const made =
      part === 'run'
        ? take(name, (degrees * Math.PI) / 180, 3.6, 0, 0.35, 2.4, 5)
        : take(name, (degrees * Math.PI) / 180, 5.4, 0, 0.28, 3, 5);
    return {
      ...made,
      module: part,
      ...(stated !== undefined
        ? { turnStart: { turnDeg: stated, from: 23, made: 48, to: 60 } }
        : {}),
    };
  }

  /**
   * A set with a walk, a run and a fast run, each with a straight start, and starts that
   * turn 60 and 115 degrees each way and right round by the left, in the run part and in
   * the sprint part.
   *
   * @param marked Whether the turning starts' takes state them.
   * @returns The takes.
   */
  function turningSet(marked: boolean): MotionTakeSource[] {
    const takes: MotionTakeSource[] = [
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      { ...take('run', 0, 3.6, 0, 0.35, 2.4, 5), module: 'run' },
      { ...take('fast', 0, 5.4, 0, 0.28, 3, 5), module: 'sprint' },
      take('stand', 0, 0),
    ];
    for (const part of ['run', 'sprint'] as const)
      for (const degrees of [60, -60, 115, -115, 180])
        takes.push(
          turningStart(`${part} ${String(degrees)}`, degrees, part, marked ? degrees : undefined),
        );
    return takes;
  }

  it('reads every move-off of a set into its table, and believes what a take states of its turning start only where the take bears it out', () => {
    const { root } = rig();
    const read = (takes: MotionTakeSource[]): ReturnType<typeof buildMotionTable> =>
      buildMotionTable(parseMotionSet({ format: 'soma-motion', version: 1, takes }), root, NAMES);
    const table = read(turningSet(true));
    const starts = table.starts;
    const N = MOTION_START.numbers;
    expect(starts.values.length % N).toBe(0);
    const byName = new Map<string, number>();
    for (let o = 0; o < starts.values.length; o += N) {
      const stand = table.gaits.stands[starts.values[o + MOTION_START.stand]];
      expect(starts.ofStand[starts.values[o + MOTION_START.stand]]).toBe(o);
      byName.set(table.data.takes[stand.take].name, o);
    }
    // every take that leaves a stand into a gait and holds it is a move-off
    for (const name of ['walk', 'run', 'fast', 'run 60', 'run -115', 'run 180', 'sprint 115'])
      expect(byName.has(name), name).toBe(true);
    expect(byName.has('stand')).toBe(false);
    const of = (name: string, what: number): number =>
      starts.values[(byName.get(name) ?? 0) + what];
    // what each does, read from the take itself
    expect(of('run', MOTION_START.gait)).toBe(GAIT_RUN);
    expect(Math.abs(of('run', MOTION_START.turn))).toBeLessThan(0.05);
    expect(of('run', MOTION_START.marked)).toBe(0);
    expect(of('run 60', MOTION_START.turn)).toBeCloseTo(Math.PI / 3, 1);
    expect(of('run -115', MOTION_START.turn)).toBeCloseTo((-115 * Math.PI) / 180, 1);
    expect(of('run 60', MOTION_START.seconds)).toBeGreaterThan(0.3);
    expect(of('run 60', MOTION_START.seconds)).toBeLessThan(1.5);
    expect(of('run 60', MOTION_START.pace)).toBeCloseTo(3.6, 0);
    const stand = table.gaits.stands[of('run 60', MOTION_START.stand)];
    expect(of('run 60', MOTION_START.made)).toBeGreaterThan(stand.last);
    expect(of('run 60', MOTION_START.reach)).toBeGreaterThan(0.5);
    // stated, and borne out by the take: marked
    for (const name of ['run 60', 'run -60', 'run 115', 'run 180', 'sprint -115'])
      expect(of(name, MOTION_START.marked), name).toBe(1);
    // a take that states a turn it does not make is read like any other
    const wrong = read([
      take('walk', 0, 1.2, 0, 0.6, 1.2),
      { ...take('run', 0, 3.6, 0, 0.35, 2.4, 5), module: 'run' },
      turningStart('run 60', 60, 'run', 150),
      take('stand', 0, 0),
    ]);
    let seen = 0;
    for (let o = 0; o < wrong.starts.values.length; o += N) {
      const at = wrong.gaits.stands[wrong.starts.values[o + MOTION_START.stand]];
      if (wrong.data.takes[at.take].name !== 'run 60') continue;
      seen += 1;
      expect(wrong.starts.values[o + MOTION_START.marked]).toBe(0);
      expect(wrong.starts.values[o + MOTION_START.turn]).toBeCloseTo(Math.PI / 3, 1);
    }
    expect(seen).toBe(1);
    // and a set whose takes state nothing has no marked start
    const plain = read(turningSet(false));
    for (let o = 0; o < plain.starts.values.length; o += N)
      expect(plain.starts.values[o + MOTION_START.marked]).toBe(0);
    // the angles a start serves: its own turn made 0.75 to 1.3 of itself, and, for a
    // marked one, up to 15 degrees steered beyond that
    const D = Math.PI / 180;
    expect(motionStartScale(60 * D, 60 * D)).toBeCloseTo(1, 6);
    expect(motionStartScale(60 * D, 78 * D)).toBeCloseTo(1.3, 6);
    expect(motionStartScale(60 * D, 85 * D)).toBe(0);
    expect(motionStartScale(60 * D, 85 * D, MOTION_START_STEER)).toBeCloseTo(1.3, 6);
    expect(motionStartScale(60 * D, 40 * D)).toBe(0);
    expect(motionStartScale(60 * D, 40 * D, MOTION_START_STEER)).toBeCloseTo(0.75, 6);
    expect(motionStartScale(60 * D, 25 * D, MOTION_START_STEER)).toBe(0);
    expect(motionStartScale(60 * D, 100 * D, MOTION_START_STEER)).toBe(0);
    expect(motionStartScale(60 * D, -60 * D, MOTION_START_STEER)).toBe(0);
    // (right round is either way round)
    expect(motionStartScale(-180 * D, 170 * D)).toBeCloseTo(190 / 180, 6);
  });

  it('sent at a run to a spot off its facing, moves off by the marked start whose turn serves the angle, steering the rest; unmarked, the same angles are left as they were', () => {
    const D = Math.PI / 180;
    // (85 degrees is served by the 60 made larger and by the 115 made smaller: the one
    // that has the body travelling sooner is taken, by the set's own times)
    const cases: [number, string[]][] = [
      [40, ['run 60']],
      [60, ['run 60']],
      [85, ['run 60', 'run 115']],
      [-85, ['run -60', 'run -115']],
      [115, ['run 115']],
      [-140, ['run -115']],
      [180, ['run 180']],
      [-165, ['run 180']],
    ];
    for (const [angle, names] of cases) {
      const { walk, motion, walker, arrivals, step } = stage(turningSet(true));
      motion.turnStarts = true;
      const spot = { x: Math.sin(angle * D) * 14, z: Math.cos(angle * D) * 14 };
      const plan = walk.go({ ...spot, pace: 3.6 }, walker);
      const what = `${String(angle)} degrees`;
      expect(plan, what).toMatchObject({ kind: 'walk', gait: 'run' });
      expect(walk.phase).toBe('walking');
      // the layer is held on the start the walk chose until its turn is made
      expect(motion.direction.hold, what).toBe(true);
      let onIt = 0;
      let byTakes = 0;
      let going = -1;
      let toward = 0;
      for (let i = 0; i < 60 * 30 && walk.active; i++) {
        const x0 = walker.x;
        const z0 = walker.z;
        step();
        if (motion.direction.hold && walk.phase === 'walking') {
          onIt += 1;
          expect(names.includes(motion.debug.take) || motion.debug.take === '', what).toBe(true);
        }
        byTakes += motion.carried[2] / 60;
        // (travelling: toward the spot at half a metre a second for a tenth of a second)
        const dx = spot.x - walker.x;
        const dz = spot.z - walker.z;
        const speed = (((walker.x - x0) * dx + (walker.z - z0) * dz) / Math.hypot(dx, dz)) * 60;
        toward = speed > 0.5 ? toward + 1 : 0;
        if (going < 0 && toward >= 6) going = (i - 5) / 60;
      }
      expect(onIt, what).toBeGreaterThan(20);
      // the turning is the takes' (the way round the start goes), within what is steered
      const round = names[0] === 'run 180' ? (angle > 0 ? angle : angle + 360) : angle;
      expect(Math.abs(byTakes / D - round), what).toBeLessThan(25);
      expect(going, what).toBeGreaterThan(0);
      expect(going).toBeLessThan(2.2);
      expect(motion.turnScale).toBe(1);
      expect(arrivals).toHaveLength(1);
      expect(walk.arrival.error, what).toBeLessThan(0.8);
    }
    // the same set with nothing stated: 60 and 115 are served as ever, 40 and 85 are not
    // (under three quarters of the one; over 1.3 of it and under three quarters of the other)
    for (const [angle, held] of [
      [60, true],
      [115, true],
      [40, false],
      [85, false],
    ] as [number, boolean][]) {
      const { walk, motion, walker } = stage(turningSet(false));
      motion.turnStarts = true;
      walk.go({ x: Math.sin(angle * D) * 14, z: Math.cos(angle * D) * 14, pace: 3.6 }, walker);
      expect(motion.direction.hold, `unmarked ${String(angle)} degrees`).toBe(held);
      // and so are they on the marked set with the choosing off (the default)
      const off = stage(turningSet(true));
      expect(off.motion.turnStarts).toBe(false);
      off.walk.go(
        { x: Math.sin(angle * D) * 14, z: Math.cos(angle * D) * 14, pace: 3.6 },
        off.walker,
      );
      expect(off.motion.direction.hold, `off ${String(angle)} degrees`).toBe(held);
    }
  });

  it('of a start and its mirror asked a turn nearly right round, takes the one whose own turn is nearer, whichever comes first in the set', () => {
    const D = Math.PI / 180;
    for (const order of [
      [165, -165],
      [-165, 165],
    ])
      for (const angle of [178, -178]) {
        const { walk, motion, walker, step } = stage([
          take('walk', 0, 1.2, 0, 0.6, 1.2),
          { ...take('run', 0, 3.6, 0, 0.35, 2.4, 5), module: 'run' },
          ...order.map((degrees) => turningStart(`run ${String(degrees)}`, degrees, 'run')),
          take('stand', 0, 0),
        ]);
        motion.turnStarts = true;
        walk.go({ x: Math.sin(angle * D) * 14, z: Math.cos(angle * D) * 14, pace: 3.6 }, walker);
        expect(motion.direction.hold).toBe(true);
        const names = new Set<string>();
        for (let i = 0; i < 60; i++) {
          step();
          if (motion.direction.hold && motion.debug.take !== '') names.add(motion.debug.take);
        }
        // (178 to the left by the left one made 1.08 of itself, not by the right one made 1.10)
        expect([...names], `${String(angle)} with ${String(order)}`).toEqual([
          `run ${String(angle > 0 ? 165 : -165)}`,
        ]);
      }
  });

  it("sent at a fast run, takes the sprint part's marked start", () => {
    const D = Math.PI / 180;
    const { walk, motion, walker, step } = stage(turningSet(true));
    motion.turnStarts = true;
    expect(motion.table.gaits.bands.map((b) => b.name)).toEqual(['walk', 'run', 'sprint']);
    const plan = walk.go({ x: Math.sin(85 * D) * 30, z: Math.cos(85 * D) * 30, pace: 5.4 }, walker);
    expect(plan.gait).toBe('sprint');
    expect(motion.direction.hold).toBe(true);
    const names = new Set<string>();
    for (let i = 0; i < 90; i++) {
      step();
      if (motion.direction.hold && motion.debug.take !== '') names.add(motion.debug.take);
    }
    expect(names.size).toBe(1);
    expect(['sprint 60', 'sprint 115']).toContain([...names][0]);
  });

  // ---- the same starts under a velocity asked (a stick)

  /**
   * Stand a body on a set, then ask it a velocity in a way off its facing, the game's own
   * facing left as it is and its place carried by the take.
   *
   * @param takes The set.
   * @param angle The way asked against its facing, degrees (left positive).
   * @param speed Metres a second.
   * @param choosing Whether the layer chooses the stated turning starts (`turnStarts`).
   * @returns The takes that had the body in the first second and a half, in order; the
   *   degrees the takes turned the body by the frame the first take's turn is made; whether
   *   a search took the body off that take before then; the seconds to travelling that way.
   */
  function ask(
    takes: MotionTakeSource[],
    angle: number,
    speed: number,
    choosing = true,
  ): { names: string[]; turned: number; left: boolean; going: number } {
    const D = Math.PI / 180;
    const { root } = rig();
    const table = buildMotionTable(
      parseMotionSet({ format: 'soma-motion', version: 1, takes }),
      root,
      NAMES,
    );
    const motion = createMotionLayer({ root, table, turnStarts: choosing });
    motion.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    for (let i = 0; i < 30; i++) {
      motion.restore();
      motion.update(frame);
    }
    frame.vx = Math.sin(angle * D) * speed;
    frame.vz = Math.cos(angle * D) * speed;
    const names: string[] = [];
    let turned = 0;
    let made = -1;
    let first = -1;
    let left = false;
    let going = -1;
    let toward = 0;
    let done = false;
    for (let i = 0; i < 150; i++) {
      frame.x += motion.carried[0] * dt;
      frame.z += motion.carried[1] * dt;
      motion.restore();
      motion.update(frame);
      const at = motion.debug.at;
      const name = motion.debug.take;
      if (name !== '' && names[names.length - 1] !== name && i < 90) names.push(name);
      if (first < 0 && at >= 0) {
        first = table.data.takeOf[at];
        const stand = table.gaits.standOf[at];
        const o = stand >= 0 ? table.starts.ofStand[stand] : -1;
        made = o >= 0 ? table.starts.values[o + MOTION_START.made] : -1;
      }
      if (!done && at >= 0) {
        if (table.data.takeOf[at] !== first) left = true;
        turned += motion.carried[2] * dt;
        if (made >= 0 && at >= made) done = true;
      }
      const along = (motion.carried[0] * frame.vx + motion.carried[1] * frame.vz) / speed;
      toward = along > 0.5 ? toward + 1 : 0;
      if (going < 0 && toward >= 6) going = (i - 5) / 60;
    }
    return { names, turned: turned / D, left, going };
  }

  it('under a velocity asked, a standing body enters the marked start whose turn serves the way asked, and is left to make its turn', () => {
    for (const [speed, part] of [
      [3.6, 'run'],
      [5.4, 'sprint'],
    ] as [number, string][])
      for (const [angle, serving] of [
        [40, [60]],
        [60, [60]],
        [85, [60, 115]],
        [-85, [-60, -115]],
        [115, [115]],
        [-150, [-115]],
        [180, [180]],
      ] as [number, number[]][]) {
        const went = ask(turningSet(true), angle, speed);
        const what = `${String(angle)} degrees at ${String(speed)}`;
        const own = serving.find((degrees) => went.names[0] === `${part} ${String(degrees)}`);
        expect(own, `${what}: ${went.names[0]}`).toBeDefined();
        // held until its turn is made, the turn made for the way asked (smaller or larger
        // than the take's own within its limits): by the take, nothing else
        expect(went.left, what).toBe(false);
        const scale = Math.min(1.3, Math.max(0.75, angle / (own ?? 1)));
        expect(Math.abs(went.turned - scale * (own ?? 0)), what).toBeLessThan(10);
        expect(went.going, what).toBeGreaterThan(0);
      }
  });

  it('asked straight ahead the search answers with the straight start, marked starts or none', () => {
    expect(ask(turningSet(true), 0, 3.6).names[0]).toBe('run');
    expect(ask(turningSet(true), 10, 5.4).names[0]).toBe('fast');
    expect(ask(turningSet(false), 0, 3.6).names[0]).toBe('run');
  });

  it('with the choosing off (the default), a set that states its turning starts is answered exactly as the same set stating none', () => {
    for (const [angle, speed] of [
      [40, 3.6],
      [85, 3.6],
      [-115, 5.4],
      [180, 3.6],
    ]) {
      const stated = ask(turningSet(true), angle, speed, false);
      const plain = ask(turningSet(false), angle, speed, false);
      expect(stated, `${String(angle)} degrees at ${String(speed)}`).toEqual(plain);
    }
  });

  it('with the feel on a walk comes to its turn rate no faster than the limit; off, it takes it at once', () => {
    const run = (feel: boolean): { most: number; error: number; active: boolean } => {
      const { walk, walker, step } = stage(
        [take('walk', 0, 1.2, 0, 0.6, 1.2), take('stand', 0, 0)],
        feel,
      );
      // (a spot 30 degrees off its facing: no take turns it, the walk's steering does)
      walk.go({ x: 3, z: 5.2, pace: 1.2 }, walker);
      let last = walker.yaw;
      let rate = 0;
      let most = 0;
      for (let i = 0; i < 60 * 40 && walk.active; i++) {
        step();
        const now = (walker.yaw - last) * 60;
        if (walk.phase === 'walking' || walk.phase === 'stopping')
          most = Math.max(most, Math.abs(now - rate) * 60);
        rate = now;
        last = walker.yaw;
      }
      return { most, error: walk.arrival.error, active: walk.active };
    };
    const off = run(false);
    const on = run(true);
    expect(off.active).toBe(false);
    expect(on.active).toBe(false);
    // (radians a second each second: off, the rate wanted is there in one step)
    expect(off.most).toBeGreaterThan(20);
    expect(on.most).toBeLessThanOrEqual(WALK_FEEL.steerAccel * 1.02);
    expect(on.error).toBeLessThan(off.error + 0.05);
  });

  it('with the feel on a run is steered exactly as it was: its weight is the lean, which is asked only at a run', () => {
    const run = (
      feel: boolean,
      pace: number,
    ): { path: number[]; lean: number; active: boolean } => {
      const { walk, walker, step } = stage(
        [
          take('walk', 0, 1.2, 0, 0.6, 1.2),
          take('run', 0, 3.6, 0, 0.35, 2.4, 5),
          take('stand', 0, 0),
        ],
        feel ? { pace: false, settle: false, facing: false } : false,
      );
      // (a spot 30 degrees off its facing)
      walk.go({ x: 10, z: 17.3, pace }, walker);
      const path: number[] = [];
      let lean = 0;
      for (let i = 0; i < 60 * 40 && walk.active; i++) {
        step();
        path.push(walker.x, walker.z, walker.yaw);
        lean = Math.max(lean, Math.abs(walk.body[WALK_BODY.lean]));
      }
      return { path, lean, active: walk.active };
    };
    const off = run(false, 3.6);
    const on = run(true, 3.6);
    expect(on.active).toBe(false);
    // the game's place and facing, every step, to the last bit
    expect(on.path).toEqual(off.path);
    expect(off.lean).toBe(0);
    expect(on.lean).toBeGreaterThan(0.01);
    expect(on.lean).toBeLessThanOrEqual(WALK_FEEL.leanMost);
    // a walk round the same turn is asked no lean
    expect(run(true, 1.2).lean).toBe(0);
  });

  it('with the feel on a small facing is taken up from rest, the head goes first, and nothing is asked of the body after', () => {
    for (const feel of [false, true]) {
      const { walk, walker, step } = stage(
        [take('walk', 0, 1.2, 0, 0.6, 1.2), take('stand', 0, 0)],
        feel,
      );
      walk.face(0.3, walker);
      step();
      const first = Math.abs(walker.yaw) * 60;
      const head = walk.body[WALK_BODY.head];
      for (let i = 0; i < 600 && walk.active; i++) step();
      expect(walk.active, `feel ${String(feel)}`).toBe(false);
      expect(Math.abs(walker.yaw - 0.3)).toBeLessThan(0.031);
      expect(walk.body[WALK_BODY.head]).toBe(0);
      if (feel) {
        // (it leaves rest gently: off, it is at three quarters of a radian a second in one step)
        expect(first).toBeLessThan(0.2);
        expect(head).toBeGreaterThan(0.1);
      } else {
        expect(first).toBeGreaterThan(0.7);
        expect(head).toBe(0);
      }
    }
  });

  it('with the feel on a new pace asked on the way is come to eased; from a stand the pace is asked at once, as ever', () => {
    const run = (
      feel: boolean,
    ): { first: number; one: number; two: number; most: number; last: number } => {
      const { walk, walker, step } = stage(
        [take('slow', 0, 0.9, 0, 0.6, 0.9), take('walk', 0, 1.5, 0, 0.6, 1.2), take('stand', 0, 0)],
        feel,
      );
      const one = walk.go({ x: 0, z: 30, pace: 0.9 }, walker).speed;
      step();
      const first = Math.hypot(walk.ask[0], walk.ask[1]);
      for (let i = 0; i < 240; i++) step();
      const two = walk.go({ x: 0, z: 30, pace: 1.5 }, walker).speed;
      let last = Math.hypot(walk.ask[0], walk.ask[1]);
      let most = 0;
      for (let i = 0; i < 90; i++) {
        step();
        const now = Math.hypot(walk.ask[0], walk.ask[1]);
        most = Math.max(most, Math.abs(now - last));
        last = now;
      }
      return { first, one, two, most, last };
    };
    const off = run(false);
    const on = run(true);
    expect(off.two - off.one).toBeGreaterThan(0.2);
    // from a stand: the pace, at once, off and on (the layer chooses its start by it)
    expect(off.first).toBeCloseTo(off.one, 5);
    expect(on.first).toBeCloseTo(on.one, 5);
    // on the way: off, the whole difference in one step; on, never a fifth of it in a step
    expect(off.most).toBeGreaterThan((off.two - off.one) * 0.99);
    expect(on.most).toBeLessThan((on.two - on.one) * 0.2);
    expect(on.last).toBeCloseTo(on.two, 5);
  });
});

describe('a retimed take', () => {
  it('is played faster where it moves and as read where it stands', () => {
    const { root } = rig();
    const slow = take('slow walk', 0, 0.6, 0, 0.6, 1.2, 8);
    const asRead = buildMotionTable(
      parseMotionSet({ format: 'soma-motion', version: 1, takes: [slow] }),
      root,
      NAMES,
    );
    const retimed = buildMotionTable(
      parseMotionSet(
        { format: 'soma-motion', version: 1, takes: [{ ...slow, retime: 2 }] },
        { maxRetime: 4 },
      ),
      root,
      NAMES,
    );
    expect(retimed.data.takes[0].retime).toBe(2);
    expect(asRead.data.takes[0].retime).toBe(1);
    // 60 steps a minute at 0.6 m/s as read; about 120 at 1.2 retimed, the step as long
    expect(Math.abs(asRead.gaits.bands[0].cadence - 60)).toBeLessThan(10);
    expect(Math.abs(retimed.gaits.bands[0].cadence - 120)).toBeLessThan(20);
    expect(retimed.gaits.bands[0].fastest).toBeGreaterThan(1.05);
    expect(Math.abs(retimed.gaits.bands[0].step - asRead.gaits.bands[0].step)).toBeLessThan(0.08);
    // shorter in all, but its opening stand is as long as it was read (within a fifth of a second)
    expect(retimed.data.frames).toBeLessThan(asRead.data.frames * 0.8);
    const stand = (table: typeof asRead): number => {
      const first = table.gaits.stands[0];
      return (first.last - first.first + 1) / FPS;
    };
    expect(Math.abs(stand(retimed) - stand(asRead))).toBeLessThan(0.2);
  });

  it('refuses a retime that is not a number between 0.25 and 4', () => {
    const data = parseMotionSet({
      format: 'soma-motion',
      version: 1,
      takes: [take('good', 0, 3), { ...take('bad', 0, 3), retime: 9 }],
    });
    expect(data.takes.map((t) => t.name)).toEqual(['good']);
    expect(data.refused[0].reason).toContain('retime');
  });
});

describe('createMotionLayer', () => {
  /**
   * Run a layer for a while under a request, the game's walker moved by the take.
   *
   * @param requests Seconds and the velocity asked for from then on.
   * @param seconds How long.
   * @param standing What the body stands on.
   * @param each Told after every update.
   * @returns What happened.
   */
  function play(
    requests: readonly (readonly [number, number, number])[],
    seconds: number,
    standing: 'set' | 'own' = 'own',
    each?: (layer: ReturnType<typeof createMotionLayer>, t: number) => void,
  ): {
    x: number;
    z: number;
    engagedAt: number;
    releasedAt: number;
    worstTurn: number;
    takes: Set<string>;
    jumps: number;
  } {
    const { root, bones } = rig();
    const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const layer = createMotionLayer({ root, table, standing });
    layer.on = true;
    const dt = 1 / 60;
    const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    const out = {
      x: 0,
      z: 0,
      engagedAt: -1,
      releasedAt: -1,
      worstTurn: 0,
      takes: new Set<string>(),
      jumps: 0,
    };
    const last = new Map<string, Quaternion>();
    const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
    for (let t = 0; t < seconds; t += dt) {
      for (const [at, vx, vz] of requests)
        if (t >= at) {
          frame.vx = vx;
          frame.vz = vz;
        }
      layer.restore();
      // the mixer: the rig's own standing pose
      for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
      layer.update(frame);
      // the game moves its walker as the take moves the body
      frame.x += layer.velocity[0] * dt;
      frame.z += layer.velocity[1] * dt;
      frame.yaw += layer.velocity[2] * dt;
      each?.(layer, t);
      if (layer.engaged && out.engagedAt < 0) out.engagedAt = t;
      if (!layer.engaged && out.engagedAt >= 0 && out.releasedAt < 0) out.releasedAt = t;
      if (layer.debug.take) out.takes.add(layer.debug.take);
      for (const [name, b] of bones) {
        const before = last.get(name);
        if (before) out.worstTurn = Math.max(out.worstTurn, before.angleTo(b.quaternion));
        else last.set(name, new Quaternion());
        (last.get(name) as Quaternion).copy(b.quaternion);
      }
    }
    out.x = frame.x;
    out.z = frame.z;
    out.jumps = layer.debug.jumps;
    return out;
  }

  it('writes nothing while it is off', () => {
    const { root, bones } = rig();
    const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const layer = createMotionLayer({ root, table });
    const before = (bones.get('LeftLeg') as Bone).quaternion.clone();
    layer.update({ dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 3 });
    expect((bones.get('LeftLeg') as Bone).quaternion.equals(before)).toBe(true);
    expect(layer.engaged).toBe(false);
  });

  it('stands on the set, enters a take at its own move-off, and settles on its own stand', () => {
    const seen: { t: number; gait: string; entry: boolean; look: number; speed: number }[] = [];
    const run = play(
      [
        [1.5, 0, 3],
        [5, 0, 0],
      ],
      11,
      'set',
      (layer, t) => {
        const table = layer.table;
        const take = table.data.takes.find((k) => k.name === layer.debug.take);
        const frame = take ? take.first + layer.debug.frame : -1;
        const enter = MOTION_SERVES.enterWalk | MOTION_SERVES.enterRun;
        seen.push({
          t,
          gait: layer.engaged ? layer.debug.gait : 'own',
          entry: frame >= 0 && (table.gaits.serves[frame] & enter) !== 0,
          look: layer.look[3],
          speed: layer.speed,
        });
      },
    );
    const at = (t: number): (typeof seen)[number] => seen[Math.round(t * 60)];
    // a take has the body from the first frame: it stands on the set's own stand
    expect(run.engagedAt).toBeLessThan(0.05);
    expect(run.releasedAt).toBe(-1);
    expect(at(1).gait).toBe('stand');
    // asked to go: it is in a take's own move-off stand, still standing, the look leading
    expect(at(1.55).entry).toBe(true);
    expect(at(1.55).gait).toBe('stand');
    expect(at(1.55).look).toBe(1);
    expect(at(1.2).look).toBe(0);
    // then it goes, and the look no longer leads once it is on its way ahead
    expect(at(4).speed).toBeGreaterThan(2);
    expect(at(4).look).toBe(0);
    expect(run.z).toBeGreaterThan(5);
    // asked to stop: the take's own slow-down, then standing on the set, never handed back
    expect(at(10.5).gait).toBe('stand');
    expect(at(10.5).speed).toBeLessThan(0.25);
    expect((run.worstTurn * 180) / Math.PI).toBeLessThan(20);
  });

  it('with the body`s own standing: moves off, runs, comes to rest and hands the body back', () => {
    const run = play(
      [
        [0.5, 0, 3],
        [4, 0, 0],
      ],
      9,
      'own',
    );
    // engaged at the request, the body carried ahead by the takes, then at rest and released
    expect(run.engagedAt).toBeCloseTo(0.5, 1);
    expect(run.z).toBeGreaterThan(5);
    expect(Math.abs(run.x)).toBeLessThan(1);
    expect(run.releasedAt).toBeGreaterThan(4);
    expect(run.releasedAt).toBeLessThan(8.5);
    // through every jump between frames, no joint turns more than 20 degrees in a frame
    expect(run.jumps).toBeGreaterThan(1);
    expect((run.worstTurn * 180) / Math.PI).toBeLessThan(20);
  });

  it('goes the way it is asked: a request to the left plays the take that turns left', () => {
    const run = play([[0.5, 3, 0]], 4.5);
    expect(run.takes.has('left')).toBe(true);
    expect(run.x).toBeGreaterThan(3);
  });

  it('takes its writing off the bones before the mixer runs again', () => {
    const { root, bones } = rig();
    const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    const thigh = bones.get('LeftLeg') as Bone;
    const posed = thigh.quaternion.clone();
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 3 };
    for (let i = 0; i < 90; i++) {
      layer.restore();
      layer.update(frame);
      frame.z += layer.velocity[1] * frame.dt;
    }
    expect(thigh.quaternion.equals(posed)).toBe(false);
    layer.restore();
    expect(thigh.quaternion.equals(posed)).toBe(true);
  });

  it("takes the studio's set id as the set's name, and moves over to another set without losing the body's motion", () => {
    const source = file() as { name?: string; takes: MotionTakeSource[] };
    delete source.name;
    const studio = parseMotionSet({ ...source, set: { id: 'everyday', template: 'everyday' } });
    expect(studio.name).toBe('everyday');
    const { root, bones } = rig();
    const first = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const second = buildMotionTable(studio, root, NAMES);
    const layer = createMotionLayer({ root, table: first });
    layer.on = true;
    const thigh = bones.get('LeftLeg') as Bone;
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 3 };
    const last = new Quaternion();
    let worst = 0;
    for (let i = 0; i < 240; i++) {
      if (i === 150) layer.setTable(second);
      layer.restore();
      layer.update(frame);
      frame.z += layer.velocity[1] * frame.dt;
      if (i > 140) worst = Math.max(worst, last.angleTo(thigh.quaternion));
      last.copy(thigh.quaternion);
    }
    expect(layer.table).toBe(second);
    expect(layer.engaged).toBe(true);
    expect((worst * 180) / Math.PI).toBeLessThan(20);
  });

  it('runs inside the animator when it is given one, and is absent when it is not', () => {
    const { root } = rig();
    const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const motion = createMotionLayer({ root, table });
    motion.on = true;
    const space = { kind: 'arkit52' as const, dim: 52 };
    const animator = createAnimator({
      root,
      expressionSpace: space,
      bones: { root: 'Hips' },
      motion,
    });
    animator.setState({ velocity: [0, 0, 3], grounded: true, lookAt: null });
    let z = 0;
    for (let i = 0; i < 120; i++) {
      animator.update(1 / 60, { bodyX: 0, bodyZ: z, bodyYaw: 0 });
      z += motion.velocity[1] / 60;
    }
    expect(animator.motion).toBe(motion);
    expect(motion.engaged).toBe(true);
    expect(z).toBeGreaterThan(1);
    const plain = createAnimator({
      root: rig().root,
      expressionSpace: space,
      bones: { root: 'Hips' },
    });
    expect(plain.motion).toBeNull();
    expect(plain.footPlant).toBeNull();
  });
});

describe('controller-held facing', () => {
  it('backpedals at a negative gait rate without changing root yaw; absent facing keeps the velocity-facing query', () => {
    const heldRig = rig(),
      normalRig = rig();
    const table = buildMotionTable(parseMotionSet(gaitsFile()), heldRig.root, NAMES);
    const held = createMotionLayer({ root: heldRig.root, table });
    const normal = createMotionLayer({ root: normalRig.root, table });
    held.on = normal.on = true;
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: -1.2 };
    for (let i = 0; i < 240; i++) {
      held.restore();
      normal.restore();
      held.update({ ...frame, facing: 0 });
      normal.update(frame);
      frame.z += frame.vz * frame.dt;
      expect(held.debug.root[2]).toBe(0);
    }
    expect(held.debug.rate).toBeLessThan(0);
    expect(normal.debug.wanted[11]).toBeLessThan(0);
  });

  it('prefers a backward take and releases the held yaw when the next state omits it', () => {
    const root = rig().root;
    const backward = take('jog_back', 0, 1.2, 0, 0.6, 1.2);
    backward.module = 'walk';
    const roots = Array.from(backward.root);
    for (let i = 2; i < roots.length; i += 3) roots[i] *= -1;
    backward.root = roots;
    const table = buildMotionTable(
      parseMotionSet({
        format: 'soma-motion',
        version: 1,
        name: 'backward',
        takes: [take('walk', 0, 1.2, 0, 0.6, 1.2), backward],
      }),
      root,
      NAMES,
    );
    const layer = createMotionLayer({ root, table });
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: -1.2 };
    layer.on = true;
    layer.update({ ...frame, facing: 0 });
    expect(layer.debug.take).toBe('jog_back');
    expect(layer.debug.rate).toBeGreaterThan(0);
    for (let i = 0; i < 120; i++) {
      layer.restore();
      layer.update(frame);
    }
    expect(layer.debug.wanted[11]).toBeLessThan(0);
  });

  it('matches the legacy path exactly when facing is omitted or explicitly undefined', () => {
    const aRig = rig(),
      bRig = rig();
    const table = buildMotionTable(parseMotionSet(gaitsFile()), aRig.root, NAMES);
    const a = createMotionLayer({ root: aRig.root, table });
    const b = createMotionLayer({ root: bRig.root, table });
    a.on = b.on = true;
    for (let i = 0; i < 180; i++) {
      const frame = { dt: 1 / 60, x: 0, z: i / 60, yaw: 0, vx: i < 90 ? 1 : -1, vz: 1.2 };
      a.restore();
      b.restore();
      a.update(frame);
      b.update({ ...frame, facing: undefined });
      expect(a.debug.root).toEqual(b.debug.root);
      expect(a.debug.at).toBe(b.debug.at);
      expect(a.debug.rate).toBe(b.debug.rate);
    }
  });
});
