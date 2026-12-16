// The shared camera: from the side, between the two, pulled back as they part, raised when they
// fly; never still (a slow hand-held drift), shaking on heavy hits, leaning in on a knockout. Moved from Fight Lab
// unchanged: the fighters behind `Subject`, the ring behind `Ring`.
import { Vector3, type Object3D, type PerspectiveCamera } from 'three/webgpu';

/** the lens: its angle, how high it rides, how near it comes, its fisheye (drawn by the game's own pass) */
export interface Lens {
  /** the angle seen top to bottom (degrees) */
  fov: number;
  /** 3D: how far over the shot's own height the camera rides (m) */
  lift: number;
  /** how near the camera comes, as a share of the distance it keeps with the 30-degree lens */
  near: number;
  /** the barrel: 0 none; 0.1 slight; 0.3 strong */
  fisheye: number;
}

/**
 * The 3D fight's lens (the default, chosen from four options as option D): 80 degrees, the camera low (1.1 m up),
 * near, a fisheye
 */
export const LENS_3D: Lens = { fov: 80, lift: -0.2, near: 0.46, fisheye: 0.3 };
/** the flat ring's (side-on) lens: its room is built round it */
export const LENS_FLAT: Lens = { fov: 30, lift: 1.0, near: 1, fisheye: 0 };

/** what the camera reads of a fighter */
export interface Subject {
  /** along the fight's line (m), across it, up off the floor (a jump), and the way it faces (+1, -1) */
  readonly x: number;
  readonly depth: number;
  readonly y: number;
  readonly facing: number;
  /** out of the fight (a rumble's knocked out) */
  readonly ko: boolean;
  /** the body's scale (its drawn height over the clips' own) */
  readonly scale: number;
  /** the head's height off the floor (m) */
  readonly headY: number;
  /** how high it is: a jump, or a thrown body's highest point above standing height (m, 0 on its feet) */
  readonly lift: number;
}

/** the ring the camera works in: the fight's line between walls (2D) or an open floor with ropes (3D) */
export interface Ring {
  readonly space: '2d' | '3d';
  /** how far along the line the fight may go (m from the middle) */
  readonly half: number;
  /** 3D: the ropes' line from the floor's middle (m), how many sides the ring has, and each side's outward normal */
  readonly ropeLine: number;
  readonly sides: number;
  sideNormal(k: number): readonly [number, number];
}

/**
 * A rumble: one locked-off camera over the whole ring, a little wider; the fighters' lens, still
 */
/**
 * One on one, a knockdown: the camera glides out to a wide shot and back in (a different view adds dynamics; a move
 * in and out instead of a cut is less jarring): turned off the fight camera's side by `turn` (radians, the same side
 * of the line, so left and right stay), `dist` from the fighters and `height` up, within `reach` of the ring's middle
 * (the hall's clutter lies past 10 m: the environment session), a wider lens
 */
/**
 * One on one in the ring: the fight camera stays this far inside the ropes (m), nearer the fighters when it must, but
 * no nearer than `MIN_NEAR` to the middle of the shot (by the ropes its lens D shot stood outside them, a corner post
 * filling a third of the picture)
 */
const ROPE_ROOM_CAM = 0.45;
/** a body on the ground: how far the shot's aim comes down, and the camera itself (m) */
const GROUND_LOOK = 0.4;
const GROUND_CAM = 0.2;
const MIN_NEAR = 1.6;
const WIDE = { turn: 0.7, dist: 7.5, height: 3.4, reach: 9.5, fov: 64 };
const RUMBLE_SHOT = { pos: new Vector3(0, 4.6, 7.4), look: new Vector3(0, 0.1, 0.2), fov: 66 };
/** how long the camera takes to glide out to the wide shot or the rumble's, and back in (s) */
const GLIDE_OUT = 0.8;
const GLIDE_IN = 1.1;
const ease = (x: number) => x * x * (3 - 2 * x);

export class FightCamera<S extends Subject = Subject> {
  /**
   * @param ring The ring (read live: a game that changes space or size changes the shot).
   * @param random The random numbers for the hand's jitter and the wide shot's side (Math.random without).
   */
  constructor(
    private readonly ring: Ring,
    private readonly random: () => number = Math.random,
  ) {}

  private readonly look = new Vector3(0, 1, 0);
  private readonly pos = new Vector3(0, 1.4, 7);
  private readonly want = new Vector3();
  private readonly wantLook = new Vector3();
  private shakeAmt = 0;
  private time = 0;
  /** 0..1: lean in (the knockout) */
  closeUp = 0;
  /** the lens: its angle, how high it rides in 3D, how near it comes, its fisheye (render/lens.ts) */
  lens: Lens = { ...LENS_3D };
  /** the fisheye this frame's shot is drawn with (none in the flat ring) */
  fisheye = 0;
  /** seconds left of the wide shot, which way off the fight camera it is turned, and how far the camera has glided to it (0..1) */
  private wide = 0;
  private wideSide = 1;
  private wideAmt = 0;
  /** how far the camera has glided to the rumble's shot over the ring (0..1) */
  private ringAmt = 0;
  private readonly glidePos = new Vector3();
  private readonly glideLook = new Vector3();

