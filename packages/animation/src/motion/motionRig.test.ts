import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { buildMotionTable, parseMotionSet, type MotionRigNames } from './motionData';
import { motionRigFromSnapshot, snapshotMotionRig } from './motionRig';

const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};

/**
 * A pelvis on two legs under a joint of its own, with an arm the table never reads; the
 * whole rig stands somewhere in the world, as a character's does under its holder.
 *
 * @returns The rig's root and its pelvis.
 */
function rig(): { root: Object3D; hips: Bone } {
  const world = new Object3D();
  world.position.set(3, 0.2, -4);
  world.rotation.y = 0.7;
  const root = new Object3D();
  world.add(root);
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    return b;
  };
  const base = make('Root', root, 0, 0.02, 0);
  const hips = make('Hips', base, 0, 0.8, 0.01);
  make('LeftArm', hips, 0.2, 0.5, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    thigh.rotation.x = 0.05;
    const shin = make(`${side}Shin`, thigh, 0, -0.42, 0);
    const foot = make(`${side}Foot`, shin, 0, -0.42, 0);
    make(`${side}ToeBase`, foot, 0, -0.04, 0.12);
  }
  world.updateWorldMatrix(true, true);
  return { root, hips };
}

/**
 * A short take: the legs swing while the hips travel ahead.
 *
 * @returns The set's file, parsed.
 */
function file(): unknown {
  const frames = 90;
  const joints = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
  const bones: Record<string, number[]> = Object.fromEntries(joints.map((j) => [j, []]));
  const root: number[] = [];
  for (let f = 0; f < frames; f++) {
    const swing = 0.4 * Math.sin(f / 5);
    root.push(0, 0.8, f * 0.04);
    for (const joint of joints) {
      const a = joint === 'LeftLeg' ? swing : joint === 'RightLeg' ? -swing : 0;
      bones[joint].push(Math.sin(a / 2), 0, 0, Math.cos(a / 2));
    }
  }
  return {
    format: 'soma-motion',
    version: 1,
    takes: [{ name: 'walk', fps: 30, frames, bones, root }],
  };
}

describe('snapshotMotionRig', () => {
  it('copies the pelvis, the legs and what holds them, parents first, and nothing else', () => {
    const { root } = rig();
    const snapshot = snapshotMotionRig(root, NAMES);
    expect(snapshot.joints.map((j) => j.name)).toEqual([
      'Root',
      'Hips',
      'LeftLeg',
      'LeftShin',
      'LeftFoot',
      'LeftToeBase',
      'RightLeg',
      'RightShin',
      'RightFoot',
      'RightToeBase',
    ]);
    expect(snapshot.joints[0].parent).toBe(-1);
    expect(snapshot.joints[1].parent).toBe(0);
    expect(snapshot.joints[6].parent).toBe(1);
    // plain numbers: it survives being sent to another thread
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
    expect(() => snapshotMotionRig(new Object3D(), NAMES)).toThrow(/no joint named Hips/);
  });

  it('copies more joints when they are named (what the actions of a set are read by), and leaves out one the rig lacks', () => {
    const { root } = rig();
    const plain = snapshotMotionRig(root, NAMES);
    const more = snapshotMotionRig(root, NAMES, ['LeftArm', 'LeftToeBase', 'Tail']);
    // the same joints in the same places, and the arm after them, under the pelvis
    expect(more.joints.slice(0, plain.joints.length)).toEqual(plain.joints);
    expect(more.joints.map((j) => j.name).slice(plain.joints.length)).toEqual(['LeftArm']);
    expect(more.joints.at(-1)?.parent).toBe(1);
    expect(more.joints.at(-1)?.position).toEqual([0.2, 0.5, 0]);
    // a table reads the same off either copy
    const data = parseMotionSet(file());
    const a = buildMotionTable(data, motionRigFromSnapshot(plain), NAMES);
    const b = buildMotionTable(data, motionRigFromSnapshot(more), NAMES);
    expect(Array.from(b.features)).toEqual(Array.from(a.features));
    expect(Array.from(b.standing)).toEqual(Array.from(a.standing));
  });

  it('gives the table the character itself gives, even after the character has moved', () => {
    const { root, hips } = rig();
    const data = parseMotionSet(file());
    const direct = buildMotionTable(data, root, NAMES);
    const snapshot = snapshotMotionRig(root, NAMES);
    // the character walks off and bends a knee: the table read now would be another
    hips.position.y = 0.5;
    hips.rotation.x = 0.6;
    root.getObjectByName('LeftShin')?.rotateX(1);
    const later = buildMotionTable(data, motionRigFromSnapshot(snapshot), NAMES);
    expect(Array.from(later.standing)).toEqual(Array.from(direct.standing));
    expect(later.matchableCount).toBe(direct.matchableCount);
    let worst = 0;
    for (let i = 0; i < direct.features.length; i++)
      worst = Math.max(worst, Math.abs(later.features[i] - direct.features[i]));
    expect(worst).toBeLessThan(1e-4);
    for (let i = 0; i < direct.hipsPosition.length; i++)
      expect(later.hipsPosition[i]).toBeCloseTo(direct.hipsPosition[i], 5);
  });
});
