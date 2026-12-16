/**
 * A character's physics body, read off its own skeleton: the parts, their sizes, masses
 * and joint ranges that the ragdoll ({@link ../ragdoll/controller}) builds in the
 * physics world. Pure: the rig's joints at rest in, a list of parts out.
 *
 * The rules are the Gameable studio's (`webapp/src/viewer/ragdoll/parts.ts`), carried over to the engine's skeletons:
 *
 * EIGHTEEN PARTS on a skeleton with a spine of three (SOMA's `aosrig-v2`: Spine1, Spine2,
 * Chest), seventeen on one with a spine of two, one rigid body each, standing on one joint
 * of the rig: its frame IS that joint's frame, so a part's place and turn is the joint's
 * place and turn, and the rig reads the simulation back joint for joint.
 *
 *   hips            a spine of three: belly, ribs, chest
 *   neck, head
 *   upper arm, forearm, hand (each side)
 *   thigh, shin, foot (each side)
 *
 * Every other joint of the rig (the twist helpers, the collar bones, the second neck
 * joint, the fingers, the toes) rides the part it is in, as it was.
 *
 * SIZES come from the rig itself: bone lengths from the joints, widths from the hips and
 * the shoulders, the skull from the head's top joint when the rig has one, and what the
 * joints cannot say (how deep a chest is, how thick a thigh) from the body's height as a
 * share of a 1.75 m person. The torso is rounded BOXES (a body on its back lies flat, it
 * does not roll like a log), the limbs CAPSULES, the head a capsule round the skull, the
 * feet boxes whose soles are on the floor at rest.
 *
 * MASSES are Dempster's shares of a 75 kg body, scaled by the cube of the height and then
 * by the rig's own proportions, the whole brought back to the body's mass.
 *
 * JOINT LIMITS are what a body has (a physiotherapist's ranges of motion), each a swing
 * cone and a twist range about the child's bone, the cone's middle turned toward where the
 * joint really goes. Elbows and knees are hinges. The ranges are SOFT at their ends, as
 * flesh is (the physics' `margin`), each joint has its own viscosity (`damp`) and a little
 * friction.
 *
 * The frame of the rig: metres, Y up, the character faces +Z, its left is +X (the
 * studio's package frame).
 */
import type { RagdollLimit, RagdollPart, RagdollShape } from '@gameable/physics-jolt';
import {
  Quaternion,
  Vector3,
  type QuaternionLike,
  type Vector3Like,
} from '@gameable/physics-jolt/ragdoll-math';
import type { Object3D } from 'three/src/core/Object3D.js';
import type { Matrix4 } from 'three/src/math/Matrix4.js';

/** A person's parts, and a creature's own (`tail`, `wing`, and `limb` for a part with no named role). */
export type RagdollRegion =
  | 'head'
  | 'neck'
  | 'chest'
  | 'ribs'
  | 'belly'
  | 'hips'
  | 'upperarm'
  | 'forearm'
  | 'hand'
  | 'thigh'
  | 'shin'
  | 'foot'
  | 'tail'
  | 'wing'
  | 'limb';

/** The joints a ragdoll stands on, by a rig's own names (`{side}` is `l` / `r` or the rig's own spelling). */
export interface RagdollJointNames {
  hips: string;
  belly: string;
  /** The joint between the belly and the chest, when the spine has one. */
  ribs?: string;
  chest: string;
  neck: string;
  head: string;
  /** The top of the head, when the rig has a joint there. */
  headTop?: string;
  /** Per side: left first. */
  upperarm: readonly [string, string];
  forearm: readonly [string, string];
  hand: readonly [string, string];
  /** A middle finger's first joint, for the hand's direction. */
  middleFinger?: readonly [string, string];
  thigh: readonly [string, string];
  shin: readonly [string, string];
  foot: readonly [string, string];
  /** The ball of the foot, for its length. */
  ball?: readonly [string, string];
}

/** SOMA's skeleton (`aosrig-v2`), every exported character's. */
export const SOMA_RAGDOLL_JOINTS: RagdollJointNames = Object.freeze({
  hips: 'Hips',
  belly: 'Spine1',
  ribs: 'Spine2',
  chest: 'Chest',
  neck: 'Neck1',
  head: 'Head',
  headTop: 'HeadEnd',
  upperarm: ['LeftArm', 'RightArm'] as const,
  forearm: ['LeftForeArm', 'RightForeArm'] as const,
  hand: ['LeftHand', 'RightHand'] as const,
  middleFinger: ['LeftHandMiddle1', 'RightHandMiddle1'] as const,
  thigh: ['LeftLeg', 'RightLeg'] as const,
  shin: ['LeftShin', 'RightShin'] as const,
  foot: ['LeftFoot', 'RightFoot'] as const,
  ball: ['LeftToeBase', 'RightToeBase'] as const,
});

