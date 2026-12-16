/**
 * Riders' bodies on a room's authority, with no three.js: a thrown rider's body is the physics' own ragdoll,
 * built from the character's exported skeleton by the page's own plan, launched as the page launches it (every
 * part moving as the machine moved at that point), let go as the page lets a fallen body go (its tone fading,
 * the knees folding), struck as the page lands a blow on a body that is down, and brought up where it lies. The
 * rider's entity follows the hips while the body is down; the parts' poses are there for whoever draws them.
 */
import type { PhysicsWorld, Ragdoll } from '@gameable/physics-jolt';
import { Quaternion, Vector3 } from '@gameable/physics-jolt/ragdoll-math';

import { driveFall, fallTone, hasFallen, startFall, TONE, type FallTone } from '../ragdoll/fall';
import {
  capsulesNow,
  nearestPart,
  pickPart,
  planHit,
  type BlowKind,
  type BlowSize,
  type HitCapsule,
} from '../ragdoll/hits';
import {
  partsInFrame,
  ragdollPlanOfJoints,
  SOMA_RAGDOLL_JOINTS,
  type RagdollPlan,
  type RestJoint,
} from '../ragdoll/parts';
import type { SeatedMoveAsk, SeatedMoveSaid, SeatedMoveTimer } from './seatedMoves';

type Triple = readonly [number, number, number];
type Quadruple = readonly [number, number, number, number];

/** The page's layers for a ragdoll: its own, and what it runs into (the loose things, the ground, the characters, other ragdolls). */
export const RIDER_BODY_LAYER = 1 << 8;
export const RIDER_BODY_MASK = (1 << 0) | (1 << 1) | (1 << 5) | (1 << 8);

/** Where a rider's frame is: the page's seated frame (the machine's base, turned as the seat is), or where it stands. */
export interface RiderFrame {
  readonly position: Triple;
  readonly rotation: Quadruple;
}

/** How a thrown rider leaves its seat: as what it rode moved (the page's `eject`). */
export interface RiderMotion {
  readonly linear: Triple;
  readonly angular?: Triple;
  /** What `angular` turns about, world; the hips when left out. */
  readonly centre?: Triple;
}

/** A blow on a thrown body (the page's `hit`): the newton-seconds, or the page's named sizes. */
export type RiderBlow = number | 'small' | 'big' | 'shot' | 'big-shot';

/**
 * So many numbers, or null.
 *
 * @param v The value.
 * @param n How many.
 * @returns The numbers, or null.
 */
function numbers(v: unknown, n: number): number[] | null {
  if (!Array.isArray(v) || v.length !== n) return null;
  const out: number[] = [];
  for (const x of v as unknown[]) {
    if (typeof x !== 'number') return null;
    out.push(x);
  }
  return out;
}

/**
 * An exported character's `skeleton.json` as the rest joints the ragdoll plan reads: every joint's rest place
 * and turn in the character's frame (the file carries them), and the floor under it.
 *
 * @param skeleton The parsed file.
 * @returns The joints by name, and the floor's height.
 * @throws {Error} When the file is not an aosrig-v2 skeleton with rest poses.
 *
 * @example
 * ```ts
 * import { somaRestJoints } from 'gameable/characters/server';
 *
 * const { joints, floorY } = somaRestJoints(JSON.parse(text));
 * console.log(joints.get('Hips')?.position.y, floorY);
 * ```
 */
