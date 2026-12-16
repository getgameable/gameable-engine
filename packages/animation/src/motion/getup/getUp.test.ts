import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { parseMotionSet, type MotionData } from '../motionData';
import { parsePoseAdjust, type PoseAdjustRecord } from '../poseAdjust';
import { wrapAngle } from '../quat';
import {
  buildGetUps,
  chooseGetUp,
  fitGetUp,
  GETUP_GROUND_SHARE,
  GETUP_LIMB_POINTS,
  GETUP_MODULE,
  GETUP_POINTS,
  GETUP_UP_SHARE,
  parseGetUpSources,
  readGetUpLie,
  SOMA_GETUP_RIG,
  type GetUpFit,
  type GetUpLieRead,
  type GetUpSet,
} from './getUpData';
import {
  createGetUpLayer,
  getUpBlendSeconds,
  type GetUpEventName,
  type GetUpHolds,
  type GetUpLayer,
  type GetUpLayerOptions,
} from './getUpLayer';

const FPS = 30;
const DT = 1 / 60;
const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** The stick figure's joints: name, parent, where it hangs from its parent (the rig's own axes at rest). */
const JOINTS: readonly (readonly [string, string, number, number, number])[] = [
  ['Hips', '', 0, 0.95, 0],
  ['Chest', 'Hips', 0, 0.4, 0],
  ['Head', 'Chest', 0, 0.3, 0],
  ['HeadEnd', 'Head', 0, 0.15, 0],
  ['LeftArm', 'Chest', 0.18, 0.2, 0],
  ['LeftForeArm', 'LeftArm', 0, -0.28, 0],
  ['LeftHand', 'LeftForeArm', 0, -0.26, 0],
  ['RightArm', 'Chest', -0.18, 0.2, 0],
  ['RightForeArm', 'RightArm', 0, -0.28, 0],
  ['RightHand', 'RightForeArm', 0, -0.26, 0],
  ['LeftLeg', 'Hips', 0.09, -0.05, 0],
  ['LeftShin', 'LeftLeg', 0, -0.42, 0],
  ['LeftFoot', 'LeftShin', 0, -0.4, 0],
  ['LeftToeBase', 'LeftFoot', 0, -0.06, 0.12],
  ['RightLeg', 'Hips', -0.09, -0.05, 0],
  ['RightShin', 'RightLeg', 0, -0.42, 0],
  ['RightFoot', 'RightShin', 0, -0.4, 0],
  ['RightToeBase', 'RightFoot', 0, -0.06, 0.12],
];
/** The joints a synthetic take moves. */
const MOVED = [
  'Hips',
  'Chest',
  'LeftArm',
  'RightArm',
  'LeftLeg',
  'RightLeg',
  'LeftShin',
  'RightShin',
];

/**
 * A stick figure standing at rest under a root of its own.
 *
 * @returns The rig's root and its bones by name.
 */
function rig(): { root: Object3D; bones: Map<string, Bone> } {
  const root = new Object3D();
  const bones = new Map<string, Bone>();
  for (const [name, parent, x, y, z] of JOINTS) {
    const bone = new Bone();
    bone.name = name;
    bone.position.set(x, y, z);
    (parent === '' ? root : (bones.get(parent) as Bone)).add(bone);
    bones.set(name, bone);
  }
  root.updateWorldMatrix(true, true);
  return { root, bones };
}

const smooth = (u: number): number => u * u * (3 - 2 * u);

/**
 * A synthetic get-up take: it lies for half a second, then the hips turn from lying to
 * upright and rise over `seconds`; the whole body read `off` metres too high. Its get-up is
 * marked from 0.2 s (it lies still for 0.3 s of it) to 0.2 s after the rise (it stands still).
 *
 * @param name The take's name.
 * @param lying The hips' rotation while it lies.
 * @param seconds How long the rise lasts.
 * @param off How far over the true floor the read has the body.
 * @param style Its style, when not the ordinary one.
 * @returns The take as a file states it.
 */
function take(
  name: string,
  lying: Quaternion,
  seconds: number,
  off: number,
  style?: 'quick',
): Record<string, unknown> {
  const still = 0.5;
  const frames = Math.round((still + seconds + 0.3) * FPS);
  const bones: Record<string, number[]> = {};
  for (const joint of MOVED) bones[joint] = [];
  const root: number[] = [];
  const upright = new Quaternion();
  const q = new Quaternion();
  for (let f = 0; f < frames; f++) {
    const u = smooth(Math.min(1, Math.max(0, (f / FPS - still) / seconds)));
    q.copy(lying).slerp(upright, u);
    for (const joint of MOVED) {
      if (joint === 'Hips') bones[joint].push(q.x, q.y, q.z, q.w);
      else bones[joint].push(0, 0, 0, 1);
    }
    root.push(0.2, 0.11 + (0.95 - 0.11) * u + off, -0.1);
  }
  return {
    name,
    module: GETUP_MODULE,
    fps: FPS,
    frames,
    bones,
    root,
    getup: { lying: 0.2, standing: still + seconds + 0.2, ...(style ? { style } : {}) },
  };
}

/** Lying on the back, the head toward -Z; on the front, the head toward +Z. */
const ON_BACK = new Quaternion().setFromAxisAngle(X, -90 * DEG);
const ON_FRONT = new Quaternion().setFromAxisAngle(X, 90 * DEG);

/**
 * A set of synthetic get-ups, as a file states it.
 *
 * @param quick Whether it holds a quick one from the back as well.
 * @returns The file.
 */
function file(quick = false): Record<string, unknown> {
  return {
    format: 'soma-motion',
    version: 1,
    name: 'getups-test',
    takes: [
      take('up_from_back', ON_BACK, 1.5, 0.19),
      take('up_from_front', ON_FRONT, 1.2, -0.2),
      ...(quick ? [take('spring_from_back', ON_BACK, 0.6, 0, 'quick')] : []),
      // (a take of another part is none of the get-ups)
      { ...take('walk', ON_BACK, 1, 0), module: 'walk', getup: undefined },
    ],
  };
}

/**
 * The synthetic set read on a fresh rig.
 *
 * @param quick Whether it holds a quick get-up.
 * @returns The set and its packed takes.
 */
function getUps(quick = false): { set: GetUpSet; data: MotionData } {
  const json = file(quick);
  const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
  return { set: buildGetUps(data, parseGetUpSources(json).getups, rig().root), data };
}

/**
 * The points of a stick figure whose hips are turned and placed.
 *
 * @param hips The hips' rotation.
 * @param at Where the hips are.
 * @param spread Degrees the left arm is swung out of where it hangs.
 * @returns The points, and the rig.
 */
function pointsOf(
  hips: Quaternion,
  at: Vector3,
  spread = 0,
): { points: Float32Array; root: Object3D; bones: Map<string, Bone> } {
  const made = rig();
  (made.bones.get('Hips') as Bone).quaternion.copy(hips);
  (made.bones.get('Hips') as Bone).position.copy(at);
  if (spread !== 0)
    (made.bones.get('LeftArm') as Bone).quaternion.setFromAxisAngle(
      new Vector3(0, 0, 1),
      spread * DEG,
    );
  made.root.updateWorldMatrix(true, true);
  const points = new Float32Array(GETUP_POINTS * 3);
  const v = new Vector3();
  for (const [p, name] of SOMA_GETUP_RIG.points.entries()) {
    (made.bones.get(name) as Bone).getWorldPosition(v);
    points.set([v.x, v.y, v.z], p * 3);
  }
  return { points, ...made };
}

const newRead = (): GetUpLieRead => ({ lie: null, heading: 0, faceUp: 0, leftUp: 0, upright: 0 });
const newFit = (): GetUpFit => ({ yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 });

