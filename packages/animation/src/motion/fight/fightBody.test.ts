/**
 * A fighter's body from a package's own skeleton: the joints the pack moves, re-parented to their nearest kept
 * ancestor, at the same rest places the lab's body file has (a round trip through the parents' frames), and the pack's
 * joint names read off its takes.
 */
import { readFileSync } from 'node:fs';
import { Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { Body, bodyFromSkeleton, jointNamesOf, type BodyJson, type SkeletonLike } from './fightBody';

const json = JSON.parse(
  readFileSync(new URL('../../../test/fixtures/fight-body-rex.json', import.meta.url), 'utf8'),
) as BodyJson;

interface Joint {
  name: string;
  parent: number;
  localPosition: { x: number; y: number; z: number };
  localRotation: { x: number; y: number; z: number; w: number };
}

/**
 * The lab's body file as a package skeleton would have it: each joint in its parent's frame, with a twist helper the
 * pack never moves hung between the left forearm and the hand (the hand's own place moved up by the helper's offset).
 */
function skeletonOf(body: BodyJson): SkeletonLike {
  const world = body.joints.map((j) => ({
    pos: new Vector3(j.pos[0], j.pos[1], j.pos[2]),
    rot: new Quaternion(j.rot[0], j.rot[1], j.rot[2], j.rot[3]),
  }));
  const joints: Joint[] = [];
  const index = new Map<number, number>();
  let helper = -1;
  body.joints.forEach((j, i) => {
    const w = world[i];
    const parentOld = j.parent;
    let localPosition: { x: number; y: number; z: number };
    let localRotation: { x: number; y: number; z: number; w: number };
    if (parentOld < 0) {
      localPosition = { x: w.pos.x, y: w.pos.y, z: w.pos.z };
      localRotation = { x: w.rot.x, y: w.rot.y, z: w.rot.z, w: w.rot.w };
    } else {
      const p = world[parentOld];
      const inv = p.rot.clone().invert();
      const lp = w.pos.clone().sub(p.pos).applyQuaternion(inv);
      const lr = inv.clone().multiply(w.rot);
      localPosition = { x: lp.x, y: lp.y, z: lp.z };
      localRotation = { x: lr.x, y: lr.y, z: lr.z, w: lr.w };
    }
    let parent = parentOld < 0 ? -1 : (index.get(parentOld) ?? -1);
    if (j.name === 'LeftHand' && helper >= 0) {
      // under the helper: the same world place, so its local place loses the helper's offset
      parent = helper;
      localPosition = { x: localPosition.x, y: localPosition.y - 0.1, z: localPosition.z };
    }
    index.set(i, joints.length);
    joints.push({ name: j.name, parent, localPosition, localRotation });
    if (j.name === 'LeftForeArm') {
      helper = joints.length;
      joints.push({
        name: 'LeftForeArmTwist1',
        parent: joints.length - 1,
        localPosition: { x: 0, y: 0.1, z: 0 },
        localRotation: { x: 0, y: 0, z: 0, w: 1 },
      });
    }
  });
  return { joints };
}

describe('a fighter body from a package skeleton', () => {
  it('rebuilds the same rest places and skips the joints the pack does not move', () => {
    const keep = json.joints.map((j) => j.name).filter((n) => n !== 'Root');
    const skeleton = skeletonOf(json);
    expect(skeleton.joints.length).toBe(json.joints.length + 1);
    const built = bodyFromSkeleton(skeleton, keep, 1.78, 'rex');
    expect(built.joints.map((j) => j.name)).toEqual(json.joints.map((j) => j.name));
    expect(built.stature).toBe(1.78);
    const a = new Body(json);
    const b = new Body(built);
    for (let i = 0; i < a.n; i++) {
      expect(b.restWorldPos[i].distanceTo(a.restWorldPos[i])).toBeLessThan(1e-4);
      expect(Math.abs(b.restWorldRot[i].dot(a.restWorldRot[i]))).toBeGreaterThan(1 - 1e-6);
    }
    expect(b.parent[b.j.LeftHand]).toBe(b.j.LeftForeArm);
  });

  it("reads the pack's joint names off its takes", () => {
    const set = { takes: [{ bones: { Hips: [], Head: [] } }, { bones: { Hips: [], LeftHand: [] } }] };
    expect(jointNamesOf(set).sort()).toEqual(['Head', 'Hips', 'LeftHand']);
  });
});
