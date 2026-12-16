import {
  AnimationClip,
  Bone,
  Object3D,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
} from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createAnimator } from '../Animator';
import { ARKIT_COUNT } from '../face/arkitNames';
import type { LocomotionIndex } from '../locomotion';
import type { CharacterState } from '../state/characterState';
import { createWeightFader } from './fadeWeights';

describe('the weight fader', () => {
  it('applies the first set at once and fades every change after it', () => {
    const fader = createWeightFader(0.4);
    const first = fader.step(new Map([['idle', 1]]), 1 / 60);
    expect(first.get('idle')).toBe(1);
    // Halfway through the fade: the two sum to 1.
    const mid = fader.step(new Map([['wave', 1]]), 0.2);
    expect(mid.get('idle')).toBeCloseTo(0.5);
    expect(mid.get('wave')).toBeCloseTo(0.5);
    const end = fader.step(new Map([['wave', 1]]), 0.2);
    expect(end.get('wave')).toBe(1);
    expect(end.has('idle')).toBe(false);
  });

  it('keeps a clip on its way out until it reaches nothing, then drops it', () => {
    const fader = createWeightFader(0.5);
    fader.step(new Map([['idle', 1]]), 0);
    const empty = new Map<string, number>();
    expect(fader.step(empty, 0.25).get('idle')).toBeCloseTo(0.5);
    expect(fader.step(empty, 0.25).size).toBe(0);
    // From nothing again: at once, no fade from the rest pose.
    expect(fader.step(new Map([['walk', 1]]), 0.01).get('walk')).toBe(1);
  });

  it('fades a weight asked for as 0 the same as one left out', () => {
    const fader = createWeightFader(1);
    fader.step(new Map([['a', 1]]), 0);
    const out = fader.step(
      new Map([
        ['a', 0],
        ['b', 1],
      ]),
      0.25,
    );
    expect(out.get('a')).toBeCloseTo(0.75);
    expect(out.get('b')).toBeCloseTo(0.25);
  });

  it('applies at once with no fade, and takes a new length from the next step', () => {
    const fader = createWeightFader(0);
    fader.step(new Map([['a', 1]]), 0);
    expect(fader.step(new Map([['b', 1]]), 0.01).get('b')).toBe(1);
    fader.seconds = 1;
    const out = fader.step(new Map([['a', 1]]), 0.5);
    expect(out.get('a')).toBeCloseTo(0.5);
    expect(out.get('b')).toBeCloseTo(0.5);
  });
});

/**
 * The three-bone test rig: pelvis -> spine_01 -> head under a skinned mesh.
 *
 * @returns The rig root and its bones.
 */
function makeRig(): { root: Object3D; bones: Bone[] } {
  const root = new Object3D();
  const bones: Bone[] = [];
  let parent: Object3D = root;
  for (const name of ['pelvis', 'spine_01', 'head']) {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(0, 0.5, 0);
    parent.add(bone);
    bones.push(bone);
    parent = bone;
  }
  const mesh = new SkinnedMesh();
  root.add(mesh);
  mesh.bind(new Skeleton(bones));
  root.updateMatrixWorld(true);
  return { root, bones };
}

/**
 * A looping clip holding spine_01 turned `angle` about Y.
 *
 * @param name The clip's name.
 * @param angle Radians.
 * @param duration Seconds.
 *
 * @returns The clip.
 */
function spineClip(name: string, angle: number, duration = 1): AnimationClip {
  const s = Math.sin(angle / 2);
  const c = Math.cos(angle / 2);
  return new AnimationClip(name, duration, [
    new QuaternionKeyframeTrack('spine_01.quaternion', [0, duration], [0, s, 0, c, 0, s, 0, c]),
  ]);
}

const LOCOMOTION: LocomotionIndex = {
  clips: [
    { name: 'idle', file: 'idle.glb', loop: true, speed: 0 },
    { name: 'walk', file: 'walk.glb', loop: true, speed: 2 },
  ],
};

/**
 * The spine's yaw, read off the rig after an update.
 *
 * @param bones The rig's bones.
 *
 * @returns Radians about Y.
 */
function spineYaw(bones: Bone[]): number {
  const q = bones[1].quaternion;
  return 2 * Math.atan2(q.y, q.w);
}

/**
 * A minimal state.
 *
 * @param patch Fields to override.
 *
 * @returns The state.
 */
function state(patch: Partial<CharacterState> = {}): CharacterState {
  return { velocity: [0, 0, 0], grounded: true, lookAt: null, ...patch };
}

