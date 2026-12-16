import { describe, expect, it } from 'vitest';

import { restPointsOf } from './runtime.js';

describe('restPointsOf', () => {
  it("takes each point's centre and the joint that carries most of it", () => {
    const records = new Float32Array(44 * 2);
    const joints = new Uint32Array(records.buffer);
    // point 0: at (1, 2, 3), joints 5 6 7 8 weighted 0.1 0.6 0.2 0.1
    records.set([1, 2, 3], 0);
    joints.set([5, 6, 7, 8], 16);
    records.set([0.1, 0.6, 0.2, 0.1], 20);
    // point 1: at (-1, 0.5, 0), joints 9 10 11 12, the first weighs most
    records.set([-1, 0.5, 0], 44);
    joints.set([9, 10, 11, 12], 44 + 16);
    records.set([0.7, 0.1, 0.1, 0.1], 44 + 20);
    expect(Array.from(restPointsOf(records, 2))).toEqual([1, 2, 3, 6, -1, 0.5, 0, 9]);
  });
});
