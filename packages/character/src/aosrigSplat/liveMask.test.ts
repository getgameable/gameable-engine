/** The live bone mask: weights over the whole set, and the order that puts the points left out after the kept ones. */
import { describe, expect, it } from 'vitest';

import { BONE_MASK_EDGE_HARD, liveMaskWeights } from './boneMask.js';
import { RECORD_FLOATS, REC, sortByDepth } from './skinRules.js';

/** Records bound wholly to one joint each, at depths along -z. */
function records(joints: number[]): Float32Array {
  const f = new Float32Array(joints.length * RECORD_FLOATS);
  const u = new Uint32Array(f.buffer);
  joints.forEach((j, i) => {
    const o = i * RECORD_FLOATS;
    f[o + 2] = -(1 + i * 0.1);
    u[o + REC.joints] = j;
    f[o + REC.weights] = 1;
    f[o + REC.color + 3] = 1;
  });
  return f;
}

describe('the live bone mask', () => {
  it('weights every point in place and counts the kept', () => {
    const f = records([0, 1, 1, 2, 0, 1]);
    const weights = new Float32Array([0, 1, 0]); // joint 1 in, 0 and 2 out
    const live = liveMaskWeights(f, 6, weights, BONE_MASK_EDGE_HARD);
    expect([...live.weights]).toEqual([0, 1, 1, 0, 0, 1]);
    expect([...live.keep]).toEqual([0, 1, 1, 0, 0, 1]);
    expect(live.kept).toBe(3);
  });

  it('puts the points left out after the kept ones in the order, the kept ones still far to near', () => {
    const count = 6;
    const centers = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) centers[i * 3 + 2] = -(1 + i * 0.1);
    const identity = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
    const keep = new Uint8Array([0, 1, 1, 0, 0, 1]);
    const bins = 64;
    const order = new Uint32Array(count);
    const scratch = new Uint32Array(count + 2 * (bins + 1));
    const kept = sortByDepth(centers, count, identity, 1, 1.6, bins, order, scratch, 1, keep);
    expect(kept).toBe(3);
    // the kept three first, farthest first; the three left out after them
    expect([...order.subarray(0, 3)]).toEqual([5, 2, 1]);
    expect([...order.subarray(3)].sort()).toEqual([0, 3, 4]);
    // without a mask every point is kept
    expect(sortByDepth(centers, count, identity, 1, 1.6, bins, order, scratch)).toBe(count);
  });
});
