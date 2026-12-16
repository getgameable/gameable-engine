import { Bone, Object3D, Quaternion, Vector3 } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import {
  buildMotionTable,
  parseMotionSet,
  type MotionRigNames,
  type MotionTable,
} from '../motionData';
import { createMotionLayer, type MotionLayer } from '../motionLayer';
import { motionRigFromSnapshot, snapshotMotionRig } from '../motionRig';
import {
  buildActions,
  parseActionSources,
  poseCost,
  type ActionRigNames,
  type ActionSource,
} from './actionData';
import { createActionLayer, type ActionLayer, type ActionTarget } from './actionLayer';
import { ACTION_LIST, actionKindOf } from './actionList';

const THIGH = 0.42;
const SHIN = 0.42;
const ANKLE = 0.06;
const HIPS_Y = 0.8;
const FPS = 30;
const SPEED = 3;
const JOINTS = ['Hips', 'LeftLeg', 'LeftShin', 'LeftFoot', 'RightLeg', 'RightShin', 'RightFoot'];
const NAMES: MotionRigNames = {
  hips: 'Hips',
  legs: [
    { thigh: 'LeftLeg', shin: 'LeftShin', foot: 'LeftFoot', toe: 'LeftToeBase' },
    { thigh: 'RightLeg', shin: 'RightShin', foot: 'RightFoot', toe: 'RightToeBase' },
  ],
};
const POINTS: ActionRigNames = {
  hips: 'Hips',
  points: [
    'LeftHand',
    'RightHand',
    'LeftFoot',
    'RightFoot',
    'HeadEnd',
    'LeftToeBase',
    'RightToeBase',
  ],
};

/**
 * A pelvis on two legs with a head and two hands, standing.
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
  const hips = make('Hips', root, 0, HIPS_Y, 0);
  make('HeadEnd', hips, 0, 0.8, 0);
  make('LeftHand', hips, 0.3, 0.1, 0);
  make('RightHand', hips, -0.3, 0.1, 0);
  for (const [side, x] of [
    ['Left', 0.1],
    ['Right', -0.1],
  ] as const) {
    const thigh = make(`${side}Leg`, hips, x, 0, 0);
    const shin = make(`${side}Shin`, thigh, 0, -THIGH, 0);
    const foot = make(`${side}Foot`, shin, 0, -SHIN, 0);
    make(`${side}ToeBase`, foot, 0, -0.04, 0.12);
  }
  return { root, bones };
}

const X = new Vector3(1, 0, 0);

/**
 * A leg's three turns (thigh, shin, foot, about X) that put its ankle at `(y, z)` under its
 * hip, the knee forward and the sole flat.
 *
 * @param hipsY The hips' height.
 * @param y The ankle's height over the floor.
 * @param z The ankle ahead of (+) or behind the hips.
 * @returns The three angles.
 */
function legAngles(hipsY: number, y: number, z: number): [number, number, number] {
  const ty = y - hipsY;
  const d = Math.min(Math.hypot(ty, z), (THIGH + SHIN) * 0.9999);
  const line = Math.atan2(-z, -ty);
  const atHip = Math.acos((THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d));
  const knee = Math.PI - Math.acos((THIGH * THIGH + SHIN * SHIN - d * d) / (2 * THIGH * SHIN));
  const thigh = line - atHip;
  return [thigh, knee, -(thigh + knee)];
}

/** Seconds of the action take: it leaves the floor, and lands. */
const UP = 4;
const DOWN = 4.4;

/**
 * A take: stand a second, speed up over a second, run. With `hop`, both feet are off the
 * floor from {@link UP} to {@link DOWN} (the soles 0.2 m up at most, the hips 5 cm), then the
 * run goes on; it slows over the seventh second and stands.
 *
 * @param name The take's name.
 * @param hop Whether it holds the hop.
 * @param top Its speed, metres a second.
 * @returns The take, as a file states it.
 */
