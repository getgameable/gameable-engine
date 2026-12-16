/**
 * limbHold — a hand or a foot held to a point in the world while an action touches something.
 *
 * A take that vaults a box, hangs from a ledge or pushes a crate was read off a performer
 * touching a thing that is somewhere else in the game. For the frames the action says a
 * hand (or a foot) is on the thing, this layer holds that limb's end joint at the game's own
 * contact point, and solves the two joints above it to reach:
 *
 * - **nothing jumps.** A hold eases in from where the limb is drawn (the pose's own place,
 *   or wherever the last hold's ease-out has it) and eases out back to the pose: never
 *   dropped in one frame, never restarted from the pose while it is still easing.
 * - **an elbow and a knee are hinges, and they bend one way.** The hinge's axis is read off
 *   the pose (the upper bone across the lower) while the limb is clearly bent, and
 *   remembered in the upper bone's own frame for the moments it is not. The solve bends the
 *   middle joint about that axis, never the other way: a pose that reads a limb bent a few
 *   degrees past straight is turned the right way, not followed.
 * - **the upper bone rolls, the middle joint only bends.** The upper bone is swung to put
 *   the middle joint in place and rolled about its own length so that the hinge it carries
 *   is the hinge of the solve: the middle joint then turns about its hinge alone.
 * - **the limb keeps the plane the pose bends it in**, carried to the line to the point by
 *   the shortest turn: an arm reaches in every direction without its elbow whipping round.
 * - **a point out of reach is reached as far as the limb goes**, and the measures say how
 *   far short.
 *
 * It runs last, after the life and the feet. Off (`on = false`) or gated shut, it writes
 * nothing and lets every hold go. A limb nothing holds is not written. Allocation-free
 * after construction.
 */
import { Matrix4, type Object3D, Quaternion, Vector3 } from 'three/webgpu';

/**
 * One limb the layer can hold, by bone name: two bones and the joint at their end.
 *
 * @example
 * ```ts
 * import { createLimbHold, type HoldLimb } from 'gameable/animation';
 *
 * const leftHand: HoldLimb = { upper: 'LeftArm', lower: 'LeftForeArm', end: 'LeftHand' };
 * const limbHold = createLimbHold({ root: rigRoot, limbs: [leftHand] });
 * ```
 */
export interface HoldLimb {
  /** The upper bone (the shoulder joint, or the hip joint). */
  upper: string;
  /** The lower bone (the elbow, or the knee): a child of `upper`. */
  lower: string;
  /** The end joint (the wrist, or the ankle): a child of `lower`. What is held. */
  end: string;
  /**
   * Which way the middle joint points until a clearly bent pose has said its hinge: `back`
   * (an elbow: back and down) or `forward` (a knee). Absent, it is told from the rig: a limb
   * whose upper joint stands no higher over the floor than the limb is long is a leg.
   */
  bend?: 'back' | 'forward';
}

/**
 * SOMA's limbs, in a fixed order: 0 the left hand, 1 the right hand, 2 the left foot, 3 the
 * right foot.
 *
 * @example
 * ```ts
 * import { createLimbHold, SOMA_HOLD_LIMBS } from 'gameable/animation';
 *
 * const limbHold = createLimbHold({ root: rigRoot, limbs: SOMA_HOLD_LIMBS });
 * limbHold.on = true;
 * limbHold.hold(1, ledge.x, ledge.y, ledge.z); // the right hand on the ledge
 * ```
 */
export const SOMA_HOLD_LIMBS: readonly HoldLimb[] = Object.freeze([
  Object.freeze({ upper: 'LeftArm', lower: 'LeftForeArm', end: 'LeftHand', bend: 'back' }),
  Object.freeze({ upper: 'RightArm', lower: 'RightForeArm', end: 'RightHand', bend: 'back' }),
  Object.freeze({ upper: 'LeftLeg', lower: 'LeftShin', end: 'LeftFoot', bend: 'forward' }),
  Object.freeze({ upper: 'RightLeg', lower: 'RightShin', end: 'RightFoot', bend: 'forward' }),
] as const);