export function somaRestJoints(skeleton: unknown): {
  joints: Map<string, RestJoint<Vector3, Quaternion>>;
  floorY: number;
} {
  const d = skeleton as {
    format?: unknown;
    floor_y?: unknown;
    joints?: unknown;
  } | null;
  if (d === null || typeof d !== 'object' || d.format !== 'aosrig-v2' || !Array.isArray(d.joints)) {
    throw new Error('somaRestJoints: not an aosrig-v2 skeleton');
  }
  const joints = new Map<string, RestJoint<Vector3, Quaternion>>();
  for (const [i, raw] of (d.joints as unknown[]).entries()) {
    const j = raw as {
      name?: unknown;
      rest_world_position?: unknown;
      rest_world_rotation_xyzw?: unknown;
    };
    const p = numbers(j.rest_world_position, 3);
    const q = numbers(j.rest_world_rotation_xyzw, 4);
    if (typeof j.name !== 'string' || p === null || q === null) {
      throw new Error(`somaRestJoints: joint ${String(i)} has no rest pose`);
    }
    if (!joints.has(j.name)) {
      joints.set(j.name, {
        position: new Vector3(p[0], p[1], p[2]),
        rotation: new Quaternion(q[0], q[1], q[2], q[3]),
      });
    }
  }
  const floorY = typeof d.floor_y === 'number' && Number.isFinite(d.floor_y) ? d.floor_y : 0;
  return { joints, floorY };
}

/**
 * The ragdoll plan of an exported character, as the page builds it off the rig at rest.
 *
 * @param skeleton The parsed `skeleton.json`.
 * @param drawn How much larger the character is drawn than its skeleton says. Default 1.
 * @returns The plan, or null for a skeleton without the joints a body needs.
 */
export function riderPlanOf(skeleton: unknown, drawn = 1): RagdollPlan | null {
  const { joints, floorY } = somaRestJoints(skeleton);
  return ragdollPlanOfJoints(joints, SOMA_RAGDOLL_JOINTS, floorY, drawn);
}

export interface RiderBodiesOptions {
  readonly physics: Pick<PhysicsWorld, 'createRagdoll'>;
  /** The ragdolls' layer and what they run into. Default the page's. */
  readonly layer?: number;
  readonly mask?: number;
  /** The simulation's step, seconds; the fall's clock counts them. Default 1/60. */
  readonly stepSeconds?: number;
}

/** What is written of a thrown rider each step: its entity on its hips. */
export type ThrownWrite = (
  entity: number,
  x: number,
  y: number,
  z: number,
  qx: number,
  qy: number,
  qz: number,
  qw: number,
) => void;

/** The riders' bodies on the authority. */
export interface RiderBodies {
  /**
   * Throw a rider off: its body built from its plan where its frame is, let go moving as what it rode moved.
   *
   * @param entity The rider's entity.
   * @param frame Where its frame is (its seat's).
   * @param plan Its ragdoll plan.
   * @param motion How it leaves.
   * @returns False when it already has a body.
   */
  eject(entity: number, frame: RiderFrame, plan: RagdollPlan, motion: RiderMotion): boolean;
  /**
   * A blow on a thrown body, as the page lands one on a body that is down: the part nearest the point (or the
   * first part along the blow's way) is pushed, by the page's own plan of a hit.
   *
   * @param entity The rider's entity.
   * @param at Where the blow lands, world.
   * @param direction The way it goes.
   * @param strength Newton-seconds, or the page's sizes.
   * @returns False for an entity with no body, or a blow that meets no part.
   */
  hit(entity: number, at: Triple, direction: Triple, strength: RiderBlow): boolean;
  /**
   * Bring a rider up where its body lies: the body goes, its frame stands at the hips with the body's own facing.
   *
   * @param entity The rider's entity.
   * @returns Where it stands, or null for an entity with no body.
   */
  recover(entity: number): RiderFrame | null;
  /** Whether an entity has a thrown body. */
  has(entity: number): boolean;
  /**
   * After each physics step: the bodies' poses read, the fall's tone driven, and the ones that came to rest said.
   *
   * @param say Told each body that fell this step.
   */
  step(say: (entity: number) => void): void;
  /** Each thrown rider's entity where its hips are now. */
  thrown(write: ThrownWrite): void;
  /** A thrown body's parts, 7 floats a part (world), or null. */
  poses(entity: number): Float32Array | null;
  /** Every body out of the world. */
  dispose(): void;
}

interface Body {
  readonly ragdoll: Ragdoll;
  readonly plan: RagdollPlan;
  readonly poses: Float32Array;
  readonly restQ: Quaternion[];
  readonly capsules: HitCapsule[];
  tone: FallTone | null;
  /** Seconds since it was thrown. */
  t: number;
  fell: boolean;
}

