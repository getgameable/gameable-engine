import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

/**
 * A page's frame is not always a sixtieth of a second: a slow phone hands the layer a
 * tenth, a hitch hands it two seconds, and a paused page a frame of no length. Over any of
 * them the body travels what its take travels in that time: a long frame that begins at a
 * walk and ends in the take's stand moves the body the stop's own distance, not the walk's
 * speed for the whole of it.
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
const X = new Vector3(1, 0, 0);
/** The walk's steady speed, metres a second, and the seconds its take slows to a stand in. */
const SPEED = 1.45;
const SLOW_S = 0.6;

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
 * A walking take: stand a second, speed up over a second, walk eight seconds, slow to a
 * stand in 0.6 s, stand two seconds. The feet step under the hips with the body's own speed.
 *
 * @returns The take, as a file states it.
 */
function walk(): MotionTakeSource {
  const stride = 1.46;
  const frames = Math.round((2 + 8 + SLOW_S + 2) * FPS);
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const down = Math.min(1, Math.max(0, (t - 10) / SLOW_S));
    const speed = t < 2 ? SPEED * Math.max(0, t - 1) : SPEED * (1 - down);
    z += speed / FPS;
    phase = (phase + speed / FPS / stride) % 1;
    root.push(0, HIPS_Y, z);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, speed / SPEED);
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
  return { name: 'walk', module: 'walk', fps: FPS, frames, bones, root };
}

/**
 * The walk's table, read on the test's rig.
 *
 * @returns The table.
 */
function tableOf(): MotionTable {
  const data = parseMotionSet({ format: 'soma-motion', version: 1, name: 'long', takes: [walk()] });
  return buildMotionTable(data, rig().root, NAMES);
}

/** What a walk and its stop came to. */
interface Walked {
  /** Metres the body travelled over the six seconds it was asked to walk, and from the moment it was asked to stand. */
  walking: number;
  stopping: number;
  /** The furthest the body moved in one update, as a speed, metres a second. */
  fastest: number;
  /** The furthest it moved over an update of no length, metres. */
  still: number;
}

/**
 * Walk ahead for six seconds, then ask the body to stand; the walker is where the take has
 * the body (it is carried), and every update is as long as the caller says.
 *
 * @param table The set.
 * @param before The updates' lengths while it walks, gone round, seconds.
 * @param after The lengths of the first updates after it is asked to stand; sixtieths follow.
 * @returns What it came to.
 */
function walked(table: MotionTable, before: number[], after: number[]): Walked {
  const { root, bones } = rig();
  const layer = createMotionLayer({ root, table });
  layer.on = true;
  const frame = { dt: 0, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
  const rest = new Map([...bones].map(([name, b]) => [name, b.quaternion.clone()]));
  const out: Walked = { walking: 0, stopping: 0, fastest: 0, still: 0 };
  /**
   * One update of `dt` seconds, asking `vz`: the walker goes as the take moves the body.
   *
   * @param dt Seconds.
   * @param vz The speed asked ahead, metres a second.
   * @returns Metres the take moved the body.
   */
  const step = (dt: number, vz: number): number => {
    frame.dt = dt;
    frame.vz = vz;
    layer.restore();
    for (const [name, b] of bones) b.quaternion.copy(rest.get(name) as Quaternion);
    layer.update(frame);
    // (what the take itself moved the body by over this update, before the body is drawn
    // to the walker; the walker goes by it, as one the take carries does)
    const moved = dt > 0 ? Math.hypot(layer.carried[0], layer.carried[1]) * dt : 0;
    frame.x += layer.carried[0] * dt;
    frame.z += layer.carried[1] * dt;
    if (dt > 0) out.fastest = Math.max(out.fastest, moved / dt);
    else out.still = Math.max(out.still, moved);
    return moved;
  };
  for (let i = 0; i < 60; i++) step(1 / 60, 0);
  let t = 0;
  for (let i = 0; t < 6 - 1e-6; i++) {
    const dt = before[i % before.length];
    out.walking += step(dt, SPEED);
    t += dt;
  }
  for (const dt of after) out.stopping += step(dt, 0);
  for (let i = 0; i < 6 * 60; i++) out.stopping += step(1 / 60, 0);
  return out;
}

describe('a frame of the page longer than a frame of the take', () => {
  const table = tableOf();
  const even = walked(table, [1 / 60], []);

  it("on even frames: walks at the speed asked and stops in the take's own distance", () => {
    expect(even.walking).toBeGreaterThan(SPEED * 6 * 0.75);
    expect(even.walking).toBeLessThan(SPEED * 6 * 1.05);
    // (the take slows from 1.45 m/s to a stand in 0.6 s: 0.44 m, after the stride it was in)
    expect(even.stopping).toBeGreaterThan(0.2);
    expect(even.stopping).toBeLessThan(1.6);
  });

  it('a two-second frame in the middle of a stop moves the body what is left of the stop, not its speed for two seconds', () => {
    // (asked to stand, a fifth of a second of even frames into its slow-down, then the page
    // hangs for two seconds: the take stands 0.4 s into that frame)
    const hitch = walked(table, [1 / 60], [...new Array<number>(12).fill(1 / 60), 2]);
    // (the step of the frame it was on, times the take's frames in two seconds, carried it
    // over a metre and a half past where the take stands)
    expect(hitch.stopping).toBeLessThan(even.stopping + 0.15);
    expect(hitch.stopping).toBeGreaterThan(even.stopping - 0.3);
  });

  it('a two-second frame as a walk begins moves the body what the take has travelled by then, not nothing', () => {
    // (standing, asked to walk on a frame of a sixtieth, then the page hangs for two seconds:
    // the take is well into its walk by the end of that frame)
    const { root } = rig();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    for (let i = 0; i < 30; i++) layer.update(frame);
    frame.vz = SPEED;
    layer.update(frame);
    frame.dt = 2;
    layer.restore();
    layer.update(frame);
    // (the take's own travel over those two seconds from its move-off: well over the
    // nothing a standing frame's step comes to, and under a walk at speed for the whole)
    const travelled = layer.carried[1] * 2;
    expect(travelled).toBeGreaterThan(0.8);
    expect(travelled).toBeLessThan(SPEED * 2);
  });

  it('uneven long frames travel what even ones do, and a frame of no length moves nothing', () => {
    const uneven = walked(table, [0.1, 0.25, 0, 0.5, 1 / 60, 0.1, 0, 0.25], [0.25, 0, 0.5]);
    // (a little less: a start and a loop's turn-round are taken once an update, so a long
    // frame is late with them; never more)
    expect(uneven.walking).toBeGreaterThan(even.walking * 0.75);
    expect(uneven.walking).toBeLessThan(even.walking * 1.02);
    expect(uneven.stopping).toBeLessThan(even.stopping + 0.3);
    expect(uneven.still).toBe(0);
    // never faster over the ground than the take goes, played a seventh faster at most
    expect(uneven.fastest).toBeLessThan(SPEED * 1.15 * 1.05 + 0.05);
  });
});
