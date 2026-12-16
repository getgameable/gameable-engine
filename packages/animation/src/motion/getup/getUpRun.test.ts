import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { parseMotionSet } from '../motionData';
import {
  buildGetUps,
  chooseGetUp,
  GETUP_MODULE,
  GETUP_POINTS,
  GETUP_RUN_HAND_S,
  parseGetUpSources,
  type GetUpSet,
} from './getUpData';
import {
  createGetUpLayer,
  type GetUpEventName,
  type GetUpHolds,
  type GetUpLayer,
  type GetUpLayerOptions,
} from './getUpLayer';

/**
 * A take that ends in a run: from the ground straight up into a run. What a set's file says
 * of one, how it is read on a rig, and how the get-up layer plays it and hands it over.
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

/** When the synthetic run take's hips are up, when its running steps fall, how fast it ends, how long it is. */
const UP_S = 0.9;
const FALLS = [1.3, 1.6, 1.9];
const END_MPS = 4;
const END_S = 1.9;
/** How high a flight between two steps lifts the body, metres. */
const FLIGHT = 0.2;

/**
 * A synthetic get-up: it lies on its back for half a second, then rises over `seconds`. With
 * `runs` it never stands: from 0.5 s it travels (the way `runs` says: +1 the way its feet
 * pointed, +Z; -1 the way its head pointed, turned round), at 4 m/s from 1.3 s, with a flight
 * between its steps, and its last frame is a touch-down.
 *
 * @param name The take's name.
 * @param runs 0: it stands at its end. +1 or -1: it ends in a run, that way along Z.
 * @param marked How its file marks it (the style, and whether it carries the `run` block).
 * @returns The take as a file states it.
 */
function take(
  name: string,
  runs: number,
  marked: 'ordinary' | 'run' | 'run-unstated' = runs === 0 ? 'ordinary' : 'run',
): Record<string, unknown> {
  const still = 0.5;
  const seconds = runs === 0 ? 1.5 : UP_S - still;
  const frames =
    runs === 0 ? Math.round((still + seconds + 0.3) * FPS) : Math.round(END_S * FPS) + 1;
  const bones: Record<string, number[]> = {};
  for (const joint of MOVED) bones[joint] = [];
  const root: number[] = [];
  const upright = new Quaternion().setFromAxisAngle(Y, runs < 0 ? 180 * DEG : 0);
  const q = new Quaternion();
  let z = -0.1;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const u = smooth(Math.min(1, Math.max(0, (t - still) / seconds)));
    q.copy(ON_BACK).slerp(upright, u);
    for (const joint of MOVED) {
      if (joint === 'Hips') bones[joint].push(q.x, q.y, q.z, q.w);
      else bones[joint].push(0, 0, 0, 1);
    }
    let lift = 0;
    if (runs !== 0) {
      const speed = END_MPS * Math.min(1, Math.max(0, (t - still) / (FALLS[0] - still)));
      z += (runs * speed) / FPS;
      for (let k = 0; k + 1 < FALLS.length; k++)
        if (t > FALLS[k] && t < FALLS[k + 1])
          lift = FLIGHT * Math.sin((Math.PI * (t - FALLS[k])) / (FALLS[k + 1] - FALLS[k])) ** 2;
    }
    root.push(0.2, 0.11 + (0.95 - 0.11) * u + lift, z);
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
      standing: runs === 0 ? still + seconds + 0.2 : END_S,
      ...(marked === 'ordinary' ? {} : { style: 'run' }),
      hands: [
        { hand: 'right', from: 0.52, to: 0.66 },
        { hand: 'both', from: 0.52, to: 0.66 },
      ],
    },
    ...(marked === 'run'
      ? {
          run: {
            hipsUp85: UP_S,
            footfalls: FALLS.map((t, k) => ({ t, foot: k % 2 === 0 ? 'left' : 'right' })),
            endSpeed: END_MPS,
          },
        }
      : {}),
  };
}

/**
 * The synthetic set, as a file states it: an ordinary get-up from the back and two that end
 * in a run, one each way.
 *
 * @returns The file.
 */
function file(): Record<string, unknown> {
  return {
    format: 'soma-motion',
    version: 1,
    name: 'getups-run-test',
    takes: [take('up_from_back', 0), take('run_feet_way', 1), take('run_head_way', -1)],
  };
}

/**
 * The synthetic set read on a fresh rig.
 *
 * @param json The file.
 * @returns The set.
 */
function getUps(json: Record<string, unknown> = file()): GetUpSet {
  const data = parseMotionSet(json, { modules: [GETUP_MODULE] });
  return buildGetUps(data, parseGetUpSources(json).getups, rig().root);
}

describe('a set says which of its get-ups end in a run', () => {
  it('reads the style, the running steps and the end speed, and the stretches a hand is stated on the floor', () => {
    const { getups, refused } = parseGetUpSources(file());
    expect(refused).toEqual([]);
    expect(getups.map((g) => g.style)).toEqual(['ordinary', 'run', 'run']);
    expect(getups[0].run).toBeUndefined();
    expect(getups[1].run?.up).toBe(UP_S);
    expect(getups[1].run?.endSpeed).toBe(END_MPS);
    expect(getups[1].run?.footfalls).toEqual([
      { t: 1.3, foot: 0 },
      { t: 1.6, foot: 1 },
      { t: 1.9, foot: 0 },
    ]);
    // (a hand that is neither the left nor the right is not read)
    expect(getups[1].hands).toEqual([{ hand: 1, from: 0.52, to: 0.66 }]);
  });

  it('refuses a take that says it ends in a run and does not state its running steps', () => {
    const json = { ...file(), takes: [take('run_unstated', 1, 'run-unstated')] };
    const { getups, refused } = parseGetUpSources(json);
    expect(getups).toEqual([]);
    expect(refused).toHaveLength(1);
    expect(refused[0].reason).toContain('ends in a run');
  });
});

