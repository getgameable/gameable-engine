// The rag-doll: the body as 19 points held at their bone lengths (position-based, a few passes a
// frame), thrown by a launch, a sweep or a knockout, falling, bouncing a little, sliding, hitting the
// walls, coming to rest; and turned back into a pose on the skeleton every frame so the same
// mannequin (and the same character) is drawn. The body is solid: each limb is a capsule that
// collides with the head, the chest and the other limbs, so an arm never passes through the body.
// The torso bends a little at the waist. Runs inside the fixed 60 Hz step. Moved from Fight Lab unchanged; the
// game gives it its random numbers and its walls and ropes.
import { Quaternion, Vector3 } from 'three/webgpu';
import type { Body } from './fightBody';
import { basis, type Pose } from './fightPose';

/** the 19 points of the body, by name (the last, N, is their count) */
export const R = {
  pelvis: 0,
  spine: 1,
  chest: 2,
  neck: 3,
  head: 4,
  lSh: 5,
  lEl: 6,
  lHa: 7,
  rSh: 8,
  rEl: 9,
  rHa: 10,
  lHip: 11,
  lKn: 12,
  lAn: 13,
  lToe: 14,
  rHip: 15,
  rKn: 16,
  rAn: 17,
  rToe: 18,
  N: 19,
} as const;
export const RADIUS = [0.11, 0.11, 0.12, 0.06, 0.11, 0.07, 0.05, 0.065, 0.07, 0.05, 0.065, 0.08, 0.065, 0.05, 0.04, 0.08, 0.065, 0.05, 0.04];
/** how stiffly the chest holds its bend over the hips (per pass; ten passes a frame): thrown, and loose above the knees */
const FLEX_SPINE = 0.25;
/** a knee bent forward by d may go out to the side by at most this times d (about 25 degrees) */
const KNEE_SIDE = 0.47;
const LOOSE_SPINE = 0.035;
/** the body's solid parts: two points and a radius (a point twice is a ball) */
const CAPS: [number, number, number][] = [
  [R.pelvis, R.spine, 0.13], // 0 belly
  [R.spine, R.neck, 0.13], // 1 chest
  [R.lHip, R.rHip, 0.09], // 2 hips
  [R.head, R.head, 0.11], // 3 head
  [R.lSh, R.lEl, 0.05], // 4 left upper arm
  [R.lEl, R.lHa, 0.05], // 5 left forearm and fist
  [R.rSh, R.rEl, 0.05], // 6
  [R.rEl, R.rHa, 0.05], // 7
  [R.lHip, R.lKn, 0.075], // 8 left thigh
  [R.lKn, R.lAn, 0.06], // 9 left shin
  [R.rHip, R.rKn, 0.075], // 10
  [R.rKn, R.rAn, 0.06], // 11
];
/** which parts collide: a limb with the head, the body and the other limbs (a thigh or an upper arm not with the body it hangs from) */
const PAIRS: [number, number][] = [];
{
  const torso = [0, 1, 2];
  const add = (a: number, b: number) => PAIRS.push([a, b]);
  for (const fore of [5, 7]) for (const t of [...torso, 3]) add(fore, t);
  for (const upper of [4, 6]) add(upper, 3);
  for (const shin of [9, 11]) for (const t of [0, 1, 3]) add(shin, t);
  for (const thigh of [8, 10]) add(thigh, 3);
  // limb against limb, never two that share a joint
  const limbs = [4, 5, 6, 7, 8, 9, 10, 11];
  for (let i = 0; i < limbs.length; i++)
    for (let k = i + 1; k < limbs.length; k++) {
      const a = CAPS[limbs[i]], b = CAPS[limbs[k]];
      if (a[0] === b[0] || a[0] === b[1] || a[1] === b[0] || a[1] === b[1]) continue;
      add(limbs[i], limbs[k]);
    }
}
/** each limb part and the part it hangs from: muscle tone damps the swing between them */
const TONE: [number, number][] = [
  [R.spine, R.chest], [R.neck, R.head],
  [R.lHip, R.lKn], [R.lKn, R.lAn], [R.lAn, R.lToe], [R.rHip, R.rKn], [R.rKn, R.rAn], [R.rAn, R.rToe],
  [R.lSh, R.lEl], [R.lEl, R.lHa], [R.rSh, R.rEl], [R.rEl, R.rHa],
];
/** how much of that swing is kept each frame */
const TONE_KEEP = 0.93;
/** how much of its speed into the floor a point gets back (the torso a little, the limbs less) */
/** the floor's friction (cloth and skin on canvas). A floor that took 6% of a point's speed a frame whatever weight
 * it carried let bodies slide as if on ice (0.5-3.4 m): the trunk dragged a few light points along */
const FLOOR_GRIP = 0.7;
const BOUNCE = [0.38, 0.38, 0.38, 0.3, 0.35, 0.3, 0.3, 0.28, 0.3, 0.3, 0.28, 0.32, 0.28, 0.25, 0.2, 0.32, 0.28, 0.25, 0.2];
const MASS = [3, 2, 3, 1, 1.5, 1, 0.8, 0.5, 1, 0.8, 0.5, 1.2, 1, 0.7, 0.4, 1.2, 1, 0.7, 0.4];

