import { Bone, Matrix4, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { parseMotionSet } from '../motionData';
import {
  buildGetUps,
  chooseGetUp,
  GETUP_MODULE,
  GETUP_POINTS,
  parseGetUpSources,
  SOMA_GETUP_RIG,
  type GetUpClip,
  type GetUpSet,
} from './getUpData';
import {
  createGetUpLayer,
  type GetUpEventName,
  type GetUpHolds,
  type GetUpLayer,
  quickTurnSeconds,
} from './getUpLayer';

/**
 * The quick stand-up: which of a set's quick takes the get-up layer chooses when several lie
 * as the body lies, and when a get-up under way is changed for one (never slower).
 */
const FPS = 30;
const DT = 1 / 60;
const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);

/** A stick figure: each joint, its parent and where it stands against it at rest (metres). */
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
const MOVED = ['Hips', 'Chest', 'LeftArm', 'RightArm', 'LeftLeg', 'RightLeg'];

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

/** Lying on the back, the head toward -Z. */
const ON_BACK = new Quaternion().setFromAxisAngle(X, -90 * DEG);

/**
 * Lying on the back, rolled about the body's own length.
 *
 * @param degrees The roll: 0 on its back, 90 on its right side (60 is the edge between the two).
 * @returns The hips' turn.
 */
const lyingRolled = (degrees: number): Quaternion =>
  new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), degrees * DEG).multiply(ON_BACK);

/** How a synthetic get-up is made. */
interface Made {
  /** `quick` for a quick stand-up; absent: an ordinary get-up. */
  style?: 'quick';
  /** Seconds it lies before it rises. Default 0.5. */
  still?: number;
  /** Seconds the rise lasts. Default 1.5. */
  seconds?: number;
  /** The way it faces when it stands, degrees about +Y against the way its feet pointed. Default 0. */
  face?: number;
  /** Degrees its left arm is lifted off its side while it lies (another lying pose). Default 0. */
  arm?: number;
  /** Whether its file marks its rise as a stretch off the floor (`getup.air`): a spring. */
  air?: boolean;
  /** Degrees it lies rolled about its own length: 0 on its back, 90 on its right side. Default 0. */
  roll?: number;
}

/**
 * A synthetic get-up from the back (or rolled toward a side by `roll`): it lies for `still`
 * seconds, turns upright over `seconds`, and stands, facing `face`.
 *
 * @param name The take's name.
 * @param made How: see {@link Made}.
 * @returns The take as a file states it.
 */
function take(name: string, made: Made = {}): Record<string, unknown> {
  const still = made.still ?? 0.5;
  const seconds = made.seconds ?? 1.5;
  const frames = Math.round((still + seconds + 0.3) * FPS);
  const bones: Record<string, number[]> = {};
  for (const joint of MOVED) bones[joint] = [];
  const root: number[] = [];
  const upright = new Quaternion().setFromAxisAngle(Y, (made.face ?? 0) * DEG);
  const lifted = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (made.arm ?? 0) * DEG);
  const none = new Quaternion();
  const lying = lyingRolled(made.roll ?? 0);
  const q = new Quaternion();
  for (let f = 0; f < frames; f++) {
    const u = smooth(Math.min(1, Math.max(0, (f / FPS - still) / seconds)));
    for (const joint of MOVED) {
      if (joint === 'Hips') q.copy(lying).slerp(upright, u);
      else if (joint === 'LeftArm') q.copy(lifted).slerp(none, u);
      else q.identity();
      bones[joint].push(q.x, q.y, q.z, q.w);
    }
    root.push(0.2, 0.11 + (0.95 - 0.11) * u, -0.1);
  }
  return {
    name,
    module: GETUP_MODULE,
    fps: FPS,
    frames,
    bones,
    root,
    getup: {
      lying: 0.2,
      standing: still + seconds + 0.2,
      ...(made.style === 'quick' ? { style: 'quick' } : {}),
      ...(made.air === true ? { air: [still + 0.1, still + seconds - 0.1] } : {}),
    },
  };
}

/**
 * A synthetic take that ends in a run, lying as {@link take}'s do: up at 0.9 s, running steps
 * at 1.3, 1.6 and 1.9 s, 4 m/s along +Z.
 *
 * @returns The take as a file states it.
 */
function runTake(): Record<string, unknown> {
  const frames = Math.round(1.9 * FPS) + 1;
  const bones: Record<string, number[]> = {};
  for (const joint of MOVED) bones[joint] = [];
  const root: number[] = [];
  const q = new Quaternion();
  const upright = new Quaternion();
  let z = -0.1;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const u = smooth(Math.min(1, Math.max(0, (t - 0.5) / 0.4)));
    q.copy(ON_BACK).slerp(upright, u);
    for (const joint of MOVED) {
      if (joint === 'Hips') bones[joint].push(q.x, q.y, q.z, q.w);
      else bones[joint].push(0, 0, 0, 1);
    }
    z += (4 * Math.min(1, Math.max(0, (t - 0.5) / 0.8))) / FPS;
    root.push(0.2, 0.11 + (0.95 - 0.11) * u, z);
  }
  return {
    name: 'up_running',
    module: GETUP_MODULE,
    fps: FPS,
    frames,
    bones,
    root,
    getup: { lying: 0.2, standing: 1.9, style: 'run' },
    run: {
      hipsUp85: 0.9,
      footfalls: [1.3, 1.6, 1.9].map((t, k) => ({ t, foot: k % 2 === 0 ? 'left' : 'right' })),
      endSpeed: 4,
    },
  };
}