/** The GNM bone-name table (`pelvis`, `spine_01` ...) for ragdolls. */
export const GNM_RAGDOLL_JOINTS: RagdollJointNames = Object.freeze({
  hips: 'pelvis',
  belly: 'spine_01',
  ribs: 'spine_03',
  chest: 'spine_05',
  neck: 'neck_01',
  head: 'head',
  upperarm: ['upperarm_l', 'upperarm_r'] as const,
  forearm: ['lowerarm_l', 'lowerarm_r'] as const,
  hand: ['hand_l', 'hand_r'] as const,
  middleFinger: ['middle_01_l', 'middle_01_r'] as const,
  thigh: ['thigh_l', 'thigh_r'] as const,
  shin: ['calf_l', 'calf_r'] as const,
  foot: ['foot_l', 'foot_r'] as const,
  ball: ['ball_l', 'ball_r'] as const,
});

/** One part of the plan: the physics part, in the rig's frame, and what it stands on. */
export interface PlanPart extends RagdollPart {
  /** The rig joint the part stands on. */
  joint: string;
  region: RagdollRegion;
  side: 'l' | 'r' | null;
  /** What a hit finds: a capsule round the part at rest, a little fuller than the shape. */
  hit: { a: Vector3; b: Vector3; r: number };
}

/** A character's body plan, in the rig's own frame. */
export interface RagdollPlan {
  parts: PlanPart[];
  /** The body's height over a 1.75 m person's. */
  scale: number;
  /** Kilograms, all parts. */
  mass: number;
  /** The floor under the rig at rest. */
  floorY: number;
  /** Part index by the joint's name. */
  byJoint: Map<string, number>;
}

const DEG = Math.PI / 180;
const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);
const FWD = new Vector3(0, 0, 1);
const LEFT = new Vector3(1, 0, 0);

/** Kilograms of a 75 kg body per part (Dempster; the studio's table). */
const MASS: Record<RagdollRegion, number> = {
  hips: 10.5,
  belly: 9,
  ribs: 8.5,
  chest: 9.5,
  neck: 1.2,
  head: 5.3,
  upperarm: 2.1,
  forearm: 1.3,
  hand: 0.5,
  thigh: 7.5,
  shin: 3.5,
  foot: 1.1,
  // a creature's own parts: never in a person's plan (a creature's masses come from its bones)
  tail: 0,
  wing: 0,
  limb: 0,
};

/** The shares of a body's height our rigs are built with (joint to joint), for the proportions. */
const USUAL = {
  hips: 0.115,
  shoulders: 0.205,
  upperarm: 0.16,
  forearm: 0.14,
  thigh: 0.22,
  shin: 0.225,
};

/** A joint's range and feel: degrees and N m (at a 1.75 m body), per second. */
interface Feel {
  /** [about the side axis (a spine's forward and back), about the front axis (sideways)] half ranges, degrees. */
  swing: [number, number];
  twist: [number, number];
  margin: number;
  friction: number;
  torque: number;
  damp: number;
}

/**
 * A quaternion that turns `axis` by `deg` degrees toward `toward` (both unit).
 *
 * @param axis The axis.
 * @param toward Where it turns toward.
 * @param deg Degrees.
 * @returns The turn.
 */
function tiltToward(axis: Vector3, toward: Vector3, deg: number): Quaternion {
  const about = new Vector3().crossVectors(axis, toward);
  if (about.lengthSq() < 1e-10) return new Quaternion();
  return new Quaternion().setFromAxisAngle(about.normalize(), deg * DEG);
}

/**
 * A unit vector square to `a`, as near `hint` as it can be.
 *
 * @param a The axis.
 * @param hint The preferred direction.
 * @returns The vector.
 */
function square(a: Vector3, hint: Vector3): Vector3 {
  const v = hint.clone().addScaledVector(a, -hint.dot(a));
  if (v.lengthSq() < 1e-8) {
    v.copy(Math.abs(a.x) < 0.9 ? LEFT : FWD).addScaledVector(a, -(Math.abs(a.x) < 0.9 ? a.x : a.z));
  }
  return v.normalize();
}

/**
 * A hinge's axis for a limb whose upper bone runs along `bone`: the fold (a positive turn
 * about the axis) takes the lower bone toward `way` (`sign` 1: bone x way, an elbow bringing
 * the hand forward) or away from it (-1: way x bone, a knee taking the foot back).
 *
 * @param bone The upper bone's direction.
 * @param way Which way the fold goes.
 * @param sign Toward (1) or away (-1).
 * @returns The hinge axis, unit.
 */