interface Con {
  a: number;
  b: number;
  rest: number;
  stiff: number;
  /** only push apart (a joint limit), never pull together */
  min?: boolean;
  /** only pull together, never push apart (a relaxed limb stays a little bent) */
  max?: boolean;
}

export interface Impact {
  kind: 'floor' | 'wall';
  x: number;
  y: number;
  z: number;
  speed: number;
}

const _d1 = new Vector3(), _d2 = new Vector3(), _r = new Vector3();
/** where two segments come closest: the fraction along each (s on the first, t on the second) */
function closest(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3): { s: number; t: number } {
  const d1 = _d1.subVectors(q1, p1), d2 = _d2.subVectors(q2, p2), r = _r.subVectors(p1, p2);
  const a = d1.lengthSq(), e = d2.lengthSq(), f = d2.dot(r);
  const clamp = (x: number) => Math.max(0, Math.min(1, x));
  if (a < 1e-9 && e < 1e-9) return { s: 0, t: 0 };
  if (a < 1e-9) return { s: 0, t: clamp(f / e) };
  const c = d1.dot(r);
  if (e < 1e-9) return { s: clamp(-c / a), t: 0 };
  const b = d1.dot(d2);
  const den = a * e - b * b;
  let s = den > 1e-9 ? clamp((b * f - c * e) / den) : 0;
  let t = (b * s + f) / e;
  if (t < 0) {
    t = 0;
    s = clamp(-c / a);
  } else if (t > 1) {
    t = 1;
    s = clamp((b - c) / a);
  }
  return { s, t };
}

/** the walls and the ropes a thrown body meets: the game's own ring */
export interface Bounds {
  /** how far along the line a body may go before a wall (m, from the middle); Infinity for no wall */
  readonly half: number;
  /** a rope line the point is over, if any: how far over (out.over) and the way back (out.nx, out.nz) */
  ropes?(p: { x: number; z: number }, room: number, out: { over: number; nx: number; nz: number }): boolean;
  /** how far past the ropes' line a body may go (m), and the spring's share of the rest it is pushed back a frame */
  readonly ropeGive: number;
  readonly ropeSpring: number;
}

export interface RagdollOptions {
  /** the random numbers (a game's own seeded sequence, so a fight replays the same); Math.random without */
  random?: () => number;
  /** the walls and the ropes; none without (an open floor) */
  bounds?: Bounds;
}

const NO_BOUNDS: Bounds = { half: Infinity, ropeGive: 0.22, ropeSpring: 0.2 };

export class Ragdoll {
  private readonly random: () => number;
  private readonly ring: Bounds;
  readonly pos = Array.from({ length: R.N }, () => new Vector3());
  readonly prev = Array.from({ length: R.N }, () => new Vector3());
  private cons: Con[] = [];
  private invMass = MASS.map((m) => 1 / m);
  /** points that follow the motion instead (the legs of a body that stays standing) */
  readonly pinned: boolean[] = Array.from({ length: R.N }, () => false);
  private still = 0;
  /** frames since thrown */
  age = 0;
  readonly impacts: Impact[] = [];
  private joints: number[];
  private readonly restModel: Vector3[];

  constructor(
    readonly body: Body,
    options: RagdollOptions = {},
  ) {
    this.random = options.random ?? Math.random;
    this.ring = options.bounds ?? NO_BOUNDS;
    const j = body.j;
    this.joints = [
      j.Hips, j.Spine2, j.Chest, j.Neck1, -1,
      j.LeftArm, j.LeftForeArm, j.LeftHand, j.RightArm, j.RightForeArm, j.RightHand,
      j.LeftLeg, j.LeftShin, j.LeftFoot, j.LeftToeEnd, j.RightLeg, j.RightShin, j.RightFoot, j.RightToeEnd,
    ];
    const w = body.restWorldPos;
    this.restModel = this.joints.map((ji, k) => (k === R.head ? w[j.Head].clone().lerp(w[j.HeadEnd], 0.5) : w[ji].clone()));
  }

  /**
   * Place the points where the body is now (world), moving at vel (m/s) and turning at spin (rad/s about the
   * view axis). Each point from its own joint, facing either way: a fighter facing left plays its moves mirrored
   * on a body that never is, so its left joints are its left. (Taken from the other side's, they
   * build a body back to front inside the rag-doll: every rule that tells front from back, the knees' first, bends
   * its joints the wrong way, and the legs of every fighter knocked down facing left break backwards.)
   */
  /** one on one: kept within 1.2 m of the fight's line across it; a rumble's body lies wherever it falls */
  lineBound = true;

  start(world: Vector3[], vel: Vector3, spin: number, dt: number, turn = 0): void {
    for (let k = 0; k < R.N; k++) this.pointOf(k, world, this.pos[k]);
    const c = this.pos[R.pelvis].clone().add(this.pos[R.chest]).multiplyScalar(0.5);
    // the spin about the axis across the blow's line (+z, toward the camera, one on one; a rumble's turned with it)
    const ax = Math.sin(turn), az = Math.cos(turn);
    for (let k = 0; k < R.N; k++) {
      const p = this.pos[k];
      // v = vel + spin (axis x (p - c))
      const rx = p.x - c.x, ry = p.y - c.y, rz = p.z - c.z;
      const vx = vel.x - spin * az * ry;
      const vy = vel.y + spin * (az * rx - ax * rz);
      const vsz = spin * ax * ry;
      // a body is not flat: a little sideways give to each limb, so none comes to rest balanced upright
      const vz = vel.z + vsz + (k >= R.lSh ? (this.random() - 0.5) * 0.7 : 0);
      this.prev[k].set(p.x - vx * dt, p.y - vy * dt, p.z - vz * dt);
    }
    this.pinned.fill(false);
    this.buildCons(FLEX_SPINE);
    this.still = 0;
    this.age = 0;
  }