/**
 * Options for {@link createLimbHold}.
 *
 * @example
 * ```ts
 * import { createLimbHold, SOMA_HOLD_LIMBS, type LimbHoldOptions } from 'gameable/animation';
 *
 * const options: LimbHoldOptions = { root: rigRoot, limbs: SOMA_HOLD_LIMBS, easeIn: 0.1 };
 * const limbHold = createLimbHold(options);
 * ```
 */
export interface LimbHoldOptions {
  /**
   * The rig root: the character's own frame (+Y up, +Z ahead), the bones under it. Make the
   * layer with the rig at rest: the hinges' first directions are read off it.
   */
  root: Object3D;
  /** The limbs, in the order `hold` and `release` number them. One the rig lacks keeps its number and is never held. */
  limbs: readonly HoldLimb[];
  /** Seconds a hold takes to have the limb. Default 0.12. */
  easeIn?: number;
  /** Seconds a released limb takes back to the pose's own place. Default 0.18. */
  easeOut?: number;
  /**
   * A limb is solved only as far as this share of its full length (never quite straight,
   * unless the pose itself has it straighter). Default 0.995.
   */
  maxReach?: number;
}

/**
 * What the layer did this frame, for a measurement.
 *
 * @example
 * ```ts
 * import type { LimbHoldMeasures } from 'gameable/animation';
 *
 * function shortOfTheLedge(measures: LimbHoldMeasures): boolean {
 *   // the right hand is held, and still more than 2 cm from its point
 *   return measures.weight[1] === 1 && measures.error[1] > 0.02;
 * }
 * ```
 */
export interface LimbHoldMeasures {
  /** Per limb, how much the hold has it now, 0 to 1. */
  readonly weight: Float32Array;
  /** Per limb, metres from the end joint to where the solve aimed it, after the solve (a point out of reach). */
  readonly error: Float32Array;
  /** Per limb, metres the solve moved the end joint from where the pose had it. */
  readonly pull: Float32Array;
}

/**
 * The limbs' holds on a rig.
 *
 * @example
 * ```ts
 * import type { LimbHold } from 'gameable/animation';
 *
 * // A vault: the left hand is on the box from 0.4 s to 0.9 s of the action.
 * function vault(limbHold: LimbHold, seconds: number, box: { x: number; y: number; z: number }): void {
 *   if (seconds >= 0.4 && seconds < 0.9) limbHold.hold(0, box.x, box.y, box.z);
 *   else limbHold.release(0);
 * }
 * ```
 */
export interface LimbHold {
  /** The switch: off, the layer writes nothing and lets every hold go. */
  on: boolean;
  /** 1 lets the layer work; 0 shuts it at once (a physics body reacting to a hit). */
  gate: number;
  /** What the layer did, after the last update. */
  readonly measures: LimbHoldMeasures;
  /**
   * Hold a limb's end joint at a world point from now on. Call it every frame with a moving
   * point, or once. The hold eases in from where the limb is drawn now, so a limb held again
   * while its last hold still eases out does not go back to the pose first. Ask while the
   * layer is on: off or gated shut, it lets the hold go at its next update.
   *
   * @param limb The limb's number in {@link LimbHoldOptions.limbs}.
   * @param x The point, world metres.
   * @param y The point's height.
   * @param z The point's depth.
   * @param orient The end joint's rotation to hold as well (a world quaternion, x y z w).
   *   Absent or null, the end joint keeps the pose's own world rotation.
   * @param atOnce True for a hold that begins at its full weight, with no ease in: only for
   *   a limb nothing holds or is letting go of (one still easing out of a hold is eased in
   *   as ever: it is drawn away from its pose), and only for a point that is where the limb
   *   is drawn already, or a hair from it. A point further off moves the limb there in one
   *   frame.
   */
  hold(
    limb: number,
    x: number,
    y: number,
    z: number,
    orient?: ArrayLike<number> | null,
    atOnce?: boolean,
  ): void;
  /**
   * Let a limb go: it eases back to the pose's own place over `easeOut`.
   *
   * @param limb The limb's number.
   */
  release(limb: number): void;
  /**
   * Keep a limb's end joint from being aimed under a height, from the next update on, in
   * HEIGHT only: while a hold eases in, has the limb or lets it go, the place aimed at is
   * raised to this height wherever the ease would have it lower; over the ground it stays
   * where the ease has it. A limb let go by a hold that had it above the height does not
   * jump (the ease starts above the height and is stopped at it); a limb at rest whose hold
   * begins under the height stands at the height from that hold's first update. Forgotten
   * when the limb is at rest again.
   *
   * @param limb The limb's number.
   * @param y The height, world metres; `NaN` for none.
   * @param fresh True to keep the height only for a hold that began on a limb at rest (no
   *   hold had it or was letting go of it); a hold that took over a limb another hold had
   *   just let go is then eased as ever, under the height too.
   */
  keepOver(limb: number, y: number, fresh?: boolean): void;
  /**
   * Where a limb's end joint is now, in the world, as the bones stand (after the last update).
   *
   * @param limb The limb's number.
   * @param out Three numbers, filled with x, y, z; left as it is for a limb the rig lacks.
   * @returns `out`.
   */
  endOf(limb: number, out: Float32Array): Float32Array;
  /** Take last frame's writing off the bones nothing else wrote since. Before the mixer. */
  restore(): void;
  /**
   * Ease the holds and solve the held limbs over the posed bones. After the life and the feet.
   *
   * @param dt Seconds since the last update.
   */
  update(dt: number): void;
  /** Let every hold go at once (a teleport). */
  reset(): void;
}