describe('a set says which of its takes are get-ups', () => {
  it('reads the mark of every take of the getups part, and refuses a take without a usable one', () => {
    const json = file(true);
    (json.takes as Record<string, unknown>[]).push(
      { name: 'no_mark', module: GETUP_MODULE },
      { name: 'backwards', module: GETUP_MODULE, getup: { lying: 3, standing: 2 } },
      { name: 'flies', module: GETUP_MODULE, getup: { lying: 1, standing: 4, air: [2, 2.5] } },
    );
    const { getups, refused } = parseGetUpSources(json);
    expect(getups.map((g) => g.take)).toEqual([
      'up_from_back',
      'up_from_front',
      'spring_from_back',
      'flies',
    ]);
    expect(getups.map((g) => g.style)).toEqual(['ordinary', 'ordinary', 'quick', 'ordinary']);
    expect(getups[0].lying).toBe(0.2);
    expect(getups[0].standing).toBeCloseTo(2.2, 9);
    expect(getups[3].air).toEqual([2, 2.5]);
    expect(refused.map((r) => r.name)).toEqual(['no_mark', 'backwards']);
  });

  it('finds none in a file without takes, or with no getups part', () => {
    expect(parseGetUpSources(null).getups).toEqual([]);
    expect(parseGetUpSources({ takes: [{ name: 'walk', module: 'walk' }] }).getups).toEqual([]);
  });
});

describe('how a body lies is read off its points', () => {
  const lying = (hips: Quaternion): GetUpLieRead =>
    readGetUpLie(pointsOf(hips, new Vector3(0, 0.11, 0)).points, 0, newRead());

  it('tells the back from the front', () => {
    expect(lying(ON_BACK).lie).toBe('back');
    expect(lying(ON_BACK).faceUp).toBeCloseTo(1, 5);
    expect(lying(ON_FRONT).lie).toBe('front');
    expect(lying(ON_FRONT).faceUp).toBeCloseTo(-1, 5);
  });

  it('tells which side is on the floor', () => {
    // rolled a quarter about its own length, either way
    const onRight = ON_BACK.clone().multiply(new Quaternion().setFromAxisAngle(Y, -90 * DEG));
    const onLeft = ON_BACK.clone().multiply(new Quaternion().setFromAxisAngle(Y, 90 * DEG));
    expect(lying(onRight).lie).toBe('right');
    expect(lying(onRight).leftUp).toBeCloseTo(1, 5);
    expect(lying(onLeft).lie).toBe('left');
    // a body three quarters onto its back still lies on its back
    const mostlyBack = ON_BACK.clone().multiply(new Quaternion().setFromAxisAngle(Y, 40 * DEG));
    expect(lying(mostlyBack).lie).toBe('back');
  });

  it('says which way the head points over the ground', () => {
    expect(Math.abs(wrapAngle(lying(ON_BACK).heading - Math.PI))).toBeLessThan(1e-5);
    expect(lying(ON_FRONT).heading).toBeCloseTo(0, 5);
    const turned = new Quaternion().setFromAxisAngle(Y, 70 * DEG).multiply(ON_FRONT);
    expect(lying(turned).heading).toBeCloseTo(70 * DEG, 5);
  });

  it('says a body that stands or sits upright does not lie', () => {
    expect(lying(new Quaternion()).lie).toBeNull();
    expect(lying(new Quaternion().setFromAxisAngle(X, -30 * DEG)).lie).toBeNull();
  });
});

describe("a set's get-ups read on a rig", () => {
  it('reads each take from its lying moment to its standing one, and how it lies there', () => {
    const { set } = getUps(true);
    expect(set.refused).toEqual([]);
    expect(set.clips.map((c) => `${c.name}:${c.lie}:${c.style}`)).toEqual([
      'up_from_back:back:ordinary',
      'up_from_front:front:ordinary',
      'spring_from_back:back:quick',
    ]);
    expect(set.clips[0].seconds).toBeCloseTo(2, 5);
    expect(set.clips[0].first).toBe(set.data.takes[0].first + 6);
    expect(set.clips[0].lift.length).toBe(61);
  });

  it('puts the floor under the body where it really touches, at every frame', () => {
    const { set } = getUps();
    const onFloor = [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 16, 17];
    for (const clip of set.clips) {
      const n = clip.last - clip.first + 1;
      for (let i = 0; i < n; i++) {
        let low = Infinity;
        for (const p of onFloor)
          low = Math.min(low, clip.points[(i * GETUP_POINTS + p) * 3 + 1] - set.thickness[p]);
        // (the lowest part of the body lies on the floor: within the few frames' smoothing)
        expect(Math.abs(low)).toBeLessThan(0.03);
      }
    }
    // the back take was read 19 cm too high (its chest lies lowest); the front take 20 cm
    // under the floor, and face down its toes reach 3 cm lower than its chest
    expect(set.clips[0].lift[0]).toBeCloseTo(-0.19, 2);
    expect(set.clips[1].lift[0]).toBeCloseTo(0.23, 2);
  });

  it('keeps the height a stretch off the floor was read at', () => {
    const json = file();
    const flying = take('hop', ON_BACK, 1.5, 0);
    // the read has the body 30 cm up for a third of a second in the middle of the rise
    const root = flying.root as number[];
    for (let f = 36; f <= 46; f++) root[f * 3 + 1] += 0.3;
    (flying.getup as Record<string, unknown>).air = [1.2, 1.55];
    (json.takes as unknown[]).push(flying);
    const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
    const set = buildGetUps(data, parseGetUpSources(json).getups, rig().root);
    const clip = set.clips.find((c) => c.name === 'hop');
    expect(clip).toBeDefined();
    if (!clip) return;
    // frame 41 of the take is frame 35 of the clip: its lowest part is still well over the
    // floor (the 30 cm it was read at, less what the floor's line between the stretch's ends
    // is off the floor a body on it would have had)
    let low = Infinity;
    for (const p of [0, 1, 14, 15, 16, 17])
      low = Math.min(low, clip.points[(35 * GETUP_POINTS + p) * 3 + 1] - set.thickness[p]);
    expect(low).toBeGreaterThan(0.15);
    expect(low).toBeLessThan(0.35);
    // the frames either side of the stretch lie on the floor
    for (const i of [28, 42]) {
      let ground = Infinity;
      for (const p of [0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 16, 17])
        ground = Math.min(ground, clip.points[(i * GETUP_POINTS + p) * 3 + 1] - set.thickness[p]);
      expect(Math.abs(ground)).toBeLessThan(0.03);
    }
  });

  it('finds the hands and the feet planted on the floor', () => {
    const { set } = getUps();
    const back = set.clips[0];
    const last = back.last - back.first;
    // lying: the hands rest on the floor beside the body from the first frame
    expect(back.contacts.some((c) => c.limb === 0 && c.first === 0)).toBe(true);
    expect(back.contacts.some((c) => c.limb === 1 && c.first === 0)).toBe(true);
    // standing: both feet are down at the last frame
    expect(back.contacts.some((c) => c.limb === 2 && c.last === last)).toBe(true);
    expect(back.contacts.some((c) => c.limb === 3 && c.last === last)).toBe(true);
  });

  it('says where it stands at its end, and which way it faces', () => {
    const { set } = getUps();
    expect(set.clips[0].endX).toBeCloseTo(0.2, 4);
    expect(set.clips[0].endZ).toBeCloseTo(-0.1, 4);
    expect(set.clips[0].endYaw).toBeCloseTo(0, 4);
  });

  it('refuses a take that does not lie at its lying moment, or that the set does not hold', () => {
    const json = file();
    (json.takes as unknown[]).push(
      take('sits', new Quaternion().setFromAxisAngle(X, -20 * DEG), 1, 0),
    );
    const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
    const sources = [
      ...parseGetUpSources(json).getups,
      { take: 'gone', style: 'ordinary' as const, lying: 0, standing: 1 },
    ];
    const set = buildGetUps(data, sources, rig().root);
    expect(set.clips.map((c) => c.name)).toEqual(['up_from_back', 'up_from_front']);
    expect(set.refused.map((r) => r.name)).toEqual(['sits', 'gone']);
  });
});

