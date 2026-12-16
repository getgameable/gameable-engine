import { Bone, Group } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { creatureProfile } from '../characters/profiles';
import { creaturePoints, creatureRagdollPlan } from './creature';

/** A small four-legged creature: name, parent, rest offset from the parent. */
const JOINTS: readonly [string, number, [number, number, number]][] = [
  ['Root', -1, [0, 0, 0]],
  ['Hips', 0, [0, 0.6, 0]],
  ['Spine1', 1, [0, 0, 0.25]],
  ['Chest', 2, [0, 0, 0.25]],
  ['Neck1', 3, [0, 0.1, 0.15]],
  ['Head', 4, [0, 0.15, 0.1]],
  ['jaw', 5, [0, -0.05, 0.08]],
  ['LeftArm', 3, [0.12, -0.05, 0]],
  ['LeftForeArm', 7, [0, -0.25, 0]],
  ['LeftHand', 8, [0, -0.25, 0]],
  ['hand_ball_l', 9, [0, -0.05, 0.03]],
  ['RightArm', 3, [-0.12, -0.05, 0]],
  ['RightForeArm', 11, [0, -0.25, 0]],
  ['RightHand', 12, [0, -0.25, 0]],
  ['hand_ball_r', 13, [0, -0.05, 0.03]],
  ['LeftLeg', 1, [0.1, -0.05, 0]],
  ['LeftShin', 15, [0, -0.25, 0]],
  ['LeftFoot', 16, [0, -0.25, 0]],
  ['LeftToeBase', 17, [0, -0.05, 0.03]],
  ['RightLeg', 1, [-0.1, -0.05, 0]],
  ['RightShin', 19, [0, -0.25, 0]],
  ['RightFoot', 20, [0, -0.25, 0]],
  ['RightToeBase', 21, [0, -0.05, 0.03]],
  ['tail_01', 1, [0, 0.05, -0.1]],
  ['tail_02', 23, [0, 0, -0.15]],
  ['tail_tip', 24, [0, 0, -0.15]],
];
const names = JOINTS.map(([n]) => n);
const parents = JOINTS.map(([, p]) => p);

/** The rig as `createSomaRig` builds it: a group, the bones under it at their rest. */
function rig(): Group {
  const root = new Group();
  const bones = JOINTS.map(([name, , local]) => {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(...local);
    return bone;
  });
  JOINTS.forEach(([, parent], j) => {
    (parent < 0 ? root : bones[parent]).add(bones[j]);
  });
  return root;
}

const leg = (
  side: 'l' | 'r',
  joints: string[],
): { joints: string[]; ground: boolean; side: 'l' | 'r' } => ({
  joints,
  ground: true,
  side,
});
const BODY = {
  legs: [
    leg('l', ['LeftArm', 'LeftForeArm', 'LeftHand', 'hand_ball_l']),
    leg('r', ['RightArm', 'RightForeArm', 'RightHand', 'hand_ball_r']),
    leg('l', ['LeftLeg', 'LeftShin', 'LeftFoot', 'LeftToeBase']),
    leg('r', ['RightLeg', 'RightShin', 'RightFoot', 'RightToeBase']),
  ],
  necks: [['Neck1']],
  head: 'Head',
  jaw: 'jaw',
  tails: [['tail_01', 'tail_02', 'tail_tip']],
  wings: [],
};

