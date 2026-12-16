/**
 * The stop a walk sent to a spot falls back on when the stop the layer's search finds has
 * become too long for what is left (the best of the stops that still end on the spot), on
 * the engine's own shared set and a real exported skeleton (Hollow Reign's Ari as the site
 * serves her; both in large-file storage: on a checkout without the bytes the suite skips
 * itself).
 *
 * `MotionLayer.stopFoot` `'any'` (the default): as before, whatever foot the body is on.
 * `'landed'`: it is never a frame that has DOWN a foot the body has in the air; where only
 * such frames end on the spot the walk goes on, half a second at the most, and then leaves
 * the stop to the layer's own search: it still ends.
 *
 * The fall-back is reached at once by a body under way that is sent again to a spot a step
 * or two ahead: every walk here is one of those.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createDirectedWalk, type WalkRequest } from './directedWalk';
import { readMotionSource } from './motionBinary';
import { buildMotionTable, MOTION_FEATURES, parseMotionSet, type MotionTable } from './motionData';
import { createMotionLayer, type MotionLayer } from './motionLayer';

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
  /** The ankles, left and right. */
  ankles: [Bone, Bone];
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
  const named = (name: string): Bone => {
    const bone = bones.find((b) => b.name === name);
    if (bone === undefined) throw new Error(`no bone ${name}`);
    return bone;
  };
  return { group, holder, root, bones, ankles: [named('LeftFoot'), named('RightFoot')] };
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

/**
 * An ankle's height over the floor at a place between two frames of the set, metres.
 *
 * @param t The table.
 * @param at The place (a frame and a fraction).
 * @param foot 0 left, 1 right.
 * @returns The height as the take has it on this rig.
 */
function ankleUp(t: MotionTable, at: number, foot: number): number {
  const a = Math.floor(at);
  const u = at - a;
  const i = 13 + foot * 3;
  const raw = (f: number): number => t.features[f * MOTION_FEATURES + i] / t.scale[i] + t.mean[i];
  return u > 0 ? raw(a) + (raw(a + 1) - raw(a)) * u : raw(a);
}

/**
 * Whether the take playing has a foot in the air at a place of the set: its mark is up there
 * and stays up for the next fifth of a second (round the loop of a steady stretch).
 *
 * @param t The table.
 * @param at The place (a frame and a fraction).
 * @param foot 0 left, 1 right.
 * @returns True when it has.
 */
function inAir(t: MotionTable, at: number, foot: number): boolean {
  const a = Math.floor(at);
  const u = at - a;
  const last = t.data.takes[t.data.takeOf[a]].last;
  const b = Math.min(last, a + 1);
  if (t.down[a * 2 + foot] + (t.down[b * 2 + foot] - t.down[a * 2 + foot]) * u >= 0.5) return false;
  const on = t.gaits.stretchOf[a];
  const round = on >= 0 ? t.gaits.stretches[on] : null;
  let g = b;
  for (let n = b - a; n - u <= 0.2 * t.data.fps; n++) {
    if (t.down[g * 2 + foot] >= 0.5) return false;
    g += 1;
    if (round !== null && round.from >= 0 && g >= round.to) g -= round.to - round.from;
    if (g > last) break;
  }
  return true;
}

interface Sent {
  /** Where the take's clock was when the stop was begun (-1: no stop was begun). */
  cursor: number;
  /** The frame the walk sent the body to for its stop (-1: none: the stop was left to the layer). */
  stop: number;
  /** The stop the layer's own search found at that update (-1: none). */
  own: number;
  /** The drawn ankles' heights over where they stand at rest, when the stop was begun, metres. */
  lifted: [number, number];
  /** Updates from the second request to the stop's beginning. */
  after: number;
  /** Whether the walk ended, how far from the spot it said it had arrived, and what its plan said. */
  ended: boolean;
  error: number;
  limited: boolean;
  /** How far beyond the spot the game's place got at the most, metres (negative: it never reached it). */
  past: number;
}

/**
 * Send a fresh body far ahead and, under way, send it again to a spot a little ahead of it;
 * step it until it has arrived, 60 steps a second, in the order a host steps them (the walk,
 * then the layer on the body's own stance).
 *
 * @param metres How far ahead of the game's place the second spot is.
 * @param at Updates after the first request at which the second is made.
 * @param foot The switch; absent: as the layer is made.
 * @param marks For the walk alone: the feet's marks it is shown in place of the set's own
 *   (the layer plays the set as it is).
 * @param pace The pace of both requests; absent: a walk.
 * @returns What happened.
 */
