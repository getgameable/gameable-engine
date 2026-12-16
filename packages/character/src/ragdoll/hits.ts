/**
 * A blow, as forces: which part was hit and where, the pushes the physics is given, and
 * what the body does about it. Pure (`hits.test.ts`). The studio's rules
 * (`webapp/src/viewer/ragdoll/hits.ts`): react to a punch or a shot with a small or a big
 * reaction, different depending on where the body was hit (real force hitting the ragdoll).
 *
 * REAL FORCE. A blow is an IMPULSE, newton-seconds, put on the rigid body of the part that
 * was hit AT THE POINT given, along the direction given (a punch a little levelled, so a
 * blow from above does not drive the character into the floor). The physics then does what
 * physics does: a push off the part's middle turns it as well as moving it, the joints carry
 * it on to the rest of the body in proportion to the masses, a light head snaps where a
 * heavy chest only rocks. Nothing is keyframed.
 *
 *   punch   a broad push: two thirds on the part hit, at the point; a third on the part it
 *           hangs from (a head punch carries into the neck, a belly punch into the hips).
 *           Small 14 N s, big 22 N s: a real punch lands 10 to 30 N s; big is a knock-out
 *           blow.
 *   shot    a sharp push, all on the part hit at the point, harder: small 30 N s, big
 *           70 N s (a game's shot, not a bullet's), and a FLINCH: for a third of a second
 *           the body curls in on itself, head down, shoulders forward.
 *   push    a shove on the part hit, levelled, at a strength the game gives in
 *           newton-seconds (a shove of 40 N s staggers; 120 floors).
 *
 * WHAT THE BODY DOES ABOUT IT, by where the blow landed (`region`):
 *   - the muscles round the hit give for a moment (`give`: how much of each joint's
 *     strength is left, the part hit least) and come back over half a second;
 *   - a belly punch folds the body forward; a chest punch rocks it back and the arms fly; a
 *     head punch snaps the head and the body sways back from the ankles (`lean`);
 *   - SMALL: the character takes it and recovers, back into what it was doing over about
 *     a second. BIG to the head, the neck, the body or the legs: it goes DOWN, limp, and
 *     stays down until `recover`. A big blow to an arm or a foot swings the limb hard but
 *     does not floor the character.
 */
import { Quaternion, Vector3 } from '@gameable/physics-jolt/ragdoll-math';

import type { PlanPart, RagdollPlan, RagdollRegion } from './parts';

/** What kind of blow. */
export type BlowKind = 'punch' | 'shot' | 'push';

/** How hard. */
export type BlowSize = 'small' | 'big';

/** Newton-seconds of a punch and a shot. */
export const BLOW_NS: Record<'punch' | 'shot', Record<BlowSize, number>> = {
  punch: { small: 14, big: 22 },
  shot: { small: 30, big: 70 },
};

/** A push this strong or more floors the character, newton-seconds. */
export const PUSH_DOWN_NS = 90;

/** Seconds the muscles round the hit take to come back. */
export const GIVE_BACK_S = 0.5;

/** One push on one part. */
export interface Push {
  part: number;
  /** Newton-seconds, world. */
  impulse: Vector3;
  /** World point. */
  at: Vector3;
}

/** The flinch a shot brings: how far the body curls in, radians, and for how long. */
export interface Flinch {
  spine: number;
  neck: number;
  head: number;
  arms: number;
  /** Seconds it lasts (up in a tenth of it, down over the rest). */
  seconds: number;
}

/** What a blow does. */
export interface HitPlan {
  pushes: Push[];
  /** Whether the character goes down. */
  down: boolean;
  /** Per part: the share of its joint's strength left at the moment of the blow (1: untouched). */
  give: Float32Array;
  flinch: Flinch;
  /** The whole body's sway about the ankles: the axis (horizontal, unit) and its starting speed, radians a second. */
  lean: { axis: Vector3; speed: number };
  region: RagdollRegion;
  /** What happened, in plain words ("Big punch to the head"). */
  words: string;
}

const NO_FLINCH: Flinch = { spine: 0, neck: 0, head: 0, arms: 0, seconds: 0.4 };

/**
 * Where on the body, in words.
 *
 * @param region The part's region.
 * @param side Its side.
 * @param nearShoulder Whether the blow landed by the shoulder.
 * @returns The words.
 */
