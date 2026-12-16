// The motion-capture layer: one base clip at a time (the idle, the footwork, the guard, a get-up,
// the win), played on its own clock and cross-faded into the next, mirrored when the fighter faces
// left. The fight's own layers (the strike's aim, the springs, the rag-doll) go on top of it.
import { Quaternion } from 'three/webgpu';
import type { Body } from './fightBody';
import { sampleClip, sharedClip, type Clip } from './fightClips';
import { Pose } from './fightPose';
import { mirrorOf } from './fightMoveClips';

export interface BasePlay {
  name: string;
  loop?: boolean;
  /** playback speed (1 = as captured) */
  rate?: number;
  /** cross-fade frames into it */
  fade?: number;
  /** a still: the clip held at this fraction of its length */
  hold?: number;
  /** a window of the clip (fractions) stretched over `frames` game frames from the moment it starts */
  from?: number;
  to?: number;
  frames?: number;
  /**
   * the body above the hips from this clip instead, looping on a clock of its own that goes on across clips: a walk's
   * or a side step's legs under the fighter's own stance (so the upper body does not pop
   * from one stance to another)
   */
  upper?: string;
}

export class Motion {
  private clip: Clip | null = null;
  private play: BasePlay | null = null;
  private t = 0;
  private frame = 0;
  private fadeLeft = 0;
  private fadeLen = 0;
  private readonly from: Pose;
  private readonly last: Pose;
  private hasLast = false;
  /** the upper body's clip clock (s), and the joints it moves: the spine's first and all above it */
  private upperT = 0;
  private upperName: string | null = null;
  private readonly upperPose: Pose;
  private readonly spine: number;
  private readonly above: number[] = [];
  private readonly q = new Quaternion();

  constructor(readonly body: Body) {
    this.from = new Pose(body.n);
    this.last = new Pose(body.n);
    this.upperPose = new Pose(body.n);
    const hips = body.j.Hips;
    this.spine = body.names.findIndex((n, i) => body.parent[i] === hips && /spine/i.test(n));
    for (let i = 0; i < body.n; i++) {
      for (let p = body.parent[i]; p >= 0; p = body.parent[p]) {
        if (p === this.spine) {
          this.above.push(i);
          break;
        }
      }
    }
  }

  get current(): string | null {
    return this.play?.name ?? null;
  }

  /** start (or keep playing) a base clip; false when it is not loaded */
  set(p: BasePlay): boolean {
    if (
      this.play &&
      this.play.name === p.name &&
      this.play.hold === p.hold &&
      this.play.from === p.from
    ) {
      this.play = { ...this.play, rate: p.rate ?? this.play.rate };
      return !!this.clip;
    }
    const clip = sharedClip(p.name);
    if (!clip) return false;
    if (this.hasLast) {
      this.from.copy(this.last);
      this.fadeLen = this.fadeLeft = p.fade ?? 6;
    }
    this.clip = clip;
    // a copy: a caller that reuses one request record (the wasm host's adapter) and changes it in place
    // must not change the play held here, or the next change compares the record with itself
    this.play = { ...p };
    this.t = p.loop && p.name === this.upperName ? this.upperT : 0;
    this.frame = 0;
    return true;
  }

  /** drop the base clip (the key poses take over); the next clip fades in from the last pose */
  clear(): void {
    this.play = null;
    this.clip = null;
  }

  /** the clip time the next step plays (seconds) */
  private timeNow(): number {
    const c = this.clip;
    const p = this.play;
    if (!c || !p) return 0;
    if (p.hold !== undefined) return c.duration * p.hold;
    if (p.frames)
      return (
        c.duration *
        ((p.from ?? 0) + ((p.to ?? 1) - (p.from ?? 0)) * Math.min(1, this.frame / p.frames))
      );
    return p.loop ? this.t % c.duration : Math.min(this.t, c.duration);
  }

  /** how far forward the clip's own hips have travelled (m, on this body) at the moment the next step plays */
  rootZ(): number {
    const c = this.clip;
    if (!c || !this.play) return 0;
    let f = this.timeNow() * c.fps;
    const last = c.frames - 1;
    if (c.loop) f = ((f % last) + last) % last;
    else f = Math.min(Math.max(f, 0), last);
    const f0 = Math.floor(f);
    const f1 = Math.min(f0 + 1, last);
    const w = f - f0;
    return (
      (c.root[f0 * 3 + 2] * (1 - w) + c.root[f1 * 3 + 2] * w) * (this.body.hipsY / c.restHipsY)
    );
  }

