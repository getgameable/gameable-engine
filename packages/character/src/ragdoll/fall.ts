/**
 * A body's fall on the physics, with no three.js: what the page's ragdoll controller does to the parts when a
 * character goes down (every part let go to gravity, the joints' tone fading as the body tumbles, the knees and
 * the hips folding over the first moments) and when it says the body fell. The controller on the page and a
 * rider's body on a room's authority run the same rules from here.
 */
import type { Ragdoll } from '@gameable/physics-jolt';
import { Quaternion, Vector3, type QuaternionLike } from '@gameable/physics-jolt/ragdoll-math';

import type { PlanPart, RagdollRegion } from './parts';

/** A joint group's tone while the body is down: held so strongly, fading from `from` to `to` seconds. */
export interface ToneFade {
  hold: number;
  from: number;
  to: number;
}

/** The joint groups a tone fades by. */
export type ToneGroup = 'arms' | 'legs' | 'trunk' | 'neck';

/** One kind of fall's tone: each group's fade, and how far the knees and the hips fold, degrees. */
export type ToneKind = Record<ToneGroup, ToneFade> & { knee: number; hip: number };

/**
 * The tone a body lets go of as it falls (`fall`: thrown or tripped), as it is knocked down (`knockdown`: a blow
 * took its feet), and how stiffly each group holds (`stiff`).
 */
export const TONE: {
  fall: ToneKind;
  knockdown: ToneKind;
  stiff: Record<ToneGroup, number>;
} = {
  fall: {
    arms: { hold: 0.3, from: 0, to: 0.18 },
    legs: { hold: 1, from: 0.05, to: 0.8 },
    trunk: { hold: 0.8, from: 0.3, to: 0.75 },
    neck: { hold: 0.5, from: 0.15, to: 0.6 },
    knee: 85,
    hip: 65,
  },
  knockdown: {
    arms: { hold: 0, from: 0, to: 0 },
    legs: { hold: 0.6, from: 0, to: 0.25 },
    trunk: { hold: 0.35, from: 0.05, to: 0.3 },
    neck: { hold: 0, from: 0, to: 0 },
    knee: 80,
    hip: 0,
  },
  // The legs' fold works against the whole body's weight, not the weight hanging from a knee.
  stiff: { arms: 4, legs: 20, trunk: 4, neck: 4 },
};

/** How long the knees and the hips take to fold, seconds. */
export const FOLD_S = 0.35;

/** A fallen body is on the floor by this long at the latest, seconds, even while the physics still has it moving. */
export const FELL_LATEST_S = 3;

/** Which tone group a region belongs to; the hips none. */
export const GROUP: Partial<Record<RagdollRegion, ToneGroup>> = {
  upperarm: 'arms',
  forearm: 'arms',
  hand: 'arms',
  thigh: 'legs',
  shin: 'legs',
  foot: 'legs',
  belly: 'trunk',
  ribs: 'trunk',
  chest: 'trunk',
  neck: 'neck',
  head: 'neck',
};

const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);

/**
 * A fade's strength at a time.
 *
 * @param f The fade.
 * @param t Seconds since the fall began.
 * @returns The hold, fading to nothing between `from` and `to`.
 */
export function toneAt(f: ToneFade, t: number): number {
  if (f.hold <= 0) return 0;
  if (t <= f.from) return f.hold;
  if (t >= f.to) return 0;
  const u = (t - f.from) / (f.to - f.from);
  return f.hold * (1 - u * u * (3 - 2 * u));
}

/** The tone a falling body lets go of: every joint's hold (its pose as it fell), its fold, and the fades. */
export interface FallTone {
  readonly holds: readonly (Quaternion | null)[];
  readonly folds: readonly (Quaternion | null)[];
  readonly fades: Record<ToneGroup, ToneFade>;
  /** When the last fade is over, seconds. */
  readonly until: number;
}

/**
 * Let a body go: every part the physics' own under gravity, placed at `poses` moving at `velocities`, its joints'
 * drives off, their friction the plan's and a little damping.
 *
 * @param ragdoll The body.
 * @param parts The plan's parts.
 * @param poses 7 floats a part, world.
 * @param velocities 6 floats a part.
 */
export function startFall(
  ragdoll: Ragdoll,
  parts: readonly PlanPart[],
  poses: Float32Array,
  velocities: Float32Array,
): void {
  const n = parts.length;
  for (let k = 0; k < n; k += 1) {
    ragdoll.kinematic(k, false);
    ragdoll.gravity(k, 1);
  }
  ragdoll.place(poses, velocities);
  for (let k = 0; k < n; k += 1) {
    ragdoll.drive(k, null, 0);
    ragdoll.tone(k, parts[k].limit?.friction ?? 0);
    ragdoll.damping(k, 0.05);
  }
}