export function regionWords(
  region: RagdollRegion,
  side: 'l' | 'r' | null,
  nearShoulder: boolean,
): string {
  const s = side === 'l' ? 'left ' : side === 'r' ? 'right ' : '';
  switch (region) {
    case 'upperarm':
      return nearShoulder ? `${s}shoulder` : `${s}upper arm`;
    case 'forearm':
      return `${s}forearm`;
    case 'hand':
      return `${s}hand`;
    case 'thigh':
      return `${s}thigh`;
    case 'shin':
      return `${s}leg`;
    case 'foot':
      return `${s}foot`;
    case 'wing':
      return `${s}wing`;
    case 'limb':
      return `${s}limb`;
    default:
      return region;
  }
}

/**
 * The blow `kind` of `size` (or of `newtonSeconds` for a push) landing on part `part` at
 * `point`, travelling along `dir` (unit, world).
 *
 * @param plan The body.
 * @param kind Punch, shot or push.
 * @param size Small or big.
 * @param part The part hit.
 * @param point Where, world.
 * @param dir Which way the blow travels, unit.
 * @param feet The middle between the ankles now, world.
 * @param nearest The point of part k's capsule nearest p.
 * @param nearShoulder Whether an upper arm was hit by its top, or a chest by its side.
 * @param newtonSeconds A push's strength; ignored for a punch or a shot.
 * @returns The plan.
 */
export function planHit(
  plan: RagdollPlan,
  kind: BlowKind,
  size: BlowSize,
  part: number,
  point: Vector3,
  dir: Vector3,
  feet: Vector3,
  nearest: (k: number, p: Vector3) => Vector3,
  nearShoulder = false,
  newtonSeconds = 40,
): HitPlan {
  const parts = plan.parts;
  const n = parts.length;
  const P = parts[part];
  const way = dir.clone();
  if (kind !== 'shot') way.y *= 0.4;
  if (way.lengthSq() < 1e-12) way.set(0, 0, -1);
  way.normalize();
  const J = kind === 'push' ? Math.max(0, newtonSeconds) : BLOW_NS[kind][size];
  const pushes: Push[] = [];
  const neighbour =
    P.parent >= 0 ? P.parent : parts.findIndex((p) => p.parent === part && p.region === 'belly');
  if (kind === 'punch' && neighbour >= 0) {
    pushes.push({ part, impulse: way.clone().multiplyScalar(J * (2 / 3)), at: point.clone() });
    pushes.push({
      part: neighbour,
      impulse: way.clone().multiplyScalar(J / 3),
      at: nearest(neighbour, point),
    });
  } else pushes.push({ part, impulse: way.clone().multiplyScalar(J), at: point.clone() });

  // The muscles give round the hit.
  const give = new Float32Array(n).fill(1);
  const hitGive = kind === 'shot' ? 0.1 : kind === 'push' ? 0.35 : 0.2;
  give[part] = hitGive;
  if (P.parent >= 0) give[P.parent] = Math.min(give[P.parent], kind === 'shot' ? 0.25 : 0.45);
  parts.forEach((p, k) => {
    if (p.parent === part) give[k] = Math.min(give[k], 0.45);
  });
  const r = P.region;
  const byRegion = (reg: RagdollRegion, v: number): void => {
    parts.forEach((p, k) => {
      if (p.region === reg) give[k] = Math.min(give[k], v);
    });
  };
  if (r === 'head' || r === 'neck') {
    byRegion('neck', hitGive);
    byRegion('chest', 0.5);
    byRegion('ribs', 0.55);
    byRegion('belly', 0.6);
  }
  if (r === 'belly' || r === 'ribs') {
    // A body blow winds the character: the whole back gives and folds over it.
    byRegion('ribs', 0.3);
    byRegion('chest', 0.3);
    byRegion('neck', 0.5);
  }
  if (r === 'chest') byRegion('upperarm', 0.5);
  if (r === 'upperarm') {
    // A blow at the shoulder turns the whole trunk: the chest and the back under it give too.
    byRegion('chest', kind === 'shot' ? 0.25 : 0.4);
    byRegion('ribs', 0.5);
    byRegion('belly', 0.6);
  }

  // What the body does: a belly punch folds it, a shot makes it flinch.
  let flinch: Flinch = { ...NO_FLINCH };
  const big = size === 'big' ? 1.5 : 1;
  if (r === 'belly' || r === 'hips')
    flinch = { spine: 0.45 * big, neck: 0.25, head: 0.15, arms: 0.5, seconds: 0.8 };
  else if (r === 'ribs')
    flinch = { spine: 0.35 * big, neck: 0.2, head: 0.12, arms: 0.45, seconds: 0.7 };
  else if (r === 'chest')
    flinch = { spine: 0.1, neck: 0.08, head: 0.05, arms: 0.25, seconds: 0.45 };
  else if (r === 'head' || r === 'neck')
    flinch = { spine: 0, neck: 0, head: 0, arms: 0.2, seconds: 0.45 };
  if (kind === 'shot') {
    flinch = {
      spine: Math.max(flinch.spine, 0.14),
      neck: Math.max(flinch.neck, 0.22),
      head: Math.max(flinch.head, 0.14),
      arms: Math.max(flinch.arms, 0.35),
      seconds: Math.max(0.35, flinch.seconds),
    };
  }
  if (kind === 'push') flinch = { ...NO_FLINCH };

  // The sway about the ankles: the blow's turning push about the feet over the body's
  // inertia about them (a body whose hips and knees give a little, not a plank: its mass
  // taken at 0.45 of its height).
  const H = 1.75 * plan.scale;
  const inertia = plan.mass * (0.45 * H) ** 2;
  const L = new Vector3();
  for (const p of pushes) L.add(new Vector3().crossVectors(p.at.clone().sub(feet), p.impulse));
  L.y = 0;
  const speed = L.length() / inertia;
  const lean = { axis: speed > 1e-6 ? L.normalize() : new Vector3(1, 0, 0), speed };

  const limb = r === 'upperarm' || r === 'forearm' || r === 'hand' || r === 'foot';
  const down = kind === 'push' ? J >= PUSH_DOWN_NS && !limb : size === 'big' && !limb;
  const sizeWord = kind === 'push' ? (down ? 'Big' : 'Small') : size === 'big' ? 'Big' : 'Small';
  const words = `${sizeWord} ${kind} to the ${regionWords(r, P.side, nearShoulder)}`;
  return { pushes, down, give, flinch, lean, region: r, words };
}

