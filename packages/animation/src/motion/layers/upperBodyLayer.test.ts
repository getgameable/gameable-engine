import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it, vi } from 'vitest';

import { buildMotionTable, parseMotionSet, type MotionTakeSource } from '../motionData';
import { parsePoseAdjust, type PoseAdjustRecord } from '../poseAdjust';
import {
  createUpperBodyLayer,
  SOMA_UPPER_BODY_MASKS,
  type UpperBodyLayer,
  type UpperBodyPlay,
} from './upperBodyLayer';

const FPS = 30;
const DT = 1 / 60;
const BLEND = 0.3;
const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);

/** The joints the test set moves: the pelvis and legs (the table needs them), a spine, a head, two arms. */
const JOINTS = [
  'Hips',
  'LeftLeg',
  'LeftShin',
  'LeftFoot',
  'RightLeg',
  'RightShin',
  'RightFoot',
  'Spine1',
  'Spine2',
  'Chest',
  'Neck1',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
];

/**
 * A small character at rest: a pelvis on two legs, a spine, a neck and head, two arms held
 * out sideways, one finger joint on the left hand (a joint the set does not move).
 *
 * @returns The rig root and its bones by name.
 */
function rig(): { root: Object3D; bones: Map<string, Bone> } {
  const root = new Object3D();
  const bones = new Map<string, Bone>();
  const make = (name: string, parent: Object3D, x: number, y: number, z: number): Bone => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    parent.add(b);
    bones.set(name, b);
    return b;
  };
  const hips = make('Hips', root, 0, 0.9, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -0.42, 0);
    const foot = make(`${side}Foot`, shin, 0, -0.42, 0);
    make(`${side}ToeBase`, foot, 0, -0.04, 0.12);
  }
  const spine1 = make('Spine1', hips, 0, 0.1, 0);
  const spine2 = make('Spine2', spine1, 0, 0.12, 0);
  const chest = make('Chest', spine2, 0, 0.12, 0);
  const neck = make('Neck1', chest, 0, 0.2, 0);
  make('Head', neck, 0, 0.1, 0);
  for (const [side, x] of [
    ['Left', 1],
    ['Right', -1],
  ] as const) {
    const shoulder = make(`${side}Shoulder`, chest, 0.05 * x, 0.15, 0);
    const arm = make(`${side}Arm`, shoulder, 0.12 * x, 0, 0);
    const forearm = make(`${side}ForeArm`, arm, 0.28 * x, 0, 0);
    const hand = make(`${side}Hand`, forearm, 0.26 * x, 0, 0);
    if (side === 'Left') make('LeftHandIndex1', hand, 0.08, 0, 0);
  }
  return { root, bones };
}

/** A pose: each joint it names turned about an axis by so many degrees; the rest at rest. */
type Pose = Record<string, readonly [Vector3, number]>;

/** The pose the `raise` and `short` takes hold. */
const RAISED: Pose = {
  LeftArm: [Z, 60],
  LeftForeArm: [Y, -30],
  RightArm: [Z, -60],
  Spine1: [Y, 20],
  Head: [X, 10],
};

/**
 * A take: a standing body, the upper body posed by `pose` at each moment.
 *
 * @param name The take's name.
 * @param seconds How long.
 * @param pose The pose at a time into the take.
 * @returns The take, as a file states it.
 */
function take(name: string, seconds: number, pose: (t: number) => Pose): MotionTakeSource {
  const frames = Math.round(seconds * FPS) + 1;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  for (let f = 0; f < frames; f++) {
    const at = pose(f / FPS);
    root.push(0, 0.9, 0);
    for (const joint of JOINTS) {
      if (joint in at) q.setFromAxisAngle(at[joint][0], at[joint][1] * DEG);
      else q.identity();
      bones[joint].push(q.x, q.y, q.z, q.w);
    }
  }
  return { name, fps: FPS, frames, bones, root };
}

const file = (): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'actions',
  takes: [
    take('raise', 3, () => RAISED),
    take('short', 0.5, () => RAISED),
    // the left arm lifts 30 degrees a second for 3 seconds
    take('sweep', 3, (t) => ({ LeftArm: [Z, 30 * t] })),
  ],
});

