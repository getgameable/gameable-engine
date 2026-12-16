// Poses: a handful of numbers (where the hips, spine, head, hands and feet go) solved onto the
// skeleton with two-bone reach solving for the arms and legs, so a fist or a foot lands exactly
// where a move puts it on any body. Every number is in the character's own frame (+Z forward,
// +X its left, +Y up); angles in degrees; hands in arm lengths from the shoulder; feet in metres
// (for a 0.97 m hips height) from where the ankle rests.
import { Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import type { Body } from './fightBody';

export const PARAM_KEYS = [
  // hips: offset (m) and turn (deg). yaw + turns to its left, pitch + bends forward, roll + leans to its right
  'hx',
  'hy',
  'hz',
  'hyaw',
  'hpitch',
  'hroll',
  // spine (shared over three bones) and neck+head (over three)
  'syaw',
  'spitch',
  'sroll',
  'nyaw',
  'npitch',
  'nroll',
  // hand targets from each shoulder, in arm lengths
  'lhx',
  'lhy',
  'lhz',
  'rhx',
  'rhy',
  'rhz',
  // which way each elbow points (a direction)
  'lex',
  'ley',
  'lez',
  'rex',
  'rey',
  'rez',
  // ankle targets from the rest ankle (m) and the foot's pitch (+ toe down) and yaw (deg)
  'lfx',
  'lfy',
  'lfz',
  'rfx',
  'rfy',
  'rfz',
  'lfp',
  'rfp',
  'lfw',
  'rfw',
  // which way each knee points
  'lkx',
  'lky',
  'lkz',
  'rkx',
  'rky',
  'rkz',
  // shoulder shrug (deg, + up)
  'lsh',
  'rsh',
] as const;
export type ParamKey = (typeof PARAM_KEYS)[number];
export type Params = Record<ParamKey, number>;
export type PartialParams = Partial<Params>;

export function makeParams(over: PartialParams = {}): Params {
  const p = {} as Params;
  for (const k of PARAM_KEYS) p[k] = 0;
  // hands hanging, elbows back, knees forward
  p.lhy = p.rhy = -0.97;
  p.lhx = 0.28;
  p.rhx = -0.28;
  p.lez = p.rez = -1;
  p.lkz = p.rkz = 1;
  return Object.assign(p, over);
}

export function copyParams(src: Params, dst: Params): Params {
  for (const k of PARAM_KEYS) dst[k] = src[k];
  return dst;
}

/** A pose: each joint's rotation relative to its parent, and where the hips are (model space). */
export class Pose {
  readonly local: Quaternion[];
  readonly hips = new Vector3();
  constructor(n: number) {
    this.local = Array.from({ length: n }, () => new Quaternion());
  }
  copy(o: Pose): this {
    for (let i = 0; i < this.local.length; i++) this.local[i].copy(o.local[i]);
    this.hips.copy(o.hips);
    return this;
  }
  /** this = a blended toward b by t */
  blend(a: Pose, b: Pose, t: number): this {
    for (let i = 0; i < this.local.length; i++)
      this.local[i].slerpQuaternions(a.local[i], b.local[i], t);
    this.hips.lerpVectors(a.hips, b.hips, t);
    return this;
  }
}

/** Every joint's position and rotation in model space. */
export class ModelPose {
  readonly pos: Vector3[];
  readonly rot: Quaternion[];
  constructor(n: number) {
    this.pos = Array.from({ length: n }, () => new Vector3());
    this.rot = Array.from({ length: n }, () => new Quaternion());
  }
  copy(o: ModelPose): this {
    for (let i = 0; i < this.pos.length; i++) {
      this.pos[i].copy(o.pos[i]);
      this.rot[i].copy(o.rot[i]);
    }
    return this;
  }
}

const D2R = Math.PI / 180;
/** how far a planted knee may point off the way its toes point (radians) */
const KNEE_FREE = 35 * D2R;
const AX = new Vector3(1, 0, 0);
const AY = new Vector3(0, 1, 0);
const AZ = new Vector3(0, 0, 1);
const _qa = new Quaternion();
const _qb = new Quaternion();
const _qc = new Quaternion();

/** yaw about +Y, then pitch about +X, then roll about +Z (degrees), in the character's frame */
export function turn(yaw: number, pitch: number, roll: number, out: Quaternion): Quaternion {
  out.setFromAxisAngle(AY, yaw * D2R);
  _qa.setFromAxisAngle(AX, pitch * D2R);
  _qb.setFromAxisAngle(AZ, roll * D2R);
  return out.multiply(_qa).multiply(_qb);
}

const _m = new Matrix4();
const _x = new Vector3();
const _y = new Vector3();
const _z = new Vector3();
/** the rotation whose x axis is dir and whose y axis leans toward pole */
export function basis(dir: Vector3, pole: Vector3, out: Quaternion): Quaternion {
  _x.copy(dir).normalize();
  _y.copy(pole).addScaledVector(_x, -pole.dot(_x));
  if (_y.lengthSq() < 1e-8) {
    // pole along the bone: any perpendicular
    _y.set(0, 1, 0).addScaledVector(_x, -_x.y);
    if (_y.lengthSq() < 1e-8) _y.set(1, 0, 0).addScaledVector(_x, -_x.x);
  }
  _y.normalize();
  _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

/** model-space forward kinematics */
export function fk(body: Body, pose: Pose, out: ModelPose): ModelPose {
  const par = body.parent;
  for (let i = 0; i < body.n; i++) {
    const p = par[i];
    if (p < 0) {
      out.rot[i].copy(pose.local[i]);
      out.pos[i].set(0, 0, 0);
    } else {
      out.rot[i].multiplyQuaternions(out.rot[p], pose.local[i]);
      if (i === body.j.Hips) out.pos[i].copy(pose.hips);
      else out.pos[i].copy(body.restLocalPos[i]).applyQuaternion(out.rot[p]).add(out.pos[p]);
    }
  }
  return out;
}

interface LimbRest {
  top: number;
  mid: number;
  end: number;
  /** the hinge of the middle joint, carried by the upper bone (the forearm's own roll must not turn it): turning about it folds the limb (an elbow brings the hand forward, a knee the foot back) */
  hinge: Vector3;
  q0Top: Quaternion; // the rest basis of each segment
  q0Mid: Quaternion;
  a: number;
  b: number;
}

/** A strike aimed at a point on the other body: which limb, the point (model space), how much (0..1). */
export interface Aim {
  limb: 'lh' | 'rh' | 'lf' | 'rf';
  point: Vector3;
  weight: number;
  /** the most of its length a hand may stretch to (default 0.97; a hook lands with the elbow bent) */
  longest?: number;
}

/** Solves params onto one body. One per body: it keeps scratch space. */
export class Solver {
  private readonly m: ModelPose;
  private readonly arms: [LimbRest, LimbRest];
  private readonly legs: [LimbRest, LimbRest];
  private readonly role: Int8Array;
  private readonly share: Float32Array;

  constructor(readonly body: Body) {
    this.m = new ModelPose(body.n);
    const j = body.j;
    const w = body.restWorldPos;
    const limb = (top: number, mid: number, end: number, pole: Vector3): LimbRest => ({
      top,
      mid,
      end,
      // the lower bone folds toward the opposite of the pole (an elbow points back: the hand comes forward)
      hinge: w[end]
        .clone()
        .sub(w[mid])
        .normalize()
        .cross(pole.clone().negate())
        .normalize()
        .applyQuaternion(body.restWorldRot[top].clone().invert()),
      q0Top: basis(w[mid].clone().sub(w[top]), pole, new Quaternion()),
      q0Mid: basis(w[end].clone().sub(w[mid]), pole, new Quaternion()),
      a: w[top].distanceTo(w[mid]),
      b: w[mid].distanceTo(w[end]),
    });
    const back = new Vector3(0, 0, -1);
    const fwd = new Vector3(0, 0, 1);
    this.arms = [
      limb(j.LeftArm, j.LeftForeArm, j.LeftHand, back),
      limb(j.RightArm, j.RightForeArm, j.RightHand, back),
    ];
    this.legs = [
      limb(j.LeftLeg, j.LeftShin, j.LeftFoot, fwd),
      limb(j.RightLeg, j.RightShin, j.RightFoot, fwd),
    ];
    // what drives each joint: 1 spine, 2 neck, 3 shoulder L, 4 shoulder R, 5..8 limb tops/mids, 9 foot L, 10 foot R
    this.role = new Int8Array(body.n);
    this.share = new Float32Array(body.n);
    const set = (i: number, r: number, s = 0) => {
      this.role[i] = r;
      this.share[i] = s;
    };
    set(j.Spine1, 1, 0.3);
    set(j.Spine2, 1, 0.3);
    set(j.Chest, 1, 0.4);
    set(j.Neck1, 2, 0.35);
    set(j.Neck2, 2, 0.3);
    set(j.Head, 2, 0.35);
    set(j.LeftShoulder, 3);
    set(j.RightShoulder, 4);
    set(j.LeftArm, 5);
    set(j.LeftForeArm, 6);
    set(j.RightArm, 7);
    set(j.RightForeArm, 8);
    set(j.LeftLeg, 11);
    set(j.LeftShin, 12);
    set(j.RightLeg, 13);
    set(j.RightShin, 14);
    set(j.LeftFoot, 9);
    set(j.RightFoot, 10);
  }

  private readonly t0 = new Vector3();
  private readonly t1 = new Vector3();
  private readonly pole = new Vector3();
  private readonly elbow = new Vector3();
  private readonly reach = new Vector3();
  private readonly dq = new Quaternion();
  private readonly limbQ = new Quaternion();

  /** two-bone reach: where the middle joint goes, and where the end really lands */
  private ik(
    start: Vector3,
    target: Vector3,
    a: number,
    b: number,
    pole: Vector3,
    mid: Vector3,
    end: Vector3,
  ): void {
    const dir = this.t0.copy(target).sub(start);
    let d = dir.length();
    if (d < 1e-6) {
      dir.set(0, -1, 0);
      d = 1e-6;
    } else dir.divideScalar(d);
    d = Math.min(Math.max(d, Math.abs(a - b) + 1e-4), a + b - 1e-4);
    const x = (a * a - b * b + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, a * a - x * x));
    const side = this.t1.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (side.lengthSq() < 1e-8) side.set(0, 0, -1).addScaledVector(dir, -dir.z);
    side.normalize();
    mid.copy(start).addScaledVector(dir, x).addScaledVector(side, h);
    end.copy(start).addScaledVector(dir, d);
  }

  private readonly chestQ = new Quaternion();
  private readonly chestInv = new Quaternion();
  private readonly kq = new Vector3();
  private readonly kv = new Vector3();
  private readonly kHead = new Vector3();
  private readonly e2 = new Vector3();
  private readonly mid = new Vector3();
  private readonly m2 = new Vector3();
  /** the way the last keepOut pushed (out of the body, model space) */
  private readonly kn = new Vector3();

  /**
   * The body is solid: the torso an upright oval tube from the belly to the neck, the head a ball.
   * A point inside either is pushed out, `pad` metres clear: a fist or a forearm out the front (or
   * the back, if it is behind), an elbow out to its side. Returns whether it moved.
   */
  private keepOut(P: Vector3, pad: number, side = false): boolean {
    const body = this.body;
    const m = this.m;
    const j = body.j;
    const u = body.unit;
    let moved = false;
    // the head
    const hc = this.kHead.copy(m.pos[j.Head]).lerp(m.pos[j.HeadEnd], 0.45);
    const hr = 0.105 * u + pad;
    const dh = P.distanceTo(hc);
    if (dh < hr) {
      if (dh < 1e-5) P.z += hr;
      else
        P.sub(hc)
          .multiplyScalar(hr / dh)
          .add(hc);
      this.kn.subVectors(P, hc).normalize();
      moved = true;
    }
    // the torso, in the chest's own turn
    const A = m.pos[j.Spine1],
      B = m.pos[j.Neck1];
    const ab = this.kv.subVectors(B, A);
    const t = Math.max(0, Math.min(1, this.kq.subVectors(P, A).dot(ab) / ab.lengthSq()));
    const Q = this.kq.copy(A).addScaledVector(ab, t);
    const v = this.kv.subVectors(P, Q).applyQuaternion(this.chestInv);
    const w = 0.15 * u + pad,
      d = 0.115 * u + pad;
    const e = (v.x / w) ** 2 + (v.z / d) ** 2;
    if (e < 1) {
      if (side)
        v.x = (v.x === 0 ? 1 : Math.sign(v.x)) * w * Math.sqrt(Math.max(0, 1 - (v.z / d) ** 2));
      else v.z = (v.z >= -0.5 * d ? 1 : -1) * d * Math.sqrt(Math.max(0, 1 - (v.x / w) ** 2));
      P.copy(v.applyQuaternion(this.chestQ)).add(Q);
      this.kn.subVectors(P, Q).normalize();
      moved = true;
    }
    return moved;
  }

  /** an arm from shoulder S to the fist target: the fist, the elbow and the forearm kept outside the body */
  private arm(S: Vector3, limb: LimbRest): void {
    this.keepOut(this.reach, 0.06);
    this.ik(S, this.reach, limb.a, limb.b, this.pole, this.elbow, this.reach);
    for (let k = 0; k < 6; k++) {
      let again = false;
      // an elbow inside: turn the arm so the elbow goes where it was pushed
      if (this.keepOut(this.e2.copy(this.elbow), 0.05, true)) {
        this.pole.add(this.kn).normalize();
        again = true;
      }
      // a forearm through the body: the fist goes further out by twice what its middle needed
      this.mid.copy(this.elbow).add(this.reach).multiplyScalar(0.5);
      if (this.keepOut(this.m2.copy(this.mid), 0.05)) {
        this.reach.addScaledVector(this.m2.sub(this.mid), 2);
        this.keepOut(this.reach, 0.06);
        again = true;
      }
      if (!again) break;
      this.ik(S, this.reach, limb.a, limb.b, this.pole, this.elbow, this.reach);
    }
  }

  /**
   * Turn the written target (this.reach, from `from`) toward the aim: the direction swings to the
   * point, the distance is never more than written (or `longest`, for a punch whose clip lands with
   * the elbow still bent) and never past the point (a fist stops on the face it meets).
   */
  private aimAt(from: Vector3, aim: Aim, short: number, longest = 0): void {
    const w = aim.weight;
    const auth = this.t0.copy(this.reach).sub(from);
    const da = auth.length();
    const want = this.t1.copy(aim.point).sub(from);
    const dw = Math.max(0.05, want.length() - short);
    if (da < 1e-5 || want.lengthSq() < 1e-8) return;
    auth.divideScalar(da);
    want.normalize();
    auth.lerp(want, w).normalize();
    // as far as the move stretches, or (a punch landing with its elbow still bent) up to `longest`
    const dist = da + (Math.min(Math.max(da, longest), dw) - da) * w;
    this.reach.copy(from).addScaledVector(auth, dist);
  }

  private readonly rb = new Quaternion();
  private readonly rs = new Quaternion();
  private readonly wTop = new Quaternion();
  private readonly wMid = new Quaternion();
  private readonly u1 = new Vector3();
  private readonly u2 = new Vector3();
  private readonly h1 = new Vector3();
  private readonly tw = new Quaternion();

  /**
   * On a pose already made (a clip), bend and swing one arm or leg so its end lands toward the aim,
   * keeping the clip's own roll of the limb. `model` is fk(pose); the caller runs fk again after.
   */
  reachOnPose(pose: Pose, model: ModelPose, aim: Aim, exact = false): void {
    const left = aim.limb[0] === 'l';
    const hand = aim.limb[1] === 'h';
    const limb = hand ? this.arms[left ? 0 : 1] : this.legs[left ? 0 : 1];
    const S = model.pos[limb.top],
      E = model.pos[limb.mid],
      H = model.pos[limb.end];
    // exact: the end goes to the point itself (a planted foot); else aimed as a strike
    if (exact) this.reach.copy(aim.point);
    else {
      this.reach.copy(H);
      // a punch may straighten past its clip to land (up to `longest` of the arm); a leg only when its move says so
      // (a leg kick lands with the leg nearly straight, its clip's contact frame still bent at the knee)
      const reachTo = hand
        ? (limb.a + limb.b) * (aim.longest ?? 0.97)
        : aim.longest
          ? (limb.a + limb.b) * aim.longest
          : 0;
      this.aimAt(S, aim, hand ? 0 : 0.1 * this.body.unit, reachTo);
    }
    const T = this.reach;
    const a = limb.a,
      b = limb.b;
    const d = Math.min(Math.max(T.distanceTo(S), Math.abs(a - b) + 1e-3), a + b - 1e-3);
    // the bend: the angle at the elbow (or knee) that spans that distance
    const want = Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))));
    this.u1.subVectors(S, E).normalize();
    this.u2.subVectors(H, E).normalize();
    const now = Math.acos(Math.max(-1, Math.min(1, this.u1.dot(this.u2))));
    // fold (or open) about the joint's own hinge, so a straight arm bends the way an arm bends
    const axis = this.t0.copy(limb.hinge).applyQuaternion(model.rot[limb.top]);
    this.rb.setFromAxisAngle(axis, now - want);
    this.h1.subVectors(H, E).applyQuaternion(this.rb).add(E);
    // the swing: the whole limb turned so its end points at the target
    this.rs.setFromUnitVectors(
      this.u1.subVectors(this.h1, S).normalize(),
      this.u2.subVectors(T, S).normalize(),
    );
    // a planted foot: the knee goes the way the toes point (within KNEE_FREE), never across or out
    // to the side, whatever the body above did; turned about the hip-ankle line, so the foot stays put
    if (exact && !hand) this.kneeOverToes(model, left, S, E, T);
    else this.tw.identity();
    this.rs.premultiply(this.tw);
    this.wTop.copy(this.rs).multiply(model.rot[limb.top]);
    this.wMid.copy(this.rs).multiply(this.rb).multiply(model.rot[limb.mid]);
    const parent = this.body.parent[limb.top];
    pose.local[limb.top].copy(model.rot[parent]).invert().multiply(this.wTop);
    pose.local[limb.mid].copy(this.wTop).invert().multiply(this.wMid);
    // a planted foot keeps the way it sits on the floor, however the leg above it bends
    if (exact && !hand) pose.local[limb.end].copy(this.wMid).invert().multiply(model.rot[limb.end]);
  }

  /** the turn (into tw) about the hip-ankle line that brings the knee within KNEE_FREE of the toes' way */
  private kneeOverToes(model: ModelPose, left: boolean, S: Vector3, E: Vector3, T: Vector3): void {
    this.tw.identity();
    const j = this.body.j;
    const ax = this.t1.subVectors(T, S);
    if (ax.lengthSq() < 1e-8) return;
    ax.normalize();
    // the knee where the swing puts it, and the toes, each off the hip-ankle line
    const k = this.u1.subVectors(E, S).applyQuaternion(this.rs);
    k.addScaledVector(ax, -k.dot(ax));
    const f = this.u2.subVectors(
      model.pos[left ? j.LeftToeBase : j.RightToeBase],
      model.pos[left ? j.LeftFoot : j.RightFoot],
    );
    f.addScaledVector(ax, -f.dot(ax));
    const u = this.body.unit;
    if (k.lengthSq() < (0.015 * u) ** 2 || f.lengthSq() < 1e-8) return;
    k.normalize();
    f.normalize();
    // the signed angle from the knee's way to the toes', about the line
    const ang = Math.atan2(ax.dot(this.h1.crossVectors(k, f)), k.dot(f));
    if (Math.abs(ang) <= KNEE_FREE) return;
    this.tw.setFromAxisAngle(ax, ang - Math.sign(ang) * KNEE_FREE);
  }

  /** params -> pose (local rotations and the hips); a strike may be aimed at a point */
  solve(p: Params, out: Pose, aim?: Aim | null): Pose {
    const body = this.body;
    const m = this.m;
    const par = body.parent;
    const W0 = body.restWorldRot;
    const u = body.unit;
    const dq = this.dq;
    let limb: LimbRest;
    for (let i = 0; i < body.n; i++) {
      const pi = par[i];
      const L = out.local[i];
      if (pi < 0) {
        L.identity();
        m.rot[i].identity();
        m.pos[i].set(0, 0, 0);
        continue;
      }
      // where this joint is, from its parent (the hips are placed)
      if (i === body.j.Hips) {
        m.pos[i].set(p.hx * u, p.hy * u, p.hz * u).add(body.restWorldPos[i]);
        out.hips.copy(m.pos[i]);
      } else m.pos[i].copy(body.restLocalPos[i]).applyQuaternion(m.rot[pi]).add(m.pos[pi]);

      const role = this.role[i];
      if (i === body.j.Hips) {
        turn(p.hyaw, p.hpitch, p.hroll, dq);
        m.rot[i].multiplyQuaternions(dq, W0[i]);
        L.copy(m.rot[i]); // the root is the identity
        continue;
      }
      if (role === 1 || role === 2 || role === 3 || role === 4) {
        const s = this.share[i];
        if (role === 1) turn(p.syaw * s, p.spitch * s, p.sroll * s, dq);
        else if (role === 2) turn(p.nyaw * s, p.npitch * s, p.nroll * s, dq);
        else if (role === 3) turn(0, 0, p.lsh, dq);
        else turn(0, 0, -p.rsh, dq);
        // local = inverse(parent rest) * delta * own rest
        L.copy(W0[pi]).invert().multiply(dq).multiply(W0[i]);
        m.rot[i].multiplyQuaternions(m.rot[pi], L);
        if (i === body.j.Chest) {
          // the chest's turn in the character's frame (for keeping the arms out of it)
          this.chestQ.copy(W0[i]).invert().premultiply(m.rot[i]);
          this.chestInv.copy(this.chestQ).invert();
        }
        continue;
      }
      if (role >= 5 && role <= 8) {
        const left = role <= 6;
        const top = role === 5 || role === 7;
        limb = left ? this.arms[0] : this.arms[1];
        if (top) {
          // solve the whole arm from this shoulder
          const S = m.pos[i];
          const al = body.armLen;
          if (left) this.reach.set(p.lhx * al, p.lhy * al, p.lhz * al).add(S);
          else this.reach.set(p.rhx * al, p.rhy * al, p.rhz * al).add(S);
          // which way the elbow points turns with the chest
          if (left) this.pole.set(p.lex, p.ley, p.lez);
          else this.pole.set(p.rex, p.rey, p.rez);
          this.pole.applyQuaternion(this.chestQ);
          if (aim && aim.limb === (left ? 'lh' : 'rh')) this.aimAt(S, aim, 0);
          this.arm(S, limb);
          this.pole.copy(this.t1); // the side the elbow went to
          basis(this.t1.copy(this.elbow).sub(S), this.pole, this.limbQ);
          dq.copy(limb.q0Top).invert().premultiply(this.limbQ);
          m.rot[i].multiplyQuaternions(dq, W0[i]);
        } else {
          basis(this.t1.copy(this.reach).sub(this.elbow), this.pole, this.limbQ);
          dq.copy(limb.q0Mid).invert().premultiply(this.limbQ);
          m.rot[i].multiplyQuaternions(dq, W0[i]);
        }
        L.copy(m.rot[pi]).invert().multiply(m.rot[i]);
        continue;
      }
      if (role >= 11 && role <= 14) {
        const left = role <= 12;
        const top = role === 11 || role === 13;
        limb = left ? this.legs[0] : this.legs[1];
        if (top) {
          const H = m.pos[i];
          const ankle = body.restWorldPos[limb.end];
          if (left) this.reach.set(p.lfx * u, p.lfy * u, p.lfz * u).add(ankle);
          else this.reach.set(p.rfx * u, p.rfy * u, p.rfz * u).add(ankle);
          if (left) this.pole.set(p.lkx, p.lky, p.lkz);
          else this.pole.set(p.rkx, p.rky, p.rkz);
          // a kick lands with the foot, a hand's breadth past the ankle
          if (aim && aim.limb === (left ? 'lf' : 'rf')) this.aimAt(H, aim, 0.1 * u);
          this.ik(H, this.reach, limb.a, limb.b, this.pole, this.elbow, this.reach);
          this.pole.copy(this.t1); // the side the knee went to
          basis(this.t1.copy(this.elbow).sub(H), this.pole, this.limbQ);
          dq.copy(limb.q0Top).invert().premultiply(this.limbQ);
          m.rot[i].multiplyQuaternions(dq, W0[i]);
        } else {
          basis(this.t1.copy(this.reach).sub(this.elbow), this.pole, this.limbQ);
          dq.copy(limb.q0Mid).invert().premultiply(this.limbQ);
          m.rot[i].multiplyQuaternions(dq, W0[i]);
        }
        L.copy(m.rot[pi]).invert().multiply(m.rot[i]);
        continue;
      }
      if (role === 9 || role === 10) {
        if (role === 9) turn(p.lfw, p.lfp, 0, dq);
        else turn(p.rfw, p.rfp, 0, dq);
        m.rot[i].multiplyQuaternions(dq, W0[i]);
        L.copy(m.rot[pi]).invert().multiply(m.rot[i]);
        continue;
      }
      // everything else keeps its rest place on its parent (hands follow the forearm, toes the foot)
      L.copy(body.restLocalRot[i]);
      m.rot[i].multiplyQuaternions(m.rot[pi], L);
    }
    return out;
  }
}

