import { Quaternion } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { bindPoseAdjust, layPoseAdjust, parsePoseAdjust } from './poseAdjust';

/**
 * A turn about x, as the studio writes one.
 *
 * @param degrees The turn.
 * @returns x y z w.
 */
function aboutX(degrees: number): [number, number, number, number] {
  const half = (degrees * Math.PI) / 360;
  return [Math.sin(half), 0, 0, Math.cos(half)];
}

describe("a character's own pose adjustment", () => {
  it('is absent when the package has none', () => {
    expect(parsePoseAdjust(undefined)).toBeNull();
    expect(parsePoseAdjust(null)).toBeNull();
  });

  it('is read with every turn at unit length, the move kept as written', () => {
    const record = parsePoseAdjust({
      version: 1,
      space: 'parent',
      adjust: { Chest: [0, 0, 0, 2] },
      move: { Hips: [0, 0.01, 0] },
    });
    expect(record?.adjust.Chest).toEqual([0, 0, 0, 1]);
    expect(record?.move?.Hips).toEqual([0, 0.01, 0]);
  });

  it('refuses a record it does not know, by name', () => {
    expect(() => parsePoseAdjust({ version: 2, space: 'parent', adjust: {} })).toThrow(/version 2/);
    expect(() => parsePoseAdjust({ version: 1, space: 'world', adjust: {} })).toThrow(
      /space world/,
    );
    expect(() => parsePoseAdjust({ version: 1, space: 'parent' })).toThrow(/no adjust/);
    expect(() =>
      parsePoseAdjust({ version: 1, space: 'parent', adjust: { Chest: [0, 0, 1] } }),
    ).toThrow(/Chest/);
    expect(() =>
      parsePoseAdjust({ version: 1, space: 'parent', adjust: { Chest: [0, 0, 0, 0] } }),
    ).toThrow(/no length/);
    expect(() =>
      parsePoseAdjust({ version: 1, space: 'parent', adjust: {}, move: { Hips: [1] } }),
    ).toThrow(/Hips/);
  });

  it('binds to a list of joints: the ones it lacks are named, a turn of nothing is not laid', () => {
    const record = parsePoseAdjust({
      version: 1,
      space: 'parent',
      adjust: { Chest: aboutX(-3), Tail: aboutX(5), Head: [0, 0, 0, 1] },
      move: { Hips: [0, 0.02, 0], Chest: [1, 1, 1] },
    });
    if (record === null) throw new Error('no record');
    const bound = bindPoseAdjust(record, ['Hips', 'Chest', 'Head'], 'Hips');
    expect([...bound.turned]).toEqual([0, 1, 0]);
    expect(bound.count).toBe(1);
    expect(bound.missing).toEqual(['Tail']);
    // of the move, the hips' alone
    expect(bound.hipsMove[0]).toBe(0);
    expect(bound.hipsMove[1]).toBeCloseTo(0.02, 6);
    expect(bound.hipsMove[2]).toBe(0);
  });

  it('lays the turn before the joint’s own rotation, as the studio does', () => {
    const turn = aboutX(-3);
    const record = parsePoseAdjust({ version: 1, space: 'parent', adjust: { Chest: turn } });
    if (record === null) throw new Error('no record');
    const bound = bindPoseAdjust(record, ['Hips', 'Chest']);
    // a pose as a take has it
    const own = new Quaternion(0.1, 0.25, -0.05, 0.96).normalize();
    const pose = new Float32Array([0.2, 0, 0, 0.98, own.x, own.y, own.z, own.w]);
    const hipsBefore = [...pose.subarray(0, 4)];
    layPoseAdjust(bound, 0, pose, 0);
    layPoseAdjust(bound, 1, pose, 4);
    // the hips, which the record does not name: the same numbers to the last digit
    expect([...pose.subarray(0, 4)]).toEqual(hipsBefore);
    // the chest: three.js's own premultiply
    const want = own.clone().premultiply(new Quaternion(turn[0], turn[1], turn[2], turn[3]));
    expect(pose[4]).toBeCloseTo(want.x, 6);
    expect(pose[5]).toBeCloseTo(want.y, 6);
    expect(pose[6]).toBeCloseTo(want.z, 6);
    expect(pose[7]).toBeCloseTo(want.w, 6);
    // and it is turned by exactly the record: 3 degrees from the take's own
    const off = (2 * Math.acos(Math.min(1, Math.abs(want.dot(own)))) * 180) / Math.PI;
    expect(off).toBeCloseTo(3, 3);
  });
});