describe('the take that fits a body', () => {
  it('is turned about the vertical and moved over the body, and what is left is the pose distance', () => {
    const { set } = getUps();
    // the body lies as the take's first frame does, turned 63 degrees and moved
    const turn = new Quaternion().setFromAxisAngle(Y, 63 * DEG);
    const body = pointsOf(turn.clone().multiply(ON_BACK), new Vector3(3, 0.11, -2)).points;
    const fit = fitGetUp(set.clips[0], body, newFit());
    expect(fit.yaw).toBeCloseTo(63 * DEG, 3);
    expect(fit.distance).toBeLessThan(0.005);
    // the take's hips (at 0.2, -0.1 in its own world) land on the body's
    const c = Math.cos(fit.yaw);
    const s = Math.sin(fit.yaw);
    expect(0.2 * c + -0.1 * s + fit.x).toBeCloseTo(3, 3);
    expect(-0.2 * s + -0.1 * c + fit.z).toBeCloseTo(-2, 3);
  });

  it('is further from a body whose limbs lie elsewhere, by how far they lie', () => {
    const { set } = getUps();
    const same = fitGetUp(
      set.clips[0],
      pointsOf(ON_BACK, new Vector3(0, 0.11, 0)).points,
      newFit(),
    );
    const spread = pointsOf(ON_BACK, new Vector3(0, 0.11, 0), 90).points;
    const fit = fitGetUp(set.clips[0], spread, newFit());
    expect(fit.distance).toBeGreaterThan(same.distance + 0.05);
    // the hand swung a quarter turn about its shoulder at 0.54 m: about 0.76 m away
    expect(fit.furthest).toBeGreaterThan(0.6);
    expect(fit.furthest).toBeLessThan(0.9);
  });

  it('is the one that lies as the body lies', () => {
    const { set } = getUps();
    const fit = newFit();
    const onBack = pointsOf(ON_BACK, new Vector3(1, 0.11, 1)).points;
    const onFront = pointsOf(ON_FRONT, new Vector3(1, 0.11, 1)).points;
    expect(set.clips[chooseGetUp(set, onBack, 'back', 'ordinary', 0.5, fit)].name).toBe(
      'up_from_back',
    );
    expect(set.clips[chooseGetUp(set, onFront, 'front', 'ordinary', 0.5, fit)].name).toBe(
      'up_from_front',
    );
  });

  it('is none for a body on a side the set has no take for, or one too far from every take', () => {
    const { set } = getUps();
    const fit = newFit();
    const onBack = pointsOf(ON_BACK, new Vector3(1, 0.11, 1)).points;
    expect(chooseGetUp(set, onBack, 'right', 'ordinary', 0.5, fit)).toBe(-1);
    expect(chooseGetUp(set, onBack, 'left', 'ordinary', 0.5, fit)).toBe(-1);
    const spread = pointsOf(ON_BACK, new Vector3(1, 0.11, 1), 90).points;
    expect(chooseGetUp(set, spread, 'back', 'ordinary', 0.05, fit)).toBe(-1);
  });

  it('is the quick one when that is asked and the set has it, else the ordinary one', () => {
    const fit = newFit();
    const onBack = pointsOf(ON_BACK, new Vector3(1, 0.11, 1)).points;
    const withQuick = getUps(true).set;
    expect(withQuick.clips[chooseGetUp(withQuick, onBack, 'back', 'quick', 0.5, fit)].name).toBe(
      'spring_from_back',
    );
    expect(withQuick.clips[chooseGetUp(withQuick, onBack, 'back', 'ordinary', 0.5, fit)].name).toBe(
      'up_from_back',
    );
    const without = getUps().set;
    expect(without.clips[chooseGetUp(without, onBack, 'back', 'quick', 0.5, fit)].name).toBe(
      'up_from_back',
    );
    // (a front get-up asked quick: the set's only front take is ordinary)
    const onFront = pointsOf(ON_FRONT, new Vector3(1, 0.11, 1)).points;
    expect(withQuick.clips[chooseGetUp(withQuick, onFront, 'front', 'quick', 0.5, fit)].name).toBe(
      'up_from_front',
    );
  });
});

describe("the blend's length", () => {
  it('is the time the furthest point takes at 0.9 metres a second, between 0.3 and 1.2 seconds', () => {
    expect(getUpBlendSeconds(0)).toBe(0.3);
    expect(getUpBlendSeconds(0.2)).toBe(0.3);
    expect(getUpBlendSeconds(0.45)).toBeCloseTo(0.5, 6);
    expect(getUpBlendSeconds(0.9)).toBeCloseTo(1, 6);
    expect(getUpBlendSeconds(5)).toBe(1.2);
  });
});

interface Stage {
  character: Object3D;
  root: Object3D;
  bones: Map<string, Bone>;
  layer: GetUpLayer;
  set: GetUpSet;
  events: GetUpEventName[];
  /** Every hold asked: the limb, the point, and whether it was asked at its full weight at once. */
  held: { limb: number; x: number; y: number; z: number; atOnce: boolean }[];
  released: number[];
  /** Every height a limb was asked kept over (the cure `handsOverFloor`). */
  kept: { limb: number; y: number; fresh: boolean }[];
  /** Lay the body down as the physics would have: the hips turned and placed in the rig's frame. */
  lie: (hips: Quaternion, at: Vector3, spread?: number) => void;
  /** One frame: the layer's restore, the mixer's standing pose, the layer's update. */
  frame: () => void;
  /** A joint's place in the world. */
  at: (name: string) => Vector3;
}

/**
 * A stick figure somewhere in the world (moved and turned) under a get-up layer, with a
 * stand-in for the mixer (it stands at rest) and for the limb hold (it records what is asked).
 *
 * @param quick Whether the set holds a quick get-up.
 * @param style The style the layer is made with.
 * @param poseAdjust The character's own pose adjustment, when it has one.
 * @param cures The layer's cures (each on by default; `false` switches one off).
 * @returns The stage.
 */
function stage(
  quick = false,
  style?: 'quick',
  poseAdjust?: PoseAdjustRecord,
  cures: Pick<
    GetUpLayerOptions,
    'handsOverFloor' | 'feetStay' | 'footDown' | 'upAndRunning' | 'shakeOff' | 'riseRate'
  > = {},
): Stage {
  const character = new Object3D();
  character.position.set(3, 0.5, -2);
  character.rotation.y = 0.8;
  const made = rig();
  character.add(made.root);
  character.updateWorldMatrix(true, true);
  const rest = new Map<string, { q: Quaternion; p: Vector3 }>();
  for (const [name, bone] of made.bones)
    rest.set(name, { q: bone.quaternion.clone(), p: bone.position.clone() });
  const { set } = getUps(quick);
  const events: GetUpEventName[] = [];
  const held: Stage['held'] = [];
  const released: number[] = [];
  const kept: Stage['kept'] = [];
  const v = new Vector3();
  const holds: GetUpHolds = {
    hold: (limb, x, y, z, _orient, atOnce) => {
      held.push({ limb, x, y, z, atOnce: atOnce === true });
    },
    release: (limb) => {
      released.push(limb);
    },
    keepOver: (limb, y, fresh) => {
      kept.push({ limb, y, fresh: fresh === true });
    },
    endOf: (limb, out) => {
      const name = SOMA_GETUP_RIG.points[GETUP_LIMB_POINTS[limb]];
      (made.bones.get(name) as Bone).getWorldPosition(v);
      out[0] = v.x;
      out[1] = v.y;
      out[2] = v.z;
      return out;
    },
  };
  const layer = createGetUpLayer({
    root: made.root,
    set,
    holds,
    ...(style ? { style } : {}),
    ...(poseAdjust ? { poseAdjust } : {}),
    ...cures,
    onEvent: (name) => {
      events.push(name);
    },
  });
  return {
    character,
    root: made.root,
    bones: made.bones,
    layer,
    set,
    events,
    held,
    released,
    kept,
    lie(hips, at, spread = 0) {
      (made.bones.get('Hips') as Bone).quaternion.copy(hips);
      (made.bones.get('Hips') as Bone).position.copy(at);
      (made.bones.get('LeftArm') as Bone).quaternion.setFromAxisAngle(
        new Vector3(0, 0, 1),
        spread * DEG,
      );
      made.root.updateWorldMatrix(true, true);
    },
    frame() {
      layer.restore();
      // (a mixer writes only what changes: the stand-in writes the rest pose every frame,
      // which is what the layer's restore must have left for it)
      for (const [name, bone] of made.bones) {
        const r = rest.get(name);
        if (r === undefined) continue;
        bone.quaternion.copy(r.q);
        bone.position.copy(r.p);
      }
      layer.update(DT);
      layer.measure();
      made.root.updateWorldMatrix(true, true);
    },
    at(name) {
      return (made.bones.get(name) as Bone).getWorldPosition(new Vector3());
    },
  };
}