/**
 * Make the riders' bodies on a physics world.
 *
 * @param options The physics, the layers.
 * @returns The bodies.
 */
export function createRiderBodies(options: RiderBodiesOptions): RiderBodies {
  const { physics } = options;
  const layer = options.layer ?? RIDER_BODY_LAYER;
  const mask = options.mask ?? RIDER_BODY_MASK;
  const step = options.stepSeconds ?? 1 / 60;
  const bodies = new Map<number, Body>();
  const target = new Quaternion();
  const targetArray: [number, number, number, number] = [0, 0, 0, 1];
  const at = new Vector3();
  const dir = new Vector3();
  const feet = new Vector3();
  const scratch = new Vector3();
  return {
    eject(entity, frame, plan, motion) {
      if (bodies.has(entity)) return false;
      const parts = partsInFrame(
        plan,
        new Vector3(frame.position[0], frame.position[1], frame.position[2]),
        new Quaternion(frame.rotation[0], frame.rotation[1], frame.rotation[2], frame.rotation[3]),
      );
      const ragdoll = physics.createRagdoll({ ownerEntity: entity, parts, layer, mask });
      const n = parts.length;
      const poses = new Float32Array(n * 7);
      const velocities = new Float32Array(n * 6);
      const restQ: Quaternion[] = [];
      for (let k = 0; k < n; k += 1) {
        const p = parts[k];
        poses.set(p.restPosition, k * 7);
        poses.set(p.restRotation, k * 7 + 3);
        restQ.push(new Quaternion(...p.restRotation));
      }
      // As the page launches: each part moves as the thing it rode moved at that point (v + w x r).
      const [vx, vy, vz] = motion.linear;
      const [wx, wy, wz] = motion.angular ?? [0, 0, 0];
      const cx = motion.centre?.[0] ?? poses[0];
      const cy = motion.centre?.[1] ?? poses[1];
      const cz = motion.centre?.[2] ?? poses[2];
      for (let k = 0; k < n; k += 1) {
        const o = k * 7;
        const rx = poses[o] - cx;
        const ry = poses[o + 1] - cy;
        const rz = poses[o + 2] - cz;
        velocities[k * 6] = vx + (wy * rz - wz * ry);
        velocities[k * 6 + 1] = vy + (wz * rx - wx * rz);
        velocities[k * 6 + 2] = vz + (wx * ry - wy * rx);
        velocities[k * 6 + 3] = wx;
        velocities[k * 6 + 4] = wy;
        velocities[k * 6 + 5] = wz;
      }
      startFall(ragdoll, plan.parts, poses, velocities);
      bodies.set(entity, {
        ragdoll,
        plan,
        poses,
        restQ,
        capsules: plan.parts.map(() => ({ a: new Vector3(), b: new Vector3(), r: 0 })),
        tone: fallTone(plan.parts, poses, restQ, TONE.fall),
        t: 0,
        fell: false,
      });
      return true;
    },
    hit(entity, point, direction, strength) {
      const body = bodies.get(entity);
      if (body === undefined) return false;
      const { plan, poses, ragdoll } = body;
      at.set(point[0], point[1], point[2]);
      dir.set(direction[0], direction[1], direction[2]);
      if (dir.lengthSq() < 1e-12) dir.set(0, 0, -1);
      dir.normalize();
      for (let k = 0; k < plan.parts.length; k += 1) ragdoll.readPose(k, poses, k * 7);
      capsulesNow(plan.parts, poses, body.capsules);
      let got = nearestPart(at, body.capsules);
      if (got === null) {
        const from = at.clone().addScaledVector(dir, -0.4);
        got = pickPart(from, dir, body.capsules, 1.2);
      }
      if (got === null) return false;
      const part = got.part;
      const P = plan.parts[part];
      // The shoulder: the top third of an upper arm.
      let nearShoulder = false;
      if (P.region === 'upperarm') {
        const c = body.capsules[part];
        const ab = c.b.clone().sub(c.a);
        nearShoulder = got.point.clone().sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq()) < 0.35;
      }
      feet.set(0, 0, 0);
      let footCount = 0;
      for (let k = 0; k < plan.parts.length; k += 1) {
        if (plan.parts[k].region !== 'foot') continue;
        feet.x += poses[k * 7];
        feet.y += poses[k * 7 + 1];
        feet.z += poses[k * 7 + 2];
        footCount += 1;
      }
      if (footCount > 0) feet.multiplyScalar(1 / footCount);
      const nearest = (k: number, p: Vector3): Vector3 => {
        const c = body.capsules[k];
        const ab = c.b.clone().sub(c.a);
        const u = Math.min(
          1,
          Math.max(0, scratch.copy(p).sub(c.a).dot(ab) / Math.max(1e-9, ab.lengthSq())),
        );
        return c.a.clone().addScaledVector(ab, u);
      };
      let kind: BlowKind = 'punch';
      let size: BlowSize = 'small';
      let newtonSeconds = 40;
      if (typeof strength === 'number') {
        kind = 'push';
        newtonSeconds = strength;
      } else if (strength === 'shot' || strength === 'big-shot') {
        kind = 'shot';
        size = strength === 'big-shot' ? 'big' : 'small';
      } else size = strength;
      const hit = planHit(
        plan,
        kind,
        size,
        part,
        got.point,
        dir,
        feet,
        nearest,
        nearShoulder,
        newtonSeconds,
      );
      // Lying down (or on its way): the blow only moves the body where it is.
      for (const p of hit.pushes) {
        ragdoll.impulse(p.part, [p.impulse.x, p.impulse.y, p.impulse.z], [p.at.x, p.at.y, p.at.z]);
      }
      return true;
    },
    recover(entity) {
      const body = bodies.get(entity);
      if (body === undefined) return null;
      const { plan, poses, ragdoll } = body;
      for (let k = 0; k < plan.parts.length; k += 1) ragdoll.readPose(k, poses, k * 7);
      // Its frame: under the hips, at the lowest part's height, facing as the hips face along the floor.
      let floor = Infinity;
      for (let k = 0; k < plan.parts.length; k += 1) floor = Math.min(floor, poses[k * 7 + 1]);
      const q = new Quaternion(poses[3], poses[4], poses[5], poses[6]);
      const forward = new Vector3(0, 0, 1).applyQuaternion(q);
      forward.y = 0;
      const yaw = forward.lengthSq() > 1e-9 ? Math.atan2(forward.x, forward.z) : 0;
      ragdoll.dispose();
      bodies.delete(entity);
      return {
        position: [poses[0], Number.isFinite(floor) ? floor : poses[1], poses[2]],
        rotation: [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)],
      };
    },
    has(entity) {
      return bodies.has(entity);
    },
    step(say) {
      for (const [entity, body] of bodies) {
        body.t += step;
        if (body.tone !== null) {
          const over = driveFall(
            body.ragdoll,
            body.plan.parts,
            body.tone,
            body.t,
            target,
            targetArray,
          );
          if (over) body.tone = null;
        }
        for (let k = 0; k < body.plan.parts.length; k += 1) {
          body.ragdoll.readPose(k, body.poses, k * 7);
        }
        if (!body.fell && hasFallen(body.ragdoll, body.t)) {
          body.fell = true;
          say(entity);
        }
      }
    },
    thrown(write) {
      for (const [entity, body] of bodies) {
        const p = body.poses;
        write(entity, p[0], p[1], p[2], p[3], p[4], p[5], p[6]);
      }
    },
    poses(entity) {
      return bodies.get(entity)?.poses ?? null;
    },
    dispose() {
      for (const body of bodies.values()) body.ragdoll.dispose();
      bodies.clear();
    },
  };
}

