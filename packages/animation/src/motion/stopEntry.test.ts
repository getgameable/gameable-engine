/**
 * Where a walk sent to a spot enters its stop (`MotionLayer.stopEntry`), on the engine's own
 * shared set and a real exported skeleton (Hollow Reign's Ari as the site serves her; both
 * in large-file storage: on a checkout without the bytes the suite skips itself).
 *
 * `'planted'`: the stop is entered at a frame where the same feet are down as in the walk
 * and each planted foot is within 3 cm of where the walk has it against the body, and which
 * leaves a later hold of the feet a foot to place. `'matched'` (the default): as before;
 * and a run's stop and a walk of one take are the same step for step whatever the switch.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createDirectedWalk, type WalkRequest } from './directedWalk';
import { GAIT_STAND } from './gait';
import { readMotionSource } from './motionBinary';
import { buildMotionTable, MOTION_FEATURES, parseMotionSet, type MotionTable } from './motionData';
import { createMotionLayer } from './motionLayer';
import { wrapAngle } from './quat';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SKELETON = `${ROOT}docs/public/games/hollow-reign/characters/ari/skeleton.json`;
const SET = fileURLToPath(new URL('../../assets/everyday-v1.motion.bin', import.meta.url));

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

interface Walked {
  /** The walker's place and facing, step by step. */
  path: number[];
  /** Where the take's clock was when the stop was begun, and the frame it was sent to (-1: none). */
  cursor: number;
  stop: number;
  /** The least and the most the walk's steps were made while it walked. */
  dial: [number, number];
  /** Metres from the spot when it said it had arrived (NaN: it did not). */
  error: number;
  kind: string;
  limited: boolean;
}

/**
 * Send a fresh body to a spot and step it until it has arrived, 60 steps a second, in the
 * order a host steps them (the walk, then the layer on the body's own stance).
 *
 * @param request Where, and how.
 * @param entry The switch; absent: as the layer is made.
 * @param on The table it walks by; absent: the shared set as read.
 * @returns What happened.
 */
function walkTo(
  request: WalkRequest,
  entry?: 'matched' | 'planted',
  on: MotionTable = table(),
): Walked {
  const body = rig();
  const walker = { x: 0, z: 0, yaw: 0 };
  const motion = createMotionLayer({
    root: body.root,
    table: on,
    ...(entry !== undefined ? { stopEntry: entry } : {}),
    onOffset: (x, z, turn) => {
      body.holder.position.set(x, 0, z);
      body.holder.rotation.y = turn;
    },
  });
  motion.on = true;
  const walk = createDirectedWalk({ motion });
  const rest = body.bones.map((bone) => ({ q: bone.quaternion.clone(), p: bone.position.clone() }));
  const out: Walked = {
    path: [],
    cursor: -1,
    stop: -1,
    dial: [Infinity, -Infinity],
    error: NaN,
    kind: '',
    limited: false,
  };
  walk.onArrive = (arrival) => {
    out.error = arrival.error;
  };
  const dt = 1 / 60;
  const step = (): void => {
    const before = motion.cursor;
    const was = walk.phase;
    walk.update(dt, walker);
    if (was === 'walking' && walk.phase === 'stopping' && out.stop < 0) {
      out.cursor = before;
      out.stop = motion.direction.jumpTo;
    }
    if (walk.phase === 'walking') {
      out.dial[0] = Math.min(out.dial[0], motion.stride);
      out.dial[1] = Math.max(out.dial[1], motion.stride);
    }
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
  };
  for (let i = 0; i < 30; i++) step();
  const plan = walk.go(request, walker);
  out.kind = plan.kind;
  for (let i = 0; i < 60 * 30 && walk.active; i++) step();
  out.limited = plan.limited;
  return out;
}

/**
 * An ankle against the root at a place between two frames of the set, metres.
 *
 * @param t The table.
 * @param at The place (a frame and a fraction).
 * @param foot 0 left, 1 right.
 * @returns To the body's left, and ahead.
 */
function ankle(t: MotionTable, at: number, foot: number): [number, number] {
  const a = Math.floor(at);
  const u = at - a;
  const raw = (f: number, i: number): number =>
    t.features[f * MOTION_FEATURES + i] / t.scale[i] + t.mean[i];
  const x = 12 + foot * 3;
  return [
    raw(a, x) + (raw(a + 1, x) - raw(a, x)) * u,
    raw(a, x + 2) + (raw(a + 1, x + 2) - raw(a, x + 2)) * u,
  ];
}

/**
 * What a later hold of the feet finds at a frame a stop is entered at: per foot, -1 when it
 * lifts again before the take's stand, 0 when it is down and stays down until that stand,
 * else the frames it still has in the air before the take has it down for good.
 *
 * @param t The table.
 * @param f The frame.
 * @returns Left, right.
 */