function sentAgain(
  metres: number,
  at: number,
  foot?: 'any' | 'landed',
  marks?: Float32Array,
  pace?: 'run',
): Sent {
  const body = rig();
  const t = table();
  const walker = { x: 0, z: 0, yaw: 0 };
  const motion = createMotionLayer({
    root: body.root,
    table: t,
    ...(foot !== undefined ? { stopFoot: foot } : {}),
    onOffset: (x, z, turn) => {
      const cos = Math.cos(walker.yaw);
      const sin = Math.sin(walker.yaw);
      body.holder.position.set(x * cos - z * sin, 0, x * sin + z * cos);
      body.holder.rotation.y = turn;
    },
  });
  motion.on = true;
  // (the walk reads the feet's marks off the layer's table, and the heights off its scales:
  // shown other marks and no scale for the heights, it goes by those marks alone)
  let seen: MotionLayer = motion;
  if (marks !== undefined) {
    const scale = Float32Array.from(t.scale);
    scale[13] = 0;
    scale[16] = 0;
    const shown: MotionTable = { ...t, down: marks, scale };
    seen = new Proxy(motion, {
      get: (target, key) => (key === 'table' ? shown : (Reflect.get(target, key) as unknown)),
    });
  }
  const walk = createDirectedWalk({ motion: seen });
  const rest = body.bones.map((bone) => ({ q: bone.quaternion.clone(), p: bone.position.clone() }));
  const standing = body.ankles.map((bone) => bone.matrixWorld.elements[13]);
  const out: Sent = {
    cursor: -1,
    stop: -1,
    own: -1,
    lifted: [0, 0],
    after: -1,
    ended: false,
    error: NaN,
    limited: false,
    past: -Infinity,
  };
  const spot: WalkRequest = { x: 0, z: 40, ...(pace !== undefined ? { pace } : {}) };
  const from = { x: 0, z: 0 };
  let again = false;
  let updates = 0;
  walk.onArrive = (arrival) => {
    out.error = arrival.error;
  };
  const dt = 1 / 60;
  const step = (): void => {
    const before = motion.cursor;
    const was = walk.phase;
    const sent = motion.direction.jumpTo;
    const lifted: [number, number] = [
      body.ankles[0].matrixWorld.elements[13] - standing[0],
      body.ankles[1].matrixWorld.elements[13] - standing[1],
    ];
    walk.update(dt, walker);
    updates += 1;
    if (again && was === 'walking' && walk.phase === 'stopping' && out.after < 0) {
      out.cursor = before;
      out.stop = motion.direction.jumpTo !== sent ? motion.direction.jumpTo : -1;
      out.own = motion.stop.frame;
      out.lifted = lifted;
      out.after = updates;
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
    body.group.updateMatrixWorld(true);
    if (again)
      out.past = Math.max(
        out.past,
        ((walker.x - from.x) * (spot.x - from.x) + (walker.z - from.z) * (spot.z - from.z)) /
          metres -
          metres,
      );
  };
  for (let i = 0; i < 60; i++) step();
  walk.go(spot, walker);
  for (let i = 0; i < at; i++) step();
  from.x = walker.x;
  from.z = walker.z;
  spot.x = walker.x + Math.sin(walker.yaw) * metres;
  spot.z = walker.z + Math.cos(walker.yaw) * metres;
  again = true;
  updates = 0;
  const plan = walk.go(spot, walker);
  for (let i = 0; i < 60 * 30 && walk.active; i++) step();
  out.ended = !walk.active;
  out.limited = plan.limited;
  return out;
}

describe.skipIf(!have)('the stop a walk falls back on when the one it found is too long', () => {
  it("is 'any' unless the layer is told, and the layer keeps what it is told", () => {
    const body = rig();
    expect(createMotionLayer({ root: body.root, table: table() }).stopFoot).toBe('any');
    expect(
      createMotionLayer({ root: body.root, table: table(), stopFoot: 'landed' }).stopFoot,
    ).toBe('landed');
  }, 60000);

  it("'any': takes the stop that has the left foot down while the body has it over 5 cm up, as a layer nobody told does", () => {
    // (one walk of the many: 1 m ahead, sent again 218 updates into the walk. The body is on
    // its right foot, the left ankle over 5 cm above where it stands and half a second from
    // its landing; the stop entered is a frame whose take has the left foot down.)
    const t = table();
    const told = sentAgain(1, 218, 'any');
    const untold = sentAgain(1, 218);
    expect(told.stop).toBeGreaterThanOrEqual(0);
    expect(told.stop).not.toBe(told.own);
    expect(inAir(t, told.cursor, 0)).toBe(true);
    expect(inAir(t, told.cursor, 1)).toBe(false);
    expect(told.lifted[0]).toBeGreaterThan(0.05);
    expect(t.down[told.stop * 2]).toBeGreaterThanOrEqual(0.5);
    expect(untold).toEqual(told);
  }, 60000);

  it("'landed': passes that stop over for one that does not have the left foot down, and ends on the spot", () => {
    const t = table();
    const off = sentAgain(1, 218, 'any');
    const sent = sentAgain(1, 218, 'landed');
    expect(sent.stop).toBeGreaterThanOrEqual(0);
    expect(sent.stop).not.toBe(off.stop);
    expect(sent.cursor).toBe(off.cursor);
    expect(sent.lifted[0]).toBeGreaterThan(0.05);
    expect(t.down[sent.stop * 2]).toBeLessThan(0.5);
    expect(sent.ended).toBe(true);
    expect(sent.limited).toBe(false);
    expect(sent.error).toBeLessThan(0.2);
  }, 60000);

  it("'landed': is never a frame that has down a foot the body has in the air", () => {
    const t = table();
    // (the walks the fall-back's frame was entered on, and of those the ones on which the
    // drawn body had a foot more than 5 cm over where it stands, the take's own mark up and
    // no landing within a fifth of a second)
    let fellBack = 0;
    let high = 0;
    for (const metres of [1, 1.1])
      for (let at = 198; at <= 238; at += 4) {
        const sent = sentAgain(metres, at, 'landed');
        const label = `${String(metres)} m ahead, sent again at update ${String(at)}`;
        expect(sent.ended, label).toBe(true);
        expect(sent.error, label).toBeLessThan(0.2);
        // (the search's own stop, entered when its travel is what is left, is not the fall-back's)
        if (sent.stop < 0 || sent.stop === sent.own) continue;
        fellBack += 1;
        let lifted = false;
        for (let k = 0; k < 2; k++) {
          if (!inAir(t, sent.cursor, k)) continue;
          // (the rule's own reading: the ankle over 3 cm higher than the stop's frame has it)
          if (ankleUp(t, sent.cursor, k) - ankleUp(t, sent.stop, k) > 0.03)
            expect(t.down[sent.stop * 2 + k], `${label}, foot ${String(k)}`).toBeLessThan(0.5);
          // (the body as drawn: a foot well over the floor is not down in the frame entered)
          if (sent.lifted[k] > 0.05) {
            lifted = true;
            expect(t.down[sent.stop * 2 + k], `${label}, foot ${String(k)}`).toBeLessThan(0.5);
          }
        }
        if (lifted) high += 1;
      }
    expect(fellBack).toBeGreaterThanOrEqual(8);
    expect(high).toBeGreaterThanOrEqual(2);
  }, 180000);

  it("'landed': walks on for half a second when every stop has down a foot it has in the air, then leaves the stop to the layer, and ends (well past its spot)", () => {
    // (the case is made up: the shared set never gave it in 4,420 simulated walks. The WALK
    // is shown the set with other marks: no foot down on a steady stride, both feet down
    // everywhere else, and no heights. Every frame a stop may be entered at then has down a
    // foot the body has in the air. The layer plays the set as it is.)
    const t = table();
    const marks = new Float32Array(t.down.length);
    for (let f = 0; f < t.data.frames; f++) {
      const steady = t.gaits.level[f] === 1 ? 0 : 1;
      marks[f * 2] = steady;
      marks[f * 2 + 1] = steady;
    }
    // (a run under way, sent again to a spot 2 m ahead: its stop is due 17 updates later)
    const plain = sentAgain(2, 218, 'landed', undefined, 'run');
    const sent = sentAgain(2, 218, 'landed', marks, 'run');
    expect(plain.stop).toBeGreaterThanOrEqual(0);
    // (shown those marks it runs on for half a second from then: 30 updates)
    expect(sent.after - plain.after).toBeGreaterThanOrEqual(29);
    expect(sent.after - plain.after).toBeLessThanOrEqual(32);
    // (no frame is sent for: the stop is the layer's own, and the plan says so)
    expect(sent.stop).toBe(-1);
    expect(sent.limited).toBe(true);
    // (it ends; a run that waited so long is well past its spot: 1.5 m on this body)
    expect(sent.ended).toBe(true);
    expect(sent.error).toBeLessThan(2);
    expect(sent.past).toBeGreaterThan(1);
  }, 60000);
});