function take(name: string, hop: boolean, top = SPEED): Record<string, unknown> {
  const frames = 9 * FPS;
  const bones: Record<string, number[]> = Object.fromEntries(JOINTS.map((j) => [j, []]));
  const root: number[] = [];
  const q = new Quaternion();
  let z = 0;
  let phase = 0;
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const speed = top * Math.min(1, Math.max(0, t - 1), Math.max(0, 7 - t));
    z += speed / FPS;
    phase = (phase + speed / FPS / 1.0) % 1;
    const air = hop && t >= UP && t <= DOWN ? (t - UP) / (DOWN - UP) : -1;
    const hipsY = HIPS_Y + (air >= 0 ? 0.05 * 4 * air * (1 - air) : 0);
    root.push(0, hipsY, z);
    bones.Hips.push(0, 0, 0, 1);
    for (const [k, side] of (['Left', 'Right'] as const).entries()) {
      const p = (phase + k * 0.5) % 1;
      const amount = Math.min(1, speed / Math.max(0.01, top));
      // (half of what the body travels while the foot is down, 0.6 of a 1 m stride: the
      // planted foot stands still in the world, so the table leaves the take's travel as it
      // is; with a foot that slid, the table brings the travel down to what the feet carry)
      const reach = 0.3 * amount;
      const angles =
        air >= 0
          ? legAngles(hipsY, ANKLE + 0.2 * Math.sin(Math.PI * air), k === 0 ? 0.2 : -0.2)
          : p < 0.6
            ? legAngles(hipsY, ANKLE, reach - (2 * reach * p) / 0.6)
            : legAngles(
                hipsY,
                ANKLE + 0.12 * amount * Math.sin((Math.PI * (p - 0.6)) / 0.4),
                -reach + (2 * reach * (p - 0.6)) / 0.4,
              );
      for (const [i, joint] of [`${side}Leg`, `${side}Shin`, `${side}Foot`].entries()) {
        q.setFromAxisAngle(X, angles[i]);
        bones[joint].push(q.x, q.y, q.z, q.w);
      }
    }
  }
  // (a take an action is a range of is in its set's `actions` part, as a set's file has it:
  // the table leaves such a take's travel alone, and it is read only when asked for)
  return { name, ...(hop ? { module: 'actions' } : {}), fps: FPS, frames, bones, root };
}

/** Where the hop take's root is at the middle of its time in the air, metres from its start. */
const MIDDLE = 0.5 * SPEED + (UP - 2 + (DOWN - UP) / 2) * SPEED;

const HOP: ActionSource = {
  name: 'hurdle',
  kind: 'hurdle',
  take: 'hop',
  entry: [2.2, 3.6],
  act: [UP, DOWN],
  exit: [DOWN + 0.07, DOWN + 0.5],
  object: { kind: 'bar', height: 0.15, width: 1.2, depth: 0.04, ahead: MIDDLE, left: 0 },
};
const JUMP: ActionSource = {
  name: 'jump',
  kind: 'jump',
  take: 'spring',
  start: 0.2,
  entry: [0.2, 0.6],
  act: [UP, DOWN],
  exit: [DOWN + 0.3, DOWN + 0.8],
  contacts: [{ limb: 'left-hand', from: UP + 0.1, to: UP + 0.2 }],
  release: UP + 0.3,
};

/** How the file is read: with its `actions` part (left out of a set unless asked for). */
const WITH_ACTIONS = { modules: ['actions'] };

const file = (): unknown => ({
  format: 'soma-motion',
  version: 1,
  name: 'test',
  takes: [take('ahead', false), take('hop', true), take('spring', true, 0.01)],
  actions: [HOP, JUMP],
});

interface Bench {
  root: Object3D;
  walker: Object3D;
  table: MotionTable;
  motion: MotionLayer;
  actions: ActionLayer;
  events: string[];
  /** Advance one sixtieth of a second, the game wanting `speed` ahead. */
  step(speed: number): void;
  t: number;
  holds: string[];
}

