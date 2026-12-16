import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

const THIGH = 0.42;
const SHIN = 0.42;
const HIPS_Y = 0.8;
const FPS = 30;
/** A pelvis, two legs and one finger: the finger is a joint the takes move and the layer keeps as the character's own. */
const JOINTS = [
  'Hips',
  'LeftLeg',
  'LeftShin',
  'LeftFoot',
  'RightLeg',
  'RightShin',
  'RightFoot',
  'LeftHandIndex1',
];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};

/**
 * A pelvis on two legs with one finger, standing.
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
  // (the finger held a little curled: the character's own hand pose)
  make('LeftHandIndex1', hips, 0.3, 0.4, 0).quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 0.3);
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

/**
 * A walk under way from its first frame to its last, its finger waving all the while.
 *
 * @param name The take's name.
 * @param top Its speed, metres a second.
 * @returns The take, as a file states it.
 */
function take(name: string, top: number): MotionTakeSource {
  const frames = 8 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  const stride = 1.4;
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    z += top / FPS;
    phase = (phase + top / FPS / stride) % 1;
    root.push(0, HIPS_Y, z);
    bones.Hips.push(0, 0, 0, 1);
    q.setFromAxisAngle(X, Math.sin(f * 0.4));
    bones.LeftHandIndex1.push(q.x, q.y, q.z, q.w);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const reach = (0.6 * stride) / 2;
      const angles =
        p < 0.6
          ? legAngles(0.06, reach - (2 * reach * p) / 0.6)
          : legAngles(
              0.06 + 0.12 * Math.sin((Math.PI * (p - 0.6)) / 0.4),
              -reach + (2 * reach * (p - 0.6)) / 0.4,
            );
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  return { name, module: 'walk', fps: FPS, frames, bones, root };
}

const file = (): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'pose',
  takes: [take('walk', 1.3), take('brisk', 1.6)],
});

describe('the pose the motion layer writes', () => {
  it('keeps a finger exactly as the character holds it, and does not write it at all while nothing else moves it', () => {
    const { root, bones } = rig();
    const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const finger = bones.get('LeftHandIndex1') as Bone;
    const thigh = bones.get('LeftLeg') as Bone;
    const own = finger.quaternion.clone();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    // (three tells a rotation's owner of every write: counted)
    let fingerWrites = 0;
    let thighWrites = 0;
    finger.quaternion._onChange(() => (fingerWrites += 1));
    thigh.quaternion._onChange(() => (thighWrites += 1));
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.3 };
    for (let i = 0; i < 300; i++) {
      // a change of speed half way: a jump of the search, carried
      if (i === 150) frame.vz = 1.6;
      layer.restore();
      layer.update(frame);
      frame.z += layer.velocity[1] / 60;
      expect(finger.quaternion.equals(own)).toBe(true);
    }
    expect(layer.engaged).toBe(true);
    expect(layer.debug.jumps).toBeGreaterThan(0);
    // the take waves the finger; the layer leaves it as it is and writes nothing there
    expect(fingerWrites).toBe(0);
    // (a joint the take moves is written every update, and taken off again by `restore`)
    expect(thighWrites).toBeGreaterThan(550);
  });

  it('writes a finger back to the character`s own when a mixer moves it, and hands the mixer`s back', () => {
    const { root, bones } = rig();
    const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
    const finger = bones.get('LeftHandIndex1') as Bone;
    const own = finger.quaternion.clone();
    const layer = createMotionLayer({ root, table });
    layer.on = true;
    const mixed = new Quaternion();
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.3 };
    let furthest = 0;
    for (let i = 0; i < 240; i++) {
      layer.restore();
      // the mixer: a clip that curls the finger further, a little differently every frame
      mixed.setFromAxisAngle(new Vector3(0, 0, 1), 0.6 + 0.1 * Math.sin(i * 0.1));
      finger.quaternion.copy(mixed);
      layer.update(frame);
      frame.z += layer.velocity[1] / 60;
      // carried from the mixer's pose to the character's own, then held there
      if (i > 120) furthest = Math.max(furthest, finger.quaternion.angleTo(own));
      if (i === 239) {
        layer.restore();
        expect(finger.quaternion.equals(mixed)).toBe(true);
      }
    }
    expect(furthest).toBeLessThan(1e-3);
  });
});