/** What a rider's seat answers of a rider: the thing it sits on, where its frame is, and letting it off. */
export interface RiderSeats {
  /** The thing the entity sits on, or -1. */
  seatOf(entity: number): number;
  /**
   * Where the rider's frame is now, 7 floats (position, turn).
   *
   * @returns False when it sits on nothing.
   */
  seatFrame(entity: number, out: Float32Array): boolean;
  /** Take whoever sits on the thing off (entity 0). */
  ride(thing: number, entity: number): boolean;
}

/** What the server adapter asks of the riders (the `eject-character`, `hit-character` and `recover-character` commands). */
export interface RiderDoor {
  /**
   * @param bundle The rider's character (its asset id), as the server knows it; undefined for an entity with none.
   */
  eject(
    entity: number,
    linear: Triple,
    angular: Triple,
    centre: Triple | null,
    bundle: number | undefined,
  ): boolean;
  hit(entity: number, at: Triple, direction: Triple, strength: RiderBlow): boolean;
  recover(entity: number): RiderFrame | null;
  /**
   * After each physics step: the bodies stepped, each thrown rider's entity written where its hips are, and the
   * ones that fell said.
   */
  thrown(write: ThrownWrite, say: (entity: number, name: 'fell') => void): void;
  /**
   * A move from the seat (`seated-move`): its moments on the clock the riding set states.
   *
   * @returns False (and `failed` said) for a rider on no seat or a move the set has not.
   */
  seatedMove(entity: number, ask: SeatedMoveAsk): boolean;
  /** A move stopped (`stop-seated-move`). */
  stopSeatedMove(entity: number): boolean;
  /** Where a move is aimed now (`seated-target`); null takes the target away. */
  seatedTarget(entity: number, target: readonly [number, number, number] | null): void;
  /** After each step: the moves' moments, as the page's seated layer says them. */
  moves(say: (entity: number, said: SeatedMoveSaid) => void): void;
}

