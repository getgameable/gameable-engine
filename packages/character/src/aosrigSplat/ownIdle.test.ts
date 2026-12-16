import { readFileSync } from 'node:fs';
import { AnimationMixer, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { legJointsOf, ownIdleClip } from './ownIdle.js';
import {
  createSomaRig,
  parseSomaClips,
  parseSomaSkeleton,
  somaAnimationClip,
  type SomaClip,
  type SomaSkeleton,
} from './soma.js';

const folder = new URL('../../test/fixtures/aosrig-splat-soma/', import.meta.url);
const json = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(name, folder), 'utf8')) as unknown;

/**
 * How far two rotations are apart, as the largest component difference (q and -q alike):
 * `angleTo` near zero is all rounding once the track's values are float32.
 *
 * @param a One rotation.
 * @param b The other.
 * @returns The largest difference of a component.
 */
function apart(a: Quaternion, b: Quaternion): number {
  const s = a.dot(b) < 0 ? -1 : 1;
  return Math.max(
    Math.abs(a.x - s * b.x),
    Math.abs(a.y - s * b.y),
    Math.abs(a.z - s * b.z),
    Math.abs(a.w - s * b.w),
  );
}

/**
 * The fixture's skeleton (Tala's) and its one clip, standing in for a package's idle.
 *
 * @returns The skeleton and the clip.
 */
function fixture(): { skeleton: SomaSkeleton; idle: SomaClip } {
  const expected = json('expected.json') as { names: string[] };
  const skeleton = parseSomaSkeleton(json('skeleton.json'), expected.names);
  const { clips } = parseSomaClips(json('clips.json'), skeleton);
  return { skeleton, idle: { ...clips[0], name: 'idle', speed: 0, locomotion: true } };
}

describe('legJointsOf', () => {
  it('finds the legs below the Hips and nothing up the spine or down the arms', () => {
    const { skeleton } = fixture();
    const legs = legJointsOf(skeleton);
    const named = skeleton.names.filter((_, i) => legs[i]);
    expect(named).toContain('LeftLeg');
    expect(named).toContain('RightFoot');
    expect(named).toContain('LeftToeEnd');
    expect(named).toContain('LeftShinTwist2');
    expect(named).not.toContain('Hips');
    expect(named).not.toContain('Spine1');
    expect(named).not.toContain('LeftArm');
    expect(named).not.toContain('Head');
  });
});

describe('ownIdleClip', () => {
  it("stands the Hips at the rest's own height, where the package's idle as made sinks them", () => {
    const { skeleton, idle } = fixture();
    const rest = skeleton.joints[skeleton.hips].localPosition;
    const own = ownIdleClip(idle, skeleton);
    const made = somaAnimationClip(idle, skeleton);
    const track = (clip: typeof own): Float32Array =>
      clip.tracks.find((t) => t.name === 'Hips.position')?.values as Float32Array;
    const hips = track(own);
    for (let k = 0; k < 3; k++) expect(hips[k]).toBeCloseTo(rest[k], 6);
    // The clip as made: the neutral body's hips over this character's ground offset, lower.
    expect(track(made)[1]).toBeLessThan(rest[1] - 0.02);
  });

  it('opens in the captured stance exactly and lays the idle as its change from its first frame', () => {
    const { skeleton, idle } = fixture();
    const own = ownIdleClip(idle, skeleton);
    const { root, bones } = createSomaRig(skeleton);
    const mixer = new AnimationMixer(root);
    mixer.clipAction(own).play();
    mixer.setTime(0);
    for (let j = 0; j < skeleton.joints.length; j++) {
      if (skeleton.joints[j].baseLocalRotation !== null) continue;
      const r = skeleton.joints[j].localRotation;
      const rest = new Quaternion(r[0], r[1], r[2], r[3]);
      expect(apart(bones[j].quaternion, rest)).toBeLessThan(1e-6);
    }
    // At a later frame an upper joint has moved by the idle's change; the legs have not.
    // A middle frame: a looping clip at its very end is back at its start.
    const mid = Math.floor(idle.frames / 2);
    mixer.setTime(mid / idle.fps);
    const legs = legJointsOf(skeleton);
    let upperMoved = 0;
    for (let j = 0; j < skeleton.joints.length; j++) {
      if (skeleton.joints[j].baseLocalRotation !== null) continue;
      const r = skeleton.joints[j].localRotation;
      const rest = new Quaternion(r[0], r[1], r[2], r[3]);
      const off = apart(bones[j].quaternion, rest);
      if (legs[j] || j === skeleton.hips) expect(off).toBeLessThan(1e-6);
      else upperMoved = Math.max(upperMoved, off);
      const track = idle.bones.get(skeleton.names[j]);
      if (track !== undefined && !legs[j] && j !== skeleton.hips) {
        const o = mid * 4;
        const first = new Quaternion(track[0], track[1], track[2], track[3]).invert();
        const frame = new Quaternion(track[o], track[o + 1], track[o + 2], track[o + 3]);
        const want = rest.clone().multiply(first).multiply(frame);
        expect(apart(bones[j].quaternion, want)).toBeLessThan(1e-5);
      }
    }
    // The fixture's three frames move little; the point is that they move the upper body at all.
    expect(upperMoved).toBeGreaterThan(1e-3);
    // The feet stayed where the stance puts them.
    root.updateMatrixWorld(true);
    const foot = bones[skeleton.names.indexOf('LeftFoot')].getWorldPosition(new Vector3());
    const restFoot = new Vector3();
    mixer.setTime(0);
    root.updateMatrixWorld(true);
    bones[skeleton.names.indexOf('LeftFoot')].getWorldPosition(restFoot);
    expect(foot.distanceTo(restFoot)).toBeLessThan(1e-5);
  });

  it("keeps the idle's name, loop, speed and place in the walk blend", () => {
    const { skeleton, idle } = fixture();
    const own = ownIdleClip(idle, skeleton);
    expect(own.name).toBe('idle');
    expect(own.duration).toBeCloseTo((idle.frames - 1) / idle.fps, 6);
    expect(own.userData).toEqual({
      aos: { loop: idle.loop, speed: 0, locomotion: true, gait: null, travel: 0 },
    });
  });
});