function hingeAxis(bone: Vector3, way: Vector3, sign: 1 | -1): Vector3 {
  const a =
    sign > 0 ? new Vector3().crossVectors(bone, way) : new Vector3().crossVectors(way, bone);
  if (a.lengthSq() < 1e-6) a.copy(LEFT).multiplyScalar(-sign);
  return a.normalize();
}

/**
 * The box whose local Y runs along `from -> to`, local X toward `side`.
 *
 * @param from One end.
 * @param to The other.
 * @param halfX Half width.
 * @param halfZ Half depth.
 * @param extend How far past each end, metres.
 * @param side Which way local X goes.
 * @param round The corners' radius.
 * @returns The shape.
 */
function boxAlong(
  from: Vector3,
  to: Vector3,
  halfX: number,
  halfZ: number,
  extend: [number, number],
  side: Vector3,
  round: number,
): RagdollShape {
  const y = to.clone().sub(from);
  const len = y.length();
  y.normalize();
  const x = square(y, side);
  const z = new Vector3().crossVectors(x, y);
  const quat = new Quaternion().setFromBasis(x, y, z);
  const a = from.clone().addScaledVector(y, -extend[0]);
  const b = to.clone().addScaledVector(y, extend[1]);
  const centre = a.clone().add(b).multiplyScalar(0.5);
  return {
    kind: 'box',
    centre: [centre.x, centre.y, centre.z],
    half: [halfX, (len + extend[0] + extend[1]) / 2, halfZ],
    rotation: [quat.x, quat.y, quat.z, quat.w],
    round,
  };
}

/**
 * A capsule shape from its ends.
 *
 * @param a One end.
 * @param b The other.
 * @param radius Metres.
 * @returns The shape.
 */
function capsule(a: Vector3, b: Vector3, radius: number): RagdollShape {
  return { kind: 'capsule', a: [a.x, a.y, a.z], b: [b.x, b.y, b.z], radius };
}

/** A joint of the rig at rest: its place and turn in the rig's frame. */
export interface RestJoint<
  P extends Vector3Like = Vector3Like,
  Q extends QuaternionLike = QuaternionLike,
> {
  position: P;
  rotation: Q;
}

/**
 * Every bone's place and turn in the rig's frame, from the local transforms (the bones
 * at rest, before the first render).
 *
 * @param rig The rig root.
 * @returns By bone name.
 */
export function restJoints(
  rig: Object3D,
): Map<string, RestJoint<Object3D['position'], Object3D['quaternion']>> {
  const out = new Map<string, RestJoint<Object3D['position'], Object3D['quaternion']>>();
  const visit = (
    node: Object3D,
    parentPos: Object3D['position'],
    parentQ: Object3D['quaternion'],
  ): void => {
    const rotation = parentQ.clone().multiply(node.quaternion);
    const position = node.position.clone().applyQuaternion(parentQ).add(parentPos);
    if (!out.has(node.name)) out.set(node.name, { position, rotation });
    for (const child of node.children) visit(child, position, rotation);
  };
  const origin = rig.position.clone().set(0, 0, 0);
  const identity = rig.quaternion.clone().identity();
  for (const child of rig.children) visit(child, origin, identity);
  return out;
}

/**
 * The ragdoll of this rig, or null when it lacks a joint the body needs (a rig without
 * arms, a thing with no rig). The rest pose is the rig's as it stands now.
 *
 * @param rig The rig root, its bones at rest.
 * @param names The joints, by this rig's names.
 * @param floorY The floor under the rig, in the rig's frame; the lowest joint when omitted.
 * @param drawn How much larger the character is drawn than its rig says (a real height over
 *   the exported stature): the joints, the floor, the parts' sizes and the masses are all
 *   read at that scale, so the body fits the drawn character. Default 1.
 * @returns The plan, or null.
 */
export function ragdollPlan(
  rig: Object3D,
  names: RagdollJointNames,
  floorY?: number,
  drawn = 1,
): RagdollPlan | null {
  return ragdollPlanOfJoints(restJoints(rig), names, floorY, drawn);
}

/**
 * The ragdoll of a skeleton given as its joints at rest (a rig read with no three.js, an exported character's
 * `skeleton.json`), built as {@link ragdollPlan} builds it off a rig.
 *
 * @param given The joints at rest by name: their places and turns in the character's frame.
 * @param names The joints, by this skeleton's names.
 * @param floorY The floor under the skeleton, in its frame; the lowest joint when omitted.
 * @param drawn How much larger the character is drawn than its skeleton says. Default 1.
 * @returns The plan, or null when a joint the body needs is missing.
 */
