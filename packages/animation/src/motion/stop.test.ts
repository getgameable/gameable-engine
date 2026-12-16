import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { GAIT_STAND } from './gait';
import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

/**
 * A body going steadily and asked to stand. The set has three ways down from that speed: a
 * take that slows gently over three seconds, a take that slows and never stands (it ends
 * still moving), and a performer's quick stop, in a take that goes a little faster than the
 * body does. Over the next second the gentle ones pass nearest what is asked; only the
 * quick stop comes to a stand in the distance asked.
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
  /** Its steady speed, metres a second, and metres a stride. */
  top: number;
  stride: number;
  /** Seconds at its steady speed. */
  steady: number;
  /** Seconds it takes to slow down from that speed. */
  slow: number;
  /** The speed it slows to: 0 (it then stands two seconds), or the speed it ends at, still moving. */
  ends: number;
  /** Whether it stands a second and speeds up over a second first. */
  starts: boolean;
}

/**
 * A walking take: (stand, speed up,) steady, slow down, (stand). The feet step under the
 * hips with the body's own speed, so a planted foot is still in the world.
 *
 * @param name The take's name.
 * @param going How it goes.
 * @returns The take, as a file states it.
 */
function take(name: string, going: Going): MotionTakeSource {
  const { top, stride, steady, slow, ends, starts } = going;
  const lead = starts ? 2 : 0;
  const frames = Math.round((lead + steady + slow + (ends === 0 ? 2 : 0)) * FPS);
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const down = Math.min(1, Math.max(0, (t - lead - steady) / slow));
    const speed = starts && t < 2 ? top * Math.max(0, t - 1) : top + (ends - top) * down;
    z += speed / FPS;
    phase = (phase + speed / FPS / stride) % 1;
    root.push(0, HIPS_Y, z);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, speed / Math.max(0.01, top));
      const duty = 0.6;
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
  return { name, module: 'walk', fps: FPS, frames, bones, root };
}

/** The speed asked, and the steady walk the body is on when it is asked to stand. */
const SPEED = 1.45;
const STEADY: Going = { top: SPEED, stride: 1.46, steady: 8, slow: 3, ends: 0, starts: true };
/** A take that slows and ends still moving: it never stands. */
const NEVER: Going = { top: SPEED, stride: 1.46, steady: 4, slow: 3, ends: 0.5, starts: false };
/** The performer's quick stop, in a take that goes a little faster: 0.6 s from its speed to a stand. */
const QUICK: Going = { top: 1.6, stride: 1.5, steady: 4, slow: 0.6, ends: 0, starts: true };

/**
 * A table of the takes given, read on the test's rig.
 *
 * @param takes The takes.
 * @returns The table.
 */
function tableOf(...takes: MotionTakeSource[]): MotionTable {
  const data = parseMotionSet({ format: 'soma-motion', version: 1, name: 'stops', takes });
  return buildMotionTable(data, rig().root, NAMES);
}

/** What a stop came to. */
interface Stopped {
  /** The take the body was on when it stood, and the takes it played from the moment asked. */
  takes: string[];
  /** Seconds and metres from the moment asked until the body stood (Infinity when it never did). */
  seconds: number;
  metres: number;
  /** What the layer said, just before it was asked, the stop would still travel, metres. */
  said: number;
  /** Jumps from the moment asked on. */
  jumps: number;
}

/**
 * Walk ahead at `SPEED` for six seconds, then ask the body to stand; the walker is carried
 * by the take.
 *
 * @param table The set.
 * @param responsiveness The layer's dial, or none for its default.
 * @returns What the stop came to.
 */