/**
 * A body lying on its back in the rig's frame, turned about the vertical.
 *
 * @param degrees The turn.
 * @returns The hips' rotation.
 */
const fallenOnBack = (degrees: number): Quaternion =>
  new Quaternion().setFromAxisAngle(Y, degrees * DEG).multiply(ON_BACK);

/**
 * A layer's state, read fresh (a frame may have changed it).
 *
 * @param layer The layer.
 * @returns Its state.
 */
const stateOf = (layer: GetUpLayer): string => layer.state;

describe('the get-up layer', () => {
  it('reads how the body lies off the bones, in the world', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    const read = s.layer.readLie();
    expect(read.lie).toBe('back');
    // the head points along -Z of the take, turned 40 degrees in the rig and 0.8 radians in the world
    expect(Math.abs(wrapAngle(read.heading - (Math.PI + 40 * DEG + 0.8)))).toBeLessThan(1e-4);
  });

  it('does nothing for a body no take fits: one that stands, or lies on a side', () => {
    const s = stage();
    expect(s.layer.begin()).toBe(false);
    expect(s.layer.state).toBe('idle');
    const onSide = fallenOnBack(0).multiply(new Quaternion().setFromAxisAngle(Y, -90 * DEG));
    s.lie(onSide, new Vector3(0, 0.2, 0));
    expect(s.layer.begin()).toBe(false);
    expect(s.layer.measures.lie).toBe('right');
    expect(s.layer.measures.take).toBe('');
    const before = (s.bones.get('Hips') as Bone).quaternion.clone();
    s.layer.update(DT);
    expect((s.bones.get('Hips') as Bone).quaternion.equals(before)).toBe(true);
    expect(s.events).toEqual([]);
  });

  it('starts from the fallen pose exactly, and eases into the take without a jump', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3), 90);
    const start = { hips: s.at('Hips'), hand: s.at('LeftHand'), head: s.at('Head') };
    expect(s.layer.begin()).toBe(true);
    expect(s.layer.state).toBe('entering');
    expect(s.layer.measures.take).toBe('up_from_back');
    s.frame();
    // the first frame written is the fallen pose (the blend has barely begun)
    expect(s.at('Hips').distanceTo(start.hips)).toBeLessThan(0.002);
    expect(s.at('LeftHand').distanceTo(start.hand)).toBeLessThan(0.004);
    expect(s.at('Head').distanceTo(start.head)).toBeLessThan(0.004);
    // and no point moves more than a few centimetres in any one frame of the whole get-up
    let last = { hips: s.at('Hips'), hand: s.at('LeftHand'), head: s.at('Head') };
    let most = 0;
    for (let i = 0; i < 400 && s.layer.state !== 'idle'; i++) {
      s.frame();
      const now = { hips: s.at('Hips'), hand: s.at('LeftHand'), head: s.at('Head') };
      most = Math.max(
        most,
        now.hips.distanceTo(last.hips),
        now.hand.distanceTo(last.hand),
        now.head.distanceTo(last.head),
      );
      last = now;
    }
    expect(s.layer.state).toBe('idle');
    // (the hand swings a quarter turn in to its side over the blend: under 4 cm a frame)
    expect(most).toBeLessThan(0.04);
  });

  it('sizes the blend by how far the furthest point travels', () => {
    const near = stage();
    near.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    near.layer.begin();
    expect(near.layer.measures.furthest).toBeLessThan(0.02);
    expect(near.layer.measures.blendSeconds).toBe(0.3);
    const far = stage();
    far.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3), 90);
    far.layer.begin();
    expect(far.layer.measures.furthest).toBeGreaterThan(0.6);
    expect(far.layer.measures.blendSeconds).toBeCloseTo(far.layer.measures.furthest / 0.9, 6);
    // it is entering for exactly that long
    let seconds = 0;
    while (far.layer.state === 'entering') {
      far.frame();
      seconds += DT;
    }
    expect(Math.abs(seconds - far.layer.measures.blendSeconds)).toBeLessThan(2 * DT);
  });

  it('lays the take over the body: it rises where it lies, on the floor under it, facing as the take does', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    const lying = s.at('Hips');
    const heading = s.layer.readLie().heading;
    s.layer.begin();
    while (s.layer.state === 'entering' || s.layer.state === 'rising') s.frame();
    expect(s.layer.state).toBe('handing');
    expect(s.events).toEqual(['started', 'up', 'stood']);
    // the take's hips never travel over the ground: it stands where it lay
    const standing = s.at('Hips');
    expect(Math.hypot(standing.x - lying.x, standing.z - lying.z)).toBeLessThan(0.01);
    // on the floor the rig stands on (0.5 up in the world): the hips at their standing height
    expect(standing.y).toBeCloseTo(0.5 + 0.95, 2);
    // the take lies with its head toward -Z and stands facing +Z: half a turn from the head's way
    expect(Math.abs(wrapAngle(s.layer.place[2] - (heading + Math.PI)))).toBeLessThan(0.01);
    // where it stands: the character's own place under the hips
    expect(Math.hypot(s.layer.place[0] - standing.x, s.layer.place[1] - standing.z)).toBeLessThan(
      0.01,
    );
    // both feet on the floor
    expect(s.at('LeftToeBase').y).toBeCloseTo(0.5 + 0.02, 2);
  });

  it('lays the character`s own pose adjustment on the take: the chest turned by exactly the record while it rises, every other joint and the hips as without', () => {
    const turn = new Quaternion().setFromAxisAngle(X, -3 * DEG);
    const record = parsePoseAdjust({
      version: 1,
      space: 'parent',
      adjust: { Chest: [turn.x, turn.y, turn.z, turn.w] },
    }) as PoseAdjustRecord;
    const plain = stage();
    const adjusted = stage(false, undefined, record);
    for (const s of [plain, adjusted]) {
      s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
      s.layer.begin();
    }
    const want = new Quaternion();
    const between = new Quaternion();
    const off = (a: Quaternion, b: Quaternion): number => {
      between.copy(b).invert().premultiply(a);
      return 2 * Math.asin(Math.min(1, Math.hypot(between.x, between.y, between.z)));
    };
    let rising = 0;
    while (plain.layer.state === 'entering' || plain.layer.state === 'rising') {
      plain.frame();
      adjusted.frame();
      expect(adjusted.layer.state).toBe(plain.layer.state);
      if (plain.layer.state !== 'rising') continue;
      rising += 1;
      // the chest: the take's own, turned by the record
      want.copy((plain.bones.get('Chest') as Bone).quaternion).premultiply(turn);
      expect(off((adjusted.bones.get('Chest') as Bone).quaternion, want)).toBeLessThan(1e-5);
      // the others, and where the hips are in the world: as without
      for (const name of ['LeftArm', 'RightArm', 'LeftLeg', 'RightShin'])
        expect(
          off(
            (adjusted.bones.get(name) as Bone).quaternion,
            (plain.bones.get(name) as Bone).quaternion,
          ),
        ).toBeLessThan(1e-6);
      expect(adjusted.at('Hips').distanceTo(plain.at('Hips'))).toBeLessThan(1e-6);
    }
    expect(rising).toBeGreaterThan(20);
    // (and it was really turned: 3 degrees from the plain body's chest)
    expect(
      off(
        (adjusted.bones.get('Chest') as Bone).quaternion,
        (plain.bones.get('Chest') as Bone).quaternion,
      ) / DEG,
    ).toBeGreaterThan(2.9);
  });

  it('holds the hands and the feet the take has planted, where the fallen body has them', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    const hand = s.at('LeftHand');
    s.layer.begin();
    s.frame();
    const left = s.held.filter((h) => h.limb === 0);
    expect(left.length).toBe(1);
    expect(Math.hypot(left[0].x - hand.x, left[0].z - hand.z)).toBeLessThan(1e-4);
    // on the floor (0.5 in the world), at the hand's own height over it
    expect(left[0].y).toBeGreaterThan(0.5);
    expect(left[0].y).toBeLessThan(0.5 + 0.12);
    // the same point every frame it stays planted
    for (let i = 0; i < 10; i++) s.frame();
    const later = s.held.filter((h) => h.limb === 0);
    expect(later[later.length - 1].x).toBeCloseTo(left[0].x, 6);
    expect(later[later.length - 1].z).toBeCloseTo(left[0].z, 6);
    // and it is let go when the take lifts it (the hands leave the floor as the body rises)
    while (s.layer.state !== 'handing') s.frame();
    expect(s.released).toContain(0);
    // the feet come down later and are held where they come down
    expect(s.held.some((h) => h.limb === 2)).toBe(true);
    expect(s.held.some((h) => h.limb === 3)).toBe(true);
  });

  it('lets nothing under the floor: a body the blend would sink is lifted clear, a hand kept on the floor', () => {
    const s = stage();
    // the physics left the hips 5 cm under the floor the rig stands on, and the left arm
    // swung down through it
    s.lie(fallenOnBack(40), new Vector3(0.6, -0.05, 0.3));
    (s.bones.get('LeftArm') as Bone).quaternion.setFromAxisAngle(X, 60 * DEG);
    s.root.updateWorldMatrix(true, true);
    expect(s.at('LeftHand').y).toBeLessThan(0.5 - 0.2);
    expect(s.layer.begin()).toBe(true);
    for (let i = 0; i < 6; i++) s.frame();
    // the hips: clear of the floor (0.5 in the world) by most of the flesh round them
    expect(s.at('Hips').y).toBeGreaterThan(0.5 + 0.04);
    for (let i = 0; i < 30; i++) {
      s.frame();
      expect(s.at('Hips').y).toBeGreaterThan(0.5 + 0.05);
      expect(s.at('Chest').y).toBeGreaterThan(0.5 + 0.05);
    }
    // the hand: asked to the floor, never under it, from the first frame
    const left = s.held.filter((h) => h.limb === 0);
    expect(left.length).toBeGreaterThan(0);
    for (const h of left) expect(h.y).toBeGreaterThan(0.5);
    // every hold of a get-up is eased in, the guard's too: asked at once it snapped the arm
    // on the real get-ups (up to 65 degrees in a frame), so none is
    expect(s.held.some((h) => h.atOnce)).toBe(false);
    // and a height is asked kept: that is the cure `handsOverFloor`, on by default
    expect(s.kept.length).toBeGreaterThan(0);
    // switched off, none is: the same body, the same frames
    const off = stage(false, undefined, undefined, { handsOverFloor: false });
    off.lie(fallenOnBack(40), new Vector3(0.6, -0.05, 0.3));
    (off.bones.get('LeftArm') as Bone).quaternion.setFromAxisAngle(X, 60 * DEG);
    off.root.updateWorldMatrix(true, true);
    expect(off.layer.begin()).toBe(true);
    for (let i = 0; i < 36; i++) off.frame();
    expect(off.held.filter((h) => h.limb === 0).length).toBeGreaterThan(0);
    expect(off.kept.length).toBe(0);
  });

  it('with handsOverFloor (the default), asks the hold to keep a limb it only keeps out of the floor over the floor, in height; switched off, none', () => {
    for (const cure of [undefined, true, 'not-just-held'] as const) {
      // (nothing said: the default, which is the whole form)
      const s = stage(
        false,
        undefined,
        undefined,
        cure === undefined ? {} : { handsOverFloor: cure },
      );
      const plain = stage(false, undefined, undefined, { handsOverFloor: false });
      for (const each of [s, plain]) {
        each.lie(fallenOnBack(40), new Vector3(0.6, -0.05, 0.3));
        (each.bones.get('LeftArm') as Bone).quaternion.setFromAxisAngle(X, 60 * DEG);
        each.root.updateWorldMatrix(true, true);
        expect(each.layer.begin()).toBe(true);
        for (let i = 0; i < 36; i++) each.frame();
      }
      // over the ground nothing changes: in the form for a limb not just held every hold
      // asked is the same as without the cure; in the whole form a limb whose plant is let
      // go is also kept out of the floor in that same frame, not the next (more holds asked)
      if (cure === 'not-just-held') {
        expect(s.held).toEqual(plain.held);
        expect(s.released).toEqual(plain.released);
      } else expect(s.held.length).toBeGreaterThanOrEqual(plain.held.length);
      // and each time the left hand is only kept out of the floor, the height of that very
      // hold is asked kept (over the floor, 0.5 in the world), still eased, never at once
      const left = s.kept.filter((k) => k.limb === 0);
      expect(left.length).toBeGreaterThan(0);
      for (const k of left) {
        expect(k.y).toBeGreaterThan(0.5);
        expect(k.fresh).toBe(cure === 'not-just-held');
        expect(s.held.some((h) => h.limb === 0 && h.y === k.y)).toBe(true);
      }
      expect(s.held.some((h) => h.atOnce)).toBe(false);
      // switched off no height is asked kept
      expect(plain.kept.length).toBe(0);
    }
  });

  /**
   * A stage whose body has just stood, its character put where the get-up says it stands (as
   * a host does), so the pose handed back to is the take's own last pose.
   *
   * @param cures The layer's switches.
   * @returns The stage, on the frame it stands, and where its feet stand in the world.
   */
  const stood = (
    cures: Pick<GetUpLayerOptions, 'feetStay' | 'footDown'>,
  ): Stage & { left: Vector3; right: Vector3 } => {
    const s = stage(false, undefined, undefined, cures);
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    s.layer.begin();
    while (s.layer.state !== 'handing') s.frame();
    const left = s.at('LeftFoot');
    const right = s.at('RightFoot');
    // (the host brings the entity where the character stands: `place` is in the world)
    s.character.position.set(s.layer.place[0], 0.5, s.layer.place[1]);
    s.character.rotation.y = s.layer.place[2];
    s.character.updateWorldMatrix(true, true);
    return { ...s, left, right };
  };

  it('with feetStay, a foot that stands when the body stands stays where it stood until what moves the body lifts it', () => {
    const down = [1, 1];
    const s = stood({ feetStay: true, footDown: (foot) => down[foot] });
    const { left, right } = s;
    let from = s.held.length;
    s.frame();
    // both feet are asked held where they stood over the ground (where the take's own
    // plant held them: within a centimetre of where the pose has them), at once
    const stays: { x: number; z: number }[] = [];
    for (const [limb, foot] of [
      [2, left],
      [3, right],
    ] as const) {
      const asked = s.held.slice(from).filter((h) => h.limb === limb);
      expect(asked.length).toBe(1);
      expect(Math.hypot(asked[0].x - foot.x, asked[0].z - foot.z)).toBeLessThan(0.01);
      expect(asked[0].atOnce).toBe(true);
      stays.push({ x: asked[0].x, z: asked[0].z });
    }
    expect(Array.from(s.layer.measures.holding)).toEqual([0, 0, 1, 1]);
    // the body walks off (the host moves it 10 cm on over the next two thirds of a second);
    // the feet are asked to the same two points every frame, through the blend and after it
    for (let i = 0; i < 40; i++) {
      s.character.position.x += 0.0025;
      s.character.updateWorldMatrix(true, true);
      from = s.held.length;
      s.frame();
      const asked = s.held.slice(from);
      expect(asked.filter((h) => h.limb === 2).length).toBe(1);
      for (const h of asked) {
        const stay = stays[h.limb - 2];
        expect(Math.hypot(h.x - stay.x, h.z - stay.z)).toBeLessThan(1e-6);
      }
      expect(stateOf(s.layer)).toBe('handing');
    }
    // (the blend itself is long over: nothing of the take is written any more)
    expect(s.layer.measures.handSeconds).toBeLessThan(0.6);
    // the walk lifts the right foot: it is let go, the left stays
    down[1] = 0;
    let released = s.released.length;
    from = s.held.length;
    s.frame();
    expect(s.released.slice(released)).toEqual([3]);
    expect(s.held.slice(from).map((h) => h.limb)).toEqual([2]);
    expect(stateOf(s.layer)).toBe('handing');
    // then the left: let go, never held again, and the hand-back ends once it has eased out
    down[0] = 0;
    released = s.released.length;
    s.frame();
    expect(s.released.slice(released)).toEqual([2]);
    down[0] = 1;
    down[1] = 1;
    from = s.held.length;
    let frames = 0;
    while (stateOf(s.layer) !== 'idle' && frames < 100) {
      s.frame();
      frames += 1;
    }
    expect(s.held.length).toBe(from);
    expect(frames).toBeGreaterThan(12);
    expect(frames).toBeLessThan(24);
    expect(s.events[s.events.length - 1]).toBe('done');
  });

  it('with feetStay, lets a foot go when its leg cannot reach it, and after a second and a half', () => {
    // the body is carried off faster than a leg follows: 1.5 cm a frame
    const s = stood({ feetStay: true, footDown: () => 1 });
    s.frame();
    expect(Array.from(s.layer.measures.holding)).toEqual([0, 0, 1, 1]);
    let frames = 0;
    while (s.layer.measures.holding[2] === 1 && frames < 100) {
      s.character.position.z += 0.015;
      s.character.updateWorldMatrix(true, true);
      s.frame();
      frames += 1;
    }
    // (a straight leg of 0.82 m reaches 13 cm over the ground before it is a centimetre short)
    expect(frames).toBeGreaterThan(4);
    expect(frames).toBeLessThan(20);
    expect(s.released).toContain(2);
    expect(s.released).toContain(3);
    // a body that goes nowhere: its feet stay a second and a half, no longer
    const still = stood({ feetStay: true, footDown: () => 1 });
    frames = 0;
    do {
      still.frame();
      frames += 1;
    } while (still.layer.measures.holding[2] === 1 && frames < 200);
    expect(frames * DT).toBeGreaterThan(1.45);
    expect(frames * DT).toBeLessThan(1.6);
    while (stateOf(still.layer) !== 'idle' && frames < 300) {
      still.frame();
      frames += 1;
    }
    expect(still.events[still.events.length - 1]).toBe('done');
  });

  it('with feetStay (the default where a foot can be asked about), a body nothing moves is handed back exactly as without it; switched off nobody is asked', () => {
    let asked = 0;
    let askedByDefault = 0;
    // (nothing said but who to ask: the default)
    const cured = stood({
      footDown: () => {
        askedByDefault += 1;
        return -1;
      },
    });
    const off = stood({
      feetStay: false,
      footDown: () => {
        asked += 1;
        return 1;
      },
    });
    // (nobody to ask: nothing is done about the feet)
    const plain = stood({});
    let frames = 0;
    while (stateOf(plain.layer) !== 'idle' && frames < 200) {
      for (const s of [cured, off, plain]) s.frame();
      frames += 1;
      for (const [name, bone] of plain.bones) {
        for (const s of [cured, off]) {
          expect((s.bones.get(name) as Bone).quaternion.equals(bone.quaternion)).toBe(true);
          expect((s.bones.get(name) as Bone).position.equals(bone.position)).toBe(true);
        }
      }
      expect(stateOf(cured.layer)).toBe(stateOf(plain.layer));
      expect(stateOf(off.layer)).toBe(stateOf(plain.layer));
    }
    expect(cured.held).toEqual(plain.held);
    expect(cured.released).toEqual(plain.released);
    expect(off.held).toEqual(plain.held);
    expect(cured.events).toEqual(plain.events);
    // (the switch off: what moves the body is never asked about its feet; by default it is)
    expect(asked).toBe(0);
    expect(askedByDefault).toBeGreaterThan(0);
  });

  it('with standOverFeet (the default), says it stands where the take leaves its feet; switched off, its hips', () => {
    // a take that ends with both thighs swung 20 degrees forward: its feet stand 28 cm ahead
    // of its hips (0.82 m of leg), where at rest they stand under them
    const json = file();
    const first = (json.takes as { frames: number; bones: Record<string, number[]> }[])[0];
    const swing = new Quaternion().setFromAxisAngle(X, -20 * DEG);
    for (const leg of ['LeftLeg', 'RightLeg'])
      for (let f = first.frames - 10; f < first.frames; f++)
        first.bones[leg].splice(f * 4, 4, swing.x, swing.y, swing.z, swing.w);
    const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
    const places: Float32Array[] = [];
    let yaw = 0;
    for (const standOverFeet of [false, true, undefined]) {
      const made = rig();
      const set = buildGetUps(data, parseGetUpSources(json).getups, rig().root);
      // (the middle between the ankles at rest: under the hips, as the hips are)
      expect(set.restFeet[0]).toBeCloseTo(set.restHips[0], 6);
      expect(set.restFeet[1]).toBeCloseTo(set.restHips[1], 6);
      (made.bones.get('Hips') as Bone).quaternion.copy(fallenOnBack(40));
      (made.bones.get('Hips') as Bone).position.set(0.6, 0.11, 0.3);
      made.root.updateWorldMatrix(true, true);
      const layer = createGetUpLayer({
        root: made.root,
        set,
        ...(standOverFeet !== undefined ? { standOverFeet } : {}),
      });
      expect(layer.begin()).toBe(true);
      places.push(Float32Array.from(layer.place));
      yaw = layer.measures.yaw;
    }
    // nothing said is the cure on: the same place to the last bit
    expect(Array.from(places[2])).toEqual(Array.from(places[1]));
    // the same facing; the place 28 cm on, the way the take's own forward lies over the body
    expect(places[1][2]).toBe(places[0][2]);
    const dx = places[1][0] - places[0][0];
    const dz = places[1][1] - places[0][1];
    const ahead = 0.82 * Math.sin(20 * DEG);
    expect(Math.hypot(dx, dz)).toBeCloseTo(ahead, 3);
    expect(dx).toBeCloseTo(ahead * Math.sin(yaw), 3);
    expect(dz).toBeCloseTo(ahead * Math.cos(yaw), 3);
  });

  it('hands back to the pose the character has: the last of the take dies away, then nothing is written', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    s.layer.begin();
    while (s.layer.state !== 'handing') s.frame();
    const stood = s.at('Hips');
    // the host brings the character's own place to where it stands
    s.character.position.x += s.layer.place[0] - s.root.getWorldPosition(new Vector3()).x;
    s.character.position.z += s.layer.place[1] - s.root.getWorldPosition(new Vector3()).z;
    s.character.rotation.y = s.layer.place[2];
    s.character.updateWorldMatrix(true, true);
    // the first frame handed back is drawn where the take left the body, whatever the host moved
    s.frame();
    expect(s.at('Hips').distanceTo(stood)).toBeLessThan(0.005);
    let frames = 1;
    while (stateOf(s.layer) === 'handing') {
      s.frame();
      frames += 1;
    }
    expect(s.layer.state).toBe('idle');
    expect(s.events).toEqual(['started', 'up', 'stood', 'done']);
    expect(Math.abs(frames * DT - s.layer.measures.handSeconds)).toBeLessThan(3 * DT);
    // nothing of the layer is on the bones: the character stands in its own stance
    s.frame();
    expect((s.bones.get('Hips') as Bone).quaternion.equals(new Quaternion())).toBe(true);
    expect((s.bones.get('Hips') as Bone).position.y).toBe(0.95);
    // (the take's stance was the character's own here: the hand-back had almost nothing to carry)
    expect(s.layer.measures.handDistance).toBeLessThan(0.02);
    expect(s.layer.measures.handSeconds).toBe(0.3);
  });

  it('takes its writing off the bones before the next frame, and lets go at once when cancelled', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    s.layer.begin();
    for (let i = 0; i < 20; i++) s.frame();
    const hips = s.bones.get('Hips') as Bone;
    expect(hips.position.y).not.toBe(0.95);
    s.layer.restore();
    // (what was under it: the stand-in mixer's rest pose)
    expect(hips.position.y).toBe(0.95);
    expect(hips.quaternion.equals(new Quaternion())).toBe(true);
    s.layer.cancel();
    expect(s.layer.state).toBe('idle');
    expect(s.events).toEqual(['started', 'cancelled']);
    expect(s.released.length).toBeGreaterThan(0);
  });

  it('plays the quick one when it is made for it, or asked', () => {
    const made = stage(true, 'quick');
    made.lie(fallenOnBack(0), new Vector3(0, 0.11, 0));
    made.layer.begin();
    expect(made.layer.measures.take).toBe('spring_from_back');
    expect(made.layer.measures.style).toBe('quick');
    const asked = stage(true);
    asked.lie(fallenOnBack(0), new Vector3(0, 0.11, 0));
    asked.layer.begin('quick');
    expect(asked.layer.measures.take).toBe('spring_from_back');
    const plain = stage(true);
    plain.lie(fallenOnBack(0), new Vector3(0, 0.11, 0));
    plain.layer.begin();
    expect(plain.layer.measures.take).toBe('up_from_back');
    expect(plain.layer.measures.style).toBe('ordinary');
    // asked of a set with no quick one: the ordinary one plays, and the measures say which
    const without = stage(false, 'quick');
    without.lie(fallenOnBack(0), new Vector3(0, 0.11, 0));
    expect(without.layer.begin()).toBe(true);
    expect(without.layer.measures.take).toBe('up_from_back');
    expect(without.layer.measures.style).toBe('ordinary');
  });

  it('allocates nothing per frame once it plays', () => {
    const s = stage();
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3), 90);
    s.layer.begin();
    for (let i = 0; i < 5; i++) s.frame();
    // (a rough guard: the same objects come back from the layer every frame)
    const place = s.layer.place;
    const measures = s.layer.measures;
    const read = s.layer.readLie();
    s.frame();
    expect(s.layer.place).toBe(place);
    expect(s.layer.measures).toBe(measures);
    expect(s.layer.readLie()).toBe(read);
  });
});