/**
 * A set of synthetic get-ups, read on a fresh rig.
 *
 * @param takes The takes, as a file states them.
 * @returns The set.
 */
function getUps(takes: Record<string, unknown>[]): GetUpSet {
  const json = { format: 'soma-motion', version: 1, name: 'getups-quick-test', takes };
  const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
  const sources = parseGetUpSources(json);
  expect(sources.refused).toEqual([]);
  const set = buildGetUps(data, sources.getups, rig().root);
  expect(set.refused).toEqual([]);
  return set;
}

/** A character with synthetic get-ups, lying where it fell. */
interface Stage {
  root: Object3D;
  bones: Map<string, Bone>;
  layer: GetUpLayer;
  set: GetUpSet;
  events: GetUpEventName[];
  /** One frame: the mixer's stand-in writes the rest pose, the layer updates. */
  frame(): void;
  /** A joint's place in the world. */
  at(name: string): Vector3;
  /** Every bone as it is drawn now: its turn against its parent, and its place against it. */
  drawn(): number[];
  /** A take of the set by its name. */
  clip(name: string): GetUpClip;
}

/**
 * A character at an odd place and facing, its body lying on its back turned `degrees`.
 *
 * @param set The get-ups.
 * @param upAndRunning Whether up and running is left on.
 * @param degrees The fallen body's turn about the vertical, in the character's frame.
 * @param roll Degrees the body lies rolled about its own length: 0 on its back, 90 on its right side.
 * @returns The stage.
 */
function stage(set: GetUpSet, upAndRunning = true, degrees = 25, roll = 0): Stage {
  const character = new Object3D();
  character.position.set(3, 0.5, -2);
  character.rotation.y = 0.8;
  const made = rig();
  character.add(made.root);
  const rest = new Map<string, { q: Quaternion; p: Vector3 }>();
  for (const [name, bone] of made.bones)
    rest.set(name, { q: bone.quaternion.clone(), p: bone.position.clone() });
  const hips = made.bones.get('Hips') as Bone;
  hips.quaternion.setFromAxisAngle(Y, degrees * DEG).multiply(lyingRolled(roll));
  hips.position.set(0.3, 0.11, 0.2);
  character.updateWorldMatrix(true, true);
  const events: GetUpEventName[] = [];
  const v = new Vector3();
  const holds: GetUpHolds = {
    hold: () => undefined,
    release: () => undefined,
    endOf: (_limb, out) => out,
  };
  const layer = createGetUpLayer({
    root: made.root,
    set,
    holds,
    ...(upAndRunning ? {} : { upAndRunning: false }),
    onEvent: (name) => {
      events.push(name);
    },
  });
  return {
    root: made.root,
    bones: made.bones,
    layer,
    set,
    events,
    frame() {
      layer.restore();
      for (const [name, bone] of made.bones) {
        const r = rest.get(name);
        if (r === undefined) continue;
        bone.quaternion.copy(r.q);
        bone.position.copy(r.p);
      }
      character.updateWorldMatrix(true, true);
      layer.update(DT);
      layer.measure();
      character.updateWorldMatrix(true, true);
    },
    at(name) {
      return (made.bones.get(name) as Bone).getWorldPosition(v.clone());
    },
    drawn() {
      const out: number[] = [];
      for (const bone of made.bones.values())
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
    },
    clip(name) {
      const found = set.clips.find((each) => each.name === name);
      if (found === undefined) throw new Error(`no take named ${name}`);
      return found;
    },
  };
}

/**
 * The way a take of a stage's set ends facing in the world, laid over the body as the take
 * in force is (the synthetic takes all lie alike, so each is laid by the same turn).
 *
 * @param made The stage, a get-up begun.
 * @param name The take.
 * @returns Radians about +Y.
 */
const facingOf = (made: Stage, name: string): number =>
  made.clip(name).endYaw + made.layer.measures.yaw;

/**
 * Play a stage on, the host saying every frame that a move waits, until the body is up.
 *
 * @param made The stage, a get-up begun.
 * @param each Called before every frame.
 * @returns The frames played.
 */
function playUntilUp(made: Stage, each: () => void = () => undefined): number {
  let frames = 0;
  for (; frames < 900 && !made.events.includes('up'); frames += 1) {
    each();
    made.layer.hurry();
    made.frame();
  }
  expect(made.events).toContain('up');
  return frames;
}

/**
 * The body's points over its own floor, read off the bones as the layer reads them (the
 * chains from the rig's root down, then into the world), for {@link chooseGetUp}.
 *
 * @param made The stage, lying.
 * @returns The points ({@link GETUP_POINTS} of them: x, y over the floor, z).
 */
function bodyPoints(made: Stage): Float32Array {
  made.root.updateWorldMatrix(true, false);
  const world = new Matrix4().copy(made.root.matrixWorld);
  const floor = new Vector3().setFromMatrixPosition(world).y;
  const turn = new Map<Object3D, Quaternion>();
  const place = new Map<Object3D, Vector3>();
  const read = (node: Object3D): void => {
    if (turn.has(node)) return;
    const parent = node.parent;
    if (parent !== null && parent !== made.root) {
      read(parent);
      const q = turn.get(parent) as Quaternion;
      turn.set(node, q.clone().multiply(node.quaternion));
      place.set(
        node,
        node.position
          .clone()
          .applyQuaternion(q)
          .add(place.get(parent) as Vector3),
      );
    } else {
      turn.set(node, node.quaternion.clone());
      place.set(node, node.position.clone());
    }
  };
  const out = new Float32Array(GETUP_POINTS * 3);
  for (const [p, name] of SOMA_GETUP_RIG.points.entries()) {
    const bone = made.bones.get(name) as Bone;
    read(bone);
    const v = (place.get(bone) as Vector3).clone().applyMatrix4(world);
    out[p * 3] = v.x;
    out[p * 3 + 1] = v.y;
    out[p * 3 + 2] = v.z;
  }
  for (let p = 0; p < GETUP_POINTS; p++) out[p * 3 + 1] -= floor;
  return out;
}