/**
 * A character moved by the motion layer alone (no mixer), its walker carried by the take,
 * with actions.
 *
 * @param ground The ground's height under a point, when a landing is to find none.
 * @param mayLook The host's say on each of the motion layer's searches, when it has one.
 * @returns The bench.
 */
function bench(
  ground?: (x: number, y: number, z: number) => number,
  mayLook?: (must: boolean) => boolean,
): Bench {
  const { root } = rig();
  const walker = new Object3D();
  const holder = new Object3D();
  walker.add(holder);
  holder.add(root);
  const json = file();
  const table = buildMotionTable(parseMotionSet(json, WITH_ACTIONS), root, NAMES);
  const set = buildActions(parseActionSources(json).actions, table, root, POINTS);
  const motion = createMotionLayer({
    root,
    table,
    ...(mayLook ? { mayLook } : {}),
    onOffset: (x, z, turn) => {
      holder.position.set(x, 0, z);
      holder.rotation.y = turn;
    },
  });
  motion.on = true;
  const events: string[] = [];
  const holds: string[] = [];
  const b: Bench = {
    root,
    walker,
    table,
    motion,
    events,
    holds,
    t: 0,
    actions: createActionLayer({
      root,
      motion,
      actions: set,
      points: POINTS.points,
      ...(ground ? { ground } : {}),
      holds: {
        hold: (limb) => holds.push(`hold ${String(limb)}`),
        release: (limb) => holds.push(`release ${String(limb)}`),
      },
      onEvent: (e) => events.push(`${e.name}${e.reason ? `:${e.reason}` : ''}`),
    }),
    step(speed) {
      const frame = {
        dt: 1 / 60,
        x: walker.position.x,
        z: walker.position.z,
        yaw: 0,
        vx: 0,
        vz: speed,
      };
      b.actions.restore();
      motion.restore();
      b.actions.direct(frame);
      motion.update(frame);
      b.actions.apply(frame.dt);
      walker.position.x += motion.velocity[0] * frame.dt;
      walker.position.z += motion.velocity[1] * frame.dt;
      walker.updateMatrixWorld(true);
      b.t += frame.dt;
    },
  };
  return b;
}

const bar = (z: number, height = 0.15): ActionTarget => ({
  id: 7,
  x: 0,
  y: 0,
  z,
  yaw: 0,
  height,
  width: 1.2,
  depth: 0.04,
});