  /**
   * Loose above the knees: the points placed where the body is now, the knees and feet pinned to
   * the motion, the chest free to bend over the hips (the full rag-doll holds the torso as one).
   */
  startLoose(world: Vector3[]): void {
    for (let k = 0; k < R.N; k++) {
      this.pointOf(k, world, this.pos[k]);
      this.prev[k].copy(this.pos[k]);
    }
    this.pinned.fill(false);
    for (const k of [R.lKn, R.lAn, R.lToe, R.rKn, R.rAn, R.rToe]) this.pinned[k] = true;
    this.buildCons(LOOSE_SPINE);
    this.still = 0;
    this.age = 0;
  }

  /** a push on one point (m/s), as a blow lands on it */
  push(k: number, vx: number, vy: number, vz: number, dt: number): void {
    this.prev[k].x -= vx * dt;
    this.prev[k].y -= vy * dt;
    this.prev[k].z -= vz * dt;
  }

  /** the point k stands for, where a body's joints have it (world) */
  pointOf(k: number, world: Vector3[], out: Vector3): Vector3 {
    const j = this.body.j;
    return k === R.head ? out.copy(world[j.Head]).lerp(world[j.HeadEnd], 0.5) : out.copy(world[this.joints[k]]);
  }

  /** the point that draws this joint's point */
  drawnPoint(k: number): Vector3 {
    return this.pos[k];
  }

  /** add a push to every point (a hit while it flies), and a spin */
  kick(vel: Vector3, spin: number, keep: number, dt: number): void {
    const c = this.pos[R.pelvis].clone().add(this.pos[R.chest]).multiplyScalar(0.5);
    for (let k = 0; k < R.N; k++) {
      const p = this.pos[k];
      const ox = (p.x - this.prev[k].x) * keep, oy = (p.y - this.prev[k].y) * keep, oz = (p.z - this.prev[k].z) * keep;
      const rx = p.x - c.x, ry = p.y - c.y;
      const vx = vel.x - spin * ry, vy = vel.y + spin * rx;
      this.prev[k].set(p.x - ox - vx * dt, p.y - oy - vy * dt, p.z - oz);
    }
    this.still = 0;
  }

  private buildCons(spine: number): void {
    const cons: Con[] = [];
    const add = (a: number, b: number, stiff = 1, scale = 1, min = false) =>
      cons.push({ a, b, rest: this.pos[a].distanceTo(this.pos[b]) * scale, stiff, min });
    // the chest and the hips each hold their shape, and bend at the spine as stiffly as `spine`
    const torso = [R.pelvis, R.spine, R.chest, R.neck, R.lSh, R.rSh, R.lHip, R.rHip];
    const lower = new Set<number>([R.pelvis, R.spine, R.lHip, R.rHip]);
    for (let i = 0; i < torso.length; i++)
      for (let k = i + 1; k < torso.length; k++) {
        const a = torso[i], b = torso[k];
        const across = lower.has(a) !== lower.has(b) && !(a === R.spine && b === R.chest);
        add(a, b, across ? spine : 1);
      }
    // head on the neck, loosely kept from folding
    add(R.neck, R.head, 1);
    add(R.chest, R.head, 0.35);
    add(R.lSh, R.head, 0.2);
    add(R.rSh, R.head, 0.2);
    // limbs at their bone lengths (from the rest skeleton, so a bent pose does not shorten them)
    const bone = (a: number, b: number) => cons.push({ a, b, rest: this.restModel[a].distanceTo(this.restModel[b]), stiff: 1 });
    bone(R.lSh, R.lEl); bone(R.lEl, R.lHa); bone(R.rSh, R.rEl); bone(R.rEl, R.rHa);
    bone(R.lHip, R.lKn); bone(R.lKn, R.lAn); bone(R.lAn, R.lToe);
    bone(R.rHip, R.rKn); bone(R.rKn, R.rAn); bone(R.rAn, R.rToe);
    // ankles hold their angle; elbows and knees do not fold flat
    add(R.lKn, R.lToe, 0.5);
    add(R.rKn, R.rToe, 0.5);
    const armLen = this.body.armLen, legLen = this.body.legLen;
    cons.push({ a: R.lSh, b: R.lHa, rest: armLen * 0.35, stiff: 1, min: true });
    cons.push({ a: R.rSh, b: R.rHa, rest: armLen * 0.35, stiff: 1, min: true });
    cons.push({ a: R.lHip, b: R.lAn, rest: legLen * 0.45, stiff: 1, min: true });
    cons.push({ a: R.rHip, b: R.rAn, rest: legLen * 0.45, stiff: 1, min: true });
    // a loose body is not straight: knees and elbows held a little bent, softly
    cons.push({ a: R.lHip, b: R.lAn, rest: legLen * 0.95, stiff: 0.04, max: true });
    cons.push({ a: R.rHip, b: R.rAn, rest: legLen * 0.95, stiff: 0.04, max: true });
    cons.push({ a: R.lSh, b: R.lHa, rest: armLen * 0.88, stiff: 0.04, max: true });
    cons.push({ a: R.rSh, b: R.rHa, rest: armLen * 0.88, stiff: 0.04, max: true });
    this.cons = cons;
  }

