/**
 * A character in a sink it shares with others draws in the sink's frame, not its rig's: its skin is
 * carried there each frame, so its points land where its rig stands. Left in the rig's frame, every
 * character in the cloud would be drawn at the cloud's origin.
 */
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { carrySkin } from './runtime.js';

/**
 * One joint's skin.
 *
 * @param turn Degrees about y.
 * @param at Where it is moved to.
 * @returns The matrix.
 */
function joint(turn: number, at: [number, number, number]): Matrix4 {
  return new Matrix4().compose(
    new Vector3(...at),
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (turn * Math.PI) / 180),
    new Vector3(1, 1, 1),
  );
}

describe('carrySkin', () => {
  it('leaves the skin as it is when the rig stands at the frame', () => {
    const matrices = new Float32Array(32);
    joint(30, [0, 1, 0.2]).toArray(matrices, 0);
    joint(-10, [0.1, 1.5, 0]).toArray(matrices, 16);
    const before = matrices.slice();
    carrySkin(matrices, 2, new Matrix4());
    for (let i = 0; i < 32; i++) expect(matrices[i]).toBeCloseTo(before[i], 6);
  });

  it('puts a joint where the rig stands in the frame', () => {
    // the rig 2 m along x in the cloud's frame, turned a quarter round
    const place = joint(90, [2, 0, 0]);
    const matrices = new Float32Array(16);
    joint(0, [0, 1, 0.5]).toArray(matrices, 0);
    carrySkin(matrices, 1, place);
    const at = new Vector3().setFromMatrixPosition(new Matrix4().fromArray(matrices, 0));
    // (0, 1, 0.5) turned a quarter round y is (0.5, 1, 0), then moved 2 m along x
    expect(at.x).toBeCloseTo(2.5, 6);
    expect(at.y).toBeCloseTo(1, 6);
    expect(at.z).toBeCloseTo(0, 6);
  });

  it('keeps two characters in one cloud apart by where each rig stands', () => {
    const skin = joint(0, [0, 1, 0]);
    const a = new Float32Array(16),
      b = new Float32Array(16);
    skin.toArray(a, 0);
    skin.toArray(b, 0);
    carrySkin(a, 1, joint(0, [-0.6, 0, 0]));
    carrySkin(b, 1, joint(180, [0.6, 0, 0]));
    const pa = new Vector3().setFromMatrixPosition(new Matrix4().fromArray(a, 0));
    const pb = new Vector3().setFromMatrixPosition(new Matrix4().fromArray(b, 0));
    expect(pb.x - pa.x).toBeCloseTo(1.2, 6);
  });
});
