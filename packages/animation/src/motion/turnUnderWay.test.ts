/**
 * A turn under way at a run, as performed (`MotionLayer.turnUnderWay`), on the engine's own
 * shared set and a real exported skeleton (Hollow Reign's Ari as the site serves her; both
 * in large-file storage: on a checkout without the bytes the suite skips itself).
 *
 * The shared set states no such take, so the suite makes two sets of it. In one, a take of
 * the set that turns right round while it travels is stated to be a turn under way: a take
 * that states it is that turn and nothing else, so no plain run ever plays its steps. In
 * the other, a copy of the set's straight run is added under the word: the body's own
 * strides, so its first landing always agrees with the run; what is read on it is how the
 * walk enters it (at a landing where the planted foot agrees, never part-way in), that the
 * game's facing then turns only as the take turns the body, and that it is left at a
 * landing. `'steered'` (the default): as before, step for step.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createDirectedWalk } from './directedWalk';
import { GAIT_RUN } from './gait';
import { readMotionSource } from './motionBinary';
import {
  buildMotionTable,
  MOTION_FEATURES,
  parseMotionSet,
  type MotionTable,
  type MotionTakeSource,
} from './motionData';
import { createMotionLayer } from './motionLayer';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SKELETON = `${ROOT}docs/public/games/hollow-reign/characters/ari/skeleton.json`;
const SET = fileURLToPath(new URL('../../assets/everyday-v1.motion.bin', import.meta.url));

/** How far a planted foot may be from where the frame gone to has it, metres (the walk's own bound). */
const AGREE_M = 0.03;
/** The take of the shared set that turns right round to his right while it travels. */
const TURNER = 'jog_around__take_run_around2';
/** The shared set's straight run, and the name its copy is added under. */
const STRAIGHT = 'run_ahead__take_run_ahead';
const MADE = 'made_turn_under_way';

/**
 * Whether a file is here with its bytes (not a large-file pointer, not missing).
 *
 * @param path The file.
 * @returns True when its bytes are real.
 */
function real(path: string): boolean {
  if (!existsSync(path)) return false;
  return !readFileSync(path)
    .subarray(0, 24)
    .toString('latin1')
    .startsWith('version https://git-lfs');
}

const have = real(SKELETON) && real(SET);

interface Rig {
  group: Object3D;
  holder: Object3D;
  root: Object3D;
  bones: Bone[];
}

/**
 * The skeleton as bones, standing at rest under a holder the layer's offset moves.
 *
 * @returns The rig.
 */
function rig(): Rig {
  const file = JSON.parse(readFileSync(SKELETON, 'utf8')) as {
    joints: {
      name: string;
      parent: number;
      local_position: number[];
      local_rotation_xyzw: number[];
    }[];
  };
  const group = new Object3D();
  const holder = new Object3D();
  const root = new Object3D();
  group.add(holder);
  holder.add(root);
  const bones: Bone[] = [];
  for (const joint of file.joints) {
    const bone = new Bone();
    bone.name = joint.name;
    bone.position.fromArray(joint.local_position);
    bone.quaternion.fromArray(joint.local_rotation_xyzw);
    bones.push(bone);
    if (joint.parent < 0) root.add(bone);
    else bones[joint.parent].add(bone);
  }
  group.updateMatrixWorld(true);
  return { group, holder, root, bones };
}

/** A landing as a set states it in a turn under way. */
interface Landing {
  foot: string;
  frame: number;
  pathTurnedSoFarDeg: number;
}

let takesRead: MotionTakeSource[] | null = null;
let sourceRead: Record<string, unknown> | null = null;
/**
 * The shared set's takes as a page reads them for getting about (without its get-ups).
 *
 * @returns The takes, and the rest of the file.
 */