  private readonly _d = new Vector3();
  private readonly _f = new Vector3();

  step(dt: number, gravity: number, damping: number, drive?: { targets: Vector3[]; pull: number[] }): void {
    this.age++;
    this.impacts.length = 0;
    const g = -gravity * dt * dt;
    for (let k = 0; k < R.N; k++) {
      const p = this.pos[k], q = this.prev[k];
      // the limbs feel the air a little more than the torso: they trail instead of flapping
      const d = k >= R.lSh ? damping * 0.997 : damping;
      const vx = (p.x - q.x) * d, vy = (p.y - q.y) * d, vz = (p.z - q.z) * d;
      q.copy(p);
      p.x += vx;
      p.y += vy + g;
      p.z += vz;
    }
    // muscle tone: each limb part loses a little of its swing against the part it hangs from, so the
    // body moves as one with some life in it instead of every part flopping on its own
    for (const [a, b] of TONE) {
      if (this.pinned[b]) continue;
      const pa = this.pos[a], qa = this.prev[a], pb = this.pos[b], qb = this.prev[b];
      pb.x = qb.x + (pa.x - qa.x) + (pb.x - qb.x - (pa.x - qa.x)) * TONE_KEEP;
      pb.y = qb.y + (pa.y - qa.y) + (pb.y - qb.y - (pa.y - qa.y)) * TONE_KEEP;
      pb.z = qb.z + (pa.z - qa.z) + (pb.z - qb.z - (pa.z - qa.z)) * TONE_KEEP;
    }
    // driven by the motion: pinned points go where it says, the others are pulled toward it
    if (drive) {
      for (let k = 0; k < R.N; k++) {
        if (this.pinned[k]) this.pos[k].copy(drive.targets[k]);
        else this.pos[k].lerp(drive.targets[k], drive.pull[k]);
      }
    }
    for (let it = 0; it < 10; it++) {
      for (const c of this.cons) {
        const a = this.pos[c.a], b = this.pos[c.b];
        const d = this._d.subVectors(b, a);
        const len = d.length();
        if (len < 1e-6) continue;
        if (c.min && len >= c.rest) continue;
        if (c.max && len <= c.rest) continue;
        const wa = this.pinned[c.a] ? 0 : this.invMass[c.a], wb = this.pinned[c.b] ? 0 : this.invMass[c.b];
        if (wa + wb === 0) continue;
        const diff = ((len - c.rest) / (len * (wa + wb))) * c.stiff;
        a.addScaledVector(d, diff * wa);
        b.addScaledVector(d, -diff * wb);
      }
      if (it % 2 === 0) this.collide();
      else this.limits();
      this.knees();
      this.bounds(dt, it === 0);
    }
    // came to rest?
    let speed = 0;
    for (let k = 0; k < R.N; k++) speed += this.pos[k].distanceTo(this.prev[k]);
    speed /= R.N * dt;
    if (speed < 0.35 && this.pos[R.pelvis].y < 0.4) this.still++;
    else this.still = 0;
  }

  private readonly c1 = new Vector3();
  private readonly c2 = new Vector3();
  private readonly n = new Vector3();
  /** another body's solid parts this one cannot pass through (they do not give): a slammer holding it */
  readonly obstacles: { a: Vector3; b: Vector3; r: number }[] = [];