/**
 * The flinch's share at `t` seconds after the blow: up in a tenth of its length, down
 * smoothly over the rest.
 *
 * @param t Seconds since the blow.
 * @param seconds How long the flinch lasts.
 * @returns 0..1.
 */
export function flinchShare(t: number, seconds: number): number {
  if (t <= 0 || t >= seconds) return 0;
  const up = seconds * 0.12;
  if (t < up) return Math.sin(((t / up) * Math.PI) / 2);
  const u = (t - up) / (seconds - up);
  return 0.5 * (1 + Math.cos(u * Math.PI));
}

/**
 * How much of a muscle's strength is back `t` seconds after it gave to `g`.
 *
 * @param g The strength it gave to, 0..1.
 * @param t Seconds since.
 * @returns 0..1.
 */
export function giveBack(g: number, t: number): number {
  const u = Math.min(1, Math.max(0, t / GIVE_BACK_S));
  const s = u * u * (3 - 2 * u);
  return g + (1 - g) * s;
}

/** A capsule round a part as it is shown now, world. */
export interface HitCapsule {
  a: Vector3;
  b: Vector3;
  r: number;
}

/**
 * Which part a ray lands on first, and where: the nearest capsule along the ray.
 *
 * @param origin The ray's start, world.
 * @param dir Its direction, unit.
 * @param capsules The parts' capsules now, by part.
 * @param maxDistance How far along the ray to look.
 * @returns The part and the point, or null.
 */
export function pickPart(
  origin: Vector3,
  dir: Vector3,
  capsules: readonly HitCapsule[],
  maxDistance = 100,
): { part: number; point: Vector3; distance: number } | null {
  let best: { part: number; point: Vector3; distance: number } | null = null;
  for (let k = 0; k < capsules.length; k += 1) {
    const hit = rayCapsule(origin, dir, capsules[k], maxDistance);
    if (hit === null) continue;
    if (best === null || hit.distance < best.distance)
      best = { part: k, point: hit.point, distance: hit.distance };
  }
  return best;
}

/**
 * The nearest part to a point (the capsule whose surface is nearest), and the point on it.
 *
 * @param point The point, world.
 * @param capsules The parts' capsules now, by part.
 * @param within How far from a capsule's surface still counts, metres.
 * @returns The part and the nearest point on its capsule, or null when none is within reach.
 */
export function nearestPart(
  point: Vector3,
  capsules: readonly HitCapsule[],
  within = 0.35,
): { part: number; point: Vector3; distance: number } | null {
  let best: { part: number; point: Vector3; distance: number } | null = null;
  for (let k = 0; k < capsules.length; k += 1) {
    const c = capsules[k];
    const on = nearestOnSegment(point, c.a, c.b);
    const d = Math.max(0, on.distanceTo(point) - c.r);
    if (d > within) continue;
    if (best === null || d < best.distance) {
      // The point on the capsule's surface toward the given point (or its axis when inside).
      const out = point.clone().sub(on);
      const surface =
        out.lengthSq() > 1e-12
          ? on.clone().addScaledVector(out.normalize(), Math.min(c.r, point.distanceTo(on)))
          : on.clone();
      best = { part: k, point: surface, distance: d };
    }
  }
  return best;
}

