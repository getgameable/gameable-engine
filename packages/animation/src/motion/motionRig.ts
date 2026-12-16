/**
 * motionRig — what a motion table reads off a rig, kept as plain numbers.
 *
 * {@link buildMotionTable} reads a rig standing at rest: the legs' lengths, the feet's rest
 * height, where the hips stand. A character that is already drawn and moving is no longer
 * at rest, and a table built on another thread has no rig at all. So the little a table
 * needs (the pelvis, both legs down to the toes, and every joint between them and the rig's
 * root) is copied off the rig while it stands at rest ({@link snapshotMotionRig}), and a
 * small rig of those joints alone is made from the copy wherever the table is built
 * ({@link motionRigFromSnapshot}): later, or on another thread. A table read on that small
 * rig is the table read on the character. Whatever else reads the rig at rest after the
 * character has moved (a set's actions: the hands, the head, the toes) names its joints to
 * the copy too.
 */
import { Bone, Object3D } from 'three/webgpu';

import { SOMA_MOTION_RIG, type MotionRigNames } from './motionData';

/** One joint of a {@link MotionRigSnapshot}. */
export interface MotionRigJoint {
  /** The joint's name. */
  name: string;
  /** Its parent's place in the snapshot's list, or -1 for a child of the rig's root. */
  parent: number;
  /** Its place and turn against its parent, and its scale: x y z, x y z w, x y z. */
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}

/** The joints a motion table reads, as plain numbers: parents before children. */
export interface MotionRigSnapshot {
  joints: MotionRigJoint[];
}

/**
 * Copy what a motion table reads off a rig: its pelvis, both legs down to the toes, and
 * every joint between them and the root. Call while the rig stands at rest.
 *
 * @param root The rig's root (the character's own frame).
 * @param names What the rig calls its pelvis and legs.
 * @param more Other joints to copy with them, by name, each with every joint between it and
 *   the root (what a set's actions are read by: `SOMA_ACTION_RIG.points`). One the rig
 *   lacks is left out. A table read on the copy is the same with or without them.
 * @returns The copy: plain numbers, safe to keep or to send to another thread.
 * @throws {Error} When the rig lacks the pelvis or a leg joint.
 *
 * @example
 * ```ts
 * import { buildMotionTable, motionRigFromSnapshot, snapshotMotionRig } from 'gameable/animation';
 *
 * const atRest = snapshotMotionRig(rigRoot); // at spawn, before anything poses the rig
 * // later, the character long since walking:
 * const table = buildMotionTable(data, motionRigFromSnapshot(atRest));
 * ```
 */
export function snapshotMotionRig(
  root: Object3D,
  names: MotionRigNames = SOMA_MOTION_RIG,
  more: readonly string[] = [],
): MotionRigSnapshot {
  const wanted = [names.hips];
  for (const leg of names.legs) wanted.push(leg.thigh, leg.shin, leg.foot, leg.toe);
  // Every wanted joint and its ancestors up to the root, parents first.
  const chain: Object3D[] = [];
  const add = (node: Object3D): void => {
    if (node === root || chain.includes(node)) return;
    if (node.parent === null) throw new Error(`motion: ${node.name} is not under the rig's root`);
    add(node.parent);
    chain.push(node);
  };
  for (const name of wanted) {
    const found = root.getObjectByName(name);
    if (found === undefined) throw new Error(`motion: the rig has no joint named ${name}`);
    add(found);
  }
  for (const name of more) {
    const found = root.getObjectByName(name);
    if (found !== undefined) add(found);
  }
  return {
    joints: chain.map((node) => ({
      name: node.name,
      parent: node.parent === root || node.parent === null ? -1 : chain.indexOf(node.parent),
      position: [node.position.x, node.position.y, node.position.z],
      rotation: [node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w],
      scale: [node.scale.x, node.scale.y, node.scale.z],
    })),
  };
}

/**
 * A small rig made from a snapshot: the joints a motion table reads, standing at rest under
 * a root of their own.
 *
 * @param snapshot What {@link snapshotMotionRig} copied.
 * @returns The rig's root; hand it to `buildMotionTable`.
 *
 * @example
 * ```ts
 * import { motionRigFromSnapshot, snapshotMotionRig } from 'gameable/animation';
 *
 * const small = motionRigFromSnapshot(snapshotMotionRig(rigRoot));
 * console.log(small.getObjectByName('Hips')?.position.y);
 * ```
 */
export function motionRigFromSnapshot(snapshot: MotionRigSnapshot): Object3D {
  const root = new Object3D();
  const bones: Bone[] = [];
  for (const joint of snapshot.joints) {
    const bone = new Bone();
    bone.name = joint.name;
    bone.position.set(joint.position[0], joint.position[1], joint.position[2]);
    bone.quaternion.set(joint.rotation[0], joint.rotation[1], joint.rotation[2], joint.rotation[3]);
    bone.scale.set(joint.scale[0], joint.scale[1], joint.scale[2]);
    (joint.parent < 0 ? root : bones[joint.parent]).add(bone);
    bones.push(bone);
  }
  root.updateWorldMatrix(true, true);
  return root;
}