describe('a take that ends in a run, read on a rig', () => {
  const set = getUps();
  const run = set.clips[1];
  const n = run.last - run.first;
  const hipsAt = (clip: typeof run, i: number, c: number): number =>
    clip.points[i * GETUP_POINTS * 3 + c];

  it('carries its path: the body`s own place under its hips at every frame, and the way it runs off', () => {
    expect(set.clips.map((clip) => clip.run !== null)).toEqual([false, true, true]);
    const path = run.run?.path as Float32Array;
    for (let i = 0; i <= n; i++) {
      expect(Math.abs(path[i * 3] - hipsAt(run, i, 0))).toBeLessThan(1e-4);
      expect(Math.abs(path[i * 3 + 1] - hipsAt(run, i, 2))).toBeLessThan(1e-4);
    }
    // it runs off along +Z, the other one along -Z; from where it lies to its last frame
    expect(Math.abs(run.run?.way ?? 9)).toBeLessThan(0.01);
    expect(Math.abs(Math.abs(set.clips[2].run?.way ?? 0) - Math.PI)).toBeLessThan(0.01);
    expect(run.run?.travel).toBeCloseTo(hipsAt(run, n, 2) - hipsAt(run, 0, 2), 4);
    expect(run.run?.travel).toBeGreaterThan(3);
    expect(run.run?.endSpeed).toBe(END_MPS);
  });

  it('says its running steps, the foot that comes down at its last frame, and where it hands over', () => {
    const first = Math.round(0.2 * FPS);
    const falls = run.run?.footfalls ?? [];
    expect(falls.map((each) => [each.frame, each.foot])).toEqual(
      FALLS.map((t, k) => [Math.round(t * FPS) - first, k % 2]),
    );
    // how fast it travels at each (the file states none per step: the take's end speed) and
    // how far it has come by it from where it lies: 1.6, 2.8 and 4 m
    expect(falls.map((each) => each.speed)).toEqual([END_MPS, END_MPS, END_MPS]);
    for (const [k, far] of [1.6, 2.8, 4].entries())
      expect(Math.abs(falls[k].travel - far)).toBeLessThan(0.08);
    expect(run.run?.endFoot).toBe(0);
    expect(run.run?.hand).toBe(n - Math.round(GETUP_RUN_HAND_S * FPS));
    // it can be moved (its game is told) from where its hips are up
    expect(run.up).toBe(Math.round(UP_S * FPS) - first);
    expect(run.run?.up).toBe(run.up);
  });

  it('keeps the height of a flight between two running steps; a take that stands is pressed to the floor', () => {
    const first = Math.round(0.2 * FPS);
    const mid = Math.round(((FALLS[0] + FALLS[1]) / 2) * FPS) - first;
    const down = Math.round(FALLS[1] * FPS) - first;
    expect(hipsAt(run, mid, 1) - hipsAt(run, down, 1)).toBeGreaterThan(FLIGHT * 0.85);
    // the same frames marked as an ordinary get-up: the body in flight is put on the floor
    const pressed = getUps({ ...file(), takes: [take('same_frames', 1, 'ordinary')] }).clips[0];
    expect(pressed.run).toBeNull();
    expect(hipsAt(pressed, mid, 1) - hipsAt(pressed, down, 1)).toBeLessThan(FLIGHT * 0.5);
  });

  it('states a hand on the floor where its file does, whatever height the read has it at', () => {
    const first = Math.round(0.2 * FPS);
    const stated = run.contacts.filter((contact) => contact.stated === true);
    expect(stated).toEqual([
      {
        limb: 1,
        first: Math.round(0.52 * FPS) - first,
        last: Math.round(0.66 * FPS) - first,
        stated: true,
      },
    ]);
  });

  it('is never the take for a body nobody asked to run', () => {
    const body = run.points.subarray(0, GETUP_POINTS * 3);
    const fit = { yaw: 0, x: 0, z: 0, distance: 0, furthest: 0 };
    for (const style of ['ordinary', 'quick'] as const)
      expect(set.clips[chooseGetUp(set, body, 'back', style, 0.5, fit)].name).toBe('up_from_back');
  });
});

/** A character with the synthetic get-ups, lying where it fell. */
interface Stage {
  character: Object3D;
  root: Object3D;
  bones: Map<string, Bone>;
  layer: GetUpLayer;
  set: GetUpSet;
  events: GetUpEventName[];
  /** The holds asked in the last frame: the limb and where. */
  held: { limb: number; x: number; y: number; z: number }[];
  /** One frame: the mixer's stand-in writes the rest pose, the layer updates. */
  frame(): void;
  /** A joint's place in the world. */
  at(name: string): Vector3;
  /** Whether any bone differs from its rest pose. */
  written(): boolean;
}

/**
 * A character at an odd place and facing, its body lying on its back turned `degrees`.
 *
 * @param degrees The fallen body's turn about the vertical, in the character's frame.
 * @param upAndRunning Whether up and running is left on.
 * @param more More of the layer's options (`contactFirst`, a `ground`).
 * @returns The stage.
 */
