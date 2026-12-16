/**
 * A playhead a hair under a whole frame is on that frame (`FRAME_ROOM`, directedWalk.ts and
 * motionLayer.ts). A take played at its own rate has its playhead on whole and half frames
 * to a few billionths; read by the frame under it alone, the plan of a walk's stop entry
 * (`stopEntry: 'planted'`) took the frame before for one of two walks that begin a
 * billionth of a metre apart, and the two walks then played other frames. On the engine's
 * own shared set and a real exported skeleton (Hollow Reign's Ari as the site serves it):
 * one such walk, 3.2 m straight ahead, from the two starts.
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

/**
 * A fresh body stood a second, walked to a spot straight ahead with its stop entered on the
 * planted foot, and left standing three seconds more: 60 updates a second, in the order a
 * host steps them.
 *
 * @param metres How far ahead the spot is.
 * @param aside How far to one side of the line the body starts, metres.
 * @returns The playhead after every update (-1: no take has the body), and how far from the
 *   spot the walk said it arrived.
 */
function walked(metres: number, aside: number): { playhead: number[]; error: number } {
  const body = rig();
  const walker = { x: aside, z: 0, yaw: 0 };
  const motion = createMotionLayer({
    root: body.root,
    table: table(),
    stopEntry: 'planted',
    onOffset: (x, z, turn) => {
      const cos = Math.cos(walker.yaw);
      const sin = Math.sin(walker.yaw);
      body.holder.position.set(x * cos - z * sin, 0, x * sin + z * cos);
      body.holder.rotation.y = turn;
    },
  });
  motion.on = true;
  const walk = createDirectedWalk({ motion });
  const rest = body.bones.map((bone) => ({ q: bone.quaternion.clone(), p: bone.position.clone() }));
  const playhead: number[] = [];
  let error = NaN;
  walk.onArrive = (arrival) => {
    error = arrival.error;
  };
  const dt = 1 / 60;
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
    playhead.push(motion.cursor);
  };
  for (let i = 0; i < 60; i++) step();
  walk.go({ x: 0, z: metres }, walker);
  for (let i = 0; i < 60 * 30 && walk.active; i++) step();
  for (let i = 0; i < 180; i++) step();
  return { playhead, error };
}

describe.skipIf(!have)('a playhead a hair under a whole frame', () => {
  it('does not send two walks that begin a billionth of a metre apart through other frames', () => {
    const t = table();
    const one = walked(3.2, 0);
    const other = walked(3.2, 1e-9);
    // (the walk is one the plan of the entry has to look ahead for: its stop is its own take)
    expect(Number.isNaN(one.error)).toBe(false);
    expect(other.playhead).toHaveLength(one.playhead.length);
    let apart = 0;
    let takes = 0;
    for (let i = 0; i < one.playhead.length; i++) {
      const a = one.playhead[i];
      const b = other.playhead[i];
      // (the take each is in, read with the same room)
      const ta = a < 0 ? -1 : t.data.takeOf[Math.floor(a + 1e-6)];
      const tb = b < 0 ? -1 : t.data.takeOf[Math.floor(b + 1e-6)];
      if (ta !== tb) takes += 1;
      else apart = Math.max(apart, Math.abs(a - b));
    }
    // the same take on every update, the playhead within a thousandth of a frame, and the
    // same arrival to a hundredth of a millimetre
    expect(takes).toBe(0);
    expect(apart).toBeLessThan(1e-3);
    expect(Math.abs(one.error - other.error)).toBeLessThan(1e-5);
  }, 120000);
});
