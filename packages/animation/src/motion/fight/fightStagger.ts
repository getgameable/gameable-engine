// The partial rag-doll: a big blow that leaves the body standing throws everything above the knees
// loose for a moment. The part that was struck flies the way the blow went, the chest bends over
// the hips, the arms swing on their own weight, while the legs keep the motion and the feet stay
// where they stand. Then the body takes itself back: a pull toward the motion that grows until the
// two are one again. The rag-doll's 19 points do the physics; the result is laid onto the motion's
// pose joint by joint, so the clip's own detail (the hands, the twist of each bone) stays. Moved from Fight Lab
// unchanged.
import { Quaternion, Vector3 } from 'three/webgpu';
import { R, Ragdoll, type RagdollOptions } from './fightRagdoll';
import type { Body } from './fightBody';
import { basis, fk, ModelPose, type Aim, type Pose, type Solver } from './fightPose';

const DT = 1 / 60;
/** frames fully loose, frames to take the body back, frames to fade out */
const LIMP = 9;
const RECOVER = 28;
const FADE = 12;
/** how firmly each point is held to the motion (times the pull): the hips most, the head and hands least */
const FIRM = [4, 2, 1, 0.8, 0.6, 1, 0.7, 0.5, 1, 0.7, 0.5, 4, 1, 1, 1, 4, 1, 1, 1];
/** of the loose body, how much the pelvis takes: its turn (share), how far it moves across and down (m) */
const PELVIS_TURN = 0.35;
const PELVIS_SHIFT = 0.08;
const PELVIS_DROP = 0.06;

export interface Blow {
  /** the point struck (R.head, R.chest ...) */
  at: number;
  /** its speed (m/s, world) */
  v: Vector3;
}

export class Stagger {
  readonly rag: Ragdoll;
  /** frames since the blow; -1 when the body is its own again */
  age = -1;
  private readonly targets = Array.from({ length: R.N }, () => new Vector3());
  private readonly pull = new Array<number>(R.N).fill(0);
  private readonly mp = Array.from({ length: R.N }, () => new Vector3());
  private readonly M: ModelPose;
  private readonly feet = [new Vector3(), new Vector3()];
  private readonly foot: Aim = { limb: 'lf', point: new Vector3(), weight: 1 };
  private readonly qa = new Quaternion();
  private readonly qb = new Quaternion();
  private readonly id = new Quaternion();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly c = new Vector3();
  private readonly d = new Vector3();

  constructor(readonly body: Body, options: RagdollOptions = {}) {
    this.rag = new Ragdoll(body, options);
    this.M = new ModelPose(body.n);
  }

  get active(): boolean {
    return this.age >= 0;
  }

  /** the body as it stands now (world), struck */
  start(world: Vector3[], blows: Blow[]): void {
    this.rag.startLoose(world);
    for (const b of blows) this.rag.push(b.at, b.v.x, b.v.y, b.v.z, DT);
    this.age = 0;
  }

  stop(): void {
    this.age = -1;
  }

  /** one frame of physics, pulled toward where the motion has the body now (world joints) */
  step(world: Vector3[], gravity: number): void {
    if (this.age < 0) return;
    this.age++;
    for (let k = 0; k < R.N; k++) this.rag.pointOf(k, world, this.targets[k]);
    const t = Math.max(0, Math.min(1, (this.age - LIMP) / RECOVER));
    const base = 0.006 + 0.16 * t * t;
    for (let k = 0; k < R.N; k++) this.pull[k] = Math.min(0.6, base * FIRM[k]);
    this.rag.step(DT, gravity, 0.95, { targets: this.targets, pull: this.pull });
    if (this.age > LIMP + RECOVER + FADE) this.age = -1;
  }

  /** how much of the loose body shows (1 until it fades back into the motion) */
  weight(): number {
    if (this.age < 0) return 0;
    const t = (this.age - LIMP - RECOVER) / FADE;
    return t <= 0 ? 1 : Math.max(0, 1 - t * t * (3 - 2 * t));
  }