  /** the parts kept out of each other: for each pair, the closest points pushed apart along the line between them */
  private collide(): void {
    const P = this.pos;
    for (const [ia, ib] of PAIRS) {
      const [a0, a1, ra] = CAPS[ia];
      const [b0, b1, rb] = CAPS[ib];
      const { s, t } = closest(P[a0], P[a1], P[b0], P[b1]);
      this.c1.copy(P[a0]).lerp(P[a1], s);
      this.c2.copy(P[b0]).lerp(P[b1], t);
      const n = this.n.subVectors(this.c1, this.c2);
      const dist = n.length();
      const pen = ra + rb - dist;
      if (pen <= 0) continue;
      if (dist < 1e-6) n.set(0, 1, 0);
      else n.divideScalar(dist);
      // the push shared out over the four ends by how near each is and how heavy it is
      const wa0 = (a0 === a1 ? 1 : 1 - s) * this.im(a0), wa1 = a0 === a1 ? 0 : s * this.im(a1);
      const wb0 = (b0 === b1 ? 1 : 1 - t) * this.im(b0), wb1 = b0 === b1 ? 0 : t * this.im(b1);
      const sa0 = a0 === a1 ? 1 : 1 - s, sa1 = a0 === a1 ? 0 : s, sb0 = b0 === b1 ? 1 : 1 - t, sb1 = b0 === b1 ? 0 : t;
      const den = sa0 * wa0 + sa1 * wa1 + sb0 * wb0 + sb1 * wb1;
      if (den < 1e-9) continue;
      const lam = pen / den;
      P[a0].addScaledVector(n, lam * wa0);
      if (wa1) P[a1].addScaledVector(n, lam * wa1);
      P[b0].addScaledVector(n, -lam * wb0);
      if (wb1) P[b1].addScaledVector(n, -lam * wb1);
    }
    // out of another body's parts: only this one moves
    for (const o of this.obstacles) {
      for (const [a0, a1, ra] of CAPS) {
        const { s, t } = closest(P[a0], P[a1], o.a, o.b);
        this.c1.copy(P[a0]).lerp(P[a1], s);
        this.c2.copy(o.a).lerp(o.b, t);
        const n = this.n.subVectors(this.c1, this.c2);
        const dist = n.length();
        const pen = ra + o.r - dist;
        if (pen <= 0) continue;
        if (dist < 1e-6) n.set(0, 1, 0);
        else n.divideScalar(dist);
        const sa0 = a0 === a1 ? 1 : 1 - s, sa1 = a0 === a1 ? 0 : s;
        const wa0 = sa0 * this.im(a0), wa1 = sa1 * this.im(a1);
        const den = sa0 * wa0 + sa1 * wa1;
        if (den < 1e-9) continue;
        const lam = pen / den;
        P[a0].addScaledVector(n, lam * wa0);
        if (wa1) P[a1].addScaledVector(n, lam * wa1);
      }
    }
  }

  private im(k: number): number {
    return this.pinned[k] ? 0 : this.invMass[k];
  }

  private readonly lu = new Vector3();
  private readonly ll = new Vector3();
  private readonly lf = new Vector3();
  private readonly ld = new Vector3();
  private readonly lr = new Vector3();
  private readonly uu = new Vector3();
  private readonly ul = new Vector3();
  private readonly uf = new Vector3();
  private readonly ud = new Vector3();
  private readonly ur = new Vector3();
  private readonly _t = new Vector3();
  private readonly _c = new Vector3();

  /** up made a unit, left made square to it, forward from the two */
  private frame(up: Vector3, left: Vector3, fwd: Vector3): void {
    up.normalize();
    left.addScaledVector(up, -left.dot(up)).normalize();
    fwd.crossVectors(left, up);
  }

  /**
   * Joints go only as far as a body's do: past its limit a limb pulls the body it hangs from (the
   * correction is shared by the two ends, by weight) instead of folding on.
   */
  private limits(): void {
    const P = this.pos;
    if (P[R.neck].distanceToSquared(P[R.spine]) < 1e-8) return;
    // the hips' frame and the chest's
    this.frame(this.lu.subVectors(P[R.spine], P[R.pelvis]), this.ll.subVectors(P[R.lHip], P[R.rHip]), this.lf);
    this.ld.copy(this.lu).negate();
    this.lr.copy(this.ll).negate();
    this.frame(this.uu.subVectors(P[R.neck], P[R.spine]), this.ul.subVectors(P[R.lSh], P[R.rSh]), this.uf);
    this.ud.copy(this.uu).negate();
    this.ur.copy(this.ul).negate();
    const D = Math.PI / 180;
    // legs: forward 125, back 25, out 40, across 15
    this.cone(R.lHip, R.lKn, this.ld, this.lf, this.ll, -25 * D, 125 * D, -15 * D, 40 * D, 0.5);
    this.cone(R.rHip, R.rKn, this.ld, this.lf, this.lr, -25 * D, 125 * D, -15 * D, 40 * D, 0.5);
    // the chest over the hips: forward 70, back 30, to either side 35
    this.cone(R.spine, R.neck, this.lu, this.lf, this.ll, -30 * D, 70 * D, -35 * D, 35 * D, 0.35);
    // the head over the chest: forward 60, back 40, to either side 45
    this.cone(R.neck, R.head, this.uu, this.uf, this.ul, -40 * D, 60 * D, -45 * D, 45 * D, 0.5);
    // arms: back 50, across the chest 40 (forward, up and out they go far)
    this.cone(R.lSh, R.lEl, this.ud, this.uf, this.ul, -50 * D, 175 * D, -40 * D, 90 * D, 0.4);
    this.cone(R.rSh, R.rEl, this.ud, this.uf, this.ur, -50 * D, 175 * D, -40 * D, 90 * D, 0.4);
    // an elbow bends one way: while the arm hangs, it points back, never forward
    for (const [sh, el, ha] of [[R.lSh, R.lEl, R.lHa], [R.rSh, R.rEl, R.rHa]]) {
      const S = P[sh], E = P[el], H = P[ha];
      if (this._t.subVectors(E, S).normalize().dot(this.uu) > 0.2) continue;
      const ax = this._c.subVectors(H, S);
      const l2 = ax.lengthSq();
      if (l2 < 1e-6) continue;
      const t = ((E.x - S.x) * ax.x + (E.y - S.y) * ax.y + (E.z - S.z) * ax.z) / l2;
      const dot = (E.x - (S.x + ax.x * t)) * this.uf.x + (E.y - (S.y + ax.y * t)) * this.uf.y + (E.z - (S.z + ax.z * t)) * this.uf.z;
      if (dot > 0 && !this.pinned[el]) E.addScaledVector(this.uf, -1.5 * dot);
    }
  }