function source(): { takes: MotionTakeSource[]; rest: Record<string, unknown> } {
  if (takesRead === null || sourceRead === null) {
    const read = readMotionSource(new Uint8Array(readFileSync(SET))).source;
    takesRead = read.takes.filter((take) => take.module !== 'getups');
    sourceRead = read as unknown as Record<string, unknown>;
  }
  return { takes: takesRead, rest: sourceRead };
}

/**
 * A table of the shared set with other takes in place of its own.
 *
 * @param takes The takes.
 * @returns The table, on the rig.
 */
function tableOf(takes: MotionTakeSource[]): MotionTable {
  return buildMotionTable(parseMotionSet({ ...source().rest, takes }), rig().root);
}

/**
 * Every landing of a foot in a take, by the table's own marks, with how far the take has
 * turned the body since the first of them.
 *
 * @param t The table.
 * @param name The take.
 * @param running Only the landings on its level run.
 * @returns The landings, frames counted into the take.
 */
function landings(t: MotionTable, name: string, running: boolean): Landing[] {
  const take = t.data.takes.find((x) => x.name === name);
  if (take === undefined) return [];
  const out: Landing[] = [];
  let turned = 0;
  for (let f = take.first + 1; f <= take.last; f++) {
    if (out.length > 0) turned += t.rootStep[(f - 1) * 3 + 2];
    for (let k = 0; k < 2; k++) {
      if (t.contacts[f * 2 + k] !== 1 || t.contacts[(f - 1) * 2 + k] === 1) continue;
      if (running && !(t.gaits.level[f] === 1 && t.gaits.now[f] === GAIT_RUN)) continue;
      // (a set's turn under way begins on a landing of the right foot here)
      if (out.length === 0 && running && k !== 1) continue;
      // (one landing a frame: a set states them in order)
      if (out.length > 0 && out[out.length - 1].frame === f - take.first) continue;
      out.push({
        foot: k === 0 ? 'left' : 'right',
        frame: f - take.first,
        pathTurnedSoFarDeg: (turned * 180) / Math.PI,
      });
    }
  }
  return out;
}

interface Sets {
  /** The shared set as it is. */
  plain: MotionTable;
  /** With its take that turns right round stated to be a turn under way. */
  marked: MotionTable;
  /** With a copy of its straight run added, stated to be a turn under way to his right. */
  made: MotionTable;
  /**
   * The same copy, each landing stated on the foot that is in the air there: no stance of
   * it can agree with a planted foot, so it is waited for and never entered.
   */
  never: MotionTable;
  /** What was stated in each. */
  markedSteps: Landing[];
  madeSteps: Landing[];
}

let sets: Sets | null = null;
/**
 * The three sets (built once).
 *
 * @returns Them.
 */
function three(): Sets {
  if (sets !== null) return sets;
  const { takes } = source();
  const plain = tableOf(takes);
  const markedSteps = landings(plain, TURNER, false);
  const marked = tableOf(
    takes.map((take) =>
      take.name === TURNER
        ? { ...take, turnUnderWay: { turnDeg: -170, steps: markedSteps } }
        : take,
    ),
  );
  const madeSteps = landings(plain, STRAIGHT, true);
  const straight = takes.find((take) => take.name === STRAIGHT);
  const made = tableOf([
    ...takes,
    ...(straight === undefined
      ? []
      : [{ ...straight, name: MADE, turnUnderWay: { turnDeg: -45, steps: madeSteps } }]),
  ]);
  const swapped = madeSteps.map((step) => ({
    ...step,
    foot: step.foot === 'left' ? ('right' as const) : ('left' as const),
  }));
  const never = tableOf([
    ...takes,
    ...(straight === undefined
      ? []
      : [{ ...straight, name: MADE, turnUnderWay: { turnDeg: -45, steps: swapped } }]),
  ]);
  sets = { plain, marked, made, never, markedSteps, madeSteps };
  return sets;
}

/** The name a copy of the straight run that turns as it runs is added under. */
const BENT = 'made_turn_under_way_bent';
/** How far past the way to the spot a performed turn may leave him, degrees (the walk's bound). */
const PAST_DEG = 5;