  /** one on one: glide out to the wide shot and hold it this long (a knockdown), then glide back in */
  wideFor(seconds: number): void {
    // (already out there or on the way: the same side, so it does not swing across)
    if (this.wideAmt === 0) this.wideSide = this.random() < 0.5 ? -1 : 1;
    this.wide = seconds;
  }
  /** the winner celebrating: the camera goes in close on it, low, from its front */
  hero: S | null = null;
  private heroAmt = 0;
  private lastHero: S | null = null;
  private readonly heroPos = new Vector3();
  private readonly heroLook = new Vector3();

  /** the fight camera moved in toward the middle of its shot, along its view, until it is inside the ropes */
  private insideRopes(): void {
    const p = this.camPos, c = this.camLook;
    let t = 0;
    for (let k = 0; k < this.ring.sides; k++) {
      const [nx, nz] = this.ring.sideNormal(k);
      const over = p.x * nx + p.z * nz - (this.ring.ropeLine - ROPE_ROOM_CAM);
      const toward = (p.x - c.x) * nx + (p.z - c.z) * nz;
      if (over > 0 && toward > 1e-3) t = Math.max(t, over / toward);
    }
    if (t <= 0) return;
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    t = Math.min(t, Math.max(0, 1 - MIN_NEAR / Math.max(d, 1e-3)));
    p.x -= (p.x - c.x) * t;
    p.z -= (p.z - c.z) * t;
  }

  shake(amount: number): void {
    this.shakeAmt = Math.min(0.12, this.shakeAmt + amount);
  }

  private readonly camPos = new Vector3();
  private readonly camLook = new Vector3();
  /** the lens as set up, and as it is now (a rumble held back by the ropes opens it wider) */
  private baseFov = 0;
  private fovNow = 0;