describe('the action list', () => {
  it('states every action of version 1 with where it stands', () => {
    const kinds = ACTION_LIST.map((a) => a.kind);
    for (const kind of [
      'hurdle',
      'jump-over',
      'vault',
      'jump',
      'duck-under',
      'climb',
      'push',
      'throw',
    ])
      expect(kinds).toContain(kind);
    expect(new Set(kinds).size).toBe(kinds.length);
    expect(actionKindOf('hurdle')?.inStride).toBe(true);
    expect(actionKindOf('nothing')).toBeNull();
    for (const a of ACTION_LIST) {
      expect(a.height[0]).toBeLessThanOrEqual(a.height[1]);
      expect(a.stride[0]).toBeLessThanOrEqual(1);
      expect(a.stride[1]).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('parseActionSources', () => {
  it('reads the actions a set states, and leaves out one that breaks a rule, saying why', () => {
    const read = parseActionSources({
      actions: [HOP, { ...HOP, name: 'late', entry: [5, 6] }, { name: 'bare' }, 3],
    });
    expect(read.actions.map((a) => a.name)).toEqual(['hurdle']);
    expect(read.refused.map((r) => r.name)).toEqual(['late', 'bare', 'action 3']);
    expect(read.refused[0].reason).toMatch(/entry after its act/);
    expect(read.actions[0].object).toMatchObject({ kind: 'bar', height: 0.15, left: 0 });
  });

  it('finds none in a file without the list', () => {
    expect(parseActionSources({ format: 'soma-motion', takes: [] }).actions).toEqual([]);
    expect(parseActionSources(null).actions).toEqual([]);
  });
});

describe('buildActions', () => {
  const { root } = rig();
  const json = file();
  const table = buildMotionTable(parseMotionSet(json, WITH_ACTIONS), root, NAMES);
  const plainTable = buildMotionTable(parseMotionSet(json, WITH_ACTIONS), rig().root, NAMES);
  const set = buildActions(parseActionSources(json).actions, table, root, POINTS);
  const hop = set.clips[0];
  const takeOf = table.data.takes[hop.take];

  it('reads the ranges, the path against the object and the time in the air', () => {
    expect(hop.actFirst - takeOf.first).toBe(UP * FPS);
    expect(hop.airSeconds).toBeCloseTo(DOWN - UP, 2);
    expect(hop.peak).toBeGreaterThan(0.03);
    expect(hop.peak).toBeLessThan(0.07);
    // the body is fitted where its root passes the object's middle: half way through the air
    expect((hop.key - hop.actFirst) / (hop.actLast - hop.actFirst)).toBeCloseTo(0.5, 0);
    // the run-up from the first way in to the take-off: 1.8 s at 3 m/s
    expect(
      hop.travel[hop.actFirst - hop.first] - hop.travel[hop.entryFirst - hop.first],
    ).toBeCloseTo((UP - 2.2) * SPEED, 0);
    expect(hop.speedIn).toBeCloseTo(SPEED, 0);
    // the soles pass within a few centimetres of the 0.15 m bar's top
    expect(Math.abs(hop.clearance)).toBeLessThan(0.1);
  });

  it('knows where the feet are in their stride while the body runs, and not while it stands', () => {
    const running = takeOf.first + 3 * FPS;
    expect(Number.isNaN(set.phase[running])).toBe(false);
    expect(set.stride[running]).toBeCloseTo(1, 0);
    expect(Number.isNaN(set.phase[takeOf.first + 5])).toBe(true);
    // half a stride on, the other foot: the feet are far apart; a whole stride on, the same
    const half = Math.round((0.5 / SPEED) * FPS);
    expect(poseCost(table, running, running + 2 * half)).toBeLessThan(
      poseCost(table, running, running + half) * 0.2,
    );
  });

  it('takes the action takes out of the general search, and leaves the others in', () => {
    const ahead = table.data.takes[0];
    for (let f = takeOf.first; f <= takeOf.last; f++) expect(table.matchable[f]).toBe(0);
    let kept = 0;
    for (let f = ahead.first; f <= ahead.last; f++) kept += table.matchable[f];
    expect(kept).toBeGreaterThan(200);
    // a table no action was read on is untouched
    let untouched = 0;
    for (let f = takeOf.first; f <= takeOf.last; f++) untouched += plainTable.matchable[f];
    expect(untouched).toBeGreaterThan(200);
  });

  it('reads the same on a copy of the rig at rest as on the character, long after the character has moved', () => {
    const character = rig();
    const sources = parseActionSources(json).actions;
    const data = parseMotionSet(json, WITH_ACTIONS);
    const direct = buildActions(
      sources,
      buildMotionTable(data, character.root, NAMES),
      character.root,
      POINTS,
    );
    // the copy, taken while it stands: the legs, and the joints an action is read by
    const copy = snapshotMotionRig(character.root, NAMES, POINTS.points);
    expect(copy.joints.map((j) => j.name)).toEqual(
      expect.arrayContaining(['HeadEnd', 'LeftHand', 'RightHand', 'LeftToeBase']),
    );
    // the character goes off and crouches, an arm raised
    for (const [name, bone] of character.bones) {
      if (name === 'Hips') bone.position.y = 0.45;
      else bone.rotateX(name.endsWith('Hand') ? 1.2 : 0.4);
    }
    const small = motionRigFromSnapshot(copy);
    const later = buildActions(sources, buildMotionTable(data, small, NAMES), small, POINTS);
    expect(later.refused).toEqual(direct.refused);
    expect(Array.from(later.restY)).toEqual(Array.from(direct.restY));
    expect(later.clips.map((clip) => clip.name)).toEqual(direct.clips.map((clip) => clip.name));
    for (const [k, clip] of later.clips.entries()) {
      const was = direct.clips[k];
      expect(clip.key).toBe(was.key);
      expect(clip.clearance).toBeCloseTo(was.clearance, 5);
      expect(clip.peak).toBeCloseTo(was.peak, 5);
      let worst = 0;
      for (let i = 0; i < was.points.length; i++)
        worst = Math.max(worst, Math.abs(clip.points[i] - was.points[i]));
      expect(worst).toBeLessThan(1e-5);
    }
  });

  it('leaves out an action whose take the set lacks, saying why', () => {
    const other = buildActions([{ ...HOP, take: 'missing' }], table, root, POINTS);
    expect(other.clips).toEqual([]);
    expect(other.refused[0].reason).toMatch(/missing/);
  });
});

describe('createActionLayer', () => {
  it('does nothing while it is off: a request is refused and the motion layer is undirected', () => {
    const b = bench();
    expect(b.actions.request('hurdle', bar(12)).ok).toBe(false);
    for (let i = 0; i < 120; i++) b.step(SPEED);
    expect(b.actions.state).toBe('idle');
    expect(b.motion.direction.hold).toBe(false);
    expect(b.motion.direction.rate).toBe(1);
    expect(b.motion.direction.stride).toBe(1);
    expect(b.events).toEqual([]);
  });

  it('refuses what it cannot do, with a reason and the numbers', () => {
    const b = bench();
    b.actions.on = true;
    expect(b.actions.request('somersault').reason).toBe('unknown-action');
    expect(b.actions.request('hurdle').reason).toBe('needs-object');
    const high = b.actions.request('hurdle', bar(12, 0.6));
    expect(high.reason).toBe('too-high');
    expect(high.words).toMatch(/0\.60 m high/);
    expect(b.actions.request('hurdle', bar(12, 0.1)).ok).toBe(true);
  });

  it('comes in at a run on the right foot, takes off at its mark, and hands back to the run', () => {
    for (const distance of [14, 14.4, 14.9, 15.3]) {
      const b = bench();
      b.actions.on = true;
      let takeOff = NaN;
      let landed = NaN;
      let asked = false;
      const takes = new Set<string>();
      for (let i = 0; i < 60 * 8; i++) {
        if (!asked && b.t > 2.5) {
          asked = true;
          expect(b.actions.request('hurdle', bar(distance)).ok).toBe(true);
        }
        b.step(b.t > 0.5 ? SPEED : 0);
        if (b.actions.phase === 'act' && Number.isNaN(takeOff)) takeOff = b.motion.debug.root[1];
        if (b.events.includes('landed') && Number.isNaN(landed)) landed = b.motion.debug.root[1];
        if (b.actions.state === 'playing') expect(b.motion.debug.take).toBe('hop');
        if (b.t > 2.4) takes.add(b.motion.debug.take);
      }
      expect(b.events, `bar at ${String(distance)}`).toEqual(['started', 'landed', 'done']);
      // in step when it came in: the feet were near the frame it took
      expect(b.actions.measures.entryCost).toBeLessThan(40);
      // it left the floor before the bar and landed past it, the bar near the middle
      expect(takeOff).toBeLessThan(distance - 0.2);
      expect(landed).toBeGreaterThan(distance + 0.2);
      expect(Math.abs((takeOff + landed) / 2 - distance)).toBeLessThan(0.35);
      // and it is running again, by the search, in the running take
      expect(b.actions.state).toBe('idle');
      expect(b.motion.debug.take).toBe('ahead');
      expect(b.motion.speed).toBeGreaterThan(2.5);
      expect([...takes].sort()).toEqual(['ahead', 'hop']);
    }
  });

  it('plays the time in the air as gravity has it, at the speed it came in with', () => {
    const b = bench();
    b.actions.on = true;
    let asked = false;
    let top = 0;
    let frames = 0;
    let slowest = Infinity;
    let fastest = 0;
    for (let i = 0; i < 60 * 8; i++) {
      if (!asked && b.t > 2.5) {
        asked = true;
        b.actions.request('hurdle', bar(14, 0.3));
      }
      b.step(b.t > 0.5 ? SPEED : 0);
      if (b.actions.phase === 'act') {
        frames += 1;
        top = Math.max(top, b.actions.lift);
        const v = Math.hypot(b.motion.velocity[0], b.motion.velocity[1]);
        slowest = Math.min(slowest, v);
        fastest = Math.max(fastest, v);
      }
    }
    const m = b.actions.measures;
    // a bar twice as high as the take's: the arc is raised to clear it
    expect(m.rise).toBeGreaterThan(0.1);
    expect(top).toBeGreaterThan(m.rise - 0.1);
    // as long in the air as a body that rises that far: 2 * sqrt(2 h / g)
    expect(m.airPlayed).toBeCloseTo(2 * Math.sqrt((2 * m.rise) / 9.81), 1);
    expect(frames / 60).toBeCloseTo(m.airPlayed, 1);
    // the run's speed all the way across
    expect(slowest).toBeGreaterThan(m.carried * 0.95);
    expect(fastest).toBeLessThan(m.carried * 1.05);
    expect(m.carried).toBeCloseTo(SPEED, 0);
  });

  it('fails with a reason when it is asked too close', () => {
    const b = bench();
    b.actions.on = true;
    for (let i = 0; i < 60 * 3; i++) b.step(SPEED);
    const z = b.motion.debug.root[1];
    expect(b.actions.request('hurdle', bar(z + 0.8)).ok).toBe(true);
    for (let i = 0; i < 30; i++) b.step(SPEED);
    expect(b.events).toEqual(['failed:too-close']);
    expect(b.actions.state).toBe('idle');
    expect(b.motion.direction.hold).toBe(false);
  });

  it('ends when the body is hit: the physics has it, and the motion layer is undirected', () => {
    const b = bench();
    b.actions.on = true;
    let asked = false;
    for (let i = 0; i < 60 * 8 && !b.events.includes('failed:hit'); i++) {
      if (!asked && b.t > 2.5) {
        asked = true;
        b.actions.request('hurdle', bar(14));
      }
      if (b.actions.phase === 'act') b.motion.gate = 0;
      b.step(b.t > 0.5 ? SPEED : 0);
    }
    expect(b.events).toEqual(['started', 'failed:hit']);
    expect(b.actions.state).toBe('idle');
    expect(b.motion.direction.hold).toBe(false);
    expect(b.actions.lift).toBe(0);
  });

  it('cannot be taken back between its take-off and its landing, and can before', () => {
    const b = bench();
    b.actions.on = true;
    let asked = false;
    for (let i = 0; i < 60 * 8 && b.actions.phase !== 'act'; i++) {
      if (!asked && b.t > 2.5) {
        asked = true;
        b.actions.request('hurdle', bar(14));
      }
      b.step(b.t > 0.5 ? SPEED : 0);
    }
    expect(b.actions.cancel()).toBe(false);
    expect(b.actions.request('jump').reason).toBe('busy');
    const c = bench();
    c.actions.on = true;
    c.actions.request('hurdle', bar(30));
    expect(c.actions.cancel()).toBe(true);
    expect(c.events).toEqual(['failed:cancelled']);
  });

  it('says a landing with no floor under it', () => {
    const b = bench((_x, _y, z) => (z > 13 ? -5 : 0));
    b.actions.on = true;
    let asked = false;
    for (let i = 0; i < 60 * 8; i++) {
      if (!asked && b.t > 2.5) {
        asked = true;
        b.actions.request('hurdle', bar(14));
      }
      b.step(b.t > 0.5 ? SPEED : 0);
    }
    expect(b.events).toEqual(['started', 'failed:no-floor']);
  });

  it('the plain way starts the clip at its distance, with nothing fitted', () => {
    const b = bench();
    b.actions.on = true;
    let asked = false;
    let top = 0;
    for (let i = 0; i < 60 * 8; i++) {
      if (!asked && b.t > 2.5) {
        asked = true;
        b.actions.request('hurdle', bar(14, 0.3), { plain: true });
      }
      b.step(b.t > 0.5 ? SPEED : 0);
      top = Math.max(top, Math.abs(b.actions.lift));
      if (b.actions.state === 'playing') {
        expect(b.motion.direction.stride).toBe(1);
        expect(b.motion.direction.plain).toBe(true);
      }
    }
    expect(top).toBe(0);
    // the take's own feet pass 0.2 m up: a 0.3 m bar is clipped, and said once
    expect(b.events.filter((e) => e === 'failed:clipped')).toHaveLength(1);
    expect(b.events[0]).toBe('started');
    expect(b.motion.direction.plain).toBe(false);
  });

  it('from standing: the action from its own start, its contacts held, its release said', () => {
    const b = bench();
    b.actions.on = true;
    for (let i = 0; i < 30; i++) b.step(0);
    expect(b.actions.request('jump').ok).toBe(true);
    for (let i = 0; i < 60 * 7; i++) b.step(0);
    expect(b.events).toEqual(['started', 'contact', 'release', 'landed', 'done']);
    expect(b.holds).toEqual(['hold 0', 'release 0']);
    expect(b.actions.state).toBe('idle');
    // back in the body's own standing a moment later
    for (let i = 0; i < 60; i++) b.step(0);
    expect(b.motion.engaged).toBe(false);
  });

  it('is not put off by a host that spreads the searches: its frame is gone to at once, its way out is a search that cannot wait', () => {
    // a host that lets through no search that could wait
    const asked: boolean[] = [];
    const b = bench(undefined, (must) => {
      asked.push(must);
      return must;
    });
    b.actions.on = true;
    for (let i = 0; i < 30; i++) b.step(0);
    expect(b.motion.engaged).toBe(false);
    asked.length = 0;
    expect(b.actions.request('jump').ok).toBe(true);
    const searches = b.motion.debug.searches;
    const jumps = b.motion.debug.jumps;
    b.step(0);
    // gone to its frame on the frame it was asked: no search was made or asked for
    expect(b.events).toEqual(['started']);
    expect(b.motion.debug.take).toBe('spring');
    expect(b.motion.debug.jumps).toBe(jumps + 1);
    expect(b.motion.debug.searches).toBe(searches);
    expect(asked).toEqual([]);
    for (let i = 0; i < 60 * 7 && b.actions.state !== 'idle'; i++) {
      // while it holds the take nothing is looked for
      expect(asked).toEqual([]);
      expect(b.motion.debug.searches).toBe(searches);
      b.step(0);
    }
    expect(b.events).toEqual(['started', 'contact', 'release', 'landed', 'done']);
    // the way out, on the frame it lets go: looked for at once, as a search that cannot wait
    expect(asked).toEqual([true]);
    expect(b.motion.debug.searches).toBe(searches + 1);
    expect(b.motion.debug.take).not.toBe('spring');
    expect(b.motion.direction.release).toBe(false);
  });

  it('writes the hips higher only while it plays, and takes it off again', () => {
    const b = bench();
    b.actions.on = true;
    const hips = b.root.getObjectByName('Hips') as Object3D;
    let asked = false;
    let lifted = 0;
    for (let i = 0; i < 60 * 8; i++) {
      if (!asked && b.t > 2.5) {
        asked = true;
        b.actions.request('hurdle', bar(14, 0.3));
      }
      b.step(b.t > 0.5 ? SPEED : 0);
      if (b.actions.lift > 0.02) {
        lifted += 1;
        const withLift = hips.position.y;
        b.actions.restore();
        expect(hips.position.y).toBeCloseTo(withLift - b.actions.lift, 5);
        hips.position.y = withLift;
      }
    }
    expect(lifted).toBeGreaterThan(10);
  });
});
