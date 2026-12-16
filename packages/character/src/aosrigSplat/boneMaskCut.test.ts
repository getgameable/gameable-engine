/**
 * The arms preset's hard edge and the cut along the upper arm: no ramp, the clavicle out, the upper arm kept from
 * its mid-length down.
 */
import { describe, expect, it } from 'vitest';

import {
  boneMaskEdgeFor,
  boneMaskWeights,
  compactByBoneMask,
  cutLeavesOut,
  upperArmCuts,
} from './boneMask.js';
import { RECORD_FLOATS, REC } from './skinRules.js';

const RIG = [
  'Hips',
  'Spine2',
  'LeftShoulder',
  'LeftArm',
  'LeftArmTwist1',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftLeg',
];
const at = (name: string): number => RIG.indexOf(name);
// rest places: the left shoulder joint at x = 0.2, the elbow at x = 0.5, the hand at 0.75; the right side mirrored
const PLACES = new Float32Array(RIG.length * 3);
const place = (name: string, x: number, y = 1.4, z = 0): void => {
  PLACES.set([x, y, z], at(name) * 3);
};
place('Hips', 0, 1, 0);
place('Spine2', 0, 1.3, 0);
place('LeftShoulder', 0.1);
place('LeftArm', 0.2);
place('LeftArmTwist1', 0.3);
place('LeftForeArm', 0.5);
place('LeftHand', 0.75);
place('RightShoulder', -0.1);
place('RightArm', -0.2);
place('RightForeArm', -0.5);
place('RightHand', -0.75);
place('LeftLeg', 0.1, 0.9, 0);

/**
 * One point: its rest centre, its dominant joint and weight, with the rest of the weight on `other`.
 *
 * @param rows `[x, joint, weight, other]` per point.
 * @returns The records.
 */
function records(rows: [number, string, number, string][]): Float32Array {
  const f = new Float32Array(rows.length * RECORD_FLOATS);
  const u = new Uint32Array(f.buffer);
  rows.forEach(([x, joint, w, other], i) => {
    const o = i * RECORD_FLOATS;
    f[o] = x;
    f[o + 1] = 1.4;
    u[o + REC.joints] = at(joint);
    f[o + REC.weights] = w;
    u[o + REC.joints + 1] = at(other);
    f[o + REC.weights + 1] = 1 - w;
    f[o + REC.color + 3] = 1;
  });
  return f;
}

describe('the upper-arm cuts', () => {
  it('finds each side and its chain', () => {
    const cuts = upperArmCuts(RIG);
    expect(cuts).toHaveLength(2);
    expect(cuts[0].from).toBe(at('LeftArm'));
    expect(cuts[0].to).toBe(at('LeftForeArm'));
    expect([...cuts[0].members].sort()).toEqual(
      [at('LeftShoulder'), at('LeftArm'), at('LeftArmTwist1')].sort(),
    );
    expect(cuts[1].from).toBe(at('RightArm'));
    expect(upperArmCuts(['l_uparm', 'l_lowarm', 'l_clavicle', 'l_uparm_twist1_proc'])).toHaveLength(
      1,
    );
    expect(upperArmCuts(['Hips'])).toHaveLength(0);
  });

  it('leaves out an upper-arm point before the mid-length and keeps one past it; a forearm point is never cut', () => {
    const f = records([
      [0.25, 'LeftArm', 1, 'LeftArm'], // t = 0.17: out
      [0.4, 'LeftArm', 1, 'LeftArm'], // t = 0.67: kept
      [0.3, 'LeftArmTwist1', 1, 'LeftArmTwist1'], // a twist at t = 0.33: out
      [0.6, 'LeftForeArm', 1, 'LeftForeArm'], // forearm: never cut
      [-0.25, 'RightArm', 1, 'RightArm'], // the right side, t = 0.17: out
    ]);
    const u = new Uint32Array(f.buffer);
    const cuts = upperArmCuts(RIG);
    expect([0, 1, 2, 3, 4].map((i) => cutLeavesOut(f, u, i * RECORD_FLOATS, cuts, PLACES))).toEqual(
      [true, false, true, false, true],
    );
  });
});

describe('the arms preset', () => {
  it('is hard: no ramp, the clavicle out, the upper arm from its mid-length down', () => {
    const w = boneMaskWeights(RIG, 'arms and hands');
    expect(w[at('LeftShoulder')]).toBe(0);
    expect(w[at('LeftArm')]).toBe(1);
    const edge = boneMaskEdgeFor('arms and hands');
    expect(edge.fullAbove).toBe(edge.keepBelow);
    const f = records([
      [0.6, 'LeftForeArm', 1, 'LeftForeArm'], // whole
      [0.45, 'LeftArm', 0.55, 'Spine2'], // share 0.55 past the cut: kept whole (no ramp)
      [0.45, 'LeftArm', 0.45, 'Spine2'], // share 0.45: out
      [0.22, 'LeftArm', 1, 'LeftArm'], // before the mid-length: out
      [0.12, 'LeftShoulder', 1, 'LeftShoulder'], // the clavicle: out
    ]);
    const out = compactByBoneMask(f, new Float32Array(0), 0, 5, w, edge, upperArmCuts(RIG), PLACES);
    expect([...out.kept]).toEqual([0, 1]);
    expect(out.records[REC.color + 3]).toBe(1);
    expect(out.records[RECORD_FLOATS + REC.color + 3]).toBe(1);
  });

  it('keeps the soft edge for the upper body', () => {
    const edge = boneMaskEdgeFor('upper body');
    expect(edge.fullAbove).toBeGreaterThan(edge.keepBelow);
  });
});