/**
 * The shared set with a copy of its straight run that TURNS to his right as it runs, stated
 * to be a turn under way: over each of its first steps the body is turned by a stated angle
 * while both feet are in the air, the hips' path and facing bent together. Every stance of
 * it is then the straight run's own stance against the body, and no planted foot is moved.
 *
 * @param turns What each step from a stated landing to the next turns him to his right, degrees.
 * @returns The table, and the landings stated.
 */
function bent(turns: number[]): { table: MotionTable; steps: Landing[] } {
  const { takes } = source();
  const { plain, madeSteps } = three();
  const straight = takes.find((take) => take.name === STRAIGHT);
  const at = plain.data.takes.find((take) => take.name === STRAIGHT);
  if (straight === undefined || at === undefined) throw new Error('no straight run');
  const steps = madeSteps.slice(0, turns.length + 1);
  const F = straight.frames;
  const air = (f: number): boolean =>
    plain.contacts[(at.first + f) * 2] !== 1 && plain.contacts[(at.first + f) * 2 + 1] !== 1;
  // (how far he has been turned by each frame, radians: left positive)
  const by = new Float64Array(F);
  const step = new Float64Array(F);
  for (let i = 0; i + 1 < steps.length; i++) {
    const from = steps[i].frame;
    const to = steps[i + 1].frame;
    const frames: number[] = [];
    for (let f = from; f < to; f++) if (air(f) && air(f + 1)) frames.push(f);
    if (frames.length === 0) for (let f = from; f < to; f++) frames.push(f);
    for (const f of frames) step[f] = (-turns[i] * Math.PI) / 180 / frames.length;
  }
  for (let f = 1; f < F; f++) by[f] = by[f - 1] + step[f - 1];
  const hips = Float32Array.from(straight.bones.Hips);
  const root = Float32Array.from(straight.root);
  for (let f = 0; f < F; f++) {
    const s = Math.sin(by[f] / 2);
    const c = Math.cos(by[f] / 2);
    const x = straight.bones.Hips[f * 4];
    const y = straight.bones.Hips[f * 4 + 1];
    const z = straight.bones.Hips[f * 4 + 2];
    const w = straight.bones.Hips[f * 4 + 3];
    hips[f * 4] = c * x + s * z;
    hips[f * 4 + 1] = c * y + s * w;
    hips[f * 4 + 2] = c * z - s * x;
    hips[f * 4 + 3] = c * w - s * y;
    if (f + 1 < F) {
      const dx = straight.root[(f + 1) * 3] - straight.root[f * 3];
      const dz = straight.root[(f + 1) * 3 + 2] - straight.root[f * 3 + 2];
      const cos = Math.cos(by[f]);
      const sin = Math.sin(by[f]);
      root[(f + 1) * 3] = root[f * 3] + dx * cos + dz * sin;
      root[(f + 1) * 3 + 2] = root[f * 3 + 2] - dx * sin + dz * cos;
    }
  }
  let all = 0;
  for (const turn of turns) all += turn;
  const table = tableOf([
    ...takes,
    {
      ...straight,
      name: BENT,
      bones: { ...straight.bones, Hips: hips },
      root,
      turnUnderWay: { turnDeg: -all, steps },
    },
  ]);
  return { table, steps };
}

/**
 * The largest angle the spot stands on the OTHER side of his way of travel than the side he
 * was sent to, from an update on, while he travels with more than 3 m to go.
 *
 * @param r The run.
 * @param bearing Where the spot lay against the game's facing when he was sent, degrees.
 * @param metres How far off it lay.
 * @param from The first update counted (after the sending aside).
 * @returns Degrees (0: never on the other side).
 */
