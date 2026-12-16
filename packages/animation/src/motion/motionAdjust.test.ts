import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';
import { parsePoseAdjust, type PoseAdjustRecord } from './poseAdjust';

const THIGH = 0.42;
const SHIN = 0.42;
const HIPS_Y = 0.8;
const FPS = 30;
const JOINTS = [
  'Hips',
  'Chest',
  'Head',
  'LeftLeg',
  'LeftShin',
  'LeftFoot',
  'RightLeg',
  'RightShin',
  'RightFoot',
];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};
const X = new Vector3(1, 0, 0);
const Z = new Vector3(0, 0, 1);

/** The record: the chest 3 degrees back, the head 1 degree forward and a little to a side. */
const CHEST = new Quaternion().setFromAxisAngle(X, (-3 * Math.PI) / 180);
const HEAD = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0.3).normalize(), Math.PI / 180);
const RECORD = parsePoseAdjust({
  version: 1,
  space: 'parent',
  adjust: {
    Chest: [CHEST.x, CHEST.y, CHEST.z, CHEST.w],
    Head: [HEAD.x, HEAD.y, HEAD.z, HEAD.w],
  },
}) as PoseAdjustRecord;

/** The character's own stand: its chest and head as its own clips hold them, before any adjustment. */
const OWN_CHEST = new Quaternion().setFromAxisAngle(X, 0.09);
const OWN_HEAD = new Quaternion().setFromAxisAngle(Z, 0.05);

/**
 * A pelvis on two legs with a chest and a head, standing.
 *
 * @param baked Whether the stand carries the record already (a package's skeleton does).
 * @returns The rig root and its bones by name.
 */