export function ragdollPlanOfJoints(
  given: ReadonlyMap<string, RestJoint>,
  names: RagdollJointNames,
  floorY?: number,
  drawn = 1,
): RagdollPlan | null {
  const joints = new Map<string, RestJoint<Vector3, Quaternion>>();
  for (const [name, j] of given) {
    joints.set(name, {
      position: new Vector3(j.position.x, j.position.y, j.position.z).multiplyScalar(drawn),
      rotation: new Quaternion().copy(j.rotation),
    });
  }
  if (drawn !== 1 && floorY !== undefined) floorY *= drawn;
  const have = (name: string | undefined): boolean => name !== undefined && joints.has(name);
  const need = [names.hips, names.belly, names.chest, names.neck, names.head];
  for (const s of [0, 1] as const) {
    need.push(
      names.upperarm[s],
      names.forearm[s],
      names.hand[s],
      names.thigh[s],
      names.shin[s],
      names.foot[s],
    );
  }
  if (need.some((n) => !have(n))) return null;
  const at = (name: string): Vector3 => {
    const j = joints.get(name);
    if (j === undefined) throw new Error(`ragdoll: no joint ${name}`);
    return j.position.clone();
  };
  const rest = (name: string): RestJoint<Vector3, Quaternion> => {
    const j = joints.get(name);
    if (j === undefined) throw new Error(`ragdoll: no joint ${name}`);
    return j;
  };
  let lowest = Infinity;
  for (const j of joints.values()) lowest = Math.min(lowest, j.position.y);
  const floor = floorY ?? lowest;
  const ribsName = have(names.ribs) ? names.ribs : undefined;
  const head = at(names.head);
  const headTop = have(names.headTop) ? at(names.headTop as string) : null;
  const scale = clamp((head.y - floor) / 1.52, 0.4, 2.5);
  const S = scale;
  const H = 1.75 * S;
  const massAll = clamp(75 * S * S * S, 30, 140);
  const parts: PlanPart[] = [];
  const heft: number[] = [];
  const add = (
    p: Omit<PlanPart, 'mass' | 'restPosition' | 'restRotation' | 'parent'> & { parent: number },
    h = 1,
  ): number => {
    const j = rest(p.joint);
    parts.push({
      ...p,
      mass: MASS[p.region],
      restPosition: [j.position.x, j.position.y, j.position.z],
      restRotation: [j.rotation.x, j.rotation.y, j.rotation.z, j.rotation.w],
    });
    heft.push(clamp(h, 0.7, 1.45));
    return parts.length - 1;
  };
  const lim = (twist: Vector3, plane: Vector3, centre: Quaternion, f: Feel): RagdollLimit => ({
    twist: [twist.x, twist.y, twist.z],
    plane: [plane.x, plane.y, plane.z],
    centre: [centre.x, centre.y, centre.z, centre.w],
    normalHalf: f.swing[1] * DEG,
    planeHalf: f.swing[0] * DEG,
    twistMin: f.twist[0] * DEG,
    twistMax: f.twist[1] * DEG,
    margin: f.margin * DEG,
    friction: f.friction * S,
    torque: f.torque * S,
    damp: f.damp,
  });
  const hipL = at(names.thigh[0]);
  const hipR = at(names.thigh[1]);
  const hipMid = hipL.clone().add(hipR).multiplyScalar(0.5);
  const hipHalf = hipL.distanceTo(hipR) / 2;
  const shL = at(names.upperarm[0]);
  const shR = at(names.upperarm[1]);
  const shHalf = shL.distanceTo(shR) / 2;
  const neck = at(names.neck);
  const spine1 = at(names.belly);
  const chestAt = at(names.chest);
  const ribsAt = ribsName !== undefined ? at(ribsName) : null;
  const hipsWide = (2 * hipHalf) / (USUAL.hips * H);
  const shouldersWide = (2 * shHalf) / (USUAL.shoulders * H);

  // ---- the torso: hips, the spine (boxes), neck, head. Each cone's middle is tilted
  // forward, where a spine bends more.
  const hipsTop = Math.max(spine1.y, hipMid.y + 0.06 * S);
  const hipsCentre = new Vector3(
    hipMid.x,
    (hipsTop + hipMid.y - 0.1 * S) / 2,
    hipMid.z - 0.005 * S,
  );
  const hips = add(
    {
      name: 'hips',
      joint: names.hips,
      region: 'hips',
      side: null,
      parent: -1,
      shape: {
        kind: 'box',
        centre: [hipsCentre.x, hipsCentre.y, hipsCentre.z],
        half: [hipHalf + 0.075 * S, (hipsTop - hipMid.y + 0.1 * S) / 2, 0.1 * S],
        rotation: [0, 0, 0, 1],
        round: 0.04 * S,
      },
      hit: {
        a: new Vector3(hipL.x + 0.04 * S, hipMid.y, hipMid.z),
        b: new Vector3(hipR.x - 0.04 * S, hipMid.y, hipMid.z),
        r: 0.13 * S,
      },
      limit: null,
    },
    hipsWide,
  );
  // The small of the back: 40 forward, 20 back, 20 to each side, a little twist.
  const bellyTop = ribsAt ?? chestAt;
  const belly = add(
    {
      name: 'belly',
      joint: names.belly,
      region: 'belly',
      side: null,
      parent: hips,
      shape: boxAlong(
        spine1,
        bellyTop,
        Math.max(hipHalf + 0.03 * S, 0.13 * S),
        0.095 * S,
        [0, 0],
        LEFT,
        0.04 * S,
      ),
      hit: { a: spine1.clone(), b: bellyTop.clone(), r: 0.15 * S },
      limit: lim(bellyTop.clone().sub(spine1).normalize(), LEFT.clone(), tiltToward(UP, FWD, 10), {
        swing: [30, 20],
        twist: [-12, 12],
        margin: 8,
        friction: 2,
        torque: 260,
        damp: 7,
      }),
    },
    hipsWide,
  );
  // The lower ribs: 25 forward, 15 back, 15 to each side, 20 of twist.
  let chestParent = belly;
  if (ribsAt !== null && ribsName !== undefined) {
    chestParent = add(
      {
        name: 'ribs',
        joint: ribsName,
        region: 'ribs',
        side: null,
        parent: belly,
        shape: boxAlong(
          ribsAt,
          chestAt,
          Math.max((hipHalf + shHalf) / 2, 0.135 * S),
          0.1 * S,
          [0, 0],
          LEFT,
          0.045 * S,
        ),
        hit: { a: ribsAt.clone(), b: chestAt.clone(), r: 0.16 * S },
        limit: lim(chestAt.clone().sub(ribsAt).normalize(), LEFT.clone(), tiltToward(UP, FWD, 5), {
          swing: [20, 15],
          twist: [-20, 20],
          margin: 6,
          friction: 1.6,
          torque: 240,
          damp: 7,
        }),
      },
      (hipsWide + shouldersWide) / 2,
    );
  }
  // The upper chest and the shoulders: 20 forward, 10 back, 10 to each side, 20 of twist.
  const chest = add(
    {
      name: 'chest',
      joint: names.chest,
      region: 'chest',
      side: null,
      parent: chestParent,
      shape: boxAlong(
        chestAt,
        neck,
        Math.max(shHalf - 0.02 * S, 0.14 * S),
        0.105 * S,
        [ribsAt ? 0.02 * S : 0, -0.01 * S],
        LEFT,
        0.05 * S,
      ),
      hit: { a: chestAt.clone(), b: neck.clone().addScaledVector(UP, -0.03 * S), r: 0.17 * S },
      limit: lim(neck.clone().sub(chestAt).normalize(), LEFT.clone(), tiltToward(UP, FWD, 5), {
        swing: [15, 10],
        twist: [-20, 20],
        margin: 6,
        friction: 1.6,
        torque: 240,
        damp: 7,
      }),
    },
    shouldersWide,
  );
  // The neck: 40 forward, 45 back, 30 to each side, 45 of turn, hardly any friction: it lolls.
  const neckP = add({
    name: 'neck',
    joint: names.neck,
    region: 'neck',
    side: null,
    parent: chest,
    shape: capsule(neck, head, 0.05 * S),
    hit: { a: neck.clone(), b: head.clone(), r: 0.065 * S },
    limit: lim(head.clone().sub(neck).normalize(), LEFT.clone(), tiltToward(UP, FWD, -2), {
      swing: [42, 30],
      twist: [-45, 45],
      margin: 12,
      friction: 0.15,
      torque: 45,
      damp: 3,
    }),
  });
  // The skull on the top of the neck: from the head joint to its top joint when the rig
  // has one (the character's own skull), else 0.05 to 0.12 m up at the body's scale.
  const skullTop = headTop ?? head.clone().addScaledVector(UP, 0.17 * S);
  const skullUp = skullTop.clone().sub(head);
  const skullLen = Math.max(0.1 * S, skullUp.length());
  skullUp.normalize();
  const skullA = head
    .clone()
    .addScaledVector(skullUp, skullLen * 0.3)
    .addScaledVector(FWD, 0.02 * S);
  const skullB = head
    .clone()
    .addScaledVector(skullUp, skullLen * 0.7)
    .addScaledVector(FWD, 0.01 * S);
  const skullR = Math.max(0.07 * S, skullLen * 0.56);
  add({
    name: 'head',
    joint: names.head,
    region: 'head',
    side: null,
    parent: neckP,
    shape: capsule(skullA, skullB, skullR),
    hit: {
      a: skullA.clone().addScaledVector(skullUp, -0.02 * S),
      b: skullB.clone(),
      r: skullR + 0.015 * S,
    },
    limit: lim(UP.clone(), LEFT.clone(), tiltToward(UP, FWD, -2), {
      swing: [22, 10],
      twist: [-35, 35],
      margin: 10,
      friction: 0.1,
      torque: 30,
      damp: 3,
    }),
  });

  for (const s of [0, 1] as const) {
    const side = s === 0 ? 'l' : 'r';
    const out = s === 0 ? LEFT.clone() : LEFT.clone().negate();
    // ---- the arm
    const sh = at(names.upperarm[s]);
    const el = at(names.forearm[s]);
    const wr = at(names.hand[s]);
    const upper = el.clone().sub(sh).normalize();
    const fore = wr.clone().sub(el).normalize();
    const midName = names.middleFinger?.[s];
    const midAt = midName !== undefined && have(midName) ? at(midName) : null;
    const handDir =
      midAt !== null && midAt.distanceTo(wr) > 0.02 * S
        ? midAt.clone().sub(wr).normalize()
        : fore.clone();
    const tip = wr.clone().addScaledVector(handDir, 0.1 * S);
    // The shoulder's range: a wide cone about a direction halfway between hanging and
    // forward-out level.
    const shoulderMid = new Vector3()
      .addScaledVector(UP, -0.55)
      .addScaledVector(FWD, 0.55)
      .addScaledVector(out, 0.45)
      .normalize();
    const ua = add(
      {
        name: `upperarm_${side}`,
        joint: names.upperarm[s],
        region: 'upperarm',
        side,
        parent: chest,
        shape: capsule(sh.clone().addScaledVector(upper, 0.03 * S), el, 0.048 * S),
        hit: { a: sh.clone(), b: el.clone(), r: 0.065 * S },
        limit: lim(
          upper.clone(),
          square(upper, FWD),
          new Quaternion().setFromUnitVectors(upper, shoulderMid),
          {
            swing: [80, 80],
            twist: [-70, 70],
            margin: 15,
            friction: 0.25,
            torque: 70,
            damp: 2.5,
          },
        ),
      },
      sh.distanceTo(el) / (USUAL.upperarm * H),
    );
    // The elbow: a hinge, the fold bringing the hand forward.
    const elbowAxis = hingeAxis(upper, FWD, 1);
    const fa = add(
      {
        name: `forearm_${side}`,
        joint: names.forearm[s],
        region: 'forearm',
        side,
        parent: ua,
        shape: capsule(el.clone().addScaledVector(fore, 0.02 * S), wr, 0.04 * S),
        hit: { a: el.clone(), b: wr.clone(), r: 0.055 * S },
        limit: lim(elbowAxis, square(elbowAxis, fore), new Quaternion(), {
          swing: [0, 0],
          twist: [-2, 140],
          margin: 8,
          friction: 0.15,
          torque: 45,
          damp: 2.5,
        }),
      },
      el.distanceTo(wr) / (USUAL.forearm * H),
    );
    // The wrist: 60 each way, 25 to each side, and the forearm's turn; hardly any
    // friction: a limp hand flops. A hand's width across: it never passes the floor in
    // one step.
    add({
      name: `hand_${side}`,
      joint: names.hand[s],
      region: 'hand',
      side,
      parent: fa,
      shape: capsule(
        wr.clone().addScaledVector(handDir, 0.035 * S),
        tip.clone().addScaledVector(handDir, -0.035 * S),
        0.035 * S,
      ),
      hit: { a: wr.clone(), b: tip.clone(), r: 0.05 * S },
      limit: lim(handDir.clone(), square(handDir, out), new Quaternion(), {
        swing: [60, 25],
        twist: [-35, 35],
        margin: 15,
        friction: 0.02,
        torque: 10,
        damp: 1.5,
      }),
      linearCast: true,
    });
    // ---- the leg
    const hp = at(names.thigh[s]);
    const kn = at(names.shin[s]);
    const an = at(names.foot[s]);
    const thighDir = kn.clone().sub(hp).normalize();
    const shinDir = an.clone().sub(kn).normalize();
    // The hip: 75 degrees either way of a direction 40 forward of the thigh's own (35
    // back to 115 forward), 40 out and in.
    const th = add(
      {
        name: `thigh_${side}`,
        joint: names.thigh[s],
        region: 'thigh',
        side,
        parent: hips,
        shape: capsule(
          hp.clone().addScaledVector(thighDir, 0.07 * S),
          kn.clone().addScaledVector(thighDir, -0.02 * S),
          0.07 * S,
        ),
        hit: { a: hp.clone(), b: kn.clone(), r: 0.09 * S },
        limit: lim(thighDir.clone(), square(thighDir, LEFT), tiltToward(thighDir, FWD, 40), {
          swing: [75, 40],
          twist: [-35, 35],
          margin: 10,
          friction: 0.4,
          torque: 220,
          damp: 2.5,
        }),
      },
      hp.distanceTo(kn) / (USUAL.thigh * H),
    );
    // The knee: a hinge, the fold taking the foot back; 125 degrees, the calf meeting
    // the back of the thigh softly after that.
    const kneeAxis = hingeAxis(thighDir, FWD, -1);
    const sh2 = add(
      {
        name: `shin_${side}`,
        joint: names.shin[s],
        region: 'shin',
        side,
        parent: th,
        shape: capsule(
          kn.clone().addScaledVector(shinDir, 0.04 * S),
          an.clone().addScaledVector(shinDir, -0.03 * S),
          0.052 * S,
        ),
        hit: { a: kn.clone(), b: an.clone(), r: 0.07 * S },
        limit: lim(kneeAxis, square(kneeAxis, shinDir), new Quaternion(), {
          swing: [0, 0],
          twist: [-2, 125],
          margin: 12,
          friction: 0.3,
          torque: 180,
          damp: 2.5,
        }),
      },
      kn.distanceTo(an) / (USUAL.shin * H),
    );
    // The foot: a box from the heel to past the ball, its sole on the floor at rest.
    const ballName = names.ball?.[s];
    const ball =
      ballName !== undefined && have(ballName)
        ? at(ballName)
        : an.clone().addScaledVector(FWD, 0.13 * S);
    const along = new Vector3(ball.x - an.x, 0, ball.z - an.z);
    if (along.lengthSq() < 1e-6) along.copy(FWD);
    along.normalize();
    const heel = new Vector3(an.x, floor, an.z).addScaledVector(along, -0.06 * S);
    const toe = new Vector3(ball.x, floor, ball.z).addScaledVector(along, 0.05 * S);
    const soleH = Math.max(0.05 * S, (an.y - floor) * 0.85);
    const fx = new Vector3().crossVectors(UP, along).normalize();
    const fquat = new Quaternion().setFromBasis(fx, UP, along);
    const fcentre = heel
      .clone()
      .add(toe)
      .multiplyScalar(0.5)
      .addScaledVector(UP, soleH / 2);
    const footDir = ball.clone().sub(an).normalize();
    // The ankle: 20 up, 50 down (the middle 15 toward pointing), 25 in and out; hardly
    // any friction: a limp foot drops.
    add({
      name: `foot_${side}`,
      joint: names.foot[s],
      region: 'foot',
      side,
      parent: sh2,
      shape: {
        kind: 'box',
        centre: [fcentre.x, fcentre.y, fcentre.z],
        half: [0.045 * S, soleH / 2, heel.distanceTo(toe) / 2],
        rotation: [fquat.x, fquat.y, fquat.z, fquat.w],
        round: 0.02 * S,
      },
      hit: {
        a: new Vector3(an.x, floor + 0.04 * S, an.z).addScaledVector(along, -0.04 * S),
        b: new Vector3(ball.x, floor + 0.03 * S, ball.z),
        r: 0.055 * S,
      },
      limit: lim(footDir, square(footDir, LEFT), tiltToward(footDir, DOWN, 15), {
        swing: [35, 25],
        twist: [-15, 15],
        margin: 10,
        friction: 0.06,
        torque: 60,
        damp: 1.5,
      }),
      linearCast: true,
    });
  }
  // The head and the neck's parts too are thin against the floor: continuous collision.
  for (const p of parts) if (p.region === 'head') p.linearCast = true;
  // The masses: each part's share, by how heavy this rig's proportions make it, brought
  // back to the body's mass.
  const raw = parts.map((p, k) => p.mass * heft[k]);
  const sum = raw.reduce((a, b) => a + b, 0);
  parts.forEach((p, k) => {
    p.mass = (raw[k] * massAll) / sum;
  });
  const byJoint = new Map<string, number>();
  parts.forEach((p, k) => byJoint.set(p.joint, k));
  return { parts, scale, mass: massAll, floorY: floor, byJoint };
}