function feetAt(t: MotionTable, f: number): [number, number] {
  const last = t.data.takes[t.data.takeOf[f]].last;
  let stand = f;
  while (
    stand <= last &&
    !(
      t.gaits.now[stand] === GAIT_STAND &&
      t.contacts[stand * 2] === 1 &&
      t.contacts[stand * 2 + 1] === 1
    )
  )
    stand += 1;
  const of = (k: number): number => {
    let up = -1;
    for (let g = f; g < stand; g++) if (t.contacts[g * 2 + k] === 0) up = g;
    if (up < 0) return 0;
    if (t.contacts[f * 2 + k] === 1) return -1;
    let lands = f;
    while (lands < stand && t.contacts[lands * 2 + k] === 0) lands += 1;
    if (lands <= up) return -1;
    let n = 0;
    while (f + n < stand && t.down[(f + n) * 2 + k] < 0.5) n += 1;
    return n;
  };
  return [of(0), of(1)];
}

/**
 * Two readings of a stop off its take, from a frame to the take's stand, metres: how far the
 * foot that travels further goes over the floor while its ankle is no more than 2 cm over
 * its standing height and the take does not mark it down yet (each landing counted from
 * where the ankle was last higher), and how far the hips go from the furthest to one side of
 * the line between the two places to the furthest to the other.
 *
 * @param t The table.
 * @param f The frame.
 * @returns The landing's travel at the floor, and the hips' sway.
 */
function lowAndSway(t: MotionTable, f: number): [number, number] {
  const last = t.data.takes[t.data.takeOf[f]].last;
  let stand = f;
  while (
    stand <= last &&
    !(
      t.gaits.now[stand] === GAIT_STAND &&
      t.contacts[stand * 2] === 1 &&
      t.contacts[stand * 2 + 1] === 1
    )
  )
    stand += 1;
  const raw = (g: number, i: number): number =>
    t.features[g * MOTION_FEATURES + i] / t.scale[i] + t.mean[i];
  let low = 0;
  for (let k = 0; k < 2; k++) {
    let sum = 0;
    let run = 0;
    for (let g = f; g < stand; g++) {
      if (t.down[g * 2 + k] >= 0.5) {
        sum += run;
        run = 0;
      } else if (raw(g, 13 + k * 3) > t.standing[k * 3 + 1] + 0.02) run = 0;
      else run += Math.hypot(raw(g, 18 + k * 3), raw(g, 20 + k * 3)) / t.data.fps;
    }
    low = Math.max(low, sum + run);
  }
  const path: [number, number][] = [];
  let x = 0;
  let z = 0;
  let yaw = 0;
  for (let g = f; g <= stand; g++) {
    const cos = Math.cos(yaw);
    const sin = Math.sin(yaw);
    const hx = t.hipsPosition[g * 3];
    const hz = t.hipsPosition[g * 3 + 2];
    path.push([x + hx * cos + hz * sin, z - hx * sin + hz * cos]);
    x += t.rootStep[g * 3] * cos + t.rootStep[g * 3 + 1] * sin;
    z += -t.rootStep[g * 3] * sin + t.rootStep[g * 3 + 1] * cos;
    yaw += t.rootStep[g * 3 + 2];
  }
  const wayX = path[path.length - 1][0] - path[0][0];
  const wayZ = path[path.length - 1][1] - path[0][1];
  const way = Math.hypot(wayX, wayZ);
  let least = 0;
  let most = 0;
  for (const [px, pz] of path) {
    const side = way > 0 ? ((px - path[0][0]) * wayZ - (pz - path[0][1]) * wayX) / way : 0;
    least = Math.min(least, side);
    most = Math.max(most, side);
  }
  return [low, most - least];
}

/**
 * The table with its feet read as pointing otherwise (`MotionTable.footYaw`): everything a
 * body plays is the same, only what the entry's search reads of the feet's pointing differs.
 *
 * @param t The table.
 * @param points How a foot points at a frame, radians, given how the table has it.
 * @returns A table of its own.
 */
function pointing(t: MotionTable, points: (f: number, was: number) => number): MotionTable {
  const footYaw = new Float32Array(t.footYaw.length);
  for (let i = 0; i < footYaw.length; i++) footYaw[i] = points(i >> 1, t.footYaw[i]);
  return { ...t, footYaw };
}

/**
 * How far a foot the walk has planted points otherwise in the stop's frame than where the
 * walk was left, about the upright, radians: the foot that points further off.
 *
 * @param t The table whose reading of the feet counts.
 * @param walked The walk.
 * @returns The difference (0 when no foot is planted).
 */
