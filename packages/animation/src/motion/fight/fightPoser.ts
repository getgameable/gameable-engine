// The fight pose layer on top of a clip: what a fighting game lays on a captured pose so the figure stands, leans,
// guards, aims and keeps its feet as a fighter does. Each operator takes a pose (the joints' rotations and the hips)
// and bends it in place, forward kinematics run on the poser's own scratch model; a game calls them in the order its
// rules want (a strike's posture, its lean and its wind-up, the crouch's drop, the planted feet, the guard, the neck's
// cap, a turn on the spot) and keeps every decision (which state, which move, which frame, which way it faces) to
// itself. The springs (the trunk's recoil after a blow, the crouch, the legs' give) live here too, stepped by the
// game's clock. Moved from Fight Lab's fighter unchanged.
import { Quaternion, Vector3 } from 'three/webgpu';
import type { Body } from './fightBody';
import { sampleClip, type Clip } from './fightClips';
import { mirrorOf } from './fightMoveClips';
import { addTurn, fk, ModelPose, Pose, Solver, type Aim, type Params } from './fightPose';

const DT = 1 / 60;
/** how far the hips go down into the crouch (m, for a 0.97 m hip height) */
export const CROUCH_DROP = 0.3;
/** how far a fighter's stance tips forward from the hips (rad) */
export const STANCE_LEAN = (12 * Math.PI) / 180;
/** a kick's trunk (hips to neck) tilts at most this far from upright, away from the leg */
export const TRUNK_LEAN_MAX = (30 * Math.PI) / 180;
/** the most each neck joint bends away from how it is built (rad; the turn about the neck is free) */
export const NECK_BEND = (28 * Math.PI) / 180;
export const HEAD_BEND = (26 * Math.PI) / 180;
/** a foot this far above where it rests (m, at the clips' size) is off the floor: a kick's, not a stance's */
export const FOOT_DOWN = 0.06;
const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);

/** a damped spring: where it is and how fast it moves */
export interface Spring {
  x: number;
  v: number;
}

/**
 * The fighter's springs: the trunk's recoil after a blow (pitch, yaw, roll, and the head's pitch and yaw, degrees),
 * how far into the crouch (0 standing, 1 down: the body drops and rises with weight) and the legs' give (m, lower
 * is negative: a landing, a blow, the start of a jump squash it; it springs back).
 */
export class Springs {
  readonly p: Spring = { x: 0, v: 0 };
  readonly y: Spring = { x: 0, v: 0 };
  readonly r: Spring = { x: 0, v: 0 };
  readonly h: Spring = { x: 0, v: 0 };
  readonly hy: Spring = { x: 0, v: 0 };
  readonly crouch: Spring = { x: 0, v: 0 };
  readonly squash: Spring = { x: 0, v: 0 };
  /** last frame's spine pitch and turn, for the head's follow-through */
  private lastSpitch = NaN;
  private lastSyaw = NaN;

  /** the recoil springs, one frame on (stiffness and damping as the game tunes them) */
  step(stiffness: number, damping: number): void {
    for (const s of [this.p, this.y, this.r, this.h, this.hy]) {
      const a = -stiffness * s.x - damping * s.v;
      s.v += a * DT;
      s.x += s.v * DT;
    }
  }

  /** the crouch and the legs' give, one frame on (not while the fight is frozen: the game skips the call) */
  stepBody(crouchWanted: boolean): void {
    const c = this.crouch,
      q = this.squash;
    c.v += (-700 * (c.x - (crouchWanted ? 1 : 0)) - 44 * c.v) * DT;
    c.x += c.v * DT;
    q.v += (-260 * q.x - 15 * q.v) * DT;
    q.x = Math.max(-0.2, Math.min(0.06, q.x + q.v * DT));
  }

  /** the head's follow-through on a key-pose state: a quick change of the trunk's pitch or turn throws it the other way */
  followThrough(p: Params, frozen: boolean): void {
    if (frozen) return;
    if (Number.isFinite(this.lastSpitch)) {
      const dp = p.spitch + p.hpitch * 0.5 - this.lastSpitch;
      const dy = p.syaw + p.hyaw - this.lastSyaw;
      if (Math.abs(dp) < 30) this.h.v -= dp * 14;
      if (Math.abs(dy) < 40) this.hy.v -= dy * 12;
    }
    this.lastSpitch = p.spitch + p.hpitch * 0.5;
    this.lastSyaw = p.syaw + p.hyaw;
  }