/**
 * The tone a body lets go of as it goes down: every joint holds the pose it is in now, the knees (and, in a fall,
 * the hips) folding; a knock-out's hips stay.
 *
 * @param parts The plan's parts.
 * @param poses 7 floats a part, world: the parts as the body goes down.
 * @param restQ Each part's rest turn in the world, as the body was built.
 * @param kind `TONE.fall` or `TONE.knockdown`.
 * @returns The tone, to drive each step with {@link driveFall}.
 */
export function fallTone(
  parts: readonly PlanPart[],
  poses: Float32Array,
  restQ: readonly QuaternionLike[],
  kind: ToneKind,
): FallTone {
  const quat = parts.map(
    (_, k) =>
      new Quaternion(poses[k * 7 + 3], poses[k * 7 + 4], poses[k * 7 + 5], poses[k * 7 + 6]),
  );
  const lateral = X.clone().applyQuaternion(
    quat[0].clone().multiply(new Quaternion().copy(restQ[0]).invert()),
  );
  const holds = parts.map((p, k) =>
    p.parent < 0 ? null : quat[p.parent].clone().invert().multiply(quat[k]),
  );
  const folds = parts.map((p, k) => {
    if (p.parent < 0) return null;
    let turned = quat[k];
    if (p.region === 'shin' && p.limit && kind.knee) {
      // The knee's hinge, as the shin carries it (the limit's twist axis, rig space at
      // rest, through the rig's turn, then from the rest joint to the joint now).
      const axis = new Vector3(...p.limit.twist)
        .applyQuaternion(new Quaternion().copy(restQ[k]).invert())
        .applyQuaternion(quat[k]);
      turned = new Quaternion().setFromAxisAngle(axis, kind.knee * DEG).multiply(quat[k]);
    } else if (p.region === 'thigh' && kind.hip) {
      turned = new Quaternion()
        .setFromAxisAngle(lateral.clone().negate(), kind.hip * DEG)
        .multiply(quat[k]);
    }
    return quat[p.parent].clone().invert().multiply(turned);
  });
  const fades = { arms: kind.arms, legs: kind.legs, trunk: kind.trunk, neck: kind.neck };
  return {
    holds,
    folds,
    fades,
    until: Math.max(...Object.values(fades).map((f) => (f.hold > 0 ? f.to : 0))),
  };
}

/**
 * One step of a body down: the tone fading, the knees and the hips folding over the first {@link FOLD_S}.
 *
 * @param ragdoll The body.
 * @param parts The plan's parts.
 * @param tone Its tone.
 * @param t Seconds since the fall began.
 * @param target Scratch for a joint's target.
 * @param targetArray Scratch for the target as the physics takes it.
 * @returns True once every fade is over (the tone is spent; nothing more to drive).
 */
export function driveFall(
  ragdoll: Ragdoll,
  parts: readonly PlanPart[],
  tone: FallTone,
  t: number,
  target: Quaternion,
  targetArray: [number, number, number, number],
): boolean {
  const over = t > tone.until;
  for (let k = 1; k < parts.length; k += 1) {
    const g = GROUP[parts[k].region];
    const e = over || !g ? 0 : toneAt(tone.fades[g], t);
    // The knees (and hips) fold over the first FOLD_S, from the pose they were in: they
    // give, they do not snap.
    const u = Math.min(1, t / FOLD_S);
    const hold = tone.holds[k];
    const fold = tone.folds[k];
    if (e > 0 && hold && fold) {
      target.copy(hold).slerp(fold, u * u * (3 - 2 * u));
      targetArray[0] = target.x;
      targetArray[1] = target.y;
      targetArray[2] = target.z;
      targetArray[3] = target.w;
      ragdoll.drive(k, targetArray, e, g ? TONE.stiff[g] : 4);
    } else ragdoll.drive(k, null, 0);
  }
  return over;
}

/**
 * Whether a body down this long is on the floor: half a second in and at rest, or three seconds whatever the
 * physics still shows.
 *
 * @param ragdoll The body.
 * @param t Seconds since the fall began.
 * @returns True when it fell.
 */
export function hasFallen(ragdoll: Ragdoll, t: number): boolean {
  return t > 0.5 && (!ragdoll.awake || t > FELL_LATEST_S);
}