function stop(table: MotionTable, responsiveness?: number): Stopped {
  const { root, bones } = rig();
  const layer = createMotionLayer({
    root,
    table,
    ...(responsiveness !== undefined ? { responsiveness } : {}),
  });
  layer.on = true;
  const dt = 1 / 60;
  const frame = { dt, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  const out: Stopped = { takes: [], seconds: Infinity, metres: 0, said: 0, jumps: 0 };
  const ASK = 7 * 60;
  let jumpsAt = 0;
  let from = 0;
  let moving = 0;
  for (let i = 0; i < ASK + 8 * 60; i++) {
    frame.vz = i >= 60 && i < ASK ? SPEED : 0;
    if (i === ASK) {
      out.said = layer.stopTravel(frame);
      jumpsAt = layer.debug.jumps;
      from = frame.z;
    }
    layer.restore();
    for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
    layer.update(frame);
    frame.x += layer.velocity[0] * dt;
    frame.z += layer.velocity[1] * dt;
    if (i < ASK) continue;
    const name = layer.debug.take;
    if (layer.engaged && name !== '' && out.takes[out.takes.length - 1] !== name)
      out.takes.push(name);
    if (Math.hypot(layer.velocity[0], layer.velocity[1]) > 0.05) {
      moving = i - ASK + 1;
      out.metres = frame.z - from;
    }
  }
  out.seconds = moving >= 8 * 60 - 1 ? Infinity : moving * dt;
  out.jumps = layer.debug.jumps - jumpsAt;
  return out;
}

describe('a body in motion asked to stand', () => {
  const steady = take('steady', STEADY);
  const never = take('never', NEVER);
  const quick = take('quick', QUICK);

  it('reads the takes as meant: one stands after a long slow-down, one never does, one stops short', () => {
    const table = tableOf(steady, never, quick);
    const data = table.data;
    const first = (name: string): { first: number; last: number } => {
      const t = data.takes.find((k) => k.name === name);
      if (t === undefined) throw new Error(`no take ${name}`);
      return t;
    };
    // (at the first frame of each slow-down: how far the take still goes before it stands)
    const slowing = (name: string, going: Going): number =>
      table.toStand[
        (first(name).first + Math.round(((going.starts ? 2 : 0) + going.steady) * FPS)) * 2
      ];
    expect(slowing('steady', STEADY)).toBeGreaterThan(1.8);
    expect(slowing('never', NEVER)).toBe(-1);
    expect(slowing('quick', QUICK)).toBeLessThan(0.7);
    expect(table.gaits.now[first('quick').last]).toBe(GAIT_STAND);
  });

  it('stops by the take that comes to a stand soonest, not by the slow-down nearest over the next second', () => {
    const stopped = stop(tableOf(steady, never, quick));
    expect(stopped.takes[0]).toBe('quick');
    expect(stopped.takes).not.toContain('never');
    // (the quick stop's own 0.6 s and half a metre, after the last of its stride before it:
    // half the time and the distance of the gentle slow-down's three seconds and two metres)
    expect(stopped.seconds).toBeLessThan(1.5);
    expect(stopped.metres).toBeLessThan(1.3);
    // (one performance: the stop is not left for another on the way down)
    expect(stopped.jumps).toBe(1);
  });

  it('never stops by a take that does not stand while another does', () => {
    const stopped = stop(tableOf(steady, never));
    expect(stopped.takes[0]).toBe('steady');
    expect(Number.isFinite(stopped.seconds)).toBe(true);
  });

  it('says beforehand how far the stop it would choose still travels, and travels about that', () => {
    const stopped = stop(tableOf(steady, never, quick));
    // (the quick stop's own distance, not the gentle slow-down's two metres)
    expect(stopped.said).toBeGreaterThan(0);
    expect(stopped.said).toBeLessThan(1.3);
    expect(Math.abs(stopped.metres - stopped.said)).toBeLessThan(0.25);
  });

  it('leaves a stop that already stands within the distance asked as it was chosen', () => {
    // An easy request (the dial low): two metres are allowed from this speed, and the long
    // slow-down passes nearest: nothing is looked for beyond the search's own answer.
    const easy = stop(tableOf(steady, never, quick), 0);
    expect(easy.takes[0]).not.toBe('never');
    expect(Number.isFinite(easy.seconds)).toBe(true);
  });

  it('stops by the only stop a set has, however long', () => {
    const stopped = stop(tableOf(steady));
    expect(stopped.takes[0]).toBe('steady');
    expect(Number.isFinite(stopped.seconds)).toBe(true);
    expect(stopped.metres).toBeGreaterThan(1);
  });
});
