/**
 * Where a body in motion goes over to another take (`MotionLayer.changeEntry`), on the
 * engine's own shared set and a real exported skeleton (Hollow Reign's Ari as the site
 * serves her; both in large-file storage: on a checkout without the bytes the suite skips
 * itself).
 *
 * `'planted'`: every change of take a body in motion makes is at a frame where the same
 * feet are down as in the frame it leaves and each planted foot is within 3 cm of where
 * that frame has it against the body; or, where the set has no such frame within a stride,
 * it is made as before and counted. `'matched'` (the default): as before, step for step.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createDirectedWalk } from './directedWalk';
import { GAIT_STAND } from './gait';
import { readMotionSource } from './motionBinary';
import { buildMotionTable, MOTION_FEATURES, parseMotionSet, type MotionTable } from './motionData';
import { createMotionLayer } from './motionLayer';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SKELETON = `${ROOT}docs/public/games/hollow-reign/characters/ari/skeleton.json`;
const SET = fileURLToPath(new URL('../../assets/everyday-v1.motion.bin', import.meta.url));

/** How far a planted foot may be from where the frame gone to has it, metres (the layer's own bound). */
const AGREE_M = 0.03;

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

let shared: MotionTable | null = null;
/**
 * The shared set as a page reads it for getting about (without its get-ups), on the rig.
 *
 * @returns The table (built once).
 */
function table(): MotionTable {
  if (shared === null) {
    const source = readMotionSource(new Uint8Array(readFileSync(SET))).source;
    const takes = source.takes.filter((take) => take.module !== 'getups');
    shared = buildMotionTable(parseMotionSet({ ...source, takes }), rig().root);
  }
  return shared;
}

/** One change of take (or of place within a take) a body in motion made. */
interface Change {
  /** Seconds since the body was first sent. */
  at: number;
  /** Where it was in the set's arrays, and the frame it went to. */
  from: number;
  to: number;
  /** Whether the frame gone to has the same feet down as the place left. */
  same: boolean;
  /** How far the worst foot down in both is from where the place left has it, metres. */
  gap: number;
  /** Whether the layer counted it as made for want of an agreeing frame. */
  counted: boolean;
}

interface Sent {
  /** The walker's place and facing, step by step. */
  path: number[];
  changes: Change[];
  /** The layer's own count: as chosen, near the frame chosen, after waiting, none agreed. */
  count: number[];
  /** The takes gone to with none agreeing. */
  missed: string[];
  /** Metres from the spot when it said it had arrived (NaN: it did not). */
  error: number;
  /** Seconds from the first sending to the end. */
  seconds: number;
}

/**
 * How a frame of the set has the feet against where the body has them at a place of the
 * set (between two frames: a fraction), as the layer reads it: the takes' own feet against
 * the body, the marks of the nearer frame.
 *
 * @param t The table.
 * @param from The place left.
 * @param to The frame gone to.
 * @returns Whether the same feet are down, and the worst gap of a foot down in both, metres.
 */
function feet(t: MotionTable, from: number, to: number): { same: boolean; gap: number } {
  const N = MOTION_FEATURES;
  const F = t.features;
  const a = Math.floor(from);
  const b = Math.min(t.data.takes[t.data.takeOf[a]].last, a + 1);
  const u = from - a;
  const near = u < 0.5 ? a : b;
  let same = true;
  let gap = 0;
  for (let k = 0; k < 2; k++) {
    const down = t.contacts[near * 2 + k];
    if (t.contacts[to * 2 + k] !== down) same = false;
    if (down !== 1 || t.contacts[to * 2 + k] !== 1) continue;
    const x = 12 + k * 3;
    const hx = F[a * N + x] + (F[b * N + x] - F[a * N + x]) * u;
    const hz = F[a * N + x + 2] + (F[b * N + x + 2] - F[a * N + x + 2]) * u;
    gap = Math.max(gap, Math.hypot(F[to * N + x] - hx, F[to * N + x + 2] - hz) / t.scale[12]);
  }
  return { same, gap };
}

/**
 * Send a fresh body to a spot 12 m ahead and, under way, to a spot 8 m to one side; step it
 * until it has arrived, 60 steps a second, in the order a host steps them.
 *
 * @param bearing Where the second spot lies against the game's facing, degrees (left
 *   positive); NaN: it is not sent again, and the first spot is 6 m ahead.
 * @param pace The pace asked.
 * @param entry The switch; absent: as the layer is made.
 * @returns What happened.
 */