  /** line: the fight's line in the world (3D: turned and moved on the floor); the shot is worked out along it */
  /** `along`: a fighter's place along `line` (a rumble played: the player's own line); its x one on one */
  update(
    cam: PerspectiveCamera,
    a: S,
    b: S,
    dt: number,
    snap = false,
    line?: Object3D,
    all?: readonly S[],
    along: (f: S) => number = (f) => f.x,
  ): void {
    this.time += dt;
    const lens = this.ring.space === '3d' ? this.lens : LENS_FLAT;
    this.fisheye = lens.fisheye;
    if (!this.fovNow) this.fovNow = lens.fov;
    this.baseFov = lens.fov;
    // everyone in the shot: the two, or (a rumble) all of them still standing
    const group = all ? all.filter((f) => !f.ko).concat(all.filter((f) => f.ko).slice(0, all.length > 0 && all.every((f) => f.ko) ? 1 : 0)) : [a, b];
    const xs = group.length ? group.map(along) : [along(a), along(b)];
    const ax = Math.min(...xs), bx = Math.max(...xs);
    const cx = (ax + bx) / 2;
    const zs = all ? group.map((f) => f.depth) : [0];
    const gap = Math.abs(ax - bx) + (Math.max(...zs) - Math.min(...zs)) * 0.8;
    // how high anyone is: a jump, or a thrown body's highest point above standing height
    const height = (f: S) => f.lift;
    const up = Math.max(height(a), height(b));
    // on the ground (a ground and pound, a body down): the shot comes down so the one underneath stays in it (a small
    // change, so the one on the ground is not cut off at the frame's edge), 0 with both heads up, 1 with one at the
    // floor
    const low = Math.min(a.headY, b.headY);
    const ground = Math.max(0, Math.min(1, (1.25 - low) / 0.7));
    const narrow = Math.max(1, 1.5 / cam.aspect);
    let dist = Math.min(10.5, Math.max(4.6, 3.3 + gap * 1.15 + up * 1.1)) * narrow;
    dist *= (1 - 0.3 * this.closeUp) * lens.near;
    const halfW = dist * Math.tan((this.baseFov * Math.PI) / 360) * cam.aspect;
    const room = this.ring.half + 0.6 - halfW;
    const x = room > 0 ? Math.max(-room, Math.min(room, cx)) : 0;
    const ly = 0.95 + Math.min(1.1, up * 0.6) - 0.15 * this.closeUp - GROUND_LOOK * ground;
    this.wantLook.set(x, ly, 0);
    this.want.set(x, ly + 0.35 + dist * 0.04 + (GROUND_LOOK - GROUND_CAM) * ground, dist);
    // 3D: higher, looking down onto the floor, so a step off the line reads as moving across it
    if (this.ring.space === '3d') {
      this.want.y += lens.lift;
      this.want.z += 0.6;
      this.wantLook.y -= 0.15;
    }
    // the hero shot: close, a little low, from the side it turned its front to
    if (this.hero) this.lastHero = this.hero;
    this.heroAmt += ((this.hero ? 1 : 0) - this.heroAmt) * Math.min(1, dt * 2.2);
    const h = this.lastHero;
    if (h && this.heroAmt > 0.001) {
      const s = h.scale;
      this.heroLook.set(along(h) + h.facing * 0.15, 1.2 * s, 0);
      this.heroPos.set(along(h) + h.facing * 1.1, 1.05 * s, 2.7);
      const e = this.heroAmt * this.heroAmt * (3 - 2 * this.heroAmt);
      this.want.lerp(this.heroPos, e);
      this.wantLook.lerp(this.heroLook, e);
    }
    if (!Number.isFinite(this.want.z) || !Number.isFinite(this.want.y)) return;
    // after anything odd (a bad frame), start again from where it should be
    const k = snap || !Number.isFinite(this.pos.z + this.look.y) ? 1 : 1 - Math.exp(-dt * 5);
    this.look.lerp(this.wantLook, k);
    this.pos.lerp(this.want, k);
    // a slow drift, a hand holding it
    const t = this.time;
    const drift = 0.02;
    this.camPos.set(
      this.pos.x + Math.sin(t * 0.37) * drift * 3 + (this.random() - 0.5) * this.shakeAmt,
      this.pos.y + Math.sin(t * 0.53) * drift + (this.random() - 0.5) * this.shakeAmt,
      this.pos.z + Math.sin(t * 0.29) * drift * 2,
    );
    this.camLook.set(this.look.x + Math.sin(t * 0.41) * drift, this.look.y, this.look.z);
    if (line) {
      this.camPos.applyMatrix4(line.matrixWorld);
      this.camLook.applyMatrix4(line.matrixWorld);
    }
    this.fovNow += (this.baseFov - this.fovNow) * (snap ? 1 : 1 - Math.exp(-dt * 4));
    let fov = this.fovNow;
    if (!all && this.ring.space === '3d') this.insideRopes();
    // the wide shot: round the fighters on an arc, out and up, and back the same way
    const wideOn = this.wide > 0 && !all && this.ring.space === '3d';
    this.wide = Math.max(0, this.wide - dt);
    this.wideAmt = snap ? (wideOn ? 1 : 0) : Math.max(0, Math.min(1, this.wideAmt + (wideOn ? dt / GLIDE_OUT : -dt / GLIDE_IN)));
    if (this.wideAmt > 0) {
      const e = ease(this.wideAmt);
      const c = this.camLook;
      const a0 = Math.atan2(this.camPos.x - c.x, this.camPos.z - c.z);
      const d0 = Math.hypot(this.camPos.x - c.x, this.camPos.z - c.z);
      const a = a0 + this.wideSide * WIDE.turn * e, d = d0 + (WIDE.dist - d0) * e;
      const p = this.glidePos.set(c.x + d * Math.sin(a), this.camPos.y + (WIDE.height - this.camPos.y) * e, c.z + d * Math.cos(a));
      const r = Math.hypot(p.x, p.z);
      if (r > WIDE.reach) {
        p.x *= WIDE.reach / r;
        p.z *= WIDE.reach / r;
      }
      this.camPos.copy(p);
      this.camLook.y += (0.8 - this.camLook.y) * e;
      fov += (WIDE.fov - fov) * e;
    }
    // the rumble's shot over the ring, on the floor itself, held as a hand holds it; glided to (the player out) and from
    const ringOn = !!all && this.ring.space === '3d';
    this.ringAmt = snap ? (ringOn ? 1 : 0) : Math.max(0, Math.min(1, this.ringAmt + (ringOn ? dt / GLIDE_OUT : -dt / GLIDE_IN)));
    if (this.ringAmt > 0) {
      const e = ease(this.ringAmt);
      const p = this.glidePos.copy(RUMBLE_SHOT.pos);
      p.x += Math.sin(t * 0.37) * drift * 3 + (this.random() - 0.5) * this.shakeAmt;
      p.y += Math.sin(t * 0.53) * drift + (this.random() - 0.5) * this.shakeAmt;
      this.camPos.lerp(p, e);
      this.camLook.lerp(this.glideLook.copy(RUMBLE_SHOT.look), e);
      fov += (RUMBLE_SHOT.fov - fov) * e;
    }
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
    cam.position.copy(this.camPos);
    cam.lookAt(this.camLook);
    this.shakeAmt *= Math.exp(-dt * 14);
  }
}