describe("where a get-up's body leaves the ground and where it is up", () => {
  it('reads both off the hips: on the ground under 30 % of where they stand, up from 85 % with both feet down', () => {
    const { set } = getUps(true);
    for (const clip of set.clips) {
      const last = clip.last - clip.first;
      const hips = (frame: number): number => clip.points[frame * GETUP_POINTS * 3 + 1];
      expect(clip.rise).toBeGreaterThan(0);
      expect(clip.up).toBeGreaterThan(clip.rise);
      expect(clip.up).toBeLessThan(last);
      // the last frame on the ground, and the first off it
      expect(hips(clip.rise)).toBeLessThan(GETUP_GROUND_SHARE * hips(last));
      expect(hips(clip.rise + 1)).toBeGreaterThanOrEqual(GETUP_GROUND_SHARE * hips(last));
      // up: from there to the end, never under 85 %; the frame before is under it
      for (let frame = clip.up; frame <= last; frame++)
        expect(hips(frame)).toBeGreaterThanOrEqual(GETUP_UP_SHARE * hips(last));
      expect(hips(clip.up - 1)).toBeLessThan(GETUP_UP_SHARE * hips(last));
    }
  });
});

describe('up and running', () => {
  // (every bone's turn and place, to the last bit)
  const poseOf = (s: Stage): number[] => {
    const out: number[] = [];
    for (const bone of s.bones.values())
      out.push(
        bone.quaternion.x,
        bone.quaternion.y,
        bone.quaternion.z,
        bone.quaternion.w,
        bone.position.x,
        bone.position.y,
        bone.position.z,
      );
    return out;
  };
  // (the frame of its take the body is at)
  const frameOf = (s: Stage): number => {
    const clip = s.set.clips.find((each) => each.name === s.layer.measures.take);
    if (!clip) throw new Error('no take');
    return s.layer.progress * (clip.last - clip.first);
  };
  const clipOf = (s: Stage): GetUpSet['clips'][number] => {
    const clip = s.set.clips.find((each) => each.name === s.layer.measures.take);
    if (!clip) throw new Error('no take');
    return clip;
  };

  it('says `up` once, when the body is up enough to be moved and before it stands; a get-up nobody takes is drawn to the last bit as with it switched off, where `up` is never said', () => {
    const on = stage();
    const off = stage(false, undefined, undefined, { upAndRunning: false });
    for (const s of [on, off]) {
      s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3), 30);
      s.layer.begin();
    }
    let upAt = -1;
    let frames = 0;
    while (stateOf(on.layer) !== 'idle' && frames < 600) {
      const before = on.events.length;
      on.frame();
      off.frame();
      frames += 1;
      expect(poseOf(on)).toEqual(poseOf(off));
      expect(on.layer.state).toBe(off.layer.state);
      expect(off.layer.movable).toBe(false);
      if (on.events.slice(before).includes('up')) {
        upAt = frames;
        // the frame it is said: the take still has the body, at its `up` frame
        expect(on.layer.state).toBe('rising');
        expect(on.layer.active).toBe(true);
        expect(on.layer.movable).toBe(true);
        expect(frameOf(on)).toBeGreaterThanOrEqual(clipOf(on).up);
        expect(frameOf(on)).toBeLessThan(clipOf(on).up + 1);
        expect(on.layer.measures.upSeconds).toBeCloseTo(frames * DT, 6);
      } else if (upAt < 0) expect(on.layer.movable).toBe(false);
    }
    expect(upAt).toBeGreaterThan(0);
    expect(on.events).toEqual(['started', 'up', 'stood', 'done']);
    expect(off.events).toEqual(['started', 'stood', 'done']);
    expect(on.layer.measures.releasedSeconds).toBe(-1);
    expect(off.layer.measures.upSeconds).toBe(-1);
    // switched off, a host's asks do nothing
    const again = stage(false, undefined, undefined, { upAndRunning: false });
    again.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3), 30);
    again.layer.begin();
    again.layer.hurry();
    expect(again.layer.measures.hurried).toBe(false);
    for (let i = 0; i < upAt + 2; i++) again.frame();
    expect(again.layer.release()).toBe(false);
    expect(again.layer.state).toBe('rising');
  });

  it('release: a move takes the body out of the rise, from where it is drawn; the legs die away first, the rest of the take plays on over the upper body, and it says where it stands NOW', () => {
    const turn = new Quaternion().setFromAxisAngle(X, 20 * DEG);
    const record = parsePoseAdjust({
      version: 1,
      space: 'parent',
      adjust: { Chest: [turn.x, turn.y, turn.z, turn.w] },
    }) as PoseAdjustRecord;
    const s = stage(false, undefined, record);
    s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    s.layer.begin();
    // not before it is up
    for (let i = 0; i < 10; i++) s.frame();
    expect(s.layer.release()).toBe(false);
    while (!s.layer.movable) s.frame();
    const frame = frameOf(s);
    const hips = s.at('Hips');
    const endPlace = [s.layer.place[0], s.layer.place[1]];
    const feet = s.at('LeftFoot').add(s.at('RightFoot')).multiplyScalar(0.5);
    expect(s.layer.release()).toBe(true);
    expect(s.layer.release()).toBe(false);
    expect(s.layer.state).toBe('handing');
    expect(s.layer.active).toBe(false);
    expect(s.events).toEqual(['started', 'up', 'stood']);
    expect(s.layer.measures.releasedSeconds).toBeGreaterThan(0);
    // where it stands now: over the middle of its feet as they are (the stick figure's feet
    // stand under its own place at rest), not where the take would have ended
    expect(Math.hypot(s.layer.place[0] - feet.x, s.layer.place[1] - feet.z)).toBeLessThan(0.01);
    expect(
      Math.hypot(s.layer.place[0] - endPlace[0], s.layer.place[1] - endPlace[1]),
    ).toBeGreaterThan(0.05);
    // the host brings the character's own place there, as after any get-up
    s.character.position.x += s.layer.place[0] - s.root.getWorldPosition(new Vector3()).x;
    s.character.position.z += s.layer.place[1] - s.root.getWorldPosition(new Vector3()).z;
    s.character.rotation.y = s.layer.place[2];
    s.character.updateWorldMatrix(true, true);
    // the next frame is drawn where the take has the body: no step (the take moves the hips
    // under 2 cm a frame here)
    s.frame();
    expect(s.at('Hips').distanceTo(hips)).toBeLessThan(0.02);
    // the take plays on under the hand-back
    const lower = s.layer.measures.handSeconds;
    let frames = 1;
    let legsDone = -1;
    const rest = new Quaternion();
    const chestOff = (): number =>
      2 * Math.acos(Math.min(1, Math.abs((s.bones.get('Chest') as Bone).quaternion.dot(rest))));
    let chestWhenLegsDone = 0;
    while (stateOf(s.layer) === 'handing' && frames < 200) {
      s.frame();
      frames += 1;
      const hipsBone = s.bones.get('Hips') as Bone;
      if (legsDone < 0 && hipsBone.quaternion.equals(rest) && hipsBone.position.y === 0.95) {
        legsDone = frames;
        chestWhenLegsDone = chestOff();
      }
    }
    expect(s.layer.state).toBe('idle');
    expect(s.events).toEqual(['started', 'up', 'stood', 'done']);
    // the hips and the legs are the character's own after the usual blend ...
    expect(Math.abs(legsDone * DT - lower)).toBeLessThan(3 * DT);
    // ... while the chest still carries the take (its own adjustment, 20 degrees, dying away)
    expect(chestWhenLegsDone).toBeGreaterThan(0.1 * DEG);
    expect(frames).toBeGreaterThan(legsDone);
    // and the whole lasts no longer than a second
    expect(frames * DT).toBeLessThanOrEqual(1 + 2 * DT);
    expect(frame).toBeGreaterThan(0);
    // nothing of the layer is left on the bones
    s.frame();
    expect((s.bones.get('Chest') as Bone).quaternion.equals(rest)).toBe(true);
  });

  it('hurry: with a move waiting the part on the ground lasts no longer than the shake-off; the body is carried from where it is drawn, without a step; a part already short enough is left as performed', () => {
    // (seconds until the hips leave the ground and until `up`, and the furthest the hips moved in a frame)
    const run = (s: Stage, hurry: boolean): { rise: number; up: number; step: number } => {
      s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
      const lying = s.at('Hips');
      s.layer.begin();
      if (hurry) s.layer.hurry();
      let rise = -1;
      let step = 0;
      let frames = 0;
      const last = lying.clone();
      while (!s.layer.movable && frames < 600) {
        s.frame();
        frames += 1;
        if (frames === 1) expect(s.at('Hips').distanceTo(lying)).toBeLessThan(0.01);
        step = Math.max(step, s.at('Hips').distanceTo(last));
        last.copy(s.at('Hips'));
        if (rise < 0 && frameOf(s) >= clipOf(s).rise) rise = frames * DT;
      }
      return { rise, up: frames * DT, step };
    };
    const plain = run(stage(), false);
    // the stick figure's take lies 0.3 s and is off the ground about 0.9 s after the asking:
    // inside the default shake-off of a second, so a hurry leaves it as performed
    const byDefault = stage();
    const same = run(byDefault, true);
    expect(byDefault.layer.measures.hurried).toBe(true);
    expect(byDefault.layer.measures.cut).toBe(0);
    expect(same).toEqual(plain);
    expect(plain.rise).toBeGreaterThan(0.6);
    // a shake-off of 0.3 s: off the ground by then (a frame or two late at most), up sooner
    // by as much, and no frame moves the hips further than the take itself does
    const short = stage(false, undefined, undefined, { shakeOff: 0.3 });
    const cut = run(short, true);
    expect(short.layer.measures.cut).toBeGreaterThan(0.2);
    expect(cut.rise).toBeLessThanOrEqual(0.3 + 3 * DT);
    expect(cut.rise).toBeGreaterThan(0.3 - 6 * DT);
    expect(plain.up - cut.up).toBeGreaterThan(plain.rise - 0.3 - 0.1);
    expect(cut.step).toBeLessThan(plain.step * 1.5);
    // none of it: the body is carried straight into the frame the rise begins at
    const none = stage(false, undefined, undefined, { shakeOff: 0 });
    none.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    none.layer.begin();
    none.layer.hurry();
    expect(frameOf(none)).toBeCloseTo(clipOf(none).rise, 6);
    expect(none.layer.state).toBe('entering');
    // asked again every frame (a stick held): nothing more is cut
    const held = stage(false, undefined, undefined, { shakeOff: 0.3 });
    held.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    held.layer.begin();
    held.layer.hurry();
    const first = held.layer.measures.cut;
    for (let i = 0; i < 80; i++) {
      held.frame();
      held.layer.hurry();
    }
    expect(held.layer.measures.cut).toBe(first);
    // ... also with no shake-off at all and a long way in (an arm swung out a quarter turn:
    // the blend is half a second): the body still gets up, as soon as with one ask
    const upAfter = (everyFrame: boolean): number => {
      const s = stage(false, undefined, undefined, { shakeOff: 0 });
      s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3), 90);
      s.layer.begin();
      s.layer.hurry();
      let frames = 0;
      while (!s.layer.movable && frames < 600) {
        s.frame();
        if (everyFrame) s.layer.hurry();
        frames += 1;
      }
      expect(s.layer.measures.blendSeconds).toBeGreaterThan(0.45);
      return frames;
    };
    expect(upAfter(true)).toBe(upAfter(false));
    expect(upAfter(true)).toBeLessThan(150);
    // asked late, with the shake-off long spent: carried into the rise from the pose drawn then
    const late = stage(false, undefined, undefined, { shakeOff: 0.1 });
    late.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
    late.layer.begin();
    for (let i = 0; i < 20; i++) late.frame();
    const drawn = late.at('Hips');
    late.layer.hurry();
    expect(frameOf(late)).toBeCloseTo(clipOf(late).rise, 6);
    late.frame();
    expect(late.at('Hips').distanceTo(drawn)).toBeLessThan(0.02);
  });

  it('riseRate: with a move waiting the rise is played that many times as fast from where the hips leave the ground; without one, as performed', () => {
    const seconds = (s: Stage, hurry: boolean): number => {
      s.lie(fallenOnBack(40), new Vector3(0.6, 0.11, 0.3));
      s.layer.begin();
      if (hurry) s.layer.hurry();
      let rise = -1;
      let frames = 0;
      while (!s.layer.movable && frames < 600) {
        s.frame();
        frames += 1;
        if (rise < 0 && frameOf(s) >= clipOf(s).rise) rise = frames;
      }
      return (frames - rise) * DT;
    };
    const performed = seconds(stage(), true);
    const twice = seconds(stage(false, undefined, undefined, { riseRate: 2 }), true);
    const unasked = seconds(stage(false, undefined, undefined, { riseRate: 2 }), false);
    expect(unasked).toBeCloseTo(performed, 6);
    expect(twice).toBeGreaterThan(performed / 2 - 2 * DT);
    expect(twice).toBeLessThan(performed / 2 + 2 * DT);
  });
});