describe("the animator's manners", () => {
  it('fades between explicit clips over the fade, the two summing to 1', () => {
    const { root, bones } = makeRig();
    const animator = createAnimator({
      root,
      expressionSpace: { kind: 'arkit52', dim: ARKIT_COUNT },
      blink: false,
      fade: 0.4,
    });
    animator.addClip('idle', spineClip('idle', 0));
    animator.addClip('wave', spineClip('wave', 1));
    const s = state({ clips: [{ name: 'idle', weight: 1 }] });
    animator.setState(s);
    animator.update(1 / 60);
    expect(spineYaw(bones)).toBeCloseTo(0, 4);
    s.clips = [{ name: 'wave', weight: 1 }];
    animator.update(0.2);
    // Halfway: the spine is halfway round, the rest pose nowhere in it.
    expect(spineYaw(bones)).toBeCloseTo(0.5, 2);
    animator.update(0.2);
    expect(spineYaw(bones)).toBeCloseTo(1, 3);
  });

  it('can be told the fade, and told to snap', () => {
    const { root, bones } = makeRig();
    const animator = createAnimator({
      root,
      expressionSpace: { kind: 'arkit52', dim: ARKIT_COUNT },
      blink: false,
      fade: false,
    });
    animator.addClip('idle', spineClip('idle', 0));
    animator.addClip('wave', spineClip('wave', 1));
    const s = state({ clips: [{ name: 'idle', weight: 1 }] });
    animator.setState(s);
    animator.update(1 / 60);
    s.clips = [{ name: 'wave', weight: 1 }];
    animator.update(1 / 60);
    expect(spineYaw(bones)).toBeCloseTo(1, 3);
    animator.fadeSeconds = 1;
    s.clips = [{ name: 'idle', weight: 1 }];
    animator.update(0.5);
    expect(spineYaw(bones)).toBeCloseTo(0.5, 2);
  });

  it('keeps the walk blend under the explicit clips, and gives it back after them', () => {
    const { root, bones } = makeRig();
    const animator = createAnimator({
      root,
      expressionSpace: { kind: 'arkit52', dim: ARKIT_COUNT },
      blink: false,
      locomotion: LOCOMOTION,
      fade: 0.4,
    });
    animator.addClip('idle', spineClip('idle', 0));
    animator.addClip('walk', spineClip('walk', 0.5));
    animator.addClip('wave', spineClip('wave', 1));
    // Walking at full speed: the walk blend alone.
    const s = state({ velocity: [2, 0, 0] });
    animator.setState(s);
    animator.update(1 / 60);
    expect(spineYaw(bones)).toBeCloseTo(0.5, 3);
    // A wave sent while walking: the first explicit set applies at once.
    s.clips = [{ name: 'wave', weight: 1 }];
    animator.update(1 / 60);
    expect(spineYaw(bones)).toBeCloseTo(1, 3);
    // The wave taken back: it fades out and the walk fills what it leaves.
    s.clips = [];
    animator.update(0.2);
    expect(spineYaw(bones)).toBeCloseTo(0.75, 2);
    animator.update(0.3);
    expect(spineYaw(bones)).toBeCloseTo(0.5, 3);
    // Stopping: the blend still answers the speed after explicit clips were sent.
    s.velocity = [0, 0, 0];
    animator.update(1 / 60);
    expect(spineYaw(bones)).toBeCloseTo(0, 3);
  });

  it('plays a clip at the rate the guest asks', () => {
    const { root, bones } = makeRig();
    const animator = createAnimator({
      root,
      expressionSpace: { kind: 'arkit52', dim: ARKIT_COUNT },
      blink: false,
    });
    // A clip that turns the spine from 0 to 1 rad over its second.
    animator.addClip(
      'turn',
      new AnimationClip('turn', 1, [
        new QuaternionKeyframeTrack(
          'spine_01.quaternion',
          [0, 1],
          [0, 0, 0, 1, 0, Math.sin(0.5), 0, Math.cos(0.5)],
        ),
      ]),
      { loop: false },
    );
    animator.setState(state({ clips: [{ name: 'turn', weight: 1, speed: 2 }] }));
    animator.update(0.25);
    // At twice the rate a quarter second is half the clip.
    expect(spineYaw(bones)).toBeCloseTo(0.5, 2);
  });

  it('tells the game when a clip ends, and when a looping one comes round', () => {
    const { root } = makeRig();
    const animator = createAnimator({
      root,
      expressionSpace: { kind: 'arkit52', dim: ARKIT_COUNT },
      blink: false,
      fade: false,
    });
    animator.addClip('jump', spineClip('jump', 0.2, 0.5), { loop: false });
    animator.addClip('idle', spineClip('idle', 0, 1));
    const heard: string[] = [];
    const off = animator.onClipEnd((name, kind, time) => {
      heard.push(`${name}:${kind}@${time.toFixed(2)}`);
    });
    animator.setState(state({ clips: [{ name: 'jump', weight: 1 }] }));
    animator.update(0.3);
    expect(heard).toEqual([]);
    animator.update(0.3);
    expect(heard).toEqual(['jump:ended@0.50']);
    animator.setState(state({ clips: [{ name: 'idle', weight: 1 }] }));
    animator.update(0.6);
    animator.update(0.6);
    expect(heard[1]).toMatch(/^idle:loop@/);
    off();
    animator.update(1.2);
    expect(heard).toHaveLength(2);
  });
});