  /**
   * Keep the bone from a to b inside a cone: forward of `down` (its rest direction) between f0 and
   * f1, out to `side` between s0 and s1 (radians).
   */
  private cone(a: number, b: number, down: Vector3, fwd: Vector3, side: Vector3, f0: number, f1: number, s0: number, s1: number, stiff: number): void {
    const P = this.pos;
    const d = this._t.subVectors(P[b], P[a]);
    const len = d.length();
    if (len < 1e-6) return;
    d.divideScalar(len);
    const th = Math.atan2(d.dot(fwd), d.dot(down));
    const ab = Math.asin(Math.max(-1, Math.min(1, d.dot(side))));
    const th2 = Math.max(f0, Math.min(f1, th)), ab2 = Math.max(s0, Math.min(s1, ab));
    if (th2 === th && ab2 === ab) return;
    const rr = Math.cos(ab2);
    const want = this._c.copy(down).multiplyScalar(rr * Math.cos(th2)).addScaledVector(fwd, rr * Math.sin(th2)).addScaledVector(side, Math.sin(ab2));
    want.multiplyScalar(len).add(P[a]).sub(P[b]).multiplyScalar(stiff);
    const wa = this.im(a), wb = this.im(b);
    if (wa + wb === 0) return;
    P[b].addScaledVector(want, wb / (wa + wb));
    P[a].addScaledVector(want, -wa / (wa + wb));
  }

  /** a knee only bends forward */
  private knees(): void {
    const f = this._f
      .subVectors(this.pos[R.lHip], this.pos[R.rHip])
      .cross(this._d.subVectors(this.pos[R.neck], this.pos[R.pelvis]))
      .normalize();
    for (const [hip, knee, ankle] of [[R.lHip, R.lKn, R.lAn], [R.rHip, R.rKn, R.rAn]]) {
      if (this.pinned[knee]) continue;
      const H = this.pos[hip], K = this.pos[knee], A = this.pos[ankle];
      const ax = A.x - H.x, ay = A.y - H.y, az = A.z - H.z;
      const l2 = ax * ax + ay * ay + az * az;
      if (l2 < 1e-6) continue;
      const t = ((K.x - H.x) * ax + (K.y - H.y) * ay + (K.z - H.z) * az) / l2;
      const vx = K.x - (H.x + ax * t), vy = K.y - (H.y + ay * t), vz = K.z - (H.z + az * t);
      const dot = vx * f.x + vy * f.y + vz * f.z;
      if (dot < 0) this.bendKnee(hip, knee, ankle, t, -1.5 * dot * f.x, -1.5 * dot * f.y, -1.5 * dot * f.z);
      // and only a little out to either side of the body's forward: a knee is a hinge
      let sx = ay * f.z - az * f.y, sy = az * f.x - ax * f.z, sz = ax * f.y - ay * f.x;
      const sl = Math.hypot(sx, sy, sz);
      if (sl < 1e-6) continue;
      sx /= sl;
      sy /= sl;
      sz /= sl;
      const lat = vx * sx + vy * sy + vz * sz;
      const room = KNEE_SIDE * Math.max(0, dot) + 0.01;
      const over = lat > room ? lat - room : lat < -room ? lat + room : 0;
      if (over !== 0) this.bendKnee(hip, knee, ankle, t, -0.8 * over * sx, -0.8 * over * sy, -0.8 * over * sz);
    }
  }

  /**
   * Moves the knee by (cx, cy, cz) off the hip-ankle line, the hip and the ankle the other way by their share
   * (t: where the knee sits along the line), each by how light it is: the leg bends, the body as a whole does not
   * move. Moved alone, the knee pushed the whole body along the floor (bodies slid as if on ice).
   */
  private bendKnee(hip: number, knee: number, ankle: number, t: number, cx: number, cy: number, cz: number): void {
    const wh = this.im(hip), wk = this.im(knee), wa = this.im(ankle);
    const den = wk + (1 - t) * (1 - t) * wh + t * t * wa;
    if (den < 1e-9) return;
    const H = this.pos[hip], K = this.pos[knee], A = this.pos[ankle];
    const k = wk / den, h = -((1 - t) * wh) / den, a = -(t * wa) / den;
    K.x += cx * k; K.y += cy * k; K.z += cz * k;
    H.x += cx * h; H.y += cy * h; H.z += cz * h;
    A.x += cx * a; A.y += cy * a; A.z += cz * a;
  }