  /** every spring at rest, the follow-through's memory gone (a round's start) */
  reset(): void {
    for (const s of [this.p, this.y, this.r, this.h, this.hy, this.crouch, this.squash]) s.x = s.v = 0;
    this.lastSpitch = this.lastSyaw = NaN;
  }
}

/** one foot's place on the floor while it is down (world), so it never slides */
export interface Foot {
  readonly side: 'l' | 'r';
  /** held to its place on the floor */
  locked: boolean;
  /** the place it is held at (world) */
  readonly w: Vector3;
  /** where the motion put it last frame (the model's frame) */
  readonly prev: Vector3;
  /** `prev` holds a frame */
  has: boolean;
  /** frames left knocked out from under the body (a kick to the leg): it stays out, then steps back */
  stumble: number;
}

/**
 * The pose layer of one fighter: its solver and scratch model, its planted feet, its springs and the operators
 * that bend a pose in place. One per body (it keeps scratch space).
 */
export class Poser {
  readonly model: ModelPose;
  readonly solver: Solver;
  readonly springs = new Springs();
  /** each foot's place on the floor while it is down */
  readonly feet: [Foot, Foot] = [
    { side: 'l', locked: false, w: new Vector3(), prev: new Vector3(), has: false, stumble: 0 },
    { side: 'r', locked: false, w: new Vector3(), prev: new Vector3(), has: false, stumble: 0 },
  ];
  private plantFacing = 0;
  /** the spine and neck joints the posture keeps straight: the joint, the next one up, the share of its bend kept */
  private readonly keeps: [number, number, number][];
  /** how far forward the pelvis and the upper chest tip as the character is built (rad) */
  private readonly builtPelvis: number;
  private readonly builtChest: number;
  private readonly fistPose: Pose;
  private readonly fingers: number[];
  private readonly gloveAim: Aim = { limb: 'lh', point: new Vector3(), weight: 1 };
  private readonly holdAim: Aim = { limb: 'lf', point: new Vector3(), weight: 1 };
  private readonly plantAim: Aim = { limb: 'lf', point: new Vector3(), weight: 1 };
  private readonly pedalAim: Aim = { limb: 'rf', point: new Vector3(), weight: 1 };
  private readonly feetHold = [new Vector3(), new Vector3()];
  private readonly pq1 = new Quaternion();
  private readonly pq2 = new Quaternion();
  private readonly pq3 = new Quaternion();
  private readonly pq4 = new Quaternion();
  private readonly pqId = new Quaternion();
  private readonly pv = new Vector3();
  private readonly pm = new Vector3();
  private readonly pw = new Vector3();
  private readonly qRoll = new Quaternion();
  private readonly qShoulder = new Quaternion();
  private readonly turnQ = new Quaternion();
  private readonly trunkUp = new Vector3();
  private readonly trunkAxis = new Vector3();
  private readonly lookP = new Vector3();
  private readonly lookF = new Vector3();
  private readonly lookW = new Vector3();

  constructor(readonly body: Body) {
    this.solver = new Solver(body);
    this.model = new ModelPose(body.n);
    this.fistPose = new Pose(body.n);
    const j = body.j;
    const rp = body.restWorldPos;
    this.builtPelvis = Math.atan2(rp[j.Spine1].z - rp[j.Hips].z, rp[j.Spine1].y - rp[j.Hips].y);
    this.builtChest = Math.atan2(rp[j.Neck1].z - rp[j.Spine2].z, rp[j.Neck1].y - rp[j.Spine2].y);
    this.keeps = [
      [j.Spine1, j.Spine2, 0.45],
      [j.Spine2, j.Chest, 0.45],
      [j.Chest, j.Neck1, 0.5],
      [j.Neck1, j.Neck2, 0.45],
      [j.Neck2, j.Head, 0.45],
    ];
    this.fingers = body.names.flatMap((n, i) => (/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(n) ? [i] : []));
  }