  /**
   * Lay the loose body onto the pose: the hips, the bend of the chest, the head, each arm turned to
   * where the points are; the feet put back where the motion had them. The fighter stands at
   * (rootX, rootY) facing +-1.
   */
  apply(pose: Pose, rootX: number, rootY: number, facing: number, solver: Solver, rootZ = 0, turn = 0): void {
    const w = this.weight();
    if (w <= 0) return;
    const body = this.body;
    const j = body.j;
    const M = this.M;
    const P = this.mp;
    // the points into the fighter's own frame
    const th = (facing * Math.PI) / 2 + turn;
    const c = Math.cos(th), s = Math.sin(th);
    for (let k = 0; k < R.N; k++) {
      const p = this.rag.drawnPoint(k);
      const x = p.x - rootX, z = p.z - rootZ;
      P[k].set(x * c - z * s, p.y - rootY, x * s + z * c);
    }
    fk(body, pose, M);
    this.feet[0].copy(M.pos[j.LeftFoot]);
    this.feet[1].copy(M.pos[j.RightFoot]);
    // the hips: a little of the turn of the lower torso, and of where the pelvis went (a few
    // centimetres): the legs stand under them; the chest above takes the rest of the turn
    this.frameTurn(
      this.a.subVectors(M.pos[j.Spine2], M.pos[j.Hips]), this.b.subVectors(M.pos[j.LeftLeg], M.pos[j.RightLeg]),
      this.c.subVectors(P[R.spine], P[R.pelvis]), this.d.subVectors(P[R.lHip], P[R.rHip]),
      w * PELVIS_TURN, pose, j.Hips,
    );
    const shift = this.a.subVectors(P[R.pelvis], M.pos[j.Hips]);
    const across = Math.hypot(shift.x, shift.z);
    if (across > PELVIS_SHIFT) shift.multiplyScalar(PELVIS_SHIFT / across);
    shift.y = Math.max(-PELVIS_DROP, Math.min(0.02, shift.y));
    pose.hips.addScaledVector(shift, w);
    fk(body, pose, M);
    // the chest over the hips: half its bend at the spine, the rest at the chest
    for (const [joint, share] of [[j.Spine2, 0.5], [j.Chest, 1]] as const) {
      this.frameTurn(
        this.a.subVectors(M.pos[j.Neck1], M.pos[j.Spine2]), this.b.subVectors(M.pos[j.LeftArm], M.pos[j.RightArm]),
        this.c.subVectors(P[R.neck], P[R.spine]), this.d.subVectors(P[R.lSh], P[R.rSh]),
        w * share, pose, joint,
      );
      fk(body, pose, M);
    }
    // the head
    this.swing(pose, j.Neck1, this.a.copy(M.pos[j.Head]).lerp(M.pos[j.HeadEnd], 0.5).sub(M.pos[j.Neck1]), this.b.subVectors(P[R.head], P[R.neck]), w);
    // the arms, each bone to where its points are
    for (const [top, mid, end, pS, pE, pH] of [
      [j.LeftArm, j.LeftForeArm, j.LeftHand, R.lSh, R.lEl, R.lHa],
      [j.RightArm, j.RightForeArm, j.RightHand, R.rSh, R.rEl, R.rHa],
    ]) {
      this.swing(pose, top, this.a.subVectors(M.pos[mid], M.pos[top]), this.b.subVectors(P[pE], P[pS]), w);
      this.swing(pose, mid, this.a.subVectors(M.pos[end], M.pos[mid]), this.b.subVectors(P[pH], P[pE]), w);
    }
    // the feet stay where the motion put them
    for (let k = 0; k < 2; k++) {
      this.foot.limb = k === 0 ? 'lf' : 'rf';
      this.foot.point.copy(this.feet[k]);
      solver.reachOnPose(pose, M, this.foot, true);
      fk(body, pose, M);
    }
  }

  /** turn a joint (in the model frame) so the frame (dirA, poleA) becomes (dirB, poleB), by w */
  private frameTurn(dirA: Vector3, poleA: Vector3, dirB: Vector3, poleB: Vector3, w: number, pose: Pose, joint: number): void {
    basis(dirA, poleA, this.qa);
    basis(dirB, poleB, this.qb);
    const d = this.qb.multiply(this.qa.invert());
    if (w < 1) d.slerpQuaternions(this.id, d, w);
    this.turnJoint(pose, joint, d);
  }

  /** turn a joint so its bone's direction `from` swings to `to` (model frame), by w */
  private swing(pose: Pose, joint: number, from: Vector3, to: Vector3, w: number): void {
    if (from.lengthSq() < 1e-10 || to.lengthSq() < 1e-10) return;
    const d = this.qb.setFromUnitVectors(from.normalize(), to.normalize());
    if (w < 1) d.slerpQuaternions(this.id, d, w);
    this.turnJoint(pose, joint, d);
    fk(this.body, pose, this.M);
  }

  /** a turn in the model frame applied to one joint: local = inverse(parent) * d * world */
  private turnJoint(pose: Pose, joint: number, d: Quaternion): void {
    const M = this.M;
    const par = this.body.parent[joint];
    const world = this.qa.copy(d).multiply(M.rot[joint]);
    if (par < 0) pose.local[joint].copy(world);
    else pose.local[joint].copy(M.rot[par]).invert().multiply(world);
  }
}