/**
 * Clamp.
 *
 * @param x The number.
 * @param lo The floor.
 * @param hi The ceiling.
 * @returns The number, clamped.
 */
function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

/**
 * The rig joints each part carries, parents first: the part's own joint and every joint
 * under it down to the next part's.
 *
 * @param rig The rig root.
 * @param plan The plan.
 * @returns The part each bone rides, by bone name (-1: above the hips, the rig's root).
 */
export function partOfJoints(rig: Object3D, plan: RagdollPlan): Map<string, number> {
  const owner = new Map<string, number>();
  const visit = (node: Object3D, above: number): void => {
    const k = plan.byJoint.get(node.name) ?? above;
    owner.set(node.name, k);
    for (const child of node.children) visit(child, k);
  };
  for (const child of rig.children) visit(child, -1);
  return owner;
}

/**
 * The plan's parts in the world's frame: the rest poses and shapes carried through the
 * rig's world matrix (a rigid move; a scaled rig is not supported and reads as 1).
 *
 * @param plan The plan, in the rig's frame.
 * @param rigWorld The rig's world matrix.
 * @returns The parts, world space, for `createRagdoll`.
 */
export function partsInWorld(plan: RagdollPlan, rigWorld: Matrix4): RagdollPart[] {
  const q = new Quaternion();
  const m = rigWorld.elements;
  const determinant = rigWorld.determinantAffine();
  if (determinant !== 0) {
    const x = new Vector3(m[0], m[1], m[2]).normalize();
    const y = new Vector3(m[4], m[5], m[6]).normalize();
    const z = new Vector3(m[8], m[9], m[10]).normalize();
    if (determinant < 0) x.negate();
    q.setFromBasis(x, y, z);
  }
  return partsInFrame(plan, new Vector3(m[12], m[13], m[14]), q);
}