  /**
   * The spine and neck kept close to how the character is built: each joint keeps its twist (the body still turns
   * into a punch) but only part of its bend, so a clip's arched lower back and hunched shoulders and neck (the boxing
   * clips have both) do not bend the character out of shape. On the floor (`grounded`) the pelvis is set upright too:
   * a clip that tips it back (the punches do, 25 degrees) comes within 5 degrees of how the character is built, the
   * feet held where they stand. `lean`: a punch, the whole body tipped forward from the hips over the front foot, the
   * chin down (not the stance or a kick: tipped there with the feet held, the knees bent into a squat).
   */
  posture(pose: Pose, grounded: boolean, lean = false): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    if (grounded) {
      fk(b, pose, M);
      const tilt = Math.atan2(M.pos[j.Spine1].z - M.pos[j.Hips].z, M.pos[j.Spine1].y - M.pos[j.Hips].y);
      const lim = this.builtPelvis - 0.09;
      if (tilt < lim) this.pitchHips(pose, (lim - tilt) * 0.85);
    }
    for (const [joint, child, keep] of this.keeps) {
      const rest = b.restLocalRot[joint];
      // the turn away from rest, in the bone's own frame, split into its twist about the bone and the rest
      const d = this.pq1.copy(rest).invert().multiply(pose.local[joint]);
      const ax = this.pv.copy(b.restLocalPos[child]).normalize();
      const t = d.x * ax.x + d.y * ax.y + d.z * ax.z;
      const twist = this.pq2.set(ax.x * t, ax.y * t, ax.z * t, d.w);
      if (twist.lengthSq() < 1e-10) twist.identity();
      else twist.normalize();
      const bend = this.pq3.copy(d).multiply(this.pq4.copy(twist).invert());
      bend.slerpQuaternions(this.pqId, bend, keep);
      pose.local[joint].copy(rest).multiply(bend).multiply(twist);
    }
    // the upper chest never leans back past how it is built: the rest of a clip's lean back is taken out, half at
    // each of the two upper spine joints
    fk(b, pose, M);
    const chestTilt = () => Math.atan2(M.pos[j.Neck1].z - M.pos[j.Spine2].z, M.pos[j.Neck1].y - M.pos[j.Spine2].y);
    const floor = this.builtChest - 0.05;
    for (const [joint, share] of [
      [j.Spine2, 0.5],
      [j.Chest, 1],
    ] as const) {
      const back = floor - chestTilt();
      if (back <= 0) break;
      const world = this.pq1.setFromAxisAngle(X_AXIS, back * share).multiply(M.rot[joint]);
      pose.local[joint].copy(M.rot[b.parent[joint]]).invert().multiply(world);
      fk(b, pose, M);
    }
    if (lean && grounded) {
      this.pitchHips(pose, STANCE_LEAN);
      addTurn(b, pose, j.Neck1, 0, 8, 0);
    }
  }

  /** the whole body tipped forward (rad, back is negative) about the hips, the feet held where they stand */
  pitchHips(pose: Pose, rad: number): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    fk(b, pose, M);
    const feet = this.feetHold;
    feet[0].copy(M.pos[j.LeftFoot]);
    feet[1].copy(M.pos[j.RightFoot]);
    pose.local[j.Hips].premultiply(this.pq1.setFromAxisAngle(X_AXIS, rad));
    fk(b, pose, M);
    for (let k = 0; k < 2; k++) {
      this.holdAim.limb = k === 0 ? 'lf' : 'rf';
      this.holdAim.point.copy(feet[k]);
      this.solver.reachOnPose(pose, M, this.holdAim, true);
      fk(b, pose, M);
    }
  }

  /**
   * The trunk (hips to neck) tilted at most `max` from upright: the rest of its tilt taken out at the three spine
   * joints, so a kick's tipped pelvis does not carry the chest and head down beside the hips.
   */
  uprightTrunk(pose: Pose, max = TRUNK_LEAN_MAX): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    fk(b, pose, M);
    for (const [joint, share] of [
      [j.Spine1, 0.4],
      [j.Spine2, 0.5],
      [j.Chest, 1],
    ] as const) {
      const u = this.trunkUp.subVectors(M.pos[j.Neck1], M.pos[j.Hips]).normalize();
      const over = Math.acos(Math.max(-1, Math.min(1, u.y))) - max;
      if (over <= 0) break;
      this.trunkAxis.crossVectors(u, Y_AXIS);
      if (this.trunkAxis.lengthSq() < 1e-8) break;
      this.trunkAxis.normalize();
      const world = this.pq1.setFromAxisAngle(this.trunkAxis, over * share).multiply(M.rot[joint]);
      pose.local[joint].copy(M.rot[b.parent[joint]]).invert().multiply(world);
      fk(b, pose, M);
    }
  }

  /**
   * A punch's weight going forward (`deg` from the hips): in through the wind-up (frames 0 to `startup`), held while
   * it can hit (to `activeEnd`), back over the first part of the recovery (to `total`); `f` the move's frame now.
   */
  lean(pose: Pose, deg: number, f: number, startup: number, activeEnd: number, total: number): void {
    const s = startup,
      e = activeEnd;
    let w: number;
    if (f <= s) {
      const t = f / Math.max(1, s);
      w = t * t * (3 - 2 * t);
    } else if (f <= e) w = 1;
    else w = Math.max(0, 1 - (f - e) / (0.6 * (total - e)));
    if (w > 0) this.pitchHips(pose, ((deg * Math.PI) / 180) * w);
  }

  /**
   * A special's wind-up on its clip: the chest coils away from the striking side (`deg`, `side` +1 the left limb,
   * -1 the right) through most of the wind-up (the eyes stay on the other fighter), then whips through past straight
   * as it lands; `f` the move's frame now, `startup` its first hitting frame.
   */
  wind(pose: Pose, deg: number, side: number, f: number, startup: number): void {
    const s = startup;
    let c: number;
    if (f <= s * 0.75) {
      const t = s === 0 ? 1 : f / (s * 0.75);
      c = t * t * (3 - 2 * t);
    } else if (f <= s) {
      const t = (f - s * 0.75) / (s * 0.25);
      c = 1 - 1.35 * t * t;
    } else {
      const t = Math.min(1, (f - s) / 12);
      c = -0.35 * (1 - t) * (1 - t);
    }
    // the striking side's shoulder goes back: a right hand turns the chest to its right
    const yaw = deg * c * side;
    const j = this.body.j;
    addTurn(this.body, pose, j.Spine2, yaw * 0.5, 4 * Math.max(0, c), 0);
    addTurn(this.body, pose, j.Chest, yaw * 0.5, 4 * Math.max(0, c), 0);
    addTurn(this.body, pose, j.Neck1, -yaw * 0.7, 0, 0);
  }

  /**
   * The crouch and the legs' give (the springs) laid on a pose from a clip: the hips go down and lean in, the head
   * stays up, and the feet stay where the clip put them (the knees bend to keep them there). On the floor only: the
   * game skips the call in the air.
   */
  lower(pose: Pose): void {
    const ck = this.springs.crouch.x;
    const give = -this.springs.squash.x;
    const down = CROUCH_DROP * this.body.unit * ck + give;
    if (Math.abs(down) < 0.002) return;
    const lean = 16 * ck + 60 * Math.max(0, give);
    const j = this.body.j;
    const M = this.model;
    fk(this.body, pose, M);
    const feet = this.feetHold;
    feet[0].copy(M.pos[j.LeftFoot]);
    feet[1].copy(M.pos[j.RightFoot]);
    // crouched, the stance opens a little: the lead foot forward, the rear foot back
    const lead = feet[0].z >= feet[1].z ? 0 : 1;
    feet[lead].z += 0.05 * ck;
    feet[1 - lead].z -= 0.05 * ck;
    pose.hips.y -= down;
    addTurn(this.body, pose, j.Hips, 0, lean * 0.6, 0);
    addTurn(this.body, pose, j.Spine2, 0, lean * 0.4, 0);
    addTurn(this.body, pose, j.Neck1, 0, -lean * 0.8, 0);
    fk(this.body, pose, M);
    for (let k = 0; k < 2; k++) {
      // only a foot on the floor stays put: a raised one (a kick, a knee) goes down with the hips, its knee as the
      // clip has it (held in place, the solver turned a flying knee down to its toes)
      const rest = this.body.restWorldPos[k === 0 ? j.LeftFoot : j.RightFoot].y;
      if (feet[k].y > rest + FOOT_DOWN * this.body.unit) continue;
      this.holdAim.limb = k === 0 ? 'lf' : 'rf';
      this.holdAim.point.copy(feet[k]);
      this.solver.reachOnPose(pose, M, this.holdAim, true);
      fk(this.body, pose, M);
    }
  }

  /** the recoil springs on a pose that came from a clip */
  springsOn(pose: Pose): void {
    const j = this.body.j;
    const sp = this.springs;
    addTurn(this.body, pose, j.Spine2, sp.y.x * 0.5, sp.p.x * 0.5, sp.r.x * 0.5);
    addTurn(this.body, pose, j.Chest, sp.y.x * 0.5, sp.p.x * 0.5, sp.r.x * 0.5);
    addTurn(this.body, pose, j.Neck1, 0, sp.h.x, 0);
  }

  /** a strike thrown in the air from a standing clip: the legs drawn up under the body */
  tuckLegs(pose: Pose): void {
    const j = this.body.j;
    const M = this.model;
    const u = this.body.unit;
    fk(this.body, pose, M);
    const lf = M.pos[j.LeftFoot],
      rf = M.pos[j.RightFoot],
      hips = M.pos[j.Hips];
    // the leg that is forward in the clip leads: its knee up in front, the other folded under
    const leftLeads = lf.z >= rf.z;
    for (const left of [true, false]) {
      const foot = left ? lf : rf;
      const lead = left === leftLeads;
      this.holdAim.limb = left ? 'lf' : 'rf';
      this.holdAim.point.set(foot.x, hips.y - (lead ? 0.42 : 0.5) * u, hips.z + (lead ? 0.24 : -0.14) * u);
      this.solver.reachOnPose(pose, M, this.holdAim, true);
      fk(this.body, pose, M);
    }
  }

  /**
   * A bicycle kick's legs: each foot driven out straight in front at hip height, then pulled back to the chest, the
   * two half a turn apart (`phase` in radians); the strike is the leg that is out, which is answered.
   */
  pedal(pose: Pose, phase: number): 'Left' | 'Right' {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    const L = b.legLen;
    const ph = phase;
    // leaned back into it, the chin kept down on the target
    addTurn(b, pose, j.Spine2, 0, -12, 0);
    addTurn(b, pose, j.Chest, 0, -12, 0);
    addTurn(b, pose, j.Neck1, 0, 16, 0);
    fk(b, pose, M);
    let best = -1;
    let out: 'Left' | 'Right' = 'Right';
    for (const [side, off] of [
      ['Left', 0],
      ['Right', Math.PI],
    ] as const) {
      const s = 0.5 + 0.5 * Math.sin(ph + off);
      const ext = s * s * (3 - 2 * s);
      const hip = M.pos[j[`${side}Leg`]];
      this.pedalAim.limb = side === 'Left' ? 'lf' : 'rf';
      this.pedalAim.point.set(hip.x, hip.y - (0.3 - 0.24 * ext) * L, hip.z + (0.28 + 0.66 * ext) * L);
      this.solver.reachOnPose(pose, M, this.pedalAim, true);
      fk(b, pose, M);
      if (ext > best) {
        best = ext;
        out = side;
      }
    }
    return out;
  }

  /**
   * A kick's standing foot put down flat on the floor where it is, the leg bending to reach it; `y` how far the
   * fighter is off the floor (its jump).
   */
  plantSupport(pose: Pose, y: number): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    fk(b, pose, M);
    // the standing foot: the lower of the two
    const left = M.pos[j.LeftFoot].y < M.pos[j.RightFoot].y;
    // the hips come down as far as the standing leg needs to reach the floor (a little bend in its knee)
    const floorY = b.restWorldPos[j.LeftFoot].y - y;
    const short = M.pos[left ? j.LeftLeg : j.RightLeg].y - floorY - 0.96 * b.legLen;
    if (short > 0) {
      pose.hips.y -= short;
      fk(b, pose, M);
    }
    const foot = M.pos[left ? j.LeftFoot : j.RightFoot];
    this.plantAim.limb = left ? 'lf' : 'rf';
    this.plantAim.point.set(foot.x, floorY, foot.z);
    this.solver.reachOnPose(pose, M, this.plantAim, true);
    fk(b, pose, M);
    // the foot laid flat (the clip's is tipped up mid-hop): the way it points kept, the toes down to the floor
    const fj = left ? j.LeftFoot : j.RightFoot;
    const tj = left ? j.LeftToeEnd : j.RightToeEnd;
    const v = this.pv.subVectors(M.pos[tj], M.pos[fj]);
    const len = v.length();
    const dy = b.restWorldPos[tj].y - b.restWorldPos[fj].y;
    const flat = Math.hypot(v.x, v.z);
    if (len > 1e-4 && flat > 1e-4) {
      const h = Math.sqrt(Math.max(1e-6, len * len - dy * dy));
      const want = this.lookW.set((v.x / flat) * h, dy, (v.z / flat) * h).normalize();
      this.pq1.setFromUnitVectors(v.normalize(), want);
      const world = this.pq2.copy(this.pq1).multiply(M.rot[fj]);
      pose.local[fj].copy(M.rot[b.parent[fj]]).invert().multiply(world);
      fk(b, pose, M);
    }
  }

  /**
   * The body goes with an aimed punch, so the arm never turns up or down on its own: the chest tilts toward the
   * target (back to punch up at a taller head, over to punch down), then the punching shoulder lifts toward it and
   * rolls forward (the boxer's shoulder over the chin); the arm then only finishes the rest. `elbow`: an elbow strike,
   * the elbow is the part that has to meet the target.
   */
  leanInto(pose: Pose, aim: Aim, elbow = false): void {
    if (aim.limb[1] !== 'h') return;
    const j = this.body.j;
    const M = this.model;
    const left = aim.limb[0] === 'l';
    const arm = left ? j.LeftArm : j.RightArm;
    const P = aim.point;
    const end = elbow ? (left ? j.LeftForeArm : j.RightForeArm) : left ? j.LeftHand : j.RightHand;
    const elev = () => {
      const S = M.pos[arm],
        H = M.pos[end];
      const now = Math.atan2(H.y - S.y, Math.hypot(H.x - S.x, H.z - S.z));
      const want = Math.atan2(P.y - S.y, Math.hypot(P.x - S.x, P.z - S.z));
      return Math.max(-0.7, Math.min(0.7, want - now)) * aim.weight;
    };
    // the chest: a little of the turn (pitch + bends forward); the shoulder takes most of it
    const chest = ((elev() * 180) / Math.PI) * 0.15;
    addTurn(this.body, pose, j.Spine2, 0, -chest * 0.5, 0);
    addTurn(this.body, pose, j.Chest, 0, -chest * 0.5, 0);
    fk(this.body, pose, M);
    // the shoulder: up (or down) by most of what is left, as far as a collar bone goes, and forward
    const side = left ? 1 : -1;
    const up = Math.max(-0.12, Math.min(0.45, elev() * 0.65));
    const fwd = 0.32 * aim.weight;
    this.qShoulder.setFromAxisAngle(Z_AXIS, side * up).premultiply(this.qRoll.setFromAxisAngle(Y_AXIS, -side * fwd));
    const clav = left ? j.LeftShoulder : j.RightShoulder;
    const world = this.qRoll.copy(this.qShoulder).multiply(M.rot[clav]);
    pose.local[clav].copy(M.rot[this.body.parent[clav]]).invert().multiply(world);
    fk(this.body, pose, M);
  }

  /**
   * An elbow strike aimed: the body turns (hips, then the spine) about the upright to carry the elbow round to the
   * target, the arm keeping the clip's shape and the feet held where they stand.
   */
  turnInto(pose: Pose, aim: Aim): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    const end = aim.limb[0] === 'l' ? j.LeftForeArm : j.RightForeArm;
    const P = aim.point;
    const whole: Record<number, number> = { [j.Hips]: 1, [j.Spine1]: 0.6, [j.Spine2]: 0.35, [j.Chest]: 0.15 };
    for (const [joint, share] of [
      [j.Hips, 0.4],
      [j.Spine1, 0.25],
      [j.Spine2, 0.2],
      [j.Chest, 0.15],
    ] as const) {
      fk(b, pose, M);
      // the turn still wanted, about the upright through the hips (the model faces +z)
      const C = M.pos[j.Hips],
        E = M.pos[end];
      const now = Math.atan2(E.x - C.x, E.z - C.z);
      const want = Math.atan2(P.x - C.x, P.z - C.z);
      let d = want - now;
      if (d > Math.PI) d -= 2 * Math.PI;
      if (d < -Math.PI) d += 2 * Math.PI;
      d = Math.max(-1, Math.min(1, d)) * aim.weight;
      // this joint's share of what is left of the whole turn
      const left = share / whole[joint];
      const world = this.pq1.setFromAxisAngle(Y_AXIS, d * left).multiply(M.rot[joint]);
      const parent = b.parent[joint];
      if (parent < 0) pose.local[joint].copy(world);
      else pose.local[joint].copy(M.rot[parent]).invert().multiply(world);
    }
    fk(b, pose, M);
  }

  /** the hand that is not striking held up at the chin, wherever the turn has taken the head */
  guardOff(pose: Pose, aim: Aim): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    fk(b, pose, M);
    const u = b.unit;
    const side = aim.limb[0] === 'l' ? -1 : 1;
    // the head's turn away from how it is built, so "in front of the face" turns with it
    const turn = this.pq1.copy(M.rot[j.Head]).multiply(this.pq2.copy(b.restWorldRot[j.Head]).invert());
    const g = this.pv.set(side * 0.065 * u, 0.03 * u, 0.17 * u).applyQuaternion(turn).add(M.pos[j.Head]);
    const H = M.pos[side > 0 ? j.LeftHand : j.RightHand];
    this.gloveAim.limb = side > 0 ? 'lh' : 'rh';
    this.gloveAim.point.copy(H).lerp(g, aim.weight);
    this.solver.reachOnPose(pose, M, this.gloveAim, true);
    fk(b, pose, M);
  }

  /**
   * The gloves closed and up in front of the face (the guard clip holds open hands at the chest): the fists from the
   * fighter's idle clip (`idle`, mirrored when it faces left), the hands brought in by `w` (1 all the way).
   */
  guardHands(pose: Pose, idle: Clip | null, mirrored: boolean, w = 1): void {
    if (idle && w > 0.5) {
      sampleClip(this.body, idle, 0, this.fistPose);
      if (mirrored) mirrorOf(this.body).apply(this.fistPose, this.fistPose);
      for (const i of this.fingers) pose.local[i].copy(this.fistPose.local[i]);
    }
    const j = this.body.j;
    const M = this.model;
    fk(this.body, pose, M);
    const head = M.pos[j.Head];
    const u = this.body.unit;
    for (const side of [1, -1]) {
      this.gloveAim.limb = side > 0 ? 'lh' : 'rh';
      this.gloveAim.point.set(head.x + side * 0.065 * u, head.y + 0.03 * u, head.z + 0.17 * u);
      if (w < 1) this.gloveAim.point.lerp(M.pos[side > 0 ? j.LeftHand : j.RightHand], 1 - w);
      this.solver.reachOnPose(pose, M, this.gloveAim, true);
      fk(this.body, pose, M);
    }
  }

  /** the face turned to look at a point (the fighter's own frame): the neck takes half, the head the rest */
  lookAt(pose: Pose, P: Vector3, w: number): void {
    const b = this.body;
    const j = b.j;
    const M = this.model;
    const target = this.lookP.copy(P);
    for (const [joint, share] of [
      [j.Neck1, 0.5],
      [j.Head, 1],
    ] as const) {
      fk(b, pose, M);
      // the face's way: forward as the head is built, turned as it is now
      const fwd = this.lookF
        .set(0, 0, 1)
        .applyQuaternion(this.pq2.copy(b.restWorldRot[j.Head]).invert())
        .applyQuaternion(M.rot[j.Head])
        .normalize();
      const want = this.lookW.subVectors(target, M.pos[j.Head]).normalize();
      this.pq1.setFromUnitVectors(fwd, want);
      this.pq3.copy(this.pqId).slerp(this.pq1, share * w);
      const world = this.pq3.multiply(M.rot[joint]);
      pose.local[joint].copy(M.rot[b.parent[joint]]).invert().multiply(world);
    }
    fk(b, pose, M);
  }

  /** each neck joint's bend capped at how far a neck goes (its twist left free) */
  neckLimit(pose: Pose): void {
    const b = this.body;
    const j = b.j;
    for (const [joint, child, lim] of [
      [j.Neck1, j.Neck2, NECK_BEND],
      [j.Neck2, j.Head, NECK_BEND * 0.5],
      [j.Head, j.HeadEnd, HEAD_BEND],
    ] as const) {
      const rest = b.restLocalRot[joint];
      const d = this.pq1.copy(rest).invert().multiply(pose.local[joint]);
      const ax = this.pv.copy(b.restLocalPos[child]).normalize();
      const t = d.x * ax.x + d.y * ax.y + d.z * ax.z;
      const twist = this.pq2.set(ax.x * t, ax.y * t, ax.z * t, d.w);
      if (twist.lengthSq() < 1e-10) twist.identity();
      else twist.normalize();
      const bend = this.pq3.copy(d).multiply(this.pq4.copy(twist).invert());
      const ang = 2 * Math.acos(Math.min(1, Math.abs(bend.w)));
      if (ang <= lim) continue;
      bend.slerpQuaternions(this.pqId, bend, lim / ang);
      pose.local[joint].copy(rest).multiply(bend).multiply(twist);
    }
  }

  /** the whole figure turned about the upright (rad) on the spot: the hips' rotation and their place */
  turnAbout(pose: Pose, rad: number): void {
    this.turnQ.setFromAxisAngle(Y_AXIS, rad);
    pose.local[this.body.j.Hips].premultiply(this.turnQ);
    pose.hips.applyQuaternion(this.turnQ);
  }

  /**
   * Planted feet: while the motion keeps a foot down (low and still), that foot holds its place on the floor and the
   * leg bends to keep it there, however the body slides; pushed too far, it steps after the body. Lifted, it moves as
   * the motion says. `grounded`: a standing state (off the floor, or turned round, the feet are let go); `x`, `depth`
   * where the fighter stands (world), `yaw` the way it faces (rad), `facing` its side (+1, -1).
   */
  plantFeet(pose: Pose, grounded: boolean, x: number, depth: number, yaw: number, facing: number): void {
    if (!grounded || facing !== this.plantFacing) {
      for (const f of this.feet) f.locked = f.has = false;
      this.plantFacing = facing;
      return;
    }
    const j = this.body.j;
    const c = Math.cos(yaw),
      sn = Math.sin(yaw);
    fk(this.body, pose, this.model);
    for (const f of this.feet) {
      const joint = f.side === 'l' ? j.LeftFoot : j.RightFoot;
      const m = this.pm.copy(this.model.pos[joint]);
      const restY = this.body.restWorldPos[joint].y;
      const low = m.y < restY + 0.035;
      const still = !f.has || m.distanceTo(f.prev) < 0.012;
      f.prev.copy(m);
      f.has = true;
      // where the motion puts the foot, in the world (across the line too: without the fighter's depth its feet
      // reached for the floor that far to one side)
      const W = this.pw.set(x + m.x * c + m.z * sn, m.y, depth - m.x * sn + m.z * c);
      if (!f.locked) {
        if (low && still) {
          f.locked = true;
          f.w.copy(W);
        }
        continue;
      }
      if (!low) {
        f.locked = false;
        continue;
      }
      // knocked out from under the body by a kick: it stays out a moment, then steps back
      if (f.stumble > 0) {
        f.stumble--;
        if (f.stumble < 10) f.w.lerp(W, 0.15);
      }
      // pushed away from it: the foot catches up a step at a time
      else if (f.w.distanceTo(W) > 0.12) f.w.lerp(W, 0.3);
      const dx = f.w.x - x,
        dz = f.w.z - depth;
      this.plantAim.limb = f.side === 'l' ? 'lf' : 'rf';
      this.plantAim.point.set(dx * c - dz * sn, f.w.y, dx * sn + dz * c);
      this.solver.reachOnPose(pose, this.model, this.plantAim, true);
      fk(this.body, pose, this.model);
    }
  }
}