/** Adds a turn (in the character's frame, as the bone now sits) on top of a joint's rotation. */
export function addTurn(
  body: Body,
  pose: Pose,
  joint: number,
  yaw: number,
  pitch: number,
  roll: number,
): void {
  if (yaw === 0 && pitch === 0 && roll === 0) return;
  turn(yaw, pitch, roll, _qc);
  const W0 = body.restWorldRot[joint];
  // local' = local * inverse(W0) * delta * W0
  _qa.copy(W0).invert().multiply(_qc).multiply(W0);
  pose.local[joint].multiply(_qa);
}

/** the same pose on the other side: left and right swapped (a southpaw from an orthodox stance) */
export function mirrorParams(p: Params): Params {
  const sw = (a: ParamKey, b: ParamKey, negate = false) => {
    const t = p[a];
    p[a] = negate ? -p[b] : p[b];
    p[b] = negate ? -t : t;
  };
  p.hx = -p.hx;
  p.hyaw = -p.hyaw;
  p.hroll = -p.hroll;
  p.syaw = -p.syaw;
  p.sroll = -p.sroll;
  p.nyaw = -p.nyaw;
  p.nroll = -p.nroll;
  sw('lhx', 'rhx', true);
  sw('lhy', 'rhy');
  sw('lhz', 'rhz');
  sw('lex', 'rex', true);
  sw('ley', 'rey');
  sw('lez', 'rez');
  sw('lfx', 'rfx', true);
  sw('lfy', 'rfy');
  sw('lfz', 'rfz');
  sw('lfp', 'rfp');
  sw('lfw', 'rfw', true);
  sw('lkx', 'rkx', true);
  sw('lky', 'rky');
  sw('lkz', 'rkz');
  sw('lsh', 'rsh');
  return p;
}