function pastMost(r: Run, bearing: number, metres: number, from: number): number {
  // (he was sent from where the 230th update left him)
  const way = r.path[229 * 3 + 2] + (bearing * Math.PI) / 180;
  const sx = r.path[229 * 3] + Math.sin(way) * metres;
  const sz = r.path[229 * 3 + 1] + Math.cos(way) * metres;
  const side = bearing >= 0 ? 1 : -1;
  let most = 0;
  for (let n = Math.max(from, 6); n < r.yaw.length; n++) {
    const p = (230 + n) * 3;
    const o = p - 6 * 3;
    const tx = r.path[p] - r.path[o];
    const tz = r.path[p + 1] - r.path[o + 1];
    // (his way of travel: his place over a tenth of a second, at more than 1 m a second)
    if (Math.hypot(tx, tz) < 0.1 || Math.hypot(sx - r.path[p], sz - r.path[p + 1]) < 3) continue;
    const off = Math.atan2(sx - r.path[p], sz - r.path[p + 1]) - Math.atan2(tx, tz);
    most = Math.max(most, -side * Math.atan2(Math.sin(off), Math.cos(off)));
  }
  return (most * 180) / Math.PI;
}

interface Run {
  /** The walker's place and facing, step by step. */
  path: number[];
  /** Per update after the sending aside: the take playing (its place in the set), the frame, whether the walk says it is on a performed turn under way, the game's facing. */
  take: number[];
  frame: number[];
  turning: boolean[];
  yaw: number[];
  /** The place left and the frame gone to at the first update the walk said so (-1: never). */
  from: number;
  to: number;
  /** What the plan said after the sending aside. */
  limited: boolean;
  /** Metres from the spot when it said it had arrived (NaN: it did not). */
  error: number;
}

/**
 * Send a fresh body running to a spot 30 m ahead and, under way, to a spot to one side;
 * step it until it has arrived, 60 steps a second, in the order a host steps them.
 *
 * @param t The set.
 * @param bearing Where the second spot lies against the game's facing, degrees (left positive).
 * @param metres How far off it lies.
 * @param word The switch; absent: as the layer is made.
 * @returns What happened.
 */
function run(t: MotionTable, bearing: number, metres: number, word?: 'steered' | 'performed'): Run {
  const body = rig();
  const walker = { x: 0, z: 0, yaw: 0 };
  const motion = createMotionLayer({
    root: body.root,
    table: t,
    ...(word !== undefined ? { turnUnderWay: word } : {}),
    onOffset: (x, z, turn) => {
      body.holder.position.set(x, 0, z);
      body.holder.rotation.y = turn;
    },
  });
  motion.on = true;
  const walk = createDirectedWalk({ motion });
  const rest = body.bones.map((bone) => ({ q: bone.quaternion.clone(), p: bone.position.clone() }));
  const out: Run = {
    path: [],
    take: [],
    frame: [],
    turning: [],
    yaw: [],
    from: -1,
    to: -1,
    limited: false,
    error: NaN,
  };
  walk.onArrive = (arrival) => {
    out.error = arrival.error;
  };
  const dt = 1 / 60;
  let sent = false;
  const step = (): void => {
    walk.update(dt, walker);
    const turning = (walk as { turningUnderWay?: boolean }).turningUnderWay === true;
    const place = motion.cursor;
    motion.restore();
    for (let b = 0; b < rest.length; b++) {
      body.bones[b].quaternion.copy(rest[b].q);
      body.bones[b].position.copy(rest[b].p);
    }
    body.group.position.set(walker.x, 0, walker.z);
    body.group.rotation.y = walker.yaw;
    motion.update({
      dt,
      x: walker.x,
      z: walker.z,
      yaw: walker.yaw,
      vx: walk.ask[0],
      vz: walk.ask[1],
    });
    out.path.push(walker.x, walker.z, walker.yaw);
    if (!sent) return;
    const f = motion.engaged && motion.cursor >= 0 ? Math.floor(motion.cursor) : -1;
    out.take.push(f >= 0 ? t.data.takeOf[f] : -1);
    out.frame.push(f);
    out.turning.push(turning);
    out.yaw.push(walker.yaw);
    if (turning && out.to < 0) {
      out.from = place;
      out.to = f;
    }
  };
  for (let i = 0; i < 30; i++) step();
  walk.go({ x: 0, z: 30, pace: 3.4 }, walker);
  for (let n = 0; n < 60 * 40 && walk.active; n++) {
    if (n === 200) {
      const way = walker.yaw + (bearing * Math.PI) / 180;
      const plan = walk.go(
        { x: walker.x + Math.sin(way) * metres, z: walker.z + Math.cos(way) * metres, pace: 3.4 },
        walker,
      );
      out.limited = plan.limited;
      sent = true;
    }
    step();
  }
  return out;
}