export interface RiderDoorOptions {
  readonly bodies: RiderBodies;
  readonly seats: RiderSeats;
  /** A rider's ragdoll plan (its character's, by its bundle), or null for one with no body. */
  readonly planOf: (entity: number, bundle: number | undefined) => RagdollPlan | null;
  /** The moves from the seat; without it every `seated-move` fails as `not-available`. */
  readonly moves?: SeatedMoveTimer;
}

/**
 * The riders' door for a room: a rider thrown off leaves its seat where the seat has it, on its own plan;
 * a blow lands on its body; brought up, it stands where it lies.
 *
 * @param options The bodies, the seats and the plans.
 * @returns The door.
 */
export function createRiderDoor(options: RiderDoorOptions): RiderDoor {
  const { bodies, seats, planOf } = options;
  const moves = options.moves ?? null;
  const frame = new Float32Array(7);
  const unavailable: { entity: number; move: string }[] = [];
  return {
    eject(entity, linear, angular, centre, bundle) {
      const thing = seats.seatOf(entity);
      if (thing < 0 || !seats.seatFrame(entity, frame)) return false;
      const plan = planOf(entity, bundle);
      if (plan === null) return false;
      moves?.unseated(entity);
      seats.ride(thing, 0);
      return bodies.eject(
        entity,
        {
          position: [frame[0], frame[1], frame[2]],
          rotation: [frame[3], frame[4], frame[5], frame[6]],
        },
        plan,
        { linear, angular, ...(centre === null ? {} : { centre }) },
      );
    },
    hit(entity, at, direction, strength) {
      return bodies.hit(entity, at, direction, strength);
    },
    recover(entity) {
      return bodies.recover(entity);
    },
    thrown(write, say) {
      bodies.step((entity) => {
        say(entity, 'fell');
      });
      bodies.thrown(write);
    },
    seatedMove(entity, ask) {
      if (moves === null) {
        unavailable.push({ entity, move: ask.move });
        return false;
      }
      return moves.play(entity, ask);
    },
    stopSeatedMove(entity) {
      return moves?.stop(entity) ?? false;
    },
    seatedTarget(entity, target) {
      moves?.target(entity, target);
    },
    moves(say) {
      for (const { entity, move } of unavailable.splice(0)) {
        say(entity, {
          kind: 'failed',
          name: move,
          reason: 'not-available',
          limb: -1,
          point: [0, 0, 0],
          velocity: [0, 0, 0],
          facing: 0,
          amount: 0,
        });
      }
      moves?.step(say);
    },
  };
}
