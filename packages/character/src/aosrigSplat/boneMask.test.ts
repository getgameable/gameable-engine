/**
 * The bone mask: the presets on both rig families, a point's share, the compaction and its soft edge.
 */
import { describe, expect, it } from 'vitest';

import { boneMaskWeight, boneMaskWeights, compactByBoneMask, pointShare } from './boneMask.js';
import { RECORD_FLOATS, REC } from './skinRules.js';

const OLD_RIG = [
  'body_world',
  'root',
  'l_upleg',
  'c_spine0',
  'c_spine2',
  'r_clavicle',
  'r_uparm',
  'r_lowarm',
  'r_wrist',
  'r_index1',
  'l_thumb0',
  'c_neck',
  'c_head',
  'r_lowarm_twist1_proc',
];
const NEW_RIG = [
  'Root',
  'Hips',
  'Spine1',
  'Chest',
  'Neck1',
  'Head',
  'Jaw',
  'LeftEye',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'LeftHandIndex1',
  'LeftArmTwist1',
  'LeftLeg',
  'LeftFoot',
  'RightHandPinky3',
];

/**
 * Records for a few points: four joints and weights each, opacity 1.
 *
 * @param points `[joints, weights][]`.
 * @returns The packed records.
 */
function records(points: [number[], number[]][]): Float32Array {
  const f = new Float32Array(points.length * RECORD_FLOATS);
  const u = new Uint32Array(f.buffer);
  points.forEach(([joints, weights], i) => {
    const o = i * RECORD_FLOATS;
    for (let k = 0; k < 4; k++) {
      u[o + REC.joints + k] = joints[k] ?? 0;
      f[o + REC.weights + k] = weights[k] ?? 0;
    }
    f[o + REC.color + 3] = 1;
    f[o] = i; // the centre's x, to tell the points apart after the compaction
  });
  return f;
}

describe('the presets', () => {
  it("keep the arms and hands whole, the clavicle out, nothing else (the older rig's names)", () => {
    const w = boneMaskWeights(OLD_RIG, 'arms and hands');
    const of = (name: string): number => w[OLD_RIG.indexOf(name)];
    expect([
      of('r_uparm'),
      of('r_lowarm'),
      of('r_wrist'),
      of('r_index1'),
      of('l_thumb0'),
      of('r_lowarm_twist1_proc'),
    ]).toEqual([1, 1, 1, 1, 1, 1]);
    // the clavicle is out of the arms preset (a half band there read as smoke from the hero's own eyes)
    expect(of('r_clavicle')).toBe(0);
    expect([
      of('body_world'),
      of('root'),
      of('l_upleg'),
      of('c_spine2'),
      of('c_neck'),
      of('c_head'),
    ]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("keep the arms and hands whole, the clavicle out, nothing else (the standard rig's names)", () => {
    const w = boneMaskWeights(NEW_RIG, 'arms and hands');
    const of = (name: string): number => w[NEW_RIG.indexOf(name)];
    expect([
      of('LeftArm'),
      of('LeftForeArm'),
      of('LeftHand'),
      of('LeftHandIndex1'),
      of('LeftArmTwist1'),
      of('RightHandPinky3'),
    ]).toEqual([1, 1, 1, 1, 1, 1]);
    expect(of('LeftShoulder')).toBe(0);
    expect([
      of('Root'),
      of('Hips'),
      of('Spine1'),
      of('Head'),
      of('LeftLeg'),
      of('LeftFoot'),
    ]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('the upper body keeps the trunk and the head whole and the waist half; all keeps everything; a list keeps its names', () => {
    expect(boneMaskWeight('Spine1', 'upper body')).toBe(1);
    expect(boneMaskWeight('Head', 'upper body')).toBe(1);
    expect(boneMaskWeight('LeftShoulder', 'upper body')).toBe(1);
    expect(boneMaskWeight('Hips', 'upper body')).toBe(0.5);
    expect(boneMaskWeight('LeftLeg', 'upper body')).toBe(0);
    expect(boneMaskWeight('c_head', 'upper body')).toBe(1);
    expect(boneMaskWeight('l_upleg', 'all')).toBe(1);
    expect(boneMaskWeight('LeftFoot', ['LeftFoot'])).toBe(1);
    expect(boneMaskWeight('LeftLeg', ['LeftFoot'])).toBe(0);
  });
});

describe('the compaction (the upper body preset: a soft edge at the waist)', () => {
  const w = boneMaskWeights(NEW_RIG, 'upper body');
  const arm = NEW_RIG.indexOf('LeftForeArm');
  const hips = NEW_RIG.indexOf('Hips');
  const chest = NEW_RIG.indexOf('Chest');
  const leg = NEW_RIG.indexOf('LeftLeg');

  it('keeps the trunk and arm points whole, fades the waist, drops the leg, and compacts the harmonics with them', () => {
    const f = records([
      [
        [arm, 0, 0, 0],
        [1, 0, 0, 0],
      ], // whole
      [
        [arm, hips, chest, 0],
        [0.5, 0.3, 0.2, 0],
      ], // share 0.85: whole
      [
        [hips, leg, 0, 0],
        [0.6, 0.4, 0, 0],
      ], // share 0.3: faded
      [
        [leg, hips, 0, 0],
        [0.9, 0.1, 0, 0],
      ], // share 0.05: gone
      [
        [leg, 0, 0, 0],
        [1, 0, 0, 0],
      ], // gone
    ]);
    const sh = Float32Array.from({ length: 5 * 9 }, (_, i) => i);
    const u = new Uint32Array(f.buffer);
    expect(pointShare(f, u, 0, w)).toBe(1);
    expect(pointShare(f, u, 2 * RECORD_FLOATS, w)).toBeCloseTo(0.3);
    const out = compactByBoneMask(f, sh, 9, 5, w);
    expect(out.count).toBe(3);
    expect([...out.kept]).toEqual([0, 1, 2]);
    expect([out.records[0], out.records[RECORD_FLOATS], out.records[2 * RECORD_FLOATS]]).toEqual([
      0, 1, 2,
    ]);
    const alpha = (i: number): number => out.records[i * RECORD_FLOATS + REC.color + 3];
    expect(alpha(0)).toBe(1);
    expect(alpha(1)).toBe(1);
    expect(alpha(2)).toBeGreaterThan(0);
    expect(alpha(2)).toBeLessThan(0.5);
    // the whole-number lanes survive as bits
    const outU = new Uint32Array(out.records.buffer);
    expect(outU[2 * RECORD_FLOATS + REC.joints]).toBe(hips);
    expect([...out.harmonics.subarray(9, 18)]).toEqual([...sh.subarray(9, 18)]);
    expect(out.harmonics.length).toBe(27);
  });

  it('returns the inputs themselves when every point is kept whole', () => {
    const f = records([
      [
        [arm, 0, 0, 0],
        [1, 0, 0, 0],
      ],
    ]);
    const out = compactByBoneMask(f, new Float32Array(0), 0, 1, w);
    expect(out.records).toBe(f);
    expect(out.count).toBe(1);
  });
});