function rig(baked: boolean): { root: Object3D; bones: Map<string, Bone> } {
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
  const chest = make('Chest', hips, 0, 0.3, 0);
  chest.quaternion.copy(OWN_CHEST);
  const head = make('Head', chest, 0, 0.35, 0);
  head.quaternion.copy(OWN_HEAD);
  if (baked) {
    chest.quaternion.premultiply(CHEST);
    head.quaternion.premultiply(HEAD);
  }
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
 * A walk under way from its first frame, its chest and head swaying with it: to its last
 * frame, or slowing to a stand it then keeps.
 *
 * @param name The take's name.
 * @param top Its speed, metres a second.
 * @param stops Whether it comes to a stand (over a second, from its fourth) and stands on.
 * @returns The take, as a file states it.
 */
function take(name: string, top: number, stops = false): MotionTakeSource {
  const frames = 8 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  const stride = 1.4;
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    // (how much of the walk is left: 1 walking, 0 standing)
    const going = stops ? Math.min(1, Math.max(0, 4 - f / FPS)) : 1;
    const speed = top * going;
    z += speed / FPS;
    phase = (phase + speed / FPS / stride) % 1;
    root.push(0, HIPS_Y, z);
    bones.Hips.push(0, 0, 0, 1);
    q.setFromAxisAngle(Z, 0.12 * going * Math.sin(phase * 2 * Math.PI)).multiply(
      new Quaternion().setFromAxisAngle(X, 0.05 + 0.02 * speed),
    );
    bones.Chest.push(q.x, q.y, q.z, q.w);
    q.setFromAxisAngle(Z, -0.08 * going * Math.sin(phase * 2 * Math.PI));
    bones.Head.push(q.x, q.y, q.z, q.w);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const reach = ((0.6 * stride) / 2) * going;
      const angles =
        p < 0.6
          ? legAngles(0.06, reach - (2 * reach * p) / 0.6)
          : legAngles(
              0.06 + 0.12 * going * Math.sin((Math.PI * (p - 0.6)) / 0.4),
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
  name: 'adjust',
  takes: [take('walk', 1.3), take('brisk', 1.6), take('walk-to-stand', 1.3, true)],
});

const between = new Quaternion();

/**
 * The angle between two rotations, degrees.
 *
 * @param a One.
 * @param b The other.
 * @returns The angle.
 */
function degreesBetween(a: Quaternion, b: Quaternion): number {
  // (by the vector part of the turn between them: an arc cosine near 1 has no precision)
  const d = between.copy(b).invert().premultiply(a);
  return (2 * Math.asin(Math.min(1, Math.hypot(d.x, d.y, d.z))) * 180) / Math.PI;
}

/** The route both bodies go: stand, walk, faster, to a side, stop and rest, walk again. */
const ROUTE: readonly { until: number; vx: number; vz: number }[] = [
  { until: 30, vx: 0, vz: 0 },
  { until: 180, vx: 0, vz: 1.3 },
  { until: 300, vx: 0, vz: 1.6 },
  { until: 420, vx: 1.3, vz: 0 },
  { until: 600, vx: 0, vz: 0 },
  { until: 720, vx: 0, vz: 1.3 },
];

describe("a character's pose adjustment under the motion layer", () => {
  it('is on every take as it is on the character`s own stand: standing, moving off, walking, turning, stopping and at rest, with no step at a hand-over and never twice', () => {
    // Two bodies on the same route. One is the character as built, moved by the takes as
    // stored. The other is the same character with its adjustment: its own stand carries it
    // (its package's skeleton does) and the layer is given the record for the takes.
    const plain = rig(false);
    const adjusted = rig(true);
    const tablePlain = buildMotionTable(parseMotionSet(file()), plain.root, NAMES);
    const tableAdjusted = buildMotionTable(parseMotionSet(file()), adjusted.root, NAMES);
    const a = createMotionLayer({ root: plain.root, table: tablePlain });
    const b = createMotionLayer({
      root: adjusted.root,
      table: tableAdjusted,
      poseAdjust: RECORD,
    });
    a.on = b.on = true;
    const frameA = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 0 };
    const frameB = { ...frameA };
    const want = new Quaternion();
    let worstChest = 0;
    let worstHead = 0;
    let worstOther = 0;
    let worstHips = 0;
    let engagedFrames = 0;
    let restFrames = 0;
    let handOvers = 0;
    let was = false;
    let largestChestStep = 0;
    let largestPlainStep = 0;
    const lastChest = new Quaternion().copy(adjusted.bones.get('Chest')?.quaternion ?? want);
    const lastPlain = new Quaternion().copy(plain.bones.get('Chest')?.quaternion ?? want);
    let at = 0;
    for (const leg of ROUTE) {
      for (; at < leg.until; at++) {
        frameA.vx = frameB.vx = leg.vx;
        frameA.vz = frameB.vz = leg.vz;
        a.restore();
        b.restore();
        a.update(frameA);
        b.update(frameB);
        frameA.x += a.velocity[0] / 60;
        frameA.z += a.velocity[1] / 60;
        frameB.x += b.velocity[0] / 60;
        frameB.z += b.velocity[1] / 60;
        // the same takes at the same frames: the adjustment changes nothing of the search
        expect(b.debug.at).toBe(a.debug.at);
        expect(b.engaged).toBe(a.engaged);
        if (b.engaged) engagedFrames += 1;
        else restFrames += 1;
        if (b.engaged !== was) handOvers += 1;
        was = b.engaged;
        for (const name of JOINTS) {
          const p = plain.bones.get(name) as Bone;
          const q = adjusted.bones.get(name) as Bone;
          if (name === 'Chest') {
            want.copy(p.quaternion).premultiply(CHEST);
            worstChest = Math.max(worstChest, degreesBetween(q.quaternion, want));
          } else if (name === 'Head') {
            want.copy(p.quaternion).premultiply(HEAD);
            worstHead = Math.max(worstHead, degreesBetween(q.quaternion, want));
          } else worstOther = Math.max(worstOther, degreesBetween(q.quaternion, p.quaternion));
        }
        worstHips = Math.max(
          worstHips,
          (plain.bones.get('Hips') as Bone).position.distanceTo(
            (adjusted.bones.get('Hips') as Bone).position,
          ),
        );
        // the chest's own motion from one frame to the next is the plain body's: no step
        const chest = (adjusted.bones.get('Chest') as Bone).quaternion;
        const chestPlain = (plain.bones.get('Chest') as Bone).quaternion;
        largestChestStep = Math.max(largestChestStep, degreesBetween(chest, lastChest));
        largestPlainStep = Math.max(largestPlainStep, degreesBetween(chestPlain, lastPlain));
        lastChest.copy(chest);
        lastPlain.copy(chestPlain);
      }
    }
    // the route did what it says: takes had the body, it came to rest, it moved off again
    expect(engagedFrames).toBeGreaterThan(300);
    expect(restFrames).toBeGreaterThan(40);
    expect(handOvers).toBeGreaterThanOrEqual(3);
    // the chest and the head: the plain body's, turned by exactly the record, every frame
    expect(worstChest).toBeLessThan(0.002);
    expect(worstHead).toBeLessThan(0.002);
    // every other joint, and where the hips are: the plain body's
    expect(worstOther).toBeLessThan(0.002);
    expect(worstHips).toBeLessThan(1e-6);
    // and so the chest never steps by more than the plain body's own motion does
    expect(largestChestStep).toBeLessThan(largestPlainStep + 0.002);
  });

  it('absent, or naming no joint the takes move, leaves the layer exactly as it is', () => {
    const run = (poseAdjust: PoseAdjustRecord | null | undefined): number[] => {
      const { root, bones } = rig(false);
      const table = buildMotionTable(parseMotionSet(file()), root, NAMES);
      const layer = createMotionLayer({
        root,
        table,
        ...(poseAdjust !== undefined ? { poseAdjust } : {}),
      });
      layer.on = true;
      const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.3 };
      const out: number[] = [];
      for (let i = 0; i < 240; i++) {
        if (i === 120) frame.vz = 1.6;
        layer.restore();
        layer.update(frame);
        frame.z += layer.velocity[1] / 60;
        for (const name of JOINTS) {
          const q = (bones.get(name) as Bone).quaternion;
          out.push(q.x, q.y, q.z, q.w);
        }
      }
      return out;
    };
    const none = run(undefined);
    expect(run(null)).toEqual(none);
    const elsewhere = parsePoseAdjust({
      version: 1,
      space: 'parent',
      adjust: { Tail: [0.1, 0, 0, 0.995], Chest: [0, 0, 0, 1] },
    });
    expect(run(elsewhere)).toEqual(none);
  });

  it('moves the hips by the record`s move while a take has the body', () => {
    const plain = rig(false);
    const moved = rig(false);
    const record = parsePoseAdjust({
      version: 1,
      space: 'parent',
      adjust: {},
      move: { Hips: [0, 0.02, 0] },
    }) as PoseAdjustRecord;
    const a = createMotionLayer({
      root: plain.root,
      table: buildMotionTable(parseMotionSet(file()), plain.root, NAMES),
      standing: 'set',
    });
    const b = createMotionLayer({
      root: moved.root,
      table: buildMotionTable(parseMotionSet(file()), moved.root, NAMES),
      standing: 'set',
      poseAdjust: record,
    });
    a.on = b.on = true;
    const frame = { dt: 1 / 60, x: 0, z: 0, yaw: 0, vx: 0, vz: 1.3 };
    for (let i = 0; i < 180; i++) {
      a.restore();
      b.restore();
      a.update(frame);
      b.update(frame);
      frame.z += a.velocity[1] / 60;
    }
    const lift =
      (moved.bones.get('Hips') as Bone).position.y - (plain.bones.get('Hips') as Bone).position.y;
    expect(lift).toBeCloseTo(0.02, 4);
  });
});