/** The same pose on the other side of the body (left and right swapped, as in a mirror). */
export class Mirror {
  private readonly pair: Int16Array;
  private readonly m: ModelPose;
  private readonly w: Quaternion[];
  private readonly d = new Quaternion();

  constructor(readonly body: Body) {
    this.pair = Int16Array.from(
      body.names.map((n, i) => {
        const other = n.startsWith('Left')
          ? `Right${n.slice(4)}`
          : n.startsWith('Right')
            ? `Left${n.slice(5)}`
            : n;
        return body.index.get(other) ?? i;
      }),
    );
    this.m = new ModelPose(body.n);
    this.w = Array.from({ length: body.n }, () => new Quaternion());
  }

  apply(pose: Pose, out: Pose): Pose {
    const b = this.body;
    const W0 = b.restWorldRot;
    fk(b, pose, this.m);
    // each joint's turn from rest, seen in a mirror (x = 0), given to its counterpart
    for (let i = 0; i < b.n; i++) {
      this.d.copy(W0[i]).invert().premultiply(this.m.rot[i]);
      this.d.set(this.d.x, -this.d.y, -this.d.z, this.d.w);
      const k = this.pair[i];
      this.w[k].copy(this.d).multiply(W0[k]);
    }
    for (let i = 0; i < b.n; i++) {
      const p = b.parent[i];
      if (p < 0) out.local[i].copy(this.w[i]);
      else out.local[i].copy(this.w[p]).invert().multiply(this.w[i]);
    }
    out.hips.set(-pose.hips.x, pose.hips.y, pose.hips.z);
    return out;
  }
}
