// The physics layer on top of the motion: every blow pushes the part of the body it lands on, in
// the direction it came from, through damped springs on the joints (the head whips, the chest folds,
// a knee buckles, the arms fly), and the springs bring it back. A turn per joint, added in the
// character's frame on top of whatever the clip or the key poses say. Moved from Fight Lab unchanged; the
// game gives it its random numbers.
import { Vector3 } from 'three/webgpu';
import type { Body } from './fightBody';
import { addTurn, type Pose } from './fightPose';

interface Spring3 {
  joint: number;
  /** yaw, pitch, roll (degrees) and their speeds */
  x: Vector3;
  v: Vector3;
  /** how stiff this joint springs back (1 = the base) */
  stiff: number;
}

export class ImpactLayer {
  private readonly s: Spring3[];
  private readonly by = new Map<number, Spring3>();

  constructor(
    readonly body: Body,
    /** the random numbers (a game's own seeded sequence); Math.random without */
    private readonly random: () => number = Math.random,
  ) {
    const j = body.j;
    const mk = (joint: number, stiff: number): Spring3 => ({ joint, x: new Vector3(), v: new Vector3(), stiff });
    this.s = [
      mk(j.Hips, 1.4), mk(j.Spine2, 1), mk(j.Chest, 0.9), mk(j.Neck1, 0.8), mk(j.Head, 0.7),
      mk(j.LeftShoulder, 0.8), mk(j.RightShoulder, 0.8), mk(j.LeftArm, 0.6), mk(j.RightArm, 0.6),
      mk(j.LeftForeArm, 0.7), mk(j.RightForeArm, 0.7), mk(j.LeftLeg, 1.2), mk(j.RightLeg, 1.2), mk(j.LeftShin, 1.1), mk(j.RightShin, 1.1),
    ];
    for (const sp of this.s) this.by.set(sp.joint, sp);
  }

  private kick(joint: number, yaw: number, pitch: number, roll: number): void {
    const sp = this.by.get(joint);
    if (!sp) return;
    sp.v.x += yaw;
    sp.v.y += pitch;
    sp.v.z += roll;
    // a head start, so the blow shows on the frame it lands (the impact freeze holds it there)
    sp.x.x += yaw * 0.045;
    sp.x.y += pitch * 0.045;
    sp.x.z += roll * 0.045;
  }

  /**
   * A blow: where (0 head, 1 body, 2 legs), how hard (0..1, after the fighter's weight), from which
   * side (+1 the fighter's left, -1 its right, 0 straight on), rising (an uppercut lifts the chin).
   * `leg` +1 the left leg was struck, -1 the right.
   */
  hit(zone: number, k: number, side: number, rising: boolean, leg = 1): void {
    const j = this.body.j;
    const r = () => 0.7 + 0.6 * this.random();
    if (zone === 0) {
      // the head snaps back and turns away from the fist; the chest follows; the arms fly up and out
      const up = rising ? 1.6 : 1;
      this.kick(j.Head, -side * 520 * k, -600 * k * up, side * 260 * k);
      this.kick(j.Neck1, -side * 260 * k, -380 * k * up, side * 140 * k);
      this.kick(j.Chest, -side * 140 * k, -260 * k, side * 80 * k);
      this.kick(j.LeftArm, 0, -300 * k * r(), 260 * k * r());
      this.kick(j.RightArm, 0, -300 * k * r(), -260 * k * r());
      this.kick(j.LeftForeArm, 0, 240 * k * r(), 0);
      this.kick(j.RightForeArm, 0, 240 * k * r(), 0);
    } else if (zone === 1) {
      // the body folds over the blow, the head drops toward it, the arms come in
      this.kick(j.Spine2, -side * 160 * k, 520 * k, side * 120 * k);
      this.kick(j.Chest, -side * 120 * k, 380 * k, side * 90 * k);
      this.kick(j.Head, 0, 300 * k, 0);
      this.kick(j.Hips, 0, -160 * k, 0);
      this.kick(j.LeftArm, 0, 220 * k * r(), -160 * k * r());
      this.kick(j.RightArm, 0, 220 * k * r(), 160 * k * r());
    } else {
      // the struck knee buckles, the hips drop toward it, the upper body catches its balance
      const shin = leg > 0 ? j.LeftShin : j.RightShin;
      const thigh = leg > 0 ? j.LeftLeg : j.RightLeg;
      this.kick(shin, 0, -420 * k, 0);
      this.kick(thigh, 0, 300 * k, leg * 120 * k);
      this.kick(j.Hips, 0, 140 * k, -leg * 220 * k);
      this.kick(j.Chest, 0, 120 * k, leg * 200 * k);
      this.kick(j.LeftArm, 0, 0, 280 * k * r());
      this.kick(j.RightArm, 0, 0, -280 * k * r());
    }
  }

  /** a blow taken on the guard: the arms give, the body rocks a little */
  block(k: number): void {
    const j = this.body.j;
    this.kick(j.LeftForeArm, 0, -260 * k, 0);
    this.kick(j.RightForeArm, 0, -260 * k, 0);
    this.kick(j.Chest, 0, -200 * k, 0);
    this.kick(j.Head, 0, -160 * k, 0);
  }

  /** the striker's own recoil on contact */
  recoil(k: number): void {
    const j = this.body.j;
    this.kick(j.Chest, 0, -120 * k, 0);
    this.kick(j.Head, 0, -80 * k, 0);
  }

  step(dt: number, stiffness: number, damping: number, frozen: boolean): void {
    if (frozen) return; // the impact freeze holds the reaction where it is
    for (const sp of this.s) {
      // a = -k x - c v, stepped semi-implicitly
      const k = stiffness * sp.stiff;
      sp.v.x += (-k * sp.x.x - damping * sp.v.x) * dt;
      sp.v.y += (-k * sp.x.y - damping * sp.v.y) * dt;
      sp.v.z += (-k * sp.x.z - damping * sp.v.z) * dt;
      sp.x.addScaledVector(sp.v, dt);
    }
  }

  apply(pose: Pose): void {
    for (const sp of this.s) {
      if (sp.x.lengthSq() < 1e-4) continue;
      addTurn(this.body, pose, sp.joint, sp.x.x, sp.x.y, sp.x.z);
    }
  }

  clear(): void {
    for (const sp of this.s) {
      sp.x.set(0, 0, 0);
      sp.v.set(0, 0, 0);
    }
  }
}
