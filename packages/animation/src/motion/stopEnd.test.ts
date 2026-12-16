/**
 * Where a walk sent to a spot ends its stop (`MotionLayer.stopEnd`), on the engine's own
 * shared set and a real exported skeleton (Hollow Reign's Ari as the site serves her; both
 * in large-file storage: on a checkout without the bytes the suite skips itself).
 *
 * With every take played as performed nothing is fitted after a stop is begun: the body
 * stands where the stop's own steps end. `'corrected'` (the default) takes the stop it is
 * carried into best and, standing more than 15 cm off, one more step of the set (ahead or
 * back). `'short'`: the stop is begun where its own travel ends at the spot or short of
 * it, and no step is taken after it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { Bone, Object3D } from 'three/webgpu';
import { describe, expect, it } from 'vitest';

import { createDirectedWalk } from './directedWalk';
import { readMotionSource } from './motionBinary';
import { buildMotionTable, parseMotionSet, type MotionTable } from './motionData';
import { createMotionLayer } from './motionLayer';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const SKELETON = `${ROOT}docs/public/games/hollow-reign/characters/ari/skeleton.json`;
const SET = fileURLToPath(new URL('../../assets/everyday-v1.motion.bin', import.meta.url));

/** How far past the spot a body may stand before it counts as well past it, metres. */
const PAST_M = 0.15;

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

interface Sent {
  /** The walker's place and facing, step by step. */
  path: number[];
  /** Whether one more step was taken after the stop. */
  step: boolean;
  /** Where it stands along the way it was sent, metres past the spot (short: negative). */
  along: number;
  /** The furthest it ever was past the spot along that way, metres. */
  past: number;
  /** Whether the walk ended. */
  ended: boolean;
}

/**
 * Send a fresh body to a spot straight ahead with every take played as performed and every
 * change of take entered on the planted feet; step it until it has arrived, 60 steps a
 * second, in the order a host steps them.
 *
 * @param metres How far ahead the spot is.
 * @param pace The pace asked.
 * @param end The word; absent: as the layer is made.
 * @returns What happened.
 */
function send(metres: number, pace: 'normal' | number, end?: 'corrected' | 'short'): Sent {
  const t = table();
  const body = rig();
  const walker = { x: 0, z: 0, yaw: 0 };
  const motion = createMotionLayer({
    root: body.root,
    table: t,
    takesPlayed: 'performed',
    changeEntry: 'planted',
    ...(end !== undefined ? { stopEnd: end } : {}),
    onOffset: (x, z, turn) => {
      body.holder.position.set(x, 0, z);
      body.holder.rotation.y = turn;
    },
  });
  motion.on = true;
  const walk = createDirectedWalk({ motion });
  const rest = body.bones.map((bone) => ({ q: bone.quaternion.clone(), p: bone.position.clone() }));
  const out: Sent = { path: [], step: false, along: NaN, past: -Infinity, ended: false };
  const dt = 1 / 60;
  let stopped = false;
  const step = (): void => {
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
  };
  for (let i = 0; i < 30; i++) step();
  walk.go({ x: 0, z: metres, pace }, walker);
  for (let n = 0; n < 60 * 40 && walk.active; n++) {
    step();
    if (walk.phase === 'stopping') stopped = true;
    else if (stopped && walk.phase === 'steps') out.step = true;
    out.past = Math.max(out.past, walker.z - metres);
  }
  out.ended = !walk.active;
  out.along = walker.z - metres;
  return out;
}

/** The walks: a walk and a run, each to spots ahead a third of a stride apart. */
const CASES: [number, 'normal' | number][] = [
  [3.0, 'normal'],
  [3.3, 'normal'],
  [3.6, 'normal'],
  [3.9, 'normal'],
  [4.2, 'normal'],
  [4.5, 'normal'],
  [4.8, 'normal'],
  [5.1, 'normal'],
  [9.0, 3.4],
  [9.6, 3.4],
  [10.2, 3.4],
  [10.8, 3.4],
];

/**
 * One line of what a walk came to, for the record of a run.
 *
 * @param word The word it was made with.
 * @param metres How far ahead the spot was.
 * @param pace The pace asked.
 * @param walked What happened.
 * @returns The line.
 */
function line(word: string, metres: number, pace: 'normal' | number, walked: Sent): string {
  return `${word} ${metres.toFixed(1)} m at ${String(pace)}: stands ${(walked.along * 100).toFixed(1)} cm past the spot (short: negative), was ${(walked.past * 100).toFixed(1)} cm past it at the most, one more step ${String(walked.step)}, ended ${String(walked.ended)}`;
}

describe.skipIf(!have)('where a walk to a spot ends its stop, takes as performed', () => {
  it('is off unless a game states it, and then nothing is changed', () => {
    const body = rig();
    const motion = createMotionLayer({ root: body.root, table: table() });
    expect(motion.stopEnd).toBe('corrected');
    for (const [metres, pace] of [CASES[0], CASES[8]]) {
      const plain = send(metres, pace);
      const stated = send(metres, pace, 'corrected');
      expect(stated.path).toEqual(plain.path);
    }
  }, 120000);

  it('as before, some of these walks take one more step after the stop or stand well past the spot (what the word is for)', () => {
    let off = 0;
    const lines: string[] = [];
    for (const [metres, pace] of CASES) {
      const walked = send(metres, pace, 'corrected');
      lines.push(line('corrected', metres, pace, walked));
      if (walked.step || walked.past > PAST_M) off += 1;
    }
    expect(off, lines.join('\n')).toBeGreaterThan(0);
  }, 240000);

  it('short: no walk takes a step after its stop, and none is ever well past the spot', () => {
    for (const [metres, pace] of CASES) {
      const walked = send(metres, pace, 'short');
      const label = line('short', metres, pace, walked);
      expect(walked.ended, `${label}: it ends`).toBe(true);
      expect(walked.step, `${label}: one more step after the stop`).toBe(false);
      expect(walked.past, `${label}: the furthest past the spot, metres`).toBeLessThanOrEqual(
        PAST_M,
      );
    }
  }, 240000);
});