/**
 * How much the remembered hinge counts beside the pose's own reading, as the sine of a
 * bend: a joint bent 12 degrees or more says its own axis, a straighter one leans on the
 * axis remembered. (The feet's layer's numbers: one hinge law for knees and elbows.)
 */
const HINGE_KEEP = 0.2;
/** A joint bent at least this (the sine of 15 degrees) teaches the remembered hinge. */
const HINGE_CLEAR = 0.26;
/** Seconds the remembered hinge takes to follow a clearly bent joint. */
const HINGE_LEARN_S = 0.25;
/** A limb whose upper joint stands lower over the floor than this many limb lengths is a leg. */
const LEG_UNDER = 1.25;

/** No hold has the limb. */
const IDLE = 0;
/** A hold has it (easing in, or wholly). */
const HELD = 1;
/** It was let go, and eases back to the pose. */
const LET_GO = 2;

/**
 * Create the limbs' holds on a rig.
 *
 * @param options See {@link LimbHoldOptions}.
 * @returns The layer; set `on` to let it work.
 *
 * @example
 * ```ts
 * import { createLimbHold, SOMA_HOLD_LIMBS } from 'gameable/animation';
 *
 * const limbHold = createLimbHold({ root: rigRoot, limbs: SOMA_HOLD_LIMBS });
 * limbHold.on = true;
 * // every frame: restore before the mixer, update after every other layer
 * limbHold.restore();
 * mixer.update(dt);
 * if (handOnTheBox) limbHold.hold(0, box.x, box.y, box.z);
 * else limbHold.release(0);
 * limbHold.update(dt);
 * console.log('short by', limbHold.measures.error[0], 'm');
 * ```
 */