function pointsApart(t: MotionTable, walked: Walked): number {
  const a = Math.floor(walked.cursor);
  const u = walked.cursor - a;
  const near = Math.round(walked.cursor);
  let apart = 0;
  for (let k = 0; k < 2; k++) {
    if (t.contacts[near * 2 + k] === 0) continue;
    const from = t.footYaw[a * 2 + k];
    const walk = from + wrapAngle(t.footYaw[(a + 1) * 2 + k] - from) * u;
    apart = Math.max(apart, Math.abs(wrapAngle(t.footYaw[walked.stop * 2 + k] - walk)));
  }
  return apart;
}

describe.skipIf(!have)('where a walk sent to a spot enters its stop', () => {
  it("is 'matched' unless the layer is told, and the layer keeps what it is told", () => {
    const body = rig();
    expect(createMotionLayer({ root: body.root, table: table() }).stopEntry).toBe('matched');
    expect(
      createMotionLayer({ root: body.root, table: table(), stopEntry: 'planted' }).stopEntry,
    ).toBe('planted');
  }, 60000);

  it("'planted': the same feet are down as in the walk, each within 3 cm of where the walk has it, and a foot is left to place", () => {
    const t = table();
    for (const metres of [2.6, 3.5, 4.1, 5.3, 6.5]) {
      const walked = walkTo({ x: 0, z: metres }, 'planted');
      expect(walked.kind, `${String(metres)} m`).toBe('walk');
      expect(walked.stop, `${String(metres)} m: a stop was chosen`).toBeGreaterThanOrEqual(0);
      const walkAt = Math.round(walked.cursor);
      let planted = 0;
      for (let k = 0; k < 2; k++) {
        // (the same feet down)
        expect(t.contacts[walked.stop * 2 + k], `${String(metres)} m, foot ${String(k)}`).toBe(
          t.contacts[walkAt * 2 + k],
        );
        if (t.contacts[walkAt * 2 + k] === 0) continue;
        planted += 1;
        // (the planted foot's place against the body: the stop's frame against the walk)
        const walk = ankle(t, walked.cursor, k);
        const stop = ankle(t, walked.stop, k);
        const apart = Math.hypot(stop[0] - walk[0], stop[1] - walk[1]);
        expect(apart, `${String(metres)} m, foot ${String(k)}`).toBeLessThanOrEqual(0.03 + 1e-6);
      }
      expect(planted, `${String(metres)} m: a foot is planted`).toBeGreaterThan(0);
      // (need 1: no foot is down that stays down until the stand; need 2: a foot in its
      // last time in the air has six frames of it left; need 4: a foot is in the air)
      const feet = feetAt(t, walked.stop);
      for (let k = 0; k < 2; k++) {
        expect(feet[k], `${String(metres)} m, foot ${String(k)} stays down`).not.toBe(0);
        if (feet[k] > 0)
          expect(
            feet[k],
            `${String(metres)} m, foot ${String(k)} in the air`,
          ).toBeGreaterThanOrEqual(6);
      }
      expect(
        Math.min(t.down[walked.stop * 2], t.down[walked.stop * 2 + 1]),
        `${String(metres)} m: a foot in the air`,
      ).toBeLessThan(0.5);
      // (need 3: a stop that ends on the spot, not the one that passes it least)
      expect(walked.limited, `${String(metres)} m`).toBe(false);
      expect(walked.error, `${String(metres)} m: arrived`).toBeLessThan(0.2);
      // (the walk's own steps: never more than a tenth off as performed)
      expect(walked.dial[0]).toBeGreaterThanOrEqual(0.9 - 1e-6);
      expect(walked.dial[1]).toBeLessThanOrEqual(1.1 + 1e-6);
    }
  }, 120000);

  it("'planted': of the stops that agree, those whose hips sway less are taken; a landing's travel at the floor is read and weighs nothing", () => {
    // (the sway's cost on its own: the feet are read as pointing alike everywhere, so their
    // pointing weighs nothing here. The two readings are taken off the takes themselves. On
    // this body the nine walks enter stops whose hips sway 3.0 cm on average and whose
    // landings travel 42.7 cm at the floor before their mark; with the sway's cost at
    // nothing too: 4.8 and 50.5; with the landing's cost at 4 beside it, as it once stood:
    // 2.7 and 36.9)
    const t = table();
    const alike = pointing(t, () => 0);
    let low = 0;
    let sway = 0;
    const walks = [2.15, 2.6, 3.05, 3.5, 4.1, 4.55, 5.3, 5.9, 6.5];
    for (const metres of walks) {
      const walked = walkTo({ x: 0, z: metres }, 'planted', alike);
      // (a cost, not a gate: a stop is still found on every walk, and it lands on the spot)
      expect(walked.stop, `${String(metres)} m: a stop was chosen`).toBeGreaterThanOrEqual(0);
      expect(walked.limited, `${String(metres)} m`).toBe(false);
      expect(walked.error, `${String(metres)} m: arrived`).toBeLessThan(0.2);
      const [l, s] = lowAndSway(t, walked.stop);
      low += l / walks.length;
      sway += s / walks.length;
    }
    expect(sway).toBeLessThan(0.034);
    expect(low).toBeLessThan(0.47);
  }, 180000);

  it("'planted': a planted foot is not asked to turn more than 10 degrees on the floor while a stop that agrees asks less, and a walk still finds its stop when every one asks more", () => {
    const t = table();
    const bound = (10 * Math.PI) / 180;
    // (the feet read as pointing alike everywhere: the pointing weighs nothing, as before it
    // was read; and every frame that comes to a stand read a quarter turn round: no stop is
    // within the bound of any walk)
    const alike = pointing(t, () => 0);
    const turned = pointing(t, (f, was) =>
      t.gaits.toward[f] === GAIT_STAND ? was + Math.PI / 2 : was,
    );
    let moved = 0;
    for (const metres of [2.15, 3.5, 4.1, 5.3, 6.5]) {
      // (as read: within the bound. On this body the five walks enter stops at which the
      // planted foot points 0.9 to 3.3 degrees otherwise...)
      const walked = walkTo({ x: 0, z: metres }, 'planted');
      expect(walked.stop, `${String(metres)} m: a stop was chosen`).toBeGreaterThanOrEqual(0);
      expect(pointsApart(t, walked), `${String(metres)} m`).toBeLessThanOrEqual(bound);
      expect(walked.limited, `${String(metres)} m`).toBe(false);
      expect(walked.error, `${String(metres)} m: arrived`).toBeLessThan(0.2);
      // (...where, the pointing weighing nothing, all five enter one at which it really
      // points 22 to 23.5 degrees otherwise: the bound is what moved them)
      const blind = walkTo({ x: 0, z: metres }, 'planted', alike);
      if (pointsApart(t, blind) > bound) moved += 1;
      // (no stop within the bound: the best of those past it, never a walk without its stop,
      // and the planted foot's place still agrees)
      const back = walkTo({ x: 0, z: metres }, 'planted', turned);
      expect(back.stop, `${String(metres)} m: a stop past the bound`).toBeGreaterThanOrEqual(0);
      expect(pointsApart(turned, back), `${String(metres)} m`).toBeGreaterThan(bound);
      expect(back.limited, `${String(metres)} m`).toBe(false);
      expect(back.error, `${String(metres)} m: arrived`).toBeLessThan(0.2);
      const walkAt = Math.round(back.cursor);
      for (let k = 0; k < 2; k++) {
        expect(t.contacts[back.stop * 2 + k], `${String(metres)} m, foot ${String(k)}`).toBe(
          t.contacts[walkAt * 2 + k],
        );
        if (t.contacts[walkAt * 2 + k] === 0) continue;
        const walk = ankle(t, back.cursor, k);
        const stop = ankle(t, back.stop, k);
        expect(
          Math.hypot(stop[0] - walk[0], stop[1] - walk[1]),
          `${String(metres)} m, foot ${String(k)}`,
        ).toBeLessThanOrEqual(0.03 + 1e-6);
      }
    }
    expect(moved).toBeGreaterThan(0);
  }, 180000);

  it("'matched': the walk's steps are as performed until its stop, and it is the walk a layer nobody told makes", () => {
    const told = walkTo({ x: 0, z: 3.5 }, 'matched');
    const untold = walkTo({ x: 0, z: 3.5 });
    expect(told.dial).toEqual([1, 1]);
    expect(told.stop).toBe(untold.stop);
    expect(told.path).toEqual(untold.path);
    expect(Number.isNaN(told.error)).toBe(false);
  }, 120000);

  it('leaves a run sent to a spot and a walk of one take as they are, step for step', () => {
    const kinds: string[] = [];
    for (const request of [
      { x: 0, z: 9, pace: 'run' },
      { x: 0, z: 1 },
    ] satisfies WalkRequest[]) {
      const matched = walkTo(request, 'matched');
      const planted = walkTo(request, 'planted');
      expect(Number.isNaN(matched.error)).toBe(false);
      expect(planted.path).toEqual(matched.path);
      kinds.push(planted.kind);
    }
    expect(kinds).toEqual(['walk', 'steps']);
  }, 120000);
});