/**
 * The nearest point of a segment to a point.
 *
 * @param p The point.
 * @param a The segment's start.
 * @param b Its end.
 * @returns The nearest point on the segment.
 */
export function nearestOnSegment(p: Vector3, a: Vector3, b: Vector3): Vector3 {
  const ab = b.clone().sub(a);
  const l2 = ab.lengthSq();
  const u = l2 > 1e-12 ? Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / l2)) : 0;
  return a.clone().addScaledVector(ab, u);
}

/**
 * A ray against a capsule: the first point where the ray comes within the radius of the
 * segment.
 *
 * @param origin The ray's start.
 * @param dir Its direction, unit.
 * @param c The capsule.
 * @param maxDistance How far to look.
 * @returns The point and the distance along the ray, or null.
 */
function rayCapsule(
  origin: Vector3,
  dir: Vector3,
  c: HitCapsule,
  maxDistance: number,
): { point: Vector3; distance: number } | null {
  // Sampled: the ray is walked in steps a quarter of the radius, the first step inside the
  // capsule refined by bisection. Picking is not per frame, and a closed form for a capsule
  // of two spheres and a cylinder is three cases this does not need to get right.
  const step = Math.max(0.005, c.r * 0.25);
  const inside = (t: number): boolean => {
    const p = origin.clone().addScaledVector(dir, t);
    return nearestOnSegment(p, c.a, c.b).distanceTo(p) <= c.r;
  };
  // A cheap reject: the ray's nearest approach to the segment's middle.
  const mid = c.a.clone().add(c.b).multiplyScalar(0.5);
  const reach = c.a.distanceTo(c.b) / 2 + c.r;
  const toMid = mid.clone().sub(origin);
  const along = toMid.dot(dir);
  if (along < -reach || along > maxDistance + reach) return null;
  const perp = toMid.clone().addScaledVector(dir, -along).length();
  if (perp > reach) return null;
  const from = Math.max(0, along - reach);
  const to = Math.min(maxDistance, along + reach);
  if (inside(from)) return { point: origin.clone().addScaledVector(dir, from), distance: from };
  let t = from;
  while (t < to) {
    const next = Math.min(to, t + step);
    if (inside(next)) {
      let lo = t;
      let hi = next;
      for (let i = 0; i < 12; i += 1) {
        const m = (lo + hi) / 2;
        if (inside(m)) hi = m;
        else lo = m;
      }
      return { point: origin.clone().addScaledVector(dir, hi), distance: hi };
    }
    t = next;
  }
  return null;
}

/**
 * The parts' capsules as the parts are now: each hit capsule's rest ends carried from the
 * rest joint to the joint's pose now.
 *
 * @param parts The plan's parts.
 * @param poses 7 floats per part, world.
 * @param out Written in place when given (one capsule per part).
 * @returns The capsules.
 */
export function capsulesNow(
  parts: readonly PlanPart[],
  poses: Float32Array,
  out?: HitCapsule[],
): HitCapsule[] {
  const capsules = out ?? parts.map(() => ({ a: new Vector3(), b: new Vector3(), r: 0 }));
  for (let k = 0; k < parts.length; k += 1) {
    const p = parts[k];
    const o = k * 7;
    const c = capsules[k];
    carry(p, p.hit.a, poses, o, c.a);
    carry(p, p.hit.b, poses, o, c.b);
    c.r = p.hit.r;
  }
  return capsules;
}

/**
 * A rest point of a part, carried to the part's pose now.
 *
 * @param p The part.
 * @param rest The point at rest (the rig's frame of the plan).
 * @param poses The poses, world.
 * @param o The part's offset in `poses`.
 * @param out Written in place.
 */
function carry(p: PlanPart, rest: Vector3, poses: Float32Array, o: number, out: Vector3): void {
  const rq = p.restRotation;
  const rp = p.restPosition;
  out.copy(rest).sub(scratchRest.set(rp[0], rp[1], rp[2]));
  out.applyQuaternion(scratchQ.set(rq[0], rq[1], rq[2], rq[3]).invert());
  out.applyQuaternion(scratchQ.set(poses[o + 3], poses[o + 4], poses[o + 5], poses[o + 6]));
  out.x += poses[o];
  out.y += poses[o + 1];
  out.z += poses[o + 2];
}

const scratchRest = new Vector3();
const scratchQ = new Quaternion();