/**
 * How many updates of a run played a take.
 *
 * @param t The set.
 * @param r The run.
 * @param name The take.
 * @returns The count.
 */
function played(t: MotionTable, r: Run, name: string): number {
  const i = t.data.takes.findIndex((take) => take.name === name);
  return r.take.filter((take) => take === i).length;
}

describe.skipIf(!have)('a turn under way at a run, as performed', () => {
  it('the set`s reader keeps what a take states of it, and only when it is whole', () => {
    const { takes } = source();
    const { plain, madeSteps } = three();
    expect(madeSteps.length).toBeGreaterThanOrEqual(3);
    expect(madeSteps[0].foot).toBe('right');
    const state = (steps: Landing[]): ReturnType<typeof parseMotionSet> =>
      parseMotionSet({
        ...source().rest,
        takes: takes.map((take) =>
          take.name === STRAIGHT ? { ...take, turnUnderWay: { turnDeg: -45, steps } } : take,
        ),
      });
    const kept = state(madeSteps).takes.find((take) => take.name === STRAIGHT);
    const first = plain.data.takes.find((take) => take.name === STRAIGHT)?.first ?? -1;
    expect(kept?.turnUnderWay?.turn).toBeCloseTo((-45 * Math.PI) / 180, 6);
    expect(kept?.turnUnderWay?.steps.map((s) => s.frame - first)).toEqual(
      madeSteps.map((s) => s.frame),
    );
    expect(kept?.turnUnderWay?.steps.map((s) => s.foot)).toEqual(
      madeSteps.map((s) => (s.foot === 'left' ? 0 : 1)),
    );
    // (two landings are no turn; landings out of order are not kept: the take is a plain take)
    const few = state(madeSteps.slice(0, 2)).takes.find((take) => take.name === STRAIGHT);
    expect(few?.turnUnderWay).toBeUndefined();
    const mixed = state([madeSteps[1], madeSteps[0], madeSteps[2]]);
    expect(mixed.takes.find((take) => take.name === STRAIGHT)?.turnUnderWay).toBeUndefined();
    // Reads the whole set and makes it three times: seconds on a slow machine.
  }, 60_000);

  it('a take that states it is in no search and holds no stretch, and the set reads the same with it', () => {
    const { plain, made } = three();
    const take = made.data.takes.find((x) => x.name === MADE);
    expect(take).toBeDefined();
    if (take === undefined) return;
    const F = plain.data.frames;
    expect(take.first).toBe(F);
    let searched = 0;
    let stretched = 0;
    for (let f = take.first; f <= take.last; f++) {
      searched += made.matchable[f];
      if (made.gaits.stretchOf[f] >= 0) stretched += 1;
    }
    expect(searched).toBe(0);
    expect(stretched).toBe(0);
    // (every take that was there is searched, weighed and paced as it was)
    expect(Array.from(made.matchable.subarray(0, F))).toEqual(Array.from(plain.matchable));
    expect(Array.from(made.mean)).toEqual(Array.from(plain.mean));
    expect(Array.from(made.scale)).toEqual(Array.from(plain.scale));
    expect(made.gaits.bands).toEqual(plain.gaits.bands);
    expect(made.gaits.stretches.length).toBe(plain.gaits.stretches.length);
  });

  it('is off unless a game states it, and then nothing is changed', () => {
    const { plain } = three();
    expect(run(plain, -45, 12, 'steered').path).toEqual(run(plain, -45, 12).path);
  });

  it('off: a run sent aside never plays a take that states a turn under way', () => {
    const { plain, marked, markedSteps } = three();
    expect(markedSteps.length).toBeGreaterThanOrEqual(3);
    // (as the set is, the search answers a run sent a quarter turn to his right or right
    // back with that take: what the word of the set is for)
    let before = 0;
    let after = 0;
    for (const bearing of [-90, 180, -60, 60, 0]) {
      before += played(plain, run(plain, bearing, 8), TURNER);
      after += played(marked, run(marked, bearing, 8), TURNER);
    }
    expect(before).toBeGreaterThan(0);
    expect(after).toBe(0);
  });

  it('performed, on a set with no such take: steered step for step as before, and nothing said', () => {
    const { plain } = three();
    const off = run(plain, -45, 12);
    const on = run(plain, -45, 12, 'performed');
    expect(off.limited).toBe(false);
    expect(on.limited).toBe(false);
    expect(on.path).toEqual(off.path);
    expect(on.turning.includes(true)).toBe(false);
  });

  it('performed, waited for and never entered: the run ends where it ends without the word, step for step', () => {
    const { never } = three();
    const i = never.data.takes.findIndex((take) => take.name === MADE);
    expect(never.data.takes[i].turnUnderWay).toBeDefined();
    for (const [bearing, metres] of [
      [-45, 12],
      [-30, 8],
      [-60, 40],
    ] as const) {
      const off = run(never, bearing, metres);
      const on = run(never, bearing, metres, 'performed');
      // (never on it, none of its frames played)
      expect(on.turning.includes(true)).toBe(false);
      expect(on.take.includes(i)).toBe(false);
      // (the same place and facing at every update, the same frames, the same arrival)
      expect(on.path).toEqual(off.path);
      expect(on.frame).toEqual(off.frame);
      expect(on.limited).toBe(off.limited);
      expect(Number.isFinite(on.error)).toBe(true);
      expect(on.error).toBe(off.error);
    }
  });

  it('performed: entered at a landing where the planted foot agrees, the facing turned by the take alone, left at a landing', () => {
    const { made, madeSteps } = three();
    const i = made.data.takes.findIndex((take) => take.name === MADE);
    const take = made.data.takes[i];
    const on = run(made, -45, 40, 'performed');
    const off = run(made, -45, 40);
    // (off: its frames are never played)
    expect(off.take.includes(i)).toBe(false);
    // (on: entered, and only while the walk says so is the take played)
    expect(on.turning.includes(true)).toBe(true);
    const a = on.turning.indexOf(true);
    const b = on.turning.lastIndexOf(true);
    for (let n = 0; n < on.take.length; n++)
      if (on.take[n] === i) expect(on.turning[n] || n === b + 1).toBe(true);
    // (until the update it is entered in, he is steered exactly as without the word: the
    // same place and facing at every update; 230 updates lie before the sending aside)
    expect(on.path.slice(0, (230 + a) * 3)).toEqual(off.path.slice(0, (230 + a) * 3));
    // (in one of its first three stances, at a frame whose planted foot is where the run
    // has it)
    const into = on.to - take.first;
    let landing = -1;
    for (let s = 0; s < 3 && s + 1 < madeSteps.length; s++)
      if (into >= madeSteps[s].frame && into < madeSteps[s + 1].frame) landing = s;
    expect(landing).toBeGreaterThanOrEqual(0);
    const k = madeSteps[Math.max(0, landing)].foot === 'left' ? 0 : 1;
    const o = 12 + k * 3;
    const N = MOTION_FEATURES;
    const p = Math.floor(on.from);
    const q = Math.min(made.data.takes[made.data.takeOf[p]].last, p + 1);
    const u = on.from - p;
    const hx = made.features[p * N + o] + (made.features[q * N + o] - made.features[p * N + o]) * u;
    const hz =
      made.features[p * N + o + 2] +
      (made.features[q * N + o + 2] - made.features[p * N + o + 2]) * u;
    const gap =
      Math.hypot(made.features[on.to * N + o] - hx, made.features[on.to * N + o + 2] - hz) /
      made.scale[12];
    expect(made.contacts[on.to * 2 + k]).toBe(1);
    expect(gap).toBeLessThanOrEqual(AGREE_M + 1e-6);
    // (the game's facing turns only as the take turns the body: by what the take's own
    // frames turn it between the frame entered and the frame left, a few degrees on this
    // straight run)
    let own = 0;
    for (let f = on.frame[a]; f < on.frame[b]; f++) own += made.rootStep[f * 3 + 2];
    const turned = on.yaw[b] - on.yaw[a];
    expect(Math.abs(turned - own)).toBeLessThan((1.5 * Math.PI) / 180);
    expect(Math.abs(turned)).toBeLessThan((10 * Math.PI) / 180);
    // (left at a landing of the take, here its last: nothing of the spot's way is in it)
    const last = madeSteps[madeSteps.length - 1].frame;
    expect(Math.abs(on.frame[b] - take.first - last)).toBeLessThanOrEqual(2);
    // (and the run goes on to the spot)
    expect(Number.isFinite(on.error)).toBe(true);
  });

  it('performed: left before the step that would carry him past the way to the spot', () => {
    expect(three().madeSteps.length).toBeGreaterThanOrEqual(5);
    for (const sent of [45, 60]) {
      // (a take whose steps turn more each time, as a performed one does: three steps of 2
      // degrees, then one that turns him 20 degrees more than he was sent: at the landing
      // before it more than half of that step is still to turn, and the step would carry
      // him past the way to the spot by more than 5 degrees)
      const { table, steps } = bent([2, 2, 2, sent + 20]);
      const i = table.data.takes.findIndex((take) => take.name === BENT);
      const take = table.data.takes[i];
      // (the copy turns as stated: the table reads each step's turn off its hips, a few
      // degrees of it into the stances either side)
      let fourth = 0;
      for (let f = take.first + steps[3].frame; f < take.first + steps[4].frame; f++)
        fourth += table.rootStep[f * 3 + 2];
      expect((fourth * 180) / Math.PI).toBeLessThan(-(sent + 10));
      expect((fourth * 180) / Math.PI).toBeGreaterThan(-(sent + 21));
      const on = run(table, -sent, 40, 'performed');
      const off = run(table, -sent, 40);
      // (entered, and played)
      expect(on.turning.includes(true), `sent ${String(sent)}: entered`).toBe(true);
      expect(on.take.includes(i)).toBe(true);
      const b = on.turning.lastIndexOf(true);
      const into = on.frame[b] - take.first;
      const landed = steps.map((s) => String(s.frame)).join(', ');
      const said = `sent ${String(sent)}, left at frame ${String(into)} (landings ${landed})`;
      // (steered, the spot never stands more than the bound on the other side of his way...)
      expect(pastMost(off, -sent, 40, 0), `${said}: steered`).toBeLessThanOrEqual(PAST_DEG);
      // (...and after the performed turn is left it never does either: he is not turned
      // past the spot and steered back)
      expect(pastMost(on, -sent, 40, b + 1), `${said}: performed`).toBeLessThanOrEqual(PAST_DEG);
      // (it was left at the landing before that step, and he arrives)
      expect(into).toBeLessThan(steps[3].frame + 3);
      expect(Number.isFinite(on.error)).toBe(true);
    }
  });
});
