import { Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  GestureArms,
  SOMA_GESTURE_JOINTS,
  readGestureClips,
  sampleGestureTurn,
} from './gestureClips';

/** A rig of the gesture joints alone, each at a rest turn of its own. */
function rig(): Object3D {
  const root = new Object3D();
  let parent: Object3D = root;
  let k = 0;
  for (const name of [
    ...SOMA_GESTURE_JOINTS.trunk,
    ...SOMA_GESTURE_JOINTS.left,
    ...SOMA_GESTURE_JOINTS.right,
  ]) {
    const bone = new Object3D();
    bone.name = name;
    bone.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.1 * (k++ % 3));
    parent.add(bone);
    parent = name === 'Head' || name === 'LeftHand' ? root : bone;
  }
  return root;
}

/** A clip whose arms open bent and turn a little more each frame; the head turns too. */
function clip(frames = 30): { fps: number; frames: number; bones: Record<string, number[]> } {
  const bones: Record<string, number[]> = {};
  const q = new Quaternion();
  for (const name of ['Head', 'LeftArm', 'LeftForeArm', 'RightArm']) {
    const v: number[] = [];
    for (let f = 0; f < frames; f++) {
      q.setFromAxisAngle(new Vector3(0, 0, 1), (name === 'Head' ? 0 : 0.8) + 0.01 * f);
      v.push(q.x, q.y, q.z, q.w);
    }
    bones[name] = v;
  }
  return { fps: 30, frames, bones };
}

describe('the talking clips on a rig', () => {
  it('reads a clip as turns away from its first frame, the first frame kept', () => {
    const clips = readGestureClips({ talking_a: clip() });
    const c = clips.talking_a;
    if (c === undefined) throw new Error('the clip was not read');
    expect(c.seconds).toBeCloseTo(29 / 30);
    expect(Object.keys(c.turns).sort()).toEqual(['Head', 'LeftArm', 'LeftForeArm', 'RightArm']);
    const out = new Quaternion();
    sampleGestureTurn(c, 'LeftArm', 0, out);
    expect(out.w).toBeCloseTo(1, 5);
    sampleGestureTurn(c, 'LeftArm', 10 / 30, out);
    expect(2 * Math.acos(Math.min(1, out.w))).toBeCloseTo(0.1, 3);
    expect(c.firsts.LeftArm?.[3]).toBeCloseTo(Math.cos(0.4), 5);
    sampleGestureTurn(c, 'Spine1', 0.2, out);
    expect(out.w).toBe(1);
  });

  it("lays the arms with the clip's posture at the gesture's amount, one hand or both; the trunk the motion alone", () => {
    const root = rig();
    const arms = new GestureArms(root, SOMA_GESTURE_JOINTS);
    arms.setClips(readGestureClips({ talking_a: clip() }));
    const rest = (name: string): Quaternion => root.getObjectByName(name)!.quaternion.clone();
    const leftRest = rest('LeftArm');
    const rightRest = rest('RightArm');
    const headRest = rest('Head');
    arms.lay(
      { amount: 1, clip: 'talking_a', time: 0, sides: { l: 1, r: 0.2 }, energy: 0.4, head: 1 },
      1,
    );
    expect(arms.last).toBe(1);
    // The left arm holds the clip's opening posture (rest -> first frame) at full amount: it turned by the clip's
    // opening angle (0.8 rad about z, laid after its own rest turn about x: a hair over 0.8 as one angle).
    const left = root.getObjectByName('LeftArm')!.quaternion;
    expect(2 * Math.acos(Math.min(1, Math.abs(left.dot(leftRest))))).toBeCloseTo(0.8, 1);
    // The right arm only a fifth of the way.
    const right = root.getObjectByName('RightArm')!.quaternion;
    expect(2 * Math.acos(Math.min(1, Math.abs(right.dot(rightRest))))).toBeLessThan(0.25);
    // The head: the clip's motion from its first frame at frame 0 is nothing, so it stays as it was.
    expect(root.getObjectByName('Head')!.quaternion.angleTo(headRest)).toBeLessThan(1e-6);
    // No gesture, or a body taken by a clip (gate 0): nothing laid.
    root.getObjectByName('LeftArm')!.quaternion.copy(leftRest);
    arms.lay(null, 1);
    expect(arms.last).toBe(0);
    arms.lay(
      { amount: 1, clip: 'talking_a', time: 0, sides: { l: 1, r: 1 }, energy: 0.4, head: 1 },
      0,
    );
    expect(arms.last).toBe(0);
    expect(root.getObjectByName('LeftArm')!.quaternion.angleTo(leftRest)).toBeLessThan(1e-6);
    // A clip not loaded: nothing.
    arms.lay(
      { amount: 1, clip: 'talking_z', time: 0, sides: { l: 1, r: 1 }, energy: 0.4, head: 1 },
      1,
    );
    expect(arms.last).toBe(0);
  });
});