  private bounds(dt: number, report: boolean): void {
    for (let k = 0; k < R.N; k++) {
      if (this.pinned[k]) continue;
      const p = this.pos[k], q = this.prev[k];
      const r = RADIUS[k];
      if (p.y < r) {
        const vy = (p.y - q.y) / dt;
        if (report && k === R.pelvis && vy < -2.5) this.impacts.push({ kind: 'floor', x: p.x, y: 0, z: p.z, speed: -vy });
        // friction: the floor takes back up to FLOOR_GRIP times as much of the point's slide this frame as it
        // pushed the point up, on every pass, so a point carrying the trunk's weight grips as hard as that
        // weight (a light elbow alone hardly does), and a slow slide stops dead
        const push = r - p.y;
        p.y = r;
        const sx = p.x - q.x, sz = p.z - q.z, slide = Math.hypot(sx, sz);
        if (slide > 1e-9) {
          const take = Math.min(1, (FLOOR_GRIP * push) / slide);
          p.x -= sx * take;
          p.z -= sz * take;
        }
        if (report) {
          // a hard landing gives a little back (the body bounces once, then settles); a soft one stops
          q.y = vy < -1.5 ? p.y + vy * dt * BOUNCE[k] : p.y;
        } else if (q.y < p.y - 0.05) q.y = p.y;
      }
      const lim = this.ring.half - r;
      if (p.x > lim || p.x < -lim) {
        const vx = (p.x - q.x) / dt;
        if (report && (k === R.chest || k === R.pelvis) && Math.abs(vx) > 2.5) this.impacts.push({ kind: 'wall', x: p.x, y: p.y, z: p.z, speed: Math.abs(vx) });
        p.x = Math.max(-lim, Math.min(lim, p.x));
        // a little bounce off the wall
        q.x = p.x + vx * dt * 0.3;
      }
      // one on one, kept within 1.2 m of the fight's line (a rumble's ropes hold the body, wherever it is)
      if (this.lineBound) {
        if (p.z > 1.2) p.z = 1.2;
        if (p.z < -1.2) p.z = -1.2;
      }
      // 3D: the ropes, on the floor's own octagon. They give under a body thrown into them: once a frame they take
      // most of its speed into them and push it back by a spring's share of how far in it is; none goes past their
      // line by more than the ropes' give (ropes are not hard when a body hits them)
      const c = this._rope;
      if (this.ring.ropes !== undefined && this.ring.ropes(p, r, c)) {
        if (c.over > this.ring.ropeGive) {
          const d = c.over - this.ring.ropeGive;
          p.x -= c.nx * d;
          p.z -= c.nz * d;
        }
        if (report) {
          const vx = p.x - q.x, vz = p.z - q.z;
          const into = vx * c.nx + vz * c.nz;
          if ((k === R.chest || k === R.pelvis) && into / dt > 2.5) this.impacts.push({ kind: 'wall', x: p.x, y: p.y, z: p.z, speed: into / dt });
          const back = Math.min(c.over, this.ring.ropeGive) * this.ring.ropeSpring;
          p.x -= c.nx * back;
          p.z -= c.nz * back;
          if (into > 0) {
            q.x += c.nx * into * 0.6;
            q.z += c.nz * into * 0.6;
          }
        }
      }
    }
  }
  private readonly _rope = { over: 0, nx: 0, nz: 0 };

  settled(frames = 8): boolean {
    return this.still >= frames;
  }

  airborne(): boolean {
    return this.pos[R.pelvis].y > 0.45;
  }

  /** is it lying face up? */
  faceUp(): boolean {
    const f = this._f
      .subVectors(this.pos[R.lHip], this.pos[R.rHip])
      .cross(this._d.subVectors(this.pos[R.neck], this.pos[R.pelvis]));
    return f.y >= 0;
  }

  // ---------------------------------------------------------------- the points back to a pose
  private readonly mp = Array.from({ length: R.N }, () => new Vector3());
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly dt = new Quaternion();
  private readonly dh = new Quaternion();
  private readonly dl = new Quaternion();
  private readonly dm = new Quaternion();
  private readonly wTop = new Quaternion();
  private readonly wMid = new Quaternion();
  private readonly wPar = new Quaternion();
  private readonly v1 = new Vector3();
  private readonly v2 = new Vector3();
  private readonly v3 = new Vector3();