interface Stage {
  bones: Map<string, Bone>;
  layer: UpperBodyLayer;
  /** The bone of a name. */
  bone: (name: string) => Bone;
  /** The movement underneath at a time: what the "mixer" writes before the layer. */
  under: Map<string, (t: number) => readonly [Vector3, number]>;
  /** One frame: the layer's restore, the mixer, the layer's update. */
  frame: () => void;
  /** Frames until so many seconds have passed. */
  run: (seconds: number) => void;
  /** The time the last frame showed (what the mixer posed it at), seconds. */
  shown: () => number;
}

/**
 * A rig under an upper-body layer, with a stand-in for the mixer.
 *
 * @param on Whether the layer is switched on.
 * @param poseAdjust The character's own pose adjustment, when it has one.
 * @returns The stage.
 */
function stage(on = true, poseAdjust?: PoseAdjustRecord): Stage {
  const { root, bones } = rig();
  const table = buildMotionTable(parseMotionSet(file()), root);
  const layer = createUpperBodyLayer({
    root,
    table,
    blendSeconds: BLEND,
    masks: { 'left-forearm': ['LeftForeArm', 'LeftHand'] },
    ...(poseAdjust ? { poseAdjust } : {}),
  });
  layer.on = on;
  const under = new Map<string, (t: number) => readonly [Vector3, number]>();
  let t = 0;
  let shown = 0;
  const bone = (name: string): Bone => bones.get(name) as Bone;
  const frame = (): void => {
    layer.restore();
    for (const [name, b] of bones) {
      const moved = under.get(name);
      if (moved === undefined) b.quaternion.identity();
      else b.quaternion.setFromAxisAngle(moved(t)[0], moved(t)[1] * DEG);
    }
    layer.update(DT);
    shown = t;
    t += DT;
  };
  const run = (seconds: number): void => {
    const until = t + seconds - 1e-9;
    while (t < until) frame();
  };
  return { bones, layer, bone, under, frame, run, shown: () => shown };
}

/**
 * The angle of a rotation about Z, degrees.
 *
 * @param q The rotation.
 * @returns Its angle.
 */
function aboutZ(q: Quaternion): number {
  return (2 * Math.atan2(q.z, q.w)) / DEG;
}

const turned = (axis: Vector3, degrees: number): Quaternion =>
  new Quaternion().setFromAxisAngle(axis, degrees * DEG);

describe('SOMA_UPPER_BODY_MASKS', () => {
  it('names the joints of each mask, and never the pelvis or a leg', () => {
    expect(SOMA_UPPER_BODY_MASKS.head).toEqual(['Neck1', 'Neck2', 'Head']);
    expect(SOMA_UPPER_BODY_MASKS['left-arm'].slice(0, 4)).toEqual([
      'LeftShoulder',
      'LeftArm',
      'LeftForeArm',
      'LeftHand',
    ]);
    // a thumb of three joints and a tip, four fingers of four joints and a tip
    expect(SOMA_UPPER_BODY_MASKS['left-arm']).toHaveLength(4 + 4 + 4 * 5);
    expect(SOMA_UPPER_BODY_MASKS['left-arm']).toContain('LeftHandThumbEnd');
    expect(SOMA_UPPER_BODY_MASKS['left-arm']).toContain('LeftHandPinky4');
    expect(SOMA_UPPER_BODY_MASKS['left-arm']).not.toContain('LeftHandThumb4');
    expect(SOMA_UPPER_BODY_MASKS['both-arms']).toHaveLength(2 * 28);
    const all = SOMA_UPPER_BODY_MASKS['spine-up'];
    expect(all).toHaveLength(3 + 3 + 2 * 28);
    for (const name of ['Spine1', 'Spine2', 'Chest', 'Neck1', 'Head', 'RightHandRing2'])
      expect(all).toContain(name);
    for (const mask of Object.values(SOMA_UPPER_BODY_MASKS))
      for (const name of mask) expect(name).not.toMatch(/Hips|Leg|Shin|Foot|Toe/);
  });
});