function stage(degrees = 25, upAndRunning = true, more: Partial<GetUpLayerOptions> = {}): Stage {
  const character = new Object3D();
  character.position.set(3, 0.5, -2);
  character.rotation.y = 0.8;
  const made = rig();
  character.add(made.root);
  const rest = new Map<string, { q: Quaternion; p: Vector3 }>();
  for (const [name, bone] of made.bones)
    rest.set(name, { q: bone.quaternion.clone(), p: bone.position.clone() });
  const hips = made.bones.get('Hips') as Bone;
  hips.quaternion.setFromAxisAngle(Y, degrees * DEG).multiply(ON_BACK);
  hips.position.set(0.3, 0.11, 0.2);
  character.updateWorldMatrix(true, true);
  const set = getUps();
  const events: GetUpEventName[] = [];
  const v = new Vector3();
  const held: Stage['held'] = [];
  const holds: GetUpHolds = {
    hold: (limb, x, y, z) => {
      held.push({ limb, x, y, z });
    },
    release: () => undefined,
    endOf: (_limb, out) => out,
  };
  const layer = createGetUpLayer({
    root: made.root,
    set,
    holds,
    ...(upAndRunning ? {} : { upAndRunning: false }),
    ...more,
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
    frame() {
      held.length = 0;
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
    written() {
      for (const [name, bone] of made.bones) {
        const r = rest.get(name);
        if (r !== undefined && (!bone.quaternion.equals(r.q) || !bone.position.equals(r.p)))
          return true;
      }
      return false;
    },
  };
}

/**
 * The way a take of the stage's set runs off in the world, once it is laid over the body.
 *
 * @param made The stage, a take begun.
 * @returns Radians about +Y.
 */
const wayOf = (made: Stage): number => {
  const clip = made.set.clips.find((each) => each.name === made.layer.measures.take);
  return (clip?.run?.way ?? 0) + made.layer.measures.yaw;
};

describe('the get-up layer, with a take that ends in a run', () => {
  it('plays one only when a run is asked; nobody asking, the ordinary get-up as ever', () => {
    const plain = stage();
    expect(plain.layer.begin()).toBe(true);
    expect(plain.layer.measures.take).toBe('up_from_back');
    expect(plain.layer.runs).toBe(false);
    const asked = stage();
    expect(asked.layer.begin('run')).toBe(true);
    expect(asked.layer.measures.style).toBe('run');
    expect(asked.layer.runs).toBe(true);
    expect(asked.events).toEqual(['started']);
  });

  it('takes the one that runs off the way asked; none near enough the way, or no room to its first running step: the ordinary one', () => {
    // which way each of the two runs off for this body
    const feet = stage();
    feet.layer.begin('run', { toward: 0 });
    const ways = new Map<string, number>();
    for (const toward of [0, 1.5, 3, 4.5]) {
      const made = stage();
      made.layer.begin('run', { toward });
      if (made.layer.runs) ways.set(made.layer.measures.take, wayOf(made));
    }
    expect([...ways.keys()].sort()).toEqual(['run_feet_way', 'run_head_way']);
    const feetWay = ways.get('run_feet_way') as number;
    const headWay = ways.get('run_head_way') as number;
    // (the two run off opposite ways)
    expect(Math.abs(Math.cos(feetWay - headWay) + 1)).toBeLessThan(0.01);
    for (const [name, way] of ways)
      for (const off of [-38, 0, 38]) {
        const made = stage();
        expect(made.layer.begin('run', { toward: way + off * DEG, room: 20 })).toBe(true);
        expect(made.layer.measures.take).toBe(name);
      }
    // square to both: neither runs off within 75 degrees
    const square = stage();
    expect(square.layer.begin('run', { toward: feetWay + 90 * DEG })).toBe(true);
    expect(square.layer.measures.take).toBe('up_from_back');
    expect(square.layer.runs).toBe(false);
    // less room than it travels to its FIRST running step and 0.3 m: it would be run past
    const first = feet.set.clips[1].run?.footfalls[0].travel ?? 0;
    const near = stage();
    expect(near.layer.begin('run', { toward: feetWay, room: first + 0.2 })).toBe(true);
    expect(near.layer.measures.take).toBe('up_from_back');
    const room = stage();
    expect(room.layer.begin('run', { toward: feetWay, room: first + 0.4 })).toBe(true);
    expect(room.layer.measures.take).toBe('run_feet_way');
    // with a spot (a room is said) the run must still bend to the way from where it is
    // handed over: 38 degrees off leaves 8 after the take's turn; a run at 4 m/s that turns
    // 0.64 radians a second has a radius of 6.25 m and needs 1.74 m of room left for that
    const bend = stage();
    expect(bend.layer.begin('run', { toward: feetWay + 38 * DEG, room: first + 1.9 })).toBe(true);
    expect(bend.layer.measures.take).toBe('run_feet_way');
    const tight = stage();
    expect(tight.layer.begin('run', { toward: feetWay + 38 * DEG, room: first + 1.6 })).toBe(true);
    expect(tight.layer.measures.take).toBe('up_from_back');
    // to a spot never more than 10 degrees left to bend, however much room
    const beside = stage();
    expect(beside.layer.begin('run', { toward: feetWay + 45 * DEG, room: 500 })).toBe(true);
    expect(beside.layer.measures.take).toBe('up_from_back');
    // however much room: never a take that would set off more than 75 degrees from the way
    // (30 its turn, 45 its run's bend)
    const wide = stage();
    expect(wide.layer.begin('run', { toward: feetWay + 80 * DEG, room: 500 })).toBe(true);
    expect(wide.layer.measures.take).toBe('up_from_back');
    // (a run that turns twice as fast needs half the room)
    const quick = stage();
    expect(
      quick.layer.begin('run', { toward: feetWay + 38 * DEG, room: first + 1.0, turnRate: 1.28 }),
    ).toBe(true);
    expect(quick.layer.measures.take).toBe('run_feet_way');
  });

  it('says where the body`s own place is at every frame: under its hips, facing the way it travels', () => {
    const made = stage();
    made.layer.begin('run');
    const way = wayOf(made);
    let settled = 0;
    let frames = 0;
    for (let i = 0; i < 200 && made.layer.state !== 'handing'; i++) {
      made.frame();
      const now = made.layer.placeNow;
      const on = made.layer.settle;
      expect(on).toBeGreaterThanOrEqual(settled);
      settled = on;
      if (made.layer.state === 'rising') {
        const hips = made.at('Hips');
        expect(Math.hypot(now[0] - hips.x, now[1] - hips.z)).toBeLessThan(0.02);
        frames += 1;
      }
    }
    expect(frames).toBeGreaterThan(30);
    expect(settled).toBe(1);
    expect(Math.abs(Math.sin(made.layer.placeNow[2] - way))).toBeLessThan(0.02);
    expect(Math.cos(made.layer.placeNow[2] - way)).toBeGreaterThan(0.99);
  });

  it('is not left on the way: `up` is said where its hips are up, and no move takes the body out of it', () => {
    const made = stage();
    made.layer.begin('run');
    for (let i = 0; i < 200 && !made.events.includes('up'); i++) made.frame();
    expect(made.events).toEqual(['started', 'up']);
    expect(made.layer.state).toBe('rising');
    expect(made.layer.movable).toBe(false);
    expect(made.layer.release()).toBe(false);
    expect(made.layer.state).toBe('rising');
  });

  it('hands over a fifth of a second before its last frame, and says which foot comes down then, when, and how fast it goes', () => {
    const made = stage();
    made.layer.begin('run');
    let spent = 0;
    for (let i = 0; i < 300 && !made.events.includes('stood'); i++) {
      made.frame();
      spent += DT;
    }
    expect(made.events).toEqual(['started', 'up', 'stood']);
    expect(made.layer.state).toBe('handing');
    const off = made.layer.runOff;
    expect(off[0]).toBe(0);
    expect(off[1]).toBeGreaterThan(GETUP_RUN_HAND_S - 2 * DT);
    expect(off[1]).toBeLessThanOrEqual(GETUP_RUN_HAND_S + 1e-6);
    expect(off[2]).toBe(END_MPS);
    // where it is NOW is where it stands for its host (not where an end pose would be)
    expect([...made.layer.place]).toEqual([...made.layer.placeNow]);
    expect(made.layer.measures.ranSeconds).toBeCloseTo(spent, 3);
    // (no later than the take's own length less the hand-over, and the way in's slow clock)
    expect(spent).toBeLessThan(END_S - 0.2 - GETUP_RUN_HAND_S + 0.6);
  });

  it('is carried with its place through the hand-over: the body goes on at its speed, nothing steps, and then nothing is written', () => {
    const made = stage();
    made.layer.begin('run', { toward: 0 });
    const from = [made.character.position.x, made.character.position.z, made.character.rotation.y];
    const hips: Vector3[] = [];
    let stoodAt = -1;
    let way = 0;
    for (let i = 0; i < 400 && made.layer.state !== 'idle'; i++) {
      // the host: its entity where the layer said the body's place was after the last frame
      // (eased from where it lay); once handed over, on at the take's speed the way it runs
      if (made.layer.state === 'handing') {
        made.character.position.x += Math.sin(way) * END_MPS * DT;
        made.character.position.z += Math.cos(way) * END_MPS * DT;
      } else {
        const on = made.layer.settle;
        const now = made.layer.placeNow;
        made.character.position.x = from[0] + (now[0] - from[0]) * on;
        made.character.position.z = from[1] + (now[1] - from[1]) * on;
        made.character.rotation.y = from[2] + (now[2] - from[2]) * on;
        way = now[2];
      }
      made.frame();
      hips.push(made.at('Hips'));
      if (stoodAt < 0 && made.layer.state === 'handing') stoodAt = i;
    }
    expect(stoodAt).toBeGreaterThan(0);
    expect(made.events).toEqual(['started', 'up', 'stood', 'done']);
    // from six frames before the hand-over to its end: every frame the hips go on by what
    // 4 m/s makes in a frame, within 2 cm (a step back onto a lagging entity would be 7 cm)
    const per = END_MPS * DT;
    const last = hips.length - 2;
    expect(last - stoodAt).toBeGreaterThanOrEqual(Math.round(GETUP_RUN_HAND_S * 60) - 2);
    for (let i = stoodAt - 6; i <= last; i++) {
      const gone = Math.hypot(hips[i].x - hips[i - 1].x, hips[i].z - hips[i - 1].z);
      expect(Math.abs(gone - per)).toBeLessThan(0.02);
      const along =
        (hips[i].x - hips[i - 1].x) * Math.sin(way) + (hips[i].z - hips[i - 1].z) * Math.cos(way);
      expect(along).toBeGreaterThan(per - 0.02);
    }
    // handed over whole: the frame after `done` the bones are the mixer's
    made.frame();
    expect(made.layer.state).toBe('idle');
    expect(made.written()).toBe(false);
  });

  it('switchTo: an ordinary get-up that has begun is changed for the one that ends in a run, from the pose drawn, its clock running on', () => {
    const made = stage();
    made.layer.begin();
    for (let i = 0; i < 12; i++) made.frame();
    const before = made.at('Hips');
    const chest = made.at('Chest');
    expect(made.layer.switchTo('run', { toward: 0 })).toBe(true);
    expect(made.layer.measures.style).toBe('run');
    expect(made.layer.measures.switched).toBe(true);
    expect(made.layer.runs).toBe(true);
    // (said once: it is the same get-up)
    expect(made.events).toEqual(['started']);
    made.frame();
    expect(before.distanceTo(made.at('Hips'))).toBeLessThan(0.03);
    expect(chest.distanceTo(made.at('Chest'))).toBeLessThan(0.03);
    let spent = 13 * DT;
    for (let i = 0; i < 300 && !made.events.includes('up'); i++) {
      made.frame();
      spent += DT;
    }
    // (counted from the first asking)
    expect(made.layer.measures.upSeconds).toBeCloseTo(spent, 3);
    // once it is up nothing is changed any more
    expect(made.layer.switchTo('ordinary')).toBe(false);
  });

  it('switchTo changes nothing when no such take can be made from the pose drawn, when the body is up, or with up and running switched off', () => {
    // the wrong way: neither run take within 75 degrees
    const made = stage();
    made.layer.begin('run', { toward: 0 });
    const way = wayOf(made);
    const other = stage();
    other.layer.begin();
    for (let i = 0; i < 12; i++) other.frame();
    const hips = other.at('Hips');
    expect(other.layer.switchTo('run', { toward: way + 90 * DEG })).toBe(false);
    expect(other.layer.measures.take).toBe('up_from_back');
    expect(other.layer.measures.switched).toBe(false);
    other.frame();
    expect(hips.distanceTo(other.at('Hips'))).toBeLessThan(0.03);
    // up already
    for (let i = 0; i < 300 && !other.events.includes('up'); i++) other.frame();
    expect(other.layer.switchTo('run', { toward: way })).toBe(false);
    // switched off
    const off = stage(25, false);
    off.layer.begin();
    off.frame();
    expect(off.layer.switchTo('run')).toBe(false);
    expect(off.layer.measures.take).toBe('up_from_back');
  });

  it('holds a hand its file states on the floor ON the floor, however high the read has it, while the arm reaches; and lets go when it cannot', () => {
    const made = stage();
    made.layer.begin('run');
    const floor = made.character.position.y;
    const thick = made.set.thickness[9];
    let heldFrames = 0;
    let statedFrames = 0;
    let highest = 0;
    let unreached = 0;
    let other = 0;
    for (let i = 0; i < 300 && made.layer.state !== 'handing'; i++) {
      made.frame();
      const stated = made.layer.measures.stated[1] === 1;
      const right = made.held.filter((each) => each.limb === 1);
      // (the left hand is not stated: nothing holds it to the floor while it is in the air)
      if (made.layer.measures.posed[0] > 0.15)
        other += made.held.filter((each) => each.limb === 0).length;
      if (!stated) continue;
      statedFrames += 1;
      if (right.length === 0) {
        unreached += 1;
        continue;
      }
      heldFrames += 1;
      // where the hand lay on the floor (this figure's joints lie 11 cm over it), never
      // higher, while the pose lifts it away
      expect(right[0].y).toBeGreaterThanOrEqual(floor + thick * 0.5 - 1e-4);
      // (or, where the arm no longer reaches it, as far toward it as the arm goes: never
      // more than 18 cm over it)
      expect(right[0].y).toBeLessThanOrEqual(floor + 0.1101 + 0.18);
      highest = Math.max(highest, made.layer.measures.posed[1]);
    }
    // stated for five frames of the take (ten of the test, more under the way in's slow clock)
    expect(statedFrames).toBeGreaterThanOrEqual(10);
    expect(heldFrames).toBeGreaterThanOrEqual(3);
    // the pose had it more than 15 cm over the floor while it was held on it: a hold by the
    // read's own plants would have let it go (or never taken it up)
    expect(highest).toBeGreaterThan(0.15);
    // the gap its arm left is said; and once that would be more than a hand's length it is
    // not held any more
    expect(made.layer.measures.statedGap).toBeGreaterThan(0);
    expect(made.layer.measures.statedGap).toBeLessThanOrEqual(0.18);
    expect(unreached).toBeGreaterThan(0);
    expect(other).toBe(0);
  });

  it('is turned toward the way asked while the body rises, by 30 degrees at most, and not at all while it lies', () => {
    /**
     * Play the take that runs off the feet's way, asked `off` degrees from its own way.
     *
     * @param off Degrees from the way it runs off untouched.
     * @returns The hips and the chest per frame while it lies, the way it runs at its hand-over, what the layer says.
     */
    const played = (
      off: number,
    ): { lying: Vector3[]; way: number; turned: number; said: number; own: number } => {
      const probe = stage();
      probe.layer.begin('run', { toward: 0 });
      const own = probe.layer.runWay();
      const made = stage();
      const said = made.layer.runWay({ toward: own + off * DEG });
      expect(made.layer.begin('run', { toward: own + off * DEG })).toBe(true);
      expect(made.layer.measures.take).toBe(probe.layer.measures.take);
      const clip = made.set.clips.find((each) => each.name === made.layer.measures.take);
      const n = (clip?.last ?? 1) - (clip?.first ?? 0);
      const lying: Vector3[] = [];
      for (let i = 0; i < 400 && made.layer.state !== 'handing'; i++) {
        made.frame();
        if (made.layer.progress * n < (clip?.rise ?? 0))
          lying.push(made.at('Hips'), made.at('Head'));
      }
      return { lying, way: made.layer.placeNow[2], turned: made.layer.measures.turned, said, own };
    };
    const straight = played(0);
    expect(straight.turned).toBeCloseTo(0, 6);
    expect(straight.lying.length).toBeGreaterThan(20);
    for (const [off, by] of [
      [20, 20],
      [-20, -20],
      [60, 30],
      [-60, -30],
    ]) {
      const turned = played(off);
      expect(turned.turned / DEG).toBeCloseTo(by, 4);
      // it runs off that much further round, and says so before it is begun
      expect(Math.sin(turned.way - straight.way - by * DEG)).toBeCloseTo(0, 2);
      expect(Math.cos(turned.way - straight.way - by * DEG)).toBeGreaterThan(0.99);
      expect(Math.sin(turned.said - turned.own - by * DEG)).toBeCloseTo(0, 4);
      // while it lies the body is where it is without the turn: never swung round on the floor
      expect(turned.lying.length).toBe(straight.lying.length);
      for (let i = 0; i < turned.lying.length; i++)
        expect(turned.lying[i].distanceTo(straight.lying[i])).toBeLessThan(1e-5);
    }
  });

  it('is handed over at the latest running step the room allows: its last with room enough, an earlier one before a near spot', () => {
    const probe = stage();
    probe.layer.begin('run');
    const falls = probe.set.clips.find((each) => each.name === probe.layer.measures.take)?.run
      ?.footfalls as readonly { frame: number; foot: number; speed: number; travel: number }[];
    const way = probe.layer.runWay();
    /**
     * Play it with so much room and say how it was handed over.
     *
     * @param room Metres of room, or undefined for room enough.
     * @returns The foot named at the hand-over, the seconds to it, how far the body had come, and when.
     */
    const handed = (room?: number): { foot: number; ahead: number; far: number; at: number } => {
      const made = stage();
      const from = made.at('Hips');
      made.layer.begin('run', { toward: way, ...(room !== undefined ? { room } : {}) });
      for (let i = 0; i < 400 && made.layer.state !== 'handing'; i++) made.frame();
      const now = made.at('Hips');
      return {
        foot: made.layer.runOff[0],
        ahead: made.layer.runOff[1],
        far: Math.hypot(now.x - from.x, now.z - from.z),
        at: made.layer.measures.ranSeconds,
      };
    };
    const whole = handed();
    const mid = handed(falls[1].travel + 0.4);
    const early = handed(falls[0].travel + 0.4);
    // the foot of that step, a fifth of a second before it
    expect([early.foot, mid.foot, whole.foot]).toEqual([
      falls[0].foot,
      falls[1].foot,
      falls[2].foot,
    ]);
    for (const each of [early, mid, whole]) {
      expect(each.ahead).toBeGreaterThan(GETUP_RUN_HAND_S - 2 * DT);
      expect(each.ahead).toBeLessThanOrEqual(GETUP_RUN_HAND_S + 1e-6);
    }
    // sooner, and before the body has come as far as the room
    expect(early.at).toBeLessThan(mid.at - 0.2);
    expect(mid.at).toBeLessThan(whole.at - 0.2);
    expect(early.far).toBeLessThan(falls[0].travel);
    expect(mid.far).toBeLessThan(falls[1].travel);
  });

  it('sent to a SPOT, reckons the way and the room from where the body LIES, where the take`s travel is counted from: never taken for a spot its run cannot stop before, whatever way and room are said beside the spot', () => {
    const probe = stage();
    probe.layer.begin('run');
    const falls = probe.set.clips.find((each) => each.name === probe.layer.measures.take)?.run
      ?.footfalls as readonly { frame: number; foot: number; speed: number; travel: number }[];
    const way = probe.layer.runWay();
    /**
     * A spot seen from where a stage's body lies.
     *
     * @param made The stage, nothing begun.
     * @param far Metres to it.
     * @param off Radians it is off the way the take runs off.
     * @returns World x and z.
     */
    const spotFrom = (made: Stage, far: number, off = 0): readonly [number, number] => {
      const hips = made.at('Hips');
      return [hips.x + far * Math.sin(way + off), hips.z + far * Math.cos(way + off)];
    };
    // nearer than its first running step and 0.3 m: not taken, though the way and the room
    // said beside the spot would take it (a host's own place for the character still stands
    // where it stood before the fall, further from the spot than the body lies)
    const near = stage();
    expect(
      near.layer.begin('run', {
        spot: spotFrom(near, falls[0].travel + 0.2),
        toward: way,
        room: 20,
      }),
    ).toBe(true);
    expect(near.layer.measures.take).toBe('up_from_back');
    expect(near.layer.runs).toBe(false);
    expect(
      Number.isNaN(near.layer.runWay({ spot: spotFrom(stage(), falls[0].travel + 0.2) })),
    ).toBe(true);
    // room for its first running step: taken, though the room said beside the spot is none
    // and the way said is behind it; handed over at that step, as with the way and the room
    // measured from the body
    const first = stage();
    expect(
      first.layer.begin('run', {
        spot: spotFrom(first, falls[0].travel + 0.4),
        toward: way + Math.PI,
        room: 0.1,
      }),
    ).toBe(true);
    expect(first.layer.runs).toBe(true);
    const said = stage();
    expect(said.layer.begin('run', { toward: way, room: falls[0].travel + 0.4 })).toBe(true);
    expect(said.layer.measures.take).toBe(first.layer.measures.take);
    for (const made of [first, said])
      for (let i = 0; i < 400 && made.layer.state !== 'handing'; i++) made.frame();
    expect(first.layer.runOff[0]).toBe(falls[0].foot);
    expect(first.layer.measures.ranSeconds).toBeCloseTo(said.layer.measures.ranSeconds, 6);
    // with the stop the host states (the square of the speed against the pace): the spot
    // must be further by it
    const stop = 1.2;
    const braked = stage();
    expect(
      braked.layer.begin('run', {
        spot: spotFrom(braked, falls[0].travel + stop + 0.2),
        stop,
        pace: END_MPS,
      }),
    ).toBe(true);
    expect(braked.layer.runs).toBe(false);
    const stopped = stage();
    expect(
      stopped.layer.begin('run', {
        spot: spotFrom(stopped, falls[0].travel + stop + 0.4),
        stop,
        pace: END_MPS,
      }),
    ).toBe(true);
    expect(stopped.layer.runs).toBe(true);
    // a spot off the way it runs off: the take is turned toward the SPOT as seen from the
    // body, as far as with that way said
    const bent = stage();
    expect(bent.layer.begin('run', { spot: spotFrom(bent, 20, 25 * DEG) })).toBe(true);
    expect(bent.layer.runs).toBe(true);
    const bentSaid = stage();
    expect(bentSaid.layer.begin('run', { toward: way + 25 * DEG, room: 20 })).toBe(true);
    expect(Math.abs(bent.layer.measures.turned)).toBeGreaterThan(10 * DEG);
    expect(bent.layer.measures.turned).toBeCloseTo(bentSaid.layer.measures.turned, 2);
    // and to a spot never more than 10 degrees left to bend, from the body
    const beside = stage();
    expect(beside.layer.begin('run', { spot: spotFrom(beside, 500, 45 * DEG) })).toBe(true);
    expect(beside.layer.runs).toBe(false);
    // asked of an ordinary get-up that has begun: the same
    const changed = stage();
    expect(changed.layer.begin()).toBe(true);
    const spotNear = spotFrom(changed, falls[0].travel + 0.2);
    const spotFar = spotFrom(changed, falls[0].travel + 0.4);
    expect(changed.layer.switchTo('run', { spot: spotNear, toward: way, room: 20 })).toBe(false);
    expect(changed.layer.measures.take).toBe('up_from_back');
    expect(changed.layer.switchTo('run', { spot: spotFar })).toBe(true);
    expect(changed.layer.runs).toBe(true);
  });

  it('sent to a SPOT, is not handed over at a step where the body is further off the spot than the run comes round to (10 degrees), however little the take`s START is off it: the bend is measured where the body is handed over', () => {
    const probe = stage();
    probe.layer.begin('run');
    const falls = probe.set.clips.find((each) => each.name === probe.layer.measures.take)?.run
      ?.footfalls as readonly { travel: number; turn: number }[];
    const last = falls[falls.length - 1];
    const way = probe.layer.runWay();
    /**
     * A spot seen from where a stage's body lies.
     *
     * @param made The stage, nothing begun.
     * @param far Metres to it.
     * @param off Radians it is off the way the take runs off.
     * @returns World x and z.
     */
    const spotFrom = (made: Stage, far: number, off: number): readonly [number, number] => {
      const hips = made.at('Hips');
      return [hips.x + far * Math.sin(way + off), hips.z + far * Math.cos(way + off)];
    };
    /**
     * Ask a run to a spot and say when the take is handed over.
     *
     * @param far Metres to the spot.
     * @param off Radians it is off the way the take runs off.
     * @returns Seconds from the start to the hand-over; -1 when no take that ends in a run is taken.
     */
    const handedAt = (far: number, off: number): number => {
      const made = stage();
      expect(made.layer.begin('run', { spot: spotFrom(made, far, off) })).toBe(true);
      if (!made.layer.runs) return -1;
      for (let i = 0; i < 400 && made.layer.state !== 'handing'; i++) made.frame();
      return made.layer.measures.ranSeconds;
    };
    // 7.5 degrees more than the take can be turned by its last running step: seen from its
    // start that much is left to bend, inside the 10 degrees a run comes round to
    const off = last.turn + 7.5 * DEG;
    // a spot far away: where the body is handed over it is still about 7.5 degrees off its
    // travel: handed over at the take's last step
    const whole = handedAt(500, off);
    expect(whole).toBeGreaterThan(0);
    // the same way, the spot 2.3 m beyond that step: room for the step, and the room left
    // still lets the first bend reach its 10 degrees; but the body has run off the line to
    // the spot all the way up, and where the last step hands it over the spot is well over
    // 10 degrees off its travel: never at that step (at an earlier one, or not at all)
    const near = handedAt(last.travel + 2.3, off);
    expect(near).toBeLessThan(whole - 0.2);
    // straight ahead, as near: at its last step
    expect(handedAt(last.travel + 2.3, 0)).toBeCloseTo(whole, 6);
  });

  it('sent to a SPOT far away, is handed over at a step where the body is further off the spot than 10 degrees when half the room left from there gives the run that bend: the room is measured where the body is handed over', () => {
    const probe = stage();
    probe.layer.begin('run');
    const falls = probe.set.clips.find((each) => each.name === probe.layer.measures.take)?.run
      ?.footfalls as readonly { travel: number; turn: number }[];
    const last = falls[falls.length - 1];
    const way = probe.layer.runWay();
    /**
     * Ask a run to a spot and say when the take is handed over and how far off the spot the
     * body is there.
     *
     * @param far Metres to the spot from where the body lies.
     * @param off Radians it is off the way the take runs off.
     * @returns Seconds from the start to the hand-over (-1: no take that ends in a run), and the bend to the spot from where it is handed over, radians.
     */
    const handed = (far: number, off: number): { at: number; bend: number } => {
      const made = stage();
      const hips = made.at('Hips');
      const spot: readonly [number, number] = [
        hips.x + far * Math.sin(way + off),
        hips.z + far * Math.cos(way + off),
      ];
      expect(made.layer.begin('run', { spot })).toBe(true);
      if (!made.layer.runs) return { at: -1, bend: 0 };
      for (let i = 0; i < 400 && made.layer.state !== 'handing'; i++) made.frame();
      const place = made.layer.place;
      const toSpot = Math.atan2(spot[0] - place[0], spot[1] - place[1]);
      return {
        at: made.layer.measures.ranSeconds,
        bend: Math.abs(Math.atan2(Math.sin(toSpot - place[2]), Math.cos(toSpot - place[2]))),
      };
    };
    // 9 degrees more than the take can be turned by its last running step, the spot 8 m
    // beyond that step: the body has run off the line to the spot all the way up, and where
    // the last step hands it over the spot is over 10 degrees off its travel; half of the
    // 8 m and more left from there gives the run a bend of 20 degrees: at its last step
    const whole = handed(500, 0).at;
    expect(whole).toBeGreaterThan(0);
    const far = handed(last.travel + 8, last.turn + 9 * DEG);
    expect(far.bend / DEG).toBeGreaterThan(10.5);
    expect(far.bend / DEG).toBeLessThan(16);
    expect(far.at).toBeCloseTo(whole, 6);
    // the same way, the spot 2.3 m beyond that step: half the room gives no such bend: never
    // at that step
    expect(handed(last.travel + 2.3, last.turn + 9 * DEG).at).toBeLessThan(whole - 0.2);
  });

  /**
   * Play a take that ends in a run to its hand-over and say, per frame, what a test of the
   * stated hand reads.
   *
   * @param made The stage, nothing begun.
   * @returns Per frame: whether the right hand is stated, whether it is held and how high,
   *   the right shoulder's and the hips' height, and every bone's turn.
   */
  function played(made: Stage): {
    stated: boolean;
    held: number | null;
    shoulder: number;
    hips: number;
    turns: number[];
  }[] {
    made.layer.begin('run');
    const rows = [];
    for (let i = 0; i < 300 && made.layer.state !== 'handing'; i++) {
      made.frame();
      const right = made.held.filter((each) => each.limb === 1);
      rows.push({
        stated: made.layer.measures.stated[1] === 1,
        held: right.length > 0 ? right[0].y : null,
        shoulder: made.at('RightArm').y,
        hips: made.at('Hips').y,
        turns: [...made.bones.values()].flatMap((bone) => bone.quaternion.toArray()),
      });
    }
    return rows;
  }

  it('`contactFirst` is off unless it is asked: without it, and with it said `false`, every frame of the take is drawn bone for bone as it always was', () => {
    const plain = played(stage());
    const off = played(stage(25, true, { contactFirst: false }));
    expect(off.length).toBe(plain.length);
    for (let i = 0; i < plain.length; i++) {
      expect(off[i].turns).toEqual(plain[i].turns);
      expect(off[i].hips).toBe(plain[i].hips);
      expect(off[i].held).toBe(plain[i].held);
    }
    const none = stage();
    none.layer.begin('run');
    for (let i = 0; i < 300 && none.layer.state !== 'handing'; i++) none.frame();
    expect(none.layer.measures.leanMost).toBe(0);
  });

  it('`contactFirst`: the SHOULDER comes down to a hand its file states on the floor: the trunk leans, eased, 40 degrees at most, and the hand is held nearer the floor, in no fewer frames, than without it; the hips stay where the take has them, and the lean is gone again by the hand-over', () => {
    const off = stage();
    const plain = played(off);
    const on = stage(25, true, { contactFirst: true });
    const leaned = played(on);
    const floor = on.character.position.y;
    const thick = on.set.thickness[9];
    expect(leaned.length).toBe(plain.length);
    let stated = 0;
    let most = 0;
    /** Stated frames in which a hold is asked, with the lean and without; and, over those held in both, how high over the floor each asks it in all. */
    const heldIn = [0, 0];
    const over = [0, 0];
    let both = 0;
    for (let i = 0; i < leaned.length; i++) {
      // the hips are the take's: the lean is about the trunk's lowest joint, over them
      expect(leaned[i].hips).toBeCloseTo(plain[i].hips, 6);
      if (!leaned[i].stated) continue;
      stated += 1;
      const pair = [leaned[i].held, plain[i].held];
      for (const [n, held] of pair.entries()) if (held !== null) heldIn[n] += 1;
      if (pair[0] !== null && pair[1] !== null) {
        both += 1;
        over[0] += pair[0] - (floor + thick);
        over[1] += pair[1] - (floor + thick);
      }
      most = Math.max(most, plain[i].shoulder - leaned[i].shoulder);
    }
    expect(stated).toBeGreaterThanOrEqual(10);
    // held in no fewer stated frames, and nearer the floor over the frames held in both
    // (this take throws the body up at two metres a second: past 40 degrees of lean the arm
    // cannot follow, and the hand is let go as it always was)
    expect(heldIn[0]).toBeGreaterThanOrEqual(heldIn[1]);
    expect(both).toBeGreaterThanOrEqual(3);
    expect(over[0]).toBeLessThan(over[1]);
    // the shoulder came down by 5 cm or more
    expect(most).toBeGreaterThan(0.05);
    // the lean, said: more than 5 degrees, never over 40
    expect(on.layer.measures.leanMost).toBeGreaterThan(5 * DEG);
    expect(on.layer.measures.leanMost).toBeLessThanOrEqual(40 * DEG + 1e-6);
    expect(off.layer.measures.leanMost).toBe(0);
    // eased: the shoulder never moves more than 4 cm from one frame to the next against the
    // take's own way
    for (let i = 1; i < leaned.length; i++)
      expect(
        Math.abs(
          leaned[i].shoulder - plain[i].shoulder - (leaned[i - 1].shoulder - plain[i - 1].shoulder),
        ),
      ).toBeLessThan(0.04);
    // gone again by the hand-over: the last frame is the take's own to a millimetre
    const last = leaned.length - 1;
    expect(leaned[last].shoulder).toBeCloseTo(plain[last].shoulder, 3);
    // and nothing is left on the bones when the get-up is over
    for (let i = 0; i < 600 && on.layer.state !== 'idle'; i++) on.frame();
    expect(on.layer.state).toBe('idle');
    on.layer.restore();
    expect(on.written()).toBe(false);
  });

  it('`contactFirst`: the lean goes back SLOWLY when the stated stretch ends (over about 0.2 s, not the 0.06 s it comes in over): the shoulder is let up by no more than an eighth of its drop in one frame, and a tenth of a second on more than two fifths of the drop is still there', () => {
    const plain = played(stage());
    const leaned = played(stage(25, true, { contactFirst: true }));
    /** How far the lean has the shoulder under the take's own, per frame. */
    const drop = leaned.map((frame, i) => plain[i].shoulder - frame.shoulder);
    let end = -1;
    for (let i = 0; i < leaned.length; i++) if (leaned[i].stated) end = i;
    expect(end).toBeGreaterThan(0);
    // the frame the lean is at its most from the stretch's end on: from there it only goes back
    let from = end;
    for (let i = end; i < drop.length; i++) if (drop[i] > drop[from]) from = i;
    expect(drop[from]).toBeGreaterThan(0.02);
    expect(from + 6).toBeLessThan(drop.length);
    for (let i = from + 1; i < drop.length; i++)
      expect(drop[i - 1] - drop[i]).toBeLessThan(drop[from] * 0.125 + 1e-4);
    expect(drop[from + 6]).toBeGreaterThan(drop[from] * 0.4);
  });

  it('`contactFirst`: where the pose has a hand its file states on the floor UNDER the floor, the body comes UP to it (the hand keeps its place, the trunk gives); without it the body stays', () => {
    // The floor is 15 cm higher in a patch under where the right hand lies (the figure's
    // joints lie 11 cm over the floor): the pose has the stated hand 4 cm under that floor.
    const probe = stage();
    const hand = probe.at('RightHand');
    const base = probe.character.position.y;
    const ground = (x: number, _y: number, z: number): number =>
      Math.hypot(x - hand.x, z - hand.z) < 0.12 ? base + 0.15 : base;
    const plain = played(stage(25, true, { ground }));
    const lifted = played(stage(25, true, { ground, contactFirst: true }));
    let most = 0;
    let stated = 0;
    for (let i = 0; i < lifted.length; i++) {
      // never lower than without it
      expect(lifted[i].hips).toBeGreaterThanOrEqual(plain[i].hips - 1e-6);
      if (!lifted[i].stated) continue;
      stated += 1;
      most = Math.max(most, lifted[i].hips - plain[i].hips);
    }
    expect(stated).toBeGreaterThanOrEqual(10);
    // up by a few centimetres while the hand is stated on the patch, never by more than the
    // patch is high
    expect(most).toBeGreaterThan(0.03);
    expect(most).toBeLessThan(0.16);
    // and down again by the hand-over
    const last = lifted.length - 1;
    expect(lifted[last].hips).toBeCloseTo(plain[last].hips, 2);
  });
});