  /** where the clip's own hips start on the floor (m, on this body): the first frame it plays */
  rootStart(out: { x: number; z: number }): { x: number; z: number } {
    const c = this.clip;
    const p = this.play;
    if (!c || !p) return Object.assign(out, { x: 0, z: 0 });
    const t = p.hold !== undefined ? c.duration * p.hold : c.duration * (p.from ?? 0);
    const f = Math.min(Math.max(t * c.fps, 0), c.frames - 1);
    const f0 = Math.floor(f),
      f1 = Math.min(f0 + 1, c.frames - 1),
      w = f - f0;
    const s = this.body.hipsY / c.restHipsY;
    out.x = (c.root[f0 * 3] * (1 - w) + c.root[f1 * 3] * w) * s;
    out.z = (c.root[f0 * 3 + 2] * (1 - w) + c.root[f1 * 3 + 2] * w) * s;
    return out;
  }

  /** the fighter moved forward by dz with its body: the poses faded from stay where they were drawn */
  shiftFrom(dz: number): void {
    this.from.hips.z -= dz;
    this.last.hips.z -= dz;
  }

  /**
   * advance one game frame (60 a second) and write the pose; shiftZ: the part of the clip's forward
   * travel the fighter has taken on itself (taken off the hips before any fade, so the fade is in one place)
   */
  step(out: Pose, mirrored: boolean, advance = true, shiftZ = 0): void {
    const c = this.clip;
    const p = this.play;
    if (!c || !p) return;
    sampleClip(this.body, c, this.timeNow(), out);
    if (mirrored) mirrorOf(this.body).apply(out, out);
    out.hips.z -= shiftZ;
    this.upperOn(out, p, mirrored, advance);
    if (this.fadeLeft > 0) {
      out.blend(this.from, out, 1 - this.fadeLeft / (this.fadeLen + 1));
      if (advance) this.fadeLeft--;
    }
    if (advance) {
      this.t += (p.rate ?? 1) / 60;
      this.frame++;
    }
    this.last.copy(out);
    this.hasLast = true;
  }

  /**
   * The body above the hips from the play's `upper` clip: the spine turned so the upper body stands in the world as the
   * stance has it (on the walk's hips), the rest as the stance has it. Its clock goes on through every clip; playing
   * that clip itself, it is that clip's clock.
   */
  private upperOn(out: Pose, p: BasePlay, mirrored: boolean, advance: boolean): void {
    if (p.loop && (p.name === this.upperName || p.name === p.upper)) {
      // (the stance itself: its clock is this one)
      this.upperName = p.name;
      if (advance) this.upperT = this.t + (p.rate ?? 1) / 60;
      return;
    }
    const uc = p.upper ? sharedClip(p.upper) : null;
    if (!uc || this.spine < 0) return;
    if (p.upper !== undefined && this.upperName !== p.upper) this.upperName = p.upper;
    const U = this.upperPose;
    sampleClip(this.body, uc, this.upperT % uc.duration, U);
    if (mirrored) mirrorOf(this.body).apply(U, U);
    const h = this.body.j.Hips;
    // the spine's own turn in the world as the stance has it: (walk hips)^-1 (stance hips) (stance spine)
    this.q.copy(out.local[h]).invert().multiply(U.local[h]).multiply(U.local[this.spine]);
    out.local[this.spine].copy(this.q);
    for (const k of this.above) out.local[k].copy(U.local[k]);
    if (advance) this.upperT += 1 / 60;
  }

  /** the pose last written (to fade from when something else takes over) */
  remember(pose: Pose): void {
    this.last.copy(pose);
    this.hasLast = true;
  }
}

/** where in a get-up clip the body actually rises: from leaving the floor to standing (fractions) */
export function riseWindow(c: Clip): { from: number; to: number } {
  const n = c.frames;
  const ys: number[] = [];
  for (let f = 0; f < n; f++) ys.push(c.root[f * 3 + 1]);
  const lo = Math.min(...ys),
    hi = Math.max(...ys);
  let a = 0;
  while (a < n - 1 && ys[a + 1] < lo + 0.06 * (hi - lo) + 0.02) a++;
  let b = a;
  while (b < n - 1 && ys[b] < lo + 0.93 * (hi - lo)) b++;
  return { from: Math.max(0, a - 3) / (n - 1), to: Math.min(n - 1, b + 6) / (n - 1) };
}