function send(
  bearing: number,
  pace: 'normal' | 'brisk' | number,
  entry?: 'matched' | 'planted',
  stop?: 'planted',
): Sent {
  const t = table();
  const body = rig();
  const walker = { x: 0, z: 0, yaw: 0 };
  const motion = createMotionLayer({
    root: body.root,
    table: t,
    ...(entry !== undefined ? { changeEntry: entry } : {}),
    ...(stop !== undefined ? { stopEntry: stop } : {}),
    onOffset: (x, z, turn) => {
      body.holder.position.set(x, 0, z);
      body.holder.rotation.y = turn;
    },
  });
  motion.on = true;
  const walk = createDirectedWalk({ motion });
  const rest = body.bones.map((bone) => ({ q: bone.quaternion.clone(), p: bone.position.clone() }));
  const out: Sent = { path: [], changes: [], count: [], missed: [], error: NaN, seconds: 0 };
  walk.onArrive = (arrival) => {
    out.error = arrival.error;
  };
  const dt = 1 / 60;
  let n = 0;
  const step = (): void => {
    const jumps = motion.debug.jumps;
    const loops = motion.debug.loops;
    const none = motion.debug.changes[3];
    walk.update(dt, walker);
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
    // (a jump of a body in motion that is not its steady stretch going round, nor on along
    // its own take by a frame or two)
    const from = motion.debug.jumpFrom;
    const to = motion.debug.jumpTo;
    if (motion.debug.jumps === jumps + 1 && motion.debug.loops === loops && from >= 0) {
      const a = Math.floor(from);
      const on = t.data.takeOf[a] === t.data.takeOf[to] && Math.abs(to - from) <= 3;
      if (t.gaits.now[a] !== GAIT_STAND && !on) {
        const counted = motion.debug.changes[3] === none + 1;
        if (counted) out.missed.push(motion.debug.changeMissed);
        out.changes.push({ at: n / 60, from, to, ...feet(t, from, to), counted });
      }
    }
  };
  for (let i = 0; i < 30; i++) step();
  walk.go({ x: 0, z: Number.isNaN(bearing) ? 6 : 12, pace }, walker);
  for (; n < 60 * 40 && walk.active; n++) {
    if (n === 200 && !Number.isNaN(bearing)) {
      const way = walker.yaw + (bearing * Math.PI) / 180;
      walk.go({ x: walker.x + Math.sin(way) * 8, z: walker.z + Math.cos(way) * 8, pace }, walker);
    }
    step();
  }
  out.seconds = n / 60;
  out.count = [...motion.debug.changes];
  return out;
}

/** The walks: a walk and a run sent to the side under way, and each to a spot ahead. */
const CASES: [number, 'normal' | 'brisk' | number][] = [
  [-90, 'normal'],
  [-150, 'normal'],
  [60, 'brisk'],
  [135, 'normal'],
  [-90, 3.4],
  [NaN, 'normal'],
  [NaN, 3.4],
];

describe.skipIf(!have)('a change of take entered on the planted feet', () => {
  it('is off unless a game states it, and then nothing is changed', () => {
    const body = rig();
    const motion = createMotionLayer({ root: body.root, table: table() });
    expect(motion.changeEntry).toBe('matched');
    for (const [bearing, pace] of CASES.slice(0, 2)) {
      const plain = send(bearing, pace);
      const stated = send(bearing, pace, 'matched');
      expect(stated.path).toEqual(plain.path);
      // (and the layer counts nothing)
      expect(plain.count).toEqual([0, 0, 0, 0]);
    }
  });

  it('as before, a walk sent to the side changes take with a planted foot elsewhere (what the switch is for)', () => {
    let off = 0;
    for (const [bearing, pace] of CASES.slice(0, 4)) {
      const walked = send(bearing, pace, 'matched');
      for (const change of walked.changes)
        if (!change.same || change.gap > AGREE_M + 1e-6) off += 1;
    }
    expect(off).toBeGreaterThan(0);
  }, 120000);

  it('planted: every change of a body in motion is at agreeing feet, or is counted', () => {
    for (const [bearing, pace] of CASES) {
      const walked = send(bearing, pace, 'planted');
      const label = `${String(bearing)} deg at ${String(pace)}`;
      let counted = 0;
      for (const change of walked.changes) {
        if (change.counted) {
          counted += 1;
          continue;
        }
        expect(change.same, `${label}: the same feet down at ${change.at.toFixed(2)} s`).toBe(true);
        expect(
          change.gap,
          `${label}: the planted foot at ${change.at.toFixed(2)} s`,
        ).toBeLessThanOrEqual(AGREE_M + 1e-6);
      }
      // (the layer's own count is of these changes and no others)
      expect(
        walked.count.reduce((sum, v) => sum + v, 0),
        label,
      ).toBe(walked.changes.length);
      expect(walked.count[3], label).toBe(counted);
      expect(walked.missed.length, label).toBe(counted);
      for (const name of walked.missed) expect(name.length, label).toBeGreaterThan(0);
    }
  }, 240000);

  it('planted: most changes find their footfall, and the walk still arrives', () => {
    let agreed = 0;
    let none = 0;
    for (const [bearing, pace] of CASES) {
      const walked = send(bearing, pace, 'planted');
      const label = `${String(bearing)} deg at ${String(pace)}`;
      expect(Number.isNaN(walked.error), `${label}: arrives`).toBe(false);
      expect(walked.error, `${label}: metres from the spot`).toBeLessThan(0.6);
      expect(walked.seconds, `${label}: seconds`).toBeLessThan(30);
      agreed += walked.count[0] + walked.count[1] + walked.count[2];
      none += walked.count[3];
    }
    expect(agreed).toBeGreaterThan(none);
  }, 240000);

  it('planted: a walk sent to a spot looks for its stop a stride ahead, as the stop entered on the planted foot does', () => {
    for (const [bearing, pace] of [CASES[5], CASES[0]]) {
      const alone = send(bearing, pace, 'planted');
      const both = send(bearing, pace, 'planted', 'planted');
      expect(alone.path).toEqual(both.path);
      // (and no stop is waited for by the layer: the walk does not stand a stride past its spot)
      expect(alone.error).toBeLessThan(0.6);
    }
  }, 120000);

  it('planted: a wait for a footfall is a stride at the most', () => {
    // (between two updates the layer was asked for a change and did not make it: 1.5 s and
    // no more, by its own bound; read here as the longest stretch a take was played on
    // after the walk was sent to the side and before the body went to another take)
    for (const [bearing, pace] of CASES.slice(0, 2)) {
      const before = send(bearing, pace, 'matched');
      const after = send(bearing, pace, 'planted');
      const first = (walked: Sent): number =>
        walked.changes.find((change) => change.at > 200 / 60)?.at ?? Infinity;
      expect(first(after) - first(before)).toBeLessThanOrEqual(1.5 + 0.11);
    }
  }, 120000);
});