describe('createUpperBodyLayer', () => {
  it('writes nothing while it is off, and forgets a play asked for meanwhile', () => {
    const s = stage(false);
    expect(s.layer.play({ take: 'raise', mask: 'spine-up' })).toBe(true);
    s.run(0.5);
    for (const b of s.bones.values()) expect(b.quaternion.equals(new Quaternion())).toBe(true);
    expect(s.layer.playing).toBe(false);
    expect(s.layer.take).toBe('');
    // switched on with no play: still nothing
    s.layer.on = true;
    s.under.set('LeftArm', (t) => [X, 20 * Math.sin(2 * Math.PI * t)]);
    for (let i = 0; i < 30; i++) {
      s.frame();
      const want = s.under.get('LeftArm')?.(s.shown()) as readonly [Vector3, number];
      expect(s.bone('LeftArm').quaternion.equals(turned(want[0], want[1]))).toBe(true);
    }
  });

  it('refuses a take or a mask it does not know, and changes nothing', () => {
    const s = stage();
    expect(s.layer.play({ take: 'no such take', mask: 'left-arm' })).toBe(false);
    expect(s.layer.play({ take: 'raise', mask: 'no such mask' })).toBe(false);
    expect(s.layer.playing).toBe(false);
    expect(s.layer.play({ take: 'raise', mask: 'left-arm', hold: true })).toBe(true);
    s.run(1);
    expect(s.layer.play({ take: 'no such take', mask: 'left-arm' })).toBe(false);
    expect(s.layer.playing).toBe(true);
    expect(s.layer.take).toBe('raise');
    s.run(1);
    expect(aboutZ(s.bone('LeftArm').quaternion)).toBeCloseTo(60, 0);
  });

  it("writes the take's pose on the masked joints only: every other joint untouched to the bit", () => {
    const s = stage();
    // the movement underneath: a walk's arms, trunk and legs
    s.under.set('LeftArm', (t) => [X, 20 * Math.sin(2 * Math.PI * t)]);
    s.under.set('RightArm', (t) => [X, -20 * Math.sin(2 * Math.PI * t)]);
    s.under.set('Spine1', (t) => [Y, 8 * Math.sin(2 * Math.PI * t)]);
    s.under.set('LeftLeg', (t) => [X, 25 * Math.sin(2 * Math.PI * t)]);
    s.run(0.5);
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    const outside = [...s.bones.keys()].filter(
      (name) => !SOMA_UPPER_BODY_MASKS['left-arm'].includes(name),
    );
    expect(outside).toContain('RightArm');
    expect(outside).toContain('Spine1');
    for (let i = 0; i < 4 * BLEND * 60; i++) {
      s.frame();
      const t = s.shown();
      for (const name of outside) {
        const moved = s.under.get(name)?.(t);
        const want = moved === undefined ? new Quaternion() : turned(moved[0], moved[1]);
        expect(s.bone(name).quaternion.equals(want)).toBe(true);
      }
    }
    // the masked joints the set moves hold the take's pose; the finger it does not move is left
    expect(s.bone('LeftArm').quaternion.angleTo(turned(Z, 60)) / DEG).toBeLessThan(1);
    expect(s.bone('LeftForeArm').quaternion.angleTo(turned(Y, -30)) / DEG).toBeLessThan(1);
    expect(s.bone('LeftHandIndex1').quaternion.equals(new Quaternion())).toBe(true);
    s.run(4 * BLEND);
    expect(s.bone('LeftArm').quaternion.angleTo(turned(Z, 60)) / DEG).toBeLessThan(0.1);
    expect(s.layer.playing).toBe(true);
    expect(s.layer.take).toBe('raise');
  });

  it('lays the character`s own pose adjustment on the take`s pose of a masked joint, and on nothing else', () => {
    const turn = turned(X, -3);
    const record = parsePoseAdjust({
      version: 1,
      space: 'parent',
      // (the arm the play takes, and the other arm, which it leaves to the movement underneath)
      adjust: {
        LeftArm: [turn.x, turn.y, turn.z, turn.w],
        RightArm: [turn.x, turn.y, turn.z, turn.w],
      },
    });
    if (record === null) throw new Error('no record');
    const s = stage(true, record);
    s.under.set('RightArm', (t) => [X, -20 * Math.sin(2 * Math.PI * t)]);
    s.run(0.5);
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(8 * BLEND);
    // the masked arm: the take's pose (60 degrees about Z) with the record's turn before it
    const want = turned(Z, 60).premultiply(turn);
    expect(s.bone('LeftArm').quaternion.angleTo(want) / DEG).toBeLessThan(0.1);
    expect(s.bone('LeftArm').quaternion.angleTo(turned(Z, 60)) / DEG).toBeGreaterThan(2);
    // the other arm is the movement underneath, to the bit: what lies there carries the
    // adjustment already (a character's own clips do), and the layer adds none
    const under = s.under.get('RightArm')?.(s.shown());
    if (under === undefined) throw new Error('no movement underneath');
    expect(s.bone('RightArm').quaternion.equals(turned(under[0], under[1]))).toBe(true);
  });

  it('starts without a pop: a pose 60 degrees away is reached within four blend times, its speed carried', () => {
    const s = stage();
    // the arm underneath swings as a walk's does, about the same axis the take lifts it by
    s.under.set('LeftArm', (t) => [Z, 20 * Math.sin(2 * Math.PI * t)]);
    const steps: number[] = [];
    let before = 0;
    const measure = (): void => {
      const now = aboutZ(s.bone('LeftArm').quaternion);
      steps.push(now - before);
      before = now;
    };
    for (let i = 0; i < 61; i++) {
      s.frame();
      measure();
    }
    const startsAt = steps.length;
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    for (let i = 0; i < 4 * BLEND * 60; i++) {
      s.frame();
      measure();
    }
    // no pop: the first frame of the play moves the arm about as far as the frame before did
    // (a cut would move it some 60 degrees, a cross-fade over the blend 3.3 degrees a frame)
    expect(Math.abs(steps[startsAt])).toBeLessThan(3);
    // the speed is carried: from frame to frame the step never changes by a degree
    let jerk = 0;
    for (let i = startsAt; i < steps.length; i++)
      jerk = Math.max(jerk, Math.abs(steps[i] - steps[i - 1]));
    expect(jerk).toBeLessThan(1);
    // and the take's pose is reached
    expect(Math.abs(aboutZ(s.bone('LeftArm').quaternion) - 60)).toBeLessThan(1);
  });

  it('stops without a pop: back on the movement underneath within four blend times, then writes nothing', () => {
    const s = stage();
    const swing = (t: number): readonly [Vector3, number] => [Z, 20 * Math.sin(2 * Math.PI * t)];
    s.under.set('LeftArm', swing);
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(2);
    const steps: number[] = [];
    let before = aboutZ(s.bone('LeftArm').quaternion);
    expect(before).toBeCloseTo(60, 1);
    s.layer.stop();
    expect(s.layer.playing).toBe(false);
    for (let i = 0; i < 4 * BLEND * 60; i++) {
      s.frame();
      const now = aboutZ(s.bone('LeftArm').quaternion);
      steps.push(now - before);
      before = now;
    }
    expect(Math.abs(steps[0])).toBeLessThan(1);
    let jerk = 0;
    for (let i = 1; i < steps.length; i++) jerk = Math.max(jerk, Math.abs(steps[i] - steps[i - 1]));
    expect(jerk).toBeLessThan(1);
    expect(Math.abs(before - swing(s.shown())[1])).toBeLessThan(1);
    // once the offset has died the layer writes nothing: the bone is the mixer's to the bit
    s.run(4 * BLEND + 0.1);
    s.frame();
    const under = swing(s.shown());
    expect(s.bone('LeftArm').quaternion.equals(turned(under[0], under[1]))).toBe(true);
  });

  it('keeps a share of the movement underneath: swing 0.25 leaves a quarter of the arm’s swing', () => {
    /**
     * How far the left arm swings, peak to peak, once a play has settled.
     *
     * @param swing The share of the movement underneath the play keeps.
     * @returns Degrees.
     */
    const swings = (swing: number): number => {
      const s = stage();
      s.under.set('LeftArm', (t) => [Z, 20 * Math.sin(2 * Math.PI * t)]);
      s.layer.play({ take: 'raise', mask: 'left-arm', hold: true, swing });
      s.run(2);
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < 60; i++) {
        s.frame();
        const now = aboutZ(s.bone('LeftArm').quaternion);
        low = Math.min(low, now);
        high = Math.max(high, now);
      }
      return high - low;
    };
    // 40 degrees underneath: none of it, a quarter of it, all of it
    expect(swings(0)).toBeLessThan(0.05);
    expect(swings(0.25)).toBeGreaterThan(8);
    expect(swings(0.25)).toBeLessThan(12);
    expect(swings(1)).toBeCloseTo(40, 0);
  });

  it("gives the spine only its share of the take's pose, and the rest stays the walk's", () => {
    /**
     * Where the lowest spine joint stands about Y once a play has settled, at the two ends
     * of the trunk's counter-turn underneath.
     *
     * @param request What is asked beside the take and the mask.
     * @returns The lowest and the highest angle, degrees.
     */
    const spine = (request: Partial<UpperBodyPlay>): [number, number] => {
      const s = stage();
      s.under.set('Spine1', (t) => [Y, 8 * Math.sin(2 * Math.PI * t)]);
      s.layer.play({ take: 'raise', mask: 'spine-up', hold: true, ...request });
      s.run(2);
      let low = Infinity;
      let high = -Infinity;
      for (let i = 0; i < 60; i++) {
        s.frame();
        const q = s.bone('Spine1').quaternion;
        const now = (2 * Math.atan2(q.y, q.w)) / DEG;
        low = Math.min(low, now);
        high = Math.max(high, now);
      }
      // the arms and the head take the take's pose wholly, whatever the spine's share
      expect(aboutZ(s.bone('LeftArm').quaternion)).toBeCloseTo(60, 1);
      expect(aboutZ(s.bone('RightArm').quaternion)).toBeCloseTo(-60, 1);
      expect(s.bone('Head').quaternion.angleTo(turned(X, 10)) / DEG).toBeLessThan(0.1);
      return [low, high];
    };
    // by default half the take's 20 degrees, and half the walk's 16 degrees of counter-turn
    const [low, high] = spine({});
    expect((low + high) / 2).toBeCloseTo(10, 0);
    expect(high - low).toBeGreaterThan(7);
    expect(high - low).toBeLessThan(9);
    // the whole of the take's pose when asked: the counter-turn is gone
    const [low1, high1] = spine({ spineShare: 1 });
    expect((low1 + high1) / 2).toBeCloseTo(20, 1);
    expect(high1 - low1).toBeLessThan(0.05);
  });

  it("puts the mixer's pose back before the mixer runs again, and leaves a bone something else changed", () => {
    const s = stage();
    s.under.set('LeftArm', () => [X, 15]);
    s.under.set('LeftForeArm', () => [X, 5]);
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(1);
    const arm = s.bone('LeftArm');
    const forearm = s.bone('LeftForeArm');
    expect(arm.quaternion.equals(turned(X, 15))).toBe(false);
    // a later layer (the life, a hand's hold) writes the forearm after this one
    const later = turned(Y, 45);
    forearm.quaternion.copy(later);
    s.layer.restore();
    expect(arm.quaternion.equals(turned(X, 15))).toBe(true);
    expect(forearm.quaternion.equals(later)).toBe(true);
    // a second restore changes nothing
    arm.quaternion.copy(later);
    s.layer.restore();
    expect(arm.quaternion.equals(later)).toBe(true);
  });

  it('ends a play that is neither looped nor held: tells onDone once and lets go', () => {
    const s = stage();
    let told = 0;
    let toldAt = -1;
    s.layer.onDone = () => {
      told += 1;
      toldAt = s.shown();
      // the play is over by the time it is told
      expect(s.layer.playing).toBe(false);
    };
    s.layer.play({ take: 'short', mask: 'left-arm' });
    expect(s.layer.playing).toBe(true);
    let before = 0;
    let worst = 0;
    for (let i = 0; i < 3 * 60; i++) {
      s.frame();
      const now = aboutZ(s.bone('LeftArm').quaternion);
      worst = Math.max(worst, Math.abs(now - before));
      before = now;
    }
    expect(told).toBe(1);
    // the take is half a second long
    expect(toldAt).toBeGreaterThan(0.45);
    expect(toldAt).toBeLessThan(0.56);
    expect(s.layer.playing).toBe(false);
    expect(s.layer.take).toBe('');
    expect(s.layer.seconds).toBe(0);
    // let go inertially: no frame moved the arm far, and it is the mixer's again to the bit
    expect(worst).toBeLessThan(3);
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
    // a stop after the end tells nothing more
    s.layer.stop();
    s.run(0.5);
    expect(told).toBe(1);
  });

  it('holds the last pose of a held play until it is stopped, and never tells onDone', () => {
    const s = stage();
    let told = 0;
    s.layer.onDone = () => {
      told += 1;
    };
    s.layer.play({ take: 'sweep', mask: 'left-arm', from: 1, to: 2, hold: true });
    s.run(0.5);
    // half a second in: the take's pose a second and a half into it, as the offset allows
    expect(s.layer.seconds).toBeCloseTo(0.5, 1);
    s.run(3);
    expect(s.layer.playing).toBe(true);
    expect(s.layer.seconds).toBeCloseTo(1, 5);
    expect(aboutZ(s.bone('LeftArm').quaternion)).toBeCloseTo(60, 1);
    expect(told).toBe(0);
    s.layer.stop();
    s.run(8 * BLEND + 0.1);
    expect(told).toBe(0);
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
  });

  it('plays a part of a take at a rate, and comes round a loop without a pop', () => {
    const s = stage();
    s.layer.play({ take: 'sweep', mask: 'left-arm', from: 1, to: 2, rate: 2, loop: true });
    let before = 0;
    let worst = 0;
    let rounds = 0;
    let lastSeconds = 0;
    for (let i = 0; i < 4 * 60; i++) {
      s.frame();
      const now = aboutZ(s.bone('LeftArm').quaternion);
      worst = Math.max(worst, Math.abs(now - before));
      before = now;
      if (s.layer.seconds < lastSeconds) rounds += 1;
      lastSeconds = s.layer.seconds;
      expect(s.layer.seconds).toBeGreaterThanOrEqual(0);
      expect(s.layer.seconds).toBeLessThan(1);
    }
    // one second of the take at twice its speed: round every half second
    expect(rounds).toBeGreaterThanOrEqual(7);
    expect(rounds).toBeLessThanOrEqual(8);
    expect(s.layer.playing).toBe(true);
    // the loop's seam is 30 degrees wide; no frame moves the arm more than a cross-fade would
    expect(worst).toBeLessThan(3);
    // and it stays within the part asked for (30 to 60 degrees), give or take the carry
    expect(before).toBeGreaterThan(25);
    expect(before).toBeLessThan(65);
  });

  it('is replaced by another play without a pop: the joints it leaves go back, the joints it takes go over', () => {
    const s = stage();
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(2);
    expect(aboutZ(s.bone('LeftArm').quaternion)).toBeCloseTo(60, 1);
    expect(aboutZ(s.bone('RightArm').quaternion)).toBe(0);
    s.layer.play({ take: 'raise', mask: 'right-arm', hold: true });
    const last = { left: 60, right: 0 };
    let worst = 0;
    for (let i = 0; i < 8 * BLEND * 60 + 10; i++) {
      s.frame();
      const left = aboutZ(s.bone('LeftArm').quaternion);
      const right = aboutZ(s.bone('RightArm').quaternion);
      worst = Math.max(worst, Math.abs(left - last.left), Math.abs(right - last.right));
      last.left = left;
      last.right = right;
    }
    expect(worst).toBeLessThan(3);
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
    expect(last.right).toBeCloseTo(-60, 1);
  });

  it('takes a mask of one’s own, and only its joints', () => {
    const s = stage();
    expect(s.layer.play({ take: 'raise', mask: 'left-forearm', hold: true })).toBe(true);
    s.run(8 * BLEND);
    expect(s.bone('LeftForeArm').quaternion.angleTo(turned(Y, -30)) / DEG).toBeLessThan(0.1);
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
  });

  it('forgets at once when the gate shuts or it is reset', () => {
    const s = stage();
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(1);
    s.layer.gate = 0;
    s.frame();
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
    expect(s.layer.playing).toBe(false);
    s.layer.gate = 1;
    s.run(0.5);
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(1);
    s.layer.reset();
    expect(s.layer.playing).toBe(false);
    s.run(0.2);
    expect(s.bone('LeftArm').quaternion.equals(new Quaternion())).toBe(true);
  });

  it('lets a play go when the set changes, and plays the new set’s takes', () => {
    const s = stage();
    const other = buildMotionTable(
      parseMotionSet({
        format: 'soma-motion',
        version: 1,
        name: 'other',
        takes: [take('point', 2, () => ({ LeftArm: [Z, -40] }))],
      }),
      rig().root,
    );
    s.layer.play({ take: 'raise', mask: 'left-arm', hold: true });
    s.run(1);
    s.layer.setTable(other);
    expect(s.layer.playing).toBe(false);
    expect(s.layer.play({ take: 'raise', mask: 'left-arm' })).toBe(false);
    expect(s.layer.play({ take: 'point', mask: 'left-arm', hold: true })).toBe(true);
    let before = aboutZ(s.bone('LeftArm').quaternion);
    let lastStep = 0;
    let jerk = 0;
    for (let i = 0; i < 8 * BLEND * 60; i++) {
      s.frame();
      const now = aboutZ(s.bone('LeftArm').quaternion);
      jerk = Math.max(jerk, Math.abs(now - before - lastStep));
      lastStep = now - before;
      before = now;
    }
    // 100 degrees to go, and from frame to frame the arm's step never changes by a degree
    expect(jerk).toBeLessThan(1);
    expect(before).toBeCloseTo(-40, 1);
  });

  it('makes no typed array after construction: a thousand frames of plays, stops and restores', () => {
    const s = stage();
    s.under.set('LeftArm', (t) => [Z, 20 * Math.sin(2 * Math.PI * t)]);
    const request: UpperBodyPlay = { take: 'short', mask: 'spine-up', swing: 0.25 };
    s.layer.onDone = () => {
      s.layer.play(request);
    };
    s.layer.play(request);
    // Every typed array the layer could make goes through these constructors: counted here.
    // (Closures, object literals and boxed numbers cannot be counted from a test.)
    const made = { count: 0 };
    const kinds = ['Float32Array', 'Float64Array', 'Uint8Array', 'Int32Array', 'Array'] as const;
    const real = kinds.map((kind) => globalThis[kind]);
    for (const kind of kinds)
      vi.stubGlobal(
        kind,
        new Proxy(globalThis[kind], {
          construct(target, args: unknown[]) {
            made.count += 1;
            return Reflect.construct(target, args) as object;
          },
        }),
      );
    // (the count works: an array made here is seen)
    const probe = new Float32Array(1);
    const seen = made.count * probe.length;
    made.count = 0;
    try {
      for (let i = 0; i < 1000; i++) {
        if (i % 97 === 50) s.layer.stop();
        if (i % 97 === 60) s.layer.play(request);
        s.frame();
      }
    } finally {
      vi.unstubAllGlobals();
    }
    for (const [i, kind] of kinds.entries()) expect(globalThis[kind]).toBe(real[i]);
    expect(seen).toBe(1);
    expect(made.count).toBe(0);
    expect(s.layer.playing).toBe(true);
    for (const b of s.bones.values())
      expect(
        Number.isFinite(b.quaternion.x + b.quaternion.y + b.quaternion.z + b.quaternion.w),
      ).toBe(true);
  });
});