describe('the get-up layer, with several quick stand-ups that lie as the body lies', () => {
  it('reads each quick take`s end facing and how soon it is up', () => {
    const set = getUps([
      take('up_from_back'),
      take('quick_left', { style: 'quick', seconds: 0.8, face: 60 }),
      take('quick_right', { style: 'quick', seconds: 0.8, face: -60 }),
      take('quick_fast', { style: 'quick', seconds: 0.5, face: 10 }),
    ]);
    expect(set.clips.map((clip) => `${clip.name}:${clip.lie}:${clip.style}`)).toEqual([
      'up_from_back:back:ordinary',
      'quick_left:back:quick',
      'quick_right:back:quick',
      'quick_fast:back:quick',
    ]);
    // where each ends facing, against the way its feet pointed while it lay
    expect(set.clips.map((clip) => Math.round(clip.endYaw / DEG) + 0)).toEqual([0, 60, -60, 10]);
    // up (the hips at 85 % of where they stand, the feet on the floor): the frames from its
    // lying frame; the ordinary take 1.2 s, the two that rise over 0.8 s 0.8 s, the fast one 0.6 s
    expect(set.clips.map((clip) => clip.up)).toEqual([36, 24, 24, 18]);
  });

  it('asked a way, takes the one that ends facing that way, whichever of the two it is and in whichever order the set holds them', () => {
    for (const order of [
      ['quick_left', 'quick_right'],
      ['quick_right', 'quick_left'],
    ]) {
      const set = getUps([
        take('up_from_back'),
        ...order.map((name) =>
          take(name, { style: 'quick', seconds: 0.8, face: name === 'quick_left' ? 60 : -60 }),
        ),
      ]);
      const learn = stage(set);
      expect(learn.layer.begin('quick')).toBe(true);
      for (const name of order) {
        const facing = facingOf(learn, name);
        for (const off of [-40, 0, 40]) {
          // asked from the start
          const made = stage(set);
          expect(made.layer.begin('quick', { toward: facing + off * DEG })).toBe(true);
          expect(made.layer.measures.take).toBe(name);
          expect(made.layer.measures.style).toBe('quick');
          // where it will stand, it faces the way the take ends
          expect(Math.cos(made.layer.place[2] - facing)).toBeGreaterThan(0.9999);
          // and asked of an ordinary get-up that has begun
          const changed = stage(set);
          expect(changed.layer.begin()).toBe(true);
          expect(changed.layer.measures.take).toBe('up_from_back');
          expect(changed.layer.switchTo('quick', { toward: facing + off * DEG })).toBe(true);
          expect(changed.layer.measures.take).toBe(name);
          expect(changed.layer.measures.switched).toBe(true);
        }
      }
    }
  });

  it('sent to a SPOT, takes the one that ends facing the spot as seen from where the body LIES, whatever way is said beside it (a host`s own place for the character is not under the body)', () => {
    const set = getUps([
      take('up_from_back'),
      take('quick_left', { style: 'quick', seconds: 0.8, face: 60 }),
      take('quick_right', { style: 'quick', seconds: 0.8, face: -60 }),
    ]);
    const learn = stage(set);
    expect(learn.layer.begin('quick')).toBe(true);
    for (const name of ['quick_left', 'quick_right']) {
      const facing = facingOf(learn, name);
      const other = facingOf(learn, name === 'quick_left' ? 'quick_right' : 'quick_left');
      const made = stage(set);
      const hips = (made.bones.get('Hips') as Bone).getWorldPosition(new Vector3());
      // a spot 2 m from the body the way this take ends facing; the way said beside it is
      // the OTHER take's (what a host 3 m off to that side would have measured)
      const spot = [hips.x + 2 * Math.sin(facing), hips.z + 2 * Math.cos(facing)] as const;
      expect(made.layer.begin('quick', { spot, toward: other })).toBe(true);
      expect(made.layer.measures.take).toBe(name);
      const changed = stage(set);
      expect(changed.layer.begin()).toBe(true);
      expect(changed.layer.switchTo('quick', { spot, toward: other })).toBe(true);
      expect(changed.layer.measures.take).toBe(name);
    }
  });

  it('reckons what a turn on the spot costs before the first step: nothing under 35 degrees, a quarter of a second from there rising to 0.55 s for a turn right round', () => {
    expect(quickTurnSeconds(0)).toBe(0);
    expect(quickTurnSeconds(22 * DEG)).toBe(0);
    expect(quickTurnSeconds(35 * DEG)).toBe(0);
    expect(quickTurnSeconds(36 * DEG)).toBeGreaterThan(0.25);
    expect(quickTurnSeconds(36 * DEG)).toBeLessThan(0.26);
    // (the stage: a spot 90 degrees to a side costs 0.34 to 0.38 s more than one ahead; a
    // spot behind 0.50 to 0.58 s more)
    expect(quickTurnSeconds(90 * DEG)).toBeGreaterThan(0.34);
    expect(quickTurnSeconds(90 * DEG)).toBeLessThan(0.38);
    expect(quickTurnSeconds(-90 * DEG)).toBe(quickTurnSeconds(90 * DEG));
    expect(quickTurnSeconds(180 * DEG)).toBeCloseTo(0.55, 6);
    expect(quickTurnSeconds(270 * DEG)).toBeCloseTo(0.55, 6);
  });

  it('asked a way, takes the one that has the body taking its first step that way soonest: the seconds until it is up and the seconds its end facing leaves to turn on the spot; a take up 0.2 s sooner is taken though it ends facing up to 30 degrees off the way, and left when it ends a quarter turn or more off', () => {
    for (const [apart, taken] of [
      [10, 'quick_fast'],
      [14, 'quick_fast'],
      [20, 'quick_fast'],
      [30, 'quick_fast'],
      [90, 'quick_slow'],
      [140, 'quick_slow'],
      [180, 'quick_slow'],
    ] as const) {
      const set = getUps([
        take('up_from_back'),
        take('quick_slow', { style: 'quick', seconds: 0.8, face: 0 }),
        take('quick_fast', { style: 'quick', seconds: 0.5, face: apart }),
      ]);
      // (the faster one is up 5 or 6 frames sooner: about 0.2 s. A turn of 30 degrees costs
      // nothing, a quarter turn 0.36 s, a turn right round 0.55 s.)
      expect(set.clips[1].up - set.clips[2].up).toBeGreaterThanOrEqual(5);
      expect(set.clips[1].up - set.clips[2].up).toBeLessThanOrEqual(6);
      const learn = stage(set);
      learn.layer.begin('quick');
      // the way asked: exactly where the slower one ends facing
      const made = stage(set);
      expect(made.layer.begin('quick', { toward: facingOf(learn, 'quick_slow') })).toBe(true);
      expect(made.layer.measures.take, `${String(apart)} degrees apart`).toBe(taken);
      // and exactly where the faster one ends facing: the faster one, always
      const other = stage(set);
      expect(other.layer.begin('quick', { toward: facingOf(learn, 'quick_fast') })).toBe(true);
      expect(other.layer.measures.take).toBe('quick_fast');
    }
    // a take up nearly half a second sooner (12 to 15 frames) is worth a quarter turn (0.36 s),
    // and not a turn right round (0.55 s)
    for (const [apart, taken] of [
      [90, 'quick_faster'],
      [180, 'quick_slow'],
    ] as const) {
      const set = getUps([
        take('up_from_back'),
        take('quick_slow', { style: 'quick', seconds: 1.1, face: 0 }),
        take('quick_faster', { style: 'quick', seconds: 0.4, face: apart }),
      ]);
      expect(set.clips[1].up - set.clips[2].up).toBeGreaterThanOrEqual(12);
      expect(set.clips[1].up - set.clips[2].up).toBeLessThanOrEqual(15);
      const learn = stage(set);
      learn.layer.begin('quick');
      const made = stage(set);
      expect(made.layer.begin('quick', { toward: facingOf(learn, 'quick_slow') })).toBe(true);
      expect(made.layer.measures.take, `${String(apart)} degrees apart`).toBe(taken);
    }
    // two that are up in the same frame: the one that leaves clearly less to turn, though
    // neither turn costs anything (5 and 30 degrees off the way)
    const pair = getUps([
      take('up_from_back'),
      take('quick_far', { style: 'quick', seconds: 0.8, face: 30 }),
      take('quick_near', { style: 'quick', seconds: 0.8, face: -5 }),
    ]);
    const learn = stage(pair);
    learn.layer.begin('quick');
    const between = stage(pair);
    expect(between.layer.begin('quick', { toward: facingOf(learn, 'quick_near') + 5 * DEG })).toBe(
      true,
    );
    expect(between.layer.measures.take).toBe('quick_near');
  });

  it('asked no way, takes the one that is up soonest, whatever way it ends facing; of two up at the same frame, the nearer lying pose', () => {
    const set = getUps([
      take('up_from_back'),
      take('quick_slow', { style: 'quick', seconds: 0.8, face: 0 }),
      take('quick_fast', { style: 'quick', seconds: 0.5, face: 120 }),
    ]);
    const made = stage(set);
    expect(made.layer.begin('quick')).toBe(true);
    expect(made.layer.measures.take).toBe('quick_fast');
    // two up at the same frame, one lying with its left arm lifted off its side: the body's
    // arms lie at its sides, so the other is the nearer pose, in either order
    for (const order of [
      ['quick_arm', 'quick_plain'],
      ['quick_plain', 'quick_arm'],
    ]) {
      const pair = getUps([
        take('up_from_back'),
        ...order.map((name) =>
          take(name, { style: 'quick', seconds: 0.8, arm: name === 'quick_arm' ? 70 : 0 }),
        ),
      ]);
      expect(pair.clips[1].up).toBe(pair.clips[2].up);
      const lying = stage(pair);
      expect(lying.layer.begin('quick')).toBe(true);
      expect(lying.layer.measures.take).toBe('quick_plain');
      expect(lying.layer.measures.distance).toBeLessThan(0.01);
      // (and with a way asked both end facing alike: the same)
      const asked = stage(pair);
      expect(asked.layer.begin('quick', { toward: 2 })).toBe(true);
      expect(asked.layer.measures.take).toBe('quick_plain');
    }
  });

  it('a quick take that springs (its file marks a stretch off the floor) is taken before one that keeps a foot on the floor only when it is up a fifth of a second or more sooner', () => {
    for (const [seconds, sooner, taken] of [
      [0.55, 2, 'quick_down'],
      [0.45, 5, 'quick_down'],
      [0.4, 6, 'quick_spring'],
      [0.3, 8, 'quick_spring'],
    ] as const) {
      const set = getUps([
        take('up_from_back'),
        take('quick_spring', { style: 'quick', seconds, air: true }),
        take('quick_down', { style: 'quick', seconds: 0.8 }),
      ]);
      expect(set.clips.map((clip) => clip.springs)).toEqual([false, true, false]);
      // (frames the spring is up sooner than the other: 6 frames are a fifth of a second)
      expect(set.clips[2].up - set.clips[1].up, `rising over ${String(seconds)} s`).toBe(sooner);
      for (const way of [undefined, { toward: 0.4 }]) {
        const made = stage(set);
        expect(made.layer.begin('quick', way)).toBe(true);
        expect(made.layer.measures.take, `up ${String(sooner)} frames sooner`).toBe(taken);
      }
    }
    // two springs, none that keeps a foot down: the one up sooner, as ever
    const springs = getUps([
      take('up_from_back'),
      take('spring_slow', { style: 'quick', seconds: 0.8, air: true }),
      take('spring_fast', { style: 'quick', seconds: 0.7, air: true }),
    ]);
    const made = stage(springs);
    expect(made.layer.begin('quick')).toBe(true);
    expect(made.layer.measures.take).toBe('spring_fast');
  });

  it('a body lying just either side of the edge between a side and the back gets the quick take that lies as IT is read, never one of the other way of lying, from the start and by a change', () => {
    // the quick take from a side lies near that edge itself (rolled 70 degrees: its chest
    // faces up 0.34, the edge is 0.50 at 60 degrees), as the performed one does
    const set = getUps([
      take('up_from_back'),
      take('up_from_side', { roll: 90 }),
      take('quick_back', { style: 'quick', seconds: 0.5 }),
      take('quick_side', { style: 'quick', seconds: 0.5, roll: 70 }),
    ]);
    expect(set.clips.map((clip) => `${clip.name}:${clip.lie}`)).toEqual([
      'up_from_back:back',
      'up_from_side:right',
      'quick_back:back',
      'quick_side:right',
    ]);
    for (const [roll, lie, ordinary, quick] of [
      [50, 'back', 'up_from_back', 'quick_back'],
      [58, 'back', 'up_from_back', 'quick_back'],
      [62, 'right', 'up_from_side', 'quick_side'],
      [70, 'right', 'up_from_side', 'quick_side'],
    ] as const) {
      const asked = stage(set, true, 25, roll);
      expect(asked.layer.readLie().lie, `rolled ${String(roll)} degrees`).toBe(lie);
      expect(asked.layer.begin('quick', { toward: 1 })).toBe(true);
      expect(asked.layer.measures.take).toBe(quick);
      const changed = stage(set, true, 25, roll);
      expect(changed.layer.begin()).toBe(true);
      expect(changed.layer.measures.take).toBe(ordinary);
      expect(changed.layer.switchTo('quick', { toward: 1 })).toBe(true);
      expect(changed.layer.measures.take).toBe(quick);
      expect(changed.layer.measures.quickGain).toBeGreaterThan(0.2);
      // (the pose it is carried into is near: under a quarter of a metre off, a point's mean)
      expect(changed.layer.measures.distance).toBeLessThan(0.25);
    }
  });

  it('a set with ONE quick take chooses as `chooseGetUp` does: the same take, the same turn and pose distance to the last bit, and the bones the same in every frame of a whole get-up, with a way asked and without', () => {
    const set = getUps([
      take('up_from_back'),
      take('quick_only', { style: 'quick', seconds: 0.8, face: 40 }),
    ]);
    // what `chooseGetUp` finds for the body as the layer reads it
    const lying = stage(set);
    const fit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
    const chosen = chooseGetUp(set, bodyPoints(lying), 'back', 'quick', 0.5, fit);
    expect(set.clips[chosen].name).toBe('quick_only');
    const rows: number[][][] = [];
    for (const way of [undefined, { toward: 1.234 }, { toward: -2.5 }]) {
      const made = stage(set);
      expect(made.layer.begin('quick', way)).toBe(true);
      expect(made.layer.measures.take).toBe('quick_only');
      expect(made.layer.measures.yaw).toBe(fit.yaw);
      expect(made.layer.measures.distance).toBe(fit.distance);
      expect(made.layer.measures.furthest).toBe(fit.furthest);
      const row: number[][] = [];
      for (let i = 0; i < 900 && made.layer.state !== 'idle'; i += 1) {
        made.frame();
        row.push(made.drawn());
      }
      expect(made.layer.state).toBe('idle');
      expect(row.length).toBeGreaterThan(100);
      rows.push(row);
    }
    expect(rows[1]).toEqual(rows[0]);
    expect(rows[2]).toEqual(rows[0]);
  });
});