export function createLimbHold(options: LimbHoldOptions): LimbHold {
  const root = options.root;
  const easeIn = options.easeIn ?? 0.12;
  const easeOut = options.easeOut ?? 0.18;
  const maxReach = options.maxReach ?? 0.995;

  // ---- the bones the layer reads and writes: the limbs' chains up to the root, parents first
  const bones: Object3D[] = [];
  const parentOf: number[] = [];
  const add = (node: Object3D): number => {
    const at = bones.indexOf(node);
    if (at >= 0) return at;
    const parent = node.parent !== null && node.parent !== root ? add(node.parent) : -1;
    bones.push(node);
    parentOf.push(parent);
    return bones.length - 1;
  };
  const find = (name: string): number => {
    const node = root.getObjectByName(name);
    return node === undefined || node === root ? -1 : add(node);
  };
  const L = options.limbs.length;
  /** Per limb: its three bones, and 1 when the rig has them as a chain. */
  const upper = new Int32Array(L).fill(-1);
  const lower = new Int32Array(L).fill(-1);
  const end = new Int32Array(L).fill(-1);
  const valid = new Uint8Array(L);
  for (const [k, limb] of options.limbs.entries()) {
    const u = find(limb.upper);
    const l = find(limb.lower);
    const e = find(limb.end);
    if (u < 0 || l < 0 || e < 0 || parentOf[l] !== u || parentOf[e] !== l) continue;
    upper[k] = u;
    lower[k] = l;
    end[k] = e;
    valid[k] = 1;
  }
  const N = bones.length;
  const rot = Array.from({ length: N }, () => new Quaternion());
  const pos = Array.from({ length: N }, () => new Vector3());
  /** Per limb: the bones from the root down to its end joint, for `endOf`. */
  const chains = Array.from({ length: L }, (_, k) => {
    const chain: number[] = [];
    for (let i = end[k]; i >= 0; i = parentOf[i]) chain.unshift(i);
    return Int32Array.from(chain);
  });

  // ---- what was written, and what was under it (see `restore`)
  const written: number[] = [];
  /** Per limb: where its upper and its lower bone are in `written`. */
  const slotUpper = new Int32Array(L);
  const slotLower = new Int32Array(L);
  for (let k = 0; k < L; k++) {
    if (valid[k] === 0) continue;
    for (const i of [upper[k], lower[k], end[k]]) if (!written.includes(i)) written.push(i);
    slotUpper[k] = written.indexOf(upper[k]);
    slotLower[k] = written.indexOf(lower[k]);
  }
  const baseQ = written.map(() => new Quaternion());
  const appliedQ = written.map(() => new Quaternion(NaN, NaN, NaN, NaN));

  // ---- per limb
  const phase = new Uint8Array(L);
  /** How far the hold's ease in, or the release's ease out, has come, 0 to 1. */
  const ease = new Float32Array(L);
  /** The weight the ease began from. */
  const weightFrom = new Float32Array(L);
  /** The point held (world), the rotation held (world), and 1 when a rotation is held. */
  const point = new Float32Array(L * 3);
  const turn = new Float32Array(L * 4);
  const turned = new Uint8Array(L);
  /**
   * Where the limb is drawn against the pose: the end joint's place less the pose's (world),
   * and its rotation over the pose's (rig space); as of the last update, and as the ease
   * under way began from.
   */
  const drawnOff = Array.from({ length: L }, () => new Vector3());
  const drawnTurn = Array.from({ length: L }, () => new Quaternion());
  const fromOff = Array.from({ length: L }, () => new Vector3());
  const fromTurn = Array.from({ length: L }, () => new Quaternion());
  /** The pose's own end place and the place aimed at (world); the end's rotation aimed at (rig). */
  const poseAt = Array.from({ length: L }, () => new Vector3());
  const aimAt = Array.from({ length: L }, () => new Vector3());
  const endRot = Array.from({ length: L }, () => new Quaternion());
  const targetPos = Array.from({ length: L }, () => new Vector3());
  const needsSolve = new Uint8Array(L);
  /**
   * The height each limb's end is never aimed under (NaN: none); 1 where that height counts
   * only for a hold that began on a limb at rest; and 1 while the hold that has the limb (or
   * had it last) began on a limb at rest.
   */
  const over = new Float32Array(L).fill(NaN);
  const overFresh = new Uint8Array(L);
  const fromRest = new Uint8Array(L);
  /**
   * The middle joint's hinge axis this frame (rig space), and the one remembered (in the
   * upper bone's frame, and this frame in the rig's).
   */
  const hinge = Array.from({ length: L }, () => new Vector3());
  const hingeKept = Array.from({ length: L }, () => new Vector3());
  const keptRig = Array.from({ length: L }, () => new Vector3());
  /** Which way the middle joint points when the line to the point runs along the hinge (rig space). */
  const side = Array.from({ length: L }, () => new Vector3());
  /** 1 while the pose has the middle joint bent the wrong way about its hinge. */
  const bentBack = new Uint8Array(L);
  const measures: LimbHoldMeasures = {
    weight: new Float32Array(L),
    error: new Float32Array(L),
    pull: new Float32Array(L),
  };

  // ---- scratch
  const world = new Matrix4();
  const inverse = new Matrix4();
  const v = new Vector3();
  const v2 = new Vector3();
  const v3 = new Vector3();
  const line = new Vector3();
  const normal = new Vector3();
  const out = new Vector3();
  const along = new Vector3();
  const carriedHinge = new Vector3();
  const q = new Quaternion();
  const q2 = new Quaternion();
  const delta = new Quaternion();
  const rootTurn = new Quaternion();

  // The hinges as the rig stands now (at rest), until a clearly bent limb says its axis
  // better. An elbow points back and down: its hinge is the rig's left-to-right axis for an
  // arm that hangs, and half way between upright and fore-and-aft for an arm held out
  // sideways (a rig's forearm folds forward with the palm down, upward with the palm ahead:
  // the first direction is within 45 degrees of both). A knee points forward: its hinge is
  // the rig's left-to-right axis, as the feet's layer has it.
  for (let i = 0; i < N; i++) place(i);
  for (let k = 0; k < L; k++) {
    if (valid[k] === 0) continue;
    const A = pos[upper[k]];
    const B = pos[lower[k]];
    v.copy(B).sub(A);
    const length = v.length() + B.distanceTo(pos[end[k]]);
    const bend = options.limbs[k].bend ?? (A.y < length * LEG_UNDER ? 'forward' : 'back');
    if (bend === 'forward') side[k].set(0, 0, 1);
    else side[k].set(0, -Math.SQRT1_2, -Math.SQRT1_2);
    // The hinge: at right angles to the upper bone and to the side the middle joint points.
    if (v.lengthSq() > 1e-12) v.normalize();
    else v.set(0, -1, 0);
    v2.copy(side[k]).addScaledVector(v, -side[k].dot(v));
    if (v2.lengthSq() < 1e-6) perpendicular(v, v2);
    hingeKept[k].crossVectors(v2, v).normalize().applyQuaternion(q.copy(rot[upper[k]]).invert());
  }

  /**
   * The rig-space frame of bone `i` from its parent's (the parents come first).
   *
   * @param i The bone.
   */
  function place(i: number): void {
    const b = bones[i];
    const p = parentOf[i];
    if (p < 0) {
      rot[i].copy(b.quaternion);
      pos[i].copy(b.position);
      return;
    }
    rot[i].copy(rot[p]).multiply(b.quaternion);
    pos[i].copy(b.position).applyQuaternion(rot[p]).add(pos[p]);
  }

  /**
   * Any direction at right angles to a unit vector.
   *
   * @param to The unit vector.
   * @param into Filled with the direction (not unit length).
   */
  function perpendicular(to: Vector3, into: Vector3): void {
    if (Math.abs(to.x) < 0.9) into.set(1, 0, 0);
    else into.set(0, 1, 0);
    into.addScaledVector(to, -into.dot(to));
  }

  /**
   * Turn bone `i` by a rig-space rotation about its own joint.
   *
   * @param i The bone.
   * @param by The rotation, rig space.
   */
  function turnBone(i: number, by: Quaternion): void {
    const p = parentOf[i];
    if (p < 0) bones[i].quaternion.premultiply(by);
    else {
      delta.copy(rot[p]).invert().multiply(by).multiply(rot[p]);
      bones[i].quaternion.premultiply(delta);
    }
    place(i);
  }

  /**
   * Turn bone `i` so that the rig-space direction from it to `from` points to `to`.
   *
   * @param i The bone.
   * @param from A point below the bone, rig space.
   * @param to Where that point should be, rig space.
   */
  function swing(i: number, from: Vector3, to: Vector3): void {
    v2.copy(from).sub(pos[i]);
    v3.copy(to).sub(pos[i]);
    if (v2.lengthSq() < 1e-10 || v3.lengthSq() < 1e-10) return;
    v2.normalize();
    v3.normalize();
    turnBone(i, q2.setFromUnitVectors(v2, v3));
  }

  /**
   * Read limb `k`'s hinge off the pose: the upper bone across the lower, as long as the sine
   * of the bend, into `hinge[k]`; the remembered axis in the rig's frame into `keptRig[k]`.
   * A clearly bent limb teaches the remembered axis.
   *
   * @param k The limb.
   * @param dt Seconds since the last update.
   */
  function readHinge(k: number, dt: number): void {
    const iu = upper[k];
    v2.copy(pos[lower[k]]).sub(pos[iu]);
    v3.copy(pos[end[k]]).sub(pos[lower[k]]);
    const lengths = v2.length() * v3.length();
    hinge[k].crossVectors(v2, v3);
    if (lengths > 1e-10) hinge[k].multiplyScalar(1 / lengths);
    else hinge[k].set(0, 0, 0);
    keptRig[k].copy(hingeKept[k]).applyQuaternion(rot[iu]);
    const right = hinge[k].dot(keptRig[k]);
    bentBack[k] = right < -1e-4 ? 1 : 0;
    if (right > HINGE_CLEAR && dt > 0) {
      v2.copy(hinge[k]).normalize().applyQuaternion(q.copy(rot[iu]).invert());
      hingeKept[k].lerp(v2, 1 - Math.exp(-dt / HINGE_LEARN_S)).normalize();
    }
  }

  /**
   * The hinge limb `k`'s solve bends about, into `hinge[k]`: the pose's own reading beside
   * the one remembered. What the pose reads ALONG the remembered axis counts only when it
   * bends the right way; what it reads across it (the upper bone's roll) always counts. The
   * remembered axis comes in with the hold's weight: a hold that begins on a bent limb
   * begins on the pose's own axis exactly (the solve then starts as the pose itself), and
   * leans on the remembered one as it takes the limb.
   *
   * @param k The limb.
   */
  function chooseHinge(k: number): void {
    const right = hinge[k].dot(keptRig[k]);
    const share = right < 0 ? 1 : measures.weight[k];
    hinge[k].addScaledVector(keptRig[k], Math.max(0, right) - right + HINGE_KEEP * share);
    hinge[k].normalize();
  }

  /**
   * Solve limb `k` so its end joint stands at `targetPos[k]` (rig space) with the rotation
   * `endRot[k]`: the middle joint bent about its hinge, the right way.
   *
   * @param k The limb.
   */
  function solve(k: number): void {
    const iu = upper[k];
    const il = lower[k];
    const ie = end[k];
    place(iu);
    place(il);
    place(ie);
    const A = pos[iu];
    const B = pos[il];
    const C = pos[ie];
    const l1 = A.distanceTo(B);
    const l2 = B.distanceTo(C);
    if (l1 < 1e-6 || l2 < 1e-6) return;
    line.copy(targetPos[k]).sub(A);
    const far = line.length();
    if (far < 1e-6) return;
    line.multiplyScalar(1 / far);
    // As far as the limb goes: never quite straight, unless the pose has it straighter (a
    // hold that begins on a straight limb must not pull its end in).
    const most = Math.max((l1 + l2) * maxReach, A.distanceTo(C));
    const dist = Math.max(Math.abs(l1 - l2) + 1e-5, Math.min(far, most));
    // The hinge as the upper bone holds it now, for the roll below.
    carriedHinge.copy(hinge[k]).applyQuaternion(q.copy(rot[iu]).invert());
    // The plane the limb bends in. On the pose's own line (from the upper joint to the end
    // joint) it is the plane square to the hinge: never "where the pose had the middle joint
    // against that line" (on a straight limb that is noise, and it changes side when a hold
    // pulls the line across the joint). It is then carried to the line to the point by the
    // shortest turn between the two lines. (The feet's layer drops the hinge straight onto
    // the new line, which is the same thing for a foot pulled a hand's width; an arm reaches
    // in every direction, across the chest along its own hinge too, and there that rule has
    // no answer and the elbow would whip round. This one fails only for a point straight
    // behind the pose's own reach, where no hold puts a hand.)
    v.copy(C).sub(A);
    if (v.lengthSq() < 1e-12) v.copy(B).sub(A);
    v.normalize();
    normal.copy(hinge[k]).addScaledVector(v, -hinge[k].dot(v));
    if (normal.lengthSq() < 1e-10) {
      out.copy(side[k]).addScaledVector(v, -side[k].dot(v));
      if (out.lengthSq() < 1e-10) perpendicular(v, out);
      normal.crossVectors(out, v);
    }
    normal.normalize().applyQuaternion(q2.setFromUnitVectors(v, line));
    // The middle joint's side: off the line to the point, at right angles to the hinge.
    out.crossVectors(line, normal);
    const cosA = (l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist);
    const run = l1 * Math.max(-1, Math.min(1, cosA));
    const rise = Math.sqrt(Math.max(0, l1 * l1 - run * run));
    v.copy(A).addScaledVector(line, run).addScaledVector(out, rise);
    swing(iu, B, v);
    // The upper bone rolls about its own length until the hinge it carries is the solve's:
    // the middle joint then only bends.
    along.copy(v).sub(A).normalize();
    carriedHinge.applyQuaternion(rot[iu]);
    carriedHinge.addScaledVector(along, -carriedHinge.dot(along));
    if (carriedHinge.lengthSq() > 1e-8) {
      carriedHinge.normalize();
      const roll = Math.atan2(
        along.dot(v3.crossVectors(carriedHinge, normal)),
        carriedHinge.dot(normal),
      );
      if (Math.abs(roll) > 1e-7) turnBone(iu, q2.setFromAxisAngle(along, roll));
    }
    place(il);
    place(ie);
    v.copy(A).addScaledVector(line, dist);
    swing(il, pos[ie], v);
    if (bentBack[k] === 1 && measures.weight[k] < 1) {
      // The pose bends this limb the wrong way and the solve the right way: between the two
      // there is no small step. The turn comes in with the hold's weight (through the
      // straight limb), so nothing jumps when a hold begins or ends on such a frame.
      const w = measures.weight[k];
      q.copy(bones[iu].quaternion);
      bones[iu].quaternion.copy(baseQ[slotUpper[k]]).slerp(q, w);
      q.copy(bones[il].quaternion);
      bones[il].quaternion.copy(baseQ[slotLower[k]]).slerp(q, w);
      place(iu);
      place(il);
    }
    // The end joint's rotation: the pose's own, or the one held.
    bones[ie].quaternion.copy(rot[il]).invert().multiply(endRot[k]);
    place(ie);
  }

  /**
   * A limb at rest: no hold has it, nothing of a hold is left on it.
   *
   * @param k The limb.
   */
  function rest(k: number): void {
    phase[k] = IDLE;
    ease[k] = 0;
    weightFrom[k] = 0;
    over[k] = NaN;
    overFresh[k] = 0;
    fromRest[k] = 0;
    drawnOff[k].set(0, 0, 0);
    drawnTurn[k].identity();
    measures.weight[k] = 0;
    measures.error[k] = 0;
    measures.pull[k] = 0;
  }

  /**
   * Begin an ease (in for a hold, out for a release) from where the limb is drawn now.
   *
   * @param k The limb.
   * @param next The phase it enters.
   */
  function begin(k: number, next: number): void {
    fromOff[k].copy(drawnOff[k]);
    fromTurn[k].copy(drawnTurn[k]);
    weightFrom[k] = measures.weight[k];
    ease[k] = 0;
    phase[k] = next;
  }

  /** Nothing held, nothing written. */
  function letGo(): void {
    for (let k = 0; k < L; k++) rest(k);
    for (const applied of appliedQ) applied.set(NaN, NaN, NaN, NaN);
  }

  const layer: LimbHold = {
    on: false,
    gate: 1,
    measures,

    hold(limb, x, y, z, orient, atOnce) {
      if (!(limb >= 0 && limb < L) || valid[limb] !== 1) return;
      if (!Number.isFinite(x + y + z)) return;
      let has = 0;
      if (orient !== undefined && orient !== null && orient.length >= 4) {
        const length = Math.hypot(orient[0], orient[1], orient[2], orient[3]);
        if (length > 1e-6 && Number.isFinite(length)) {
          for (let i = 0; i < 4; i++) turn[limb * 4 + i] = orient[i] / length;
          has = 1;
        }
      }
      // A new hold, or one that takes up or drops the rotation: eased from what is drawn
      // (or, asked at once, there from its first update).
      if (phase[limb] !== HELD || turned[limb] !== has) {
        // (at once only from rest: a limb still easing out of a hold is drawn away from its
        // pose, and at once would put it on the point in one frame)
        const atRest = phase[limb] === IDLE;
        fromRest[limb] = atRest ? 1 : 0;
        begin(limb, HELD);
        if (atOnce === true && atRest) ease[limb] = 1;
      }
      turned[limb] = has;
      point[limb * 3] = x;
      point[limb * 3 + 1] = y;
      point[limb * 3 + 2] = z;
    },

    release(limb) {
      if (!(limb >= 0 && limb < L) || valid[limb] !== 1) return;
      if (phase[limb] === HELD) begin(limb, LET_GO);
    },

    keepOver(limb, y, fresh) {
      if (!(limb >= 0 && limb < L) || valid[limb] !== 1) return;
      over[limb] = y;
      overFresh[limb] = fresh === true ? 1 : 0;
    },

    endOf(limb, into) {
      if (!(limb >= 0 && limb < L) || valid[limb] !== 1) return into;
      root.updateWorldMatrix(true, false);
      const chain = chains[limb];
      for (let i = 0; i < chain.length; i++) place(chain[i]);
      v.copy(pos[end[limb]]).applyMatrix4(root.matrixWorld);
      into[0] = v.x;
      into[1] = v.y;
      into[2] = v.z;
      return into;
    },

    restore() {
      for (let w = 0; w < written.length; w++) {
        const b = bones[written[w]];
        if (b.quaternion.equals(appliedQ[w])) b.quaternion.copy(baseQ[w]);
      }
    },

    reset() {
      letGo();
    },

    update(dt) {
      if (!layer.on || layer.gate <= 0 || L === 0) {
        letGo();
        return;
      }
      const step = dt > 0 ? dt : 0;
      root.updateWorldMatrix(true, false);
      world.copy(root.matrixWorld);
      inverse.copy(world).invert();
      // The pose as the layers before left it.
      for (let i = 0; i < N; i++) place(i);
      for (let w = 0; w < written.length; w++) baseQ[w].copy(bones[written[w]].quaternion);
      let rootKnown = false;

      for (let k = 0; k < L; k++) {
        needsSolve[k] = 0;
        if (valid[k] === 0) continue;
        // (Read every frame, held or not: a hold that begins on a straight limb then knows
        // the hinge the limb showed when it was last bent.)
        readHinge(k, step);
        if (phase[k] === IDLE) continue;
        const seconds = phase[k] === HELD ? easeIn : easeOut;
        ease[k] = seconds > 0 ? Math.min(1, ease[k] + step / seconds) : 1;
        if (phase[k] === LET_GO && ease[k] >= 1) {
          rest(k);
          continue;
        }
        const s = ease[k] * ease[k] * (3 - 2 * ease[k]);
        const ie = end[k];
        poseAt[k].copy(pos[ie]).applyMatrix4(world);
        // From where the limb was drawn when the ease began (against the pose) ...
        aimAt[k].copy(poseAt[k]).add(fromOff[k]);
        endRot[k].copy(fromTurn[k]).multiply(rot[ie]);
        if (phase[k] === HELD) {
          // ... to the point held, and the rotation held when there is one;
          aimAt[k].lerp(v.set(point[k * 3], point[k * 3 + 1], point[k * 3 + 2]), s);
          if (turned[k] === 1) {
            if (!rootKnown) {
              world.decompose(v, rootTurn, v2);
              rootTurn.invert();
              rootKnown = true;
            }
            q.set(turn[k * 4], turn[k * 4 + 1], turn[k * 4 + 2], turn[k * 4 + 3]);
            endRot[k].slerp(q.premultiply(rootTurn), s);
          } else endRot[k].slerp(rot[ie], s);
          measures.weight[k] = weightFrom[k] + (1 - weightFrom[k]) * s;
        } else {
          // ... or back to the pose's own.
          aimAt[k].lerp(poseAt[k], s);
          endRot[k].slerp(rot[ie], s);
          measures.weight[k] = weightFrom[k] * (1 - s);
        }
        // (a height the limb is kept over: in height only, whatever the ease says)
        if (aimAt[k].y < over[k] && (overFresh[k] === 0 || fromRest[k] === 1)) aimAt[k].y = over[k];
        chooseHinge(k);
        drawnOff[k].copy(aimAt[k]).sub(poseAt[k]);
        drawnTurn[k].copy(endRot[k]).multiply(q.copy(rot[ie]).invert());
        targetPos[k].copy(aimAt[k]).applyMatrix4(inverse);
        needsSolve[k] = 1;
      }

      for (let k = 0; k < L; k++) {
        if (needsSolve[k] === 0) continue;
        solve(k);
        v.copy(pos[end[k]]).applyMatrix4(world);
        measures.error[k] = v.distanceTo(aimAt[k]);
        measures.pull[k] = v.distanceTo(poseAt[k]);
      }
      // What was written, for the next frame's `restore`.
      for (let w = 0; w < written.length; w++) appliedQ[w].copy(bones[written[w]].quaternion);
    },
  };
  return layer;
}