describe("a creature's ragdoll", () => {
  it('is made from its own bone tree: the root first, every part after its parent, roles from its body', () => {
    const made = creatureRagdollPlan(rig(), { names, parents, root: 1 }, BODY, 0);
    if ('why' in made) throw new Error(made.why);
    const parts = made.parts;
    expect(parts[0].joint).toBe('Hips');
    expect(parts[0].parent).toBe(-1);
    expect(parts[0].limit).toBeNull();
    parts.forEach((p, k) => {
      if (k > 0) expect(p.parent).toBeGreaterThanOrEqual(0);
      expect(p.parent).toBeLessThan(k);
      expect(p.mass).toBeGreaterThan(0);
      expect(p.shape.kind).toBe('capsule');
    });
    const regionOf = (joint: string): string | undefined =>
      parts.find((p) => p.joint === joint)?.region;
    expect(regionOf('Spine1')).toBe('belly');
    expect(regionOf('Chest')).toBe('chest');
    expect(regionOf('Neck1')).toBe('neck');
    expect(regionOf('Head')).toBe('head');
    expect(regionOf('LeftArm')).toBe('thigh');
    expect(regionOf('LeftForeArm')).toBe('shin');
    expect(regionOf('LeftHand')).toBe('foot');
    expect(regionOf('tail_01')).toBe('tail');
    // the leaves (soles, the jaw, the tail's tip) ride their parent's part
    for (const leaf of ['hand_ball_l', 'LeftToeBase', 'jaw', 'tail_tip'])
      expect(made.byJoint.has(leaf)).toBe(false);
    expect(parts.find((p) => p.joint === 'LeftLeg')?.side).toBe('l');
    expect(made.mass).toBeGreaterThan(1);
    expect(made.mass).toBeLessThanOrEqual(3000);
  });

  it("measures each part's thickness from its own points when it has them", () => {
    const plain = creatureRagdollPlan(rig(), { names, parents, root: 1 }, BODY, 0);
    // points 0.2 m round the spine between Spine1 and the Chest, carried by Spine1
    const n = 64;
    const centers = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n;
      centers.set([0.2 * Math.cos(a), 0.6 + 0.2 * Math.sin(a), 0.3 + (0.15 * i) / n], i * 3);
    }
    const measured = creatureRagdollPlan(rig(), { names, parents, root: 1 }, BODY, 0, {
      count: n,
      centers,
      joint: new Uint32Array(n).fill(2),
    });
    if ('why' in plain || 'why' in measured) throw new Error('no plan');
    const spine = (plan: typeof measured): number => {
      const shape = plan.parts.find((p) => p.joint === 'Spine1')?.shape;
      return shape?.kind === 'capsule' ? shape.radius : 0;
    };
    expect(spine(measured)).toBeCloseTo(0.2, 2);
    expect(spine(plain)).not.toBeCloseTo(0.2, 2);
  });

  it('says why when its skeleton has nothing to stand on', () => {
    const lone = new Group();
    const bone = new Bone();
    bone.name = 'Root';
    lone.add(bone);
    const made = creatureRagdollPlan(lone, { names: ['Root'], parents: [-1], root: 0 }, BODY, 0);
    expect('why' in made && made.why).toMatch(/no bones with a length/);
  });

  it("reads the points' centres and the joint carrying most of each from the package's files", () => {
    const props = ['x', 'y', 'z', 'opacity'];
    const header = new TextEncoder().encode(
      `ply\nformat binary_little_endian 1.0\nelement vertex 2\n${props.map((p) => `property float ${p}`).join('\n')}\nend_header\n`,
    );
    const ply = new Uint8Array(header.length + 2 * 16);
    ply.set(header);
    const v = new DataView(ply.buffer, header.length);
    [1, 2, 3, 1, 4, 5, 6, -1].forEach((x, i) => {
      v.setFloat32(i * 4, x, true);
    });
    const bindings = new Uint8Array(32 + 2 * 112);
    const b = new DataView(bindings.buffer, 32);
    b.setUint32(0, 7, true);
    b.setUint32(4, 9, true);
    b.setFloat32(16, 0.3, true);
    b.setFloat32(20, 0.7, true);
    const points = creaturePoints(ply, bindings, [0, 1, 0]);
    // the second point is faint (opacity below half) and left out
    expect(points?.count).toBe(1);
    expect([...(points?.centers.slice(0, 3) ?? [])]).toEqual([1, 3, 3]);
    expect(points?.joint[0]).toBe(9);
    expect(creaturePoints(ply, bindings.subarray(0, 40), [0, 0, 0])).toBeNull();
  });
});

describe("a creature's profile", () => {
  it('looks over its first neck and its head, and stands its shadow on its soles', () => {
    const profile = creatureProfile(
      { names, hips: 1, head: 5 },
      {
        ...BODY,
        gait: 'walk4',
        floorY: null,
        wings: [],
      },
    );
    expect(profile.root).toBe('Hips');
    expect(profile.head).toBe('Head');
    expect(profile.headAim).toEqual([
      ['Neck1', 0.5],
      ['Head', 0.5],
    ]);
    expect(profile.feet).toEqual(['hand_ball_l', 'hand_ball_r', 'LeftToeBase', 'RightToeBase']);
    const headless = creatureProfile({ names, hips: 1, head: -1 }, undefined);
    expect(headless.head).toBe('Hips');
    expect(headless.headAim).toEqual([]);
  });
});