describe('the get-up layer changes a get-up under way for a quick stand-up only when it is never slower', () => {
  /**
   * An ordinary get-up from the back (up 1.2 s after its lying frame) and one quick take.
   *
   * @param still Seconds the quick take lies before it rises.
   * @param seconds Seconds its rise lasts.
   * @returns The set.
   */
  const withQuick = (still: number, seconds: number): GetUpSet =>
    getUps([take('up_from_back'), take('up_quick', { style: 'quick', still, seconds, face: 30 })]);

  it('a quick take that is up LATER than the ordinary one (as the tracked set`s spring is) is never changed to: `switchTo` answers false, and every frame of the whole get-up is drawn bone for bone as without the call, with a move waiting and with none', () => {
    // it lies 1.2 s and rises over 1.2 s: up 1.73 s after its lying frame, against 1.2 s
    const set = withQuick(1.2, 1.2);
    expect(set.clips.map((clip) => clip.up)).toEqual([36, 52]);
    for (const hurried of [true, false]) {
      const rows: number[][][] = [];
      for (const asks of [true, false]) {
        const made = stage(set);
        expect(made.layer.begin()).toBe(true);
        const row: number[][] = [];
        for (let i = 0; i < 900 && made.layer.state !== 'idle'; i += 1) {
          if (asks) expect(made.layer.switchTo('quick', { toward: 0.3 })).toBe(false);
          if (hurried) made.layer.hurry();
          made.frame();
          row.push(made.drawn());
          expect(made.layer.measures.take).toBe('up_from_back');
          expect(made.layer.measures.switched).toBe(false);
          expect(made.layer.measures.quickGain).toBe(0);
        }
        expect(made.layer.state).toBe('idle');
        expect(made.layer.measures.hurried).toBe(hurried);
        expect(row.length).toBeGreaterThan(100);
        rows.push(row);
      }
      expect(rows[0]).toEqual(rows[1]);
    }
  });

  it('changes only for a gain of a fifth of a second or more: a quick take up about 0.1 s sooner is left, one up about 0.3 s sooner is taken', () => {
    /**
     * Seconds until up, measured, a move waiting from the first frame.
     *
     * @param set The set.
     * @returns The ordinary take's, and the quick one's when it is asked from the start.
     */
    const measured = (set: GetUpSet): [number, number] => {
      const plain = stage(set);
      plain.layer.begin();
      playUntilUp(plain);
      const quick = stage(set);
      quick.layer.begin('quick');
      playUntilUp(quick);
      return [plain.layer.measures.upSeconds, quick.layer.measures.upSeconds];
    };
    // (the ordinary take is up 1.2 s after its lying frame; these two 1.1 s and 0.93 s after theirs)
    const little = withQuick(0.5, 1.35);
    const [plainUp, littleUp] = measured(little);
    expect(plainUp - littleUp).toBeGreaterThan(0.05);
    expect(plainUp - littleUp).toBeLessThan(0.18);
    const left = stage(little);
    left.layer.begin();
    expect(left.layer.switchTo('quick')).toBe(false);
    expect(left.layer.measures.take).toBe('up_from_back');
    const much = withQuick(0.5, 1.05);
    const [, muchUp] = measured(much);
    expect(plainUp - muchUp).toBeGreaterThan(0.22);
    expect(plainUp - muchUp).toBeLessThan(0.4);
    const taken = stage(much);
    taken.layer.begin();
    expect(taken.layer.switchTo('quick')).toBe(true);
    expect(taken.layer.measures.take).toBe('up_quick');
    // what it reckoned is what is measured, within three frames
    expect(Math.abs(taken.layer.measures.quickGain - (plainUp - muchUp))).toBeLessThan(0.05);
  });

  it('is never changed for a take LATER TO THE FIRST STEP: a quick take up about 0.3 s sooner that ends facing away from the way asked (its turn on the spot costs more than it gains) is left, and every frame is drawn as without the asking; the same take is taken when the way asked is the way it ends facing, when both leave the same to turn, and when no way is asked', () => {
    // the ordinary take ends facing the way its feet pointed; the quick one right round
    const set = getUps([
      take('up_from_back'),
      take('up_quick', { style: 'quick', still: 0.5, seconds: 1.05, face: 180 }),
    ]);
    const taken = (way: (made: Stage) => { toward: number } | undefined): Stage => {
      const made = stage(set);
      expect(made.layer.begin()).toBe(true);
      expect(made.layer.switchTo('quick', way(made))).toBe(true);
      expect(made.layer.measures.take).toBe('up_quick');
      return made;
    };
    const free = taken(() => undefined);
    const gain = free.layer.measures.quickGain;
    expect(gain).toBeGreaterThan(0.22);
    expect(gain).toBeLessThan(0.4);
    // (a turn right round costs 0.55 s: more than the gain)
    expect(quickTurnSeconds(Math.PI)).toBeGreaterThan(gain);
    taken((made) => ({ toward: facingOf(made, 'up_quick') }));
    taken((made) => ({ toward: facingOf(made, 'up_from_back') + Math.PI / 2 }));
    const rows: number[][][] = [];
    for (const asks of [true, false]) {
      const made = stage(set);
      expect(made.layer.begin()).toBe(true);
      const row: number[][] = [];
      for (let i = 0; i < 900 && made.layer.state !== 'idle'; i += 1) {
        if (asks) {
          const toward = facingOf(made, 'up_from_back');
          expect(made.layer.switchTo('quick', { toward })).toBe(false);
        }
        made.layer.hurry();
        made.frame();
        row.push(made.drawn());
        expect(made.layer.measures.take).toBe('up_from_back');
        expect(made.layer.measures.switched).toBe(false);
        expect(made.layer.measures.quickGain).toBe(0);
      }
      expect(row.length).toBeGreaterThan(60);
      rows.push(row);
    }
    expect(rows[0]).toEqual(rows[1]);
  });

  it('of SEVERAL quick takes, when the only one a fifth of a second sooner up ends facing away from the way asked, nothing changes (it was taken before: up sooner, later to the first step); asked the way it ends facing, it is taken', () => {
    const set = getUps([
      take('up_from_back'),
      take('quick_away', { style: 'quick', still: 0.5, seconds: 1.05, face: 180 }),
      take('quick_little', { style: 'quick', still: 0.5, seconds: 1.35 }),
    ]);
    const left = stage(set);
    expect(left.layer.begin()).toBe(true);
    expect(left.layer.switchTo('quick', { toward: facingOf(left, 'up_from_back') })).toBe(false);
    expect(left.layer.measures.take).toBe('up_from_back');
    expect(left.layer.measures.switched).toBe(false);
    const made = stage(set);
    expect(made.layer.begin()).toBe(true);
    expect(made.layer.switchTo('quick', { toward: facingOf(made, 'quick_away') })).toBe(true);
    expect(made.layer.measures.take).toBe('quick_away');
  });

  it('a quick take that is up sooner is changed to from the pose drawn, with no jump; `quickGain` says the seconds gained, and the get-up`s clock runs on from the first asking', () => {
    // it lies 0.2 s and rises over half a second: up 0.5 s after its lying frame, against 1.2 s
    const set = withQuick(0.4, 0.5);
    // against it: the ordinary take to `up`, a move waiting from the same frame
    const plain = stage(set);
    plain.layer.begin();
    for (let i = 0; i < 12; i += 1) plain.frame();
    const plainFrames = 12 + playUntilUp(plain);
    expect(plain.layer.measures.take).toBe('up_from_back');
    expect(plain.layer.measures.upSeconds).toBeCloseTo(plainFrames * DT, 6);

    const made = stage(set);
    expect(made.layer.begin()).toBe(true);
    for (let i = 0; i < 12; i += 1) made.frame();
    expect(made.layer.state).toBe('entering');
    const hipsWas = made.at('Hips');
    const chestWas = made.at('Chest');
    expect(made.layer.switchTo('quick', { toward: 1 })).toBe(true);
    expect(made.layer.measures.take).toBe('up_quick');
    expect(made.layer.measures.style).toBe('quick');
    expect(made.layer.measures.switched).toBe(true);
    const gain = made.layer.measures.quickGain;
    expect(gain).toBeGreaterThan(0.2);
    // (asked again: it has a quick take already)
    expect(made.layer.switchTo('quick', { toward: 1 })).toBe(false);
    // no jump: the pose drawn is carried into the new take
    made.layer.hurry();
    made.frame();
    expect(made.at('Hips').distanceTo(hipsWas)).toBeLessThan(0.03);
    expect(made.at('Chest').distanceTo(chestWas)).toBeLessThan(0.03);
    let hop = 0;
    const last = made.at('Hips');
    const frames =
      13 +
      playUntilUp(made, () => {
        hop = Math.max(hop, made.at('Hips').distanceTo(last));
        last.copy(made.at('Hips'));
      });
    // (never more than a body rising over half a second moves in a frame)
    expect(hop).toBeLessThan(0.06);
    // the clock ran on: `up` is counted from the first asking, and said once, after one `started`
    expect(made.layer.measures.upSeconds).toBeCloseTo(frames * DT, 6);
    expect(made.events).toEqual(['started', 'up']);
    // the seconds gained, as reckoned at the change: what is measured, within three frames
    const measuredGain = plain.layer.measures.upSeconds - made.layer.measures.upSeconds;
    expect(measuredGain).toBeGreaterThan(0.45);
    expect(Math.abs(gain - measuredGain)).toBeLessThan(0.05);
    expect(made.layer.measures.quickGain).toBe(gain);
    // floored again where it stands: a new get-up begins with nothing gained
    made.layer.cancel();
    const hips = made.bones.get('Hips') as Bone;
    hips.quaternion.setFromAxisAngle(Y, 25 * DEG).multiply(ON_BACK);
    hips.position.set(0.3, 0.11, 0.2);
    made.root.updateWorldMatrix(true, true);
    expect(made.layer.begin()).toBe(true);
    expect(made.layer.measures.take).toBe('up_from_back');
    expect(made.layer.measures.switched).toBe(false);
    expect(made.layer.measures.quickGain).toBe(0);
  });

  it('is not changed once the body is up, nor with up and running switched off, nor away from a take that ends in a run', () => {
    const set = withQuick(0.4, 0.5);
    // up already: the take it has is kept
    const up = stage(set);
    up.layer.begin();
    playUntilUp(up);
    expect(up.layer.switchTo('quick')).toBe(false);
    expect(up.layer.measures.take).toBe('up_from_back');
    // up and running switched off: nothing is ever changed
    const off = stage(set, false);
    off.layer.begin();
    expect(off.layer.switchTo('quick')).toBe(false);
    expect(off.layer.measures.take).toBe('up_from_back');
    // a take that ends in a run has the body: it is not left for a quick stand-up
    const running = getUps([
      take('up_from_back'),
      take('up_quick', { style: 'quick', still: 0.4, seconds: 0.3 }),
      runTake(),
    ]);
    const made = stage(running);
    expect(made.layer.begin('run')).toBe(true);
    expect(made.layer.runs).toBe(true);
    expect(made.layer.switchTo('quick', { toward: 0 })).toBe(false);
    expect(made.layer.measures.take).toBe('up_running');
    expect(made.layer.measures.switched).toBe(false);
  });

  it('of SEVERAL quick takes a get-up under way is changed for the one that has the body up soonest FROM THE POSE NOW, its way in counted: a take that is soonest by its own frames but lies furthest (so its way in makes it no gain) is left out before the choice, and the next is taken; where none is a fifth of a second sooner nothing changes', () => {
    // `quick_far` is up at its frame 22, sooner than any other by its own frames, but it
    // lies with an arm lifted right over: the way into it is long. `quick_near` lies as the
    // body lies and is up at its frame 24; `quick_late` at its frame 28.
    const far = take('quick_far', { style: 'quick', still: 0.4, seconds: 0.9, arm: 170 });
    const near = take('quick_near', { style: 'quick', still: 0.4, seconds: 1.0 });
    const late = take('quick_late', { style: 'quick', still: 0.4, seconds: 1.2 });
    for (const order of [
      [far, near, late],
      [late, near, far],
    ]) {
      const set = getUps([take('up_from_back'), ...order]);
      const ups = new Map(set.clips.map((clip) => [clip.name, clip.up]));
      expect(ups.get('quick_far')).toBeLessThan(ups.get('quick_near') as number);
      expect(ups.get('quick_near')).toBeLessThan(ups.get('quick_late') as number);
      // asked at the very start there is no take to be slower than: by the take's own frames
      const first = stage(set);
      expect(first.layer.begin('quick')).toBe(true);
      expect(first.layer.measures.take).toBe('quick_far');
      // that take ALONE, asked on the way: no gain by the clock of "never slower" (its way in)
      const alone = stage(getUps([take('up_from_back'), far]));
      alone.layer.begin();
      expect(alone.layer.switchTo('quick')).toBe(false);
      // with the others in the set: the next is taken, and the gain said is that take's
      const pair = stage(getUps([take('up_from_back'), near]));
      pair.layer.begin();
      expect(pair.layer.switchTo('quick')).toBe(true);
      const made = stage(set);
      expect(made.layer.begin()).toBe(true);
      expect(made.layer.switchTo('quick')).toBe(true);
      expect(made.layer.measures.take).toBe('quick_near');
      expect(made.layer.measures.switched).toBe(true);
      expect(made.layer.measures.quickGain).toBeGreaterThanOrEqual(0.2);
      expect(made.layer.measures.quickGain).toBe(pair.layer.measures.quickGain);
      // and it IS sooner up, measured, than the take it had: within three frames of what was said
      const plain = stage(set);
      plain.layer.begin();
      playUntilUp(plain);
      playUntilUp(made);
      const gained = plain.layer.measures.upSeconds - made.layer.measures.upSeconds;
      expect(gained).toBeGreaterThan(0.2);
      expect(Math.abs(made.layer.measures.quickGain - gained)).toBeLessThan(0.05);
    }
    // a way asked: of two that pass, the one that has the body stepping that way soonest:
    // `quick_near` ends facing the way its feet pointed, `quick_turned` is up at the same
    // frame and ends facing a quarter turn off
    const turned = take('quick_turned', { style: 'quick', still: 0.4, seconds: 1.0, face: 90 });
    for (const order of [
      [far, near, turned],
      [turned, far, near],
    ]) {
      const set = getUps([take('up_from_back'), ...order]);
      for (const name of ['quick_near', 'quick_turned']) {
        const made = stage(set);
        made.layer.begin();
        const way = facingOf(made, name);
        expect(made.layer.switchTo('quick', { toward: way })).toBe(true);
        expect(made.layer.measures.take).toBe(name);
      }
    }
    // none a fifth of a second sooner (the far one for its way in, the other up about 0.1 s
    // sooner): nothing changes, and every frame is drawn as without the asking
    const none = getUps([
      take('up_from_back'),
      far,
      take('quick_little', { style: 'quick', still: 0.5, seconds: 1.35 }),
    ]);
    const rows: number[][][] = [];
    for (const asks of [true, false]) {
      const made = stage(none);
      expect(made.layer.begin()).toBe(true);
      const row: number[][] = [];
      for (let i = 0; i < 900 && made.layer.state !== 'idle'; i += 1) {
        if (asks) expect(made.layer.switchTo('quick', { toward: 0.3 })).toBe(false);
        made.layer.hurry();
        made.frame();
        row.push(made.drawn());
        expect(made.layer.measures.take).toBe('up_from_back');
        expect(made.layer.measures.switched).toBe(false);
      }
      rows.push(row);
    }
    expect(rows[0]).toEqual(rows[1]);
  });

  it('several quick takes that ALL pass: the one soonest up is taken on the way as it is at the start, and one quick take alone is judged as ever', () => {
    const set = getUps([
      take('up_from_back'),
      take('quick_slow', { style: 'quick', still: 0.4, seconds: 0.7, face: 0 }),
      take('quick_fast', { style: 'quick', still: 0.4, seconds: 0.5, face: 120 }),
    ]);
    const first = stage(set);
    expect(first.layer.begin('quick')).toBe(true);
    expect(first.layer.measures.take).toBe('quick_fast');
    const made = stage(set);
    made.layer.begin();
    expect(made.layer.switchTo('quick')).toBe(true);
    expect(made.layer.measures.take).toBe('quick_fast');
    // the gain said is the one the same take has when it is the set's only quick take
    const alone = stage(
      getUps([
        take('up_from_back'),
        take('quick_fast', { style: 'quick', still: 0.4, seconds: 0.5, face: 120 }),
      ]),
    );
    alone.layer.begin();
    expect(alone.layer.switchTo('quick')).toBe(true);
    expect(made.layer.measures.quickGain).toBe(alone.layer.measures.quickGain);
  });
});