  /**
   * The pose that draws the points: world to model space by the fighter's root (x, facing, mirror).
   */
  toPose(rootX: number, facing: number, mirror: boolean, out: Pose, rootZ = 0, turn = 0): void {
    const body = this.body;
    const j = body.j;
    const W0 = body.restWorldRot;
    const rest = this.restModel;
    const th = -((facing * Math.PI) / 2 + turn);
    const c = Math.cos(th), s = Math.sin(th);
    const m = mirror && facing < 0 ? -1 : 1;
    for (let k = 0; k < R.N; k++) {
      const p = this.drawnPoint(k);
      const x = p.x - rootX, z = p.z - rootZ;
      // rotate by -theta about y, then mirror x
      this.mp[k].set((x * c + z * s) * m, p.y, -x * s + z * c);
    }
    const P = this.mp;
    const delta = (q0dir: Vector3, q0pole: Vector3, dir: Vector3, pole: Vector3, out: Quaternion) => {
      basis(q0dir, q0pole, this.qa);
      basis(dir, pole, this.qb);
      return out.copy(this.qa).invert().premultiply(this.qb);
    };
    // the torso in two parts, bent at the spine: the hips by the lower one, the chest by the upper
    delta(
      this.v1.subVectors(rest[R.spine], rest[R.pelvis]), this.v2.subVectors(rest[R.lHip], rest[R.rHip]),
      this.v3.subVectors(P[R.spine], P[R.pelvis]), new Vector3().subVectors(P[R.lHip], P[R.rHip]),
      this.dl,
    );
    delta(
      this.v1.subVectors(rest[R.neck], rest[R.spine]), this.v2.subVectors(rest[R.lSh], rest[R.rSh]),
      this.v3.subVectors(P[R.neck], P[R.spine]), new Vector3().subVectors(P[R.lSh], P[R.rSh]),
      this.dt,
    );
    for (let i = 0; i < body.n; i++) out.local[i].copy(body.restLocalRot[i]);
    out.local[j.Hips].copy(this.dl).multiply(W0[j.Hips]);
    out.hips.copy(P[R.pelvis]);
    // the bend shared by the two spine joints above the hips
    this.dm.slerpQuaternions(this.dl, this.dt, 0.5);
    this.wTop.copy(this.dl).multiply(W0[j.Spine1]);
    this.wMid.copy(this.dm).multiply(W0[j.Spine2]);
    out.local[j.Spine2].copy(this.wTop).invert().multiply(this.wMid);
    this.wTop.copy(this.dt).multiply(W0[j.Chest]);
    out.local[j.Chest].copy(this.wMid).invert().multiply(this.wTop);
    // neck and head
    delta(
      this.v1.subVectors(rest[R.head], rest[R.neck]), this.v2.subVectors(rest[R.lSh], rest[R.rSh]),
      this.v3.subVectors(P[R.head], P[R.neck]), new Vector3().subVectors(P[R.lSh], P[R.rSh]),
      this.dh,
    );
    // chest world = dt * W0chest; neck1 world = dh * W0neck1
    this.wPar.copy(this.dt).multiply(W0[j.Chest]);
    out.local[j.Neck1].copy(this.wPar).invert().multiply(this.dh).multiply(W0[j.Neck1]);
    // limbs
    const back = this.v1.set(0, 0, -1).applyQuaternion(this.dt).clone();
    const u = body.unit;
    const limb = (top: number, mid: number, end: number, jTop: number, jMid: number, parentWorld: Quaternion, fallback: Vector3, restPole: Vector3) => {
      const T = P[top], M = P[mid], E = P[end];
      // which way the joint bends: the middle point off the line from top to end. A limb nearly
      // straight bends no way to speak of: its roll then follows the body (fallback), easing over to
      // the bend as it grows past a few centimetres, so a straight leg never flips and twists
      const ax = this.v2.subVectors(E, T);
      const l2 = ax.lengthSq();
      const bend = this.v3.subVectors(M, T);
      if (l2 > 1e-8) bend.addScaledVector(ax, -bend.dot(ax) / l2);
      const pole = fallback.clone();
      if (l2 > 1e-8) pole.addScaledVector(ax, -pole.dot(ax) / l2);
      if (pole.lengthSq() < 1e-8) pole.copy(fallback);
      pole.normalize();
      const bl = bend.length();
      const w = Math.max(0, Math.min(1, (bl - 0.01 * u) / (0.03 * u)));
      if (w > 0) pole.multiplyScalar(1 - w).addScaledVector(bend, w / bl);
      delta(new Vector3().subVectors(rest[mid], rest[top]), restPole, new Vector3().subVectors(M, T), pole, this.qa);
      this.wTop.copy(this.qa).multiply(W0[jTop]);
      out.local[jTop].copy(parentWorld).invert().multiply(this.wTop);
      delta(new Vector3().subVectors(rest[end], rest[mid]), restPole, new Vector3().subVectors(E, M), pole, this.qa);
      this.wMid.copy(this.qa).multiply(W0[jMid]);
      out.local[jMid].copy(this.wTop).invert().multiply(this.wMid);
    };
    const backRest = new Vector3(0, 0, -1);
    const frontRest = new Vector3(0, 0, 1);
    // a straight leg's knee faces the way the hips face
    const hipsFront = new Vector3(0, 0, 1).applyQuaternion(this.dl);
    limb(R.lSh, R.lEl, R.lHa, j.LeftArm, j.LeftForeArm, this.wPar.copy(this.dt).multiply(W0[j.LeftShoulder]), back, backRest);
    limb(R.rSh, R.rEl, R.rHa, j.RightArm, j.RightForeArm, this.wPar.copy(this.dt).multiply(W0[j.RightShoulder]), back, backRest);
    for (const [hip, knee, ankle, toe, jL, jS, jF] of [
      [R.lHip, R.lKn, R.lAn, R.lToe, j.LeftLeg, j.LeftShin, j.LeftFoot],
      [R.rHip, R.rKn, R.rAn, R.rToe, j.RightLeg, j.RightShin, j.RightFoot],
    ]) {
      limb(hip, knee, ankle, jL, jS, this.wPar.copy(this.dl).multiply(W0[j.Hips]), hipsFront, frontRest);
      // the foot: from the ankle to the toe, its up toward the knee
      delta(
        new Vector3().subVectors(rest[toe], rest[ankle]), new Vector3().subVectors(rest[knee], rest[ankle]),
        new Vector3().subVectors(P[toe], P[ankle]), new Vector3().subVectors(P[knee], P[ankle]),
        this.qa,
      );
      this.wTop.copy(this.qa).multiply(W0[jF]);
      out.local[jF].copy(this.wMid).invert().multiply(this.wTop);
    }
  }
}