/**
 * Carry a plan's parts from rig space into a rigid world frame.
 *
 * @param plan The plan in rig space.
 * @param p The frame's origin.
 * @param q The frame's rotation.
 * @returns The world-space parts for the physics body.
 */
export function partsInFrame(plan: RagdollPlan, p: Vector3Like, q: Quaternion): RagdollPart[] {
  const point = (v: readonly [number, number, number]): [number, number, number] => {
    const w = new Vector3(v[0], v[1], v[2]).applyQuaternion(q).add(p);
    return [w.x, w.y, w.z];
  };
  const dir = (v: readonly [number, number, number]): [number, number, number] => {
    const w = new Vector3(v[0], v[1], v[2]).applyQuaternion(q);
    return [w.x, w.y, w.z];
  };
  const turn = (r: readonly [number, number, number, number]): [number, number, number, number] => {
    const w = q.clone().multiply(new Quaternion(r[0], r[1], r[2], r[3]));
    return [w.x, w.y, w.z, w.w];
  };
  // A limit's centre turns rig-space axes; in the world it turns world axes: q r q^-1.
  const conjugate = (
    r: readonly [number, number, number, number],
  ): [number, number, number, number] => {
    const w = q
      .clone()
      .multiply(new Quaternion(r[0], r[1], r[2], r[3]))
      .multiply(q.clone().invert());
    return [w.x, w.y, w.z, w.w];
  };
  return plan.parts.map((part) => ({
    name: part.name,
    parent: part.parent,
    mass: part.mass,
    shape:
      part.shape.kind === 'capsule'
        ? {
            kind: 'capsule',
            a: point(part.shape.a),
            b: point(part.shape.b),
            radius: part.shape.radius,
          }
        : {
            kind: 'box',
            centre: point(part.shape.centre),
            half: [part.shape.half[0], part.shape.half[1], part.shape.half[2]],
            rotation: turn(part.shape.rotation),
            round: part.shape.round,
          },
    restPosition: point(part.restPosition),
    restRotation: turn(part.restRotation),
    limit:
      part.limit === null
        ? null
        : {
            ...part.limit,
            twist: dir(part.limit.twist),
            plane: dir(part.limit.plane),
            centre: conjugate(part.limit.centre),
          },
    ...(part.linearCast === true ? { linearCast: true } : {}),
    ...(part.friction !== undefined ? { friction: part.friction } : {}),
    ...(part.noCollide !== undefined ? { noCollide: part.noCollide } : {}),
  }));
}
